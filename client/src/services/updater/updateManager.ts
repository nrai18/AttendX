import { GitHubUpdater } from "./githubUpdater";
import { nativeUpdater } from "./nativeUpdater";
import { UpdateStorage } from "./updateStorage";
import { CachedVersionPolicy, NativeUpdateInfo, UpdatePhase } from "./updateTypes";
import { verifyNativeUpdaterEligibility } from "./deviceUpdateGate";
import { api } from "../../lib/api";
import { DEFAULT_APK_DOWNLOAD_URL, sanitizeDownloadUrl } from "../../utils/url";

export function compareSemverStr(a?: string | null, b?: string | null): number {
  const clean = (s?: string | null) =>
    String(s || "0.0.0")
      .replace(/^v/i, "")
      .trim()
      .split("-")[0]
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  const pa = clean(a);
  const pb = clean(b);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function normalizeCleanVer(raw?: string | null): string {
  return String(raw || "").replace(/^v/i, "").trim();
}

function buildForcedUpdateInfo(params: {
  latestVersion: string;
  minSupportedVersion: string;
  installedVersionName: string;
  installedVersionCode?: number;
  cachedPolicy?: CachedVersionPolicy | null;
  apkUrl?: string;
  changelogMarkdown?: string;
  apkSizeMb?: number;
  expectedSha256?: string;
  releaseTitle?: string;
}): NativeUpdateInfo {
  const latestVer = normalizeCleanVer(params.latestVersion) || normalizeCleanVer(params.minSupportedVersion) || "4.6.0";
  const sameCached =
    params.cachedPolicy &&
    normalizeCleanVer(params.cachedPolicy.latestVersion) === latestVer;
  const tag = (sameCached && params.cachedPolicy?.tag) || `v${latestVer}`;
  return {
    tag,
    versionName: latestVer,
    releaseTitle:
      params.releaseTitle ||
      (sameCached && params.cachedPolicy?.releaseTitle) ||
      `Required Update v${latestVer}`,
    changelogMarkdown:
      params.changelogMarkdown ||
      (sameCached && params.cachedPolicy?.changelogMarkdown) ||
      "This version of AttendX is no longer supported. Please install the latest release to continue.",
    publishedAt: new Date().toISOString(),
    apkUrl: sanitizeDownloadUrl(
      params.apkUrl || (sameCached ? params.cachedPolicy?.apkUrl : undefined),
      DEFAULT_APK_DOWNLOAD_URL,
    ),
    apkSizeMb:
      params.apkSizeMb ||
      (sameCached ? params.cachedPolicy?.apkSizeMb : undefined) ||
      28.5,
    expectedSha256:
      params.expectedSha256 ||
      (sameCached ? params.cachedPolicy?.expectedSha256 : undefined),
    installedVersionCode: Number(params.installedVersionCode || 0),
    installedVersionName: normalizeCleanVer(params.installedVersionName),
    isForced: true,
    minSupportedVersion: normalizeCleanVer(params.minSupportedVersion),
  };
}

export class UpdateManager {
  private static activeNativeUpdate: NativeUpdateInfo | null = null;
  private static phase: UpdatePhase = "idle";
  private static verifiedFilePath: string | null = null;
  private static isDismissed: boolean = false;

  private static async resolveVerifiedApk(tag: string): Promise<string | null> {
    let validExistingFile: string | null = null;
    const existingFile = await UpdateStorage.getVerifiedApk(tag);
    if (existingFile) {
      const exists = await nativeUpdater.fileExists(existingFile);
      if (exists) {
        try {
          const val = await nativeUpdater.validateApk(existingFile);
          if (val.valid) validExistingFile = existingFile;
        } catch {}
      }
      if (!validExistingFile) {
        await UpdateStorage.clearVerifiedApk();
        await nativeUpdater.deleteFile(existingFile);
      }
    }
    return validExistingFile;
  }

  static async getCachedForcedUpdateIfBlocked(): Promise<{
    nativeInfo: NativeUpdateInfo;
    phase: UpdatePhase;
    verifiedFilePath: string | null;
  } | null> {
    if (!nativeUpdater.isAvailable()) return null;

    const [cachedPolicy, appInfoSettled] = await Promise.all([
      UpdateStorage.getVersionPolicy(),
      nativeUpdater.getAppInfo().catch(() => null),
    ]);
    if (!cachedPolicy?.minSupportedVersion) return null;

    let fallbackLocalVer = "";
    try {
      fallbackLocalVer = normalizeCleanVer(localStorage.getItem("app_version"));
    } catch {}
    const installedVersionName =
      normalizeCleanVer(appInfoSettled?.versionName) || fallbackLocalVer;
    if (!installedVersionName) return null;

    if (appInfoSettled?.versionName) {
      try {
        localStorage.setItem("app_version", normalizeCleanVer(appInfoSettled.versionName));
      } catch {}
    }

    if (compareSemverStr(installedVersionName, cachedPolicy.minSupportedVersion) >= 0) {
      return null;
    }

    const nativeInfo = buildForcedUpdateInfo({
      latestVersion: cachedPolicy.latestVersion,
      minSupportedVersion: cachedPolicy.minSupportedVersion,
      installedVersionName,
      installedVersionCode: Number(appInfoSettled?.versionCode || 0),
      cachedPolicy,
    });

    const validExistingFile = await this.resolveVerifiedApk(nativeInfo.tag);
    this.activeNativeUpdate = nativeInfo;
    this.verifiedFilePath = validExistingFile;
    this.phase = validExistingFile ? "verified" : "available";
    this.isDismissed = false;

    return {
      nativeInfo,
      phase: this.phase,
      verifiedFilePath: validExistingFile,
    };
  }

  static async checkForUpdates(force = false): Promise<{
    channel: "native-apk" | "none";
    status: "update-available" | "up-to-date" | "ineligible" | "rate-limited" | "network-error";
    nativeInfo?: NativeUpdateInfo;
    isUnauthenticated?: boolean;
  }> {
    // 0. Eligibility Gate: Verify native Android runtime (allows logged-out forced gate & logged-in Linked Devices check)
    const gate = await verifyNativeUpdaterEligibility(force);
    if (!gate.eligible) {
      this.activeNativeUpdate = null;
      this.isDismissed = true;
      return { channel: "none", status: "ineligible" };
    }

    // 1. Check GitHub native APK release, server minSupportedVersion policy, and cached policy in parallel
    const [ghRes, cfgSettled, appInfoSettled, cachedPolicy] = await Promise.all([
      GitHubUpdater.checkForNativeUpdateWithStatus(force),
      api.get("/system/config", { silent: true, skipToast: true, timeout: 4000 } as any).catch(() => null),
      nativeUpdater.getAppInfo().catch(() => null),
      UpdateStorage.getVersionPolicy(),
    ]);

    if (appInfoSettled?.versionName) {
      try {
        localStorage.setItem("app_version", normalizeCleanVer(appInfoSettled.versionName));
      } catch {}
    }

    let nativeInfo = ghRes.info;
    const status = ghRes.status;
    const liveMinSupported = cfgSettled?.data?.minSupportedVersion
      ? normalizeCleanVer(cfgSettled.data.minSupportedVersion)
      : undefined;
    const liveLatestVersion = cfgSettled?.data?.latestVersion
      ? normalizeCleanVer(cfgSettled.data.latestVersion)
      : undefined;
    const minSupportedVersion =
      liveMinSupported || normalizeCleanVer(cachedPolicy?.minSupportedVersion) || undefined;
    const installedVersionName =
      normalizeCleanVer(nativeInfo?.installedVersionName || appInfoSettled?.versionName) || "";

    // Persist latest server/GitHub version policy for instant & offline cold-start enforcement
    const effectiveLatest =
      liveLatestVersion ||
      normalizeCleanVer(nativeInfo?.versionName) ||
      normalizeCleanVer(cachedPolicy?.latestVersion);
    if (minSupportedVersion && effectiveLatest) {
      const sameCached =
        cachedPolicy && normalizeCleanVer(cachedPolicy.latestVersion) === effectiveLatest;
      const matchesNative =
        nativeInfo && normalizeCleanVer(nativeInfo.versionName) === effectiveLatest;
      await UpdateStorage.saveVersionPolicy({
        minSupportedVersion,
        latestVersion: effectiveLatest,
        tag: (matchesNative && nativeInfo?.tag) || (sameCached && cachedPolicy?.tag) || `v${effectiveLatest}`,
        releaseTitle:
          (matchesNative ? nativeInfo?.releaseTitle : undefined) ||
          (sameCached ? cachedPolicy?.releaseTitle : undefined),
        changelogMarkdown:
          (matchesNative ? nativeInfo?.changelogMarkdown : undefined) ||
          (sameCached ? cachedPolicy?.changelogMarkdown : undefined),
        apkUrl: sanitizeDownloadUrl(
          (matchesNative ? nativeInfo?.apkUrl : undefined) ||
            cfgSettled?.data?.appDownloadLink ||
            (sameCached ? cachedPolicy?.apkUrl : undefined),
          DEFAULT_APK_DOWNLOAD_URL,
        ),
        apkSizeMb:
          (matchesNative ? nativeInfo?.apkSizeMb : undefined) ||
          (sameCached ? cachedPolicy?.apkSizeMb : undefined),
        expectedSha256:
          (matchesNative ? nativeInfo?.expectedSha256 : undefined) ||
          (sameCached ? cachedPolicy?.expectedSha256 : undefined),
        updatedAt: Date.now(),
      });
    }

    const isForcedByPolicy = Boolean(
      minSupportedVersion &&
        installedVersionName &&
        compareSemverStr(installedVersionName, minSupportedVersion) < 0,
    );

    if (!nativeInfo && isForcedByPolicy && minSupportedVersion) {
      nativeInfo = buildForcedUpdateInfo({
        latestVersion: effectiveLatest || minSupportedVersion,
        minSupportedVersion,
        installedVersionName,
        installedVersionCode: Number(appInfoSettled?.versionCode || 0),
        cachedPolicy,
        apkUrl: cfgSettled?.data?.appDownloadLink,
      });
    }

    if (nativeInfo) {
      const isForced = Boolean(
        minSupportedVersion &&
          nativeInfo.installedVersionName &&
          compareSemverStr(nativeInfo.installedVersionName, minSupportedVersion) < 0,
      );
      nativeInfo.isForced = isForced;
      if (minSupportedVersion) nativeInfo.minSupportedVersion = minSupportedVersion;

      this.activeNativeUpdate = nativeInfo;
      const isSnoozed = isForced ? false : await UpdateStorage.isSnoozed(nativeInfo.tag);
      let isSessionDismissed = false;
      if (!isForced) {
        try {
          isSessionDismissed = sessionStorage.getItem(`dismissed_update_${nativeInfo.tag}`) === "true";
        } catch (_) {}
      }

      // Verify cached APK still exists on disk and passes validation (cacheDir may be evicted by Android)
      const validExistingFile = await this.resolveVerifiedApk(nativeInfo.tag);

      if (validExistingFile) {
        this.verifiedFilePath = validExistingFile;
        this.phase = (isSnoozed || isSessionDismissed) && !force ? "idle" : "verified";
      } else {
        this.verifiedFilePath = null;
        this.phase = (isSnoozed || isSessionDismissed) && !force ? "idle" : "available";
      }

      if ((isSnoozed || isSessionDismissed) && !force) {
        this.isDismissed = true;
      } else {
        this.isDismissed = false;
      }

      window.dispatchEvent(
        new CustomEvent("native-update-available", { detail: { nativeInfo } })
      );

      return {
        channel: "native-apk",
        status: "update-available",
        nativeInfo,
        isUnauthenticated: gate.isUnauthenticated,
      };
    } else if (status === "up-to-date" && !isForcedByPolicy) {
      this.activeNativeUpdate = null;
      this.verifiedFilePath = null;
      this.phase = "up-to-date";
      this.isDismissed = true;
      // Clean up previously downloaded update APKs after successful upgrade
      await UpdateStorage.clearVerifiedApk();
      await nativeUpdater.clearCachedApks();
    } else {
      return {
        channel: "none",
        status: status === "rate-limited" ? "rate-limited" : "network-error",
        isUnauthenticated: gate.isUnauthenticated,
      };
    }

    return {
      channel: "none",
      status: "up-to-date",
      isUnauthenticated: gate.isUnauthenticated,
    };
  }

  static getActiveNativeUpdate(): NativeUpdateInfo | null {
    return this.activeNativeUpdate;
  }

  static setActiveNativeUpdate(info: NativeUpdateInfo | null) {
    this.activeNativeUpdate = info;
    if (info) {
      this.isDismissed = false;
    }
  }

  static isVisible(): boolean {
    return Boolean(
      nativeUpdater.isAvailable() &&
      this.activeNativeUpdate &&
      !this.isDismissed
    );
  }

  static dismiss(tag?: string) {
    if (this.activeNativeUpdate?.isForced) return;
    this.isDismissed = true;
    const activeTag = tag || this.activeNativeUpdate?.tag;
    if (activeTag) {
      try {
        sessionStorage.setItem(`dismissed_update_${activeTag}`, "true");
      } catch (_) {}
    }
    window.dispatchEvent(new CustomEvent("native-update-dismissed"));
  }

  static getPhase(): UpdatePhase {
    return this.phase;
  }

  static setPhase(p: UpdatePhase) {
    this.phase = p;
  }

  static getVerifiedFilePath(): string | null {
    return this.verifiedFilePath;
  }

  static setVerifiedFilePath(path: string | null) {
    this.verifiedFilePath = path;
  }
}

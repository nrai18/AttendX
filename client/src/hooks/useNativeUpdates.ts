import { useState, useEffect, useCallback } from "react";
import {
  NativeUpdateInfo,
  UpdatePhase,
  DownloadProgressInfo,
} from "../services/updater/updateTypes";
import { UpdateManager } from "../services/updater/updateManager";
import { UpdateStorage } from "../services/updater/updateStorage";
import { nativeUpdater } from "../services/updater/nativeUpdater";
import { verifyNativeUpdaterEligibility } from "../services/updater/deviceUpdateGate";
import { App as CapacitorApp } from "@capacitor/app";
import { useAuthStore, isUserAuthenticated } from "../stores/authStore";
import { DEFAULT_APK_DOWNLOAD_URL, sanitizeDownloadUrl } from "../utils/url";

export function useNativeUpdates() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [updateInfo, setUpdateInfo] = useState<NativeUpdateInfo | null>(null);
  const [phase, setPhase] = useState<UpdatePhase>("idle");
  const [progress, setProgress] = useState<DownloadProgressInfo | null>(null);
  const [verifiedPath, setVerifiedPath] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isForcedUpdate, setIsForcedUpdate] = useState(false);
  const [hasCheckedInitial, setHasCheckedInitial] = useState(() => !nativeUpdater.isAvailable());

  const checkUpdates = useCallback(async (manual = false) => {
    if (!nativeUpdater.isAvailable()) {
      setPhase("idle");
      setUpdateInfo(null);
      setIsSheetOpen(false);
      setHasCheckedInitial(true);
      return;
    }

    let cachedBlocked: Awaited<ReturnType<typeof UpdateManager.getCachedForcedUpdateIfBlocked>> = null;
    try {
      cachedBlocked = await UpdateManager.getCachedForcedUpdateIfBlocked();
      if (cachedBlocked) {
        setUpdateInfo((prev) => prev || cachedBlocked!.nativeInfo);
        setIsForcedUpdate(true);
        setVerifiedPath(cachedBlocked.verifiedFilePath);
        setPhase(cachedBlocked.phase);
        setIsSheetOpen(true);
      }
    } catch {}

    if (!cachedBlocked) {
      setPhase("checking");
    }

    try {
      const res = await UpdateManager.checkForUpdates(manual);
      if (res.status === "ineligible") {
        if (!cachedBlocked) {
          setPhase("idle");
          setUpdateInfo(null);
          setIsSheetOpen(false);
        }
        return;
      }
      if (res.channel === "native-apk" && res.nativeInfo) {
        const forced = Boolean(res.nativeInfo.isForced);
        setUpdateInfo(res.nativeInfo);
        setIsForcedUpdate(forced);
        const currentPhase = UpdateManager.getPhase();
        setPhase(currentPhase);
        setVerifiedPath(UpdateManager.getVerifiedFilePath());

        const loggedIn = isUserAuthenticated();
        if (
          forced ||
          manual ||
          (loggedIn && (currentPhase === "available" || currentPhase === "verified"))
        ) {
          setIsSheetOpen(true);
        } else if (!loggedIn && !forced) {
          setIsSheetOpen(false);
        }
      } else if (res.status === "up-to-date") {
        setIsForcedUpdate(false);
        setPhase("up-to-date");
        if (!isUserAuthenticated()) {
          setIsSheetOpen(false);
        }
      } else if (cachedBlocked) {
        // Offline / rate-limited while cached version gate confirms APK is expired: stay locked
        setUpdateInfo((prev) => prev || cachedBlocked!.nativeInfo);
        setIsForcedUpdate(true);
        setVerifiedPath(cachedBlocked.verifiedFilePath);
        setPhase(cachedBlocked.phase);
        setIsSheetOpen(true);
      } else {
        setPhase(manual ? "error" : "idle");
      }
    } catch (e: any) {
      if (cachedBlocked) {
        setUpdateInfo((prev) => prev || cachedBlocked!.nativeInfo);
        setIsForcedUpdate(true);
        setVerifiedPath(cachedBlocked.verifiedFilePath);
        setPhase(cachedBlocked.phase);
        setIsSheetOpen(true);
      } else {
        setPhase("error");
        setErrorMessage(e?.message || "Failed to check for updates");
      }
    } finally {
      setHasCheckedInitial(true);
    }
  }, []);

  useEffect(() => {
    setHasCheckedInitial(!nativeUpdater.isAvailable());
    checkUpdates(false);
  }, [checkUpdates, isAuthenticated]);

  // Recover from "installing" state and check for updates on foreground resume (respects 10m GitHub cache + 24h snooze)
  useEffect(() => {
    if (!nativeUpdater.isAvailable()) return;
    let disposed = false;
    let resolvedHandle: { remove: () => Promise<void> } | null = null;
    CapacitorApp.addListener("appStateChange", ({ isActive }) => {
      if (disposed) return;
      if (isActive) {
        const mgrPhase = UpdateManager.getPhase();
        if (mgrPhase === "downloading" || mgrPhase === "installing") {
          setPhase((prev) => (prev === "installing" ? "verified" : prev));
          return;
        }
        checkUpdates(false);
      }
    }).then((h) => {
      if (disposed) {
        h.remove().catch(() => {});
      } else {
        resolvedHandle = h;
      }
    }).catch(() => {});
    return () => {
      disposed = true;
      resolvedHandle?.remove().catch(() => {});
    };
  }, [checkUpdates]);

  useEffect(() => {
    const handleOpenSheet = async () => {
      if (!nativeUpdater.isAvailable()) return;
      const latestInfo = UpdateManager.getActiveNativeUpdate() || updateInfo;
      if (latestInfo) {
        const currentPhase = UpdateManager.getPhase();
        setUpdateInfo(latestInfo);
        setVerifiedPath(UpdateManager.getVerifiedFilePath());
        setPhase(currentPhase === "idle" ? "available" : currentPhase);
        setIsSheetOpen(true);
        return;
      }
      const gate = await verifyNativeUpdaterEligibility(false);
      if (!gate.eligible) return;
      checkUpdates(true);
    };
    window.addEventListener("open-update-sheet", handleOpenSheet);
    return () => window.removeEventListener("open-update-sheet", handleOpenSheet);
  }, [updateInfo, checkUpdates]);

  // Listen for HTTP 426 FORCE_UPDATE_REQUIRED from backend versionGateMiddleware (logged-in OR logged-out)
  useEffect(() => {
    const onForceUpdate = async (evt: Event) => {
      if (!nativeUpdater.isAvailable()) return;
      const detail = (evt as CustomEvent)?.detail || {};
      const latestVer = String(detail?.latestVersion || detail?.minSupportedVersion || "4.7.0").replace(/^v/i, "");
      const minVer = String(detail?.minSupportedVersion || latestVer).replace(/^v/i, "");
      const cleanApkUrl = sanitizeDownloadUrl(detail?.apkUrl, DEFAULT_APK_DOWNLOAD_URL);
      const existingCached = UpdateStorage.getVersionPolicySync();
      const sameLatest = existingCached?.latestVersion === latestVer;

      await UpdateStorage.saveVersionPolicy({
        minSupportedVersion: minVer,
        latestVersion: latestVer,
        tag: `v${latestVer}`,
        releaseTitle: (sameLatest && existingCached?.releaseTitle) || `Required Update v${latestVer}`,
        changelogMarkdown:
          (sameLatest && existingCached?.changelogMarkdown) ||
          detail?.message ||
          "Please install the latest AttendX update to continue.",
        apkUrl: cleanApkUrl,
        apkSizeMb: (sameLatest && existingCached?.apkSizeMb) || 28.5,
        expectedSha256: sameLatest ? existingCached?.expectedSha256 : undefined,
        updatedAt: Date.now(),
      });

      setIsForcedUpdate(true);
      setIsSheetOpen(true);
      setUpdateInfo((prev) =>
        prev
          ? { ...prev, isForced: true, minSupportedVersion: minVer }
          : {
              tag: `v${latestVer}`,
              versionName: latestVer,
              releaseTitle: (sameLatest && existingCached?.releaseTitle) || `Required Update v${latestVer}`,
              changelogMarkdown:
                (sameLatest && existingCached?.changelogMarkdown) ||
                detail?.message ||
                "Please install the latest AttendX update to continue.",
              publishedAt: new Date().toISOString(),
              apkUrl: cleanApkUrl,
              apkSizeMb: (sameLatest && existingCached?.apkSizeMb) || 28.5,
              expectedSha256: sameLatest ? existingCached?.expectedSha256 : undefined,
              installedVersionCode: 0,
              installedVersionName: String(detail.clientVersion || "0.0.0"),
              isForced: true,
              minSupportedVersion: minVer,
            },
      );
      setPhase((prev) => (prev === "verified" || prev === "downloading" || prev === "installing" ? prev : "available"));
      checkUpdates(true);
    };
    window.addEventListener("attendx-force-update-required", onForceUpdate);
    return () => window.removeEventListener("attendx-force-update-required", onForceUpdate);
  }, [checkUpdates]);

  const startDownload = async () => {
    if (!updateInfo || !nativeUpdater.isAvailable()) return;

    setPhase("downloading");
    UpdateManager.setPhase("downloading");
    setErrorMessage(null);
    setProgress(null);

    try {
      const res = await nativeUpdater.downloadApk(
        updateInfo.apkUrl,
        updateInfo.expectedSha256,
        `AttendX-${updateInfo.tag}.apk`,
        (prog) => setProgress(prog),
      );

      let validation;
      try {
        validation = await nativeUpdater.validateApk(res.filePath);
      } catch (valErr) {
        await nativeUpdater.deleteFile(res.filePath);
        throw valErr;
      }
      if (!validation.valid) {
        await nativeUpdater.deleteFile(res.filePath);
        throw new Error("Downloaded package validation failed");
      }

      await UpdateStorage.saveVerifiedApk(updateInfo.tag, res.filePath);
      setVerifiedPath(res.filePath);
      UpdateManager.setVerifiedFilePath(res.filePath);
      UpdateManager.setPhase("verified");
      setPhase("verified");
      window.dispatchEvent(new CustomEvent("native-update-available"));
    } catch (err: any) {
      const msg = err?.message || "Download failed. Please check network connection.";
      if (msg.toLowerCase().includes("cancelled")) {
        UpdateManager.setPhase("available");
        setPhase("available");
        setErrorMessage(null);
      } else {
        UpdateManager.setPhase("error");
        setPhase("error");
        setErrorMessage(msg);
      }
    }
  };

  const cancelDownload = async () => {
    await nativeUpdater.cancelDownload();
    setProgress(null);
    setErrorMessage(null);
    UpdateManager.setPhase("available");
    setPhase("available");
  };

  const triggerInstall = async () => {
    if (!verifiedPath) return;
    setErrorMessage(null);
    try {
      UpdateManager.setPhase("installing");
      setPhase("installing");
      if (updateInfo?.versionName) {
        try {
          const cleanVer = String(updateInfo.versionName).replace(/^v/i, "").trim();
          if (cleanVer) {
            localStorage.setItem("attendx_pending_whats_new", cleanVer);
          }
        } catch {}
      }
      const res = await nativeUpdater.installApk(verifiedPath);
      if (res?.permissionRequired) {
        UpdateManager.setPhase("verified");
        setPhase("verified");
        setErrorMessage("Please enable 'Install unknown apps' in Android Settings, then tap Install Update Now again.");
      } else if (!res?.installerLaunched) {
        UpdateManager.setPhase("verified");
        setPhase("verified");
        setErrorMessage("Could not launch Android PackageInstaller.");
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to launch installer";
      if (msg.toLowerCase().includes("does not exist")) {
        await UpdateStorage.clearVerifiedApk();
        setVerifiedPath(null);
        UpdateManager.setVerifiedFilePath(null);
        UpdateManager.setPhase("available");
        setPhase("available");
        setErrorMessage("Cached APK was cleared by Android. Please download it again.");
      } else {
        UpdateManager.setPhase("verified");
        setPhase("verified");
        setErrorMessage(msg);
      }
    }
  };

  const snooze = async (hours = 24) => {
    if (isForcedUpdate || updateInfo?.isForced) return;
    if (phase === "downloading") {
      await nativeUpdater.cancelDownload();
    }
    if (updateInfo) {
      await UpdateStorage.setSnooze(updateInfo.tag, hours);
      UpdateManager.dismiss();
    }
    setIsSheetOpen(false);
  };

  const dismiss = async () => {
    if (isForcedUpdate || updateInfo?.isForced) return;
    if (phase === "downloading") {
      await nativeUpdater.cancelDownload();
      setProgress(null);
      UpdateManager.setPhase("available");
      setPhase("available");
    }
    UpdateManager.dismiss();
    setIsSheetOpen(false);
  };

  return {
    updateInfo,
    phase,
    progress,
    verifiedPath,
    errorMessage,
    isSheetOpen,
    isForced: isForcedUpdate || Boolean(updateInfo?.isForced),
    hasCheckedInitial,
    setIsSheetOpen,
    checkUpdates,
    startDownload,
    cancelDownload,
    triggerInstall,
    snooze,
    dismiss,
  };
}

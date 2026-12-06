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
    if (!nativeUpdater.isAvailable() || !isUserAuthenticated()) {
      setPhase("idle");
      setUpdateInfo(null);
      setIsSheetOpen(false);
      setHasCheckedInitial(true);
      return;
    }
    setPhase("checking");
    try {
      const gate = await verifyNativeUpdaterEligibility(manual);
      if (!gate.eligible) {
        setPhase("idle");
        setUpdateInfo(null);
        setIsSheetOpen(false);
        return;
      }
      const res = await UpdateManager.checkForUpdates(manual);
      if (res.channel === "native-apk" && res.nativeInfo) {
        setUpdateInfo(res.nativeInfo);
        setIsForcedUpdate(Boolean(res.nativeInfo.isForced));
        const currentPhase = UpdateManager.getPhase();
        setPhase(currentPhase);
        setVerifiedPath(UpdateManager.getVerifiedFilePath());
        if (
          res.nativeInfo.isForced ||
          currentPhase === "available" ||
          currentPhase === "verified" ||
          manual
        ) {
          setIsSheetOpen(true);
        }
      } else {
        if (res.status === "up-to-date") {
          setIsForcedUpdate(false);
        }
        setPhase(res.status === "up-to-date" ? "up-to-date" : (manual ? "error" : "idle"));
      }
    } catch (e: any) {
      setPhase("error");
      setErrorMessage(e?.message || "Failed to check for updates");
    } finally {
      setHasCheckedInitial(true);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setPhase("idle");
      setUpdateInfo(null);
      setIsSheetOpen(false);
      setIsForcedUpdate(false);
      setErrorMessage(null);
      setVerifiedPath(null);
      setProgress(null);
      setHasCheckedInitial(!nativeUpdater.isAvailable());
      return;
    }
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
        if (isUserAuthenticated()) {
          checkUpdates(false);
        }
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

  // Listen for HTTP 426 FORCE_UPDATE_REQUIRED from backend versionGateMiddleware
  useEffect(() => {
    const onForceUpdate = (evt: Event) => {
      if (!nativeUpdater.isAvailable()) return;
      const detail = (evt as CustomEvent)?.detail || {};
      setIsForcedUpdate(true);
      setIsSheetOpen(true);
      if (!updateInfo && detail?.latestVersion) {
        setUpdateInfo({
          tag: `v${String(detail.latestVersion).replace(/^v/i, "")}`,
          versionName: String(detail.latestVersion).replace(/^v/i, ""),
          releaseTitle: `Required Update v${detail.latestVersion}`,
          changelogMarkdown: detail.message || "Please update AttendX to continue using all services.",
          publishedAt: new Date().toISOString(),
          apkUrl: detail.apkUrl || "https://github.com/nrai18/AttendX/releases/latest/download/AttendX.apk",
          apkSizeMb: 29,
          installedVersionCode: 0,
          installedVersionName: String(detail.clientVersion || "0.0.0"),
          isForced: true,
          minSupportedVersion: detail.minSupportedVersion,
        });
        setPhase("available");
      }
      checkUpdates(true);
    };
    window.addEventListener("attendx-force-update-required", onForceUpdate);
    return () => window.removeEventListener("attendx-force-update-required", onForceUpdate);
  }, [updateInfo, checkUpdates]);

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
        setPhase("verified");
        setErrorMessage("Please enable 'Install unknown apps' in Android Settings, then tap Install Update Now again.");
      } else if (!res?.installerLaunched) {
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

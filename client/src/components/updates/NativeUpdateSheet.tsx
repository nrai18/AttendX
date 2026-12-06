import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Sparkles,
  Download,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useOverlayQueueStore } from "../../stores/overlayQueueStore";
import { useScrollLock } from "../../hooks/useScrollLock";
import {
  NativeUpdateInfo,
  UpdatePhase,
  DownloadProgressInfo,
} from "../../services/updater/updateTypes";
import { UpdateChangelog } from "./UpdateChangelog";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  updateInfo: NativeUpdateInfo | null;
  phase: UpdatePhase;
  progress: DownloadProgressInfo | null;
  errorMessage: string | null;
  onStartDownload: () => void;
  onCancelDownload?: () => void;
  onInstall: () => void;
  onSnooze: (hours: number) => void;
  isForced?: boolean;
}

export const NativeUpdateSheet: React.FC<Props> = ({
  isOpen,
  onClose,
  updateInfo,
  phase,
  progress,
  errorMessage,
  onStartDownload,
  onCancelDownload,
  onInstall,
  onSnooze,
  isForced = false,
}) => {
  useScrollLock(isOpen);

  // Reject all other app overlays while forced update gate is active
  useEffect(() => {
    if (!isOpen || !isForced) return;
    useOverlayQueueStore.getState().claimOverlay("forced_update");
    return () => {
      useOverlayQueueStore.getState().releaseOverlay("forced_update");
    };
  }, [isOpen, isForced]);

  // Register Android Hardware Back Button (blocked when forced update is active)
  useEffect(() => {
    if (!isOpen) return;
    const unregister = useBackHandlerStore.getState().register(() => {
      if (!isForced) onClose();
      return true;
    });
    return () => unregister();
  }, [isOpen, onClose, isForced]);

  if (!isOpen || !updateInfo) return null;
  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[20000] flex items-center justify-center px-3 pt-[calc(env(safe-area-inset-top,0px)+1rem)] pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] sm:p-4 bg-slate-900/55 dark:bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      {/* Centered Floating Modal (Mobile & Desktop, Light & Dark) */}
      <div className="relative bg-white dark:bg-[#0d0e11] text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-white/15 rounded-3xl w-full max-w-md overflow-hidden shadow-[0_24px_64px_-12px_rgba(15,23,42,0.28)] dark:shadow-[0_24px_64px_-12px_rgba(0,0,0,0.85)] flex flex-col max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] sm:max-h-[86dvh] ring-1 ring-emerald-500/20 dark:ring-emerald-400/20">
        {/* Specular Top Glass Rim Reflection */}
        <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/90 dark:via-white/30 to-transparent z-20" />

        {/* Header */}
        <div className="p-4 sm:p-6 pb-3.5 sm:pb-4 border-b border-slate-200 dark:border-white/10 flex items-start justify-between gap-3 shrink-0 bg-slate-50 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3.5 min-w-0">
            {/* App Icon Glass Squircle */}
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 dark:bg-white/[0.08] dark:border-white/15 dark:text-slate-50 flex items-center justify-center text-xl shadow-xs shrink-0">
              ⚡
            </div>

            <div className="min-w-0">
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-bold mb-1 ${
                  isForced
                    ? "bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/35 dark:text-rose-400"
                    : "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-400"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                    isForced ? "bg-rose-600 dark:bg-rose-400" : "bg-emerald-600 dark:bg-emerald-400"
                  }`}
                />
                {isForced ? `REQUIRED UPDATE • SERVICES PAUSED` : `SYSTEM UPDATE • BUILD ${updateInfo.tag}`}
              </div>
              <h2 className="text-lg font-black tracking-tight text-slate-900 dark:text-slate-50 flex items-center gap-2 truncate">
                AttendX {updateInfo.versionName}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-zinc-400 font-mono mt-0.5">
                v{updateInfo.installedVersionName} → v{updateInfo.versionName} •{" "}
                {updateInfo.apkSizeMb} MB
              </p>
            </div>
          </div>

          {!isForced && (
            <button
              onClick={onClose}
              className="p-2.5 rounded-full bg-slate-200/70 hover:bg-slate-200 dark:bg-white/[0.07] dark:hover:bg-white/[0.14] text-slate-700 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-slate-50 transition-colors cursor-pointer shrink-0"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain space-y-3.5 sm:space-y-4 flex-1 min-h-0 scrollbar-hide text-xs">
          {isForced && (
            <div className="p-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 rounded-2xl text-rose-800 dark:text-rose-300 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
              <span className="font-medium leading-relaxed">
                Your app is 2 or more versions behind. Services are paused until you update to v{updateInfo.versionName}.
              </span>
            </div>
          )}
          {errorMessage && (
            <div className="p-3 bg-destructive/15 border border-destructive/30 backdrop-blur-md rounded-2xl text-destructive flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-medium">{errorMessage}</span>
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-slate-600 dark:text-zinc-400 font-bold">
            <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>What's new in this release</span>
          </div>

          <UpdateChangelog markdown={updateInfo.changelogMarkdown} />
        </div>

        {/* Footer Actions */}
        <div className="p-4 sm:p-5 pt-3.5 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] shrink-0 space-y-3">
          {phase === "verified" ? (
            <div className="space-y-3">
              <button
                onClick={onInstall}
                className="w-full py-3.5 rounded-2xl bg-neutral-900 hover:bg-neutral-800 text-white preserve-dark dark:bg-white dark:hover:bg-zinc-100 dark:text-slate-950 font-extrabold text-sm transition-all shadow-md active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Install Update Now
              </button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-600 dark:text-zinc-400 font-mono">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Package Verified • Ready to Install</span>
              </div>
            </div>
          ) : phase === "installing" ? (
            <div className="space-y-3">
              <button
                disabled
                className="w-full py-3.5 rounded-2xl bg-slate-900/10 dark:bg-white/10 text-slate-600 dark:text-zinc-300 font-extrabold text-sm flex items-center justify-center gap-2 cursor-not-allowed opacity-80"
              >
                <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                Launching Package Installer...
              </button>
              <p className="text-[11px] text-center text-slate-600 dark:text-zinc-400 font-mono">
                Android PackageInstaller will prompt you to complete installation
              </p>
            </div>
          ) : phase === "downloading" ? (
            progress ? (
              <div className="space-y-3">
                <div className="flex justify-between text-xs font-mono text-slate-600 dark:text-zinc-400 font-bold">
                  <span>Downloading update package...</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {progress.percent >= 0 ? `${progress.percent}%` : "Streaming"}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-900/10 dark:bg-white/10 rounded-full overflow-hidden">
                  <div
                    className={`h-full bg-emerald-500 dark:bg-emerald-400 transition-all duration-200 ${progress.percent < 0 ? "animate-pulse w-full" : ""}`}
                    style={progress.percent >= 0 ? { width: `${progress.percent}%` } : undefined}
                  />
                </div>
                <div className="flex justify-between text-[11px] font-mono text-slate-600 dark:text-zinc-400">
                  <span>
                    {(progress.bytesDownloaded / (1024 * 1024)).toFixed(1)} MB
                    {progress.totalBytes > 0
                      ? ` / ${(progress.totalBytes / (1024 * 1024)).toFixed(1)} MB`
                      : ` / ${updateInfo.apkSizeMb} MB`}
                  </span>
                  <span>
                    {(progress.speedBps / (1024 * 1024)).toFixed(1)} MB/s
                  </span>
                </div>
                {onCancelDownload && (
                  <button
                    onClick={onCancelDownload}
                    className="w-full py-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] border border-slate-900/10 dark:border-white/10 text-slate-700 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-slate-50 font-bold text-xs transition-all cursor-pointer backdrop-blur-md"
                  >
                    Cancel Download
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex justify-between text-xs font-mono text-slate-600 dark:text-zinc-400 font-bold">
                  <span>Connecting to update server...</span>
                  <span className="text-emerald-600 dark:text-emerald-400 animate-pulse">Initializing...</span>
                </div>
                <div className="h-2 w-full bg-slate-900/10 dark:bg-white/10 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500/70 rounded-full animate-pulse w-full" />
                </div>
                {onCancelDownload && (
                  <button
                    onClick={onCancelDownload}
                    className="w-full py-2 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] border border-slate-900/10 dark:border-white/10 text-slate-700 hover:text-slate-900 dark:text-zinc-300 dark:hover:text-slate-50 font-bold text-xs transition-all cursor-pointer backdrop-blur-md"
                  >
                    Cancel Download
                  </button>
                )}
              </div>
            )
          ) : (
            <div className="space-y-2.5">
              <button
                onClick={onStartDownload}
                className="w-full py-3.5 rounded-2xl bg-neutral-900 hover:bg-neutral-800 text-white preserve-dark dark:bg-white dark:hover:bg-zinc-100 dark:text-slate-950 font-extrabold text-sm transition-all shadow-md active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download and Install ({updateInfo.apkSizeMb} MB)
              </button>
              {!isForced && (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    onClick={() => onSnooze(24)}
                    className="py-2.5 px-4 rounded-xl bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-slate-800 dark:text-zinc-200 font-bold text-xs transition-all text-center cursor-pointer border border-slate-900/10 dark:border-white/10 backdrop-blur-md"
                  >
                    Remind Tomorrow
                  </button>
                  <button
                    onClick={onClose}
                    className="py-2.5 px-4 rounded-xl bg-transparent hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08] text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-slate-50 font-bold text-xs transition-all text-center cursor-pointer border border-transparent"
                  >
                    Later
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

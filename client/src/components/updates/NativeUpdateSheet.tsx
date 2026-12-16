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
  ArrowRight,
  Clock,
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
    <div className="fixed inset-0 z-[20000] flex items-end sm:items-center justify-center px-2.5 sm:p-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] bg-stone-950/45 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-150">
      {/* Editorial Modal (Alabaster Light & Obsidian Dark, mirroring SemesterTransitionModal) */}
      <div
        className={`relative w-full max-w-md bg-[#fafaf8] dark:bg-[#0d100f] text-stone-900 dark:text-stone-100 border border-stone-200/90 dark:border-white/[0.1] rounded-3xl overflow-hidden shadow-[0_24px_60px_-15px_rgba(15,23,42,0.28)] dark:shadow-[0_24px_70px_-15px_rgba(0,0,0,0.75)] flex flex-col max-h-[calc(100dvh-1.25rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] sm:max-h-[88dvh] ring-1 ${
          isForced
            ? "ring-rose-500/25 dark:ring-rose-500/30"
            : "ring-emerald-500/20 dark:ring-emerald-400/20"
        }`}
        style={{ fontFamily: "'Plus Jakarta Sans', 'Geist', sans-serif" }}
      >
        {/* Subtle top editorial glow */}
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b ${
            isForced
              ? "from-rose-500/[0.08] via-amber-500/[0.03] to-transparent dark:from-rose-500/[0.09] dark:via-amber-400/[0.02] dark:to-transparent"
              : "from-emerald-500/[0.08] via-lime-500/[0.03] to-transparent dark:from-emerald-400/[0.07] dark:via-amber-400/[0.02] dark:to-transparent"
          }`}
        />

        {/* Header */}
        <div className="relative px-4 sm:px-5 pt-4 pb-3.5 border-b border-stone-200/80 dark:border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 mt-0.5 shadow-2xs ${
                isForced
                  ? "bg-rose-100/90 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-300/70 dark:border-rose-500/30"
                  : "bg-emerald-100/90 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300/70 dark:border-emerald-500/30"
              }`}
            >
              {isForced ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <Download className="w-5 h-5" />
              )}
            </div>

            <div className="min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-bold tracking-wide uppercase mb-1 ${
                  isForced
                    ? "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25"
                    : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                    isForced
                      ? "bg-rose-600 dark:bg-rose-400"
                      : "bg-emerald-600 dark:bg-emerald-400"
                  }`}
                />
                {isForced
                  ? "Required Update • Services Paused"
                  : `System Update • ${updateInfo.tag}`}
              </span>
              <h2 className="text-[17px] sm:text-lg font-extrabold text-stone-900 dark:text-stone-50 tracking-tight leading-snug truncate">
                AttendX {updateInfo.versionName}
              </h2>
              <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5 leading-snug">
                Native Android Release • {updateInfo.apkSizeMb} MB package
              </p>
            </div>
          </div>

          {!isForced && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 bg-stone-200/60 hover:bg-stone-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-stone-300/60 dark:border-white/[0.08] rounded-full transition-colors cursor-pointer shrink-0"
              aria-label="Close update dialog"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="relative p-4 sm:p-5 overflow-y-auto overscroll-contain space-y-3.5 sm:space-y-4 flex-1 min-h-0 scrollbar-hide text-xs">
          {/* Unified Version Progression Card */}
          <div className="rounded-2xl bg-stone-100/90 dark:bg-white/[0.035] border border-stone-200/90 dark:border-white/[0.08] p-3.5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-0.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isForced
                        ? "bg-rose-500 dark:bg-rose-400"
                        : "bg-stone-400 dark:bg-stone-500"
                    }`}
                  />
                  Installed
                </span>
                <p className="text-xs sm:text-[13px] font-extrabold font-mono text-stone-800 dark:text-stone-200 leading-snug">
                  v{updateInfo.installedVersionName || "0.0.0"}
                </p>
              </div>

              <div
                className={`w-7 h-7 rounded-full bg-white border flex items-center justify-center shrink-0 shadow-2xs ${
                  isForced
                    ? "dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300"
                    : "dark:bg-emerald-500/15 border-stone-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </div>

              <div className="min-w-0 text-right">
                <span className="inline-flex items-center justify-end gap-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider mb-0.5">
                  New Build
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                </span>
                <p className="text-xs sm:text-[13px] font-extrabold font-mono text-emerald-700 dark:text-emerald-300 leading-snug">
                  v{updateInfo.versionName}
                </p>
              </div>
            </div>

            {isForced ? (
              <div className="mt-3 pt-2.5 border-t border-stone-200/80 dark:border-white/[0.07] flex items-start gap-2 text-[11.5px] leading-relaxed text-rose-700 dark:text-rose-300 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>
                  This version (v{updateInfo.installedVersionName}) is no longer supported. Install AttendX v{updateInfo.versionName} first to continue.
                </span>
              </div>
            ) : (
              <div className="mt-3 pt-2.5 border-t border-stone-200/80 dark:border-white/[0.07] flex items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-stone-400 font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  Signed Native APK Update
                </span>
                <span className="font-mono text-[10.5px] text-stone-500 dark:text-stone-400">
                  {updateInfo.apkSizeMb} MB
                </span>
              </div>
            )}
          </div>

          {errorMessage && (
            <div className="p-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl text-rose-700 dark:text-rose-300 flex items-start gap-2.5 text-xs font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400 px-0.5">
            <Sparkles
              className={`w-3.5 h-3.5 ${
                isForced
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            />
            <span>What&apos;s new in this release</span>
          </div>

          <UpdateChangelog
            markdown={updateInfo.changelogMarkdown}
            accent={isForced ? "rose" : "emerald"}
          />
        </div>

        {/* Footer Actions */}
        <div className="relative px-4 sm:px-5 py-3.5 border-t border-stone-200/80 dark:border-white/[0.08] bg-[#f4f4f1]/90 dark:bg-white/[0.025] shrink-0 space-y-2.5">
          {phase === "verified" ? (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={onInstall}
                className="w-full py-3 rounded-2xl bg-stone-900 hover:bg-stone-800 text-stone-50 dark:bg-emerald-400 dark:hover:bg-emerald-300 dark:text-stone-950 font-extrabold text-[13px] transition-all shadow-sm active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                Install Update Now
              </button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-stone-600 dark:text-stone-400 font-mono">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Package Verified • Ready to Install</span>
              </div>
            </div>
          ) : phase === "installing" ? (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled
                className="w-full py-3 rounded-2xl bg-stone-200 dark:bg-white/10 text-stone-700 dark:text-stone-300 font-extrabold text-[13px] flex items-center justify-center gap-2 cursor-not-allowed opacity-85"
              >
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                Launching Package Installer...
              </button>
              <p className="text-[11px] text-center text-stone-600 dark:text-stone-400 font-mono">
                Android PackageInstaller will prompt you to complete installation
              </p>
            </div>
          ) : phase === "downloading" ? (
            progress ? (
              <div className="space-y-2.5">
                <div className="flex justify-between text-xs font-mono text-stone-700 dark:text-stone-300 font-bold">
                  <span>Downloading update package...</span>
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {progress.percent >= 0 ? `${progress.percent}%` : "Streaming"}
                  </span>
                </div>
                <div className="h-2 w-full bg-stone-200 dark:bg-white/10 rounded-full overflow-hidden">
                  <div
                    className={`h-full bg-emerald-600 dark:bg-emerald-400 transition-all duration-200 ${progress.percent < 0 ? "animate-pulse w-full" : ""}`}
                    style={progress.percent >= 0 ? { width: `${progress.percent}%` } : undefined}
                  />
                </div>
                <div className="flex justify-between text-[11px] font-mono text-stone-600 dark:text-stone-400">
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
                    type="button"
                    onClick={onCancelDownload}
                    className="w-full py-2.5 rounded-2xl bg-stone-200/70 hover:bg-stone-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-stone-300/60 dark:border-white/[0.08] text-stone-800 dark:text-stone-200 font-bold text-xs transition-all cursor-pointer"
                  >
                    Cancel Download
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex justify-between text-xs font-mono text-stone-700 dark:text-stone-300 font-bold">
                  <span>Connecting to update server...</span>
                  <span className="text-emerald-700 dark:text-emerald-400 animate-pulse">Initializing...</span>
                </div>
                <div className="h-2 w-full bg-stone-200 dark:bg-white/10 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500/70 rounded-full animate-pulse w-full" />
                </div>
                {onCancelDownload && (
                  <button
                    type="button"
                    onClick={onCancelDownload}
                    className="w-full py-2.5 rounded-2xl bg-stone-200/70 hover:bg-stone-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-stone-300/60 dark:border-white/[0.08] text-stone-800 dark:text-stone-200 font-bold text-xs transition-all cursor-pointer"
                  >
                    Cancel Download
                  </button>
                )}
              </div>
            )
          ) : (
            <div className={isForced ? "" : "space-y-2.5"}>
              <button
                type="button"
                onClick={onStartDownload}
                className="w-full py-3 rounded-2xl bg-stone-900 hover:bg-stone-800 text-stone-50 dark:bg-emerald-400 dark:hover:bg-emerald-300 dark:text-stone-950 font-extrabold text-[13px] transition-all shadow-sm active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download and Install ({updateInfo.apkSizeMb} MB)
              </button>
              {!isForced && (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onSnooze(24)}
                    className="py-2.5 px-4 rounded-2xl bg-stone-200/70 hover:bg-stone-200/90 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-stone-700 dark:text-stone-300 font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Remind Tomorrow
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="py-2.5 px-4 rounded-2xl bg-stone-100 hover:bg-stone-200/70 dark:bg-white/[0.03] dark:hover:bg-white/[0.08] border border-stone-200/80 dark:border-white/[0.08] text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 font-bold text-xs transition-all text-center cursor-pointer"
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

import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronRight, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useSyncStore } from "../../stores/syncStore";
import { useAuthStore } from "../../stores/authStore";
import { api } from "../../lib/api";
import { triggerDynamicHUD } from "../ui/dynamic-island-hud";
import { SoundFX } from "../../utils/soundEffects";

const HIDDEN_ROUTES = new Set([
  "/settings/peer-sync",
  "/wrap",
  "/replay",
  "/whats-new",
  "/",
  "/login",
  "/signup",
  "/forgot-password",
  "/onboarding",
]);

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const PeerSyncTimerPill: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const activeCode = useSyncStore((s) => s.activeCode);
  const expiresAt = useSyncStore((s) => s.expiresAt);
  const totalDurationSeconds = useSyncStore((s) => s.totalDurationSeconds);
  const pillDismissed = useSyncStore((s) => s.pillDismissed);
  const dismissPill = useSyncStore((s) => s.dismissPill);
  const clearActiveCode = useSyncStore((s) => s.clearActiveCode);

  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    expiresAt ? Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)) : 0
  );
  const [syncedInfo, setSyncedInfo] = useState<{ retrieverName?: string | null } | null>(null);

  // Prevent duplicate "Synced!" animation/HUD when both FCM and status polling fire
  const syncedHandledRef = useRef<string | null>(null);
  const syncedClearTimerRef = useRef<number | null>(null);
  const activeCodeRef = useRef<string | null>(activeCode);

  useEffect(() => {
    activeCodeRef.current = activeCode;
    if (syncedClearTimerRef.current) {
      window.clearTimeout(syncedClearTimerRef.current);
      syncedClearTimerRef.current = null;
    }
    setSyncedInfo(null);
  }, [activeCode]);

  const handleSyncCompleted = (retrieverName?: string | null) => {
    const syncedCode = activeCodeRef.current;
    if (!syncedCode || syncedHandledRef.current === syncedCode) return;
    syncedHandledRef.current = syncedCode;
    setSyncedInfo({ retrieverName });
    SoundFX.playSnapPopSound();
    triggerDynamicHUD({
      type: "success",
      label: "Synced!",
      subtitle: retrieverName
        ? `${retrieverName} imported your Peer Sync schedule`
        : "Your Peer Sync code was redeemed",
      durationMs: 4000,
    });
    if (syncedClearTimerRef.current) {
      window.clearTimeout(syncedClearTimerRef.current);
    }
    syncedClearTimerRef.current = window.setTimeout(() => {
      if (activeCodeRef.current !== syncedCode) return;
      setSyncedInfo(null);
      clearActiveCode();
    }, 2800);
  };

  useEffect(() => {
    return () => {
      if (syncedClearTimerRef.current) {
        window.clearTimeout(syncedClearTimerRef.current);
      }
    };
  }, []);

  // Live countdown synced to persisted expiresAt (continues across app close/reopen)
  useEffect(() => {
    if (!activeCode || !expiresAt) {
      setRemainingSeconds(0);
      return;
    }

    const updateRemaining = () => {
      const left = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setRemainingSeconds(left);
      if (left <= 0 && !syncedInfo) {
        clearActiveCode();
      }
      return left;
    };

    if (updateRemaining() <= 0) return;

    const interval = window.setInterval(() => {
      if (updateRemaining() <= 0) {
        window.clearInterval(interval);
      }
    }, 1000);

    return () => window.clearInterval(interval);
  }, [activeCode, expiresAt, clearActiveCode, syncedInfo]);

  // Listen for foreground FCM peer_sync_redeemed event
  useEffect(() => {
    if (!activeCode) return;
    const onRedeemed = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail || {};
      handleSyncCompleted(detail.retrieverName || null);
    };
    window.addEventListener("peer-sync-redeemed", onRedeemed);
    return () => window.removeEventListener("peer-sync-redeemed", onRedeemed);
  }, [activeCode]);

  // Poll server transfer status so single-use sync or expiry removes the pill even without FCM
  useEffect(() => {
    if (!isAuthenticated || !activeCode || !expiresAt || syncedInfo) return;
    if (Date.now() >= expiresAt) {
      clearActiveCode();
      return;
    }

    let cancelled = false;
    const checkStatus = async () => {
      if (cancelled || (typeof navigator !== "undefined" && !navigator.onLine)) return;
      try {
        const res = await api.get(`/transfer/status/${activeCode}`, {
          timeout: 4000,
          silent: true,
          skipToast: true,
        } as any);
        if (cancelled) return;
        const status = res?.data?.status;
        if (status === "synced") {
          handleSyncCompleted(res?.data?.retrieverName || null);
        } else if (status === "expired") {
          clearActiveCode();
        }
      } catch {
        // Ignore transient network errors; local expiresAt timer still governs expiry
      }
    };

    checkStatus();
    const poll = window.setInterval(checkStatus, 4500);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [isAuthenticated, activeCode, expiresAt, clearActiveCode, syncedInfo]);

  const isHiddenRoute = HIDDEN_ROUTES.has(location.pathname);
  const isShowingSynced = Boolean(syncedInfo);
  const isVisible =
    isAuthenticated &&
    !isHiddenRoute &&
    (isShowingSynced ||
      (Boolean(activeCode) && Boolean(expiresAt) && remainingSeconds > 0 && !pillDismissed));

  const total = Math.max(1, totalDurationSeconds || 300);
  const progress = Math.max(0, Math.min(1, remainingSeconds / total));
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key={isShowingSynced ? "peer-sync-synced" : "peer-sync-active"}
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.95 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          role="button"
          tabIndex={0}
          onClick={() => {
            if (!isShowingSynced) navigate("/settings/peer-sync");
          }}
          onKeyDown={(e) => {
            if (!isShowingSynced && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              navigate("/settings/peer-sync");
            }
          }}
          className={`fixed bottom-[calc(9.75rem+env(safe-area-inset-bottom,0px))] left-3 right-3 mx-auto max-w-[368px] md:mx-0 md:bottom-6 md:left-[calc(16rem+1.5rem)] md:right-auto md:w-[min(368px,calc(100vw-16rem-16.5rem))] xl:left-[calc(50%+8rem)] xl:-translate-x-1/2 z-[46] rounded-2xl px-3.5 py-2.5 flex items-center gap-3 cursor-pointer active:scale-[0.985] transition-colors ${
            isShowingSynced
              ? "bg-emerald-50 text-emerald-950 border-2 border-emerald-700 shadow-[4px_4px_0px_0px_#065f46] dark:bg-[#0d2217] dark:text-emerald-50 dark:border-emerald-400/50 dark:shadow-[0_12px_28px_rgba(0,0,0,0.55)]"
              : "bg-white text-slate-900 border-2 border-slate-900 shadow-[4px_4px_0px_0px_#0f172a] dark:bg-[#111814] dark:text-white dark:border-white/20 dark:shadow-[0_12px_28px_rgba(0,0,0,0.55)]"
          }`}
        >
          {isShowingSynced ? (
            <>
              {/* Animated Sync Arrows + Popping Checkmark Badge */}
              <div className="relative w-[42px] h-[42px] shrink-0 flex items-center justify-center">
                <motion.svg
                  viewBox="0 0 44 44"
                  className="w-[42px] h-[42px]"
                  initial={{ rotate: -140, opacity: 0.4 }}
                  animate={{ rotate: 0, opacity: 1 }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                >
                  <path
                    d="M10 17A13 13 0 0 1 32 11"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    className="text-sky-600 dark:text-sky-400"
                  />
                  <path
                    d="M30.5 7.5L33 11.5L28.5 12.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-sky-600 dark:text-sky-400"
                  />
                  <path
                    d="M34 27A13 13 0 0 1 12 33"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    className="text-sky-600 dark:text-sky-400"
                  />
                  <path
                    d="M13.5 36.5L11 32.5L15.5 31.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="text-sky-600 dark:text-sky-400"
                  />
                </motion.svg>
                <motion.div
                  initial={{ scale: 0.2, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.16, type: "spring", stiffness: 360, damping: 18 }}
                  className="absolute w-[22px] h-[22px] rounded-full bg-emerald-600 dark:bg-emerald-500 flex items-center justify-center shadow-xs"
                >
                  <svg viewBox="0 0 20 20" className="preserve-dark w-3.5 h-3.5 text-white">
                    <motion.path
                      d="M5 10.5L8.5 14L15 7"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ delay: 0.25, duration: 0.3, ease: "easeOut" }}
                    />
                  </svg>
                </motion.div>
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-extrabold tracking-tight truncate">
                  Timetable Synced
                </div>
                <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-200/80 truncate">
                  {syncedInfo?.retrieverName
                    ? `Imported by ${syncedInfo.retrieverName}`
                    : "Peer Sync code redeemed"}
                </p>
              </div>
            </>
          ) : (
            <>
              {/* Circular progress countdown */}
              <div className="relative w-[40px] h-[40px] shrink-0 flex items-center justify-center">
                <svg className="w-[40px] h-[40px] -rotate-90" viewBox="0 0 40 40">
                  <circle
                    cx="20"
                    cy="20"
                    r={radius}
                    fill="none"
                    className="stroke-slate-200 dark:stroke-white/15"
                    strokeWidth="3.2"
                  />
                  <circle
                    cx="20"
                    cy="20"
                    r={radius}
                    fill="none"
                    className="stroke-emerald-600 dark:stroke-[#34d399] transition-[stroke-dashoffset] duration-700 ease-linear"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
                  {formatTimer(remainingSeconds)}
                </span>
              </div>

              {/* Code & status label */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-extrabold tracking-tight truncate text-slate-900 dark:text-white">
                    Peer Sync · {activeCode}
                  </span>
                </div>
                <p className="text-[11px] font-medium text-slate-600 dark:text-white/70 truncate">
                  Tap to return · Single-use code active
                </p>
              </div>

              {/* Redirect chevron & cross dismiss */}
              <div className="flex items-center gap-1 shrink-0">
                <ChevronRight className="w-4 h-4 text-slate-500 dark:text-white/60" />
                <button
                  type="button"
                  aria-label="Dismiss Peer Sync timer"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissPill();
                  }}
                  className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/10 dark:hover:bg-white/20 dark:text-white/75 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

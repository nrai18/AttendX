import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, ArrowRight, ArrowLeft, Sparkles, Compass, Share2, Play, Pause } from "lucide-react";
import {
  APP_TOUR_STEPS,
  getCurrentAppVersion,
  hasLocallyCompletedAppTour,
  useTourStore,
} from "../../stores/tourStore";
import { useAuthStore } from "../../stores/authStore";
import { useOverlayQueueStore } from "../../stores/overlayQueueStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useScrollLock } from "../../hooks/useScrollLock";
import { shareAttendXApp } from "../../utils/shareApp";
import { api } from "../../lib/api";

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export const AppTourOverlay: React.FC<{ disabled?: boolean }> = ({ disabled = false }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hydrated = useAuthStore((s) => s._hasHydrated);
  const user = useAuthStore((s) => s.user);
  const versionGateCleared = useOverlayQueueStore((s) => s.versionGateCleared);
  const profileResolved = useOverlayQueueStore((s) => s.profileResolved);
  const activeOverlay = useOverlayQueueStore((s) => s.activeOverlay);
  const releaseOverlay = useOverlayQueueStore((s) => s.releaseOverlay);
  const markTourResolved = useOverlayQueueStore((s) => s.markTourResolved);
  const {
    isEntryOpen,
    isTourActive,
    stepIndex,
    mode,
    maybePromptTour,
    dismissPrompt,
    startTour,
    nextStep,
    prevStep,
    goToStep,
    endTour,
  } = useTourStore();

  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [activeTabRect, setActiveTabRect] = useState<RectBox | null>(null);
  const [isTargetSettled, setIsTargetSettled] = useState(false);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);
  const currentStep = APP_TOUR_STEPS[stepIndex];
  const currentDurationMs = currentStep?.durationMs ?? 4200;

  // Auto-prompt tour (Priority 2: strictly AFTER Version Gate (0) and Personal Details (1) settle)
  useEffect(() => {
    if (!hydrated || !isAuthenticated) return;
    if (disabled || !versionGateCleared) {
      releaseOverlay("tour");
      return;
    }
    const p = location.pathname;
    if (
      p.startsWith("/wrap") ||
      p.startsWith("/replay") ||
      p.startsWith("/whats-new") ||
      p === "/login" ||
      p === "/signup" ||
      p === "/"
    ) {
      return;
    }
    // Never mark tour resolved while the entry prompt or any tour step (1..18) is open
    if (isEntryOpen || isTourActive) return;
    if (!profileResolved || (activeOverlay && activeOverlay !== "tour")) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      markTourResolved(true);
      return;
    }

    if (user?.hasTakenAppTour === true || hasLocallyCompletedAppTour(user?.id)) {
      if (user && user.hasTakenAppTour !== true) {
        useAuthStore.getState().setUser({ ...user, hasTakenAppTour: true });
        api
          .patch("/users/onboarding-status", { hasTakenAppTour: true }, { silent: true, skipToast: true } as any)
          .catch(() => {});
      }
      markTourResolved(true);
      return;
    }

    let cancelled = false;
    const t = window.setTimeout(async () => {
      if (cancelled) return;
      const latestTour = useTourStore.getState();
      if (latestTour.isEntryOpen || latestTour.isTourActive) return;

      if (user?.hasTakenAppTour === false) {
        maybePromptTour("onboarding", { hasTakenAppTour: false });
        return;
      }

      // Existing persisted sessions may not have hasTakenAppTour cached yet; verify from DB
      try {
        const res = await api.get("/users/onboarding-status", {
          silent: true,
          skipToast: true,
          timeout: 6000,
        } as any);
        if (cancelled) return;
        const freshTour = useTourStore.getState();
        if (freshTour.isEntryOpen || freshTour.isTourActive) return;
        const taken = Boolean(res.data?.hasTakenAppTour);
        const latestAuth = useAuthStore.getState();
        if (latestAuth.user) {
          latestAuth.setUser({ ...latestAuth.user, hasTakenAppTour: taken });
        }
        if (!taken) {
          maybePromptTour("onboarding", { hasTakenAppTour: false });
        } else {
          markTourResolved(true);
        }
      } catch {
        markTourResolved(true);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [
    hydrated,
    isAuthenticated,
    user?.hasTakenAppTour,
    disabled,
    versionGateCleared,
    isEntryOpen,
    isTourActive,
    location.pathname,
    maybePromptTour,
    profileResolved,
    activeOverlay,
    releaseOverlay,
    markTourResolved,
  ]);

  // 1. Navigate to the step's route, scroll target into view, and wait until settled BEFORE drawing the box
  useEffect(() => {
    if (!isTourActive || !currentStep || disabled) {
      setTargetRect(null);
      setActiveTabRect(null);
      setIsTargetSettled(false);
      return;
    }

    setIsTargetSettled(false);
    setTargetRect(null);
    setActiveTabRect(null);

    if (location.pathname !== currentStep.route) {
      navigate(currentStep.route);
    }

    const actionToFire = currentStep.preAction || "tour-close-ai";
    window.dispatchEvent(new CustomEvent(actionToFire));

    let didScroll = false;
    let settled = false;
    let settleTimer: number | null = null;
    let stabilityTimer: number | null = null;

    const findVisibleEl = (): HTMLElement | null => {
      const candidates = currentStep.selector.split(",").map((s) => s.trim());
      for (const sel of candidates) {
        const els = Array.from(document.querySelectorAll(sel)) as HTMLElement[];
        const visible = els.find((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (visible) return visible;
      }
      return null;
    };

    const measureRect = (el: HTMLElement | null) => {
      const tabEl = document.querySelector('[data-tour="active-bottom-tab"]') as HTMLElement | null;
      if (tabEl) {
        const tr = tabEl.getBoundingClientRect();
        if (tr.width > 0 && tr.height > 0) {
          setActiveTabRect({
            top: tr.top - 2,
            left: tr.left - 2,
            width: tr.width + 4,
            height: tr.height + 4,
          });
        } else {
          setActiveTabRect(null);
        }
      } else {
        setActiveTabRect(null);
      }

      if (!el) {
        setTargetRect(null);
        return;
      }
      const vpH = window.innerHeight;
      const vpW = window.innerWidth;
      const hasBottomTab = Boolean(tabEl && tabEl.getBoundingClientRect().height > 0);
      const minTop = currentStep.route === "/wrap" ? 56 : 12;
      const maxBottom = hasBottomTab ? Math.max(160, vpH - 84) : vpH - 12;
      const r = el.getBoundingClientRect();
      const pad = 6;
      const left = Math.max(8, r.left - pad);
      const right = Math.min(vpW - 8, r.right + pad);
      const top = Math.max(minTop, Math.min(maxBottom - 44, r.top - pad));
      const desiredBottom = Math.min(maxBottom, r.bottom + pad);
      const maxAllowedHeight = Math.max(140, vpH * 0.68);
      const height = Math.max(44, Math.min(desiredBottom - top, maxAllowedHeight));
      setTargetRect({
        top,
        left,
        width: Math.max(48, right - left),
        height,
      });
    };

    const scrollElIntoCenter = (el: HTMLElement) => {
      try {
        el.scrollIntoView({ behavior: "auto", block: "center" });
      } catch {}
      try {
        const r = el.getBoundingClientRect();
        const vpH = window.innerHeight;
        if (r.top < 56 || r.bottom > vpH - 96) {
          const curY = window.scrollY || document.documentElement.scrollTop || 0;
          const targetY = Math.max(0, curY + r.top - vpH * 0.28);
          window.scrollTo({ top: targetY, behavior: "auto" });
        }
      } catch {}
    };

    const waitForScrollSettle = (initialEl: HTMLElement) => {
      let prevTop = initialEl.getBoundingClientRect().top;
      let stableCount = 0;
      const startedAt = Date.now();

      stabilityTimer = window.setInterval(() => {
        const currentEl = findVisibleEl() || initialEl;
        const r = currentEl.getBoundingClientRect();
        const inView = r.bottom > 60 && r.top < window.innerHeight - 90;
        if (!inView && Date.now() - startedAt < 700) {
          scrollElIntoCenter(currentEl);
        }
        const isStable = Math.abs(r.top - prevTop) < 2;
        prevTop = r.top;

        if ((isStable && inView) || Date.now() - startedAt >= 950) {
          if (isStable) {
            stableCount += 1;
          }
          if (stableCount >= 2 || Date.now() - startedAt >= 950) {
            if (stabilityTimer !== null) window.clearInterval(stabilityTimer);
            stabilityTimer = null;
            measureRect(currentEl);
            settled = true;
            setIsTargetSettled(true);
          }
        } else {
          stableCount = 0;
        }
      }, 90);
    };

    const pollAndScroll = () => {
      const el = findVisibleEl();
      if (!el) return false;
      if (!didScroll) {
        didScroll = true;
        scrollElIntoCenter(el);
        settleTimer = window.setTimeout(() => {
          const freshEl = findVisibleEl() || el;
          scrollElIntoCenter(freshEl);
          waitForScrollSettle(freshEl);
        }, 140);
      } else if (settled) {
        measureRect(el);
      }
      return true;
    };

    // Poll briefly until route/modal mounts & finishes initial layout, then scroll & wait for scroll stability
    let attempts = 0;
    let finderInterval: number | null = null;
    const startDelay = window.setTimeout(() => {
      finderInterval = window.setInterval(() => {
        attempts += 1;
        if (pollAndScroll() || attempts >= 16) {
          if (finderInterval !== null) window.clearInterval(finderInterval);
          finderInterval = null;
          if (!didScroll) {
            settled = true;
            setIsTargetSettled(true);
          }
        }
      }, 100);
    }, 220);

    const onResizeOrScroll = () => {
      if (settled) measureRect(findVisibleEl());
    };
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);

    return () => {
      window.clearTimeout(startDelay);
      if (finderInterval !== null) window.clearInterval(finderInterval);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      if (stabilityTimer !== null) window.clearInterval(stabilityTimer);
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [isTourActive, currentStep, navigate, disabled]);

  // 2. Auto-advance slideshow ONLY AFTER the target has scrolled & settled (pause on the final slide for user action)
  useEffect(() => {
    if (!isTourActive || !isAutoPlaying || !isTargetSettled || disabled) return;
    if (stepIndex + 1 >= APP_TOUR_STEPS.length) return;
    const timer = window.setTimeout(() => {
      nextStep();
    }, currentDurationMs);
    return () => window.clearTimeout(timer);
  }, [isTourActive, isAutoPlaying, isTargetSettled, stepIndex, currentDurationMs, disabled, nextStep]);

  useScrollLock(Boolean(!disabled && isEntryOpen && !isTourActive));

  useEffect(() => {
    if (disabled || (!isEntryOpen && !isTourActive)) return;
    const unregister = useBackHandlerStore.getState().register(() => {
      endTour();
      return true;
    });
    return () => unregister();
  }, [disabled, isEntryOpen, isTourActive, endTour]);

  if (disabled || !versionGateCleared || typeof document === "undefined") return null;

  const currentVersion = getCurrentAppVersion();

  // Compute tooltip position relative to targetRect and clamp strictly inside viewport
  const vpH = typeof window !== "undefined" ? window.innerHeight : 800;
  const vpW = typeof window !== "undefined" ? window.innerWidth : 400;
  const placeAbove = targetRect ? targetRect.top > vpH * 0.48 : false;
  const rawTooltipTop = targetRect
    ? placeAbove
      ? targetRect.top - 196
      : targetRect.top + targetRect.height + 14
    : vpH * 0.34;
  const bottomReserve = activeTabRect ? 255 : 220;
  const tooltipTop = Math.max(56, Math.min(vpH - bottomReserve, rawTooltipTop));
  const arrowLeft = targetRect
    ? Math.min(vpW - 44, Math.max(28, targetRect.left + targetRect.width / 2 - 8))
    : vpW / 2 - 8;

  return createPortal(
    <>
      {/* 1. Entry Sheet ("Upgraded For Your Everyday" / "Welcome to AttendX") */}
      <AnimatePresence>
        {isEntryOpen && !isTourActive && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10040] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
          >
            <motion.div
              initial={{ y: 72, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 72, opacity: 0 }}
              transition={{ type: "spring", stiffness: 290, damping: 26 }}
              className="relative w-full sm:max-w-md max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top,0px))] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#0e1411] text-slate-900 dark:text-white border border-black/10 dark:border-white/15 shadow-2xl pb-[env(safe-area-inset-bottom,0px)]"
            >
              <button
                type="button"
                onClick={dismissPrompt}
                aria-label="Close tour prompt"
                className="preserve-dark absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer transition"
              >
                <X className="w-4 h-4" />
              </button>

              {/* Visual Preview Header */}
              <div className="preserve-dark p-5 pb-4 bg-gradient-to-br from-[#0e2618] via-[#122e1d] to-[#0a140f] text-white">
                <div className="rounded-2xl bg-black/40 border border-emerald-400/25 p-3.5 space-y-2.5 shadow-inner">
                  <div className="flex items-center justify-between text-[10px] font-mono text-emerald-300">
                    <span className="inline-flex items-center gap-1 font-bold">
                      <Sparkles className="w-3 h-3" />
                      ATTENDX v{currentVersion}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 text-[#80ED99] font-bold">
                      LIVE SYNC
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white/[0.06] p-2">
                      <div className="text-[9px] font-mono text-white/60">TODAY</div>
                      <div className="text-xs font-bold text-[#80ED99]">1-Tap Mark</div>
                    </div>
                    <div className="rounded-xl bg-white/[0.06] p-2">
                      <div className="text-[9px] font-mono text-white/60">FORECAST</div>
                      <div className="text-xs font-bold text-white">Safe Bunks</div>
                    </div>
                    <div className="rounded-xl bg-white/[0.06] p-2">
                      <div className="text-[9px] font-mono text-white/60">REPLAY</div>
                      <div className="text-xs font-bold text-amber-300">Pulse Grid</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-5 sm:p-6 text-center space-y-3">
                <h3 className="text-2xl font-black tracking-tight leading-tight">
                  {mode === "onboarding" ? "Welcome to " : "Upgraded For "}
                  <span className="text-emerald-600 dark:text-[#80ED99]">
                    {mode === "onboarding" ? "AttendX" : "Your Everyday"}
                  </span>
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-white/70 leading-relaxed">
                  From offline-first attendance marking to smart bunk forecasting and Semester Replay, take a quick guided tour.
                </p>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => startTour(mode)}
                    className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 dark:bg-[#80ED99] dark:hover:bg-[#6ee755] text-white dark:text-[#07110c] font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer transition shadow-sm"
                  >
                    <Compass className="w-4 h-4" />
                    <span>Take a tour</span>
                  </button>
                  <button
                    type="button"
                    onClick={dismissPrompt}
                    className="w-full py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200/80 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-white/80 font-bold text-xs cursor-pointer transition"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. Interactive Spotlight Coachmarks */}
      <AnimatePresence>
        {isTourActive && currentStep && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10050] pointer-events-auto"
          >
            {/* 4-slice spotlight backdrop around targetRect (no layout CSS transitions so 60fps scrolling has zero lag) */}
            {isTargetSettled && targetRect ? (
              <>
                <div
                  className="fixed left-0 right-0 top-0 bg-black/55"
                  style={{ height: targetRect.top }}
                />
                <div
                  className="fixed left-0 right-0 bg-black/55"
                  style={{
                    top: targetRect.top + targetRect.height,
                    bottom: activeTabRect ? 80 : 0,
                  }}
                />
                <div
                  className="fixed left-0 bg-black/55"
                  style={{
                    top: targetRect.top,
                    height: targetRect.height,
                    width: targetRect.left,
                  }}
                />
                <div
                  className="fixed right-0 bg-black/55"
                  style={{
                    top: targetRect.top,
                    height: targetRect.height,
                    left: targetRect.left + targetRect.width,
                  }}
                />
                <motion.div
                  key={`ring-${currentStep.id}`}
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="fixed rounded-2xl pointer-events-none border-2 border-[#80ED99] shadow-[0_0_0_2px_rgba(128,237,153,0.22),0_0_24px_rgba(128,237,153,0.5)]"
                  style={{
                    top: targetRect.top,
                    left: targetRect.left,
                    width: targetRect.width,
                    height: targetRect.height,
                  }}
                />
              </>
            ) : (
              <div className="fixed inset-0 bg-black/45" />
            )}

            {/* Highlighted active BottomNav tab indicator when visible on mobile */}
            {isTargetSettled && activeTabRect && (
              <motion.div
                key={`tab-ring-${currentStep.id}`}
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="fixed z-[10055] rounded-full pointer-events-none border-2 border-emerald-500/85 bg-emerald-500/12 shadow-[0_0_16px_rgba(16,185,129,0.38)] dark:border-[#80ED99]/80 dark:bg-[#80ED99]/12 dark:shadow-[0_0_14px_rgba(128,237,153,0.45)]"
                style={{
                  top: activeTabRect.top,
                  left: activeTabRect.left,
                  width: activeTabRect.width,
                  height: activeTabRect.height,
                }}
              />
            )}

            {/* Always-accessible floating Skip button */}
            <button
              type="button"
              onClick={endTour}
              className="fixed top-[max(1rem,calc(env(safe-area-inset-top,0px)+0.75rem))] right-4 z-[10060] px-3.5 py-1.5 rounded-full bg-white/95 hover:bg-white text-slate-900 border border-black/15 shadow-[0_4px_14px_rgba(0,0,0,0.14)] dark:bg-[#101814]/90 dark:hover:bg-[#17231d] dark:text-white dark:border-white/20 dark:shadow-[0_4px_14px_rgba(0,0,0,0.45)] text-xs font-extrabold backdrop-blur-md cursor-pointer transition active:scale-95"
            >
              Skip
            </button>

            {/* Anchored Pointer Arrow outside transformed motion.div */}
            {isTargetSettled && targetRect && (
              <div
                className={`fixed z-[10061] w-3.5 h-3.5 rotate-45 bg-white dark:bg-[#101814] border-black/10 dark:border-white/15 pointer-events-none ${
                  placeAbove ? "border-r border-b" : "border-l border-t"
                }`}
                style={{
                  left: arrowLeft,
                  top: placeAbove
                    ? targetRect.top - 22
                    : targetRect.top + targetRect.height + 7,
                }}
              />
            )}

            {/* Anchored Tooltip Card — shown ONLY after reaching & settling on the target */}
            {isTargetSettled && (
              <motion.div
                key={currentStep.id}
                initial={{ opacity: 0, y: placeAbove ? 12 : -12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="fixed z-[10060] left-4 right-4 sm:left-1/2 sm:-translate-x-1/2 sm:w-[360px] max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-2xl bg-white dark:bg-[#101814] text-slate-900 dark:text-white border border-black/10 dark:border-white/15 p-4 shadow-2xl space-y-2.5"
                style={{ top: tooltipTop }}
              >

              {/* Dynamic-timing node indicators */}
              <div className="flex items-center gap-1 pt-0.5">
                {APP_TOUR_STEPS.map((step, idx) => {
                  const isActive = idx === stepIndex;
                  const isCompleted = idx < stepIndex;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => goToStep(idx)}
                      aria-label={`Go to ${step.title}`}
                      className={`relative h-1.5 rounded-full overflow-hidden transition-all duration-300 cursor-pointer ${
                        isActive
                          ? "flex-[2.4] bg-slate-200 dark:bg-white/15"
                          : isCompleted
                            ? "flex-1 bg-emerald-500/80 dark:bg-[#80ED99]/75"
                            : "flex-1 bg-slate-200/80 dark:bg-white/15 hover:bg-slate-300 dark:hover:bg-white/25"
                      }`}
                    >
                      {isActive && isAutoPlaying && isTargetSettled && stepIndex + 1 < APP_TOUR_STEPS.length && (
                        <motion.span
                          key={`node-fill-${step.id}`}
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: 1 }}
                          transition={{ duration: currentDurationMs / 1000, ease: "linear" }}
                          className="absolute inset-0 bg-emerald-500 dark:bg-[#80ED99] origin-left rounded-full"
                        />
                      )}
                      {isActive && (!isAutoPlaying || !isTargetSettled || stepIndex + 1 >= APP_TOUR_STEPS.length) && (
                        <span className="absolute inset-0 bg-emerald-500 dark:bg-[#80ED99] rounded-full" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-emerald-600 dark:text-[#80ED99] font-bold">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  AttendX Guide
                </span>
                <div className="flex items-center gap-3">
                  {stepIndex + 1 < APP_TOUR_STEPS.length && (
                    <button
                      type="button"
                      onClick={() => setIsAutoPlaying((p) => !p)}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-white/70 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      aria-label={isAutoPlaying ? "Pause slideshow" : "Play slideshow"}
                    >
                      {isAutoPlaying ? (
                        <>
                          <Pause className="w-3 h-3" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" />
                          <span>Play</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={endTour}
                    className="text-slate-500 dark:text-white/55 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Skip tour
                  </button>
                </div>
              </div>

              <h4 className="text-base font-black tracking-tight">{currentStep.title}</h4>
              <p className="text-xs text-slate-600 dark:text-white/75 leading-relaxed">
                {currentStep.description}
              </p>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div>
                  {stepIndex > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAutoPlaying(false);
                        prevStep();
                      }}
                      className="px-3 py-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-700 dark:text-white font-bold text-xs flex items-center gap-1 cursor-pointer transition"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {stepIndex + 1 >= APP_TOUR_STEPS.length && (
                    <button
                      type="button"
                      onClick={() => {
                        void shareAttendXApp();
                      }}
                      className="px-3.5 py-2 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-800 dark:text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share App</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={nextStep}
                    className="px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 dark:bg-[#80ED99] dark:hover:bg-[#6ee755] text-white dark:text-[#07110c] font-extrabold text-xs flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <span>
                      {stepIndex + 1 >= APP_TOUR_STEPS.length ? "Got it" : "Next"}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              </motion.div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  );
};

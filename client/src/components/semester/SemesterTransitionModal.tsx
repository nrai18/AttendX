import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { useScrollLock } from "../../hooks/useScrollLock";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { useCacheStore } from "../../stores/cacheStore";
import { SoundFX } from "../../utils/soundEffects";
import { triggerDynamicHUD } from "../ui/dynamic-island-hud";
import { triggerShockwaveCelebration } from "../ui/shockwave-celebration";
import { hapticSuccess } from "../../utils/haptics";
import {
  GraduationCap,
  ArrowRight,
  ArrowUpRight,
  RotateCcw,
  Sparkles,
  Loader2,
  X,
  CheckCircle2,
  Calendar,
} from "lucide-react";

interface TransitionStatus {
  hasActiveSemester: boolean;
  activeSemester?: {
    id: string;
    name: string;
    startDate: string;
    endDate: string;
  };
  currentSemesterNumber?: number;
  currentYearName?: string;
  isSemesterEnded?: boolean;
  isTeachingEnded?: boolean;
  lastTeachingDate?: string | null;
  transitionStage?: string;
  stageTitle?: string;
  stageSubtitle?: string;
  stageMessage?: string;
  shouldShowBanner?: boolean;
  shouldPromptTransition?: boolean;
  nextSemesterStartFormatted?: string;
  nextSemester?: {
    semesterNumber: number;
    yearNumber: number;
    yearName: string;
    name: string;
    semesterType: "odd" | "even";
    year: number;
    suggestedStartDate: string;
    suggestedEndDate: string;
  };
}

interface SemesterTransitionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialStatus?: TransitionStatus | null;
}

export const SemesterTransitionModal: React.FC<SemesterTransitionModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialStatus
}) => {
  useScrollLock(isOpen);
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) return;
    const unregister = useBackHandlerStore.getState().register(() => {
      onClose();
      return true;
    });
    return () => unregister();
  }, [isOpen, onClose]);
  const resolvedInitial =
    initialStatus || (useCacheStore.getState().semester?.transitionStatus as TransitionStatus | undefined) || null;
  const [loadingStatus, setLoadingStatus] = useState(!resolvedInitial?.nextSemester);
  const [status, setStatus] = useState<TransitionStatus | null>(resolvedInitial);

  // Form states
  const [nextName, setNextName] = useState(resolvedInitial?.nextSemester?.name || "");
  const [startDate, setStartDate] = useState(resolvedInitial?.nextSemester?.suggestedStartDate || "");
  const [endDate, setEndDate] = useState(resolvedInitial?.nextSemester?.suggestedEndDate || "");
  const [wipeOldData, setWipeOldData] = useState(true);
  const [autoSyncTemplates, setAutoSyncTemplates] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const fetchStatus = async (background = false) => {
    const cachedTr = useCacheStore.getState().semester?.transitionStatus as TransitionStatus | undefined;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const cachedSem = useCacheStore.getState().semester?.activeSemester;
      if (cachedTr?.hasActiveSemester) {
        setStatus(cachedTr);
        if (cachedTr.nextSemester) {
          setNextName(cachedTr.nextSemester.name);
          setStartDate(cachedTr.nextSemester.suggestedStartDate);
          setEndDate(cachedTr.nextSemester.suggestedEndDate);
        }
      } else if (cachedSem) {
        setStatus({
          hasActiveSemester: true,
          activeSemester: cachedSem,
        });
      }
      setLoadingStatus(false);
      return;
    }
    try {
      if (!background) setLoadingStatus(true);
      const res = await api.get("/semesters/transition-status", { silent: true, skipToast: true } as any);
      setStatus(res.data);
      if (res.data?.nextSemester) {
        setNextName(res.data.nextSemester.name);
        setStartDate(res.data.nextSemester.suggestedStartDate);
        setEndDate(res.data.nextSemester.suggestedEndDate);
      }
    } catch (err) {
      console.error("Failed to fetch semester transition status:", err);
      const cachedSem = useCacheStore.getState().semester?.activeSemester;
      if (!status && cachedSem) {
        setStatus({
          hasActiveSemester: true,
          activeSemester: cachedSem,
        });
      }
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const candidate =
        initialStatus?.nextSemester
          ? initialStatus
          : (useCacheStore.getState().semester?.transitionStatus as TransitionStatus | undefined);
      if (candidate?.nextSemester) {
        setStatus(candidate);
        setNextName(candidate.nextSemester.name);
        setStartDate(candidate.nextSemester.suggestedStartDate);
        setEndDate(candidate.nextSemester.suggestedEndDate);
        setLoadingStatus(false);
        if (!initialStatus?.nextSemester) {
          fetchStatus(true);
        }
      } else {
        fetchStatus(false);
      }
    }
  }, [isOpen, initialStatus]);

  if (!isOpen) return null;

  const handleTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const msg = "Internet connection required to transition to the next semester.";
      setError(msg);
      toast.error(msg);
      return;
    }
    setIsSubmitting(true);

    try {
      const transitionPayload = {
        nextName,
        startDate,
        endDate,
        semesterNumber: status?.nextSemester?.semesterNumber,
        wipeOldData,
        autoSyncCalendar: autoSyncTemplates,
        autoSyncHolidays: autoSyncTemplates
      };
      const res = await api.post("/semesters/transition", transitionPayload);

      const newSemester = res.data?.semester || {
        id: res.data?.id || `temp-sem-${Date.now()}`,
        name: nextName,
        startDate,
        endDate,
        isActive: true,
      };

      // Clear domain cache while preserving notification preferences, keeping summaries paused until new semester commences with active timetable & attendance
      useCacheStore.getState().clearCache(true);
      useCacheStore.getState().prepareNewSemesterPause(newSemester.id);

      // Immediately activate new semester in frontend stores
      if (newSemester) {
        useAttendanceStore.setState({
          activeSemesterId: newSemester.id,
          hasActiveSemester: true,
          subjects: [],
          totalAttended: 0,
          totalClasses: 0,
          overallPercentage: 0,
        });
        useCacheStore.getState().setCache("semester", {
          activeSemester: newSemester,
        });
        useCacheStore.getState().setCache("timetable", {
          activeSemester: newSemester,
          slots: [],
        });
        useCacheStore.getState().setCache("subjects", {
          stats: [],
          activeSemesterId: newSemester.id,
        });
      }

      try {
        const isTransitionOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
        if (isTransitionOnline) {
          const { useOfflineStore } = await import("../../stores/offlineStore");
          useOfflineStore.getState().clearQueue();
        }
        const { Preferences } = await import("@capacitor/preferences");
        const transitionKeys = [
          "attendx-attendance-cache",
          "attendx-api-cache",
          "attendx-sync-storage",
          ...(isTransitionOnline ? ["attendx-offline-queue"] : []),
        ];
        for (const k of transitionKeys) {
          Preferences.remove({ key: k }).catch(() => {});
          localStorage.removeItem(k);
        }
      } catch (e) {}

      SoundFX.playShockwaveSound();
      hapticSuccess();
      triggerDynamicHUD({ type: "cap", label: `Welcome to ${nextName}!` });
      triggerShockwaveCelebration({
        title: `Welcome to ${nextName}!`,
        subtitle: "Semester Transition Activated",
      });

      if (onSuccess) onSuccess();
      onClose();
      useAttendanceStore.getState().invalidateInFlightStats();
      useAttendanceStore.getState().fetchStats(true);
      window.dispatchEvent(new Event("semester-updated"));
      window.dispatchEvent(new Event("attendance-updated"));
      window.dispatchEvent(new Event("timetable-updated"));
      window.dispatchEvent(new Event("events-updated"));
      import("../../services/NotificationService")
        .then((m) => m.NotificationService.autoScheduleFromTimetable())
        .catch(() => {});
    } catch (err: any) {
      console.error("Failed to transition semester:", err);
      setError(err?.response?.data?.message || err?.message || "Failed to complete semester transition.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (typeof document === "undefined") return null;

  const stageBadge =
    status?.transitionStage === "all_done"
      ? { label: "Vacation Active", cls: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25" }
      : status?.transitionStage === "labs_remaining"
        ? { label: "Labs Final Lap", cls: "bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25" }
        : status?.transitionStage === "exams_remaining"
          ? { label: "Exams Window", cls: "bg-sky-500/12 text-sky-800 dark:text-sky-300 border-sky-500/25" }
          : { label: "New Term Setup", cls: "bg-stone-500/10 text-stone-700 dark:text-stone-300 border-stone-500/20" };

  return createPortal(
    <div
      className="fixed inset-0 z-[9995] flex items-end sm:items-center justify-center px-2.5 sm:p-4 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] bg-stone-950/45 dark:bg-black/75 backdrop-blur-md animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        className="relative w-full max-w-md bg-[#fafaf8] dark:bg-[#0d100f] text-stone-900 dark:text-stone-100 border border-stone-200/90 dark:border-white/[0.1] rounded-3xl shadow-[0_24px_60px_-15px_rgba(15,23,42,0.28)] dark:shadow-[0_24px_70px_-15px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col max-h-[calc(100dvh-1.25rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] sm:max-h-[88dvh]"
        style={{ fontFamily: "'Plus Jakarta Sans', 'Geist', sans-serif" }}
      >
        {/* Subtle top accent band */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-amber-500/[0.07] via-emerald-500/[0.03] to-transparent dark:from-emerald-400/[0.06] dark:via-amber-400/[0.02] dark:to-transparent" />

        {/* Header */}
        <div className="relative px-4 sm:px-5 pt-4 pb-3.5 border-b border-stone-200/80 dark:border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100/90 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-500/30 flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold tracking-wide uppercase mb-1 ${stageBadge.cls}`}
              >
                {stageBadge.label}
              </span>
              <h2 className="text-[17px] sm:text-lg font-extrabold text-stone-900 dark:text-stone-50 tracking-tight leading-snug">
                {status?.transitionStage === "all_done"
                  ? "All Exams Done — Vacation!"
                  : status?.transitionStage === "labs_remaining"
                    ? "End-Sem Done · Labs Left"
                    : status?.transitionStage === "exams_remaining"
                      ? "Classes Done · Exams Left"
                      : "Start Next Semester"}
              </h2>
              <p className="text-xs text-stone-600 dark:text-stone-400 mt-0.5 leading-snug">
                {status?.nextSemesterStartFormatted
                  ? `Next semester begins on ${status.nextSemesterStartFormatted}.`
                  : "Prepare your schedule & calendar for the upcoming term."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-2 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 bg-stone-200/60 hover:bg-stone-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] border border-stone-300/60 dark:border-white/[0.08] rounded-full transition-colors cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 sm:space-y-4 flex-1 min-h-0">
          {loadingStatus ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-stone-500 dark:text-stone-400">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600 dark:text-emerald-400" />
              <p className="text-xs font-semibold">Loading semester timeline...</p>
            </div>
          ) : (
            <form onSubmit={handleTransition} id="transition-form" className="space-y-3.5 sm:space-y-4">
              {/* Unified Term Progression & Milestone Card */}
              <div className="rounded-2xl bg-stone-100/90 dark:bg-white/[0.035] border border-stone-200/90 dark:border-white/[0.08] p-3.5">
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-stone-400 dark:bg-stone-500 shrink-0" />
                      Completed
                    </span>
                    <p className="text-xs sm:text-[13px] font-bold text-stone-800 dark:text-stone-200 leading-snug break-words">
                      {status?.activeSemester?.name || "Current Semester"}
                    </p>
                  </div>

                  <div className="w-7 h-7 rounded-full bg-white dark:bg-emerald-500/15 border border-stone-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 shadow-2xs">
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>

                  <div className="min-w-0 text-right">
                    <span className="inline-flex items-center justify-end gap-1.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider mb-0.5">
                      Upcoming
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                    </span>
                    <p className="text-xs sm:text-[13px] font-bold text-emerald-700 dark:text-emerald-300 leading-snug break-words">
                      {nextName || "Next Semester"}
                    </p>
                  </div>
                </div>

                {status?.stageMessage && (
                  <div className="mt-3 pt-2.5 border-t border-stone-200/80 dark:border-white/[0.07] flex items-start gap-2 text-[11.5px] leading-relaxed text-stone-700 dark:text-stone-300 font-medium">
                    <Calendar className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span>{status.stageMessage}</span>
                  </div>
                )}
              </div>

              {error && (
                <div className="p-3 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-2xl text-rose-700 dark:text-rose-300 text-xs font-semibold">
                  {error}
                </div>
              )}

              {/* Pre-Wipe Semester Wrap Reminder */}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate("/wrap");
                }}
                className="w-full p-3 rounded-2xl bg-[#f3fae8] hover:bg-[#e8f6d3] border border-[#84cc16]/45 text-stone-900 dark:bg-[#141c11] dark:hover:bg-[#192415] dark:border-[#a3e635]/30 dark:text-stone-100 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer group shadow-2xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#1b2e0a] text-[#bef264] dark:bg-[#a3e635]/15 dark:text-[#bef264] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-stone-900 dark:text-stone-50 leading-snug">
                      Save {status?.activeSemester?.name || "Semester"} Replay first
                    </p>
                    <p className="text-[11px] text-stone-600 dark:text-stone-400 mt-0.5 leading-snug">
                      Export your attendance story & share card before starting fresh.
                    </p>
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-lime-800 dark:text-[#bef264] shrink-0 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </button>

              {/* Grouped Term Details Inset Card */}
              <div className="rounded-2xl bg-white dark:bg-white/[0.03] border border-stone-200/90 dark:border-white/[0.09] divide-y divide-stone-200/80 dark:divide-white/[0.08] overflow-hidden shadow-2xs">
                <div className="px-3.5 py-2.5 focus-within:bg-stone-50/70 dark:focus-within:bg-white/[0.02] transition-colors">
                  <label className="block text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-1">
                    New Semester Name
                  </label>
                  <input
                    type="text"
                    required
                    value={nextName}
                    onChange={(e) => setNextName(e.target.value)}
                    placeholder="e.g. Semester 6 (3rd Year)"
                    className="w-full bg-transparent text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 text-sm font-bold focus:outline-hidden"
                  />
                </div>

                <div className="grid grid-cols-2 divide-x divide-stone-200/80 dark:divide-white/[0.08]">
                  <div className="min-w-0 px-3 py-2.5 focus-within:bg-stone-50/70 dark:focus-within:bg-white/[0.02] transition-colors">
                    <label className="block text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-1">
                      Start Date
                    </label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full min-w-0 bg-transparent text-stone-900 dark:text-stone-100 text-xs sm:text-[13px] font-mono font-semibold tabular-nums focus:outline-hidden [color-scheme:light] dark:[color-scheme:dark]"
                    />
                  </div>
                  <div className="min-w-0 px-3 py-2.5 focus-within:bg-stone-50/70 dark:focus-within:bg-white/[0.02] transition-colors">
                    <label className="block text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-1">
                      End Date
                    </label>
                    <input
                      type="date"
                      required
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full min-w-0 bg-transparent text-stone-900 dark:text-stone-100 text-xs sm:text-[13px] font-mono font-semibold tabular-nums focus:outline-hidden [color-scheme:light] dark:[color-scheme:dark]"
                    />
                  </div>
                </div>
              </div>

              {/* Grouped Setup Switches */}
              <div className="rounded-2xl bg-white dark:bg-white/[0.03] border border-stone-200/90 dark:border-white/[0.09] divide-y divide-stone-200/80 dark:divide-white/[0.08] overflow-hidden shadow-2xs">
                <div
                  role="switch"
                  aria-checked={wipeOldData}
                  tabIndex={0}
                  onClick={() => setWipeOldData(!wipeOldData)}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") {
                      e.preventDefault();
                      setWipeOldData(!wipeOldData);
                    }
                  }}
                  className="flex items-center justify-between gap-3 px-3.5 py-3 hover:bg-stone-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer select-none"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                      <RotateCcw className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900 dark:text-stone-100 leading-snug">
                        Reset Attendance &amp; Timetable
                      </p>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 leading-snug">
                        Starts next semester at 0% with fresh course targets.
                      </p>
                    </div>
                  </div>
                  <div
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      wipeOldData
                        ? "bg-emerald-600 dark:bg-emerald-500"
                        : "bg-stone-300 dark:bg-white/15"
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-[#ffffff] shadow-xs transition-transform ${
                        wipeOldData ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </div>
                </div>

                <div
                  role="switch"
                  aria-checked={autoSyncTemplates}
                  tabIndex={0}
                  onClick={() => setAutoSyncTemplates(!autoSyncTemplates)}
                  onKeyDown={(e) => {
                    if (e.key === " " || e.key === "Enter") {
                      e.preventDefault();
                      setAutoSyncTemplates(!autoSyncTemplates);
                    }
                  }}
                  className="flex items-center justify-between gap-3 px-3.5 py-3 hover:bg-stone-50/80 dark:hover:bg-white/[0.03] transition-colors cursor-pointer select-none"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-stone-900 dark:text-stone-100 leading-snug">
                        Sync Academic Calendar &amp; Holidays
                      </p>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 leading-snug">
                        Pre-loads official exams, vacations, and holidays.
                      </p>
                    </div>
                  </div>
                  <div
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                      autoSyncTemplates
                        ? "bg-emerald-600 dark:bg-emerald-500"
                        : "bg-stone-300 dark:bg-white/15"
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-[#ffffff] shadow-xs transition-transform ${
                        autoSyncTemplates ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-stone-200/80 dark:border-white/[0.08] bg-stone-100/70 dark:bg-white/[0.02] flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="flex-1 py-2.5 sm:py-3 px-3 rounded-xl border border-stone-300/90 dark:border-white/[0.14] bg-white hover:bg-stone-100 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] text-stone-700 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100 text-xs font-bold transition-colors cursor-pointer text-center"
          >
            Remind Me Later
          </button>
          <button
            type="submit"
            form="transition-form"
            disabled={isSubmitting || loadingStatus || !nextName.trim() || !startDate || !endDate}
            className="flex-[1.5] py-2.5 sm:py-3 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-[#ffffff] dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-[#04140a] text-xs font-extrabold transition-colors shadow-sm shadow-emerald-600/20 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span className="truncate">Transitioning...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {wipeOldData ? "Reset & Start Semester" : "Archive & Start Semester"}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

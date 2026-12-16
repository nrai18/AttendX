import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Calendar,
  HelpCircle,
  ShieldCheck,
  Zap,
  BookOpen,
  Sliders,
  ChevronRight,
  Info,
  Loader2,
  RefreshCw,
  Brain,
  Plus
} from "lucide-react";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import { useCacheStore } from "../../stores/cacheStore";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useNavigate } from "react-router-dom";
import { Stepper } from "../ui/stepper";
import { Input } from "../ui/input";
import { FutureClassesModal } from "./FutureClassesModal";
import { CreateSemesterModal } from "../semester/CreateSemesterModal";
import { WidgetBridgeService } from "../../services/WidgetBridgeService";
import { LocalPredictiveEngine } from "../../services/LocalPredictiveEngine";
import { toast } from "sonner";

interface SubjectStat {
  id: string;
  name: string;
  code?: string;
  colorHex?: string;
  target?: number;
  attended: number;
  total: number;
  percentage: number;
  remainingClasses?: number;
  maxRemainingClasses?: number;
  futureBreakdown?: { date: string; type: 'HELD' | 'OFF'; reason?: string; count: number }[];
}

interface PredictiveAttendanceViewProps {
  onClose?: () => void;
  compact?: boolean;
}

export const PredictiveAttendanceView: React.FC<PredictiveAttendanceViewProps> = ({
  compact = false,
}) => {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const user = useAuthStore((state) => state.user);
  const subjects = useAttendanceStore((state) => state.subjects) as unknown as SubjectStat[];
  const safeSubjects = Array.isArray(subjects) ? subjects : [];
  const isLoading = useAttendanceStore((state) => state.isLoading);
  const hasActiveSemester = useAttendanceStore((state) => state.hasActiveSemester);
  const simulationBounds = useAttendanceStore((state) => state.simulationBounds);
  const updateSimulationBoundaries = useAttendanceStore((state) => state.updateSimulationBoundaries);
  const [globalTarget, setGlobalTarget] = useState<number>(user?.targetAttendance ?? 75);

  const [aiInsights, setAiInsights] = useState<any>(null);
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isCreateSemesterOpen, setIsCreateSemesterOpen] = useState(false);

  const [localStart, setLocalStart] = useState("");
  const [localEnd, setLocalEnd] = useState("");
  const [hasUnsavedBounds, setHasUnsavedBounds] = useState(false);
  const [isSelectingDates, setIsSelectingDates] = useState(false);

  const toIstDateOnly = (raw?: string) => {
    if (!raw || typeof raw !== "string") return "";
    if (!raw.includes("T")) return raw.slice(0, 10);
    const dt = new Date(raw);
    if (isNaN(dt.getTime())) return raw.slice(0, 10);
    return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  };

  useEffect(() => {
    const cachedSem = useCacheStore.getState().semester?.activeSemester;
    const effectiveStart = simulationBounds?.startDate || cachedSem?.startDate || "";
    const effectiveEnd = simulationBounds?.endDate || cachedSem?.endDate || "";
    if (effectiveStart) setLocalStart(toIstDateOnly(effectiveStart));
    if (effectiveEnd) setLocalEnd(toIstDateOnly(effectiveEnd));
    setHasUnsavedBounds(false);
    setSimulations({});
    setDateOverrides({});
  }, [simulationBounds]);

  const handleSaveBounds = async () => {
    if (!localStart || !localEnd) return;
    const sDate = localStart.split("T")[0];
    const eDate = localEnd.split("T")[0];
    if (sDate > eDate) {
      toast.error("Last Teaching Day cannot be earlier than Commencement Date.");
      return;
    }
    await updateSimulationBoundaries(
      `${sDate}T00:00:00.000Z`,
      `${eDate}T00:00:00.000Z`,
    );
  };

  useEffect(() => {
    if (user?.targetAttendance !== undefined && user?.targetAttendance !== null) {
      setGlobalTarget(user.targetAttendance);
    }
  }, [user?.targetAttendance]);

  // Compute Overall Stats
  const totalAttended = safeSubjects.reduce((sum, s) => sum + (s.attended || 0), 0);
  const totalRecorded = safeSubjects.reduce((sum, s) => sum + (s.total || 0), 0);
  const overallPercentage = totalRecorded > 0 ? (totalAttended / totalRecorded) * 100 : 0;

  // Formula for consecutive classes needed to reach globalTarget:
  // (Attended + X) / (Total + X) >= Target / 100
  // => X >= (Target * Total - 100 * Attended) / (100 - Target)
  const calculateConsecutiveNeeded = (attended: number, total: number, target: number) => {
    if (total === 0) return 0;
    if (100 * attended >= target * total) return 0;
    if (target >= 100) return Infinity;

    const numerator = target * total - 100 * attended;
    const denominator = 100 - target;
    return Math.max(0, Math.ceil(numerator / denominator));
  };

  // Formula for safe missed classes available:
  // Attended / (Total + Y) >= Target / 100
  // => Y <= (100 * Attended - Target * Total) / Target
  const calculateSafeMisses = (attended: number, total: number, target: number) => {
    if (total === 0 || target <= 0) return 0;
    if (100 * attended < target * total) return 0;

    const numerator = 100 * attended - target * total;
    const denominator = target;
    return Math.max(0, Math.floor(numerator / denominator));
  };

  const overallNeeded = calculateConsecutiveNeeded(totalAttended, totalRecorded, globalTarget);
  const overallSafeMisses = calculateSafeMisses(totalAttended, totalRecorded, globalTarget);
  const isOverallOnTrack = overallPercentage >= globalTarget;

  const getCachedLogs = () => {
    const cache = useCacheStore.getState();
    const logs =
      cache.subject_logs?.["all"]?.logs ||
      cache.all_logs ||
      useAttendanceStore.getState().historyLogs ||
      [];
    return Array.isArray(logs) ? logs : [];
  };

  const aiFetchSeqRef = useRef(0);
  const fetchAiInsights = async (force = false, overrideTarget?: number, subjectsOverride?: any[]) => {
    const seq = ++aiFetchSeqRef.current;
    setIsAiLoading(true);
    const target = overrideTarget ?? globalTarget;
    const subjectSnapshot = Array.isArray(subjectsOverride) ? subjectsOverride : safeSubjects;
    try {
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      if (isOffline) {
        const logs = getCachedLogs();
        const localInsights = LocalPredictiveEngine.generateInsights(logs, subjectSnapshot, target);
        if (seq !== aiFetchSeqRef.current) return;
        setAiInsights(localInsights);
        useCacheStore.getState().setCache('insights', localInsights);
        setIsAiLoading(false);
        return;
      }

      const cacheState = useCacheStore.getState();
      const isStaleCachedInsight = Boolean(
        cacheState.insights &&
        (JSON.stringify(cacheState.insights).includes("At 100.0%, this is your lowest subject") ||
         JSON.stringify(cacheState.insights).includes("Offline fallback mode enabled") ||
         JSON.stringify(cacheState.insights).includes("Local telemetry mode"))
      );
      if (!force && cacheState.insights && !isStaleCachedInsight) {
         setAiInsights(cacheState.insights);
      }

      const res = await api.get(`/attendance/insights${force || isStaleCachedInsight ? '?force=true' : ''}`);
      if (seq !== aiFetchSeqRef.current) return;
      setAiInsights(res.data);
      useCacheStore.getState().setCache('insights', res.data);
    } catch (e) {
      if (seq !== aiFetchSeqRef.current) return;
      console.warn("[PredictiveAttendance] Generating deep offline forecast via LocalPredictiveEngine:", e);
      const logs = getCachedLogs();
      const localInsights = LocalPredictiveEngine.generateInsights(logs, subjectSnapshot, target);
      setAiInsights(localInsights);
      useCacheStore.getState().setCache('insights', localInsights);
    } finally {
      if (seq === aiFetchSeqRef.current) {
        setIsAiLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchAiInsights();
    const handleSync = () => fetchAiInsights(true);
    window.addEventListener("attendance-updated", handleSync);
    window.addEventListener("events-updated", handleSync);
    window.addEventListener("timetable-updated", handleSync);
    return () => {
      window.removeEventListener("attendance-updated", handleSync);
      window.removeEventListener("events-updated", handleSync);
      window.removeEventListener("timetable-updated", handleSync);
    };
  }, [globalTarget]);


  // Custom simulation increments per subject: { [subjectId]: { addAttend: number, addMiss: number } }
  const [simulations, setSimulations] = useState<Record<string, { addAttend: number; addMiss: number; addOff: number }>>({});
  const [dateOverrides, setDateOverrides] = useState<Record<string, Record<string, 'PRESENT' | 'ABSENT' | 'OFF'>>>({});
  const [breakdownModalSubject, setBreakdownModalSubject] = useState<{ id: string; name: string; breakdown: any[] } | null>(null);

  useEffect(() => {
    const unregister = useBackHandlerStore.getState().register(() => {
      if (breakdownModalSubject !== null) { setBreakdownModalSubject(null); return true; }
      if (isCreateSemesterOpen) { setIsCreateSemesterOpen(false); return true; }
      if (isSelectingDates || hasUnsavedBounds) {
        if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        setIsSelectingDates(false);
        if (hasUnsavedBounds && simulationBounds) {
          setLocalStart(simulationBounds.hasCommencement ? toIstDateOnly(simulationBounds.startDate) : "");
          setLocalEnd(simulationBounds.hasLastDay ? toIstDateOnly(simulationBounds.endDate) : "");
          setHasUnsavedBounds(false);
        }
        return true;
      }
      if (!compact) {
        navigateRef.current("/subjects", { replace: true });
        return true;
      }
      return false;
    });
    return () => unregister();
  }, [breakdownModalSubject, isCreateSemesterOpen, isSelectingDates, hasUnsavedBounds, simulationBounds, compact]);

  const openModal = (sub: any) => {
    let futureItems = [...(sub.futureBreakdown || [])];
    const loggedItems: any[] = [];
    const loggedCountByDate: Record<string, number> = {};

    if (sub.attendance) {
      sub.attendance.forEach((log: any) => {
        const dateKey = toIstDateOnly(String(log.date || ""));
        const dt = new Date(`${dateKey}T00:00:00.000Z`);
        loggedCountByDate[dateKey] = (loggedCountByDate[dateKey] || 0) + 1;
        loggedItems.push({
          date: dt.toISOString(),
          type: "LOGGED",
          reason: "Already Logged",
          count: 1,
          status: log.status,
        });
      });
    }

    // Consume only the logged class count on each date instead of wiping all slots on multi-slot days
    futureItems = futureItems
      .map((fItem) => {
        const dt = new Date(fItem.date);
        const fKey = !isNaN(dt.getTime()) ? dt.toISOString().slice(0, 10) : String(fItem.date || "").slice(0, 10);
        const loggedForDay = loggedCountByDate[fKey] || 0;
        if (loggedForDay <= 0) return fItem;
        const origCount = Number(fItem.count ?? 1);
        const remaining = origCount - loggedForDay;
        loggedCountByDate[fKey] = Math.max(0, loggedForDay - origCount);
        return remaining > 0 ? { ...fItem, count: remaining } : null;
      })
      .filter(Boolean);

    const combined = [...loggedItems, ...futureItems].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    setBreakdownModalSubject({ id: sub.id, name: sub.name, breakdown: combined });
  };

  const handleTargetChange = async (newTarget: number) => {
    const prevGlobalTarget = globalTarget;
    const prevUser = user ? { ...user } : null;
    const prevAttState = useAttendanceStore.getState();
    const prevStoreSubjects = prevAttState.subjects || [];
    const prevStoreTarget = prevAttState.targetPercentage;
    const prevCacheSubjects = useCacheStore.getState().subjects;
    const prevAiInsights = aiInsights;
    const prevCacheInsights = useCacheStore.getState().insights;

    setGlobalTarget(newTarget);
    if (!user) return;

    // 1. Immediately recompute subject stats locally while preserving custom per-subject targets
    const currentSubjects = useAttendanceStore.getState().subjects || [];
    const updatedSubjects = currentSubjects.map((sub: any) => {
      const effectiveTarget =
        sub.targetAttendance != null ? Number(sub.targetAttendance) : newTarget;
      const att = Number(sub.attended) || 0;
      const tot = Number(sub.total) || 0;
      const canMiss =
        tot > 0 && effectiveTarget > 0 && 100 * att >= effectiveTarget * tot
          ? Math.max(0, Math.floor((100 * att - effectiveTarget * tot) / effectiveTarget))
          : 0;
      const needAttend =
        100 * att < effectiveTarget * tot && effectiveTarget < 100
          ? Math.max(0, Math.ceil((effectiveTarget * tot - 100 * att) / (100 - effectiveTarget)))
          : 0;
      return {
        ...sub,
        target: effectiveTarget,
        canMiss,
        needAttend,
      };
    });

    useAuthStore.getState().setUser({ ...user, targetAttendance: newTarget });
    useAttendanceStore.setState({ targetPercentage: newTarget, subjects: updatedSubjects });
    useCacheStore.getState().setCache("subjects", {
      ...(useCacheStore.getState().subjects || {}),
      stats: updatedSubjects,
    });

    // 2. Immediately recalculate AI Insights using LocalPredictiveEngine with newTarget (0ms responsiveness)
    const logs = getCachedLogs();
    const updatedInsights = LocalPredictiveEngine.generateInsights(logs, updatedSubjects, newTarget);
    setAiInsights(updatedInsights);
    useCacheStore.getState().setCache("insights", updatedInsights);

    // Also update Android native widgets with new target runways
    try {
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const cache = useCacheStore.getState();
      const todayCache = cache.today?.[todayStr];
      const attStore = useAttendanceStore.getState();
      WidgetBridgeService.syncFromAppState({
        agenda: todayCache?.agenda || [],
        overallPercentage: attStore.overallPercentage,
        subjects: updatedSubjects,
        todayStatus: todayCache?.todayStatus,
        weeklySlots: cache.timetable?.slots || [],
      });
    } catch {}

    try {
      const res = await api.patch("/users/me", { targetAttendance: newTarget });
      if (!res?.data?._queued && typeof navigator !== 'undefined' && navigator.onLine) {
        await useAttendanceStore.getState().fetchStats(true);
        await fetchAiInsights(true, newTarget, useAttendanceStore.getState().subjects);
      }
    } catch (err: any) {
      console.error("[PredictiveAttendance] Failed to update target attendance:", err);
      toast.error(err?.response?.data?.message || "Failed to update target attendance.");
      setGlobalTarget(prevGlobalTarget);
      if (prevUser) useAuthStore.getState().setUser(prevUser);
      useAttendanceStore.setState({ targetPercentage: prevStoreTarget, subjects: prevStoreSubjects });
      useCacheStore.getState().setCache("subjects", prevCacheSubjects || null);
      setAiInsights(prevAiInsights);
      useCacheStore.getState().setCache("insights", prevCacheInsights || null);
      window.dispatchEvent(new CustomEvent("attendance-updated"));
    }
  };


  const updateSim = (subjectId: string, addAttend: number, addMiss: number, addOff: number) => {
    setDateOverrides((prev) => {
      if (prev[subjectId]) {
        const next = { ...prev };
        delete next[subjectId];
        return next;
      }
      return prev;
    });
    
    setSimulations((prev) => ({
      ...prev,
      [subjectId]: { addAttend, addMiss, addOff },
    }));
  };

  if (isLoading && safeSubjects.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 animate-in fade-in zoom-in duration-500">
        <div className="w-16 h-16 rounded-[16px] bg-amber-500/10 border-2 border-amber-500/20 shadow-sm flex items-center justify-center text-amber-500 mb-2">
          <Sparkles className="w-8 h-8 text-amber-500 animate-pulse mx-auto" />
        </div>
        <p className="text-sm font-semibold text-muted-foreground animate-pulse mt-2">Running Predictions...</p>
      </div>
    );
  }

  if (!hasActiveSemester && safeSubjects.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4 my-12">
        <div className="w-16 h-16 rounded-[16px] bg-slate-900/10 dark:bg-slate-800/40 border-2 border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-center text-slate-500 mb-2">
          <Calendar className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-foreground">No Active Semester</h2>
        <p className="text-sm text-muted-foreground font-medium max-w-md">
          Please create and activate a semester first to start generating attendance forecasts.
        </p>
        <button
          onClick={() => setIsCreateSemesterOpen(true)}
          className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-3 rounded-xl text-sm font-bold shadow-lg shadow-primary/25 transition-all mt-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create Active Semester</span>
        </button>
        <CreateSemesterModal
          isOpen={isCreateSemesterOpen}
          onClose={() => setIsCreateSemesterOpen(false)}
          onSuccess={() => {
            useAttendanceStore.getState().fetchStats(true);
            fetchAiInsights(true);
            window.dispatchEvent(new Event("attendance-updated"));
          }}
        /><p className="hidden">
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Target Selector */}
      <div className="relative overflow-hidden rounded-[24px] bg-slate-100 dark:bg-[#050508] border border-slate-200 dark:border-white/10 p-6 shadow-xl">
        {/* Ambient 3D Cinematic Background */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-rose-500/10 rounded-full blur-[80px] pointer-events-none opacity-60" />
        <div
          className="absolute inset-0 opacity-[0.03] dark:opacity-[0.05]"
          style={{
            backgroundImage:
              'url("data:image/svg+xml,%3Csvg viewBox=%220 0 200 200%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22noiseFilter%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.8%22 numOctaves=%223%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23noiseFilter)%22/%3E%3C/svg%3E")',
          }}
        />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="p-3.5 bg-gradient-to-br from-primary to-primary/90 rounded-2xl text-[#FFFFFF] shadow-lg shadow-primary/30 border border-primary/50">
                <Sparkles className="w-6 h-6 text-[#FFFFFF]" />
              </div>
              <div>
                <h2 className="cinematic-font text-2xl md:text-3xl text-slate-900 dark:text-white flex items-center gap-2 drop-shadow-sm">
                  FORECAST ENGINE
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 font-semibold tracking-widest uppercase mt-0.5">
                  Predictive Analysis
                </p>
              </div>
            </div>

            {/* Target Percentage Selector */}
            <div className="w-full sm:w-auto flex flex-wrap items-center justify-between gap-2 sm:gap-3 bg-white/60 dark:bg-black/40 backdrop-blur-md border border-slate-200/60 dark:border-white/10 shadow-sm px-3 sm:px-3.5 py-2 rounded-2xl shrink-0">
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <Sliders className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <span className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider sm:tracking-widest whitespace-nowrap">
                  Target Goal
                </span>
              </div>
              <div className="flex items-center justify-end gap-1 sm:gap-1.5 flex-1 sm:flex-initial">
                {[75, 80, 85, 90].map((t) => (
                  <button
                    key={t}
                    onClick={() => handleTargetChange(t)}
                    className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                      globalTarget === t
                        ? "bg-slate-900 text-[#FFFFFF] dark:bg-white dark:text-slate-900 shadow-md scale-105"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10"
                    }`}
                  >
                    {t}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* AI Insights Panel */}
          <div className="mt-4 bg-gradient-to-br from-rose-500/10 via-background/80 to-orange-500/5 backdrop-blur-md border border-rose-500/20 shadow-xl rounded-3xl p-5 md:p-6 flex flex-col relative overflow-hidden">
            <div className="absolute -top-24 -right-24 w-64 h-64 bg-rose-500/10 rounded-full blur-3xl pointer-events-none" />

            <div className="flex items-center justify-between mb-4 z-10">
              <div className="flex items-center gap-2">
                <Brain className="w-5 h-5 text-rose-500" />
                <h3 className="text-sm font-bold text-foreground">
                  AI Attendance Analysis
                </h3>
              </div>
              <button
                onClick={() => fetchAiInsights(true)}
                disabled={isAiLoading}
                className="flex items-center gap-1.5 px-4 py-2 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 text-[10px] font-bold uppercase tracking-wider rounded-xl transition-all"
              >
                {isAiLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Refresh
              </button>
            </div>

            {isAiLoading && !aiInsights ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="w-6 h-6 text-rose-500 animate-spin" />
              </div>
            ) : aiInsights ? (
              (() => {
                const keyReasonsList = Array.isArray(aiInsights?.keyReasons)
                  ? aiInsights.keyReasons
                  : typeof aiInsights?.keyReasons === "string"
                    ? [aiInsights.keyReasons]
                    : [];
                const vulnerableTimingsList = Array.isArray(
                  aiInsights?.vulnerableTimings,
                )
                  ? aiInsights.vulnerableTimings
                  : typeof aiInsights?.vulnerableTimings === "string"
                    ? [aiInsights.vulnerableTimings]
                    : [];
                return (
                  <div className="space-y-5 z-10">
                    <p className="text-sm text-slate-900 dark:text-slate-100 font-semibold leading-relaxed bg-white/50 dark:bg-black/20 p-4 rounded-2xl border border-slate-200 dark:border-white/10 shadow-sm">
                      {aiInsights.summary}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 px-1">
                      <div className="space-y-3">
                        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-widest">
                          Key Behavioral Insights
                        </span>
                        <ul className="space-y-2.5">
                          {keyReasonsList.map((reason: string, i: number) => (
                            <li
                              key={i}
                              className="flex items-start gap-2.5 text-xs text-slate-900 dark:text-slate-100 font-medium"
                            >
                              <div className="w-1.5 h-1.5 rounded-full bg-rose-500 dark:bg-rose-400 mt-1 shrink-0 shadow-[0_0_8px_rgba(251,113,133,0.5)]" />
                              <span>{reason}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="space-y-3">
                        <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-widest">
                          Schedule & Subject Vulnerability
                        </span>
                        <ul className="space-y-2.5">
                          {vulnerableTimingsList.map(
                            (timing: string, i: number) => (
                              <li
                                key={i}
                                className="flex items-start gap-2.5 text-xs text-slate-900 dark:text-slate-100 font-medium"
                              >
                                <div className="w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400 mt-1 shrink-0 shadow-[0_0_8px_rgba(251,191,36,0.5)]" />
                                <span>{timing}</span>
                              </li>
                            ),
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className="pt-2">
                      <div className="flex items-start gap-3 bg-gradient-to-br from-orange-900/10 dark:from-orange-700/10 to-transparent border border-orange-900/20 dark:border-orange-700/20 p-4 rounded-2xl shadow-sm relative overflow-hidden">
                        <Sparkles className="w-5 h-5 text-orange-900 dark:text-orange-600 shrink-0 mt-0.5" />
                        <p className="text-sm text-orange-950 dark:text-orange-100/90 font-medium leading-relaxed">
                          {aiInsights.recommendation}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <p className="text-xs text-muted-foreground font-medium text-center py-4">
                Unable to load AI insights at the moment.
              </p>
            )}
          </div>

          {/* Main Forecast Hero Box */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            {/* Box 1: Overall Status */}
            <div className="bg-slate-900/10 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 md:p-5 shadow-sm">
              <h4 className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest mb-1.5">
                Current Overall
              </h4>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900 dark:text-white">
                  {overallPercentage.toFixed(1)}%
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                  ({totalAttended}/{totalRecorded} classes)
                </span>
              </div>
              <p
                className={`text-xs font-bold ${
                  isOverallOnTrack
                    ? "text-emerald-600 dark:text-emerald-500"
                    : "text-rose-600 dark:text-rose-500"
                }`}
              >
                {isOverallOnTrack
                  ? `+${(overallPercentage - globalTarget).toFixed(1)}% above ${globalTarget}% target`
                  : `${(globalTarget - overallPercentage).toFixed(1)}% below ${globalTarget}% target`}
              </p>
            </div>

            {/* Box 2: Recommendation Action Callout */}
            <div
              data-tour="forecast-buffer"
              className={`md:col-span-2 p-4 border rounded-2xl flex flex-col justify-center space-y-2 relative overflow-hidden ${isOverallOnTrack ? "bg-gradient-to-br from-emerald-500/10 to-teal-500/5 border-emerald-500/20" : "bg-gradient-to-br from-amber-500/10 to-orange-500/5 border-amber-500/20"}`}
            >
              <div
                className={`absolute -top-10 -right-10 w-40 h-40 rounded-full blur-2xl pointer-events-none ${isOverallOnTrack ? "bg-emerald-500/10" : "bg-amber-500/10"}`}
              />
              <div className="flex items-center gap-2">
                {isOverallOnTrack ? (
                  <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-500 shrink-0" />
                ) : (
                  <Zap className="w-5 h-5 text-amber-600 dark:text-amber-500 shrink-0" />
                )}
                <h3
                  className={`text-sm font-bold ${isOverallOnTrack ? "text-emerald-950 dark:text-emerald-50" : "text-amber-950 dark:text-amber-50"}`}
                >
                  {isOverallOnTrack
                    ? "Planned Leave Buffer"
                    : "Action Required"}
                </h3>
              </div>

              {isOverallOnTrack ? (
                <p className="text-xs text-emerald-800 dark:text-emerald-200/70 font-medium leading-relaxed">
                  Great job! You are currently above your{" "}
                  <span className="font-bold text-emerald-950 dark:text-emerald-50">
                    {globalTarget}%
                  </span>{" "}
                  target. You have a flexible buffer of up to{" "}
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-500/20 dark:bg-emerald-500/10 px-2 py-0.5 rounded-md border border-emerald-500/30 dark:border-emerald-500/20">
                    {overallSafeMisses} planned leave
                    {overallSafeMisses !== 1 ? "s" : ""}
                  </span>{" "}
                  (for vacations, trips, extra rest, or exam prep) without
                  dropping below {globalTarget}%.
                </p>
              ) : (
                <p className="text-xs text-amber-800 dark:text-amber-200/70 font-medium leading-relaxed">
                  To reach your target of{" "}
                  <span className="font-bold text-amber-950 dark:text-amber-50">
                    {globalTarget}%
                  </span>
                  , you need to attend{" "}
                  <span className="font-bold text-amber-700 dark:text-amber-400 bg-amber-500/20 dark:bg-amber-500/10 px-2.5 py-1 rounded-md border border-amber-500/30 dark:border-amber-500/20 text-sm">
                    {overallNeeded === Infinity
                      ? "all remaining classes (100% unreachable)"
                      : `${overallNeeded} consecutive class${overallNeeded !== 1 ? "es" : ""}`}
                  </span>
                  .
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Simulation Bounds Panel */}
      {simulationBounds && (
        <div className="bg-gradient-to-br from-rose-500/10 to-transparent border border-rose-500/20 rounded-2xl p-4 md:p-5 shadow-sm space-y-3 relative overflow-hidden">
          {/* Gradient accent */}
          <div className="absolute top-0 right-0 w-32 h-32 bg-rose-500/10 rounded-full blur-2xl pointer-events-none" />

          <div className="flex items-center justify-between z-10 relative">
            <div>
              <h3 className="text-sm font-bold text-rose-950 dark:text-rose-50 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-rose-600 dark:text-rose-500" />
                Simulation Bounds
              </h3>
              <p className="text-xs text-rose-900/70 dark:text-rose-100/60 font-medium mt-0.5">
                The precise dates used to calculate your remaining classes.
              </p>
            </div>
            {simulationBounds.missingBoundaries && !hasUnsavedBounds && (!localStart || !localEnd) && (
              <span className="flex items-center gap-1.5 text-[10px] font-semibold text-rose-500 bg-rose-500/10 px-2.5 py-1 rounded-full whitespace-nowrap">
                <AlertTriangle className="w-3 h-3" /> Action Required: Set Dates
              </span>
            )}
            {hasUnsavedBounds && (
              <button
                onClick={handleSaveBounds}
                disabled={!localStart || !localEnd}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-[#FFFFFF] text-xs font-bold rounded-lg shadow-sm hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Save Dates
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 z-10 relative pt-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-rose-900/80 dark:text-rose-200/70">
                Commencement of Classes
              </label>
              <Input
                type="date"
                value={localStart}
                onFocus={() => setIsSelectingDates(true)}
                onBlur={() => setIsSelectingDates(false)}
                onChange={(e) => {
                  setLocalStart(e.target.value);
                  setHasUnsavedBounds(true);
                }}
                className="bg-rose-500/5 border-rose-500/20 focus-visible:ring-rose-500 h-9"
                placeholder="Not set"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-rose-900/80 dark:text-rose-200/70">
                Last Teaching Day
              </label>
              <Input
                type="date"
                value={localEnd}
                onFocus={() => setIsSelectingDates(true)}
                onBlur={() => setIsSelectingDates(false)}
                onChange={(e) => {
                  setLocalEnd(e.target.value);
                  setHasUnsavedBounds(true);
                }}
                className="bg-rose-500/5 border-rose-500/20 focus-visible:ring-rose-500 h-9"
                placeholder="Not set"
              />
            </div>
          </div>
        </div>
      )}

      {/* Per-Subject Forecast Breakdown & What-If Simulator */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-amber-500" />
            <span>Subject-by-Subject Forecast</span>
          </h3>
          <span className="text-xs text-muted-foreground font-medium">
            Targeting {globalTarget}% per subject
          </span>
        </div>

        {safeSubjects.length === 0 ? (
          <div className="text-center py-8 bg-card border border-border rounded-2xl">
            <Info className="w-8 h-8 text-muted-foreground font-medium mx-auto mb-2 opacity-60" />
            <p className="text-xs text-muted-foreground font-medium">
              No subject logs recorded yet to make predictions.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {safeSubjects.map((sub: any) => {
              const subTarget = sub.target ?? globalTarget;
              const remaining = sub.remainingClasses || 0;
              const maxRemaining = Math.max(remaining, sub.maxRemainingClasses || remaining);
              const defaultOff = Math.max(0, maxRemaining - remaining);

              let simAddAttend = remaining;
              let simAddMiss = 0;
              let simAddOff = defaultOff;
              const overrides = dateOverrides[sub.id];

              if (
                overrides &&
                Object.keys(overrides).length > 0 &&
                Array.isArray(sub.futureBreakdown)
              ) {
                simAddAttend = 0;
                simAddMiss = 0;
                simAddOff = 0;
                sub.futureBreakdown.forEach((item: any) => {
                  if (item.type === "LOGGED") return;
                  const key = `${item.date}__${item.type}`;
                  const status =
                    overrides[key] ||
                    overrides[item.date] ||
                    (item.type === "HELD" ? "PRESENT" : "OFF");
                  if (status === "PRESENT") simAddAttend += item.count;
                  else if (status === "ABSENT") simAddMiss += item.count;
                  else if (status === "OFF") simAddOff += item.count;
                });
              } else if (simulations[sub.id]) {
                simAddAttend = Math.min(maxRemaining, Math.max(0, simulations[sub.id].addAttend));
                simAddMiss = Math.min(maxRemaining - simAddAttend, Math.max(0, simulations[sub.id].addMiss));
                simAddOff = Math.max(0, maxRemaining - simAddAttend - simAddMiss);
              }

              const simAttended = sub.attended + simAddAttend;
              const simTotal = sub.total + simAddAttend + simAddMiss;
              const simPct = simTotal > 0 ? (simAttended / simTotal) * 100 : 0;

              const remainingText = `${remaining} remaining held classes`;

              return (
                <div
                  key={sub.id}
                  className="bg-card border border-border hover:border-border/80 rounded-2xl p-4 shadow-sm space-y-3 relative overflow-hidden transition-all"
                >
                  {/* Left Color Accent Bar */}
                  <div
                    className="absolute top-0 left-0 w-1.5 h-full rounded-l-2xl"
                    style={{ backgroundColor: sub.colorHex || "#8b5cf6" }}
                  />

                  <div className="pl-2 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-base font-bold text-foreground">
                            {sub.name}
                          </h4>
                          {sub.code && (
                            <span className="text-[10px] font-semibold text-muted-foreground bg-muted px-2 py-0.5 rounded-md">
                              {sub.code}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground font-medium mt-0.5">
                          Forecasted attendance{" "}
                          <span className="font-semibold text-foreground">
                            {simAttended}
                          </span>{" "}
                          /{" "}
                          <span className="font-semibold text-foreground">
                            {simTotal}
                          </span>{" "}
                          classes (
                          <span
                            className={
                              simPct >= subTarget
                                ? "text-emerald-500 font-bold"
                                : "text-amber-500 font-bold"
                            }
                          >
                            {simPct.toFixed(1)}%
                          </span>
                          )
                          <span className="ml-2 opacity-70">
                            (Currently {sub.attended}/{sub.total})
                          </span>
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-xs font-bold text-muted-foreground mb-0.5">
                          Expected Total Classes
                        </div>
                        <div className="text-xl font-black text-foreground">
                          {simTotal}{" "}
                          <span className="text-xs text-muted-foreground font-medium">
                            ({remainingText})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="h-1.5 bg-muted rounded-full overflow-hidden relative mt-2">
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-foreground/60 z-10"
                        style={{ left: `${subTarget}%` }}
                      />
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${simPct >= subTarget ? "bg-emerald-500" : "bg-amber-500"}`}
                        style={{ width: `${Math.min(simPct, 100)}%` }}
                      />
                    </div>

                    <div className="pt-3 border-t border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex flex-col">
                        <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                          <Calendar className="w-3.5 h-3.5" /> End of Semester
                          Simulator
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-muted-foreground font-medium">
                            Mark the {maxRemaining} remaining classes
                          </span>
                          {sub.futureBreakdown &&
                            sub.futureBreakdown.length > 0 && (
                              <button
                                onClick={() => openModal(sub)}
                                className="text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 px-2 py-0.5 rounded-full font-semibold transition-colors flex items-center gap-1"
                              >
                                <Info className="w-3 h-3" /> View Logic
                              </button>
                            )}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-center gap-4 bg-muted/40 p-2.5 rounded-xl border border-border/50 overflow-x-auto w-full sm:w-auto">
                        {/* Attend Stepper */}
                        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-start">
                          <button
                            type="button"
                            onClick={() => openModal(sub)}
                            className="text-xs font-semibold text-emerald-500 whitespace-nowrap hover:underline cursor-pointer"
                          >
                            Present:
                          </button>
                          <div className="w-[110px]">
                            <Stepper
                              size="sm"
                              min={0}
                              max={Math.max(
                                0,
                                maxRemaining - simAddMiss - simAddOff,
                              )}
                              value={simAddAttend}
                              onChange={(val) => {
                                updateSim(sub.id, val, simAddMiss, simAddOff);
                              }}
                            />
                          </div>
                        </div>

                        {/* Miss Stepper */}
                        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-start sm:border-l sm:border-border/60 sm:pl-4">
                          <button
                            type="button"
                            onClick={() => openModal(sub)}
                            className="text-xs font-semibold text-rose-500 whitespace-nowrap hover:underline cursor-pointer"
                          >
                            Absent:
                          </button>
                          <div className="w-[110px]">
                            <Stepper
                              size="sm"
                              min={0}
                              max={Math.max(
                                0,
                                maxRemaining - simAddAttend - simAddOff,
                              )}
                              value={simAddMiss}
                              onChange={(val) => {
                                updateSim(sub.id, simAddAttend, val, simAddOff);
                              }}
                            />
                          </div>
                        </div>

                        {/* Off Stepper */}
                        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-between sm:justify-start sm:border-l sm:border-border/60 sm:pl-4">
                          <button
                            type="button"
                            onClick={() => openModal(sub)}
                            className="text-xs font-semibold text-amber-500 whitespace-nowrap hover:underline cursor-pointer"
                          >
                            Off:
                          </button>
                          <div className="w-[110px]">
                            <Stepper
                              size="sm"
                              min={0}
                              max={Math.max(
                                0,
                                maxRemaining - simAddAttend - simAddMiss,
                              )}
                              value={simAddOff}
                              onChange={(val) => {
                                updateSim(
                                  sub.id,
                                  simAddAttend,
                                  simAddMiss,
                                  val,
                                );
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <FutureClassesModal
        isOpen={!!breakdownModalSubject}
        onClose={() => setBreakdownModalSubject(null)}
        subjectName={breakdownModalSubject?.name || ""}
        breakdown={breakdownModalSubject?.breakdown || []}
        dateOverrides={
          breakdownModalSubject
            ? dateOverrides[breakdownModalSubject.id] || {}
            : {}
        }
        onOverrideChange={(date, status) => {
          if (!breakdownModalSubject) return;
          setDateOverrides((prev) => ({
            ...prev,
            [breakdownModalSubject.id]: {
              ...(prev[breakdownModalSubject.id] || {}),
              [date]: status,
            },
          }));
        }}
      />
    </div>
  );
};

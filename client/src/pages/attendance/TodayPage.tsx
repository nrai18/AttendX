import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from '@capacitor/core';
import { Loader2, CheckCircle2, CheckCheck, XCircle, AlertCircle, PartyPopper, BookOpen, Palmtree, Timer, TrendingUp, TrendingDown, Plus, MessageSquare, Sparkles, ChevronRight, ChevronLeft, X, Trash2, GraduationCap, RotateCcw, Calendar, CalendarDays, Pencil } from "lucide-react";
import { PageSkeleton } from "../../components/common/PageSkeleton";
import { api } from "../../lib/api";
import { toast } from "sonner";
import { useAuthStore } from "../../stores/authStore";
import { useOfflineStore } from "../../stores/offlineStore";
import { useCacheStore } from "../../stores/cacheStore";
import { CreateSemesterModal } from "../../components/semester/CreateSemesterModal";
import { SemesterTransitionModal } from "../../components/semester/SemesterTransitionModal";
import { OnboardingChecklist } from "../../components/ui/onboarding-checklist";

import { useSearchParams, useNavigate } from "react-router-dom";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { matchLogDate } from "./CalendarPage";
import { triggerAttendancePopup, useAnimationPopupStore, AnimationType } from "../../stores/animationPopupStore";
import { useTourStore } from "../../stores/tourStore";
import { useOverlayQueueStore } from "../../stores/overlayQueueStore";
import { HOLIDAY_ASSETS } from "../../constants/holidayAssets";
import { HolidayIconRenderer } from "../../components/common/HolidayIconRenderer";
import { HolidayGreetingOverlay } from "../../components/common/HolidayGreetingOverlay";
import { NeurosyncWaves } from "../../components/ui/neurosync-waves";
import { format } from "date-fns";
import { hapticLight, hapticMedium, hapticSuccess, hapticWarning, hapticSelection } from "../../utils/haptics";
import { SoundFX } from "../../utils/soundEffects";
import { triggerDynamicHUD } from "../../components/ui/dynamic-island-hud";
import { confirmDeleteToast } from "../../components/ui/confirm-delete-toast";
import { WidgetBridgeService } from "../../services/WidgetBridgeService";
import { NotificationService } from "../../services/NotificationService";
import { useBackHandlerStore } from "../../stores/backHandlerStore";


const toIstDateKey = (val: any): string | null => {
  if (!val) return null;
  const s = String(val);
  if (!s.includes("T")) return s.slice(0, 10);
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return s.slice(0, 10);
  return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
};

const formatIstShortDay = (dateStr: string): string =>
  new Date(`${dateStr}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });

const computeSubjectRunway = (attended: number, total: number, targetPct: number) => {
  const safeTarget = Math.min(100, Math.max(0, Math.round(targetPct)));
  const canMiss =
    100 * attended >= safeTarget * total && safeTarget > 0
      ? Math.floor((100 * attended - safeTarget * total) / safeTarget)
      : 0;
  const needAttend =
    100 * attended < safeTarget * total && safeTarget < 100
      ? Math.ceil((safeTarget * total - 100 * attended) / (100 - safeTarget))
      : 0;
  const statusText =
    total === 0
      ? "No classes recorded yet"
      : canMiss > 0
        ? `can miss ${canMiss} lecture${canMiss > 1 ? "s" : ""}`
        : needAttend > 0
          ? `need ${needAttend} lecture${needAttend > 1 ? "s" : ""}`
          : "on track";
  return { canMiss, needAttend, statusText };
};

interface AgendaItem {
  id: string;
  type: "slot" | "override" | "manual";
  isExtra?: boolean;
  overrideType?: string;
  subject: {
    id: string;
    name: string;
    code?: string;
    colorHex?: string;
  };
  startTime: string;
  endTime: string;
  room?: string;
  slotType: string;
  status: "present" | "absent" | "off" | "cancelled" | "medical" | "od" | null;
  remarks?: string | null;
  attendanceId: string | null;
}

export const TodayPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const dateParam = searchParams.get("date");
  const today = new Date();
  const localTodayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const targetDateStr = dateParam || localTodayStr;

  const cachedData = useCacheStore((state) => state.today);
  const setCache = useCacheStore((state) => state.setCache);

  const dayCache = cachedData?.[targetDateStr];
  const initialActiveSemester =
    dayCache?.activeSemester ||
    useCacheStore.getState().semester?.activeSemester ||
    null;

  const buildLocalFallbackAgenda = (
    dateStr: string,
    semOverride?: any,
  ): AgendaItem[] => {
    try {
      const monthStr = dateStr.slice(0, 7);
      const calendarDetails: any[] =
        useCacheStore.getState().calendar?.[monthStr]?.details?.[dateStr] || [];
      const subjectsCache = useCacheStore.getState().subject_logs || {};
      const allLogs = subjectsCache["all"]?.logs || [];
      const logsForDay = allLogs.filter(
        (l: any) => l.date && l.date.startsWith(dateStr),
      );

      const timetableCache = useCacheStore.getState().timetable;
      const [y, m, d] = dateStr.split("-").map(Number);
      const dateObj = new Date(y, (m || 1) - 1, d || 1);
      const jsDay = dateObj.getDay();
      const ttDay = jsDay === 0 ? 6 : jsDay - 1;

      let pseudoAgenda: AgendaItem[] = [];

      if (timetableCache && Array.isArray(timetableCache.slots)) {
        // STRICT INVARIANT: Only active slots (validUntil === null) represent scheduled classes.
        // Archived/deleted slots must NEVER be resurrected onto Today's schedule.
        const activeSlots = Array.isArray(timetableCache?.slots)
          ? timetableCache.slots
          : [];
        const archivedVersions =
          timetableCache?.archivedSlots ||
          useCacheStore.getState().archived_timetables ||
          [];
        const archivedSlots = archivedVersions.flatMap(
          (v: any) => v?.slots || [],
        );
        const allSlots = [...activeSlots, ...archivedSlots];

        const cachedSem =
          semOverride || useCacheStore.getState().semester?.activeSemester;
        const cachedEvts =
          useCacheStore.getState().semester?.events ||
          (useAttendanceStore.getState().events as any) ||
          [];
        const lastTeachingEvt = cachedEvts.find((e: any) =>
          /last\s*(teaching|working)\s*day/i.test(e.title || ""),
        );
        const lastTeachingStr = lastTeachingEvt
          ? toIstDateKey(lastTeachingEvt.endDate || lastTeachingEvt.date)
          : null;
        const commencementEvt = cachedEvts.find((e: any) =>
          /commencement\s*of\s*classes|classes\s*(begin|commence|start)/i.test(
            e.title || "",
          ),
        );
        const semStartStr = commencementEvt
          ? toIstDateKey(commencementEvt.date)
          : toIstDateKey(cachedSem?.startDate);
        const semEndStr = toIstDateKey(cachedSem?.endDate);
        const isBeforeSemester = Boolean(semStartStr && dateStr < semStartStr);
        const isPastTeaching =
          (lastTeachingStr && dateStr > lastTeachingStr) ||
          (semEndStr && dateStr > semEndStr);
        const hasArchivedSlotsOnDate = allSlots.some((s: any) => {
          if (!s.validUntil) return false;
          const fromKey = toIstDateKey(s.validFrom) || "0000-00-00";
          const untilKey = toIstDateKey(s.validUntil) || "9999-12-31";
          return fromKey <= dateStr && untilKey >= dateStr;
        });

        const slotsForDay =
          isBeforeSemester || isPastTeaching
            ? []
            : allSlots.filter((s: any) => {
                if (s.dayOfWeek !== ttDay) return false;
                if (s.validUntil) {
                  const untilDateKey = toIstDateKey(s.validUntil) || "0000-00-00";
                  if (untilDateKey < dateStr) return false;
                  const fromDateKey = toIstDateKey(s.validFrom) || "0000-00-00";
                  if (fromDateKey > dateStr) return false;
                } else {
                  if (hasArchivedSlotsOnDate) return false; // Block active timetable from leaking into archived timetable dates!
                  if (s.validFrom) {
                    const fromDateKey = toIstDateKey(s.validFrom) || "0000-00-00";
                    if (fromDateKey > dateStr) return false;
                  }
                }
                return true;
              });

        const uniqueSlotsMap = new Map();
        slotsForDay.forEach((s: any) => {
          const key = `${s.startTime}-${s.subjectId}`;
          if (!uniqueSlotsMap.has(key)) uniqueSlotsMap.set(key, s);
        });
        const deduplicatedSlotsForDay = Array.from(uniqueSlotsMap.values());

        pseudoAgenda = deduplicatedSlotsForDay.map((slot: any) => {
          const subjectsOverview =
            useCacheStore.getState().subjects_overview || [];
          const subject = slot.subject ||
            subjectsOverview.find((sub: any) => sub.id === slot.subjectId) || {
              id: slot.subjectId,
              name: "Unknown",
            };
          const calMatch = calendarDetails.find(
            (c: any) =>
              !c.isExtra &&
              ((c.subjectId && c.subjectId === slot.subjectId) ||
                String(c.subjectName || "")
                  .trim()
                  .toLowerCase() ===
                  String(subject.name || "")
                    .trim()
                    .toLowerCase()) &&
              (c.startTime === slot.startTime || !c.startTime || c.startTime === "00:00"),
          );
          const logMatch = logsForDay.find(
            (l: any) =>
              !l.isExtra &&
              (l.timetableSlotId === slot.id ||
                (l.subjectId === slot.subjectId &&
                  (l.startTime === slot.startTime || !l.startTime || l.startTime === "00:00"))),
          );
          const resolvedStatus =
            calMatch && calMatch.status !== "not_marked"
              ? calMatch.status
              : logMatch && logMatch.status !== "not_marked"
                ? logMatch.status
                : null;

          return {
            id: slot.id,
            type: "slot",
            subject,
            startTime: slot.startTime,
            endTime: slot.endTime,
            room: slot.room || undefined,
            slotType: slot.type || slot.slotType || "lecture",
            status: resolvedStatus,
            remarks: calMatch?.remarks || logMatch?.remarks || undefined,
            attendanceId:
              calMatch?.id ||
              (logMatch && logMatch.status !== "not_marked"
                ? logMatch.id
                : null),
          };
        });
      }

      // Fallback for dates preceding current timetable (e.g. July 31)
      if (pseudoAgenda.length === 0 && calendarDetails.length > 0) {
        pseudoAgenda = calendarDetails.map((detail: any, idx: number) => ({
          id: detail.timetableSlotId || detail.overrideId || detail.id || `cal_${idx}`,
          type: detail.isExtra || detail.overrideId ? "override" : "slot",
          isExtra: Boolean(detail.isExtra),
          subject: {
            id: detail.subjectId || `sub_${idx}`,
            name: detail.subjectName || "Subject",
          },
          startTime: detail.startTime || "09:00",
          endTime: detail.endTime || "09:50",
          slotType: "Lecture",
          status:
            detail.status && detail.status !== "not_marked"
              ? detail.status
              : null,
          remarks: detail.remarks || null,
          attendanceId: detail.id || null,
        }));
      }

      logsForDay.forEach((l: any) => {
        const lIsExtra = Boolean(l.isExtra || l.slotType === "Extra");
        const existingItem = pseudoAgenda.find(
          (item) => {
            const itemIsExtra = Boolean(item.type === "override" || item.isExtra);
            if (lIsExtra !== itemIsExtra) return false;
            if (l.timetableSlotId && item.id === l.timetableSlotId) return true;
            if (l.overrideId && item.id === l.overrideId) return true;
            if (l.id && (item.id === l.id || item.attendanceId === l.id)) return true;
            if (item.subject?.id && item.subject.id === l.subjectId) {
              if (l.startTime && item.startTime && l.startTime !== "00:00" && item.startTime !== "00:00") {
                return l.startTime === item.startTime;
              }
              if (item.status && (item.status as any) !== "not_marked") return false;
              return true;
            }
            return false;
          }
        );
        if (existingItem) {
          if (!existingItem.status && l.status && l.status !== "not_marked") {
            existingItem.status = l.status;
            existingItem.remarks = l.remarks || existingItem.remarks;
            existingItem.attendanceId = l.id;
          }
        }
        if (!existingItem) {
          let resolvedStartTime = l.startTime;
          let resolvedEndTime = l.endTime;
          const inferredSubType =
            /(?:^|[_\-\s])(lab|prac|practical)(?:$|[_\-\s\d])/i.test(
              String(l.subjectCode || ""),
            ) ||
            /lab$/i.test(String(l.subjectCode || "")) ||
            /\b(lab|laboratory|practical|workshop)\b/i.test(
              String(l.subjectName || ""),
            )
              ? "Practical"
              : "Lecture";
          let resolvedSlotType =
            l.slotType && l.slotType !== "Extra" ? l.slotType : inferredSubType;
          let resolvedRoom = l.room;

          // If l.startTime is 00:00 or missing, resolve from subject's timetable slot
          if (!resolvedStartTime || resolvedStartTime === "00:00") {
            const allCachedSlots = timetableCache?.slots || [];
            const subSlot =
              allCachedSlots.find(
                (s: any) =>
                  s.subjectId === l.subjectId && s.dayOfWeek === ttDay,
              ) || allCachedSlots.find((s: any) => s.subjectId === l.subjectId);
            if (subSlot) {
              resolvedStartTime = subSlot.startTime;
              resolvedEndTime = subSlot.endTime;
              resolvedSlotType = subSlot.slotType
                ? subSlot.slotType.charAt(0).toUpperCase() +
                  subSlot.slotType.slice(1)
                : resolvedSlotType;
              resolvedRoom = subSlot.room || resolvedRoom;
            }
          }

          pseudoAgenda.push({
            id: l.overrideId || l.id,
            type: l.isExtra ? "override" : "slot",
            isExtra: Boolean(l.isExtra),
            subject: {
              id: l.subjectId,
              name: l.subjectName || "Unknown",
              code: l.subjectCode,
              colorHex: l.subjectColor,
            },
            startTime: resolvedStartTime || "00:00",
            endTime: resolvedEndTime || "00:00",
            room: resolvedRoom,
            slotType: resolvedSlotType,
            status: l.status === "not_marked" ? null : l.status,
            remarks: l.remarks,
            attendanceId: l.status !== "not_marked" ? l.id : null,
          });
        }
      });

      pseudoAgenda.sort((a, b) =>
        (a.startTime || "").localeCompare(b.startTime || ""),
      );
      return applyOfflineQueueToAgenda(pseudoAgenda, dateStr);
    } catch {
      return [];
    }
  };

  const applyOfflineQueueToAgenda = (
    baseAgenda: AgendaItem[],
    dateStr: string,
  ): AgendaItem[] => {
    let result = [...baseAgenda];
    const offlineQueue = useOfflineStore.getState().queue || [];

    offlineQueue.forEach((q) => {
      const endpoint = String(q.url || "");
      const p = q.data || {};

      // 1. Extra class deletion
      if (
        (endpoint.includes("/timetable/extra-class/") ||
          endpoint.includes("/timetable/extra-class")) &&
        (q.method === "DELETE" || String(q.method || "").toLowerCase() === "delete")
      ) {
        const deletedId = endpoint.split("/").pop();
        result = result.filter(
          (item) => item.id !== deletedId && item.id !== `today-${deletedId}`,
        );
        return;
      }

      // 2. Extra class creation
      if (
        endpoint.includes("/timetable/extra-class") &&
        p.date === dateStr &&
        (!q.method || String(q.method).toLowerCase() === "post")
      ) {
        const extraId = p.tempId || q.tempId || `temp_extra_${q.id}`;
        const alreadyPresent = result.some(
          (item) =>
            item.id === extraId ||
            (Boolean(item.isExtra || item.type === "override") &&
              item.subject?.id === p.subjectId &&
              (item.startTime === p.startTime ||
                !item.startTime ||
                !p.startTime ||
                item.startTime === "00:00")),
        );
        if (!alreadyPresent) {
          const cacheSubs = useCacheStore.getState().subjects;
          const fallbackPool =
            useCacheStore.getState().subjects_overview?.length > 0
              ? useCacheStore.getState().subjects_overview
              : useAttendanceStore.getState().subjects?.length > 0
                ? useAttendanceStore.getState().subjects
                : Array.isArray(cacheSubs)
                  ? cacheSubs
                  : cacheSubs?.subjects?.length > 0
                    ? cacheSubs.subjects
                    : cacheSubs?.stats || [];
          const sub = fallbackPool.find(
            (s: any) => s.id === p.subjectId || s.subjectId === p.subjectId,
          ) || {
            id: p.subjectId,
            name: "Extra Class",
          };
          result.push({
            id: extraId,
            type: "override",
            isExtra: true,
            subject: {
              id: sub.id || sub.subjectId || p.subjectId,
              name: sub.name || "Extra Class",
              code: sub.code,
              colorHex: sub.colorHex,
            },
            startTime: p.startTime || "09:00",
            endTime: p.endTime || "10:00",
            slotType: p.reason?.toLowerCase().includes("practical")
              ? "Practical"
              : "Lecture",
            status: null,
            remarks: p.reason || "Extra Class",
            attendanceId: null,
          });
        }
      }

      // 3. Attendance mark
      if (endpoint.includes("/attendance/mark") && matchLogDate(p.date, dateStr)) {
        const markStatus = String(p.status || "").toLowerCase();
        result = result.map((item) => {
          const matchById =
            (p.overrideId &&
              (item.id === p.overrideId ||
                item.id === `today-${p.overrideId}`)) ||
            (p.timetableSlotId &&
              (item.id === p.timetableSlotId ||
                item.id === `today-${p.timetableSlotId}`)) ||
            (p.attendanceId && item.id === p.attendanceId);
          const matchByExtraSubject =
            !p.overrideId &&
            !p.timetableSlotId &&
            Boolean(item.isExtra || item.type === "override") &&
            p.subjectId &&
            item.subject?.id === p.subjectId;
          const matchByRegularSubject =
            !p.overrideId &&
            !p.timetableSlotId &&
            !item.isExtra &&
            item.type !== "override" &&
            p.subjectId &&
            item.subject?.id === p.subjectId;

          const hasSpecificTarget = Boolean(p.overrideId || p.timetableSlotId || p.attendanceId);
          if (
            matchById ||
            (!hasSpecificTarget && (item.isExtra ? matchByExtraSubject : matchByRegularSubject))
          ) {
            return {
              ...item,
              status: (markStatus === "clear" ? null : markStatus) as any,
              remarks: p.remarks !== undefined ? p.remarks : item.remarks,
            };
          }
          return item;
        });
      }

      // 4. Mark full day or undo day
      if (endpoint.includes("/attendance/mark-day") && p.date === dateStr) {
        const fullDayStatus = String(p.status || "").toLowerCase();
        result = result.map((item) => ({
          ...item,
          status: (fullDayStatus === "clear" ? null : fullDayStatus) as any,
          remarks: p.remark !== undefined ? p.remark : item.remarks,
        }));
      } else if (
        endpoint.includes("/attendance/undo-day") &&
        p.date === dateStr
      ) {
        result = result.map((item) => ({
          ...item,
          status: null,
          remarks: null,
        }));
      }
    });

    result.sort((a, b) =>
      (a.startTime || "").localeCompare(b.startTime || ""),
    );
    return result;
  };

  const computeLocalTodayStatus = (dateStr: string) => {
    try {
      const cache = useCacheStore.getState();
      const allEvents: any[] =
        cache.semester?.events ||
        (useAttendanceStore.getState().events as any) ||
        [];
      if (!allEvents || allEvents.length === 0) return null;

      // Filter events active on dateStr
      const activeEvents = allEvents.filter((e: any) => {
        const s = toIstDateKey(e.date);
        const ed = toIstDateKey(e.endDate || e.date);
        return Boolean(s && ed && dateStr >= s && dateStr <= ed);
      });

      const EVENT_PRIORITY: Record<string, number> = {
        holiday: 0,
        restricted_holiday: 1,
        vacation: 2,
        exam: 3,
        fest: 4,
        institute: 5,
      };

      const sortedActive = [...activeEvents].sort((a, b) => {
        const pa =
          EVENT_PRIORITY[String(a.eventType || a.type || "").toLowerCase()] ??
          99;
        const pb =
          EVENT_PRIORITY[String(b.eventType || b.type || "").toLowerCase()] ??
          99;
        return pa - pb;
      });

      const activeEvent = sortedActive.length > 0 ? sortedActive[0] : null;

      // Find next upcoming event (date > dateStr)
      const futureEvents = allEvents
        .filter((e: any) => {
          const s = toIstDateKey(e.date);
          return Boolean(s && s > dateStr);
        })
        .sort((a, b) => {
          const sa = toIstDateKey(a.date) || "";
          const sb = toIstDateKey(b.date) || "";
          return sa.localeCompare(sb);
        });

      const nextEvent = futureEvents.length > 0 ? futureEvents[0] : null;
      const activeEvtType = String(
        activeEvent?.eventType || activeEvent?.type || "",
      ).toLowerCase();
      const activeEvtTitle = String(activeEvent?.title || "").toLowerCase();
      const isRestrictedHoliday =
        activeEvtType === "restricted_holiday" ||
        activeEvtTitle.includes("restricted");

      const isHoliday = Boolean(
        activeEvent?.isHoliday ||
          (!isRestrictedHoliday &&
            (["holiday", "vacation"].includes(activeEvtType) ||
              activeEvtTitle.includes("holiday") ||
              activeEvtTitle.includes("vacation") ||
              activeEvtTitle.includes("break"))),
      );

      const isExam = Boolean(
        ["exam", "midsem", "endsem", "ct", "lab_exam"].includes(
          String(
            activeEvent?.eventType || activeEvent?.type || "",
          ).toLowerCase(),
        ) && !isHoliday,
      );

      return {
        activeEvent,
        activeEvents: sortedActive,
        nextEvent,
        isHoliday,
        isExam,
      };
    } catch {
      return null;
    }
  };

  const resolveInitialAgenda = (dateStr: string): AgendaItem[] => {
    let agenda: AgendaItem[] = [];
    const dc = useCacheStore.getState().today?.[dateStr];
    if (dc?.agenda && dc.agenda.length > 0) {
      agenda = dc.agenda;
    } else {
      const monthStr = dateStr.slice(0, 7);
      const calDetails =
        useCacheStore.getState().calendar?.[monthStr]?.details?.[dateStr];
      if (calDetails && calDetails.length > 0) {
        agenda = buildLocalFallbackAgenda(dateStr);
      } else {
        const sem =
          dc?.activeSemester ||
          useCacheStore.getState().semester?.activeSemester ||
          null;
        if (sem) {
          const localSt = dc?.todayStatus || computeLocalTodayStatus(dateStr);
          if (!(localSt?.isHoliday || localSt?.isExam)) {
            agenda = buildLocalFallbackAgenda(dateStr, sem);
          }
        }
      }
    }
    return applyOfflineQueueToAgenda(agenda, dateStr);
  };

  const [agenda, setAgenda] = useState<AgendaItem[]>(() =>
    resolveInitialAgenda(targetDateStr),
  );
  const agendaRef = useRef<AgendaItem[]>(resolveInitialAgenda(targetDateStr));
  const lastStatusClickRef = useRef<{
    [itemId: string]: { status: string; time: number };
  }>({});
  const inFlightMarksCountRef = useRef<number>(0);
  const fetchSeqRef = useRef<number>(0);
  const targetDateStrRef = useRef<string>(targetDateStr);
  targetDateStrRef.current = targetDateStr;
  const abortControllerRef = useRef<AbortController | null>(null);
  const hasVerifiedSemesterRef = useRef<boolean>(false);
  const inFlightFetchPromiseRef = useRef<
    Record<string, Promise<void> | undefined>
  >({});
  const debounceUpdateTimerRef = useRef<any>(null);

  useEffect(() => {
    agendaRef.current = agenda;
  }, [agenda]);

  // Handle Home Screen Widget Deep Link Actions
  useEffect(() => {
    const action = searchParams.get("action");
    if (!action) return;

    if (action === "voice") {
      window.dispatchEvent(new Event("open-voice-mode"));
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("action");
          return next;
        },
        { replace: true },
      );
    } else if (action === "quick_log") {
      let ringTimer: ReturnType<typeof setTimeout> | null = null;
      const scrollTimer = setTimeout(() => {
        const firstUnmarked = agenda.find((a) => !a.status);
        if (firstUnmarked) {
          const el = document.getElementById(`agenda-item-${firstUnmarked.id}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.classList.add("ring-2", "ring-emerald-500", "ring-offset-2");
            ringTimer = setTimeout(
              () =>
                el.classList.remove(
                  "ring-2",
                  "ring-emerald-500",
                  "ring-offset-2",
                ),
              3000,
            );
          }
        }
        triggerDynamicHUD({
          type: "sparkle",
          label: "Quick Log Ready",
          subtitle: "Select class attendance status below",
          durationMs: 3500,
        });
      }, 400);

      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("action");
          return next;
        },
        { replace: true },
      );

      return () => {
        clearTimeout(scrollTimer);
        if (ringTimer) clearTimeout(ringTimer);
      };
    }
  }, [searchParams, agenda, setSearchParams]);
  const isEventMatchingDate = (ev: any, dateStr: string): boolean => {
    if (!ev || !ev.date) return false;
    const s = String(ev.date).slice(0, 10);
    const ed = String(ev.endDate || ev.date).slice(0, 10);
    return Boolean(s && dateStr >= s && dateStr <= ed);
  };
  const [activeSemester, setActiveSemester] = useState<any>(
    initialActiveSemester,
  );
  const localDateStatus = computeLocalTodayStatus(targetDateStr);
  const initialTodayStatus = dayCache?.todayStatus || localDateStatus || null;
  const [todayStatus, setTodayStatus] = useState<any>(
    initialActiveSemester ? initialTodayStatus : null,
  );

  const storeSubjectsForWidget = useAttendanceStore((state) => state.subjects);
  const storeOverallPctForWidget = useAttendanceStore(
    (state) => state.overallPercentage,
  );

  // Sync Android Home Screen Widgets whenever today's agenda, todayStatus, or attendance stats change
  useEffect(() => {
    const localTodayStr = format(new Date(), "yyyy-MM-dd");
    if (targetDateStr !== localTodayStr) return;
    WidgetBridgeService.syncFromAppState({
      agenda,
      overallPercentage: storeOverallPctForWidget,
      subjects: storeSubjectsForWidget,
      todayStatus,
      weeklySlots: useCacheStore.getState().timetable?.slots || [],
    });
  }, [
    agenda,
    todayStatus,
    targetDateStr,
    storeOverallPctForWidget,
    storeSubjectsForWidget,
  ]);
  const rawActiveEvent = activeSemester
    ? todayStatus?.activeEvent || null
    : null;
  const activeEvent = activeSemester
    ? isEventMatchingDate(rawActiveEvent, targetDateStr)
      ? rawActiveEvent
      : localDateStatus?.activeEvent || null
    : null;
  const rawNextEvent = activeSemester ? todayStatus?.nextEvent || null : null;
  const effectiveNextEvent = activeSemester
    ? rawNextEvent &&
      String(rawNextEvent.date || "").slice(0, 10) > targetDateStr
      ? rawNextEvent
      : localDateStatus?.nextEvent || null
    : null;
  const [onboardingStatus, setOnboardingStatus] = useState<any>(() => {
    return dayCache?.onboarding || null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (dayCache) return false;
    if (
      initialTodayStatus?.isHoliday ||
      initialTodayStatus?.isExam ||
      initialTodayStatus?.activeEvent
    )
      return false;
    const cachedSem = useCacheStore.getState().semester?.activeSemester;
    if (cachedSem?.id) return false;
    const initialAgenda = resolveInitialAgenda(targetDateStr);
    return initialAgenda.length === 0;
  });
  const storeActiveSemesterId = useAttendanceStore(
    (state) => state.activeSemesterId,
  );
  const storeHasActiveSemester = useAttendanceStore(
    (state) => state.hasActiveSemester,
  );
  const cachedActiveSemester = useCacheStore(
    (state) => state.semester?.activeSemester,
  );
  const isSemesterActive = Boolean(
    activeSemester ||
    storeHasActiveSemester ||
    storeActiveSemesterId ||
    onboardingStatus?.hasSemester ||
    cachedActiveSemester,
  );

  useEffect(() => {
    if (
      (storeHasActiveSemester && storeActiveSemesterId) ||
      cachedActiveSemester
    ) {
      const targetSem =
        cachedActiveSemester ||
        (storeHasActiveSemester
          ? useCacheStore.getState().semester?.activeSemester
          : null);
      if (
        targetSem &&
        (!activeSemester || activeSemester.id !== targetSem.id)
      ) {
        setActiveSemester(targetSem);
        setOnboardingStatus((prev: any) =>
          prev ? { ...prev, hasSemester: true } : prev,
        );
      }
    } else if (
      !storeHasActiveSemester &&
      !cachedActiveSemester &&
      activeSemester
    ) {
      setActiveSemester(null);
    }
  }, [
    storeHasActiveSemester,
    storeActiveSemesterId,
    cachedActiveSemester,
    activeSemester,
  ]);
  const [isCreateSemesterOpen, setIsCreateSemesterOpen] = useState(false);
  const [isTransitionModalOpen, setIsTransitionModalOpen] = useState(false);
  const [pendingTransitionPrompt, setPendingTransitionPrompt] = useState(false);
  const {
    versionGateCleared,
    profileResolved,
    tourResolved,
    bannerResolved,
    activeOverlay,
    claimOverlay,
    releaseOverlay,
  } = useOverlayQueueStore();

  useEffect(() => {
    if ((!versionGateCleared || (window as any).__ATTENDX_FORCED_UPDATE__) && isTransitionModalOpen) {
      setIsTransitionModalOpen(false);
      setPendingTransitionPrompt(true);
      releaseOverlay("transition");
    }
  }, [versionGateCleared, isTransitionModalOpen, releaseOverlay]);

  // Priority 4: open SemesterTransitionModal immediately after Version Gate (0), Personal Details (1), Tour (2), and Banner (3) settle
  useEffect(() => {
    if (!pendingTransitionPrompt) return;
    if (!versionGateCleared || !profileResolved || !tourResolved || !bannerResolved) return;
    if (
      activeOverlay !== null ||
      (window as any).__ATTENDX_FORCED_UPDATE__ ||
      (window as any).__ATTENDX_BANNER_OPEN__
    ) {
      return;
    }

    if (claimOverlay("transition")) {
      setPendingTransitionPrompt(false);
      setIsTransitionModalOpen(true);
    }
  }, [
    pendingTransitionPrompt,
    versionGateCleared,
    profileResolved,
    tourResolved,
    bannerResolved,
    activeOverlay,
    claimOverlay,
  ]);

  useEffect(() => {
    return () => {
      releaseOverlay("transition");
    };
  }, [releaseOverlay]);
  const [transitionStatus, setTransitionStatus] = useState<any>(() => {
    return useCacheStore.getState().semester?.transitionStatus ?? null;
  });

  // Trigger transition popup immediately from cached state or explicit query param without waiting on sibling API calls
  useEffect(() => {
    if (isTransitionModalOpen || (window as any).__ATTENDX_FORCED_UPDATE__) return;
    const hasPromptParam = searchParams.get("promptSemesterTransition") === "true";
    const cachedSem = activeSemester || useCacheStore.getState().semester?.activeSemester;
    const cachedTr = transitionStatus || useCacheStore.getState().semester?.transitionStatus;

    let semEnded = false;
    if (cachedSem?.endDate) {
      const semEnd = new Date(cachedSem.endDate);
      semEnd.setHours(23, 59, 59, 999);
      semEnded = new Date() > semEnd;
    }

    if (hasPromptParam) {
      if (versionGateCleared && claimOverlay("transition", { force: true })) {
        setPendingTransitionPrompt(false);
        setIsTransitionModalOpen(true);
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("promptSemesterTransition");
        setSearchParams(nextParams, { replace: true });
      } else {
        setPendingTransitionPrompt(true);
      }
      return;
    }

    const nextMeta = useCacheStore.getState().nextSemesterReminderMeta;
    const isCommenceDayReached = Boolean(
      cachedSem?.id &&
        nextMeta?.commencementDate &&
        nextMeta.previousSemesterId === cachedSem.id &&
        targetDateStr >= nextMeta.commencementDate,
    );

    if (cachedSem?.id && (semEnded || isCommenceDayReached || Boolean(cachedTr?.shouldPromptTransition))) {
      const stageKey = cachedTr?.transitionStage || "all_done";
      const snoozeKey = `attendx_snoozed_transition_${cachedSem.id}_${stageKey}`;
      const legacySessionKey = `attendx_dismissed_transition_${cachedSem.id}_${stageKey}`;
      const commenceWakeKey = `attendx_commence_wake_${cachedSem.id}`;
      // On Next Semester Commencement Date (or later), wake once even if snoozed earlier during break
      if (isCommenceDayReached && !localStorage.getItem(commenceWakeKey)) {
        try {
          localStorage.setItem(commenceWakeKey, "true");
          localStorage.removeItem(snoozeKey);
          sessionStorage.removeItem(legacySessionKey);
        } catch {}
      }
      let snoozedUntil = 0;
      try {
        snoozedUntil = Number(localStorage.getItem(snoozeKey) || 0);
        if (snoozedUntil > 0 && snoozedUntil <= Date.now()) {
          localStorage.removeItem(snoozeKey);
        }
      } catch {}
      const isSnoozed = snoozedUntil > Date.now();
      const dismissed = sessionStorage.getItem(legacySessionKey);
      if (!isSnoozed && !dismissed) {
        setPendingTransitionPrompt(true);
      }
    }
  }, [activeSemester, transitionStatus, versionGateCleared, searchParams, claimOverlay, setSearchParams]);
  const [dismissedReplayBannerKey, setDismissedReplayBannerKey] = useState<string | null>(null);
  const [glidingExtraId, setGlidingExtraId] = useState<string | null>(null);
  const [dyingExtras, setDyingExtras] = useState<
    Array<{ item: AgendaItem; index: number }>
  >([]);
  const [poppingExtraId, setPoppingExtraId] = useState<string | null>(null);
  const [hasUsedVoiceMode, setHasUsedVoiceMode] = useState<boolean>(() => {
    return (
      localStorage.getItem("onboarding_voice_mode") === "true" ||
      Boolean(dayCache?.onboarding?.hasUsedVoiceMode)
    );
  });
  const [hasUsedPredictive, setHasUsedPredictive] = useState<boolean>(() => {
    return (
      localStorage.getItem("onboarding_predictive") === "true" ||
      Boolean(dayCache?.onboarding?.hasUsedPredictive)
    );
  });
  const [hasUsedPeerSync, setHasUsedPeerSync] = useState<boolean>(() => {
    return (
      localStorage.getItem("onboarding_peer_sync") === "true" ||
      Boolean(dayCache?.onboarding?.hasUsedPeerSync)
    );
  });
  const [hasConfiguredSound, setHasConfiguredSound] = useState<boolean>(() => {
    return (
      localStorage.getItem("onboarding_sound_effects") === "true" ||
      localStorage.getItem("attendx_sound_effects_configured") === "true" ||
      Boolean(dayCache?.onboarding?.hasConfiguredSound)
    );
  });
  const [hasJoinedClassroom, setHasJoinedClassroom] = useState<boolean>(() => {
    return (
      localStorage.getItem("onboarding_classroom") === "true" ||
      Boolean(dayCache?.onboarding?.hasJoinedClassroom)
    );
  });

  useEffect(() => {
    const handleSoundToggled = () => {
      setHasConfiguredSound(true);
    };
    window.addEventListener("sound-effects-toggled", handleSoundToggled);
    return () =>
      window.removeEventListener("sound-effects-toggled", handleSoundToggled);
  }, []);

  useEffect(() => {
    const handleStepCompleted = (e: any) => {
      const step = e.detail?.step || e.detail;
      if (step === "voice_mode" || step === "onboarding_voice_mode") {
        setHasUsedVoiceMode(true);
        localStorage.setItem("onboarding_voice_mode", "true");
        setOnboardingStatus((prev: any) =>
          prev
            ? { ...prev, hasUsedVoiceMode: true }
            : { hasUsedVoiceMode: true },
        );
      } else if (
        step === "attendance" ||
        step === "hasAttendance" ||
        step === "onboarding_attendance"
      ) {
        localStorage.setItem("onboarding_attendance", "true");
        setOnboardingStatus((prev: any) =>
          prev ? { ...prev, hasAttendance: true } : { hasAttendance: true },
        );
      } else if (step === "predictive") {
        setHasUsedPredictive(true);
        localStorage.setItem("onboarding_predictive", "true");
        setOnboardingStatus((prev: any) =>
          prev
            ? { ...prev, hasUsedPredictive: true }
            : { hasUsedPredictive: true },
        );
      } else if (step === "peer_sync") {
        setHasUsedPeerSync(true);
        localStorage.setItem("onboarding_peer_sync", "true");
        setOnboardingStatus((prev: any) =>
          prev ? { ...prev, hasUsedPeerSync: true } : { hasUsedPeerSync: true },
        );
      } else if (step === "sound_effects") {
        setHasConfiguredSound(true);
        localStorage.setItem("onboarding_sound_effects", "true");
        localStorage.setItem("attendx_sound_effects_configured", "true");
        setOnboardingStatus((prev: any) =>
          prev
            ? { ...prev, hasConfiguredSound: true }
            : { hasConfiguredSound: true },
        );
      } else if (step === "classroom" || step === "onboarding_classroom") {
        setHasJoinedClassroom(true);
        localStorage.setItem("onboarding_classroom", "true");
        setOnboardingStatus((prev: any) =>
          prev
            ? { ...prev, hasJoinedClassroom: true }
            : { hasJoinedClassroom: true },
        );
      }
    };
    window.addEventListener(
      "onboarding-step-completed",
      handleStepCompleted as EventListener,
    );
    return () =>
      window.removeEventListener(
        "onboarding-step-completed",
        handleStepCompleted as EventListener,
      );
  }, []);

  const timetableCache = useCacheStore((state) => state.timetable);
  const hasActiveTimetable =
    onboardingStatus?.hasTimetable ??
    (timetableCache
      ? (timetableCache?.slots || []).filter(
          (s: any) => !s.validUntil || s.validUntil === null,
        ).length > 0
      : null);

  // Extra Lecture Modal State
  const [isAddExtraModalOpen, setIsAddExtraModalOpen] = useState(false);
  const [subjectsForExtra, setSubjectsForExtra] = useState<any[]>([]);
  const [isAddingExtra, setIsAddingExtra] = useState(false);
  const [extraStartTime, setExtraStartTime] = useState("09:00");

  const inferSubjectSlotType = (
    sub?: { name?: string | null; code?: string | null } | null,
  ): "Practical" | "Lecture" => {
    const code = String(sub?.code || "").trim();
    const name = String(sub?.name || "").trim();
    if (
      /(?:^|[_\-\s])(lab|prac|practical)(?:$|[_\-\s\d])/i.test(code) ||
      /lab$/i.test(code) ||
      /\b(lab|laboratory|practical|workshop)\b/i.test(name)
    ) {
      return "Practical";
    }
    return "Lecture";
  };

  const computeExtraEndTime = (
    startStr: string,
    slotType: "Practical" | "Lecture" | string,
  ): string => {
    if (!startStr || startStr === "00:00") return "00:00";
    const m = startStr.trim().match(/^(\d{1,2}):(\d{1,2})/);
    if (!m) return "00:00";
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(min)) return "00:00";
    const addMins = /practical|lab/i.test(slotType) ? 100 : 50;
    const total = (h * 60 + min + addMins) % (24 * 60);
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  };

  // Remark Modal / Prompt State
  const [selectedRemarkItem, setSelectedRemarkItem] = useState<{
    item: AgendaItem;
    status: string;
  } | null>(null);
  const [remarkInput, setRemarkInput] = useState("");

  // Mark Full Day State
  const [isMarkingFullDay, setIsMarkingFullDay] = useState(false);
  const [showMarkFullDayModal, setShowMarkFullDayModal] = useState(false);
  const [showAbsentRemarkInput, setShowAbsentRemarkInput] = useState(false);
  const [absentRemark, setAbsentRemark] = useState("");

  // Overlay state
  const lastGreetedDateRef = useRef<string | null>(null);
  const [showGreetingOverlay, setShowGreetingOverlay] = useState(false);

  // Register Android Hardware Back Button to dismiss open modals cleanly
  useEffect(() => {
    const unregister = useBackHandlerStore.getState().register(() => {
      if (selectedRemarkItem) {
        setSelectedRemarkItem(null);
        return true;
      }
      if (isAddExtraModalOpen) {
        setIsAddExtraModalOpen(false);
        return true;
      }
      if (showMarkFullDayModal) {
        setShowMarkFullDayModal(false);
        setShowAbsentRemarkInput(false);
        return true;
      }
      if (isCreateSemesterOpen) {
        setIsCreateSemesterOpen(false);
        return true;
      }
      if (isTransitionModalOpen) {
        setIsTransitionModalOpen(false);
        releaseOverlay("transition");
        return true;
      }
      return false;
    });
    return () => unregister();
  }, [
    selectedRemarkItem,
    isAddExtraModalOpen,
    showMarkFullDayModal,
    isCreateSemesterOpen,
    isTransitionModalOpen,
  ]);

  const markOnboardingStep = async (
    stepKey:
      | "voice_mode"
      | "predictive"
      | "peer_sync"
      | "sound_effects"
      | "attendance"
      | "classroom"
      | "dismiss",
  ) => {
    hapticSelection();
    if (stepKey === "classroom") {
      setHasJoinedClassroom(true);
      localStorage.setItem("onboarding_classroom", "true");
      setOnboardingStatus((prev: any) =>
        prev
          ? { ...prev, hasJoinedClassroom: true }
          : { hasJoinedClassroom: true },
      );
      api
        .patch("/users/onboarding-status", { step: "classroom" })
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("onboarding-step-completed", {
          detail: { step: "classroom" },
        }),
      );
    } else if (stepKey === "attendance") {
      localStorage.setItem("onboarding_attendance", "true");
      setOnboardingStatus((prev: any) =>
        prev ? { ...prev, hasAttendance: true } : { hasAttendance: true },
      );
      api
        .patch("/users/onboarding-status", { step: "attendance" })
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("onboarding-step-completed", {
          detail: { step: "attendance" },
        }),
      );
    } else if (stepKey === "voice_mode") {
      setHasUsedVoiceMode(true);
      localStorage.setItem("onboarding_voice_mode", "true");
      setOnboardingStatus((prev: any) =>
        prev ? { ...prev, hasUsedVoiceMode: true } : { hasUsedVoiceMode: true },
      );
      api
        .patch("/users/onboarding-status", { step: "voice_mode" })
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("onboarding-step-completed", {
          detail: { step: "voice_mode" },
        }),
      );
    } else if (stepKey === "predictive") {
      setHasUsedPredictive(true);
      localStorage.setItem("onboarding_predictive", "true");
      setOnboardingStatus((prev: any) =>
        prev
          ? { ...prev, hasUsedPredictive: true }
          : { hasUsedPredictive: true },
      );
      api
        .patch("/users/onboarding-status", { step: "predictive" })
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("onboarding-step-completed", {
          detail: { step: "predictive" },
        }),
      );
    } else if (stepKey === "peer_sync") {
      setHasUsedPeerSync(true);
      localStorage.setItem("onboarding_peer_sync", "true");
      setOnboardingStatus((prev: any) =>
        prev ? { ...prev, hasUsedPeerSync: true } : { hasUsedPeerSync: true },
      );
      api
        .patch("/users/onboarding-status", { step: "peer_sync" })
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("onboarding-step-completed", {
          detail: { step: "peer_sync" },
        }),
      );
    } else if (stepKey === "sound_effects") {
      setHasConfiguredSound(true);
      localStorage.setItem("onboarding_sound_effects", "true");
      localStorage.setItem("attendx_sound_effects_configured", "true");
      setOnboardingStatus((prev: any) =>
        prev
          ? { ...prev, hasConfiguredSound: true }
          : { hasConfiguredSound: true },
      );
      api
        .patch("/users/onboarding-status", { step: "sound_effects" })
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("onboarding-step-completed", {
          detail: { step: "sound_effects" },
        }),
      );
    } else if (stepKey === "dismiss") {
      if (typeof window !== "undefined") {
        localStorage.setItem("onboarding_dismissed", "true");
      }
      setOnboardingStatus((prev: any) =>
        prev
          ? { ...prev, onboardingDismissed: true }
          : { onboardingDismissed: true },
      );
      api
        .patch("/users/onboarding-status", { step: "dismiss" })
        .catch(() => {});
      triggerDynamicHUD({
        type: "success",
        label: "Checklist Dismissed",
        subtitle: "You can access all features anytime from the sidebar.",
      });
    }
  };

  const isStep1Done = Boolean(isSemesterActive);
  const isStep2Done = Boolean(
    onboardingStatus?.hasSubjects ||
    (useAttendanceStore.getState().subjects || []).length > 0,
  );
  const isStep3Done = Boolean(
    onboardingStatus?.hasTimetable || hasActiveTimetable,
  );
  const isStep4Done = Boolean(onboardingStatus?.hasCalendar);
  const isStep5Done = Boolean(
    onboardingStatus?.hasAttendance ||
    localStorage.getItem("onboarding_attendance") === "true" ||
    agenda.some(
      (a) => Boolean(a.status) && (a.status as any) !== "not_marked",
    ) ||
    (useAttendanceStore.getState().totalClasses || 0) > 0 ||
    (useAttendanceStore.getState().totalAttended || 0) > 0 ||
    (useAttendanceStore.getState().subjects || []).some(
      (s: any) => (s.attended || 0) > 0 || (s.total || 0) > 0,
    ),
  );
  const isStep6Done = Boolean(
    hasUsedVoiceMode ||
    localStorage.getItem("onboarding_voice_mode") === "true" ||
    onboardingStatus?.hasUsedVoiceMode,
  );
  const isStep7Done = Boolean(
    hasUsedPredictive ||
    localStorage.getItem("onboarding_predictive") === "true" ||
    onboardingStatus?.hasUsedPredictive,
  );
  const isStep8Done = Boolean(
    hasUsedPeerSync ||
    localStorage.getItem("onboarding_peer_sync") === "true" ||
    onboardingStatus?.hasUsedPeerSync,
  );
  const isStep9Done = Boolean(
    hasConfiguredSound ||
    localStorage.getItem("onboarding_sound_effects") === "true" ||
    localStorage.getItem("attendx_sound_effects_configured") === "true" ||
    onboardingStatus?.hasConfiguredSound,
  );
  const isStep10Done = Boolean(
    hasJoinedClassroom ||
    localStorage.getItem("onboarding_classroom") === "true" ||
    onboardingStatus?.hasJoinedClassroom,
  );

  const isAllOnboardingDone =
    isStep1Done &&
    isStep2Done &&
    isStep3Done &&
    isStep4Done &&
    isStep5Done &&
    isStep6Done &&
    isStep7Done &&
    isStep8Done &&
    isStep9Done &&
    isStep10Done;

  const isChecklistDismissed = Boolean(
    onboardingStatus?.onboardingDismissed ||
    localStorage.getItem("onboarding_dismissed") === "true",
  );

  const prevAllDoneRef = useRef(false);
  useEffect(() => {
    if (
      isAllOnboardingDone &&
      !prevAllDoneRef.current &&
      !isChecklistDismissed
    ) {
      prevAllDoneRef.current = true;
      SoundFX.playLevelUpCelebrationSound();
      hapticSuccess();
      triggerDynamicHUD({
        type: "sparkle",
        label: "All Onboarding Steps Completed! 🎉",
        subtitle:
          "Welcome to AttendX — Your academic cockpit is fully unlocked!",
      });
    }
  }, [isAllOnboardingDone, isChecklistDismissed]);

  const checklistSteps = [
    {
      id: 1,
      title: "Create an active semester",
      isCompleted: isStep1Done,
      onClick: () =>
        !isSemesterActive
          ? setIsCreateSemesterOpen(true)
          : navigate("/semester"),
    },
    {
      id: 2,
      title: "Add subjects and set targets",
      isCompleted: isStep2Done,
      onClick: () => navigate("/subjects"),
    },
    {
      id: 3,
      title: "Set up weekly timetable",
      isCompleted: isStep3Done,
      onClick: () => navigate("/timetable"),
    },
    {
      id: 4,
      title: "Sync your academic calendar",
      isCompleted: isStep4Done,
      onClick: () => navigate("/calendar"),
    },
    {
      id: 5,
      title: "Log your first attendance",
      isCompleted: isStep5Done,
      onClick: () => {
        const firstClassEl =
          document.querySelector('[id^="agenda-item-"]') ||
          document.querySelector(".agenda-card");
        if (firstClassEl) {
          firstClassEl.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          navigate("/today");
        }
      },
    },
    {
      id: 6,
      title: "Explore Hands-Free Voice Mode",
      isCompleted: isStep6Done,
      onClick: () => {
        setHasUsedVoiceMode(true);
        localStorage.setItem("onboarding_voice_mode", "true");
        setOnboardingStatus((prev: any) =>
          prev
            ? { ...prev, hasUsedVoiceMode: true }
            : { hasUsedVoiceMode: true },
        );
        markOnboardingStep("voice_mode");
        window.dispatchEvent(new Event("open-voice-mode"));
      },
    },
    {
      id: 7,
      title: "Unlock Predictive Analytics",
      isCompleted: isStep7Done,
      onClick: () => {
        markOnboardingStep("predictive");
        navigate("/predictive");
      },
    },
    {
      id: 8,
      title: "Mirror Timetable with Peer Sync",
      isCompleted: isStep8Done,
      onClick: () => {
        markOnboardingStep("peer_sync");
        navigate("/settings/peer-sync");
      },
    },
    {
      id: 9,
      title: "Configure Animation Sounds",
      isCompleted: isStep9Done,
      onClick: () => {
        markOnboardingStep("sound_effects");
        navigate("/settings?section=sounds");
      },
    },
    {
      id: 10,
      title: "Join your section classroom",
      isCompleted: isStep10Done,
      onClick: () => {
        navigate("/classrooms");
      },
    },
  ];

  const getHolidayAnimation = (activeEvent: any) => {
    let animType: any = "full_day_off";
    let animMsg = "Congratulations on a full day off! 🎉🥳";

    if (activeEvent?.title) {
      const title = activeEvent.title.toLowerCase();
      if (
        title.includes("break") ||
        title.includes("vacation") ||
        title.includes("recess") ||
        title.includes("trip") ||
        title.includes("tour")
      ) {
        animType = "vacation";
        animMsg = `${activeEvent.title}! Enjoy your well-deserved break & recharge! 🌴✈️`;
      } else if (title.includes("diwali") || title.includes("deepavali")) {
        animType = "diwali";
        animMsg = "Lighting candles & firecrackers for Diwali! 🪔✨";
      } else if (title.includes("republic")) {
        animType = "republic_day";
        animMsg = "Happy Republic Day! 🇮🇳";
      } else if (title.includes("independence")) {
        animType = "independence_day";
        animMsg = "Happy Independence Day! 🇮🇳✨";
      } else if (title.includes("christmas eve")) {
        animType = "christmas_eve";
        animMsg = "Christmas Eve! 🎄✨";
      } else if (title.includes("christmas")) {
        animType = "christmas";
        animMsg = "Santa Claus is here! Merry Christmas! 🎅🎄";
      } else if (title.includes("bakrid") || title.includes("zuha")) {
        animType = "bakrid";
        animMsg = "Eid al-Adha Mubarak! 🌙✨";
      } else if (title.includes("bhai duj")) {
        animType = "bhai_duj";
        animMsg = "Happy Bhai Duj! ✨";
      } else if (title.includes("buddha") || title.includes("purnima")) {
        animType = "buddha_purnima";
        animMsg = "Happy Buddha Purnima! ☸️🕊️";
      } else if (title.includes("dussehra")) {
        animType = "dussehra";
        animMsg = "Happy Dussehra! 🏹✨";
      } else if (
        title.includes("eid") ||
        title.includes("id-ul") ||
        title.includes("id-e") ||
        title.includes("fitr")
      ) {
        animType = "eid";
        animMsg = "Eid special! Eid Mubarak! 🌙🕌";
      } else if (title.includes("good friday")) {
        animType = "good_friday";
        animMsg = "Blessed Good Friday! ✝️🕊️";
      } else if (title.includes("holi") || title.includes("dolyatra")) {
        animType = "holi";
        animMsg = "Happy Holi! 🎨";
      } else if (title.includes("makar sankranti")) {
        animType = "makar_sankranti";
        animMsg = "Happy Makar Sankranti! 🪁✨";
      } else if (title.includes("new year")) {
        animType = "new_year";
        animMsg = "Happy New Year! 🎉✨";
      } else if (title.includes("pongal")) {
        animType = "pongal";
        animMsg = "Happy Pongal! 🌾✨";
      } else if (title.includes("ram navami")) {
        animType = "ram_navami";
        animMsg = "Happy Ram Navami! 🏹";
      } else if (
        title.includes("maha shivaratri") ||
        title.includes("shivaratri")
      ) {
        animType = "maha_shivaratri";
        animMsg = "Happy Maha Shivaratri! 🕉️✨";
      } else if (title.includes("mahavir")) {
        animType = "mahavir_jayanti";
        animMsg = "Happy Mahavir Jayanti! 🪷";
      } else if (title.includes("milad") || title.includes("nabi")) {
        animType = "milad_un_nabi";
        animMsg = "Milad-Un-Nabi Mubarak! 🌙✨";
      } else if (
        title.includes("rakshabandhan") ||
        title.includes("raksha bandhan")
      ) {
        animType = "rakshabandhan";
        animMsg = "Happy Raksha Bandhan! ✨";
      } else if (title.includes("gandhi")) {
        animType = "gandhi_jayanti";
        animMsg = "Happy Gandhi Jayanti! 👓";
      } else if (title.includes("ganesh") || title.includes("vinayaka")) {
        animType = "ganesh_chaturthi";
        animMsg = "Happy Ganesh Chaturthi! 🐘✨";
      } else if (title.includes("nanak") || title.includes("gurpurab")) {
        animType = "guru_nanak";
        animMsg = "Happy Gurpurab! 🛕";
      } else if (title.includes("janmashtami")) {
        animType = "janmashtami";
        animMsg = "Happy Krishna Janmashtami! 🦚";
      } else if (title.includes("muharram")) {
        animType = "muharram";
        animMsg = "Muharram special 🕌";
      } else if (
        title.includes("makar") ||
        title.includes("sankranti") ||
        title.includes("pongal") ||
        title.includes("lohari") ||
        title.includes("lohri")
      ) {
        animType = "makar_sankranti";
        animMsg = "Happy Makar Sankranti/Pongal! 🌾✨";
      } else if (title.includes("shivaratri") || title.includes("shivratri")) {
        animType = "maha_shivaratri";
        animMsg = "Happy Maha Shivaratri! 🕉️✨";
      } else if (title.includes("raksha") || title.includes("rakhi")) {
        animType = "rakshabandhan";
        animMsg = "Happy Rakshabandhan! ✨";
      } else if (
        (title.includes("midsem") ||
          title.includes("mid sem") ||
          title.includes("mid-sem") ||
          title.includes("midterm") ||
          title.includes("mid term") ||
          title.includes("endsem") ||
          title.includes("end sem") ||
          title.includes("end-sem") ||
          title.includes("exam")) &&
        !title.includes("break") &&
        !title.includes("vacation") &&
        !title.includes("recess")
      ) {
        animType = "exam";
        animMsg = "Focus mode activated. Best of luck on your exams! 📝✨";
      } else if (
        title.includes("lab") ||
        title.includes("practical") ||
        title.includes("demo") ||
        title.includes("viva")
      ) {
        animType = "practical";
        animMsg = "Practical / Lab Exams today. Best of luck! 🔬💻";
      }
    } else if (
      activeEvent?.eventType === "break" ||
      activeEvent?.eventType === "vacation"
    ) {
      animType = "vacation";
      animMsg = "Enjoy your vacation & recharge! 🌴✈️";
    } else if (
      (activeEvent?.eventType === "midsem" ||
        activeEvent?.eventType === "endsem" ||
        activeEvent?.eventType === "exam") &&
      !activeEvent?.title?.toLowerCase().includes("break")
    ) {
      animType = "exam";
      animMsg = "Focus mode activated. Best of luck on your exams! 📚💪";
    } else if (
      activeEvent?.eventType === "lab_exam" ||
      activeEvent?.eventType === "practical" ||
      activeEvent?.eventType === "lab"
    ) {
      animType = "practical";
      animMsg = "Practical / Lab Exams today. Best of luck! 🔬💻";
    } else if (activeEvent?.eventType === "ct") {
      animType = "exam";
      animMsg = "Cycle Test today. Stay focused! 📝";
    }
    return { animType, animMsg };
  };

  const fetchStats = useAttendanceStore((state) => state.fetchStats);
  const user = useAuthStore((state) => state.user);
  const targetPercentage = user?.targetAttendance ?? 75;

  const isBirthday = React.useMemo(() => {
    if (!user?.birthday) return false;
    const targetMonth = parseInt(targetDateStr.split("-")[1]);
    const targetDay = parseInt(targetDateStr.split("-")[2]);
    const bMonth = parseInt(user.birthday.split("T")[0].split("-")[1]);
    const bDay = parseInt(user.birthday.split("T")[0].split("-")[2]);
    return targetMonth === bMonth && targetDay === bDay;
  }, [user?.birthday, targetDateStr]);
  const { overallPercentage } = useAttendanceStore();

  const handleMarkFullDayAction = async (
    status: "present" | "absent" | "off" | "clear",
    remark?: string,
  ) => {
    if (agenda.length === 0) return;
    fetchSeqRef.current += 1;
    useAttendanceStore.getState().invalidateInFlightStats();
    setIsMarkingFullDay(true);
    const clearingWatchdog = setTimeout(() => setIsMarkingFullDay(false), 4000);
    try {
      const normalizedStatus = status === "clear" ? null : (status as any);

      // Optimistically update agenda
      const nextAgenda = agenda.map((a) => ({
        ...a,
        status: normalizedStatus,
        remarks:
          status === "clear"
            ? undefined
            : status === "absent"
              ? remark || a.remarks
              : a.remarks,
      }));
      setAgenda(nextAgenda);
      agendaRef.current = nextAgenda;

      // Update Today cache immediately
      const state = useCacheStore.getState();
      const currentTodayEntry = state.today?.[targetDateStr] || {};
      const nextTodayEntry: any = {
        ...currentTodayEntry,
        agenda: nextAgenda,
        todayStatus: currentTodayEntry.todayStatus ?? todayStatus ?? null,
        activeSemester,
        onboarding: onboardingStatus,
      };
      state.setCache("today", {
        ...state.today,
        [targetDateStr]: nextTodayEntry,
      });

      // Update Calendar cache
      const monthStr = targetDateStr.substring(0, 7);
      const existingMonthCache = state.calendar?.[monthStr] || {
        days: {},
        details: {},
      };
      const nextDays = { ...(existingMonthCache.days || {}) };
      const todayDateStr = format(new Date(), "yyyy-MM-dd");
      const isFutureDate = targetDateStr > todayDateStr;

      if (status === "off") {
        nextDays[targetDateStr] = "off";
      } else if (status === "present") {
        nextDays[targetDateStr] = "attended";
      } else if (status === "absent") {
        nextDays[targetDateStr] = "missed";
      } else {
        nextDays[targetDateStr] = isFutureDate ? "future" : "not_marked";
      }
      state.setCache("calendar", {
        ...state.calendar,
        [monthStr]: {
          ...existingMonthCache,
          days: nextDays,
          details: {
            ...(existingMonthCache.details || {}),
            [targetDateStr]: nextAgenda.map((item) => ({
              id: item.attendanceId || item.id,
              subjectId: item.subject?.id,
              subjectName: item.subject?.name || "Class",
              startTime: item.startTime || "00:00",
              endTime: item.endTime || "00:00",
              status:
                status === "clear"
                  ? isFutureDate
                    ? "future"
                    : "not_marked"
                  : status === "present"
                    ? "present"
                    : status === "absent"
                      ? "absent"
                      : "off",
              remarks: remark || item.remarks || null,
              isExtra: Boolean(item.isExtra || (item as any).overrideType === "extra_class"),
            })),
          },
        },
      });

      // Optimistically update historyLogs in useAttendanceStore
      const currentHistoryLogs = [
        ...(useAttendanceStore.getState().historyLogs || []),
      ];
      let filteredHistory = currentHistoryLogs.filter(
        (l: any) => !matchLogDate(l.date, targetDateStr),
      );
      if (status !== "clear") {
        const newHistoryEntries = nextAgenda.map((item) => ({
          date: targetDateStr,
          dateFormatted: formatIstShortDay(targetDateStr),
          subject: item.subject?.name || "Class",
          status:
            status === "present"
              ? "attended"
              : status === "absent"
                ? "missed"
                : status,
          time: item.startTime || undefined,
        }));
        filteredHistory = [...newHistoryEntries, ...filteredHistory];
      }
      // Synchronous optimistic recalculation of attendance store & subject stats
      let currentStoreSubjects = [
        ...(useAttendanceStore.getState().subjects || []),
      ];
      // Ground-truth fallback: If store subjects have 0 total classes, hydrate from cacheStore
      const storeTotal = currentStoreSubjects.reduce((acc, s: any) => acc + (Number(s.total) || 0), 0);
      if (storeTotal === 0) {
        const cachedStats = useCacheStore.getState().subjects?.stats || [];
        const cachedTotal = (Array.isArray(cachedStats) ? cachedStats : []).reduce(
          (acc: number, s: any) => acc + (Number(s.total) || 0), 0
        );
        if (cachedTotal > 0) {
          currentStoreSubjects = [...cachedStats];
        }
      }
      const targetPct = useAuthStore.getState().user?.targetAttendance ?? 75;

      const updatedStoreSubjects = currentStoreSubjects.map((sub: any) => {
        let attended = Number(sub.attended) || 0;
        let missed = Number(sub.missed) || 0;
        let off = Number(sub.off) || 0;
        let total = Number(sub.total) || 0;

        // Roll back old markings on this date for this subject
        agenda.forEach((oldItem) => {
          if (
            oldItem.subject?.id === sub.id ||
            oldItem.subject?.id === sub.subjectId
          ) {
            const oldSt = String(oldItem.status || "").toLowerCase();
            if (
              oldSt === "present" ||
              oldSt === "attended" ||
              oldSt === "medical" ||
              oldSt === "od"
            ) {
              attended = Math.max(0, attended - 1);
              total = Math.max(0, total - 1);
            } else if (oldSt === "absent" || oldSt === "missed") {
              missed = Math.max(0, missed - 1);
              total = Math.max(0, total - 1);
            } else if (oldSt === "off" || oldSt === "cancelled") {
              off = Math.max(0, off - 1);
            }
          }
        });

        // Apply new markings on this date for this subject
        if (status !== "clear") {
          nextAgenda.forEach((newItem) => {
            if (
              newItem.subject?.id === sub.id ||
              newItem.subject?.id === sub.subjectId
            ) {
              if (status === "present") {
                attended += 1;
                total += 1;
              } else if (status === "absent") {
                missed += 1;
                total += 1;
              } else if (status === "off") {
                off += 1;
              }
            }
          });
        }

        const subTargetPct = Number(
          sub.target ?? sub.targetPercentage ?? targetPct,
        );
        const pct = total > 0 ? (attended / total) * 100 : 0;
        const { canMiss, needAttend, statusText } = computeSubjectRunway(
          attended,
          total,
          subTargetPct,
        );

        return {
          ...sub,
          attended,
          missed,
          off,
          total,
          percentage: Number(pct.toFixed(1)),
          canMiss,
          needAttend,
          statusText,
        };
      });

      const newTotalAttended = updatedStoreSubjects.reduce(
        (sum, s) => sum + (s.attended || 0),
        0,
      );
      const newTotalClasses = updatedStoreSubjects.reduce(
        (sum, s) => sum + (s.total || 0),
        0,
      );
      const newOverallPercentage =
        newTotalClasses > 0 ? (newTotalAttended / newTotalClasses) * 100 : 0;

      useAttendanceStore.setState({
        historyLogs: filteredHistory,
        subjects: updatedStoreSubjects,
        totalAttended: newTotalAttended,
        totalClasses: newTotalClasses,
        overallPercentage: newOverallPercentage,
      });

      // Update subjects cache for SubjectsPage offline fallback
      const existingSubjectsCache = state.subjects || {};
      state.setCache("subjects", {
        ...existingSubjectsCache,
        stats: updatedStoreSubjects,
        subjects: existingSubjectsCache.subjects || [],
        activeSemesterId: activeSemester?.id || null,
      });

      // Optimistically update subject_logs for both 'all' and individual subjects
      const currentSubjCache = { ...(state.subject_logs || {}) };
      const allSubjLogsCache = currentSubjCache["all"] || { logs: [] };
      let updatedAllLogs = (allSubjLogsCache.logs || []).filter(
        (l: any) => !matchLogDate(l.date, targetDateStr),
      );

      const formattedLogDate = new Date(
        targetDateStr + "T00:00:00Z",
      ).toLocaleDateString("en-US", {
        timeZone: "UTC",
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      const logTimestamp = new Date(targetDateStr + "T00:00:00Z").getTime();
      const sortLogsChronologically = (list: any[]) =>
        [...list].sort((a, b) => {
          const dCmp = String(b.date || "")
            .slice(0, 10)
            .localeCompare(String(a.date || "").slice(0, 10));
          if (dCmp !== 0) return dCmp;
          return String(a.startTime || a.time || "00:00").localeCompare(
            String(b.startTime || b.time || "00:00"),
          );
        });

      const newLogs =
        status === "clear"
          ? []
          : nextAgenda.map((item) => {
              const subStat = updatedStoreSubjects.find(
                (s: any) =>
                  s.id === item.subject?.id || s.subjectId === item.subject?.id,
              );
              const rawSlotType = item.slotType || "Lecture";
              const formattedSlotType =
                rawSlotType.charAt(0).toUpperCase() + rawSlotType.slice(1);
              return {
                id: item.attendanceId || `optimistic-${Date.now()}-${item.id}`,
                subjectId: item.subject?.id,
                subjectName: item.subject?.name || "Class",
                subjectColor:
                  item.subject?.colorHex || subStat?.colorHex || "#8b5cf6",
                subjectColorHex:
                  item.subject?.colorHex || subStat?.colorHex || "#8b5cf6",
                date: targetDateStr,
                dateFormatted: formattedLogDate,
                timestamp: logTimestamp,
                target: subStat?.target ?? targetPct,
                currentPercentage: subStat?.percentage ?? 0,
                canMiss: subStat?.canMiss ?? 0,
                needAttend: subStat?.needAttend ?? 0,
                statusText: subStat?.statusText || "",
                slotType: formattedSlotType,
                isExtra: Boolean(item.type === "override" || item.isExtra),
                startTime: item.startTime || "00:00",
                endTime: item.endTime || "00:00",
                time: item.startTime || "00:00",
                status:
                  status === "present"
                    ? "present"
                    : status === "absent"
                      ? "absent"
                      : "off",
                remarks: remark || item.remarks || null,
                timetableSlotId: item.type === "slot" ? item.id : undefined,
                slotId: item.type === "slot" ? item.id : undefined,
                overrideId: item.type === "override" ? item.id : undefined,
              };
            });

      if (status !== "clear") {
        updatedAllLogs = sortLogsChronologically([
          ...newLogs,
          ...updatedAllLogs,
        ]);
      }
      currentSubjCache["all"] = {
        ...allSubjLogsCache,
        logs: updatedAllLogs,
        subjects: updatedStoreSubjects,
      };
      currentSubjCache["overall"] = currentSubjCache["all"];

      nextAgenda.forEach((item) => {
        if (!item.subject?.id) return;
        const subId = item.subject.id;
        const subCache = currentSubjCache[subId] || { logs: [] };
        let filteredSubLogs = (subCache.logs || []).filter(
          (l: any) => !matchLogDate(l.date, targetDateStr),
        );
        if (status !== "clear") {
          const itemLogsForSub = newLogs.filter((nl) => nl.subjectId === subId);
          if (itemLogsForSub.length > 0) {
            filteredSubLogs = sortLogsChronologically([
              ...itemLogsForSub,
              ...filteredSubLogs,
            ]);
          }
        }
        currentSubjCache[subId] = { ...subCache, logs: filteredSubLogs };
      });
      state.setCache("subject_logs", currentSubjCache);
      state.setCache("today", {
        ...state.today,
        [targetDateStr]: {
          ...state.today?.[targetDateStr],
          agenda: nextAgenda,
          todayStatus: state.today?.[targetDateStr]?.todayStatus ?? todayStatus ?? null,
          activeSemester,
          onboarding: {
            ...(onboardingStatus || {}),
            hasAttendance:
              status !== "clear" ? true : onboardingStatus?.hasAttendance,
          },
        },
      });
      if (status === "present") {
        localStorage.setItem("onboarding_attendance", "true");
        setOnboardingStatus((prev: any) => ({
          ...(prev || {}),
          hasAttendance: true,
        }));
        api
          .patch("/users/onboarding-status", { step: "attendance" })
          .catch(() => {});
        window.dispatchEvent(
          new CustomEvent("onboarding-step-completed", {
            detail: { step: "attendance" },
          }),
        );
        hapticSuccess();
        triggerAttendancePopup("thumbs_up", "All Classes Marked Present 👍");
        triggerDynamicHUD({
          type: "success",
          label: "Full Day Attended",
          subtitle: `All ${agenda.length} scheduled classes marked present`,
        });
      } else if (status === "absent") {
        localStorage.setItem("onboarding_attendance", "true");
        setOnboardingStatus((prev: any) => ({
          ...(prev || {}),
          hasAttendance: true,
        }));
        api
          .patch("/users/onboarding-status", { step: "attendance" })
          .catch(() => {});
        window.dispatchEvent(
          new CustomEvent("onboarding-step-completed", {
            detail: { step: "attendance" },
          }),
        );
        hapticWarning();
        triggerAttendancePopup("crying", "Full Day Marked Absent 😭");
        triggerDynamicHUD({
          type: "trash",
          label: "Full Day Absent",
          subtitle: remark
            ? `Reason: ${remark}`
            : `All ${agenda.length} classes marked missed`,
        });
      } else if (status === "off") {
        localStorage.setItem("onboarding_attendance", "true");
        setOnboardingStatus((prev: any) => ({
          ...(prev || {}),
          hasAttendance: true,
        }));
        api
          .patch("/users/onboarding-status", { step: "attendance" })
          .catch(() => {});
        window.dispatchEvent(
          new CustomEvent("onboarding-step-completed", {
            detail: { step: "attendance" },
          }),
        );
        hapticMedium();
        const { animType, animMsg } = getHolidayAnimation(activeEvent);
        triggerAttendancePopup(animType, animMsg);
        triggerDynamicHUD({
          type: "origami",
          label: "Full Day Off",
          subtitle: activeEvent?.title
            ? `${activeEvent.title} • Classes suspended`
            : "Classes suspended for today (no penalty)",
        });
      } else {
        setTodayStatus(null);
        hapticLight();
        triggerDynamicHUD({
          type: "trash",
          label: "Full Day Attendance Cleared",
          subtitle: `All ${agenda.length} classes reset to unrecorded`,
        });
      }

      // Close modal and reset state
      setShowMarkFullDayModal(false);
      setShowAbsentRemarkInput(false);
      setAbsentRemark("");

      // Backend API call: try dedicated batch endpoint, with fallback to per-slot
      try {
        await api.post("/attendance/mark-day", {
          date: targetDateStr,
          status,
          remarks: remark,
          semesterId: activeSemester?.id,
        });
      } catch (batchErr) {
        console.warn(
          "mark-day endpoint failed (handled by offline store interceptor):",
          batchErr,
        );
      }

      fetchStats();
      useCacheStore.getState().setCache("insights", null);
      if (status === "off" || status === "clear") {
        import("../../services/NotificationService")
          .then(({ NotificationService }) => NotificationService.autoScheduleFromTimetable())
          .catch(() => {});
      }
      window.dispatchEvent(
        new CustomEvent("attendance-updated", {
          detail: { source: "today-page" },
        }),
      );
    } catch (error) {
      console.error("Failed to mark full day:", error);
      // Preserves optimistic cache intact during connection timeouts
    } finally {
      clearTimeout(clearingWatchdog);
      setIsMarkingFullDay(false);
    }
  };

  const openAddExtraModal = async () => {
    const cacheSubsObj = useCacheStore.getState().subjects;
    const storeSubs = useAttendanceStore.getState().subjects;
    const cachedSubs =
      Array.isArray(storeSubs) && storeSubs.length > 0
        ? storeSubs
        : Array.isArray(cacheSubsObj)
          ? cacheSubsObj
          : cacheSubsObj?.subjects?.length > 0
            ? cacheSubsObj.subjects
            : cacheSubsObj?.stats?.length > 0
              ? cacheSubsObj.stats
              : useCacheStore.getState().subjects_overview || [];
    if (cachedSubs.length > 0) {
      setSubjectsForExtra(cachedSubs);
    }
    setIsAddExtraModalOpen(true);
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const res = await api.get("/subjects");
      const raw = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.subjects)
          ? res.data.subjects
          : [];
      if (raw.length > 0) {
        setSubjectsForExtra(raw);
      }
    } catch (err) {
      console.warn("Using offline cached subjects for extra class modal:", err);
    }
  };

  const handleAddExtraLecture = async (subjectId: string) => {
    // 1. Optimistic 0ms UI Update
    const tempId = `temp_extra_${Date.now()}`;
    const selectedSub = subjectsForExtra.find((s) => s.id === subjectId) || {
      id: subjectId,
      name: "Extra Lecture",
    };
    const inferredSlotType = inferSubjectSlotType(selectedSub);
    const resolvedStart = extraStartTime || "09:00";
    const resolvedEnd = computeExtraEndTime(resolvedStart, inferredSlotType);
    const reasonLabel =
      inferredSlotType === "Practical" ? "Extra Practical" : "Extra Lecture";

    const optimisticItem: AgendaItem = {
      id: tempId,
      type: "override",
      isExtra: true,
      subject: {
        id: selectedSub.id,
        name: selectedSub.name,
        code: selectedSub.code,
        colorHex: selectedSub.colorHex,
      },
      startTime: resolvedStart,
      endTime: resolvedEnd,
      slotType: inferredSlotType,
      status: null,
      remarks: reasonLabel,
      attendanceId: null,
    };

    // Close modal and trigger 4.0s Spark Pop Entrance
    setIsAddExtraModalOpen(false);
    hapticSuccess();
    setPoppingExtraId(tempId);
    SoundFX.playSnapPopSound();
    triggerDynamicHUD({
      type: "sparkle",
      label: `${reasonLabel} Added (${resolvedStart} - ${resolvedEnd})`,
      durationMs: 4500,
    });
    setTimeout(() => {
      setPoppingExtraId((curr) => (curr === tempId ? null : curr));
    }, 4000);
    setAgenda((prev) => {
      const next = [...prev, optimisticItem].sort((a, b) =>
        (a.startTime || "").localeCompare(b.startTime || ""),
      );
      agendaRef.current = next;
      const cacheState = useCacheStore.getState();
      const existing = cacheState.today?.[targetDateStr] || {};
      cacheState.setCache("today", {
        ...cacheState.today,
        [targetDateStr]: { ...existing, agenda: next, activeSemester },
      });

      // Immediately sync the newly added extra class to Calendar cache (marks day incomplete/grey dot until marked)
      const monthStr = targetDateStr.substring(0, 7);
      const existingMonth = cacheState.calendar?.[monthStr];
      if (existingMonth) {
        const todayDateStr = format(new Date(), "yyyy-MM-dd");
        const nextDetails = next.map((a) => ({
          id: a.attendanceId || `today-${a.id}`,
          subjectId: a.subject?.id,
          subjectName: a.subject?.name || "Class",
          startTime: a.startTime || "00:00",
          endTime: a.endTime || "00:00",
          status:
            a.status ||
            (targetDateStr > todayDateStr ? "future" : "not_marked"),
          remarks: a.remarks || null,
          isExtra: Boolean(a.isExtra || a.overrideType === "extra_class" || (a.type === "override" && a.isExtra)),
        }));
        cacheState.setCache("calendar", {
          ...cacheState.calendar,
          [monthStr]: {
            ...existingMonth,
            days: {
              ...(existingMonth.days || {}),
              [targetDateStr]:
                targetDateStr > todayDateStr ? "future" : "not_marked",
            },
            details: {
              ...(existingMonth.details || {}),
              [targetDateStr]: nextDetails,
            },
          },
        });
      }
      return next;
    });

    // Smoothly scroll down to the newly added extra class card so the user witnesses the entrance animation
    setTimeout(() => {
      const el = document.getElementById(`agenda-item-${tempId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);

    try {
      setIsAddingExtra(true);
      const res = await api.post("/timetable/extra-class", {
        tempId,
        semesterId: activeSemester?.id,
        subjectId,
        date: targetDateStr,
        startTime: resolvedStart,
        endTime: resolvedEnd,
        reason: reasonLabel,
      });
      const realId = !res.data?._queued ? res.data?.id : null;
      if (realId) {
        setAgenda((prev) => {
          const next = prev.map((item) =>
            item.id === tempId ? { ...item, id: realId } : item,
          );
          agendaRef.current = next;
          const cacheState = useCacheStore.getState();
          const existing = cacheState.today?.[targetDateStr];
          if (existing) {
            cacheState.setCache("today", {
              ...cacheState.today,
              [targetDateStr]: { ...existing, agenda: next },
            });
          }
          const monthStr = targetDateStr.substring(0, 7);
          const existingMonth = cacheState.calendar?.[monthStr];
          if (existingMonth?.details?.[targetDateStr]) {
            cacheState.setCache("calendar", {
              ...cacheState.calendar,
              [monthStr]: {
                ...existingMonth,
                details: {
                  ...existingMonth.details,
                  [targetDateStr]: existingMonth.details[targetDateStr].map((d: any) =>
                    d.id === tempId || d.id === `today-${tempId}` || d.overrideId === tempId
                      ? {
                          ...d,
                          id: d.id === `today-${tempId}` ? `today-${realId}` : realId,
                          overrideId: d.overrideId === tempId ? realId : d.overrideId,
                        }
                      : d,
                  ),
                },
              },
            });
          }
          return next;
        });
      }
      fetchStats();
      import("../../services/NotificationService")
        .then(({ NotificationService }) => NotificationService.autoScheduleFromTimetable())
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("attendance-updated", {
          detail: { source: "today-page" },
        }),
      );
      window.dispatchEvent(
        new CustomEvent("timetable-updated", {
          detail: { source: "today-page" },
        }),
      );
    } catch (err: any) {
      console.error("Failed to add extra lecture:", err);
      const isOffline =
        typeof navigator !== "undefined" &&
        (!navigator.onLine ||
          err?.message === "Network Error" ||
          err?.code === "ERR_NETWORK");
      if (!isOffline) {
        toast.error("Failed to add extra lecture");
        // Roll back optimistic card across UI, today cache, and calendar cache
        setAgenda((prev) => {
          const reverted = prev.filter((item) => item.id !== tempId);
          agendaRef.current = reverted;
          const cacheState = useCacheStore.getState();
          const existingToday = cacheState.today?.[targetDateStr];
          if (existingToday) {
            cacheState.setCache("today", {
              ...cacheState.today,
              [targetDateStr]: { ...existingToday, agenda: reverted },
            });
          }
          const monthStr = targetDateStr.substring(0, 7);
          const existingMonth = cacheState.calendar?.[monthStr];
          if (existingMonth?.details?.[targetDateStr]) {
            const revertedDetails = existingMonth.details[targetDateStr].filter(
              (d: any) =>
                d.id !== tempId &&
                d.id !== `today-${tempId}` &&
                d.overrideId !== tempId,
            );
            cacheState.setCache("calendar", {
              ...cacheState.calendar,
              [monthStr]: {
                ...existingMonth,
                details: {
                  ...existingMonth.details,
                  [targetDateStr]: revertedDetails,
                },
              },
            });
          }
          return reverted;
        });
      }
    } finally {
      setIsAddingExtra(false);
    }
  };

  const handleDeleteExtraClass = async (overrideId: string) => {
    const itemIndex = agendaRef.current.findIndex(
      (item) => item.id === overrideId,
    );
    const itemToDelete =
      itemIndex >= 0 ? agendaRef.current[itemIndex] : undefined;
    confirmDeleteToast({
      title: "Delete Extra Class",
      description:
        "Are you sure you want to remove this extra class? It will be deleted from your daily schedule.",
      itemName: itemToDelete?.subject?.name
        ? `${itemToDelete.subject.name} (${itemToDelete.startTime})`
        : undefined,
      confirmLabel: "Delete Class",
      onConfirm: async () => {
        // 1. Trigger 4.0s Paper Aeroplane Glider Deletion choreography on snapshot
        hapticSuccess();
        setGlidingExtraId(overrideId);
        if (itemToDelete) {
          setDyingExtras((prev) =>
            prev.some((d) => d.item.id === overrideId)
              ? prev
              : [...prev, { item: itemToDelete, index: Math.max(0, itemIndex) }],
          );
        }
        SoundFX.playPaperAirplaneSound();
        triggerDynamicHUD({
          type: "plane",
          label: "Extra Class Glided Away",
          durationMs: 4500,
        });
        setTimeout(() => {
          setDyingExtras((prev) =>
            prev.filter((d) => d.item.id !== overrideId),
          );
          setGlidingExtraId((curr) => (curr === overrideId ? null : curr));
        }, 4000);

        // 2. Immediately update Agenda, Caches, Stores & Backend at 0ms
        setAgenda((prev) => {
          const next = prev.filter((item) => item.id !== overrideId);
          agendaRef.current = next;
          const cacheState = useCacheStore.getState();
          const existing = cacheState.today?.[targetDateStr];
          if (existing) {
            cacheState.setCache("today", {
              ...cacheState.today,
              [targetDateStr]: { ...existing, agenda: next },
            });
          }
          return next;
        });

        // Evict from subject_logs cache
        const evictFromSubjectLogs = (cacheKey: string) => {
          const subjCache = useCacheStore.getState().subject_logs?.[cacheKey];
          if (subjCache && subjCache.logs) {
            const nextLogs = subjCache.logs.filter((l: any) => {
              if (!matchLogDate(l.date, targetDateStr)) return true;
              if (
                itemToDelete?.subject?.id &&
                l.subjectId &&
                l.subjectId !== itemToDelete.subject.id
              )
                return true;
              if (l.overrideId) return l.overrideId !== overrideId;
              if (
                itemToDelete?.attendanceId &&
                l.id === itemToDelete.attendanceId
              )
                return false;
              if (l.id === overrideId) return false;
              if (
                !l.overrideId &&
                !l.slotId &&
                itemToDelete?.startTime &&
                l.time &&
                (l.time === itemToDelete.startTime ||
                  String(l.time).startsWith(itemToDelete.startTime))
              )
                return false;
              return true;
            });
            useCacheStore.getState().setCache("subject_logs", {
              ...useCacheStore.getState().subject_logs,
              [cacheKey]: { ...subjCache, logs: nextLogs },
            });
          }
        };
        evictFromSubjectLogs("all");
        evictFromSubjectLogs("overall");
        if (itemToDelete?.subject?.id) {
          evictFromSubjectLogs(itemToDelete.subject.id);
        }

        // Roll back attendance stats in useAttendanceStore and useCacheStore
        if (itemToDelete && Boolean(itemToDelete.status)) {
          const store = useAttendanceStore.getState();
          const subjects = [...store.subjects];
          const subIndex = subjects.findIndex(
            (s) =>
              s.id === itemToDelete.subject?.id ||
              s.subjectId === itemToDelete.subject?.id,
          );
          if (subIndex !== -1) {
            const s = { ...subjects[subIndex] };
            const st = String(itemToDelete.status || "").toLowerCase();
            if (["present", "attended", "medical", "od"].includes(st)) {
              s.attended = Math.max(0, (Number(s.attended) || 0) - 1);
              s.total = Math.max(0, (Number(s.total) || 0) - 1);
            } else if (["absent", "missed"].includes(st)) {
              s.missed = Math.max(0, (Number(s.missed) || 0) - 1);
              s.total = Math.max(0, (Number(s.total) || 0) - 1);
            } else if (["off", "cancelled"].includes(st)) {
              s.off = Math.max(0, (Number(s.off) || 0) - 1);
            }
            s.percentage =
              s.total > 0
                ? Number(((s.attended / s.total) * 100).toFixed(1))
                : 0;
            const target =
              Number((s as any).target ?? (s as any).targetPercentage) ||
              (useAuthStore.getState().user?.targetAttendance ?? 75);
            const { canMiss, needAttend, statusText } = computeSubjectRunway(
              s.attended,
              s.total,
              target,
            );
            s.canMiss = canMiss;
            s.needAttend = needAttend;
            s.statusText = statusText;
            subjects[subIndex] = s;

            const totalAttended = subjects.reduce(
              (sum, sub) => sum + (sub.attended || 0),
              0,
            );
            const totalClasses = subjects.reduce(
              (sum, sub) => sum + (sub.total || 0),
              0,
            );
            const overallPercentage =
              totalClasses > 0 ? (totalAttended / totalClasses) * 100 : 0;

            useAttendanceStore.setState({
              subjects,
              totalAttended,
              totalClasses,
              overallPercentage,
            });
            useCacheStore.getState().setCache("subjects", {
              ...(useCacheStore.getState().subjects || {}),
              stats: subjects,
              subjects: useCacheStore.getState().subjects?.subjects || [],
              activeSemesterId: activeSemester?.id || null,
            });
          }
        }

        // Evict from useAttendanceStore historyLogs
        const currentHistory = (
          useAttendanceStore.getState().historyLogs || []
        ).filter((l: any) => {
          if (!matchLogDate(l.date, targetDateStr)) return true;
          if (l.overrideId && l.overrideId === overrideId) return false;
          if (
            itemToDelete?.attendanceId &&
            l.id === itemToDelete.attendanceId
          )
            return false;
          if (
            l.subject === itemToDelete?.subject?.name &&
            (!itemToDelete?.startTime ||
              l.time === itemToDelete.startTime ||
              String(l.time || "").startsWith(itemToDelete.startTime))
          )
            return false;
          return true;
        });
        useAttendanceStore.setState({ historyLogs: currentHistory });

        // Evict from Calendar Cache using local date
        const monthStr = targetDateStr.substring(0, 7);
        const existingMonth = useCacheStore.getState().calendar?.[monthStr];
        if (existingMonth && existingMonth.details?.[targetDateStr]) {
          const filteredDetails = (
            existingMonth.details[targetDateStr] || []
          ).filter((d: any) => {
            if (
              d.id === overrideId ||
              d.id === `today-${overrideId}` ||
              d.id === `unmarked-${overrideId}` ||
              d.id === itemToDelete?.attendanceId
            )
              return false;
            if (d.overrideId && d.overrideId === overrideId) return false;
            if (
              d.isExtra &&
              d.subjectId === itemToDelete?.subject?.id &&
              d.startTime === itemToDelete?.startTime
            )
              return false;
            return true;
          });

          const todayDateStr = format(new Date(), "yyyy-MM-dd");
          const marked = filteredDetails.filter(
            (d: any) =>
              d.status && d.status !== "not_marked" && d.status !== "future",
          );
          const isFullyMarked =
            filteredDetails.length > 0 &&
            marked.length === filteredDetails.length;
          let nextDayStatus =
            targetDateStr > todayDateStr ? "future" : "not_marked";
          if (isFullyMarked) {
            const hasAttended = marked.some((d: any) =>
              ["present", "attended", "medical", "od"].includes(
                String(d.status).toLowerCase(),
              ),
            );
            const hasMissed = marked.some((d: any) =>
              ["absent", "missed"].includes(String(d.status).toLowerCase()),
            );
            const allOff = marked.every((d: any) =>
              ["off", "cancelled"].includes(String(d.status).toLowerCase()),
            );
            if (allOff) nextDayStatus = "off";
            else if (hasAttended && hasMissed) nextDayStatus = "mixed";
            else if (hasAttended) nextDayStatus = "attended";
            else if (hasMissed) nextDayStatus = "missed";
            else nextDayStatus = "off";
          }

          useCacheStore.getState().setCache("calendar", {
            ...useCacheStore.getState().calendar,
            [monthStr]: {
              ...existingMonth,
              days: {
                ...(existingMonth.days || {}),
                [targetDateStr]: nextDayStatus,
              },
              details: {
                ...(existingMonth.details || {}),
                [targetDateStr]: filteredDetails,
              },
            },
          });
        }

        // Purge unsynced offline creations/marks for this extra class
        useOfflineStore.setState((state) => ({
          queue: state.queue.filter((req) => {
            const reqStr = JSON.stringify(req.data || {});
            if (
              req.url.includes("/timetable/extra-class") &&
              (reqStr.includes(overrideId) || req.tempId === overrideId)
            ) {
              return false;
            }
            if (
              req.url.includes("/attendance/mark") &&
              reqStr.includes(overrideId)
            ) {
              return false;
            }
            return true;
          }),
        }));

        if (!overrideId.startsWith("temp")) {
          try {
            await api.delete(`/timetable/extra-class/${overrideId}`);
          } catch (delErr: any) {
            if (delErr?.response?.status !== 404) {
              toast.error(
                delErr?.response?.data?.message ||
                  "Failed to delete extra class",
              );
              delete inFlightFetchPromiseRef.current[targetDateStr];
              fetchData(targetDateStr, undefined, true);
              fetchStats(true);
              return;
            }
          }
        }

        fetchStats();
        window.dispatchEvent(
          new CustomEvent("attendance-updated", {
            detail: { source: "today-page", passive: true },
          }),
        );
        window.dispatchEvent(
          new CustomEvent("timetable-updated", {
            detail: { source: "today-page" },
          }),
        );
      },
    });
  };

  const fetchData = async (overrideDate?: string, signal?: AbortSignal, force = false) => {
    const reqDate = overrideDate || targetDateStrRef.current;
    if (inFlightFetchPromiseRef.current[reqDate] && !signal?.aborted && !force) {
      return inFlightFetchPromiseRef.current[reqDate];
    }
    delete inFlightFetchPromiseRef.current[reqDate];
    const myFetchSeq = ++fetchSeqRef.current;

    // Safety timeout to guarantee isLoading never gets permanently stuck
    const safetyTimer = setTimeout(() => {
      if (myFetchSeq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }, 3500);

    const runPromise = (async () => {
      try {
        const existingDayCache = useCacheStore.getState().today?.[reqDate];
        const cachedSem =
          existingDayCache?.activeSemester ||
          useCacheStore.getState().semester?.activeSemester ||
          null;
        const validCachedSem =
          cachedSem?.id && cachedSem.id !== "active-semester"
            ? cachedSem
            : null;
        const knownSem = activeSemester || validCachedSem || null;
        const knownSemesterId =
          knownSem?.id ||
          useAttendanceStore.getState().activeSemesterId ||
          useCacheStore.getState().semester?.activeSemester?.id;

        if (!existingDayCache && !knownSem && agendaRef.current.length === 0) {
          setIsLoading(true);
        }

        // Fire transition-status updates immediately upon resolution rather than blocking behind sibling agenda calls
        const transitionStatusPromise = api
          .get("/semesters/transition-status", { signal, silent: true, skipToast: true } as any)
          .then((trRes) => {
            if (signal?.aborted) return trRes;
            const fetchedTrStatus = trRes?.data;
            if (fetchedTrStatus?.hasActiveSemester) {
              setTransitionStatus(fetchedTrStatus);
              const curSemCache = useCacheStore.getState().semester;
              useCacheStore.getState().setCache("semester", {
                ...curSemCache,
                transitionStatus: fetchedTrStatus,
              });
              NotificationService.syncPostExamAutoPauseState();
              const trSem = fetchedTrStatus.activeSemester || curSemCache?.activeSemester;
              const trEvents = useAttendanceStore.getState().events || curSemCache?.events || [];
              NotificationService.scheduleNextSemesterCommencementReminder(trEvents, trSem).catch(() => {});

              if (
                fetchedTrStatus.shouldPromptTransition &&
                !(window as any).__ATTENDX_FORCED_UPDATE__ &&
                fetchedTrStatus.activeSemester?.id
              ) {
                const stageKey = fetchedTrStatus.transitionStage || "all_done";
                const snoozeKey = `attendx_snoozed_transition_${fetchedTrStatus.activeSemester.id}_${stageKey}`;
                const snoozedUntil = Number(localStorage.getItem(snoozeKey) || 0);
                const dismissed = sessionStorage.getItem(
                  `attendx_dismissed_transition_${fetchedTrStatus.activeSemester.id}_${stageKey}`,
                );
                if (snoozedUntil <= Date.now() && !dismissed) {
                  setPendingTransitionPrompt(true);
                }
              }
            }
            return trRes;
          });

        // If we haven't synced with the server yet, or if knownSem is missing/unverified, verify with /api/semesters/active
        const shouldQuerySem = !hasVerifiedSemesterRef.current || !knownSem;
        const [semSettled, statusSettledInitial, res, onboardRes, trSettled] =
          await Promise.allSettled([
            !shouldQuerySem
              ? Promise.resolve({ data: knownSem })
              : api.get("/semesters/active", { signal }),
            api.get(
              `/events/today-status?${knownSemesterId ? `semesterId=${knownSemesterId}&` : ""}date=${reqDate}`,
              { signal },
            ),
            api.get(`/attendance/today?date=${reqDate}${force ? "&force=true" : ""}`, { signal }),
            api.get("/users/onboarding-status", { signal }),
            transitionStatusPromise,
          ]);

        // CRITICAL RACE CONDITION GUARD:
        // If signal was aborted OR user has already navigated to a different date, DISCARD immediately!
        if (
          signal?.aborted ||
          reqDate !== targetDateStrRef.current ||
          myFetchSeq !== fetchSeqRef.current
        ) {
          return;
        }

        if (semSettled.status === "fulfilled") {
          hasVerifiedSemesterRef.current = true;
        }
        const semData =
          semSettled.status === "fulfilled" ? semSettled.value.data : knownSem;
        let statusRes = statusSettledInitial;
        let fetchedTrStatus: any = null;

        if (semData) {
          setActiveSemester(semData);
          const semesterId = semData.id;
          useAttendanceStore.setState({
            activeSemesterId: semesterId,
            hasActiveSemester: true,
          });

          if (knownSemesterId && knownSemesterId !== semesterId) {
            const [lateStatus] = await Promise.allSettled([
              api.get(
                `/events/today-status?semesterId=${semesterId}&date=${reqDate}`,
                { signal },
              ),
            ]);
            if (
              signal?.aborted ||
              reqDate !== targetDateStrRef.current ||
              myFetchSeq !== fetchSeqRef.current
            ) {
              return;
            }
            statusRes = lateStatus;
          }

          const semEndDate = new Date(semData.endDate);
          semEndDate.setHours(23, 59, 59, 999);
          const now = new Date();
          const hasPromptParam =
            searchParams.get("promptSemesterTransition") === "true";

          if (trSettled.status === "fulfilled" && trSettled.value?.data?.hasActiveSemester) {
            fetchedTrStatus = trSettled.value.data;
            setTransitionStatus(fetchedTrStatus);
            const curSemCache = useCacheStore.getState().semester;
            useCacheStore.getState().setCache("semester", {
              ...curSemCache,
              transitionStatus: fetchedTrStatus,
            });
          }

          const shouldPrompt =
            hasPromptParam ||
            now > semEndDate ||
            Boolean(fetchedTrStatus?.shouldPromptTransition);
          if (shouldPrompt && !(window as any).__ATTENDX_FORCED_UPDATE__) {
            const stageKey = fetchedTrStatus?.transitionStage || "all_done";
            const dismissed = sessionStorage.getItem(
              `attendx_dismissed_transition_${semData.id}_${stageKey}`,
            );
            if (!dismissed) {
              setPendingTransitionPrompt(true);
            }
          }
          if (hasPromptParam) {
            const nextParams = new URLSearchParams(searchParams);
            nextParams.delete("promptSemesterTransition");
            setSearchParams(nextParams, { replace: true });
          }
        } else if (
          semSettled.status === "fulfilled" &&
          !semSettled.value.data
        ) {
          setActiveSemester(null);
          setTodayStatus(null);
          setAgenda([]);
          agendaRef.current = [];
          useAttendanceStore.getState().resetAttendanceStore();
          useCacheStore.getState().setCache("semester", {
            ...useCacheStore.getState().semester,
            activeSemester: null,
          });
        }

        if (res.status === "rejected") throw res.reason;

        let nextTodayStatus = existingDayCache?.todayStatus || null;
        let nextAgenda: AgendaItem[] = [];
        let nextOnboarding = existingDayCache?.onboarding || null;

        if (statusRes.status === "fulfilled" && statusRes.value.data !== null) {
          nextTodayStatus = statusRes.value.data;
          setTodayStatus(nextTodayStatus);
        }

        if (res.status === "fulfilled") {
          if (
            signal?.aborted ||
            reqDate !== targetDateStrRef.current ||
            myFetchSeq !== fetchSeqRef.current
          ) {
            return;
          }
          nextAgenda = Array.isArray(res.value.data) ? res.value.data : [];
          const viewLastTeaching = toIstDateKey(fetchedTrStatus?.lastTeachingDate);
          const isTrTeachingEndedForReq = Boolean(
            fetchedTrStatus?.isTeachingEnded &&
              (!viewLastTeaching || reqDate > viewLastTeaching),
          );
          // Self-heal ONLY if active timetable slots exist in cache
          if (
            nextAgenda.length === 0 &&
            semData &&
            !(
              nextTodayStatus?.isHoliday ||
              nextTodayStatus?.isExam ||
              nextTodayStatus?.isBeforeSemester ||
              nextTodayStatus?.isPastTeaching ||
              isTrTeachingEndedForReq
            )
          ) {
            const currentTtCache = useCacheStore.getState().timetable;
            const hasActiveSlots =
              (currentTtCache?.slots || []).filter(
                (s: any) => !s.validUntil || s.validUntil === null,
              ).length > 0;
            if (hasActiveSlots) {
              const localFallback = buildLocalFallbackAgenda(reqDate, semData);
              if (localFallback.length > 0) {
                nextAgenda = localFallback;
              }
            }
          }
          nextAgenda = applyOfflineQueueToAgenda(nextAgenda, reqDate);
          if (inFlightMarksCountRef.current > 0) {
            setAgenda((prev) => {
              const merged = nextAgenda.map((serverItem) => {
                const localItem = prev.find((p) => p.id === serverItem.id);
                if (localItem && localItem.status !== null) {
                  return {
                    ...serverItem,
                    status: localItem.status,
                    remarks: localItem.remarks,
                    attendanceId:
                      localItem.attendanceId ?? serverItem.attendanceId,
                  };
                }
                return serverItem;
              });
              agendaRef.current = merged;
              return merged;
            });
          } else {
            setAgenda(nextAgenda);
            agendaRef.current = nextAgenda;
          }
        } else if (myFetchSeq === fetchSeqRef.current) {
          setAgenda([]);
          agendaRef.current = [];
        }

        if (onboardRes.status === "fulfilled") {
          const rawOnboarding = onboardRes.value.data || {};
          const isDismissed = Boolean(
            rawOnboarding?.onboardingDismissed ||
            localStorage.getItem("onboarding_dismissed") === "true",
          );
          const semActiveNow = Boolean(
            rawOnboarding.hasSemester ||
            semData ||
            activeSemester ||
            useAttendanceStore.getState().hasActiveSemester ||
            useAttendanceStore.getState().activeSemesterId ||
            useCacheStore.getState().semester?.activeSemester,
          );
          const localAtt =
            localStorage.getItem("onboarding_attendance") === "true";
          const hasAttendanceNow = Boolean(
            rawOnboarding.hasAttendance ||
            localAtt ||
            agendaRef.current.some(
              (a) => Boolean(a.status) && (a.status as any) !== "not_marked",
            ) ||
            (useAttendanceStore.getState().totalClasses || 0) > 0 ||
            (useAttendanceStore.getState().totalAttended || 0) > 0 ||
            (useAttendanceStore.getState().subjects || []).some(
              (s: any) => (s.attended || 0) > 0 || (s.total || 0) > 0,
            ),
          );
          if (hasAttendanceNow) {
            localStorage.setItem("onboarding_attendance", "true");
          }
          nextOnboarding = {
            ...rawOnboarding,
            hasSemester: semActiveNow,
            hasAttendance: hasAttendanceNow,
            onboardingDismissed: isDismissed,
          };
          if (isDismissed) {
            localStorage.setItem("onboarding_dismissed", "true");
          }
          setOnboardingStatus(nextOnboarding);

          const serverVoice = Boolean(nextOnboarding.hasUsedVoiceMode);
          const serverPred = Boolean(nextOnboarding.hasUsedPredictive);
          const serverSync = Boolean(nextOnboarding.hasUsedPeerSync);
          const serverSound = Boolean(nextOnboarding.hasConfiguredSound);
          const serverAtt = Boolean(nextOnboarding.hasAttendance);

          const localVoice =
            localStorage.getItem("onboarding_voice_mode") === "true";
          const localPred =
            localStorage.getItem("onboarding_predictive") === "true";
          const localSync =
            localStorage.getItem("onboarding_peer_sync") === "true";
          const localSound =
            localStorage.getItem("onboarding_sound_effects") === "true" ||
            localStorage.getItem("attendx_sound_effects_configured") === "true";
          const localDismissed =
            localStorage.getItem("onboarding_dismissed") === "true";

          const effectiveVoice = serverVoice || localVoice;
          const effectivePred = serverPred || localPred;
          const effectiveSync = serverSync || localSync;
          const effectiveSound = serverSound || localSound;

          setHasUsedVoiceMode(effectiveVoice);
          setHasUsedPredictive(effectivePred);
          setHasUsedPeerSync(effectiveSync);
          setHasConfiguredSound(effectiveSound);

          if (effectiveVoice)
            localStorage.setItem("onboarding_voice_mode", "true");
          if (effectivePred)
            localStorage.setItem("onboarding_predictive", "true");
          if (effectiveSync)
            localStorage.setItem("onboarding_peer_sync", "true");
          if (effectiveSound) {
            localStorage.setItem("onboarding_sound_effects", "true");
            localStorage.setItem("attendx_sound_effects_configured", "true");
          }

          if (
            (localVoice && !serverVoice) ||
            (localPred && !serverPred) ||
            (localSync && !serverSync) ||
            (localSound && !serverSound) ||
            (hasAttendanceNow && !serverAtt) ||
            (localDismissed && !rawOnboarding?.onboardingDismissed)
          ) {
            api
              .patch("/users/onboarding-status", {
                hasUsedVoiceMode: effectiveVoice,
                hasUsedPredictive: effectivePred,
                hasUsedPeerSync: effectiveSync,
                onboardingDismissed: isDismissed,
                ...(hasAttendanceNow && !serverAtt
                  ? { step: "attendance" }
                  : {}),
                ...(localSound && !serverSound
                  ? { step: "sound_effects" }
                  : {}),
              })
              .catch(() => {});
          }
        } else {
          // Fallback when network is offline/error: compute from local state and stores so checklist never flickers
          const localVoice =
            localStorage.getItem("onboarding_voice_mode") === "true";
          const localPred =
            localStorage.getItem("onboarding_predictive") === "true";
          const localSync =
            localStorage.getItem("onboarding_peer_sync") === "true";
          const localSound =
            localStorage.getItem("onboarding_sound_effects") === "true" ||
            localStorage.getItem("attendx_sound_effects_configured") === "true";
          const localDismissed =
            localStorage.getItem("onboarding_dismissed") === "true";
          const hasAttendanceNow = Boolean(
            localStorage.getItem("onboarding_attendance") === "true" ||
            agendaRef.current.some(
              (a) => Boolean(a.status) && (a.status as any) !== "not_marked",
            ) ||
            (useAttendanceStore.getState().totalClasses || 0) > 0 ||
            (useAttendanceStore.getState().totalAttended || 0) > 0 ||
            (useAttendanceStore.getState().subjects || []).some(
              (s: any) => (s.attended || 0) > 0 || (s.total || 0) > 0,
            ),
          );

          nextOnboarding = {
            ...(onboardingStatus || {}),
            hasSemester: Boolean(semData || activeSemester || isSemesterActive),
            hasSubjects: Boolean(
              (useAttendanceStore.getState().subjects || []).length > 0 ||
              onboardingStatus?.hasSubjects,
            ),
            hasTimetable: Boolean(
              hasActiveTimetable || onboardingStatus?.hasTimetable,
            ),
            hasCalendar: Boolean(onboardingStatus?.hasCalendar),
            hasAttendance: hasAttendanceNow,
            hasUsedVoiceMode: localVoice || Boolean(hasUsedVoiceMode),
            hasUsedPredictive: localPred || Boolean(hasUsedPredictive),
            hasUsedPeerSync: localSync || Boolean(hasUsedPeerSync),
            hasConfiguredSound: localSound || Boolean(hasConfiguredSound),
            onboardingDismissed:
              localDismissed || Boolean(onboardingStatus?.onboardingDismissed),
          };
          setOnboardingStatus(nextOnboarding);
        }

        setCache("today", {
          ...useCacheStore.getState().today,
          [reqDate]: {
            agenda: agendaRef.current,
            todayStatus: nextTodayStatus,
            activeSemester: semData || null,
            onboarding: nextOnboarding,
            syncedAt: Date.now(),
          },
        });
        if (
          reqDate >= format(new Date(), "yyyy-MM-dd") &&
          agendaRef.current.some(
            (item) =>
              item.status === "off" ||
              (item.status as any) === "cancelled" ||
              item.isExtra ||
              item.type === "override",
          )
        ) {
          import("../../services/NotificationService")
            .then(({ NotificationService }) =>
              NotificationService.autoScheduleFromTimetable(),
            )
            .catch(() => {});
        }
        window.dispatchEvent(
          new CustomEvent("attendance-updated", {
            detail: { source: "today-page", passive: true },
          }),
        );
      } catch (error: any) {
        if (
          signal?.aborted ||
          error?.name === "CanceledError" ||
          error?.code === "ERR_CANCELED" ||
          reqDate !== targetDateStrRef.current ||
          myFetchSeq !== fetchSeqRef.current
        ) {
          return;
        }
        console.error("Failed to fetch today data:", error);

        const todayCache = useCacheStore.getState().today?.[reqDate];
        const semesterCache = useCacheStore.getState().semester;
        const resolvedActiveSemester =
          todayCache?.activeSemester || semesterCache?.activeSemester || null;
        setActiveSemester(resolvedActiveSemester);

        if (
          todayCache &&
          todayCache.agenda &&
          todayCache.agenda.length > 0 &&
          resolvedActiveSemester
        ) {
          const overlaid = applyOfflineQueueToAgenda(todayCache.agenda, reqDate);
          setAgenda(overlaid);
          agendaRef.current = overlaid;
          setTodayStatus(todayCache.todayStatus || null);
        } else {
          const pseudoAgenda = applyOfflineQueueToAgenda(
            buildLocalFallbackAgenda(
              reqDate,
              resolvedActiveSemester,
            ),
            reqDate,
          );
          setAgenda(pseudoAgenda);
          agendaRef.current = pseudoAgenda;
          setTodayStatus(todayCache?.todayStatus || null);
        }
      } finally {
        clearTimeout(safetyTimer);
        delete inFlightFetchPromiseRef.current[reqDate];
        if (
          reqDate === targetDateStrRef.current &&
          myFetchSeq === fetchSeqRef.current
        ) {
          setIsLoading(false);
        }
      }
    })();

    inFlightFetchPromiseRef.current[reqDate] = runPromise;
    return runPromise;
  };

  // Scroll to top when date changes
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [targetDateStr]);

  useEffect(() => {
    targetDateStrRef.current = targetDateStr;

    // Abort any in-flight fetch for the previous date
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Clear stale in-flight promise reference for this targetDateStr so fresh request runs
    delete inFlightFetchPromiseRef.current[targetDateStr];

    const cachedDay = useCacheStore.getState().today?.[targetDateStr];
    const resolvedSem =
      cachedDay?.activeSemester ||
      useCacheStore.getState().semester?.activeSemester ||
      null;
    const nextInitialAgenda = resolveInitialAgenda(targetDateStr);
    const localStatus = computeLocalTodayStatus(targetDateStr);
    const effectiveStatus = cachedDay?.todayStatus || localStatus;
    const effectiveCachedAgenda = cachedDay?.agenda
      ? applyOfflineQueueToAgenda(cachedDay.agenda, targetDateStr)
      : nextInitialAgenda;

    if (
      effectiveCachedAgenda.length > 0 ||
      effectiveStatus?.isHoliday ||
      effectiveStatus?.isExam
    ) {
      setAgenda(effectiveCachedAgenda);
      agendaRef.current = effectiveCachedAgenda;
      setTodayStatus(resolvedSem ? effectiveStatus : null);
      setActiveSemester(resolvedSem);
      if (cachedDay?.onboarding) setOnboardingStatus(cachedDay.onboarding);
      setIsLoading(false);
    } else {
      setAgenda([]);
      agendaRef.current = [];
      setTodayStatus(resolvedSem ? effectiveStatus : null);
      if (resolvedSem) setActiveSemester(resolvedSem);
      setIsLoading(
        !effectiveStatus?.activeEvent && !effectiveStatus?.nextEvent,
      );
    }
    fetchData(targetDateStr, controller.signal);

    const handleUpdate = (e: any) => {
      // If TodayPage itself marked attendance, only fetch stats; do not refetch and clobber local optimistic agenda!
      if (e?.detail?.source === "today-page") {
        fetchStats();
        return;
      }
      if (debounceUpdateTimerRef.current)
        clearTimeout(debounceUpdateTimerRef.current);
      debounceUpdateTimerRef.current = setTimeout(() => {
        delete inFlightFetchPromiseRef.current[targetDateStrRef.current];
        fetchData(targetDateStrRef.current, controller.signal, true);
        fetchStats();
      }, 100);
    };

    const handleSemesterChange = (e?: any) => {
      if (e?.type === "timetable-updated" && e?.detail?.source === "today-page") {
        return;
      }
      hasVerifiedSemesterRef.current = false;
      delete inFlightFetchPromiseRef.current[targetDateStrRef.current];
      useCacheStore.getState().setCache("today", null);
      fetchData(targetDateStrRef.current, controller.signal);
      fetchStats();
    };

    window.addEventListener("attendance-updated", handleUpdate);
    window.addEventListener("widget_attendance_marked", handleUpdate);
    window.addEventListener("semester-updated", handleSemesterChange);
    window.addEventListener("timetable-updated", handleSemesterChange);
    return () => {
      controller.abort();
      if (debounceUpdateTimerRef.current)
        clearTimeout(debounceUpdateTimerRef.current);
      window.removeEventListener("attendance-updated", handleUpdate);
      window.removeEventListener("widget_attendance_marked", handleUpdate);
      window.removeEventListener("semester-updated", handleSemesterChange);
      window.removeEventListener("timetable-updated", handleSemesterChange);
    };
  }, [targetDateStr]);

  // Immediately clear any active celebration overlay when switching dates via < or >
  useEffect(() => {
    setShowGreetingOverlay(false);
    useAnimationPopupStore.getState().closeAnimation();
  }, [targetDateStr]);

  const isTourOpenOrActive = useTourStore((s) => s.isTourActive || s.isEntryOpen);

  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__ATTENDX_GREETING_OPEN__ = showGreetingOverlay;
    }
    if (!showGreetingOverlay) {
      releaseOverlay("greeting");
    }
    return () => {
      if (typeof window !== "undefined") {
        (window as any).__ATTENDX_GREETING_OPEN__ = false;
      }
      releaseOverlay("greeting");
    };
  }, [showGreetingOverlay, releaseOverlay]);

  useEffect(() => {
    if (
      isTourOpenOrActive ||
      (activeOverlay !== null && activeOverlay !== "greeting")
    ) {
      setShowGreetingOverlay(false);
      releaseOverlay("greeting");
      useAnimationPopupStore.getState().closeAnimation();
    }
  }, [isTourOpenOrActive, activeOverlay, releaseOverlay]);

  // Greeting overlay & celebration animation when navigating to a holiday/event date
  useEffect(() => {
    if (isTourOpenOrActive) {
      setShowGreetingOverlay(false);
      return;
    }
    const matchedEvent = isEventMatchingDate(activeEvent, targetDateStr)
      ? activeEvent
      : null;
    const evType = String(
      matchedEvent?.eventType || matchedEvent?.type || "",
    ).toLowerCase();
    const evTitle = String(matchedEvent?.title || "").toLowerCase();
    const shouldShowOverlay = Boolean(
      isBirthday ||
      (matchedEvent &&
        [
          "holiday",
          "restricted_holiday",
          "vacation",
          "break",
          "fest",
          "institute",
          "lab_exam",
          "midsem",
          "endsem",
          "ct",
          "exam",
        ].includes(evType)) ||
      (matchedEvent &&
        ["holiday", "vacation", "break", "deepavali", "diwali", "recess"].some(
          (kw) => evTitle.includes(kw),
        )),
    );

    if (!shouldShowOverlay) {
      setShowGreetingOverlay(false);
      if (
        lastGreetedDateRef.current &&
        lastGreetedDateRef.current !== targetDateStr
      ) {
        lastGreetedDateRef.current = null;
      }
      return;
    }

    const greetKey = `${targetDateStr}:${matchedEvent?.id || (isBirthday ? "birthday" : "event")}`;
    let alreadyGreetedInSession = false;
    try {
      const raw = sessionStorage.getItem("attendx_greeted_dates");
      const list = raw ? (JSON.parse(raw) as string[]) : [];
      alreadyGreetedInSession = Array.isArray(list) && list.includes(greetKey);
    } catch {}

    if (lastGreetedDateRef.current === targetDateStr || alreadyGreetedInSession) {
      return;
    }

    // Settle on the matched date first so rapid < / > navigation checks the date before running the animation once
    const settleTimer = setTimeout(() => {
      if (
        !versionGateCleared ||
        (window as any).__ATTENDX_FORCED_UPDATE__ ||
        (window as any).__ATTENDX_BANNER_OPEN__ ||
        !profileResolved ||
        !tourResolved ||
        !bannerResolved ||
        pendingTransitionPrompt ||
        isTransitionModalOpen ||
        activeOverlay !== null
      ) {
        return;
      }
      if (useTourStore.getState().isTourActive || useTourStore.getState().isEntryOpen) return;
      if (targetDateStrRef.current !== targetDateStr) return;
      if (
        !isBirthday &&
        !isEventMatchingDate(matchedEvent, targetDateStrRef.current)
      )
        return;
      if (!claimOverlay("greeting")) return;
      lastGreetedDateRef.current = targetDateStr;
      try {
        const raw = sessionStorage.getItem("attendx_greeted_dates");
        const list = raw ? (JSON.parse(raw) as string[]) : [];
        const next = Array.isArray(list) ? Array.from(new Set([...list, greetKey])) : [greetKey];
        sessionStorage.setItem("attendx_greeted_dates", JSON.stringify(next.slice(-30)));
      } catch {}
      useAnimationPopupStore.getState().closeAnimation();
      setShowGreetingOverlay(true);
    }, 550);

    return () => clearTimeout(settleTimer);
  }, [
    activeEvent?.id,
    activeEvent?.title,
    activeEvent?.date,
    activeEvent?.endDate,
    targetDateStr,
    isBirthday,
    isTourOpenOrActive,
    versionGateCleared,
    profileResolved,
    tourResolved,
    bannerResolved,
    pendingTransitionPrompt,
    isTransitionModalOpen,
    activeOverlay,
    claimOverlay,
  ]);

  const markAttendance = async (
    item: AgendaItem,
    status: string,
    remarks?: string,
  ) => {
    inFlightMarksCountRef.current += 1;
    fetchSeqRef.current += 1;
    useAttendanceStore.getState().invalidateInFlightStats();

    const normalizedStatus = status === "clear" ? null : (status as any);
    const nextRemarks =
      status === "clear"
        ? null
        : remarks !== undefined
          ? remarks
          : item.remarks;
    const updatedAgenda: AgendaItem[] = agendaRef.current.map((a) =>
      a.id === item.id
        ? { ...a, status: normalizedStatus, remarks: nextRemarks }
        : a,
    );
    agendaRef.current = updatedAgenda;
    setAgenda(updatedAgenda);

    // Synchronous optimistic write to cacheStore (guarantees calendar stays in sync offline)
    const state = useCacheStore.getState();
    const isStillAllOff =
      updatedAgenda.length > 0 &&
      updatedAgenda.every((a) => a.status === "off");
    const computedTodayStatus = isStillAllOff ? "off" : null;
    state.setCache("today", {
      ...state.today,
      [targetDateStr]: {
        ...state.today?.[targetDateStr],
        agenda: updatedAgenda,
        todayStatus: computedTodayStatus,
        activeSemester,
        onboarding: {
          ...(onboardingStatus || {}),
          hasAttendance:
            status !== "clear" ? true : onboardingStatus?.hasAttendance,
        },
      },
    });
    if (
      status === "off" ||
      status === "cancelled" ||
      status === "clear" ||
      item.status === "off" ||
      item.status === "cancelled"
    ) {
      import("../../services/NotificationService")
        .then(({ NotificationService }) => NotificationService.autoScheduleFromTimetable())
        .catch(() => {});
    }

    const monthStr = targetDateStr.substring(0, 7);
    const existingMonthCache = state.calendar?.[monthStr] || {
      days: {},
      details: {},
    };
    const totalClassesOnDay = updatedAgenda.length;
    const markedItems = updatedAgenda.filter(
      (a) =>
        a.status &&
        a.status !== ("not_marked" as any) &&
        a.status !== ("future" as any),
    );
    const isFullyMarked =
      totalClassesOnDay > 0 && markedItems.length === totalClassesOnDay;
    let nextDayStatus =
      targetDateStr > format(new Date(), "yyyy-MM-dd")
        ? "future"
        : "not_marked";

    if (isFullyMarked) {
      const hasAttended = markedItems.some((a) =>
        ["present", "attended", "medical", "od"].includes(
          String(a.status).toLowerCase(),
        ),
      );
      const hasMissed = markedItems.some((a) =>
        ["absent", "missed"].includes(String(a.status).toLowerCase()),
      );
      const allOff = markedItems.every((a) =>
        ["off", "cancelled"].includes(String(a.status).toLowerCase()),
      );
      if (allOff) nextDayStatus = "off";
      else if (hasAttended && hasMissed) nextDayStatus = "mixed";
      else if (hasAttended) nextDayStatus = "attended";
      else if (hasMissed) nextDayStatus = "missed";
      else nextDayStatus = "off";
    }

    state.setCache("calendar", {
      ...state.calendar,
      [monthStr]: {
        ...existingMonthCache,
        days: {
          ...(existingMonthCache.days || {}),
          [targetDateStr]: nextDayStatus,
        },
        details: {
          ...(existingMonthCache.details || {}),
          [targetDateStr]: updatedAgenda.map((a) => ({
            id: a.attendanceId || `today-${a.id}`,
            timetableSlotId: a.type === "slot" ? a.id : undefined,
            overrideId: a.type === "override" ? a.id : undefined,
            subjectId: a.subject?.id,
            subjectName: a.subject?.name || "Class",
            startTime: a.startTime || "00:00",
            endTime: a.endTime || "00:00",
            status: a.status || "not_marked",
            remarks: a.remarks || null,
            isExtra: Boolean(a.isExtra || a.overrideType === "extra_class" || (a.type === "override" && a.isExtra)),
          })),
        },
      },
    });

    // --- OFFLINE OPTIMISTIC STATS UPDATE ---
    const store = useAttendanceStore.getState();
    const cacheSubLogs = useCacheStore.getState().subject_logs?.["all"]?.logs || [];
    let subjects = [...store.subjects];

    // If store has 0 classes, recover base counts from ground-truth logs first
    const totalClassesInStore = subjects.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
    if (totalClassesInStore === 0 && cacheSubLogs.length > 0) {
      const cachedSubs = useCacheStore.getState().subjects?.subjects || subjects;
      subjects = cachedSubs.map((sub: any) => {
        const subLogs = cacheSubLogs.filter((l: any) => l.subjectId === sub.id || l.subject?.id === sub.id);
        let a = 0; let t = 0; let m = 0; let o = 0;
        subLogs.forEach((l: any) => {
          const st = String(l.status || "").toLowerCase();
          if (["present", "attended", "medical", "od"].includes(st)) { a++; t++; }
          else if (["absent", "missed"].includes(st)) { m++; t++; }
          else if (["off", "cancelled"].includes(st)) { o++; }
        });
        return { ...sub, attended: a, total: t, missed: m, off: o, percentage: t > 0 ? Number(((a/t)*100).toFixed(1)) : 0 };
      });
    }
    const subjectIndex = subjects.findIndex(
      (s) => s.subjectId === item.subject?.id || s.id === item.subject?.id,
    );
    if (subjectIndex !== -1) {
      const s = { ...subjects[subjectIndex] };
      const oldSt = String(item.status || "").toLowerCase();
      const newSt = String(status || "").toLowerCase();

      // Roll back old slot status
      if (
        oldSt === "present" ||
        oldSt === "attended" ||
        oldSt === "medical" ||
        oldSt === "od"
      ) {
        s.attended = Math.max(0, (s.attended || 0) - 1);
        s.total = Math.max(0, (s.total || 0) - 1);
      } else if (oldSt === "absent" || oldSt === "missed") {
        s.missed = Math.max(0, (s.missed || 0) - 1);
        s.total = Math.max(0, (s.total || 0) - 1);
      } else if (oldSt === "off" || oldSt === "cancelled") {
        s.off = Math.max(0, (s.off || 0) - 1);
      }

      // Apply new slot status
      if (
        newSt === "present" ||
        newSt === "attended" ||
        newSt === "medical" ||
        newSt === "od"
      ) {
        s.attended = (s.attended || 0) + 1;
        s.total = (s.total || 0) + 1;
      } else if (newSt === "absent" || newSt === "missed") {
        s.missed = (s.missed || 0) + 1;
        s.total = (s.total || 0) + 1;
      } else if (newSt === "off" || newSt === "cancelled") {
        s.off = (s.off || 0) + 1;
      }

      s.percentage =
        s.total > 0 ? Number(((s.attended / s.total) * 100).toFixed(1)) : 0;
      const subTarget = Number(
        (s as any).target ??
          (s as any).targetPercentage ??
          useAuthStore.getState().user?.targetAttendance ??
          75,
      );
      const runway = computeSubjectRunway(s.attended, s.total, subTarget);
      (s as any).canMiss = runway.canMiss;
      (s as any).needAttend = runway.needAttend;
      (s as any).statusText = runway.statusText;
      subjects[subjectIndex] = s;

      const totalAttended = subjects.reduce(
        (sum, sub) => sum + (sub.attended || 0),
        0,
      );
      const totalClasses = subjects.reduce(
        (sum, sub) => sum + (sub.total || 0),
        0,
      );
      const overallPercentage =
        totalClasses > 0 ? (totalAttended / totalClasses) * 100 : 0;

      useAttendanceStore.setState({
        subjects,
        totalAttended,
        totalClasses,
        overallPercentage,
      });
      state.setCache("subjects", {
        ...(state.subjects || {}),
        stats: subjects,
        subjects: state.subjects?.subjects || [],
        activeSemesterId: activeSemester?.id || null,
      });
    }

    // Optimistically update historyLogs in useAttendanceStore (0ms offline-first)
    const currentHistoryLogs = [
      ...(useAttendanceStore.getState().historyLogs || []),
    ];
    const matchIdx = currentHistoryLogs.findIndex((l: any) => {
      if (!matchLogDate(l.date, targetDateStr)) return false;
      if (item.attendanceId && l.id === item.attendanceId) return true;
      if (
        item.startTime &&
        l.time &&
        (l.time === item.startTime || String(l.time).startsWith(item.startTime))
      )
        return true;
      return l.subject === item.subject?.name;
    });
    if (status === "clear") {
      if (matchIdx >= 0) currentHistoryLogs.splice(matchIdx, 1);
    } else {
      const normSt =
        status === "present"
          ? "attended"
          : status === "absent"
            ? "missed"
            : status;
      if (matchIdx >= 0) {
        currentHistoryLogs[matchIdx] = {
          ...currentHistoryLogs[matchIdx],
          status: normSt,
        };
      } else {
        currentHistoryLogs.unshift({
          date: targetDateStr,
          dateFormatted: formatIstShortDay(targetDateStr),
          subject: item.subject?.name || "Class",
          status: normSt,
          time: item.startTime,
        });
      }
    }
    useAttendanceStore.setState({ historyLogs: currentHistoryLogs });

    // Optimistically update subject_logs cache (0ms offline-first) including updated subjects stats & extra metadata
    const latestSubjects = useAttendanceStore.getState().subjects;
    const formattedLogDate = new Date(
      targetDateStr + "T00:00:00Z",
    ).toLocaleDateString("en-US", {
      timeZone: "UTC",
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const logTimestamp = new Date(targetDateStr + "T00:00:00Z").getTime();
    const itemIsExtra = Boolean(item.isExtra || item.overrideType === "extra_class" || (item.type === "override" && item.isExtra));
    const rawSlotType = item.slotType || "Lecture";
    const formattedSlotType =
      rawSlotType.charAt(0).toUpperCase() + rawSlotType.slice(1);
    const subStat = latestSubjects.find(
      (s: any) => s.id === item.subject?.id || s.subjectId === item.subject?.id,
    );

    const upsertSubjectLogCache = (
      cacheKey: string,
      realAttendanceId?: string,
    ) => {
      const latestCacheState = useCacheStore.getState();
      const subjCache = latestCacheState.subject_logs?.[cacheKey] || {
        logs: [],
      };
      const currentLogs = [...(subjCache.logs || [])];
      const logIdx = currentLogs.findIndex((l: any) => {
        if (item.attendanceId && l.id === item.attendanceId) return true;
        if (realAttendanceId && l.id === realAttendanceId) return true;
        if (
          !matchLogDate(l.date, targetDateStr) ||
          l.subjectId !== item.subject?.id
        )
          return false;
        const lSlotId = l.timetableSlotId || l.slotId;
        const lTime = l.startTime || l.time;
        const lIsExtra = Boolean(l.isExtra || l.overrideId);
        if (item.type === "override" || l.overrideId) {
          if (l.overrideId && item.id) return l.overrideId === item.id;
        }
        if (itemIsExtra !== lIsExtra) return false;
        if (item.type === "slot" && lSlotId && item.id)
          return lSlotId === item.id;
        if (item.startTime && lTime && lTime !== "00:00")
          return lTime === item.startTime;
        return !lTime && !lSlotId && !l.overrideId;
      });

      if (status === "clear") {
        if (logIdx >= 0) currentLogs.splice(logIdx, 1);
      } else {
        const logPayload = {
          id:
            realAttendanceId ||
            (logIdx >= 0 ? currentLogs[logIdx].id : null) ||
            item.attendanceId ||
            `optimistic-${Date.now()}`,
          subjectId: item.subject?.id,
          subjectName: item.subject?.name || "Class",
          subjectColor:
            item.subject?.colorHex || subStat?.colorHex || "#8b5cf6",
          subjectColorHex:
            item.subject?.colorHex || subStat?.colorHex || "#8b5cf6",
          date: targetDateStr,
          dateFormatted: formattedLogDate,
          timestamp: logTimestamp,
          target:
            subStat?.target ??
            useAuthStore.getState().user?.targetAttendance ??
            75,
          currentPercentage: subStat?.percentage ?? 0,
          canMiss: (subStat as any)?.canMiss ?? 0,
          needAttend: (subStat as any)?.needAttend ?? 0,
          statusText:
            (subStat as any)?.statusText ||
            `${subStat?.attended ?? 0}/${subStat?.total ?? 0} classes`,
          slotType: formattedSlotType,
          isExtra: itemIsExtra,
          startTime: item.startTime || "00:00",
          endTime: item.endTime || "00:00",
          time: item.startTime || "00:00",
          status,
          remarks: nextRemarks ?? null,
          timetableSlotId: item.type === "slot" ? item.id : undefined,
          slotId: item.type === "slot" ? item.id : undefined,
          overrideId: item.type === "override" ? item.id : undefined,
        };
        if (logIdx >= 0) {
          currentLogs[logIdx] = { ...currentLogs[logIdx], ...logPayload };
        } else {
          currentLogs.push(logPayload);
        }
      }

      // Sort logs by date descending, and by startTime ascending within the same date
      currentLogs.sort((a: any, b: any) => {
        const dCmp = String(b.date || "")
          .slice(0, 10)
          .localeCompare(String(a.date || "").slice(0, 10));
        if (dCmp !== 0) return dCmp;
        return String(a.startTime || a.time || "00:00").localeCompare(
          String(b.startTime || b.time || "00:00"),
        );
      });

      latestCacheState.setCache("subject_logs", {
        ...latestCacheState.subject_logs,
        [cacheKey]: {
          ...subjCache,
          logs: currentLogs,
          ...(cacheKey === "all" ? { subjects: latestSubjects } : {}),
        },
      });
    };
    upsertSubjectLogCache("all");
    upsertSubjectLogCache("overall");
    if (item.subject?.id) upsertSubjectLogCache(item.subject.id);
    // ---------------------------------

    // 0ms Optimistic Onboarding Step 5 completion
    if (status !== "clear") {
      localStorage.setItem("onboarding_attendance", "true");
      setOnboardingStatus((prev: any) => ({
        ...(prev || {}),
        hasAttendance: true,
      }));
      api
        .patch("/users/onboarding-status", { step: "attendance" })
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("onboarding-step-completed", {
          detail: { step: "attendance" },
        }),
      );
    }

    // Trigger Popup Animation & Haptics
    if (status === "absent") {
      hapticWarning();
      triggerAttendancePopup("crying", "Attendance Dropped! 😭");
    } else if (
      status === "present" ||
      status === "medical" ||
      status === "od"
    ) {
      hapticSuccess();
      const { overallPercentage, totalAttended, totalClasses } =
        useAttendanceStore.getState();
      const targetPct = useAuthStore.getState().user?.targetAttendance ?? 75;

      let newAttended = totalAttended;
      let newClasses = totalClasses;

      if (
        item.status !== "present" &&
        item.status !== "medical" &&
        item.status !== "od"
      ) {
        newAttended += 1;
        if (
          item.status === null ||
          item.status === "off" ||
          item.status === "cancelled"
        ) {
          newClasses += 1;
        }
      }

      const newPercentage =
        newClasses > 0 ? (newAttended / newClasses) * 100 : 0;

      if (overallPercentage < targetPct && newPercentage >= targetPct) {
        triggerAttendancePopup(
          "target_hit",
          `Target ${targetPct}% Touched! 🎯`,
        );
      } else {
        const slotTypeLower = (item.slotType || "").toLowerCase();
        const evTitle = (activeEvent?.title || "").toLowerCase();
        const isEventBreak =
          evTitle.includes("break") ||
          evTitle.includes("vacation") ||
          evTitle.includes("recess");
        const isExamDay =
          !isEventBreak &&
          activeEvent &&
          ["exam", "midsem", "endsem"].includes(
            (activeEvent.eventType || "").toLowerCase(),
          );

        if (
          isExamDay ||
          (!isEventBreak &&
            (slotTypeLower.includes("exam") ||
              slotTypeLower.includes("mid") ||
              slotTypeLower.includes("end")))
        ) {
          triggerAttendancePopup("exam", "Good luck on your exam! 📝");
        } else if (
          slotTypeLower.includes("practical") ||
          slotTypeLower.includes("lab")
        ) {
          triggerAttendancePopup("practical", "Awesome! Practical marked! 🔬");
        } else {
          triggerAttendancePopup("thumbs_up", "Awesome! Marked Present 👍");
        }
      }
    } else if (status === "off" || status === "cancelled") {
      hapticMedium();
      const allOthersOff = updatedAgenda.every(
        (a) => a.status === "off" || a.status === "cancelled",
      );
      if (allOthersOff && updatedAgenda.length > 0) {
        const { animType, animMsg } = getHolidayAnimation(activeEvent);
        triggerAttendancePopup(animType, animMsg);
      } else {
        triggerAttendancePopup("off_class", "Yay! Off class today! 🎈🛌");
      }
    } else if (status === "clear") {
      hapticLight();
    }

    try {
      if (!item.subject?.id) {
        throw new Error("Subject is missing for this agenda item");
      }
      const res = await api.post("/attendance/mark", {
        subjectId: item.subject.id,
        date: targetDateStr,
        status,
        remarks,
        timetableSlotId: item.type === "slot" ? item.id : undefined,
        overrideId:
          item.type === "override" ? (item as any).overrideId || item.id : undefined,
        attendanceId: item.attendanceId,
      });

      const savedAttendanceId = !res.data?._queued ? res.data?.id : undefined;

      const finalAgenda: AgendaItem[] = agendaRef.current.map((a) =>
        a.id === item.id
          ? {
              ...a,
              status: normalizedStatus,
              remarks: nextRemarks ?? a.remarks,
              attendanceId:
                status === "clear" ? null : savedAttendanceId || a.attendanceId,
            }
          : a,
      );
      agendaRef.current = finalAgenda;
      setAgenda(finalAgenda);

      if (status !== "clear") {
        localStorage.setItem("onboarding_attendance", "true");
        setOnboardingStatus((prev: any) => ({
          ...(prev || {}),
          hasAttendance: true,
        }));
        window.dispatchEvent(
          new CustomEvent("onboarding-step-completed", {
            detail: { step: "attendance" },
          }),
        );
      }

      // Update global offline caches optimistically
      const state = useCacheStore.getState();

      // 1. Update Today Cache with the finalized agenda (including the saved attendanceId)
      const isStillAllOff =
        finalAgenda.length > 0 && finalAgenda.every((a) => a.status === "off");
      const computedTodayStatus = isStillAllOff ? "off" : null;
      if (!isStillAllOff && todayStatus === "off") {
        setTodayStatus(null);
      }

      state.setCache("today", {
        ...state.today,
        [targetDateStr]: {
          ...state.today?.[targetDateStr],
          agenda: finalAgenda.length > 0 ? finalAgenda : agendaRef.current,
          todayStatus: computedTodayStatus,
          activeSemester,
          onboarding: {
            ...(onboardingStatus || {}),
            hasAttendance:
              status !== "clear" ? true : onboardingStatus?.hasAttendance,
          },
        },
      });

      // 2. Update Calendar Cache only if this month is already cached (never inject a partial skeleton object)
      const monthStr = targetDateStr.substring(0, 7);
      const existingMonthCache = state.calendar?.[monthStr];
      if (
        existingMonthCache &&
        existingMonthCache.days &&
        !Array.isArray(existingMonthCache.days)
      ) {
        const currentAgenda =
          finalAgenda.length > 0 ? finalAgenda : agendaRef.current;
        const nextDayDetails = currentAgenda.map((a) => ({
          id: a.attendanceId || `unmarked-${a.id}`,
          timetableSlotId: a.type === "slot" ? a.id : undefined,
          overrideId: a.type === "override" ? a.id : undefined,
          subjectId: a.subject?.id,
          subjectName: a.subject?.name || "Class",
          startTime: a.startTime || "00:00",
          endTime: a.endTime || "00:00",
          status: a.status || "not_marked",
          remarks: a.remarks || null,
          isExtra: Boolean(a.isExtra || a.overrideType === "extra_class" || (a.type === "override" && a.isExtra)),
        }));

        const markedCurrent = currentAgenda.filter(
          (a) =>
            a.status &&
            a.status !== ("not_marked" as any) &&
            a.status !== ("future" as any),
        );
        const isCurrentFullyMarked =
          currentAgenda.length > 0 &&
          markedCurrent.length === currentAgenda.length;
        const todayDateStr = format(new Date(), "yyyy-MM-dd");
        let nextDayStatus =
          targetDateStr > todayDateStr ? "future" : "not_marked";
        if (isCurrentFullyMarked) {
          const hasAttended = markedCurrent.some((a) =>
            ["present", "attended", "medical", "od"].includes(
              String(a.status).toLowerCase(),
            ),
          );
          const hasMissed = markedCurrent.some((a) =>
            ["absent", "missed"].includes(String(a.status).toLowerCase()),
          );
          const allOff = markedCurrent.every((a) =>
            ["off", "cancelled"].includes(String(a.status).toLowerCase()),
          );
          if (allOff) nextDayStatus = "off";
          else if (hasAttended && hasMissed) nextDayStatus = "mixed";
          else if (hasAttended) nextDayStatus = "attended";
          else if (hasMissed) nextDayStatus = "missed";
          else nextDayStatus = "off";
        }

        state.setCache("calendar", {
          ...state.calendar,
          [monthStr]: {
            ...existingMonthCache,
            days: {
              ...existingMonthCache.days,
              [targetDateStr]: nextDayStatus,
            },
            details: {
              ...(existingMonthCache.details || {}),
              [targetDateStr]: nextDayDetails,
            },
          },
        });
      }

      // Optimistically update historyLogs in useAttendanceStore
      const currentHistoryLogs = [
        ...(useAttendanceStore.getState().historyLogs || []),
      ];
      const matchIdx = currentHistoryLogs.findIndex((l: any) => {
        if (!matchLogDate(l.date, targetDateStr)) return false;
        if (item.attendanceId && l.id === item.attendanceId) return true;
        if (
          item.startTime &&
          l.time &&
          (l.time === item.startTime ||
            String(l.time).startsWith(item.startTime))
        )
          return true;
        return l.subject === item.subject?.name;
      });
      if (status === "clear") {
        if (matchIdx >= 0) currentHistoryLogs.splice(matchIdx, 1);
      } else {
        const normSt =
          status === "present"
            ? "attended"
            : status === "absent"
              ? "missed"
              : status;
        if (matchIdx >= 0) {
          currentHistoryLogs[matchIdx] = {
            ...currentHistoryLogs[matchIdx],
            status: normSt,
          };
        } else {
          currentHistoryLogs.unshift({
            date: targetDateStr,
            dateFormatted: formatIstShortDay(targetDateStr),
            subject: item.subject?.name || "Class",
            status: normSt,
            time: item.startTime,
          });
        }
      }
      useAttendanceStore.setState({ historyLogs: currentHistoryLogs });

      // 3. Re-sync Subject Logs Cache with finalized server attendance ID
      upsertSubjectLogCache("all", savedAttendanceId);
      upsertSubjectLogCache("overall", savedAttendanceId);
      if (item.subject?.id)
        upsertSubjectLogCache(item.subject.id, savedAttendanceId);

      fetchStats();
      import("../../services/NotificationService")
        .then(({ NotificationService }) => NotificationService.autoScheduleFromTimetable())
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent("attendance-updated", {
          detail: { source: "today-page" },
        }),
      );
      window.dispatchEvent(
        new CustomEvent("timetable-updated", {
          detail: { source: "today-page" },
        }),
      );
    } catch (error: any) {
      const isOffline =
        typeof navigator !== "undefined" &&
        (!navigator.onLine ||
          error?.isOffline ||
          error?.message === "Network Error" ||
          error?.code === "ERR_NETWORK");
      if (!isOffline) {
        toast.error(
          error?.response?.data?.message || "Failed to update attendance",
        );
        delete inFlightFetchPromiseRef.current[targetDateStr];
        fetchData(targetDateStr, undefined, true);
        fetchStats(true);
      } else {
        console.warn("Failed to mark attendance (handled by api offline interceptor):", error);
        window.dispatchEvent(
          new CustomEvent("attendance-updated", {
            detail: { source: "today-page", passive: true },
          }),
        );
      }
    } finally {
      inFlightMarksCountRef.current = Math.max(
        0,
        inFlightMarksCountRef.current - 1,
      );
    }
  };

  const handleStatusClick = (item: AgendaItem, status: string) => {
    if (
      item.id.startsWith("temp") &&
      isAddingExtra &&
      typeof navigator !== "undefined" &&
      navigator.onLine
    ) {
      toast.info("Preparing extra lecture, please tap again in a moment...");
      return;
    }
    const currentItem = agendaRef.current.find((a) => a.id === item.id) || item;
    const now = Date.now();
    const lastClick = lastStatusClickRef.current[item.id];

    // Debounce rapid repeat taps on the same status (prevents accidental toggling to clear on fast multi-click)
    if (
      lastClick &&
      lastClick.status === status &&
      now - lastClick.time < 450
    ) {
      return;
    }

    lastStatusClickRef.current[item.id] = { status, time: now };

    // If clicking the currently active status after deliberate delay, unmark it (void)
    if (currentItem.status === status) {
      markAttendance(currentItem, "clear");
      return;
    }

    if (status === "absent" || status === "off") {
      setSelectedRemarkItem({ item: currentItem, status });
      setRemarkInput(currentItem.remarks || "");
    } else {
      markAttendance(currentItem, status);
    }
  };

  const handleOpenRemarkModal = (item: AgendaItem, targetStatus?: string) => {
    hapticSelection();
    setSelectedRemarkItem({
      item,
      status: targetStatus || item.status || "present",
    });
    setRemarkInput(item.remarks || "");
  };

  const handleSaveRemark = () => {
    if (!selectedRemarkItem) return;
    const finalRemark = remarkInput.trim() || undefined;
    markAttendance(
      selectedRemarkItem.item,
      selectedRemarkItem.status,
      finalRemark,
    );
    setSelectedRemarkItem(null);
    setRemarkInput("");
  };

  const handleClearRemarkOnly = () => {
    if (!selectedRemarkItem) return;
    markAttendance(
      selectedRemarkItem.item,
      selectedRemarkItem.status,
      undefined,
    );
    setSelectedRemarkItem(null);
    setRemarkInput("");
  };

  const getContextualRemarkChips = (status: string) => {
    switch (status) {
      case "off":
        return [
          "Class Cancelled",
          "Bunk",
          "Holiday",
          "Dept Meeting",
          "College Fest",
          "Weather / Rain",
        ];
      case "present":
        return ["Regular Class", "Proxy", "Extra Class", "Guest Lecture"];
      case "absent":
      default:
        return [
          "Bunk",
          "Overslept",
          "Medical / Sick",
          "Home",
          "Personal",
          "College OD",
          "Exam Prep",
        ];
    }
  };

  const pendingCount = agenda.filter((a) => {
    const s = String(a.status || "").toLowerCase();
    return !s || s === "not_marked" || s === "future" || s === "clear";
  }).length;

  // Determine if we should show the holiday/exam state instead of classes
  const isGlobalEventActive =
    activeEvent &&
    [
      "holiday",
      "restricted_holiday",
      "vacation",
      "fest",
      "midsem",
      "endsem",
      "exam",
      "lab_exam",
      "practical",
      "lab",
      "institute",
    ].includes(activeEvent.eventType);

  const getEventStateConfig = (type: string) => {
    const evTitle = (activeEvent?.title || "").toLowerCase();
    if (
      type === "vacation" ||
      type === "break" ||
      evTitle.includes("break") ||
      evTitle.includes("vacation") ||
      evTitle.includes("recess")
    ) {
      const { animType } = getHolidayAnimation(activeEvent);
      if (HOLIDAY_ASSETS[animType as AnimationType]) {
        return {
          icon: (
            <HolidayIconRenderer
              src={HOLIDAY_ASSETS[animType as AnimationType] as string}
              alt="Vacation Icon"
              className="w-16 h-16 drop-shadow-md mb-4 mx-auto"
            />
          ),
          color: "border-emerald-500/20 bg-emerald-500/5",
          title: activeEvent?.title || "Vacation & Break",
          msg: "You're officially on a break. Recharge and relax! 🌴✈️",
        };
      }
      return {
        icon: <Palmtree className="w-16 h-16 text-emerald-500 mb-4 mx-auto" />,
        color: "border-emerald-500/20 bg-emerald-500/5",
        title: "Vacation",
        msg: "You're officially on vacation. Recharge and relax!",
      };
    }
    switch (type) {
      case "midsem":
      case "endsem":
      case "exam":
        return {
          icon: <BookOpen className="w-16 h-16 text-rose-500 mb-4 mx-auto" />,
          color: "border-rose-500/20 bg-rose-500/5",
          title: "Exam Mode",
          msg: "Focus on your exams. No regular classes today.",
        };
      case "lab_exam":
      case "practical":
      case "lab":
        return {
          icon: <BookOpen className="w-16 h-16 text-indigo-500 mb-4 mx-auto" />,
          color: "border-indigo-500/20 bg-indigo-500/5",
          title: "Practical Exam",
          msg: "Practical exams in progress. Best of luck!",
        };
      case "fest":
      case "institute":
        return {
          icon: (
            <PartyPopper className="w-16 h-16 text-purple-500 mb-4 mx-auto" />
          ),
          color: "border-purple-500/20 bg-purple-500/5",
          title: "Festivities",
          msg: "Enjoy the celebrations! Classes are suspended.",
        };
      case "vacation":
        return {
          icon: (
            <Palmtree className="w-16 h-16 text-emerald-500 mb-4 mx-auto" />
          ),
          color: "border-emerald-500/20 bg-emerald-500/5",
          title: "Vacation",
          msg: "You're officially on vacation. Recharge and relax!",
        };
      case "holiday":
      case "restricted_holiday": {
        const { animType } = getHolidayAnimation(activeEvent);
        if (HOLIDAY_ASSETS[animType as AnimationType]) {
          return {
            icon: (
              <HolidayIconRenderer
                src={HOLIDAY_ASSETS[animType as AnimationType] as string}
                alt="Holiday Icon"
                className="w-16 h-16 drop-shadow-md mb-4 mx-auto"
              />
            ),
            color:
              type === "holiday"
                ? "border-emerald-500/20 bg-emerald-500/5"
                : "border-cyan-500/20 bg-cyan-500/5",
            title: type === "holiday" ? "Holiday" : "Restricted Holiday",
            msg: "Enjoy your day off!",
          };
        }
        return {
          icon: (
            <Palmtree
              className={`w-16 h-16 mb-4 mx-auto ${type === "holiday" ? "text-emerald-500" : "text-cyan-500"}`}
            />
          ),
          color:
            type === "holiday"
              ? "border-emerald-500/20 bg-emerald-500/5"
              : "border-cyan-500/20 bg-cyan-500/5",
          title: type === "holiday" ? "Holiday" : "Restricted Holiday",
          msg: "Enjoy your day off!",
        };
      }
      default:
        return {
          icon: (
            <Palmtree className="w-16 h-16 text-emerald-500 mb-4 mx-auto" />
          ),
          color: "border-emerald-500/20 bg-emerald-500/5",
          title: "Holiday",
          msg: "Enjoy your day off!",
        };
    }
  };

  const displayDate = new Date(targetDateStr);
  const userTimezoneOffset = displayDate.getTimezoneOffset() * 60000;
  const adjustedDate = new Date(displayDate.getTime() + userTimezoneOffset);

  if (isLoading && !dayCache && agenda.length === 0) {
    return (
      <div className="theme-terrascape min-h-screen transition-colors duration-300">
        <div
          className="fixed inset-0 pointer-events-none z-0 opacity-50 dark:opacity-60"
          style={{
            background:
              "radial-gradient(circle at 30% 90%, #059669 0%, transparent 60%), radial-gradient(circle at 80% 80%, #D97706 0%, transparent 50%)",
            filter: "blur(90px)",
          }}
        />
        <div className="relative z-10">
          <PageSkeleton type="today" />
        </div>
      </div>
    );
  }

  return (
    <div className="theme-terrascape min-h-screen transition-colors duration-300">
      {/* Terrascape Ambient Gradient Background (replaces NeurosyncWaves) */}
      <div
        className="fixed inset-0 pointer-events-none z-0 opacity-50 dark:opacity-60"
        style={{
          background:
            "radial-gradient(circle at 30% 90%, #059669 0%, transparent 60%), radial-gradient(circle at 80% 80%, #D97706 0%, transparent 50%)",
          filter: "blur(90px)",
        }}
      />

      <div className="p-4 md:p-8 space-y-8 w-full pb-32 md:pb-8 relative z-10">
        <HolidayGreetingOverlay
          isOpen={showGreetingOverlay}
          holidayName={
            isBirthday
              ? `Happy Birthday, ${user?.name?.split(" ")[0]}!`
              : activeEvent?.title || "Holiday"
          }
          holidaySubtitle={
            isBirthday
              ? "Hope you have a fantastic day today! 🎂✨"
              : activeEvent
                ? getHolidayAnimation(activeEvent).animMsg
                : undefined
          }
          holidayAssetSrc={
            isBirthday
              ? "/lottie/happy-birthday.json"
              : activeEvent
                ? HOLIDAY_ASSETS[
                    getHolidayAnimation(activeEvent).animType as AnimationType
                  ]
                : undefined
          }
          hasClasses={agenda.some((item) => !item.status)}
          onMarkOff={() => handleMarkFullDayAction("off")}
          onClose={() => {
            setShowGreetingOverlay(false);
            releaseOverlay("greeting");
          }}
        />

        {isSemesterActive && effectiveNextEvent && (
          <div className="bg-sky-50 dark:bg-sky-900/20 border border-sky-200/60 dark:border-sky-800/40 backdrop-blur-md rounded-2xl p-3 sm:p-4 flex items-center justify-between gap-2.5 sm:gap-3 shadow-xs overflow-hidden">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <Timer className="w-4 h-4 sm:w-5 sm:h-5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="text-xs sm:text-sm font-medium text-sky-800 dark:text-sky-200 leading-snug line-clamp-2 sm:line-clamp-1">
                Upcoming:{" "}
                <span className="font-bold text-sky-900 dark:text-sky-100">
                  {effectiveNextEvent.title}
                </span>
              </span>
            </div>
            <span className="text-[11px] sm:text-xs font-bold bg-sky-200/90 dark:bg-sky-800/50 text-sky-950 dark:text-sky-200 border border-sky-300/60 dark:border-sky-700/50 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full uppercase tracking-wider shrink-0 whitespace-nowrap shadow-xs">
              {new Date(
                effectiveNextEvent.date.split("T")[0] + "T00:00:00",
              ).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            </span>
          </div>
        )}

        {isSemesterActive && (
          <>
            {/* Overall Attendance & Forecast Banner */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 sm:gap-4">
              {/* Overall Attendance Card */}
              <div
                className={`relative overflow-hidden rounded-2xl border p-3 sm:p-4.5 flex items-center justify-between gap-2.5 sm:gap-4 transition-all shadow-xs ${
                  overallPercentage >= targetPercentage
                    ? "bg-emerald-500/10 border-emerald-500/25"
                    : "bg-rose-500/10 border-rose-500/25"
                }`}
              >
                <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                  <div
                    className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      overallPercentage >= targetPercentage
                        ? "bg-emerald-500/20"
                        : "bg-rose-500/20"
                    }`}
                  >
                    {overallPercentage >= targetPercentage ? (
                      <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-500 dark:text-emerald-400" />
                    ) : (
                      <TrendingDown className="w-4 h-4 sm:w-5 sm:h-5 text-rose-500 dark:text-rose-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] sm:text-base font-bold text-foreground leading-tight">
                      Overall Attendance
                    </p>
                    <p
                      className={`text-[11px] sm:text-[13px] mt-0.5 font-medium leading-snug ${
                        overallPercentage >= targetPercentage
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {overallPercentage >= targetPercentage
                        ? `${((overallPercentage ?? 0) - targetPercentage).toFixed(1)}% above target (${targetPercentage}%)`
                        : `${(targetPercentage - (overallPercentage ?? 0)).toFixed(1)}% below target (${targetPercentage}%)`}
                    </p>
                  </div>
                </div>
                <div
                  className={`shrink-0 flex items-center justify-center rounded-xl px-2.5 py-1.5 sm:px-3.5 sm:py-2 font-mono font-bold text-xs sm:text-base tracking-tight shadow-xs ${
                    overallPercentage >= targetPercentage
                      ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                      : "bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30"
                  }`}
                >
                  <span>{(overallPercentage ?? 0).toFixed(2)}%</span>
                </div>
              </div>

              {/* Frovia Berry Landing - Forecast Engine */}
              <div
                onClick={() => navigate("/predictive")}
                className="relative overflow-hidden rounded-2xl border border-[#74313A]/25 dark:border-[#EED3CF]/20 bg-[#EED3CF] dark:bg-[#74313A] p-3 sm:p-4.5 flex items-center justify-between gap-2.5 sm:gap-4 cursor-pointer group shadow-xs transition-all hover:scale-[1.008] active:scale-[0.995]"
                style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
              >
                {/* Frovia Ambient Animated Gradients */}
                <div className="absolute inset-0 bg-gradient-to-br from-white/40 to-transparent dark:from-black/20 dark:to-transparent z-0 pointer-events-none" />

                {/* Frovia Berry Animation Container - Contained within bounds */}
                <div className="absolute -right-3 -top-5 w-28 h-28 opacity-20 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none z-0">
                  <div
                    className="absolute inset-0 flex items-center justify-center animate-spin-slow"
                    style={{ animationDuration: "15s" }}
                  >
                    <div className="w-7 h-7 bg-[#e11d48] rounded-full absolute top-3 left-3 shadow-xl flex flex-col items-center justify-start pt-0.5">
                      <div className="w-2 h-1 bg-green-500 rounded-full" />
                    </div>
                    <div className="w-5 h-5 bg-[#be123c] rounded-full absolute bottom-3 right-6 shadow-xl flex flex-col items-center justify-start pt-0.5">
                      <div className="w-1.5 h-0.5 bg-green-500 rounded-full" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1 relative z-10">
                  <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-[#74313A] dark:bg-[#EED3CF] text-[#EED3CF] dark:text-[#74313A] flex items-center justify-center shrink-0 group-hover:scale-105 transition-all shadow-md">
                    <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] sm:text-base font-bold text-[#111827] dark:text-white leading-tight tracking-tight">
                      Forecast Engine
                    </p>
                    <p className="text-[11px] sm:text-[13px] text-[#4B5563] dark:text-white/80 font-medium leading-snug line-clamp-2 sm:line-clamp-1 transition-colors">
                      Calculate consecutive classes needed for{" "}
                      {targetPercentage}% target
                    </p>
                  </div>
                </div>
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#7E2430]/10 dark:bg-black/25 text-[#74313A] dark:text-[#EED3CF] group-hover:bg-[#74313A] dark:group-hover:bg-[#EED3CF] group-hover:text-white dark:group-hover:text-[#74313A] transition-all flex items-center justify-center shrink-0 relative z-10 shadow-xs">
                  <ChevronRight className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-6 mb-2">
              {/* Transition Milestone Strip + Month-End / Final-Days Replay Prompt */}
              {isSemesterActive && (() => {
                const rawTr = transitionStatus;
                const fmtShort = (iso?: string | null) => {
                  if (!iso) return "";
                  const dt = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
                  if (isNaN(dt.getTime())) return String(iso);
                  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
                };

                const tr = (() => {
                  if (!rawTr) return null;
                  const viewIso = targetDateStr;
                  const semEndIso = rawTr.activeSemester?.endDate
                    ? String(rawTr.activeSemester.endDate).slice(0, 10)
                    : null;
                  const ltd = rawTr.lastTeachingDate ? String(rawTr.lastTeachingDate).slice(0, 10) : null;
                  const thStart = rawTr.theoryExamStartDate ? String(rawTr.theoryExamStartDate).slice(0, 10) : null;
                  const thEnd = rawTr.theoryExamEndDate ? String(rawTr.theoryExamEndDate).slice(0, 10) : null;
                  const labEnd = rawTr.lastLabExamDate ? String(rawTr.lastLabExamDate).slice(0, 10) : null;
                  const vacStart = rawTr.vacationStartDate ? String(rawTr.vacationStartDate).slice(0, 10) : null;
                  const nextFmt = rawTr.nextSemesterStartFormatted || "Next Sem";

                  const isSemEndedOnView = Boolean(semEndIso && viewIso > semEndIso);
                  const pastLabsOnView = Boolean(labEnd && viewIso > labEnd);
                  const inVacOnView = Boolean(vacStart && viewIso >= vacStart);
                  const pastAllExamsOnView = Boolean(!labEnd && thEnd && viewIso > thEnd);
                  const isTeachingEndedOnView = isSemEndedOnView || Boolean(ltd && viewIso > ltd);

                  if (isSemEndedOnView || pastLabsOnView || inVacOnView || pastAllExamsOnView) {
                    return {
                      ...rawTr,
                      transitionStage: "all_done",
                      isTeachingEnded: true,
                      shouldShowBanner: true,
                      stageTitle: "All Exams Complete — Vacation Has Begun!",
                      stageMessage: `Your exams & labs are officially done! Next semester starts on ${nextFmt}.`,
                    };
                  }
                  if (thEnd && viewIso > thEnd) {
                    return {
                      ...rawTr,
                      transitionStage: "labs_remaining",
                      isTeachingEnded: true,
                      shouldShowBanner: true,
                      stageTitle: "End-Sem Theory Done — Just Lab Exams Remaining",
                      stageMessage: labEnd
                        ? `Practical evaluations wrap up by ${fmtShort(labEnd)}. Next sem starts ${nextFmt}.`
                        : `Final lab exams remain. Next sem starts ${nextFmt}.`,
                    };
                  }
                  if (ltd && viewIso >= ltd) {
                    const isExactLtd = viewIso === ltd;
                    const stageTitle = isExactLtd
                      ? "Last Teaching Day Today — Exams Ahead"
                      : thStart && viewIso < thStart
                        ? `Teaching Ended ${fmtShort(ltd)} — Exams Start ${fmtShort(thStart)}`
                        : thStart && viewIso >= thStart
                          ? `End-Sem Exams Underway — Teaching Ended ${fmtShort(ltd)}`
                          : `Teaching Concluded (${fmtShort(ltd)}) — Exams Remaining`;
                    const examWindow = thEnd
                      ? `End-Sem Exams run through ${fmtShort(thEnd)}${labEnd ? ` · Labs end ${fmtShort(labEnd)}` : ""}.`
                      : "Regular lectures have ended — just exams remain!";
                    return {
                      ...rawTr,
                      transitionStage: "exams_remaining",
                      isTeachingEnded: isTeachingEndedOnView,
                      shouldShowBanner: true,
                      stageTitle,
                      stageMessage: isExactLtd
                        ? `Classes are done! ${examWindow}`
                        : `Regular classes concluded on ${fmtShort(ltd)}! ${examWindow}`,
                    };
                  }
                  // Viewed date is BEFORE Last Teaching Day (e.g. browsing < to earlier classes)
                  return {
                    ...rawTr,
                    transitionStage: "teaching",
                    isTeachingEnded: false,
                    shouldShowBanner: false,
                  };
                })();

                const showTrBanner = Boolean(tr?.shouldShowBanner);

                const viewDateObj = new Date(`${targetDateStr}T00:00:00`);
                const yr = viewDateObj.getFullYear();
                const mo = viewDateObj.getMonth();
                const dom = viewDateObj.getDate();
                const dim = new Date(yr, mo + 1, 0).getDate();
                const isMonthEnd = dom >= dim - 1 || dom === 1;
                const isSemClosing =
                  tr?.transitionStage === "final_days" ||
                  tr?.transitionStage === "exams_remaining" ||
                  tr?.transitionStage === "labs_remaining" ||
                  tr?.transitionStage === "all_done";

                const replayKey = isSemClosing
                  ? `sem_final_${activeSemester?.id || "cur"}_${tr?.transitionStage}`
                  : isMonthEnd
                    ? `month_${yr}_${mo}`
                    : "";
                const hasAttendanceLogsForWrap =
                  overallPercentage > 0 ||
                  (useAttendanceStore.getState().totalClasses || 0) > 0 ||
                  (useAttendanceStore.getState().totalAttended || 0) > 0 ||
                  agenda.some((a) => {
                    const s = String(a.status || "").toLowerCase();
                    return Boolean(s && s !== "not_marked" && s !== "future" && s !== "clear");
                  });
                let alreadyDismissed = !replayKey || !hasAttendanceLogsForWrap || dismissedReplayBannerKey === replayKey;
                if (!alreadyDismissed && replayKey) {
                  try {
                    alreadyDismissed = localStorage.getItem(`attendx_dismissed_replay_${replayKey}`) === "1";
                  } catch {}
                }

                return (
                  <div className="space-y-2.5">
                    {showTrBanner && tr && (
                      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                            <GraduationCap className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-foreground leading-snug">
                              {tr.stageTitle}
                            </p>
                            <p className="text-[11px] sm:text-xs text-muted-foreground leading-snug mt-0.5">
                              {tr.stageMessage || tr.stageSubtitle}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => navigate("/wrap")}
                            className="px-3.5 py-1.5 rounded-xl bg-[#ffffff] hover:bg-amber-50 text-[#78350f] border border-amber-500/40 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 dark:text-[#fde68a] dark:border-amber-400/35 text-[11px] font-bold cursor-pointer shadow-xs transition"
                          >
                            {tr.isTeachingEnded ? "Open Wrap" : "Replay"}
                          </button>
                          {tr.transitionStage === "all_done" && (
                            <button
                              type="button"
                              onClick={() => setIsTransitionModalOpen(true)}
                              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-[#ffffff] dark:bg-amber-500 dark:text-[#111508] dark:hover:bg-amber-400 text-[11px] font-bold cursor-pointer transition"
                            >
                              Start {tr.nextSemester?.formattedStartDate || "Next Sem"}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {!alreadyDismissed && replayKey && (
                      <div className="rounded-2xl border border-emerald-600/25 dark:border-white/15 bg-[#ffffff]/95 dark:bg-[#161914] p-3.5 flex items-center justify-between gap-3 text-left shadow-sm transition-colors">
                        <button
                          type="button"
                          onClick={() => navigate("/wrap")}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded-xl bg-[#d1fae5] text-[#059669] dark:bg-[#b7f357]/20 dark:text-[#b7f357] flex items-center justify-center shrink-0">
                            <Sparkles className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-[#0f172a] dark:text-[#ffffff] leading-tight truncate">
                              {isSemClosing
                                ? "End-of-Semester Replay Ready"
                                : `${viewDateObj.toLocaleDateString("en-US", { month: "short" })} Month-End Replay Ready`}
                            </p>
                            <p className="text-[11px] text-[#047857] dark:text-[#d9f99d] truncate mt-0.5">
                              Tap to play animated cards, streaks & missed extra class stats
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => navigate("/wrap")}
                            className="px-3.5 py-1.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-[#ffffff] dark:bg-[#b7f357] dark:hover:brightness-95 dark:text-[#111508] text-[11px] font-bold cursor-pointer shadow-xs transition"
                          >
                            Play
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                localStorage.setItem(`attendx_dismissed_replay_${replayKey}`, "1");
                              } catch {}
                              setDismissedReplayBannerKey(replayKey);
                            }}
                            className="p-1.5 rounded-lg text-[#64748b] hover:text-[#0f172a] hover:bg-black/5 dark:text-white/60 dark:hover:text-[#ffffff] dark:hover:bg-white/10 cursor-pointer transition"
                            aria-label="Dismiss replay prompt"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Row 1: Header and Date Picker */}
              <div className="flex flex-col items-center justify-center text-center">
                {isBirthday && (
                  <div className="mb-4 bg-gradient-to-r from-amber-500/20 to-orange-500/20 border border-amber-500/30 rounded-2xl p-4 flex items-center gap-4 w-full max-w-sm text-left">
                    <div className="text-3xl">🎂</div>
                    <div>
                      <h3 className="font-bold text-amber-500">
                        Happy Birthday, {user?.name?.split(" ")[0]}!
                      </h3>
                      <p className="text-sm text-foreground/80">
                        Hope you have a fantastic day today!
                      </p>
                    </div>
                  </div>
                )}
                <h1 className="text-2xl font-bold text-foreground">
                  {dateParam ? "Classes on" : "Today's Schedule"}
                </h1>

                <div className="flex items-center justify-center gap-4 mt-3">
                  <button
                    onClick={() => {
                      hapticSelection();
                      const [y, m, d] = targetDateStr.split("-").map(Number);
                      const prev = new Date(y, (m || 1) - 1, (d || 1) - 1);
                      const dateStr = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}-${String(prev.getDate()).padStart(2, "0")}`;
                      navigate(`/today?date=${dateStr}`);
                    }}
                    className="p-1 hover:bg-muted rounded-lg text-muted-foreground transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>

                  <p className="text-sm font-semibold text-muted-foreground min-w-[140px]">
                    {(() => {
                      const [y, m, d] = targetDateStr.split("-").map(Number);
                      return new Date(
                        y,
                        (m || 1) - 1,
                        d || 1,
                      ).toLocaleDateString("en-US", {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                      });
                    })()}
                  </p>

                  <button
                    onClick={() => {
                      hapticSelection();
                      const [y, m, d] = targetDateStr.split("-").map(Number);
                      const next = new Date(y, (m || 1) - 1, (d || 1) + 1);
                      const dateStr = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
                      navigate(`/today?date=${dateStr}`);
                    }}
                    className="p-1 hover:bg-muted rounded-lg text-muted-foreground transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Row 2: Action Buttons */}
              <div className="flex items-center justify-between gap-2.5 sm:gap-3 bg-card/60 border border-border/50 p-2 sm:p-2.5 rounded-2xl">
                <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-2 sm:flex-wrap flex-1 min-w-0">
                  <button
                    onClick={() => navigate("/assignments")}
                    className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-violet-600/15 text-violet-500 border border-violet-500/20 hover:bg-violet-600/25 transition-all shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen size={14} className="shrink-0" /> Assignments
                  </button>
                  {isSemesterActive && (
                    <button
                      onClick={openAddExtraModal}
                      className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-pink-500/10 text-pink-500 border border-pink-500/20 hover:bg-pink-500/20 transition-all shadow-sm cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                      Add Extra
                    </button>
                  )}
                  {isSemesterActive && agenda.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          hapticSelection();
                          setShowMarkFullDayModal(true);
                        }}
                        disabled={isMarkingFullDay}
                        className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 hover:bg-emerald-500/20 transition-all shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
                        title="Mark full day as Attended, Absent, or Off"
                      >
                        <CheckCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        Mark Full Day
                      </button>
                      {agenda.some((a) => {
                        const s = String(a.status || "").toLowerCase();
                        return s && s !== "not_marked" && s !== "future" && s !== "clear";
                      }) && (
                        <button
                          type="button"
                          onClick={() => {
                            hapticLight();
                            handleMarkFullDayAction("clear");
                          }}
                          disabled={isMarkingFullDay}
                          className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold bg-muted text-muted-foreground border border-border hover:bg-muted/80 hover:text-foreground transition-all shadow-sm cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          title="Undo full day attendance and reset classes"
                        >
                          <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                          {isMarkingFullDay ? "Clearing..." : "Undo Day"}
                        </button>
                      )}
                    </>
                  )}
                </div>
                <div className="flex flex-col items-center justify-center shrink-0 pr-1.5 pl-3 sm:pr-2 sm:pl-4 border-l border-border/50">
                  <p className="text-lg sm:text-xl font-bold text-foreground leading-none">
                    {pendingCount}
                  </p>
                  <p className="text-[9px] text-muted-foreground uppercase tracking-widest mt-0.5">
                    Pending
                  </p>
                </div>
              </div>
            </div>

            {/* Event Highlight Banner (Exams, Yalgaar, Fests, Holidays) */}
            {activeEvent && (
              <div
                onClick={() => {
                  if ((window as any).__ATTENDX_BANNER_OPEN__) return;
                  hapticMedium();
                  useAnimationPopupStore.getState().closeAnimation();
                  if (claimOverlay("greeting", { force: true })) {
                    setShowGreetingOverlay(true);
                  }
                }}
                className={`p-4 rounded-2xl border shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-all cursor-pointer hover:opacity-95 active:scale-[0.99] ${(() => {
                  const evTitle = (activeEvent.title || "").toLowerCase();
                  const evType = (activeEvent.eventType || "").toLowerCase();
                  const isBreak =
                    evTitle.includes("break") ||
                    evTitle.includes("vacation") ||
                    evTitle.includes("recess") ||
                    evTitle.includes("trip") ||
                    evType === "vacation" ||
                    evType === "break";
                  if (isBreak) return "bg-emerald-500/10 border-emerald-500/30";
                  if (
                    ["midsem", "endsem", "exam"].includes(evType) ||
                    evTitle.includes("midsem") ||
                    evTitle.includes("endsem") ||
                    evTitle.includes("exam")
                  ) {
                    return "bg-rose-500/10 border-rose-500/30";
                  }
                  if (["fest", "institute", "yalgaar"].includes(evType)) {
                    return "bg-purple-500/10 border-purple-500/30";
                  }
                  return "bg-amber-500/10 border-amber-500/30";
                })()}`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-foreground/10 border border-foreground/20 flex items-center justify-center text-xl shadow-xs shrink-0 overflow-hidden">
                    {(() => {
                      const { animType } = getHolidayAnimation(activeEvent);
                      if (HOLIDAY_ASSETS[animType as AnimationType]) {
                        return (
                          <HolidayIconRenderer
                            src={
                              HOLIDAY_ASSETS[
                                animType as AnimationType
                              ] as string
                            }
                            alt="Holiday Icon"
                            className="w-7 h-7 drop-shadow-sm"
                          />
                        );
                      }
                      const evTitle = (activeEvent.title || "").toLowerCase();
                      const evType = (
                        activeEvent.eventType || ""
                      ).toLowerCase();
                      if (
                        evTitle.includes("break") ||
                        evTitle.includes("vacation") ||
                        evType === "vacation"
                      )
                        return "🌴";
                      return ["midsem", "endsem", "exam"].includes(evType)
                        ? "📝"
                        : "🎉";
                    })()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-foreground/10 border border-foreground/20 text-foreground whitespace-nowrap shrink-0">
                        {activeEvent.eventType || "Special"} Event
                      </span>
                      <span className="text-xs font-semibold text-primary shrink-0">
                        Today
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-foreground mt-0.5 leading-snug">
                      {activeEvent.title}
                    </h3>
                  </div>
                </div>
                <div className="text-xs font-medium text-muted-foreground leading-relaxed lg:max-w-[300px] lg:text-right shrink-0">
                  📌 Event highlighted for today. Use{" "}
                  <span className="font-bold text-foreground">
                    Mark Full Day
                  </span>{" "}
                  to update your schedule.
                </div>
              </div>
            )}

            {/* Semester Completed Banner */}
            {activeSemester &&
              (() => {
                const end = new Date(activeSemester.endDate);
                end.setHours(23, 59, 59, 999);
                return new Date() > end;
              })() && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                      <GraduationCap className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-foreground">
                        {activeSemester.name} has concluded!
                      </h4>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Ready for the new semester? Tap to reset app data and
                        transition smoothly.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsTransitionModalOpen(true)}
                    className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold transition-all hover:bg-primary/90 shadow-sm shrink-0 cursor-pointer"
                  >
                    Start Next Semester
                  </button>
                </div>
              )}
          </>
        )}

        {!isSemesterActive ? (
          isLoading && !dayCache ? (
            <div className="space-y-4 animate-pulse my-8">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 bg-[var(--ts-surface)] rounded-xl border border-[var(--ts-border)] w-full"
                ></div>
              ))}
            </div>
          ) : (
            <div className="space-y-6 my-6">
              {!isChecklistDismissed && (
                <div className="flex flex-col items-center justify-center py-4">
                  <OnboardingChecklist
                    title="Getting Started"
                    onDismiss={() => markOnboardingStep("dismiss")}
                    steps={checklistSteps}
                  />
                </div>
              )}

              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4 my-8 bg-card/60 border border-border/50 backdrop-blur-md rounded-2xl shadow-sm">
                <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-2">
                  <GraduationCap className="w-8 h-8" />
                </div>
                <h2 className="text-2xl font-bold text-foreground">
                  No Active Semester
                </h2>
                <p className="text-sm text-muted-foreground max-w-md">
                  Please create and activate a semester first to start tracking
                  your daily classes, managing subjects, and viewing attendance.
                </p>
                <button
                  onClick={() => setIsCreateSemesterOpen(true)}
                  className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-6 py-3 rounded-xl text-sm font-bold shadow-lg shadow-primary/25 transition-all mt-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Active Semester</span>
                </button>
              </div>
            </div>
          )
        ) : (
          <>
            {!isChecklistDismissed && (
              <div className="flex flex-col items-center justify-center py-6">
                <OnboardingChecklist
                  title="Getting Started"
                  onDismiss={() => markOnboardingStep("dismiss")}
                  steps={checklistSteps}
                />
              </div>
            )}

            {isLoading && !dayCache ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-[var(--ts-surface)] rounded-xl border border-[var(--ts-border)] w-full"
                  ></div>
                ))}
              </div>
            ) : agenda.length === 0 &&
              dyingExtras.length === 0 &&
              hasActiveTimetable === false &&
              !todayStatus?.isHoliday &&
              !todayStatus?.isExam ? (
              <div className="text-center py-10 bg-card/60 border border-border/50 backdrop-blur-md rounded-2xl shadow-sm px-4">
                <CalendarDays className="w-12 h-12 text-primary mx-auto mb-3 opacity-80" />
                <h3 className="text-lg font-bold text-foreground mb-1">
                  No Active Timetable
                </h3>
                <p className="text-muted-foreground max-w-sm mx-auto text-xs mb-5">
                  You don't have an active weekly schedule for this semester.
                  Set up your timetable slots or log an extra lecture.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    onClick={() => navigate("/timetable")}
                    className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md shadow-primary/20 cursor-pointer"
                  >
                    <Calendar className="w-4 h-4" />
                    <span>Setup Timetable</span>
                  </button>
                  <button
                    onClick={openAddExtraModal}
                    className="inline-flex items-center gap-2 bg-muted hover:bg-muted/80 text-foreground px-4 py-2.5 rounded-xl text-xs font-semibold transition-all border border-border/60 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-primary" />
                    <span>Log Extra Class</span>
                  </button>
                </div>
              </div>
            ) : agenda.length === 0 && dyingExtras.length === 0 ? (
              <div className="text-center py-12 bg-card/60 border border-border/50 backdrop-blur-md rounded-2xl shadow-sm">
                <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-4 opacity-80" />
                <h3 className="text-lg font-medium text-foreground mb-2">
                  No classes scheduled today!
                </h3>
                <p className="text-muted-foreground max-w-sm mx-auto text-sm">
                  Enjoy your day off or catch up on reading and self-study.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <style>{`
            @keyframes paperAeroplaneGliderSwoop {
              0% { transform: perspective(1000px) scale(1) rotateX(0deg) rotateY(0deg) rotateZ(0deg) translate(0, 0); opacity: 1; filter: blur(0px); }
              15% { transform: perspective(1000px) scale(0.96) rotateX(28deg) rotateY(-12deg) rotateZ(-8deg) translate(8px, -14px); opacity: 0.98; box-shadow: 0 20px 40px rgba(16, 185, 129, 0.25); }
              30% { transform: perspective(1000px) scale(0.86) rotateX(42deg) rotateY(-22deg) rotateZ(16deg) translate(25px, -35px); opacity: 0.95; }
              50% { transform: perspective(1000px) scale(0.72) rotateX(32deg) rotateY(32deg) rotateZ(-24deg) translate(-45px, -95px); opacity: 0.88; filter: drop-shadow(0 15px 15px rgba(16, 185, 129, 0.35)); }
              75% { transform: perspective(1000px) scale(0.48) rotateX(22deg) rotateY(-38deg) rotateZ(32deg) translate(140px, -210px); opacity: 0.6; filter: blur(1.5px); }
              90% { transform: perspective(1000px) scale(0.24) rotateX(12deg) rotateY(-48deg) rotateZ(42deg) translate(300px, -360px); opacity: 0.25; filter: blur(3.5px); }
              100% { transform: perspective(1000px) scale(0) rotateX(0deg) rotateY(-58deg) rotateZ(52deg) translate(480px, -520px); opacity: 0; filter: blur(6px); visibility: hidden; }
            }
            @keyframes sparkPopEnter {
              0% { transform: scale(0.88) translateY(12px); box-shadow: 0 0 0 rgba(245, 158, 11, 0); }
              25% { transform: scale(1.03) translateY(-4px); box-shadow: 0 0 35px rgba(245, 158, 11, 0.45); }
              60% { transform: scale(1) translateY(0); box-shadow: 0 0 20px rgba(245, 158, 11, 0.25); }
              100% { transform: scale(1) translateY(0); box-shadow: none; }
            }
          `}</style>
                {(() => {
                  const displayAgenda = [...agenda];
                  dyingExtras.forEach((d) => {
                    if (!displayAgenda.some((x) => x.id === d.item.id)) {
                      const idx = Math.min(d.index, displayAgenda.length);
                      displayAgenda.splice(idx, 0, d.item);
                    }
                  });
                  return displayAgenda;
                })().map((item) => {
                  const isGliding =
                    glidingExtraId === item.id ||
                    dyingExtras.some((d) => d.item.id === item.id);
                  const isPopping = poppingExtraId === item.id;
                  return (
                    <div
                      key={item.id}
                      id={`agenda-item-${item.id}`}
                      style={
                        isGliding
                          ? {
                              animation:
                                "paperAeroplaneGliderSwoop 4.0s cubic-bezier(0.4, 0, 0.2, 1) forwards",
                              pointerEvents: "none" as const,
                              zIndex: 50,
                            }
                          : isPopping
                            ? {
                                animation:
                                  "sparkPopEnter 4.0s cubic-bezier(0.16, 1, 0.3, 1) forwards",
                              }
                            : undefined
                      }
                      className={`p-4 md:p-5 rounded-2xl border transition-all duration-200 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                        item.status
                          ? "bg-card/40 border-border/50 opacity-80 backdrop-blur-sm"
                          : "bg-card/60 border-border/50 shadow-[0_0_15px_rgba(0,0,0,0.1)] backdrop-blur-md hover:bg-card/80 hover:border-border/80"
                      }`}
                    >
                      <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1 w-full">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base sm:text-lg font-semibold text-foreground flex items-center gap-2 flex-wrap leading-snug">
                            <span
                              className="line-clamp-2 sm:truncate cursor-pointer hover:text-primary transition-colors"
                              onClick={() =>
                                item.subject?.id &&
                                navigate(`/subjects/${item.subject.id}`)
                              }
                              title="Click to edit subject"
                            >
                              {item.subject?.name || "Unknown Subject"}
                            </span>
                            {(item.isExtra ||
                              item.type === "override" ||
                              item.type === "manual" ||
                              item.slotType === "Extra") && (
                              <span className="bg-amber-500/20 text-amber-500 border border-amber-500/30 text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider flex items-center gap-1 shadow-sm shrink-0">
                                <Sparkles className="w-3 h-3 text-amber-500" />
                                Extra
                              </span>
                            )}
                            {item.remarks && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenRemarkModal(item);
                                }}
                                className="text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 border border-primary/25 px-2.5 py-0.5 rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors shadow-xs group"
                                title="Click to edit remark"
                              >
                                <MessageSquare className="w-3 h-3 text-primary shrink-0" />
                                <span className="truncate max-w-[180px] sm:max-w-[260px]">
                                  {item.remarks}
                                </span>
                                <Pencil className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100 shrink-0 ml-0.5" />
                              </button>
                            )}
                          </h3>
                          <div className="flex items-center gap-3 mt-1.5 text-xs text-muted-foreground font-medium flex-wrap">
                            <span className="bg-muted px-2 py-0.5 rounded text-foreground font-mono shrink-0">
                              {item.startTime} - {item.endTime}
                            </span>
                            <span className="uppercase tracking-wide font-semibold shrink-0">
                              {item.slotType}
                            </span>
                            {item.room && (
                              <span className="shrink-0">
                                • Room {item.room}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="w-full md:w-auto flex flex-wrap sm:flex-nowrap items-center gap-1 sm:gap-2 md:self-auto shrink-0">
                        <button
                          onClick={() => handleStatusClick(item, "present")}
                          className={`flex-1 sm:flex-none justify-center flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap cursor-pointer transition-[transform,opacity] duration-75 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
                            ["present", "attended", "medical", "od"].includes(String(item.status || "").toLowerCase())
                              ? "preserve-dark bg-emerald-500 text-white font-bold shadow-md shadow-emerald-500/20"
                              : "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 hover:text-emerald-600"
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          Attended
                        </button>
                        <button
                          onClick={() => handleStatusClick(item, "absent")}
                          className={`flex-1 sm:flex-none justify-center flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap cursor-pointer transition-[transform,opacity] duration-75 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
                            ["absent", "missed"].includes(String(item.status || "").toLowerCase())
                              ? "preserve-dark bg-rose-500 text-white font-bold shadow-md shadow-rose-500/20"
                              : "bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 hover:text-rose-600"
                          }`}
                        >
                          <XCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          Missed
                        </button>
                        <button
                          onClick={() => handleStatusClick(item, "off")}
                          className={`flex-1 sm:flex-none justify-center flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap cursor-pointer transition-[transform,opacity] duration-75 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${
                            ["off", "cancelled"].includes(String(item.status || "").toLowerCase())
                              ? "preserve-dark bg-amber-500 text-white font-bold shadow-md shadow-amber-500/20"
                              : "bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 hover:text-amber-600"
                          }`}
                        >
                          <AlertCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          Off
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenRemarkModal(item)}
                          className={`flex items-center justify-center p-1.5 sm:p-2 rounded-xl text-xs font-semibold cursor-pointer transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed shrink-0 ${
                            item.remarks
                              ? "bg-primary text-primary-foreground shadow-sm shadow-primary/25"
                              : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                          }`}
                          title={
                            item.remarks
                              ? `Remark: "${item.remarks}" (Click to edit)`
                              : "Add remark / note (Bunk, reason, etc.)"
                          }
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                        {/* Delete Extra Class Button */}
                        {(item.type === "override" || item.type === "manual") &&
                          (item.isExtra || item.type === "manual") && (
                            <button
                              onClick={() => handleDeleteExtraClass(item.id)}
                              className="flex items-center justify-center p-1.5 sm:p-2 rounded-xl bg-rose-500/10 text-rose-500 hover:bg-rose-500 hover:text-white transition-colors cursor-pointer shrink-0"
                              title="Delete Extra Class"
                            >
                              <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Contextual Remark Modal */}
        {selectedRemarkItem && typeof document !== "undefined" && createPortal(
          <div
            className="fixed inset-0 z-[115] flex items-center justify-center px-3 sm:px-4 bg-white/50 dark:bg-black/60 backdrop-blur-md animate-in fade-in duration-200 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
            onClick={() => setSelectedRemarkItem(null)}
          >
            <div
              className="bg-white/95 dark:bg-card/95 backdrop-blur-2xl border border-slate-900/10 dark:border-border/80 rounded-3xl p-4 sm:p-6 w-full max-w-md shadow-2xl space-y-4 max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-primary shrink-0" />
                  <span>Log Class Remark / Reason</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedRemarkItem(null)}
                  className="w-8 h-8 rounded-full bg-muted/80 hover:bg-muted text-foreground flex items-center justify-center border border-border/60 transition-colors cursor-pointer shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Logging status{" "}
                <span
                  className={`font-bold uppercase ${
                    selectedRemarkItem.status === "absent"
                      ? "text-rose-500"
                      : selectedRemarkItem.status === "off" ||
                          selectedRemarkItem.status === "cancelled"
                        ? "text-amber-500"
                        : "text-emerald-500"
                  }`}
                >
                  {selectedRemarkItem.status}
                </span>{" "}
                for{" "}
                <span className="font-semibold text-foreground">
                  {selectedRemarkItem.item.subject?.name || "Unknown Subject"}
                </span>
                .{" "}
                {selectedRemarkItem.status === "present"
                  ? "Add a quick note for this session (e.g. proxy, extra class, or guest lecture)."
                  : selectedRemarkItem.status === "off" ||
                      selectedRemarkItem.status === "cancelled"
                    ? "Note why the class was marked off or cancelled."
                    : "Tag why you missed, if class was cancelled, or if it was a bunk."}
              </p>
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                  Remark / Reason
                </label>
                <input
                  type="text"
                  value={remarkInput}
                  onChange={(e) => setRemarkInput(e.target.value)}
                  placeholder="Enter a remark or pick a tag below..."
                  className="w-full px-3.5 py-2.5 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary/50 transition-all"
                  autoFocus
                />
                <div className="flex flex-wrap gap-1.5 mt-2.5 max-h-32 overflow-y-auto pr-1">
                  {getContextualRemarkChips(selectedRemarkItem.status).map(
                    (tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => setRemarkInput(tag)}
                        className={`px-2.5 py-1 rounded-lg text-xs border transition-colors font-semibold cursor-pointer whitespace-nowrap ${
                          remarkInput === tag
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-primary/10 border-primary/20 hover:bg-primary/20 text-primary"
                        }`}
                      >
                        + {tag}
                      </button>
                    ),
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/40">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRemarkItem(null)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-muted transition-colors cursor-pointer text-center"
                  >
                    Cancel
                  </button>
                  {selectedRemarkItem.item.remarks && (
                    <button
                      type="button"
                      onClick={handleClearRemarkOnly}
                      className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer text-center"
                    >
                      Remove Remark
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleSaveRemark}
                  className="px-5 py-2.5 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:bg-primary/90 transition-all shadow-md shadow-primary/20 cursor-pointer text-center"
                >
                  Save Attendance Record
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Add Extra Lecture Modal */}
        {isAddExtraModalOpen && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-[115] flex items-center justify-center px-3 sm:px-4 bg-white/50 dark:bg-black/60 backdrop-blur-md animate-in fade-in duration-200 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <div className="bg-white/95 dark:bg-card/95 backdrop-blur-2xl border border-slate-900/10 dark:border-border/80 rounded-3xl p-4 sm:p-6 w-full max-w-md shadow-2xl space-y-4 relative max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] flex flex-col overflow-hidden">
              <div className="flex items-center justify-between shrink-0 border-b border-border/40 pb-3">
                <h3 className="text-lg sm:text-xl font-extrabold text-foreground tracking-tight">
                  Add extra class
                </h3>
                <button
                  onClick={() => setIsAddExtraModalOpen(false)}
                  className="w-9 h-9 rounded-full bg-muted/80 hover:bg-muted text-foreground flex items-center justify-center border border-border/60 transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Start Time Picker */}
              <div className="p-3 rounded-2xl bg-muted/40 border border-border/60 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Start Time
                  </label>
                  <input
                    type="time"
                    value={extraStartTime}
                    onChange={(e) =>
                      setExtraStartTime(e.target.value || "09:00")
                    }
                    className="bg-background border border-border/80 rounded-xl px-3 py-1.5 text-sm font-mono font-bold text-foreground focus:outline-none focus:border-primary transition-colors cursor-pointer"
                  />
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    "09:00",
                    "09:50",
                    "11:00",
                    "11:50",
                    "14:00",
                    "14:50",
                    "15:40",
                    "16:30",
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        hapticSelection();
                        setExtraStartTime(preset);
                      }}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-mono font-semibold text-center transition-all cursor-pointer border ${
                        extraStartTime === preset
                          ? "bg-primary text-primary-foreground border-primary shadow-xs"
                          : "bg-background/60 text-muted-foreground border-border/50 hover:text-foreground hover:border-border"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 overflow-y-auto overscroll-contain pr-1 no-scrollbar flex-1 pb-4">
                {subjectsForExtra.length === 0 ? (
                  <div className="text-center py-8 text-sm text-muted-foreground">
                    No subjects found for active semester.
                  </div>
                ) : (
                  subjectsForExtra.map((sub) => {
                    const subSlotType = inferSubjectSlotType(sub);
                    const isPrac = subSlotType === "Practical";
                    const previewEnd = computeExtraEndTime(
                      extraStartTime || "09:00",
                      subSlotType,
                    );
                    return (
                      <button
                        key={sub.id}
                        disabled={isAddingExtra}
                        onClick={() => handleAddExtraLecture(sub.id)}
                        className="w-full text-left p-3.5 sm:p-4 rounded-2xl bg-muted/30 hover:bg-muted/70 border border-border/40 hover:border-primary/40 transition-all font-semibold text-foreground text-sm flex items-center justify-between group cursor-pointer gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-bold">
                              {sub.name}
                            </span>
                            {sub.code && (
                              <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                                ({sub.code})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span
                              className={`text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                                isPrac
                                  ? "bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/30"
                                  : "bg-primary/15 text-primary border-primary/30"
                              }`}
                            >
                              {subSlotType} • {isPrac ? "+100m" : "+50m"}
                            </span>
                            <span className="text-[11px] font-mono text-muted-foreground">
                              {extraStartTime || "09:00"} – {previewEnd}
                            </span>
                          </div>
                        </div>
                        <Plus className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

        {/* Mark Full Day Modal */}
        {showMarkFullDayModal && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-[115] flex items-center justify-center px-3 sm:px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
            <div className="bg-card border border-border/80 rounded-3xl p-5 sm:p-6 w-full max-w-md shadow-2xl space-y-4 relative max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] flex flex-col overflow-hidden min-h-0">
              {/* Modal Header */}
              <div className="flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                    <CheckCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-foreground tracking-tight">
                      {showAbsentRemarkInput
                        ? "Absent Reason"
                        : "Mark Full Day"}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {showAbsentRemarkInput
                        ? "Attach remark to all classes"
                        : `${agenda.length} classes scheduled on ${targetDateStr}`}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setShowMarkFullDayModal(false);
                    setShowAbsentRemarkInput(false);
                  }}
                  className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              {!showAbsentRemarkInput ? (
                <div className="space-y-3 pt-1">
                  {/* 1. Attended All */}
                  <button
                    type="button"
                    disabled={isMarkingFullDay}
                    onClick={() => handleMarkFullDayAction("present")}
                    className="w-full text-left p-4 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 hover:border-emerald-500/50 transition-all group cursor-pointer flex items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0 group-hover:scale-105 transition-transform">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-bold text-foreground text-sm group-hover:text-emerald-500 transition-colors">
                          Attended All
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Mark all {agenda.length} classes as present
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-emerald-500 transition-colors shrink-0" />
                  </button>

                  {/* 2. Absent All */}
                  <button
                    type="button"
                    disabled={isMarkingFullDay}
                    onClick={() => setShowAbsentRemarkInput(true)}
                    className="w-full text-left p-4 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 hover:border-rose-500/50 transition-all group cursor-pointer flex items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-rose-500/20 flex items-center justify-center text-rose-500 shrink-0 group-hover:scale-105 transition-transform">
                        <XCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-bold text-foreground text-sm group-hover:text-rose-500 transition-colors">
                          Absent All
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Mark all missed with an optional remark
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-rose-500 transition-colors shrink-0" />
                  </button>

                  {/* 3. Full Day Off */}
                  <button
                    type="button"
                    disabled={isMarkingFullDay}
                    onClick={() => handleMarkFullDayAction("off")}
                    className="w-full text-left p-4 rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 hover:border-amber-500/50 transition-all group cursor-pointer flex items-center justify-between gap-3 shadow-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-500 shrink-0 group-hover:scale-105 transition-transform">
                        <Palmtree className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-bold text-foreground text-sm group-hover:text-amber-500 transition-colors">
                          Full Day Off
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Holiday or suspended schedule (no penalty)
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-amber-500 transition-colors shrink-0" />
                  </button>

                  {/* 4. Undo Day (if any marked) */}
                  {agenda.some((a) => {
                    const s = String(a.status || "").toLowerCase();
                    return s && s !== "not_marked" && s !== "future" && s !== "clear";
                  }) && (
                    <button
                      type="button"
                      disabled={isMarkingFullDay}
                      onClick={() => handleMarkFullDayAction("clear")}
                      className="w-full text-left p-4 rounded-2xl bg-muted/40 hover:bg-muted/70 border border-border hover:border-border/80 transition-all group cursor-pointer flex items-center justify-between gap-3 shadow-xs mt-2"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center text-muted-foreground shrink-0 group-hover:scale-105 transition-transform">
                          <RotateCcw className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="font-bold text-foreground text-sm">
                            Undo Day
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Clear recorded attendance back to unrecorded
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
                    </button>
                  )}
                </div>
              ) : (
                /* Absent Remark View */
                <div className="space-y-4 pt-1">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Enter a reason for absence. It will be recorded on all{" "}
                    <span className="font-bold text-foreground">
                      {agenda.length} scheduled classes and extra classes
                    </span>{" "}
                    for today.
                  </p>

                  {/* Quick Reason Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      "Sick Leave",
                      "Overslept",
                      "Home",
                      "College OD",
                      "Sports",
                      "College Event",
                    ].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setAbsentRemark(chip)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          absentRemark === chip
                            ? "bg-rose-500/20 text-rose-500 border-rose-500/40"
                            : "bg-muted/50 text-muted-foreground border-border/60 hover:bg-muted"
                        }`}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1">
                    <textarea
                      value={absentRemark}
                      onChange={(e) =>
                        setAbsentRemark(e.target.value.slice(0, 200))
                      }
                      className="w-full h-24 bg-muted/40 border border-border/80 rounded-2xl p-3 text-sm text-foreground outline-none focus:border-rose-500/60 resize-none transition-colors"
                    />
                    <div className="flex justify-end pr-1">
                      <span className="text-[10px] text-muted-foreground tabular-nums">
                        {absentRemark.length}/200
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAbsentRemarkInput(false)}
                      className="flex-1 py-2.5 rounded-xl border border-border text-muted-foreground hover:text-foreground text-xs font-semibold hover:bg-muted transition-colors cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={isMarkingFullDay}
                      onClick={() =>
                        handleMarkFullDayAction("absent", absentRemark)
                      }
                      className="preserve-dark flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 shadow-md shadow-rose-600/20"
                    >
                      {isMarkingFullDay ? "Marking..." : "Confirm Absent"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

        <CreateSemesterModal
          isOpen={isCreateSemesterOpen}
          onClose={() => setIsCreateSemesterOpen(false)}
          onSuccess={(newSem) => {
            if (newSem) {
              setActiveSemester(newSem);
              setOnboardingStatus((prev: any) => ({
                ...(prev || {}),
                hasSemester: true,
              }));
              useAttendanceStore.setState({
                activeSemesterId: newSem.id,
                hasActiveSemester: true,
              });
              useCacheStore.getState().setCache("semester", {
                ...useCacheStore.getState().semester,
                activeSemester: newSem,
              });
            }
            hasVerifiedSemesterRef.current = false;
            delete inFlightFetchPromiseRef.current[targetDateStrRef.current];
            fetchData();
            fetchStats();
          }}
        />

        <SemesterTransitionModal
          isOpen={isTransitionModalOpen}
          onClose={() => {
            setIsTransitionModalOpen(false);
            releaseOverlay("transition");
            if (activeSemester?.id) {
              const stageKey = transitionStatus?.transitionStage || "all_done";
              try {
                localStorage.setItem(
                  `attendx_snoozed_transition_${activeSemester.id}_${stageKey}`,
                  String(Date.now() + 24 * 60 * 60 * 1000),
                );
              } catch {}
              try {
                sessionStorage.setItem(
                  `attendx_dismissed_transition_${activeSemester.id}_${stageKey}`,
                  "true",
                );
              } catch {}
            }
          }}
          onSuccess={() => {
            fetchData();
            fetchStats();
          }}
          initialStatus={transitionStatus}
        />
      </div>
    </div>
  );
};



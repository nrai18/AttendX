import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useAuthStore, getAuthEpoch } from '../stores/authStore';
import { useCacheStore } from '../stores/cacheStore';
import { useOfflineStore } from '../stores/offlineStore';

export const useBackgroundSync = () => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const userId = useAuthStore((s) => s.user?.id);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const lastSyncedUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !userId) {
      lastSyncedUserRef.current = null;
      return;
    }
    if (!isOnline || lastSyncedUserRef.current === userId) return;

    let cancelled = false;
    const startAuthEpoch = getAuthEpoch();

    const performSync = async () => {
      if (cancelled || getAuthEpoch() !== startAuthEpoch) return;
      lastSyncedUserRef.current = userId;
      try {
        console.log("[BackgroundSync] Starting global offline pre-fetch...");

        // 0. Flush any pending offline mutations first
        try {
          await useOfflineStore.getState().flushQueue();
        } catch (e) {
          console.error("Failed to flush offline queue", e);
        }
        if (
          cancelled ||
          getAuthEpoch() !== startAuthEpoch ||
          useOfflineStore.getState().queue.length > 0
        ) {
          if (useOfflineStore.getState().queue.length > 0) {
            lastSyncedUserRef.current = null;
          }
          return;
        }

        const syncStartVersion = useCacheStore.getState().mutationVersion;

        // 1. Fetch active semester & subjects
        const [semRes, subjRes] = await Promise.all([
          api.get("/semesters/active"),
          api.get("/subjects"),
        ]);
        if (cancelled || getAuthEpoch() !== startAuthEpoch) return;
        if (useCacheStore.getState().mutationVersion !== syncStartVersion) return;

        const activeSemester = semRes.data;
        const allSubjects = Array.isArray(subjRes.data) ? subjRes.data : (subjRes.data?.subjects || []);
        useCacheStore.getState().setCache("subjects_overview", allSubjects);

        if (activeSemester) {
          const activeSubjects = allSubjects.filter((s: any) => s.semesterId === activeSemester.id);
          // 2. Fetch timetable (Active + Archived) and semester events
          const [ttRes, archivedRes, eventsRes] = await Promise.all([
            api.get(`/timetable/${activeSemester.id}`),
            api.get(`/timetable/semester/${activeSemester.id}/archived`),
            api.get(`/events?semesterId=${activeSemester.id}`).catch(() => ({ data: null })),
          ]);
          if (cancelled || getAuthEpoch() !== startAuthEpoch) return;

          if (useCacheStore.getState().mutationVersion === syncStartVersion) {
            useCacheStore.getState().setCache("timetable", {
              activeSemester: activeSemester,
              subjects: activeSubjects,
              slots: ttRes.data,
              archivedSlots: archivedRes.data,
            });
            if (Array.isArray(eventsRes?.data)) {
              useCacheStore.getState().setCache("semester", {
                activeSemester,
                events: eventsRes.data,
              });
            }
          }
        }

        // 3. Fetch all logs (Overall)
        const logsStartVersion = useCacheStore.getState().mutationVersion;
        const logsRes = await api.get("/attendance/logs?subjectId=all");
        if (cancelled || getAuthEpoch() !== startAuthEpoch) return;
        if (useCacheStore.getState().mutationVersion === logsStartVersion) {
            const existingLogsCache = useCacheStore.getState().subject_logs || {};
            const newLogsCache: Record<string, any> = { ...existingLogsCache, "all": logsRes.data, "overall": logsRes.data };

            if (logsRes.data && logsRes.data.subjects) {
              logsRes.data.subjects.forEach((sub: any) => {
                const subjectLogs = logsRes.data.logs ? logsRes.data.logs.filter((l: any) => l.subjectId === sub.id) : [];
                newLogsCache[sub.id] = {
                  logs: subjectLogs,
                  subjects: logsRes.data.subjects.filter((s: any) => s.id === sub.id),
                };
              });
            }
            useCacheStore.getState().setCache("subject_logs", newLogsCache);
            const rawAll = Array.isArray(logsRes.data?.logs)
              ? logsRes.data.logs
              : Array.isArray(logsRes.data)
                ? logsRes.data
                : [];
            if (rawAll.length > 0) {
              useCacheStore.getState().setCache("all_logs", rawAll);
            }
          }

          // 4. Fetch Calendar for ALL months in active semester (or fallback to current/prev)
          const monthsToFetch = new Set<string>();
          const today = new Date();
          const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
          const prevMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
          const prevMonthStr = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

          // Always ensure current and previous months are cached
          monthsToFetch.add(currentMonthStr);
          monthsToFetch.add(prevMonthStr);

          if (activeSemester && activeSemester.startDate && activeSemester.endDate) {
            const start = new Date(activeSemester.startDate);
            const end = new Date(activeSemester.endDate);
            let current = new Date(start.getFullYear(), start.getMonth(), 1);
            const endLimit = new Date(end.getFullYear(), end.getMonth(), 1);

            // Cap to a maximum of 12 months just to be safe against bad data
            let safeGuard = 0;
            while (current <= endLimit && safeGuard < 12) {
              monthsToFetch.add(`${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}`);
              current.setMonth(current.getMonth() + 1);
              safeGuard++;
            }
          }

          for (const m of Array.from(monthsToFetch)) {
            if (cancelled || getAuthEpoch() !== startAuthEpoch) return;
            try {
              const monthStartVer = useCacheStore.getState().mutationVersion;
              const calRes = await api.get(`/attendance/calendar?month=${m}`);
              if (cancelled || getAuthEpoch() !== startAuthEpoch) return;
              if (useCacheStore.getState().mutationVersion === monthStartVer) {
                const existingCalCache = useCacheStore.getState().calendar || {};
                useCacheStore.getState().setCache("calendar", { ...existingCalCache, [m]: calRes.data });
              }
            } catch (e) {
              console.warn(`Failed to pre-fetch calendar for ${m}`, e);
            }
          }

          if (cancelled || getAuthEpoch() !== startAuthEpoch) return;
          console.log("[BackgroundSync] Global pre-fetch complete!");
          import("../services/NotificationService")
            .then(({ NotificationService }) => {
              if (!cancelled && getAuthEpoch() === startAuthEpoch) {
                NotificationService.scheduleAllProactiveNotifications().catch(() => {});
              }
            })
            .catch(() => {});
        } catch (err) {
          console.error("[BackgroundSync] Pre-fetch failed:", err);
          if (lastSyncedUserRef.current === userId) {
            lastSyncedUserRef.current = null; // Allow retry if it failed (e.g. spotty network)
          }
        }
      };

      // Delay sync slightly to prioritize immediate user-facing API calls on app load
      const timer = setTimeout(performSync, 3000);
      return () => {
        cancelled = true;
        clearTimeout(timer);
      };
  }, [isAuthenticated, userId, isOnline]);
};

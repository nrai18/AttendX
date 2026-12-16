import { create } from "zustand";
import { capacitorStorage } from "./capacitorStorage";
import { persist, createJSONStorage } from "zustand/middleware";
import { Preferences } from "@capacitor/preferences";
import { Capacitor } from "@capacitor/core";
import { api } from "../lib/api";
import { useAuthStore, getAuthEpoch } from "./authStore";

export interface QueuedRequest {
  id: string;
  tempId?: string;
  method: string;
  url: string;
  data?: any;
  headers?: any;
  timestamp: number;
  retryCount?: number;
  lastAttempt?: number;
}

interface OfflineState {
  queue: QueuedRequest[];
  enqueue: (req: Omit<QueuedRequest, "id" | "timestamp">) => void;
  dequeue: (id: string) => void;
  clearQueue: () => void;
  isSyncing: boolean;
  flushQueue: () => Promise<void>;
}
// Real-time cross-tab synchronization channel
const syncChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("attendx_offline_sync")
    : null;

let syncWatchdogTimer: any = null;
let isFlushingMutex = false;
let activeFlushSeq = 0;

// Cross-tab distributed flush lease so two open tabs never replay the same queued mutation simultaneously
const TAB_INSTANCE_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
const FLUSH_LOCK_KEY = "attendx_offline_flush_lock";
const FLUSH_LOCK_TTL_MS = 25000;

const tryAcquireCrossTabFlushLock = (): boolean => {
  if (typeof window === "undefined" || !window.localStorage) return true;
  try {
    const now = Date.now();
    const raw = window.localStorage.getItem(FLUSH_LOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed?.tabId &&
        parsed.tabId !== TAB_INSTANCE_ID &&
        typeof parsed.expiresAt === "number" &&
        parsed.expiresAt > now
      ) {
        return false;
      }
    }
    window.localStorage.setItem(
      FLUSH_LOCK_KEY,
      JSON.stringify({ tabId: TAB_INSTANCE_ID, expiresAt: now + FLUSH_LOCK_TTL_MS }),
    );
    // Re-read immediately to detect simultaneous race across tabs
    const confirmRaw = window.localStorage.getItem(FLUSH_LOCK_KEY);
    const confirmParsed = confirmRaw ? JSON.parse(confirmRaw) : null;
    return confirmParsed?.tabId === TAB_INSTANCE_ID;
  } catch {
    return true;
  }
};

const releaseCrossTabFlushLock = () => {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(FLUSH_LOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.tabId === TAB_INSTANCE_ID) {
        window.localStorage.removeItem(FLUSH_LOCK_KEY);
      }
    }
  } catch {}
};

const broadcastQueueUpdate = (queue: QueuedRequest[]) => {
  if (syncChannel) {
    syncChannel.postMessage({ type: "QUEUE_UPDATED", queue });
  }
  window.dispatchEvent(
    new CustomEvent("offline-queue-changed", { detail: { queue } }),
  );
};

export const useOfflineStore = create<OfflineState>()(
  persist(
    (set, get) => ({
      queue: [],
      isSyncing: false,
      enqueue: (req) => {
        set((state) => {
          const isToggleAction = /\/toggle\b|\/complete\b/.test(req.url || "");
          const existingIdx = isToggleAction
            ? -1
            : state.queue.findIndex(
                (q) =>
                  q.method === req.method &&
                  q.url === req.url &&
                  JSON.stringify(q.data) === JSON.stringify(req.data),
              );
          if (existingIdx !== -1) {
            const existingItem = state.queue[existingIdx];
            const updatedItem = {
              ...existingItem,
              ...req,
              timestamp: Date.now(),
            };
            const hasLaterSameEndpoint = state.queue
              .slice(existingIdx + 1)
              .some(
                (q) =>
                  q.url === req.url ||
                  (req.url?.startsWith("/attendance/") && q.url?.startsWith("/attendance/")) ||
                  (req.tempId && JSON.stringify(q.data || "").includes(req.tempId))
              );
            const nextQueue = hasLaterSameEndpoint
              ? [
                  ...state.queue.slice(0, existingIdx),
                  ...state.queue.slice(existingIdx + 1),
                  updatedItem,
                ]
              : state.queue.map((q, idx) => (idx === existingIdx ? updatedItem : q));
            broadcastQueueUpdate(nextQueue);
            return { queue: nextQueue };
          }
          const nextQueue = [
            ...state.queue,
            {
              ...req,
              id:
                typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                  ? crypto.randomUUID()
                  : `off_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
              timestamp: Date.now(),
            },
          ];
          broadcastQueueUpdate(nextQueue);
          return {
            queue: nextQueue,
          };
        });
        if (typeof navigator !== "undefined" && navigator.onLine) {
          setTimeout(() => {
            useOfflineStore.getState().flushQueue();
          }, 2500);
        }
      },
      dequeue: (id) => {
        set((state) => {
          const nextQueue = state.queue.filter((req) => req.id !== id);
          broadcastQueueUpdate(nextQueue);
          return { queue: nextQueue };
        });
      },
      clearQueue: () => {
        clearTimeout(syncWatchdogTimer);
        broadcastQueueUpdate([]);
        set({ queue: [], isSyncing: false });
      },
      flushQueue: async () => {
        const authSnap = useAuthStore.getState();
        if (!authSnap._hasHydrated || !authSnap.isAuthenticated) return;
        const { queue, isSyncing, dequeue } = get();
        if (isSyncing || isFlushingMutex || queue.length === 0) return;
        if (!tryAcquireCrossTabFlushLock()) return;
        isFlushingMutex = true;
        const myFlushSeq = ++activeFlushSeq;
        set({ isSyncing: true });

        // Safety watchdog: Automatically release lock if sync stalls beyond 45s
        clearTimeout(syncWatchdogTimer);
        syncWatchdogTimer = setTimeout(() => {
          if (myFlushSeq !== activeFlushSeq) return;
          if (useOfflineStore.getState().isSyncing || isFlushingMutex) {
            console.warn("[offlineStore] Sync deadlock watchdog triggered - releasing lock");
            activeFlushSeq += 1;
            isFlushingMutex = false;
            releaseCrossTabFlushLock();
            useOfflineStore.setState({ isSyncing: false });
          }
        }, 45000);
        // Pre-Flight Check: Never replay if the backend server is offline or restarting
        const startAuthEpoch = getAuthEpoch();
        try {
          let isBackendReachable = false;
          try {
            const check = await api.get("/health", {
              timeout: 1500,
              headers: { "X-Offline-Retry": "true" },
            } as any);
            isBackendReachable = check.status === 200;
          } catch {
            isBackendReachable = false;
          }

          if (!isBackendReachable || getAuthEpoch() !== startAuthEpoch) {
            if (!isBackendReachable) {
              console.log(
                "%c[offlineStore] ⏸️ Backend is unreachable / offline. Queue safely preserved in storage.",
                "color: #f59e0b; font-weight: bold;"
              );
            }
            return;
          }

          console.group(
            `%c[AttendX Sync Engine] 🔄 Reconnected • Processing ${queue.length} Queued Action(s)`,
            "background: #0284c7; color: #ffffff; font-weight: bold; padding: 4px 8px; border-radius: 4px;",
          );

          let successCount = 0;
          let conflictCount = 0;
          const syncedItems: Array<{ id: string; method: string; url: string; summary: string }> = [];
          // Deduplicate onboarding-status and identical duplicate mutations (preserving toggle sequences)
          const seenSignatures = new Set<string>();
          const deduplicatedQueue: QueuedRequest[] = [];
          for (let i = queue.length - 1; i >= 0; i--) {
            const req = queue[i];
            const isToggleAction = /\/toggle\b|\/complete\b/.test(req.url || "");
            const sig = `${req.method}:${req.url}:${JSON.stringify(req.data || {})}`;
            if (
              req.url?.includes("/users/onboarding-status") &&
              seenSignatures.has("onboarding")
            ) {
              dequeue(req.id);
              continue;
            }
            if (req.url?.includes("/users/onboarding-status"))
              seenSignatures.add("onboarding");
            if (!isToggleAction && seenSignatures.has(sig)) {
              dequeue(req.id);
              continue;
            }
            if (!isToggleAction) {
              seenSignatures.add(sig);
            }
            deduplicatedQueue.unshift(req);
          }

          // 1. Queue Compaction: drop mutually cancelling creates, dependents, and deletes performed offline
          // e.g. An assignment, subject, slot, or extra class created offline (with tempId) and later deleted offline
          const deletedTempIds = new Set<string>();
          for (const req of deduplicatedQueue) {
            if (req.method?.toLowerCase() === "delete") {
              const match = req.url.match(/(temp[-_][a-zA-Z0-9_-]+)/);
              if (match) {
                deletedTempIds.add(match[1]);
              }
            }
          }

          const compactedQueue: QueuedRequest[] = [];
          if (deletedTempIds.size > 0) {
            for (const req of deduplicatedQueue) {
              const match = req.url.match(/(temp[-_][a-zA-Z0-9_-]+)/);
              const urlTemp = match ? match[1] : null;
              const isCreatedWithDeletedTemp = Boolean(
                req.tempId && deletedTempIds.has(req.tempId),
              );
              const isTargetingDeletedTemp = Boolean(
                urlTemp && deletedTempIds.has(urlTemp),
              );
              const dataRefs = [
                req.data?.subjectId,
                req.data?.timetableSlotId,
                req.data?.overrideId,
                req.data?.assignmentId,
                req.data?.semesterId,
              ].filter((v) => typeof v === "string");
              const referencesDeletedTemp = dataRefs.some((v) =>
                deletedTempIds.has(v),
              );

              if (
                isCreatedWithDeletedTemp ||
                isTargetingDeletedTemp ||
                referencesDeletedTemp
              ) {
                dequeue(req.id);
                continue;
              }
              compactedQueue.push(req);
            }
          } else {
            compactedQueue.push(...deduplicatedQueue);
          }

          // 2. Dynamic ID Mapping to resolve foreign key relationships across sequential replays (Zero P2003 FK errors)
          const idMap = new Map<string, string>();
          const now = Date.now();

          // Process compacted queue in sequential order
          for (const req of compactedQueue) {
            if (myFlushSeq !== activeFlushSeq || getAuthEpoch() !== startAuthEpoch) {
              break;
            }
            // Skip if another tab or concurrent action already dequeued this item
            if (!useOfflineStore.getState().queue.some((q) => q.id === req.id)) {
              continue;
            }
            // Refresh cross-tab lock lease during long sequential flushes
            tryAcquireCrossTabFlushLock();
            // Respect exponential backoff on previously failed 500s/timeouts without letting later dependent mutations overtake
            if (req.lastAttempt && (req.retryCount || 0) > 0) {
              const backoffMs = Math.min(30000, Math.pow(2, req.retryCount || 1) * 2000);
              if (now - req.lastAttempt < backoffMs) {
                break;
              }
            }
            try {
              let resolvedUrl = req.url;
              let resolvedData = req.data;
              // Prevent accidental /api/api double prefix if URL already has /api
              if (resolvedUrl.startsWith("/api/")) {
                resolvedUrl = resolvedUrl.replace(/^\/api/, "");
              }

              // Substitute any known temporary IDs in URL and payload
              if (idMap.size > 0) {
                for (const [tempId, realId] of idMap.entries()) {
                  if (resolvedUrl.includes(tempId)) {
                    resolvedUrl = resolvedUrl.split(tempId).join(realId);
                  }
                }

                if (resolvedData) {
                  try {
                    let dataStr = JSON.stringify(resolvedData);
                    let changed = false;
                    for (const [tempId, realId] of idMap.entries()) {
                      if (dataStr.includes(tempId)) {
                        dataStr = dataStr.split(tempId).join(realId);
                        changed = true;
                      }
                    }
                    if (changed) {
                      resolvedData = JSON.parse(dataStr);
                    }
                  } catch (e) {
                    console.warn(
                      "[offlineStore] Failed to replace temp IDs in payload:",
                      e,
                    );
                  }
                }
              }
              console.log(
                `%c[Replaying #${successCount + 1}] %c${req.method.toUpperCase()} %c${resolvedUrl}`,
                "color: #a855f7; font-weight: bold;",
                "color: #38bdf8; font-weight: bold;",
                "color: #e2e8f0;",
                { payload: resolvedData, tempId: req.tempId },
              );

              const sanitizedHeaders: Record<string, any> = { ...(req.headers || {}) };
              delete sanitizedHeaders.Authorization;
              delete sanitizedHeaders.authorization;

              const res = await api.request({
                method: req.method,
                url: resolvedUrl,
                data: resolvedData,
                timeout: 8000,
                headers: {
                  ...sanitizedHeaders,
                  "X-Offline-Retry": "true",
                  "X-Idempotency-Key": req.id,
                },
              });

              console.log(
                `%c[Accepted] ✅ Server synced %c${req.method.toUpperCase()} ${resolvedUrl}`,
                "color: #22c55e; font-weight: bold;",
                "color: #94a3b8;",
              );

              dequeue(req.id);
              successCount++;

              const summary = req.data?.status
                ? `Status: ${req.data.status}${req.data.date ? ` • ${req.data.date}` : ""}`
                : resolvedUrl;

              syncedItems.push({
                id: req.id,
                method: req.method.toUpperCase(),
                url: resolvedUrl,
                summary,
              });

              // Harvest created real ID (e.g. CUID from Prisma across wrapped or array responses)
              const resData = res.data;
              const realId =
                resData?.id ||
                resData?._id ||
                resData?.semester?.id ||
                resData?.subject?.id ||
                resData?.assignment?.id ||
                resData?.slot?.id ||
                resData?.override?.id ||
                resData?.extraClass?.id ||
                (Array.isArray(resData?.events) && resData.events[0]?.id) ||
                resData?.data?.id;

              const harvestedPairs: Array<[string, string]> = [];
              if (realId && typeof realId === "string") {
                if (req.tempId && req.tempId !== realId) {
                  idMap.set(req.tempId, realId);
                  harvestedPairs.push([req.tempId, realId]);
                }
                if (req.data?.tempId && req.data.tempId !== realId) {
                  idMap.set(req.data.tempId, realId);
                  harvestedPairs.push([req.data.tempId, realId]);
                }
                if (
                  req.data?.id &&
                  typeof req.data.id === "string" &&
                  /^temp[-_]/.test(req.data.id) &&
                  req.data.id !== realId
                ) {
                  idMap.set(req.data.id, realId);
                  harvestedPairs.push([req.data.id, realId]);
                }
              }
              if (
                Array.isArray(req.data?.clientTempIds) &&
                Array.isArray(resData?.events)
              ) {
                req.data.clientTempIds.forEach((cid: any, idx: number) => {
                  const evId = resData.events[idx]?.id;
                  if (typeof cid === "string" && typeof evId === "string" && cid !== evId) {
                    idMap.set(cid, evId);
                    harvestedPairs.push([cid, evId]);
                  }
                });
              }

              // Persist tempId -> realId substitutions into remaining queued items so mid-batch failures never orphan dependents
              if (harvestedPairs.length > 0) {
                set((state) => {
                  const nextQueue = state.queue.map((item) => {
                    let nextUrl = item.url;
                    let nextData = item.data;
                    let nextTempId = item.tempId;
                    let mutated = false;
                    for (const [tId, rId] of harvestedPairs) {
                      if (nextUrl.includes(tId)) {
                        nextUrl = nextUrl.split(tId).join(rId);
                        mutated = true;
                      }
                      if (nextTempId === tId) {
                        nextTempId = rId;
                        mutated = true;
                      }
                    }
                    if (nextData) {
                      try {
                        let s = JSON.stringify(nextData);
                        let dataChanged = false;
                        for (const [tId, rId] of harvestedPairs) {
                          if (s.includes(tId)) {
                            s = s.split(tId).join(rId);
                            dataChanged = true;
                          }
                        }
                        if (dataChanged) {
                          nextData = JSON.parse(s);
                          mutated = true;
                        }
                      } catch {}
                    }
                    return mutated
                      ? { ...item, url: nextUrl, data: nextData, tempId: nextTempId }
                      : item;
                  });
                  broadcastQueueUpdate(nextQueue);
                  return { queue: nextQueue };
                });
              }
            } catch (err: any) {
              const status = err.response?.status;
              const isDelete = req.method?.toLowerCase() === "delete";

              // 1. Detect if the server is offline, down, or unreachable
              const isServerUnavailable =
                !err.response ||
                err.code === "ECONNABORTED" ||
                err.code === "ERR_NETWORK" ||
                err.message === "Network Error" ||
                (err.message && err.message.toLowerCase().includes("timeout")) ||
                status === 502 ||
                status === 503 ||
                status === 504 ||
                status === 0;

              if (isServerUnavailable) {
                console.warn(
                  `%c[Server Offline] ⏸️ Sync paused at ${req.method.toUpperCase()} ${req.url} (Server unreachable: ${status || err.code || "No response"}). Queue preserved safely.`,
                  "background: #ea580c; color: #ffffff; font-weight: bold; padding: 3px 6px; border-radius: 3px;",
                  err?.message || err,
                );
                // Pause replay immediately, NEVER drop, NEVER increment conflictCount
                console.groupEnd();
                break;
              }

              // 2. Only drop if the active server explicitly rejected with a 4xx client error (400, 403, 404, 409)
              const isClientError =
                status && status >= 400 && status < 500 && status !== 429 && status !== 401;
              const isAlreadyGone = status === 404 && isDelete;

              if (isClientError || isAlreadyGone) {
                dequeue(req.id);
                if (!isAlreadyGone) {
                  conflictCount++;
                }
              } else if (status === 401) {
                // Auth expired - pause queue and let silent refresh or user login handle it
                console.warn("[offlineStore] 401 Unauthorized encountered during replay. Pausing queue.");
                console.groupEnd();
                break;
              } else {
                // 3. Persistent 500 internal server error on an active backend
                const nextRetry = (req.retryCount || 0) + 1;
                if (nextRetry >= 10) {
                  console.warn(
                    `%c[Unblocking Queue] ⚠️ Dropping mutation after ${nextRetry} consecutive 500 crashes: ${req.method.toUpperCase()} ${req.url}`,
                    "background: #dc2626; color: #ffffff; font-weight: bold; padding: 3px 6px; border-radius: 3px;",
                    err?.message || err,
                  );
                  dequeue(req.id);
                  conflictCount++;
                } else {
                  set((state) => {
                    const nextQ = state.queue.map((q) =>
                      q.id === req.id
                        ? { ...q, retryCount: nextRetry, lastAttempt: Date.now() }
                        : q,
                    );
                    broadcastQueueUpdate(nextQ);
                    return { queue: nextQ };
                  });
                  console.groupEnd();
                  break;
                }
              }
            }
          }

          if (conflictCount > 0) {
            try {
              const { triggerDynamicHUD } = await import(
                "../components/ui/dynamic-island-hud"
              );
              triggerDynamicHUD({
                type: "trash",
                title: "Sync Conflict",
                subtitle: `${conflictCount} offline action(s) rejected and rolled back.`,
                durationMs: 5000,
              });
            } catch {}
          } else if (successCount > 0) {
            try {
              const { triggerDynamicHUD } = await import(
                "../components/ui/dynamic-island-hud"
              );
              triggerDynamicHUD({
                type: "success",
                title: "Offline Synced",
                subtitle: `Synced ${successCount} offline action(s) • ${syncedItems[0]?.summary || "Updated"}`,
                durationMs: 4500,
              });
            } catch {}
          }

          // Broadcast sync completion event across tabs and to local listeners
          if (syncChannel && (successCount > 0 || conflictCount > 0)) {
            syncChannel.postMessage({
              type: "SYNC_COMPLETED",
              successCount,
              conflictCount,
              syncedItems,
            });
          }

          window.dispatchEvent(
            new CustomEvent("offline-sync-completed", {
              detail: {
                successCount,
                conflictCount,
                syncedItems,
                isCrossTab: false,
              },
            }),
          );

          // If we mutated anything (success or dropped conflict) and auth session is still current, resync UI
          if ((successCount > 0 || conflictCount > 0) && getAuthEpoch() === startAuthEpoch) {
            try {
              const [{ useCacheStore }, { useAttendanceStore, invalidateInFlightStats }] = await Promise.all([
                import("./cacheStore"),
                import("./attendanceStore"),
              ]);
              invalidateInFlightStats();
              const cache = useCacheStore.getState();
              // Clear potentially stale snapshots so pages pull authoritative post-flush data
              useCacheStore.setState({
                calendar: {},
                today: {},
                timetable: null,
                archived_timetables: null,
                subjects: null,
                subjects_overview: null,
                classroom_feeds: {},
                subject_logs: {},
                all_logs: null,
                insights: null,
                mutationVersion: (cache.mutationVersion || 0) + 1,
              });
              const nowLocal = new Date();
              const todayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, "0")}-${String(nowLocal.getDate()).padStart(2, "0")}`;
              const touchedAssignments = compactedQueue.some((s) =>
                String(s.url || "").includes("/assignments"),
              );
              await Promise.allSettled([
                useAttendanceStore.getState().fetchStats(true),
                api
                  .get(`/attendance/today?date=${todayStr}`, {
                    silent: true,
                    skipToast: true,
                  } as any)
                  .then((todayRes) => {
                    if (todayRes?.data && Array.isArray(todayRes.data.agenda)) {
                      const prevToday = useCacheStore.getState().today || {};
                      useCacheStore.getState().setCache("today", {
                        ...prevToday,
                        [todayStr]: {
                          agenda: todayRes.data.agenda,
                          todayStatus: todayRes.data.todayStatus || null,
                        },
                      });
                    }
                  }),
                touchedAssignments
                  ? import("./assignmentStore").then(({ useAssignmentStore }) =>
                      useAssignmentStore.getState().fetchAssignments(),
                    )
                  : Promise.resolve(),
              ]);
            } catch (syncErr) {
              console.warn("[offlineStore] Post-flush store resync warning:", syncErr);
            }
            window.dispatchEvent(new Event("attendance-updated"));
            window.dispatchEvent(new Event("events-updated"));
            window.dispatchEvent(new Event("timetable-updated"));
            window.dispatchEvent(new Event("semester-updated"));
          }
        } finally {
          if (myFlushSeq === activeFlushSeq) {
            isFlushingMutex = false;
            releaseCrossTabFlushLock();
            clearTimeout(syncWatchdogTimer);
            set({ isSyncing: false });
          }
          try { console.groupEnd(); } catch {}
        }
      },
    }),
    {
      name: "attendx-offline-queue",
      storage: createJSONStorage(() => capacitorStorage),
       // INVARIANT: Only persist queue data. NEVER persist transient locks like isSyncing!
      partialize: (state) => ({ queue: state.queue }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.isSyncing = false;
        }
      },
    },
  ),
);
if (typeof window !== "undefined") {
  // Listen for real-time mutations from other open tabs
  if (syncChannel) {
    syncChannel.onmessage = async (event) => {
      if (
        event.data?.type === "QUEUE_UPDATED" &&
        Array.isArray(event.data.queue)
      ) {
        useOfflineStore.setState({ queue: event.data.queue });
      } else if (event.data?.type === "SYNC_COMPLETED") {
        const { successCount, conflictCount, syncedItems } = event.data;
        if (successCount > 0) {
          try {
            const { triggerDynamicHUD } = await import(
              "../components/ui/dynamic-island-hud"
            );
            triggerDynamicHUD({
              type: "success",
              title: "Offline Synced",
              subtitle: `Synced ${successCount} offline action(s) • ${syncedItems?.[0]?.summary || "Updated"}`,
              durationMs: 4500,
            });
          } catch {}
        } else if (conflictCount > 0) {
          try {
            const { triggerDynamicHUD } = await import(
              "../components/ui/dynamic-island-hud"
            );
            triggerDynamicHUD({
              type: "trash",
              title: "Sync Conflict",
              subtitle: `${conflictCount} offline action(s) rejected and rolled back.`,
              durationMs: 5000,
            });
          } catch {}
        }

        window.dispatchEvent(
          new CustomEvent("offline-sync-completed", {
            detail: {
              successCount,
              conflictCount,
              syncedItems,
              isCrossTab: true,
            },
          }),
        );

        if (successCount > 0 || conflictCount > 0) {
          window.dispatchEvent(new Event("attendance-updated"));
          window.dispatchEvent(new Event("events-updated"));
          window.dispatchEvent(new Event("timetable-updated"));
          window.dispatchEvent(new Event("semester-updated"));
        }
      }
    };
  }
  window.addEventListener("storage", (event) => {
    if (event.key === "attendx-offline-queue" && event.newValue) {
      try {
        const parsed = JSON.parse(event.newValue);
        const remoteQueue = parsed?.state?.queue;
        if (Array.isArray(remoteQueue)) {
          useOfflineStore.setState({ queue: remoteQueue });
        }
      } catch {}
    }
  });
  window.addEventListener("online", () => {
    useOfflineStore.getState().flushQueue();
  });
  window.addEventListener("focus", () => {
    useOfflineStore.getState().flushQueue();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      useOfflineStore.getState().flushQueue();
    }
  });
  // Periodic auto-sync heartbeat whenever mutations are pending
  setInterval(() => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const authSnap = useAuthStore.getState();
    if (!authSnap._hasHydrated || !authSnap.isAuthenticated) return;
    const state = useOfflineStore.getState();
    if (state.queue.length > 0 && !state.isSyncing) {
      const head = state.queue[0];
      if (head && head.lastAttempt && (head.retryCount || 0) > 0) {
        const backoffMs = Math.min(30000, Math.pow(2, head.retryCount || 1) * 2000);
        if (Date.now() - head.lastAttempt < backoffMs) {
          return;
        }
      }
      state.flushQueue();
    }
  }, 5000);
}
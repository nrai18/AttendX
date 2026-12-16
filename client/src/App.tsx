import React from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom";
import { useSilentRefresh } from "./hooks/useSilentRefresh";
import { useBackgroundSync } from "./hooks/useBackgroundSync";
import { useTheme } from "./hooks/useTheme";
import { useAuthStore, isUserAuthenticated } from "./stores/authStore";
import { useThemeStore } from "./stores/themeStore";
import { useCacheStore } from "./stores/cacheStore";
import { AppShell } from "./components/layout/AppShell";
import { LoginPage } from "./pages/auth/LoginPage";
import { SignupPage } from "./pages/auth/SignupPage";
import { NotificationService } from "./services/NotificationService";
import { NativeVoiceService } from "./services/NativeVoiceService";
import { WidgetBridgeService } from "./services/WidgetBridgeService";
import { useAttendanceStore } from "./stores/attendanceStore";
import { useOfflineStore } from "./stores/offlineStore";
import { SubjectsPage } from "./pages/subjects/SubjectsPage";
import { SubjectDetailPage } from "./pages/subjects/SubjectDetailPage";
import { TimetablePage } from "./pages/timetable/TimetablePage";
import { TodayPage } from "./pages/attendance/TodayPage";
import { CalendarPage } from "./pages/attendance/CalendarPage";
import { SemesterHubPage } from "./pages/semester/SemesterHubPage";
import { ClassroomsPage } from "./pages/social/ClassroomsPage";
import { ClassroomFeedPage } from "./pages/social/ClassroomFeedPage";
import { FaqPage } from "./pages/settings/FaqPage";
import { Loader2 } from "lucide-react";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { DynamicIslandHUD } from "./components/ui/dynamic-island-hud";
import { ShockwaveCelebrationOverlay } from "./components/ui/shockwave-celebration";
import { NativeUpdateSheet } from "./components/updates/NativeUpdateSheet";
import { useNativeUpdates } from "./hooks/useNativeUpdates";
import { isVersionNewer } from "./services/updater/githubUpdater";
import { nativeUpdater } from "./services/updater/nativeUpdater";
import { OfflineLabPage } from "./pages/dev/OfflineLabPage";
import { AdminConsolePage } from "./pages/admin/AdminConsolePage";
import { SemesterWrapPage } from "./pages/wrap/SemesterWrapPage";
import { WhatsNewPage } from "./pages/updates/WhatsNewPage";
import { AppBannerOverlay } from "./components/banners/AppBannerOverlay";
import { ProfileCompletionPrompt } from "./components/profile/ProfileCompletionPrompt";
import { AppTourOverlay } from "./components/tour/AppTourOverlay";
import { PeerSyncTimerPill } from "./components/sync/PeerSyncTimerPill";
import { useAppLockStore } from "./stores/appLockStore";
import { PasscodeLockOverlay } from "./components/security/PasscodeLockOverlay";
import { useOverlayQueueStore } from "./stores/overlayQueueStore";
import { PermissionService } from "./services/PermissionService";
import { PermissionPromptModal } from "./components/permissions/PermissionPromptModal";
import {
  consumePendingNativeAuthResult,
  isOAuthInProgress,
} from "./utils/nativeGoogleAuth";

// Protected Route Guard Component
const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { isAuthenticated, user, isLoading, _hasHydrated } = useAuthStore();
  const lockHydrated = useAppLockStore((s) => s._hasHydrated);
  const location = useLocation();

  if (isLoading || !_hasHydrated || !lockHydrated) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // Cold-start offline safety: allow read-only offline viewing as long as cached credentials/user state exist in native storage, regardless of token expiry
  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const hasCachedUser = Boolean(user && user.id);
  const isAuthorized = isAuthenticated || (isOffline && hasCachedUser) || isUserAuthenticated();

  if (!isAuthorized) {
    if (location.pathname !== "/") {
      try {
        sessionStorage.setItem("post_login_redirect", `${location.pathname}${location.search}${location.hash}`);
      } catch {}
    }
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

import { WebSplashScreen } from "./components/common/WebSplashScreen";
import { SettingsPage } from "./pages/settings/SettingsPage";
import { AssignmentsPage } from "./pages/assignments/AssignmentsPage";
import { ReportView } from "./pages/reports/ReportView";
import { PredictiveAttendancePage } from "./pages/attendance/PredictiveAttendancePage";
import { Toaster } from "sonner";
import { useState, useEffect, useRef } from "react";

import { LandingPage } from "./pages/marketing/LandingPage";
import { PrivacyPage } from "./pages/marketing/PrivacyPage";
import { TermsPage } from "./pages/marketing/TermsPage";
const PromoVideoPage = React.lazy(() =>
  import("./pages/promo/PromoVideoPage").then((m) => ({ default: m.PromoVideoPage }))
);

const normalizeVersionStr = (v?: string | null) =>
  String(v || "").replace(/^v/i, "").trim();

const shouldOpenPostUpdateWhatsNew = () => {
  try {
    const pending = normalizeVersionStr(localStorage.getItem("attendx_pending_whats_new"));
    const seen = normalizeVersionStr(localStorage.getItem("attendx_seen_whats_new_version"));
    const appVer = normalizeVersionStr(localStorage.getItem("app_version"));
    // Only launch What's New once running the updated build (avoid firing early if user cancelled APK installer)
    const versionMatchesInstalled = !Capacitor.isNativePlatform() || !appVer || pending === appVer;
    return Boolean(pending && pending !== seen && versionMatchesInstalled);
  } catch {
    return false;
  }
};

const RootRoute: React.FC = () => {
  const { isAuthenticated, user, isLoading, _hasHydrated } = useAuthStore();
  if (!Capacitor.isNativePlatform() && !_hasHydrated) return null; // Wait for zustand to read Capacitor Preferences
  // If native platform, we can wait too to avoid Lottie crash in LandingPage while resolving auth
  if (!_hasHydrated || isLoading) return null;

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const hasCachedUser = Boolean(user && user.id);
  const isAuthorized = isAuthenticated || (isOffline && hasCachedUser) || isUserAuthenticated();

  if (isAuthorized) {
    let target = shouldOpenPostUpdateWhatsNew() ? "/whats-new" : "/today";
    try {
      const saved = sessionStorage.getItem("post_login_redirect");
      if (saved && saved.startsWith("/")) {
        sessionStorage.removeItem("post_login_redirect");
        target = saved;
      }
    } catch {}
    return <Navigate to={target} replace />;
  }

  return <LandingPage />;
};

import { DEFAULT_APK_DOWNLOAD_URL, sanitizeDownloadUrl } from "./utils/url";

const getApkDownloadUrl = () =>
  sanitizeDownloadUrl(
    useConfigStore.getState().appDownloadLink || import.meta.env.VITE_APP_DOWNLOAD_LINK,
    DEFAULT_APK_DOWNLOAD_URL
  );

const DownloadRedirect: React.FC = () => {
  const dynamicDownloadLink = useConfigStore((state) => state.appDownloadLink);
  const downloadUrl = sanitizeDownloadUrl(
    dynamicDownloadLink || import.meta.env.VITE_APP_DOWNLOAD_LINK,
    DEFAULT_APK_DOWNLOAD_URL
  );
  useEffect(() => {
    document.title = "Download AttendX Android App | IIIT Una Attendance Companion";
    window.location.replace(downloadUrl);
  }, [downloadUrl]);
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center gap-3 p-6 text-center">
      <Loader2 className="w-7 h-7 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">Starting your AttendX APK download...</p>
      <a
        href={downloadUrl}
        className="text-xs font-semibold text-primary underline underline-offset-4"
      >
        Click here if the download does not start automatically
      </a>
    </div>
  );
};

const LAUNCH_URL_SESSION_KEY = "attendx_last_handled_launch_url";
let lastHandledLaunchUrl: string | null = (() => {
  try {
    return sessionStorage.getItem(LAUNCH_URL_SESSION_KEY);
  } catch {
    return null;
  }
})();

const markLaunchUrlHandled = (url: string) => {
  lastHandledLaunchUrl = url;
  try {
    sessionStorage.setItem(LAUNCH_URL_SESSION_KEY, url);
  } catch {}
};

const DeepLinkHandler: React.FC = () => {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const routeIncomingUrl = (rawUrl?: string | null) => {
      if (!rawUrl) return;
      try {
        const parsed = new URL(rawUrl);
        const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
        if (pathname === "/download") {
          window.open(getApkDownloadUrl(), "_system");
          return;
        }
        if (pathname !== "/") {
          let targetRoute = `${pathname}${parsed.search}${parsed.hash}`;

          // If opening a classroom invite link (?join=CODE) and the user already belongs to
          // that classroom in cache, route straight to /classrooms/:id (and no-op if already there)
          // to avoid opening/reopening loops through /classrooms?join=CODE.
          if (pathname === "/classrooms") {
            const joinCode = parsed.searchParams.get("join")?.trim().toUpperCase().slice(0, 6);
            if (joinCode) {
              const cachedClassrooms = useCacheStore.getState().classrooms;
              if (Array.isArray(cachedClassrooms)) {
                const existing = cachedClassrooms.find(
                  (c: any) => !c?.isDeleted && String(c?.joinCode || "").toUpperCase() === joinCode
                );
                if (existing?.id) {
                  targetRoute = `/classrooms/${existing.id}`;
                }
              }
            }
          }

          const currentRoute = `${window.location.pathname.replace(/\/+$/, "") || "/"}${window.location.search}${window.location.hash}`;
          if (currentRoute === targetRoute) {
            return;
          }
          navigateRef.current(targetRoute, { replace: true });
        }
      } catch (e) {
        console.error("Failed to parse deep link URL:", rawUrl, e);
      }
    };

    CapacitorApp.getLaunchUrl()
      .then((launchUrl) => {
        if (launchUrl?.url && launchUrl.url !== lastHandledLaunchUrl) {
          markLaunchUrlHandled(launchUrl.url);
          routeIncomingUrl(launchUrl.url);
        }
      })
      .catch(() => {});

    const listenerPromise = CapacitorApp.addListener("appUrlOpen", (event) => {
      if (event?.url) {
        markLaunchUrlHandled(event.url);
      }
      routeIncomingUrl(event.url);
    });

    return () => {
      listenerPromise.then((handle) => handle.remove()).catch(() => {});
    };
  }, []);

  return null;
};

const PostUpdateWhatsNewRedirect: React.FC = () => {
  const { isAuthenticated, user, _hasHydrated } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onReady = () => setTick((t) => t + 1);
    window.addEventListener("attendx-whats-new-ready", onReady);
    return () => window.removeEventListener("attendx-whats-new-ready", onReady);
  }, []);

  useEffect(() => {
    const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
    const isAuthorized = isAuthenticated || (isOffline && Boolean(user?.id)) || isUserAuthenticated();
    if (!isAuthorized || !_hasHydrated) return;
    try {
      if (sessionStorage.getItem("pending_push_route")) return;
      if (shouldOpenPostUpdateWhatsNew() && location.pathname !== "/whats-new") {
        navigate("/whats-new", { replace: true });
      }
    } catch {}
  }, [isAuthenticated, user, _hasHydrated, location.pathname, navigate, tick]);

  return null;
};

const NotificationRouteHandler: React.FC = () => {
  const { isAuthenticated, user, _hasHydrated } = useAuthStore();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
    const isAuthorized = isAuthenticated || (isOffline && Boolean(user?.id)) || isUserAuthenticated();
    if (!_hasHydrated || !isAuthorized) return;

    const flushPendingRoute = (explicitRoute?: string) => {
      try {
        const route = explicitRoute || sessionStorage.getItem("pending_push_route");
        if (route && route.startsWith("/")) {
          sessionStorage.removeItem("pending_push_route");
          const cur = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          if (cur !== route) {
            navigateRef.current(route);
          }
        }
      } catch {}
    };

    flushPendingRoute();
    const onPushRoute = (e: any) => {
      if (e?.detail) flushPendingRoute(String(e.detail));
    };
    window.addEventListener("push_route", onPushRoute);
    return () => window.removeEventListener("push_route", onPushRoute);
  }, [isAuthenticated, user, _hasHydrated]);

  return null;
};

import { App as CapacitorApp } from "@capacitor/app";
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { Capacitor } from "@capacitor/core";

import { NotFoundPage } from "./pages/NotFoundPage";
import { HardwareBackButtonHandler } from "./components/common/HardwareBackButtonHandler";
import { api } from "./lib/api";
import { useConfigStore } from "./stores/configStore";

export function App() {
  useSilentRefresh();
  useBackgroundSync();
  useTheme();
  const theme = useThemeStore((state) => state.theme);
    const {
      updateInfo,
      phase,
      progress,
      errorMessage,
      isSheetOpen,
      isForced: isForcedUpdate,
      hasCheckedInitial,
      startDownload,
      cancelDownload,
      triggerInstall,
      snooze,
      dismiss,
    } = useNativeUpdates();

  const previewMode =
    typeof window !== "undefined" &&
    (import.meta.env.DEV || window.location.hostname === "localhost")
      ? new URLSearchParams(window.location.search).get("previewUpdate")
      : null;
  const isLocalPreview = previewMode !== null;
  const previewForced = isLocalPreview && previewMode === "forced";
  const effectiveForced = isForcedUpdate || previewForced;

  // We want the Lottie splash screen to play on mobile devices (web and native)
  // Only show it once per day, and bypass it for direct public deep-links or notification launches
  const [splashFinished, setSplashFinished] = useState(() => {
    const path = window.location.pathname.replace(/\/+$/, "");
    if (
      path === "/privacy" ||
      path === "/terms" ||
      path === "/download" ||
      path === "/forgot-password" ||
      path === "/reset-password" ||
      path.startsWith("/classrooms/") ||
      path === "/wrap" ||
      path === "/replay" ||
      path === "/whats-new"
    ) {
      return true;
    }
    try {
      const qs = new URLSearchParams(window.location.search);
      if (qs.has("join") || qs.has("promptSemesterTransition") || sessionStorage.getItem("pending_push_route")) {
        return true;
      }
    } catch {}
    const lastSplashDate = localStorage.getItem("last_splash_date");
    const today = new Date().toDateString();
    return lastSplashDate === today;
  });

  const handleSplashComplete = () => {
    localStorage.setItem("last_splash_date", new Date().toDateString());
    setSplashFinished(true);
  };

  useEffect(() => {
    const onPushSkipSplash = () => {
      localStorage.setItem("last_splash_date", new Date().toDateString());
      setSplashFinished(true);
    };
    window.addEventListener("push_route", onPushSkipSplash);
    return () => window.removeEventListener("push_route", onPushSkipSplash);
  }, []);

  useEffect(() => {
    const initServices = async () => {
      // Launch fast path FIRST before any network requests so notification taps & share links route in <15ms
      if (Capacitor.isNativePlatform()) {
        try {
          const { consumePendingLaunchRoute } = await import("./lib/ringer");
          let pendingRoute = await consumePendingLaunchRoute();
          if (!pendingRoute) {
            const launchUrlRes = await CapacitorApp.getLaunchUrl().catch(() => null);
            if (launchUrlRes?.url && launchUrlRes.url !== lastHandledLaunchUrl) {
              try {
                const parsed = new URL(launchUrlRes.url);
                const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
                if (pathname !== "/" && pathname !== "/download") {
                  pendingRoute = `${pathname}${parsed.search}${parsed.hash}`;
                  if (pathname === "/classrooms") {
                    const joinCode = parsed.searchParams.get("join")?.trim().toUpperCase().slice(0, 6);
                    if (joinCode) {
                      const cachedClassrooms = useCacheStore.getState().classrooms;
                      if (Array.isArray(cachedClassrooms)) {
                        const existing = cachedClassrooms.find(
                          (c: any) => !c?.isDeleted && String(c?.joinCode || "").toUpperCase() === joinCode
                        );
                        if (existing?.id) {
                          pendingRoute = `/classrooms/${existing.id}`;
                        }
                      }
                    }
                  }
                  markLaunchUrlHandled(launchUrlRes.url);
                }
              } catch {}
            }
          }
          if (pendingRoute && pendingRoute.startsWith("/")) {
            try {
              sessionStorage.setItem("pending_push_route", pendingRoute);
            } catch {}
            localStorage.setItem("last_splash_date", new Date().toDateString());
            setSplashFinished(true);
            window.dispatchEvent(new CustomEvent("push_route", { detail: pendingRoute }));
          }
        } catch {}
        NotificationService.init().catch((e) =>
          console.error("Failed to init NotificationService", e)
        );
      }

      if (Capacitor.isNativePlatform()) {
        try { await CapacitorUpdater.notifyAppReady(); } catch (e) {}
        try {
          const [info, currentBundle] = await Promise.all([
            CapacitorApp.getInfo(),
            CapacitorUpdater.current().catch(() => null),
          ]);
          const nativeVersion = normalizeVersionStr(info.version);
          const localVer = normalizeVersionStr(localStorage.getItem("app_version") || "0.0.0") || "0.0.0";
          const pendingWhatsNew = normalizeVersionStr(localStorage.getItem("attendx_pending_whats_new"));
          const seenWhatsNew = normalizeVersionStr(localStorage.getItem("attendx_seen_whats_new_version"));
          const isUpgraded = localVer !== "0.0.0" && isVersionNewer(nativeVersion, localVer);
          if (isUpgraded) {
            localStorage.setItem("attendx_pending_whats_new", nativeVersion);
          }
          if (localVer !== nativeVersion && nativeVersion) {
            localStorage.setItem("app_version", nativeVersion);
          }

          // Only reset CapacitorUpdater if an actual stale custom bundle is active (never reload when already on "builtin" APK assets!)
          const activeBundleId = (currentBundle as any)?.bundle?.id;
          const isStaleCustomBundle = Boolean(activeBundleId && activeBundleId !== "builtin");
          if (isStaleCustomBundle) {
            try {
              await CapacitorUpdater.reset();
            } catch (e) {
              console.error("CapacitorUpdater reset failed:", e);
              window.location.reload();
            }
            return;
          }

          if (
            (isUpgraded || (pendingWhatsNew && pendingWhatsNew === nativeVersion)) &&
            seenWhatsNew !== nativeVersion
          ) {
            localStorage.setItem("last_splash_date", new Date().toDateString());
            setSplashFinished(true);
            window.dispatchEvent(new CustomEvent("attendx-whats-new-ready"));
          }
        } catch (e) {}
      }
      try { await useConfigStore.getState().fetchConfig(); } catch (e) {}
      try {
        if (!Capacitor.isNativePlatform()) {
          try {
            await NotificationService.init();
          } catch (e) {
            console.error("Failed to init NotificationService", e);
          }
        }

        try {
          await NotificationService.scheduleAllProactiveNotifications();
        } catch (e) {
          console.error("Failed to schedule proactive notifications on launch", e);
        }

        // Instant Copilot Warmup ping only when authenticated with an active token
        const authSnapshot = useAuthStore.getState();
        if (authSnapshot.isAuthenticated && authSnapshot.accessToken) {
          api.post("/ai/chat", { text: "ping", warmup: true }, { silent: true, skipToast: true }).catch(() => {
            // Silent catch if offline or server waking up
          });
        }

        // Silent ping to ML server to wake it up on boot (Render Free Tier)
        const mlUrl = useConfigStore.getState().mlApiUrl || import.meta.env.VITE_ML_API_URL || 'https://attendx-ml-server.onrender.com';
        if (mlUrl) {
          fetch(`${mlUrl}/health`).catch(() => {
            // We expect this to fail or timeout if it's asleep, 
            // but the HTTP request alone is enough to wake the Render instance!
          });
          // Also ping the base url just in case /health doesn't exist
          fetch(`${mlUrl}/`).catch(() => {});
        }
      } catch (e) {
        console.error("Unexpected error in initServices", e);
      }
    };
    initServices();
  }, []);

  const { isAuthenticated, _hasHydrated: hydrated } = useAuthStore();

  const versionGateCleared = Boolean(
    splashFinished &&
      hydrated &&
      hasCheckedInitial &&
      !effectiveForced &&
      !isSheetOpen &&
      !isLocalPreview,
  );

  useEffect(() => {
    const queue = useOverlayQueueStore.getState();
    queue.setVersionGateCleared(versionGateCleared);
    if (effectiveForced) {
      queue.claimOverlay("forced_update");
    } else {
      queue.releaseOverlay("forced_update");
    }
  }, [versionGateCleared, effectiveForced]);
  useEffect(() => {
    if (isAuthenticated && hydrated) {
      NotificationService.syncFcmToken();
      NotificationService.scheduleAllProactiveNotifications().catch(console.error);
    }
  }, [isAuthenticated, hydrated]);

  // Global listeners to automatically re-schedule notifications when timetable, events, subjects, or semester update
  useEffect(() => {
    const handleReSchedule = () => {
      NotificationService.scheduleAllProactiveNotifications(true).catch(() => {});
    };
    window.addEventListener("timetable-updated", handleReSchedule);
    window.addEventListener("events-updated", handleReSchedule);
    window.addEventListener("semester-transitioned", handleReSchedule);
    window.addEventListener("semester-updated", handleReSchedule);
    window.addEventListener("subject-updated", handleReSchedule);
    return () => {
      window.removeEventListener("timetable-updated", handleReSchedule);
      window.removeEventListener("events-updated", handleReSchedule);
      window.removeEventListener("semester-transitioned", handleReSchedule);
      window.removeEventListener("semester-updated", handleReSchedule);
      window.removeEventListener("subject-updated", handleReSchedule);
    };
  }, []);

  // Global listener to sync Android Home Screen Widgets whenever attendance, timetable, or semester updates
  useEffect(() => {
    const syncWidgets = () => {
      const state = useAttendanceStore.getState();
      const cache = useCacheStore.getState();
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const todayCache = cache.today?.[todayStr];
      const weeklySlots = cache.timetable?.slots || [];

      let agenda = todayCache?.agenda || [];
      if (agenda.length === 0) {
        const eventsList: any[] =
          state.events?.length > 0 ? state.events : (cache.semester?.events || []);
        const isOffToday = Boolean(
          todayCache?.todayStatus?.isHoliday || todayCache?.todayStatus?.isExam,
        );
        const semEndIso = cache.semester?.activeSemester?.endDate
          ? String(cache.semester.activeSemester.endDate).slice(0, 10)
          : '';
        let ltdIso = '';
        for (const ev of eventsList) {
          if (
            /last\s*(teaching|working)\s*day|last\s*day\s*of\s*(?:teaching|classes)/i.test(
              String(ev?.title || ''),
            )
          ) {
            const d = String(ev?.endDate || ev?.date || '').slice(0, 10);
            if (d && (!ltdIso || d > ltdIso)) ltdIso = d;
          }
        }
        const isPastTeaching =
          (ltdIso && todayStr > ltdIso) || (semEndIso && todayStr > semEndIso);

        if (!isOffToday && !isPastTeaching) {
          const jsDay = today.getDay();
          const dbDay = jsDay === 0 ? 6 : jsDay - 1;
          const todaySlots = weeklySlots
            .filter((s: any) => s.dayOfWeek === dbDay && !s.validUntil)
            .sort((a: any, b: any) => (a.startTime || '').localeCompare(b.startTime || ''));

          if (todaySlots.length > 0) {
            agenda = todaySlots.map((s: any, idx: number) => ({
              id: s.id || `slot_${idx}`,
              subjectId: s.subjectId,
              subject: s.subject || state.subjects.find(sub => sub.id === s.subjectId || sub.subjectId === s.subjectId) || { id: s.subjectId, name: s.subjectName || "Scheduled Class" },
              startTime: s.startTime,
              endTime: s.endTime,
              room: s.room,
              type: "slot",
              status: null,
            }));
          }
        }
      }

      WidgetBridgeService.syncFromAppState({
        agenda,
        overallPercentage: state.overallPercentage,
        subjects: state.subjects,
        todayStatus: todayCache?.todayStatus,
        weeklySlots,
      });
    };

    let isReconcilingWidgets = false;
    let needsAnotherReconcile = false;

    const reconcileAndSync = async () => {
      if (isReconcilingWidgets) {
        needsAnotherReconcile = true;
        return;
      }
      isReconcilingWidgets = true;
      try {
        do {
          needsAnotherReconcile = false;
          try {
            if (typeof navigator !== "undefined" && navigator.onLine) {
              const hasQueuedExtra = useOfflineStore
                .getState()
                .queue.some((q) => q.url?.includes("/timetable/extra-class"));
              if (hasQueuedExtra) {
                await useOfflineStore.getState().flushQueue();
              }
            }
          } catch (e) {
            console.warn("Failed to flush pre-widget queue", e);
          }
          try {
            const mutations = await WidgetBridgeService.reconcilePendingWidgetMutations();
            if (mutations && mutations.length > 0) {
              window.dispatchEvent(new Event("attendance-updated"));
            }
          } catch (e) {
            console.warn("Failed to reconcile widget mutations", e);
          }
          try {
            await WidgetBridgeService.reconcileBufferedAnnouncements();
          } catch (e) {
            console.warn("Failed to reconcile buffered announcements", e);
          }
          syncWidgets();
        } while (needsAnotherReconcile);
      } finally {
        isReconcilingWidgets = false;
      }
    };

    reconcileAndSync();

    let disposed = false;
    let appStateHandle: any = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (disposed) return;
        if (isActive) {
          reconcileAndSync();
        }
      }).then((h) => {
        if (disposed) {
          h.remove().catch(() => {});
        } else {
          appStateHandle = h;
        }
      }).catch(() => {});
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        reconcileAndSync();
      }
    };

    window.addEventListener("attendance-updated", syncWidgets);
    window.addEventListener("timetable-updated", syncWidgets);
    window.addEventListener("semester-updated", syncWidgets);
    window.addEventListener("events-updated", syncWidgets);
    window.addEventListener("focus", reconcileAndSync);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      disposed = true;
      window.removeEventListener("attendance-updated", syncWidgets);
      window.removeEventListener("timetable-updated", syncWidgets);
      window.removeEventListener("semester-updated", syncWidgets);
      window.removeEventListener("events-updated", syncWidgets);
      window.removeEventListener("focus", reconcileAndSync);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (appStateHandle) appStateHandle.remove().catch(() => {});
    };
  }, []);

  // Passcode Vault background/foreground lock lifecycle (Native App Only) + live Permission refresh
  const [isPermPromptOpen, setIsPermPromptOpen] = useState(false);
  const startupPermAuditRanRef = useRef(false);
  const overlayProfileResolved = useOverlayQueueStore((s) => s.profileResolved);
  const overlayTourResolved = useOverlayQueueStore((s) => s.tourResolved);
  const overlayBannerResolved = useOverlayQueueStore((s) => s.bannerResolved);
  const activeGlobalOverlay = useOverlayQueueStore((s) => s.activeOverlay);

  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__ATTENDX_PERMISSION_OPEN__ = isPermPromptOpen;
    }
    const queue = useOverlayQueueStore.getState();
    if (isPermPromptOpen) {
      queue.claimOverlay("permission", { force: true });
    } else {
      queue.releaseOverlay("permission");
    }
    return () => {
      if (typeof window !== "undefined") {
        (window as any).__ATTENDX_PERMISSION_OPEN__ = false;
      }
      useOverlayQueueStore.getState().releaseOverlay("permission");
    };
  }, [isPermPromptOpen]);

  useEffect(() => {
    const openHandler = () => {
      if (!isOAuthInProgress()) {
        setIsPermPromptOpen(true);
      }
    };
    window.addEventListener("attendx-open-permissions-modal", openHandler);
    return () => window.removeEventListener("attendx-open-permissions-modal", openHandler);
  }, []);

  // Recover any completed OAuth session that was interrupted before navigation
  useEffect(() => {
    if (!hydrated || isAuthenticated) return;
    const pending = consumePendingNativeAuthResult();
    if (pending) {
      useAuthStore.getState().setAuth(pending.user, pending.accessToken, pending.refreshToken);
    }
  }, [hydrated, isAuthenticated]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      PermissionService.getSnapshot().catch(() => {});
      return;
    }
    if (
      !splashFinished ||
      !hydrated ||
      !isAuthenticated ||
      !hasCheckedInitial ||
      effectiveForced ||
      isSheetOpen ||
      !overlayProfileResolved ||
      !overlayTourResolved ||
      !overlayBannerResolved ||
      activeGlobalOverlay !== null ||
      startupPermAuditRanRef.current
    ) {
      return;
    }
    // Never interrupt an active OAuth login/navigation with permission prompts
    if (isOAuthInProgress()) {
      return;
    }
    const timer = setTimeout(async () => {
      const q = useOverlayQueueStore.getState();
      if (
        isOAuthInProgress() ||
        q.activeOverlay !== null ||
        !q.versionGateCleared ||
        startupPermAuditRanRef.current
      ) {
        return;
      }
      startupPermAuditRanRef.current = true;
      try {
        const { hasMissing } = await PermissionService.runStartupPermissionAudit();
        if (hasMissing && !isOAuthInProgress() && useOverlayQueueStore.getState().activeOverlay === null) {
          setIsPermPromptOpen(true);
        }
      } catch {}
    }, 900);
    return () => clearTimeout(timer);
  }, [
    splashFinished,
    hydrated,
    isAuthenticated,
    hasCheckedInitial,
    effectiveForced,
    isSheetOpen,
    overlayProfileResolved,
    overlayTourResolved,
    overlayBannerResolved,
    activeGlobalOverlay,
  ]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let lockStateHandle: any = null;
    CapacitorApp.addListener("appStateChange", ({ isActive }) => {
      if (disposed) return;
      const lockState = useAppLockStore.getState();
      if (isActive) {
        lockState.evaluateForegroundResume();
        PermissionService.getSnapshot().catch(() => {});
      } else {
        lockState.recordBackground();
      }
    }).then((h) => {
      if (disposed) {
        h.remove().catch(() => {});
      } else {
        lockStateHandle = h;
      }
    }).catch(() => {});
    const onVisibility = () => {
      const lockState = useAppLockStore.getState();
      if (document.visibilityState === "hidden") {
        lockState.recordBackground();
      } else if (document.visibilityState === "visible") {
        lockState.evaluateForegroundResume();
        PermissionService.getSnapshot().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (lockStateHandle) lockStateHandle.remove().catch(() => {});
    };
  }, []);

  return (
    <ErrorBoundary>
      <DynamicIslandHUD />
      <PasscodeLockOverlay />
      <PermissionPromptModal
        isOpen={isPermPromptOpen}
        onClose={() => setIsPermPromptOpen(false)}
      />
      <ShockwaveCelebrationOverlay />
      {!splashFinished && <WebSplashScreen onComplete={handleSplashComplete} />}
      <Toaster
        position="top-center"
        theme={theme as any}
        duration={2500}
        visibleToasts={2}
        offset={16}
        mobileOffset={{
          top: "calc(env(safe-area-inset-top, 0px) + 12px)",
          left: 16,
          right: 16,
        }}
        toastOptions={{
          className: "rounded-2xl border border-border shadow-lg px-4 py-3 leading-snug break-words",
        }}
      />
      {(() => {
        if (typeof window !== "undefined") {
          (window as any).__ATTENDX_FORCED_UPDATE__ = effectiveForced;
        }

        const previewInfo = isLocalPreview
          ? {
              tag: "v4.7.0",
              versionName: "4.7.0",
              versionCode: 470,
              installedVersionName: "4.3.0",
              installedVersionCode: 430,
              apkSizeMb: 14.2,
              apkUrl: "https://github.com/nrai18/AttendX/releases/latest/download/AttendX.apk",
              releaseNotes: "",
              changelogMarkdown:
                "### New Features\n- **Required Update Gate:** Blocks outdated builds (>= 2 versions behind) until updated.\n- **Peer Sync Animated Confirmation:** Rotating sync arrows with spring checkmark.\n- **Light & Dark Theme Polish:** Crisp high-contrast surfaces across mobile and tablet.",
              isForced: previewForced,
            }
          : null;

        return (
          <>
            {nativeUpdater.isAvailable() ? (
              <NativeUpdateSheet
                isOpen={isSheetOpen || isForcedUpdate}
                onClose={dismiss}
                updateInfo={updateInfo}
                phase={phase}
                progress={progress}
                errorMessage={errorMessage}
                onStartDownload={startDownload}
                onCancelDownload={cancelDownload}
                onInstall={triggerInstall}
                onSnooze={snooze}
                isForced={isForcedUpdate}
              />
            ) : isLocalPreview && previewInfo ? (
              <NativeUpdateSheet
                isOpen={true}
                onClose={() => {
                  if (!effectiveForced) {
                    const url = new URL(window.location.href);
                    url.searchParams.delete("previewUpdate");
                    window.history.replaceState({}, "", url.toString());
                    window.location.reload();
                  }
                }}
                updateInfo={previewInfo as any}
                phase="idle"
                progress={null}
                errorMessage={null}
                onStartDownload={() => {}}
                onInstall={() => {}}
                onSnooze={() => {}}
                isForced={effectiveForced}
              />
            ) : null}

            {splashFinished && (
              <BrowserRouter>
                <DeepLinkHandler />
                <NotificationRouteHandler />
                <PostUpdateWhatsNewRedirect />
                <HardwareBackButtonHandler />
                <ProfileCompletionPrompt disabled={!versionGateCleared} />
                <AppTourOverlay disabled={!versionGateCleared} />
                <AppBannerOverlay disabled={!versionGateCleared} />
                {!effectiveForced && <PeerSyncTimerPill />}
                <Routes>
            {/* Public Landing Page */}
            <Route path="/" element={<RootRoute />} />
            <Route path="/download" element={<DownloadRedirect />} />
            <Route
              path="/promo"
              element={
                <React.Suspense
                  fallback={
                    <div className="min-h-screen bg-background flex items-center justify-center">
                      <Loader2 className="w-7 h-7 animate-spin text-primary" />
                    </div>
                  }
                >
                  <PromoVideoPage />
                </React.Suspense>
              }
            />

            {/* Auth Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/forgot-password"
              element={<LoginPage initialForgotPassword={true} />}
            />
            <Route
              path="/reset-password"
              element={<LoginPage initialForgotPassword={true} />}
            />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/register" element={<Navigate to="/signup" replace />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/404" element={<NotFoundPage />} />

            {/* Protected App Routes */}
            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/today" element={<TodayPage />} />
              <Route
                path="/predictive"
                element={<PredictiveAttendancePage />}
              />
              <Route path="/timetable" element={<TimetablePage />} />
              <Route path="/semester" element={<SemesterHubPage />} />
              <Route path="/semester/:tab" element={<SemesterHubPage />} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/subjects" element={<SubjectsPage />} />
              <Route path="/subjects/manage" element={<SubjectsPage />} />
              <Route path="/subjects/:id" element={<SubjectDetailPage />} />
              <Route path="/classrooms" element={<ClassroomsPage />} />
              <Route path="/classrooms/:id" element={<ClassroomFeedPage />} />
              <Route path="/settings/faq" element={<FaqPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/settings/:section" element={<SettingsPage />} />
              <Route path="/admin" element={<AdminConsolePage />} />
              <Route path="/assignments" element={<AssignmentsPage />} />
              <Route path="/report" element={<ReportView />} />
              <Route path="/reports" element={<ReportView />} />
              <Route path="/wrap" element={<SemesterWrapPage />} />
              <Route path="/replay" element={<SemesterWrapPage />} />
              <Route path="/whats-new" element={<WhatsNewPage />} />
              <Route path="/offline-lab" element={<OfflineLabPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {/* Default Redirect / 404 */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
            )}
          </>
        );
      })()}
    </ErrorBoundary>
  );
}

export default App;






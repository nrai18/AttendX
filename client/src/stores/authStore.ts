import { create } from "zustand";
import { capacitorStorage } from "./capacitorStorage";
import { persist, createJSONStorage } from "zustand/middleware";
import { Preferences } from "@capacitor/preferences";
import { Capacitor } from "@capacitor/core";
import { api, clearInFlightGetRequests, resetRefreshState } from "../lib/api";

export interface User {
  id: string;
  email: string;
  name: string;
  rollNumber?: string;
  avatarUrl?: string;
  role: "student" | "cr" | "admin" | "superadmin";
  department?: string;
  batch?: string;
  autoTerminateMonths?: number | null;
  targetAttendance: number;
  theme?: "light" | "dark";
  gender?: string;
  birthday?: string;
  googleId?: string;
  hasPassword?: boolean;
  isAdminEligible?: boolean;
  onboardingDismissed?: boolean;
  hasTakenAppTour?: boolean;
  createdAt?: string;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken?: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  _hasHydrated: boolean;
  setUser: (user: User | null) => void;
  setAccessToken: (token: string | null) => void;
  setRefreshToken: (token: string | null) => void;
  setAuth: (user: User, accessToken: string, refreshToken?: string) => void;
  logout: (skipBackendCall?: boolean, options?: { redirectTo?: string }) => void;
  setLoading: (loading: boolean) => void;
  setHasHydrated: (h: boolean) => void;
}



let authEpoch = 0;
export const getAuthEpoch = () => authEpoch;

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      isLoading: false,
      _hasHydrated: false,

      setUser: (user) => set({ user }),
      setAccessToken: (accessToken) => set({ accessToken }),
      setRefreshToken: (refreshToken) => set({ refreshToken }),

      setAuth: (user, accessToken, refreshToken) => {
        const prevUserId = get().user?.id;
        let persistedLastUserId: string | null = null;
        try {
          persistedLastUserId = localStorage.getItem('attendx_last_user_id');
        } catch {}
        const priorUserId = prevUserId || persistedLastUserId;
        const switchedAccount = Boolean(priorUserId && user?.id && priorUserId !== user.id);

        authEpoch += 1;
        const epochAtLogin = authEpoch;
        clearInFlightGetRequests();
        resetRefreshState();

        set(() => ({
          user,
          accessToken,
          refreshToken: refreshToken || null,
          isAuthenticated: true,
          isLoading: false,
        }));

        if (user?.id) {
          try {
            localStorage.setItem('attendx_last_user_id', user.id);
          } catch {}
        }

        if (!prevUserId || switchedAccount) {
          import('./overlayQueueStore').then(({ useOverlayQueueStore }) => useOverlayQueueStore.getState().resetQueue()).catch(() => {});
          import('./adminStore').then(({ useAdminStore }) => useAdminStore.getState().clearAdminLocal()).catch(() => {});
        }

        if (switchedAccount) {
          try {
            const stalePrefixes = [
              'attendx_wrap_',
              'attendx_dismissed_transition_',
              'attendx_dismissed_nudge_',
              'attendx_seen_banners_v1',
              'attendx_pending_banner_dismiss_v1',
            ];
            Object.keys(localStorage).forEach((k) => {
              if (
                k === 'attendx_cached_linked_devices' ||
                k === 'attendx_stored_documents_cache' ||
                stalePrefixes.some((p) => k.startsWith(p))
              ) {
                localStorage.removeItem(k);
              }
            });
            sessionStorage.removeItem('attendx_live_coords');
            sessionStorage.removeItem('attendx_settings_scroll');
          } catch {}
        }

        const cleanupPromise = switchedAccount
          ? Promise.allSettled([
              import('./adminStore').then(({ useAdminStore }) => useAdminStore.getState().clearAdminLocal()),
              import('./offlineStore').then(({ useOfflineStore }) => useOfflineStore.getState().clearQueue()),
              import('./cacheStore').then(({ useCacheStore }) => useCacheStore.getState().clearCache(false)),
              import('./attendanceStore').then(({ useAttendanceStore }) => useAttendanceStore.getState().resetAttendanceStore()),
              import('./assignmentStore').then(({ useAssignmentStore }) => useAssignmentStore.getState().resetAssignments()),
              import('../services/NotificationService').then(({ NotificationService }) => NotificationService.resetSessionState?.()),
            ])
          : Promise.resolve();

        // Sync the FCM push token acquired during app boot to this authenticated session.
        try {
          localStorage.setItem('attendx_has_logged_in_before', 'true');
          localStorage.removeItem('attendx_synced_fcm_token');
        } catch {}

        cleanupPromise.then(() => {
          if (getAuthEpoch() !== epochAtLogin) return;
          import('./attendanceStore').then(({ useAttendanceStore }) => {
            useAttendanceStore.getState().invalidateInFlightStats();
            useAttendanceStore.getState().fetchStats(true);
          }).catch(() => {});
          import('../services/NotificationService').then(({ NotificationService }) => {
            NotificationService.syncFcmToken().catch(() => {});
          }).catch(() => {});
          if (user?.id && user?.avatarUrl) {
            import('../utils/avatarCache').then(({ ensureLocalAvatarDataUrl }) => {
              ensureLocalAvatarDataUrl(user.id, user.avatarUrl).catch(() => {});
            }).catch(() => {});
          }
        });
      },

      logout: async (skipBackendCall = false, options?: { redirectTo?: string }) => {
        authEpoch += 1;
        clearInFlightGetRequests();
        resetRefreshState();
        const epochAtLogout = authEpoch;
        const wasAuthenticated = get().isAuthenticated;
        const currentRefreshToken = get().refreshToken;
        const currentAccessToken = get().accessToken;
        const currentUserId = get().user?.id;

        // Clear auth state immediately so concurrent in-flight requests or subsequent setAuth() never race with stale credentials
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
          isLoading: false,
        });

        let backendCleanupPromise: Promise<unknown> | null = null;
        if (!skipBackendCall && wasAuthenticated) {
          // Dispatch backend session & FCM token cleanup using captured headers, never touching new logins
          const cleanupHeaders = currentAccessToken
            ? { Authorization: `Bearer ${currentAccessToken}` }
            : undefined;
          backendCleanupPromise = Promise.race([
            Promise.allSettled([
              api.patch('/users/me', { fcmToken: null }, { _skipAuthRefresh: true, headers: cleanupHeaders } as any),
              api.post('/auth/logout', { refreshToken: currentRefreshToken }, { _skipAuthRefresh: true, headers: cleanupHeaders } as any),
            ]),
            new Promise((resolve) => setTimeout(resolve, 1500)),
          ]).catch(() => {});
        }

        await Promise.allSettled([
          import('./offlineStore').then(({ useOfflineStore }) => useOfflineStore.getState().clearQueue()),
          import('./cacheStore').then(({ useCacheStore }) => useCacheStore.getState().clearCache(false)),
          import('./notificationStore').then(({ useNotificationStore }) => useNotificationStore.getState().resetConfig()),
          import('./assignmentStore').then(({ useAssignmentStore }) => useAssignmentStore.getState().resetAssignments()),
          import('./appLockStore').then(({ useAppLockStore }) => useAppLockStore.getState().disablePasscode()),
          import('./tourStore').then(({ useTourStore }) => useTourStore.setState({ isEntryOpen: false, isTourActive: false, stepIndex: 0 })),
          import('./overlayQueueStore').then(({ useOverlayQueueStore }) => useOverlayQueueStore.getState().resetQueue()),
          import('./adminStore').then(({ useAdminStore }) => useAdminStore.getState().clearAdminLocal()),
          import('../utils/avatarCache').then(({ clearCachedAvatars }) => clearCachedAvatars()),
          import('../utils/nativeGoogleAuth').then(({ signOutGoogleNative }) => signOutGoogleNative()),
        ]);
        if (getAuthEpoch() !== epochAtLogout) return;

        if (wasAuthenticated) {
          import('../utils/soundEffects').then(({ SoundFX }) => SoundFX.playLogoutChimeSound()).catch(() => {});
        }
        const keysToRemove = [
          'attendx-auth',
          'attendx-app-lock',
          'attendx-attendance-cache',
          'attendx-global-cache',
          'attendx-notification-settings',
          'attendx-api-cache',
          'attendx-assignments',
          'attendx-sync-storage',
          'attendx-offline-queue',
          'onboarding_voice_mode',
          'onboarding_predictive',
          'onboarding_peer_sync',
          'onboarding_classroom',
          'onboarding_sound_effects',
          'attendx_sound_effects_configured',
          'onboarding_dismissed',
          'attendx_synced_fcm_token',
          'attendx_seen_banners_v1',
          ...(currentUserId ? [`attendx_seen_banners_v1:${currentUserId}`, `attendx_pending_banner_dismiss_v1:${currentUserId}`] : []),
          'attendx_pending_banner_dismiss_v1',
          'attendx_profile_prompt_later_at',
          'attendx_pending_mute_request',
          'attendx_cached_linked_devices',
          'attendx_stored_documents_cache',
          'attendx_auto_dnd_if_granted'
        ];
        try {
          Object.keys(localStorage).forEach((k) => {
            if (
              keysToRemove.includes(k) ||
              k.startsWith('attendx_wrap_') ||
              k.startsWith('attendx_dismissed_transition_') ||
              k.startsWith('attendx_dismissed_nudge_') ||
              k.startsWith('attendx_seen_banners_v1:') ||
              k.startsWith('attendx_pending_banner_dismiss_v1:')
            ) {
              localStorage.removeItem(k);
            }
          });
        } catch {
          keysToRemove.forEach((k) => localStorage.removeItem(k));
        }

        if (getAuthEpoch() !== epochAtLogout) return;
        await Promise.allSettled([
          ...keysToRemove.map((k) => Preferences.remove({ key: k }).catch(() => {})),
          import('./attendanceStore')
            .then(({ useAttendanceStore }) => useAttendanceStore.getState().resetAttendanceStore())
            .catch(() => {}),
        ]);
        if (getAuthEpoch() !== epochAtLogout) return;

        try {
          sessionStorage.removeItem('attendx_settings_scroll');
          sessionStorage.removeItem('attendx_live_coords');
        } catch {}
        try {
          const m = await import('../services/NotificationService');
          m.NotificationService.resetSessionState?.();
          await m.NotificationService.cancelAll();
        } catch (err) {
          console.error('Failed to cancel notifications on logout:', err);
        }

        if (backendCleanupPromise) {
          await backendCleanupPromise;
        }
        if (getAuthEpoch() !== epochAtLogout) return;
        const authRoutes = ["/login", "/signup", "/forgot-password", "/reset-password"];
        const currentPath = typeof window !== "undefined" ? window.location.pathname : "";
        if (wasAuthenticated && !authRoutes.includes(currentPath)) {
          window.location.replace(options?.redirectTo || "/");
        }
      },

      setLoading: (isLoading) => set({ isLoading }),
      setHasHydrated: (h) => set({ _hasHydrated: h }),
    }),
    {
      name: "attendx-auth",
      storage: createJSONStorage(() => capacitorStorage),
      onRehydrateStorage: () => (state) => {
        if (state) {
          // Cold-start offline safety: preserve authenticated session if user profile and credentials exist in storage
          if (state.user && (state.accessToken || state.refreshToken)) {
            state.isAuthenticated = true;
          }
          state.setHasHydrated(true);
        }
      },
    }
  )
);

export const isUserAuthenticated = (): boolean => {
  const storeState = useAuthStore.getState();
  if (storeState.isAuthenticated) return true;
  if (storeState.user && (storeState.accessToken || storeState.refreshToken)) return true;
  try {
    const raw = localStorage.getItem("attendx-auth");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed?.state?.isAuthenticated ||
        parsed?.state?.accessToken ||
        parsed?.state?.refreshToken ||
        (parsed?.state?.user && parsed?.state?.user?.id)
      ) {
        return true;
      }
    }
  } catch {}
  return false;
};



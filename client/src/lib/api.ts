import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios";
import { useAuthStore, getAuthEpoch } from "../stores/authStore";
import { useOfflineStore } from "../stores/offlineStore";
import { useCacheStore } from "../stores/cacheStore";

declare module 'axios' {
  export interface AxiosRequestConfig {
    silent?: boolean;
    skipToast?: boolean;
    skipErrorToast?: boolean;
  }
}

export const API_BASE_URL = import.meta.env.VITE_API_URL || "/api";

export interface ApiErrorLogEntry {
  timestamp: string;
  url?: string;
  method?: string;
  status?: number;
  message: string;
  responseData?: any;
}

export const recentApiErrors: ApiErrorLogEntry[] = [];
export function getRecentApiErrors(): ApiErrorLogEntry[] {
  return [...recentApiErrors];
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // Send httpOnly refresh cookies automatically
  timeout: 20000,
});

// In-flight GET request deduplication: collapses identical concurrent GET calls into 1 network roundtrip
const inFlightGetRequests = new Map<string, Promise<any>>();
export function clearInFlightGetRequests() {
  inFlightGetRequests.clear();
}

let isRefreshing = false;
let refreshEpoch = 0;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: any) => void;
  epoch: number;
}> = [];

export function resetRefreshState() {
  refreshEpoch += 1;
  isRefreshing = false;
  if (failedQueue.length > 0) {
    const err = new Error("Auth state changed during refresh");
    failedQueue.forEach((prom) => prom.reject(err));
    failedQueue = [];
  }
}

const isTransientRefreshError = (err: any) =>
  !err?.response ||
  err.response.status === 0 ||
  err.response.status >= 500 ||
  err.code === "ECONNABORTED" ||
  err.message === "Network Error" ||
  (typeof err?.message === "string" && err.message.toLowerCase().includes("timeout"));

const tryEnqueueOfflineMutation = (originalRequest: any): Promise<any> | null => {
  if (!originalRequest) return null;
  if (
    originalRequest.headers?.["X-Offline-Retry"] ||
    originalRequest.headers?.["x-offline-retry"] ||
    (typeof originalRequest.headers?.get === "function" &&
      originalRequest.headers.get("x-offline-retry"))
  ) {
    return null;
  }
  const methodLower = String(originalRequest.method || "").toLowerCase();
  if (!["post", "put", "delete", "patch"].includes(methodLower)) return null;

  let parsedData = originalRequest?.data;
  if (typeof parsedData === "string") {
    try {
      parsedData = JSON.parse(parsedData);
    } catch {}
  }
  const isFormDataPayload =
    typeof FormData !== "undefined" &&
    (originalRequest?.data instanceof FormData || parsedData instanceof FormData);
  const urlPathOnly = String(originalRequest?.url || "")
    .split("?")[0]
    .replace(/\/+$/, "");
  const methodUpper = methodLower.toUpperCase();
  const hasPasswordPayload = Boolean(
    parsedData &&
      typeof parsedData === "object" &&
      (parsedData.newPassword !== undefined ||
        parsedData.oldPassword !== undefined),
  );
  const isOnlineOnlyEndpoint =
    Boolean((originalRequest as any)?._skipAuthRefresh) ||
    isFormDataPayload ||
    hasPasswordPayload ||
    urlPathOnly.includes("/transfer/") ||
    urlPathOnly.includes("/auth/") ||
    urlPathOnly.includes("/sync/") ||
    urlPathOnly.includes("/ai/") ||
    urlPathOnly.includes("/ocr-import") ||
    urlPathOnly.includes("/import-rag") ||
    urlPathOnly.includes("/data/export") ||
    urlPathOnly.includes("/data/import") ||
    urlPathOnly.includes("/users/onboarding-status") ||
    urlPathOnly.includes("/users/sessions") ||
    urlPathOnly.includes("/users/reset-") ||
    (methodUpper === "DELETE" && urlPathOnly === "/users/me") ||
    urlPathOnly.includes("/polls") ||
    urlPathOnly.includes("/classrooms/join") ||
    urlPathOnly.includes("/classrooms/create") ||
    urlPathOnly.includes("/semesters/transition");

  if (isOnlineOnlyEndpoint) return null;

  const isUpdateOrDelete =
    methodUpper === "PUT" || methodUpper === "PATCH" || methodUpper === "DELETE";

  const ACTION_SEGMENTS = new Set([
    "activate",
    "toggle",
    "complete",
    "safe",
    "clear",
    "all",
    "leave",
    "members",
    "permissions",
    "announcements",
    "swap",
    "merge",
    "reconcile",
    "delete-batch",
    "save-wizard",
    "sync",
    "extra-class",
    "boundaries",
    "mark",
    "mark-day",
  ]);
  const STATIC_COLLECTION_SEGMENTS = new Set([
    "attendance",
    "timetable",
    "subjects",
    "assignments",
    "events",
    "classrooms",
    "semesters",
    "semester",
    "users",
  ]);
  const segments = urlPathOnly.split("/").filter(Boolean);
  const lastSegment = segments[segments.length - 1];
  const prevSegment = segments[segments.length - 2];
  let candidateSeg: string | undefined = lastSegment;
  if (candidateSeg && ACTION_SEGMENTS.has(candidateSeg)) {
    candidateSeg =
      prevSegment &&
      !ACTION_SEGMENTS.has(prevSegment) &&
      !STATIC_COLLECTION_SEGMENTS.has(prevSegment)
        ? prevSegment
        : undefined;
  }
  if (candidateSeg && STATIC_COLLECTION_SEGMENTS.has(candidateSeg)) {
    candidateSeg = undefined;
  }

  let existingId = parsedData?.id || parsedData?.tempId;
  if (!existingId && candidateSeg) {
    if (
      (candidateSeg !== "mark" &&
        candidateSeg !== "mark-day" &&
        !isNaN(Number(candidateSeg))) ||
      candidateSeg.length > 5
    ) {
      existingId = candidateSeg;
    }
  }

  const isActionOnExistingEntity =
    methodUpper === "POST" &&
    Boolean(lastSegment && ACTION_SEGMENTS.has(lastSegment)) &&
    !["extra-class", "announcements", "save-wizard"].includes(lastSegment || "");

  let tempId: string;
  if ((isUpdateOrDelete || isActionOnExistingEntity) && existingId) {
    tempId = String(existingId);
  } else {
    tempId =
      parsedData?.tempId ||
      (typeof existingId === "string" && /^temp[-_]/.test(existingId)
        ? existingId
        : `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  }

  useOfflineStore.getState().enqueue({
    method: originalRequest.method,
    url: originalRequest.url,
    data: parsedData,
    headers: originalRequest.headers,
    tempId,
  });

  const payloadData =
    typeof parsedData === "object" &&
    parsedData &&
    !(parsedData instanceof FormData)
      ? parsedData
      : {};
  return Promise.resolve({
    data: {
      ...payloadData,
      id:
        (isUpdateOrDelete || isActionOnExistingEntity) && existingId
          ? existingId
          : tempId,
      _queued: true,
    },
  });
};
const originalGet = api.get.bind(api);
(api as any).get = function <T = any, R = AxiosResponse<T>, D = any>(url: string, config?: AxiosRequestConfig<D>): Promise<R> {
  if (config?.responseType === 'blob') {
    return originalGet(url, config) as Promise<R>;
  }
  const paramsCopy = { ...(config?.params || {}) };
  delete paramsCopy._t;
  delete paramsCopy.t;
  delete paramsCopy._locSync;
  const paramKey = Object.keys(paramsCopy).sort().map(k => `${k}=${String(paramsCopy[k])}`).join('&');
  const latHdr = (config?.headers as any)?.['x-attendx-lat'] || '';
  const lonHdr = (config?.headers as any)?.['x-attendx-lon'] || '';
  const coordKey = latHdr || lonHdr ? `@${latHdr},${lonHdr}` : '';
  const cacheKey = `${getAuthEpoch()}:${url}?${paramKey}${coordKey}`;

  const callerSignal = config?.signal;

  let basePromise: Promise<R>;
  if (inFlightGetRequests.has(cacheKey)) {
    basePromise = inFlightGetRequests.get(cacheKey)!;
  } else {
    // Shared network request without single-caller signal so concurrent listeners share the promise
    const sharedConfig = { ...config };
    delete sharedConfig.signal;
    basePromise = (originalGet(url, sharedConfig) as Promise<R>)
      .finally(() => {
        inFlightGetRequests.delete(cacheKey);
      });
    inFlightGetRequests.set(cacheKey, basePromise);
  }

  const signal = callerSignal as AbortSignal | undefined;
  if (!signal) {
    return basePromise;
  }

  if (signal.aborted) {
    return Promise.reject(new axios.CanceledError('canceled'));
  }

  return new Promise<R>((resolve, reject) => {
    const onAbort = () => {
      if (typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort);
      }
      reject(new axios.CanceledError('canceled'));
    };
    if (typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort);
    }
    basePromise.then(
      (res) => {
        if (typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
        resolve(res);
      },
      (err) => {
        if (typeof signal.removeEventListener === 'function') {
          signal.removeEventListener('abort', onAbort);
        }
        reject(err);
      }
    );
  });
};


// Helper to check token expiration
const isTokenExpired = (token: string) => {
  if (!token) return true;
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      window.atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const payload = JSON.parse(jsonPayload);
    // 10 second buffer
    return payload.exp * 1000 < Date.now() + 10000;
  } catch (e) {
    return true;
  }
};


import { Capacitor } from "@capacitor/core";
import { Device } from "@capacitor/device";
import { App } from "@capacitor/app";

let cachedHardwareInfo = "";
let cachedAppVersion = "";
let cachedRealHostOS = "";

export function detectRealHostOS(): string {
  if (cachedRealHostOS) return cachedRealHostOS;
  try {
    if (Capacitor.isNativePlatform()) {
      const p = Capacitor.getPlatform();
      cachedRealHostOS = p === "ios" ? "iOS" : "Android";
      return cachedRealHostOS;
    }
    const ua = typeof navigator !== "undefined" ? (navigator.userAgent || "") : "";
    const navPlat = typeof navigator !== "undefined" ? (navigator.platform || "") : "";
    const touchPoints = typeof navigator !== "undefined" ? (navigator.maxTouchPoints || 0) : 0;

    // Detect iOS / iPadOS (including CriOS / FxiOS / EdgiOS & iPadOS desktop-mode MacIntel+touch) BEFORE macOS WebGL check
    if (
      /CriOS|FxiOS|EdgiOS|OPiOS|iPhone|iPad|iPod/i.test(ua) ||
      (/Mac/i.test(navPlat) && touchPoints > 1)
    ) {
      cachedRealHostOS = "iOS";
      return cachedRealHostOS;
    }
    if (/Android/i.test(ua)) {
      cachedRealHostOS = "Android";
      return cachedRealHostOS;
    }
    if (/Win/i.test(navPlat)) {
      cachedRealHostOS = "Windows";
      return cachedRealHostOS;
    }
    if (/Mac/i.test(navPlat)) {
      cachedRealHostOS = "macOS";
      return cachedRealHostOS;
    }
    if (typeof document !== "undefined") {
      const canvas = document.createElement("canvas");
      const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as any;
      if (gl) {
        const dbg = gl.getExtension("WEBGL_debug_renderer_info");
        const renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || "");
        if (/Direct3D|D3D11|D3D9|Microsoft Basic Render/i.test(renderer)) {
          cachedRealHostOS = "Windows";
          return cachedRealHostOS;
        }
        if (/Apple M\d|Apple GPU|Intel.*OpenGL Engine/i.test(renderer) && !/Adreno|Mali|PowerVR/i.test(renderer) && touchPoints <= 1) {
          cachedRealHostOS = "macOS";
          return cachedRealHostOS;
        }
      }
    }
    if (/Linux x86_64/i.test(navPlat) && !/Android/i.test(ua)) {
      cachedRealHostOS = "Linux";
      return cachedRealHostOS;
    }
  } catch {}
  return "";
}




// Request interceptor: Attach in-memory Access Token and proactively refresh if expired
api.interceptors.request.use(
  async (config) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return Promise.reject(new axios.AxiosError("Network Error: Device is offline", "ERR_NETWORK", config));
    }

    // Global cache buster for GET requests to bypass buggy WebView 304 caches
    if (config.method?.toLowerCase() === 'get') {
      config.params = config.params || {};
      config.params._t = Date.now();
    }

    if (Capacitor.isNativePlatform()) {
      if (!cachedHardwareInfo) {
        try {
          const info = await Device.getInfo();
          cachedHardwareInfo = (info.manufacturer || info.model) 
            ? `${info.manufacturer || ""}::${info.model || ""}` 
            : "Native Device";
        } catch (e) {
          cachedHardwareInfo = "Native Device";
        }
      }
      
      if (!cachedAppVersion || cachedAppVersion.split('.').length < 3) {
        try {
          const info = await App.getInfo();
          cachedAppVersion = info.version || import.meta.env.VITE_APP_VERSION || "Unknown";
        } catch (e) {
          cachedAppVersion = import.meta.env.VITE_APP_VERSION || "Unknown";
        }
      }
    }

    config.headers['X-Attendx-Platform'] = Capacitor.isNativePlatform() ? 'Mobile App' : 'Web/Laptop';
    config.headers['X-Attendx-OS'] = Capacitor.getPlatform();
    const realHostOS = detectRealHostOS();
    if (realHostOS) config.headers['X-Attendx-Real-OS'] = realHostOS;
    config.headers['X-Attendx-Timezone'] = Intl.DateTimeFormat().resolvedOptions().timeZone;

    if (cachedHardwareInfo) config.headers['X-Attendx-Hardware'] = cachedHardwareInfo;
    if (cachedAppVersion) config.headers['X-Attendx-Version'] = cachedAppVersion;

    let browserName = "";
    // @ts-ignore
    if (navigator.userAgentData && navigator.userAgentData.brands) {
      // @ts-ignore
      const brands = navigator.userAgentData.brands;
      const nonChromium = brands.find((b: any) => b.brand !== 'Chromium' && !b.brand.includes('Not'));
      browserName = nonChromium ? nonChromium.brand : (brands[0]?.brand || "");
    } else if (typeof navigator !== "undefined" && navigator.userAgent) {
      const ua = navigator.userAgent;
      if (/CriOS/i.test(ua)) browserName = "Google Chrome";
      else if (/FxiOS/i.test(ua)) browserName = "Firefox";
      else if (/EdgiOS/i.test(ua)) browserName = "Microsoft Edge";
    }
    if (browserName) config.headers['X-Attendx-Browser'] = browserName;

    // Attach cached live GPS coordinates for session & refresh calls without blocking requests
    if (config.url?.includes("/users/sessions") || config.url?.includes("/auth/refresh")) {
      try {
        const rawCoords = sessionStorage.getItem("attendx_live_coords");
        if (rawCoords) {
          const parsed = JSON.parse(rawCoords);
          if (parsed?.lat && parsed?.lon && !config.headers["x-attendx-lat"]) {
            config.headers["x-attendx-lat"] = String(parsed.lat);
            config.headers["x-attendx-lon"] = String(parsed.lon);
          }
        }
      } catch {}
    }

    if (
      config.url?.includes("/auth/login") || config.url?.includes("/auth/google") ||
      config.url?.includes("/auth/register") ||
      config.url?.includes("/auth/refresh") ||
      config.url?.includes("/health")
    ) {
      return config;
    }

    // Respect explicit Authorization header when caller supplies one (e.g. post-OAuth /users/me check)
    const explicitAuth =
      (config.headers as any)?.Authorization ||
      (config.headers as any)?.authorization ||
      (typeof (config.headers as any)?.get === "function" && (config.headers as any).get("Authorization"));
    if (explicitAuth) {
      return config;
    }

    const requestEpoch = getAuthEpoch();
    (config as any)._authEpoch = requestEpoch;
    let token = useAuthStore.getState().accessToken;
    (config as any)._authToken = token;

    if (token && isTokenExpired(token)) {
      if (!isRefreshing || refreshEpoch !== requestEpoch) {
        isRefreshing = true;
        refreshEpoch = requestEpoch;
        try {
          let response;
          try {
            response = await api.post("/auth/refresh", { refreshToken: useAuthStore.getState().refreshToken });
          } catch (firstErr: any) {
            const isTransient = !firstErr.response || firstErr.response.status === 0 || firstErr.response.status >= 500 || firstErr.code === 'ECONNABORTED' || firstErr.message === 'Network Error';
            if (isTransient) {
              await new Promise((r) => setTimeout(r, 1200));
              response = await api.post("/auth/refresh", { refreshToken: useAuthStore.getState().refreshToken });
            } else {
              throw firstErr;
            }
          }
          if (getAuthEpoch() !== requestEpoch) {
            processQueue(new Error("Auth state changed during refresh"), null, requestEpoch);
            const activeState = useAuthStore.getState();
            if (activeState.isAuthenticated && activeState.accessToken) {
              token = activeState.accessToken;
            } else {
              return Promise.reject(new Error("Auth state changed during refresh"));
            }
          } else {
            token = response.data.accessToken;
            const { refreshToken } = response.data;
            useAuthStore.getState().setAccessToken(token);
            if (refreshToken) useAuthStore.getState().setRefreshToken(refreshToken);
            processQueue(null, token, requestEpoch);
          }
        } catch (error: any) {
          processQueue(error, null, requestEpoch);
          const isNetworkError = isTransientRefreshError(error);
          const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
          if (getAuthEpoch() !== requestEpoch) {
            const activeState = useAuthStore.getState();
            if (activeState.isAuthenticated && activeState.accessToken) {
              token = activeState.accessToken;
            } else {
              return Promise.reject(error);
            }
          } else if (!isNetworkError && !isOfflineNow) {
            useAuthStore.getState().logout(false, { redirectTo: "/login?retry=1" });
            return Promise.reject(error);
          } else {
            return Promise.reject(
              new axios.AxiosError(
                error?.message || "Transient refresh error",
                error?.code || "ERR_NETWORK",
                config,
                error?.request,
                error?.response,
              ),
            );
          }
        } finally {
          if (refreshEpoch === requestEpoch) {
            isRefreshing = false;
          }
        }
      } else {
        try {
          token = await new Promise<string>((resolve, reject) => {
            failedQueue.push({ resolve, reject, epoch: requestEpoch });
          });
        } catch (queueErr: any) {
          const activeState = useAuthStore.getState();
          if (
            getAuthEpoch() !== requestEpoch &&
            activeState.isAuthenticated &&
            activeState.accessToken
          ) {
            token = activeState.accessToken;
          } else {
            return Promise.reject(
              new axios.AxiosError(
                queueErr?.message || "Transient refresh error",
                queueErr?.code || "ERR_NETWORK",
                config,
                queueErr?.request,
                queueErr?.response,
              ),
            );
          }
        }
      }
    }

    if (token) {
      (config as any)._authToken = token;
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

const processQueue = (error: any, token: string | null = null, targetEpoch?: number) => {
  const remaining: typeof failedQueue = [];
  failedQueue.forEach((prom) => {
    if (targetEpoch !== undefined && prom.epoch !== targetEpoch) {
      remaining.push(prom);
      return;
    }
    if (error || !token) {
      prom.reject(error || new Error("No access token returned from refresh"));
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = remaining;
};

api.interceptors.response.use(
  (response) => {
    if (!response.data?._queued) {
      useCacheStore.getState().invalidateForMutation(response.config?.url, response.config?.method, response.data);
    }
    // Auto-trigger offline sync whenever server connectivity is verified
    const offlineState = useOfflineStore.getState();
    if (offlineState.queue.length > 0 && !offlineState.isSyncing) {
      offlineState.flushQueue();
    }
    return response;
  },
  async (error) => {
    if (axios.isCancel(error) || error.name === 'CanceledError' || error.code === 'ERR_CANCELED' || error.message === 'canceled') {
      return Promise.reject(error);
    }

    // Hard version cutoff (HTTP 426): lock app behind mandatory APK update
    if (error.response?.status === 426 && error.response?.data?.code === 'FORCE_UPDATE_REQUIRED') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('attendx-force-update-required', { detail: error.response.data }),
        );
      }
      return Promise.reject(error);
    }

    try {
      recentApiErrors.push({
        timestamp: new Date().toISOString(),
        url: error.config?.url,
        method: error.config?.method?.toUpperCase(),
        status: error.response?.status,
        message: error.response?.data?.message || error.message || "Unknown API Error",
        responseData: error.response?.data
      });
      if (recentApiErrors.length > 30) recentApiErrors.shift();
    } catch (e) {}

    const originalRequest = error.config;

    const authSnapshot = useAuthStore.getState();
    const hasActiveAuthSession = Boolean(
      authSnapshot.isAuthenticated &&
        (authSnapshot.accessToken || authSnapshot.refreshToken),
    );

    // Avoid infinite loop on auth endpoints, background logout cleanup, or unauthenticated warmup calls
    if (
      error.response?.status === 401 &&
      hasActiveAuthSession &&
      !originalRequest._retry &&
      !(originalRequest as any)._skipAuthRefresh &&
      !originalRequest.url?.includes("/auth/") &&
      !originalRequest.url?.includes("/health")
    ) {
      const latestAccessToken = useAuthStore.getState().accessToken;
      if (
        (originalRequest as any)._authEpoch !== undefined &&
        (originalRequest as any)._authEpoch !== getAuthEpoch() &&
        latestAccessToken &&
        !isTokenExpired(latestAccessToken) &&
        latestAccessToken !== (originalRequest as any)._authToken
      ) {
        originalRequest._retry = true;
        (originalRequest as any)._authEpoch = getAuthEpoch();
        (originalRequest as any)._authToken = latestAccessToken;
        originalRequest.headers.Authorization = `Bearer ${latestAccessToken}`;
        return api(originalRequest);
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // If offline and it's a mutation, allow it to fall through to the offline queue
        if (['post', 'put', 'delete', 'patch'].includes(originalRequest.method?.toLowerCase())) {
          error.response = undefined;
        } else {
          return Promise.reject(error);
        }
      }

      const reqEpoch = (originalRequest as any)?._authEpoch ?? getAuthEpoch();
      if (isRefreshing && refreshEpoch === reqEpoch) {
        originalRequest._retry = true;
        return new Promise((resolve, reject) => {
          failedQueue.push({
            epoch: reqEpoch,
            resolve: (token: string) => {
              originalRequest.headers.Authorization = `Bearer ${token}`;
              resolve(api(originalRequest));
            },
            reject: (err: any) => {
              const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
              if (isOfflineNow || isTransientRefreshError(err)) {
                const queuedRes = tryEnqueueOfflineMutation(originalRequest);
                if (queuedRes) {
                  queuedRes.then(resolve).catch(reject);
                  return;
                }
              }
              reject(err);
            },
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;
      const refreshStartEpoch = reqEpoch;
      refreshEpoch = refreshStartEpoch;

      try {
        let response;
        try {
          response = await api.post("/auth/refresh", { refreshToken: useAuthStore.getState().refreshToken });
        } catch (firstErr: any) {
          const isTransient = !firstErr.response || firstErr.response.status === 0 || firstErr.response.status >= 500 || firstErr.code === 'ECONNABORTED' || firstErr.message === 'Network Error';
          if (isTransient) {
            await new Promise((r) => setTimeout(r, 1200));
            response = await api.post("/auth/refresh", { refreshToken: useAuthStore.getState().refreshToken });
          } else {
            throw firstErr;
          }
        }

        if (getAuthEpoch() !== refreshStartEpoch) {
          processQueue(new Error("Auth state changed during refresh"), null, refreshStartEpoch);
          const fresh = useAuthStore.getState().accessToken;
          if (fresh && useAuthStore.getState().isAuthenticated) {
            originalRequest.headers.Authorization = `Bearer ${fresh}`;
            return api(originalRequest);
          }
          return Promise.reject(new Error("Session changed"));
        }

        const { accessToken, refreshToken } = response.data;
        useAuthStore.getState().setAccessToken(accessToken);
        if (refreshToken) useAuthStore.getState().setRefreshToken(refreshToken);

        processQueue(null, accessToken, refreshStartEpoch);
        useOfflineStore.getState().flushQueue();
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return api(originalRequest);
      
      } catch (refreshError: any) {
        processQueue(refreshError, null, refreshStartEpoch);
        const isNetworkError = isTransientRefreshError(refreshError);
        const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
        const freshTokenAfterLogin = useAuthStore.getState().accessToken;
        if (getAuthEpoch() !== refreshStartEpoch && freshTokenAfterLogin && !isTokenExpired(freshTokenAfterLogin)) {
          originalRequest.headers.Authorization = `Bearer ${freshTokenAfterLogin}`;
          return api(originalRequest);
        }
        if (!isNetworkError && !isOfflineNow && getAuthEpoch() === refreshStartEpoch) {
          useAuthStore.getState().logout(false, { redirectTo: "/login?retry=1" });
        }
        // If offline and it's a mutation, allow it to fall through to the offline queue
        if (isOfflineNow || isNetworkError) {
          error.response = undefined;
        } else {
          return Promise.reject(refreshError);
        }
      } finally {
        if (refreshEpoch === refreshStartEpoch) {
          isRefreshing = false;
        }
      }
    }

    // Global Error Interceptor for offline mutations and transient network/gateway drops
    const isNetworkOrOfflineError =
      !error.response ||
      error.message === "Network Error" ||
      error.code === "ERR_NETWORK" ||
      error.code === "ECONNABORTED" ||
      (typeof navigator !== "undefined" && !navigator.onLine) ||
      [502, 503, 504].includes(error.response?.status);

    if (isNetworkOrOfflineError) {
      const queuedRes = tryEnqueueOfflineMutation(originalRequest);
      if (queuedRes) {
        return queuedRes;
      }
    } else if (
      !axios.isCancel(error) &&
      error.code !== "ERR_CANCELED" &&
      error.name !== "CanceledError" &&
      !originalRequest?.silent &&
      !originalRequest?.skipToast &&
      !originalRequest?.skipErrorToast &&
      error.response?.status !== 401 && 
      error.response?.status !== 404 &&
      error.response?.status !== 429 && 
      !originalRequest?.url?.includes("/health") && 
      !originalRequest?.url?.includes("/ai/tts") &&
      !originalRequest?.url?.includes("/system/config") &&
      !originalRequest?.url?.includes("/users/onboarding-status") &&
      !originalRequest?.url?.includes("/events/today-status") &&
      !originalRequest?.url?.includes("/events/templates/") &&
      !(originalRequest?.url?.includes("/ai/chat") && originalRequest?.data && String(originalRequest.data).includes('"warmup":true')) &&
      !(originalRequest?.method?.toLowerCase() === "get" && (error.message === "Network Error" || error.code === "ECONNABORTED" || !navigator.onLine))
    ) {
      import("sonner").then(({ toast }) => {
        let errorMsg = error.response?.data?.message || error.message;
        
        // Make timeout errors less scary
        if (errorMsg && errorMsg.toLowerCase().includes("timeout")) {
          errorMsg = "Network request took too long. Please check your connection.";
        }

        // Global API error toast suppressed so individual components handle errors cleanly
        if (false) toast.error(`API Error: ${errorMsg}`, {
          duration: 10000,
          action: {
            label: "Email Developer",
            onClick: () => {
              const trace = JSON.stringify({
                 url: error.config?.url,
                 status: error.response?.status,
                 message: error.response?.data?.message || error.message
              }, null, 2);
              const subject = encodeURIComponent("AttendX API Error");
              const body = encodeURIComponent(`Error Trace:\n${trace}`);
              window.location.href = `mailto:support@mail.attendx.tech?subject=${subject}&body=${body}`;
            }
          }
        });
      });
    }

    return Promise.reject(error);
  }
);


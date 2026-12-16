import { create } from "zustand";
import { api } from "../lib/api";

export type AppPrivilegeMode = "student" | "admin";

export const ROOT_ADMIN_EMAILS = [
  "rai18naman@gmail.com",
  "24247@iiitu.ac.in",
  "nrai38904@gmail.com",
] as const;

const ROOT_ADMIN_EMAIL_SET = new Set<string>(ROOT_ADMIN_EMAILS);

export function isRootAdminAccount(
  user?: { email?: string | null } | null,
): boolean {
  if (!user?.email || typeof user.email !== "string") return false;
  return ROOT_ADMIN_EMAIL_SET.has(user.email.trim().toLowerCase());
}

const ADMIN_SESSION_STORAGE_KEY = "attendx_admin_mode_v1";

interface StoredAdminSession {
  token: string;
  issuedAt?: number;
  expiresAt: number;
}

function decodeJwtTimestamps(token: string): {
  issuedAt: number | null;
  expiresAt: number | null;
} {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return { issuedAt: null, expiresAt: null };
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return {
      issuedAt: typeof payload?.iat === "number" ? payload.iat * 1000 : null,
      expiresAt: typeof payload?.exp === "number" ? payload.exp * 1000 : null,
    };
  } catch {
    return { issuedAt: null, expiresAt: null };
  }
}

function readStoredSession(): StoredAdminSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAdminSession;
    const jwtTimes = parsed?.token ? decodeJwtTimestamps(parsed.token) : { issuedAt: null, expiresAt: null };
    const effectiveExpiresAt = parsed?.expiresAt || jwtTimes.expiresAt || 0;
    const effectiveIssuedAt = parsed?.issuedAt || jwtTimes.issuedAt || undefined;
    if (!parsed?.token || !effectiveExpiresAt || effectiveExpiresAt <= Date.now()) {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      return null;
    }
    return {
      token: parsed.token,
      issuedAt: effectiveIssuedAt,
      expiresAt: effectiveExpiresAt,
    };
  } catch {
    return null;
  }
}

const initialSession = readStoredSession();

interface AdminState {
  mode: AppPrivilegeMode;
  adminToken: string | null;
  issuedAt: number | null;
  expiresAt: number | null;
  isAdminSessionValid: () => boolean;
  getAdminHeaders: () => Record<string, string>;
  setAdminSession: (
    token: string,
    expiresInSeconds?: number,
    issuedAt?: number | null,
    expiresAtOverride?: number | null,
  ) => void;
  syncSessionTimestamps: (issuedAt?: number | null, expiresAt?: number | null) => void;
  clearAdminLocal: () => void;
  exitAdminMode: () => Promise<void>;
}

export const useAdminStore = create<AdminState>((set, get) => ({
  mode: initialSession ? "admin" : "student",
  adminToken: initialSession?.token || null,
  issuedAt: initialSession?.issuedAt || null,
  expiresAt: initialSession?.expiresAt || null,

  isAdminSessionValid: () => {
    const { mode, adminToken, expiresAt } = get();
    if (mode !== "admin" || !adminToken) return false;
    if (expiresAt && expiresAt <= Date.now()) {
      get().clearAdminLocal();
      return false;
    }
    return true;
  },

  getAdminHeaders: (): Record<string, string> => {
    const valid = get().isAdminSessionValid();
    const token = get().adminToken;
    if (valid && token) {
      return { "X-Admin-Token": token };
    }
    return {};
  },

  setAdminSession: (
    token,
    expiresInSeconds = 7200,
    issuedAtOverride = null,
    expiresAtOverride = null,
  ) => {
    const jwtTimes = decodeJwtTimestamps(token);
    const now = Date.now();
    const issuedAt = issuedAtOverride ?? jwtTimes.issuedAt ?? now;
    const expiresAt =
      expiresAtOverride ?? jwtTimes.expiresAt ?? now + expiresInSeconds * 1000;
    try {
      sessionStorage.setItem(
        ADMIN_SESSION_STORAGE_KEY,
        JSON.stringify({ token, issuedAt, expiresAt }),
      );
    } catch {}
    set({
      mode: "admin",
      adminToken: token,
      issuedAt,
      expiresAt,
    });
  },

  syncSessionTimestamps: (issuedAtOverride, expiresAtOverride) => {
    const { adminToken, issuedAt: curIssued, expiresAt: curExpires } = get();
    if (!adminToken) return;
    const nextIssued = issuedAtOverride ?? curIssued;
    const nextExpires = expiresAtOverride ?? curExpires;
    if (!nextExpires) return;
    try {
      sessionStorage.setItem(
        ADMIN_SESSION_STORAGE_KEY,
        JSON.stringify({
          token: adminToken,
          issuedAt: nextIssued || undefined,
          expiresAt: nextExpires,
        }),
      );
    } catch {}
    set({
      issuedAt: nextIssued ?? null,
      expiresAt: nextExpires,
    });
  },

  clearAdminLocal: () => {
    try {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    } catch {}
    set({
      mode: "student",
      adminToken: null,
      issuedAt: null,
      expiresAt: null,
    });
  },

  exitAdminMode: async () => {
    const headers = get().getAdminHeaders();
    get().clearAdminLocal();
    try {
      await api.post(
        "/admin/auth/exit",
        {},
        { headers, silent: true, skipToast: true } as any,
      );
    } catch {}
  },
}));

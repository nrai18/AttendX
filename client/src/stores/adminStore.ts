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
  expiresAt: number;
}

function readStoredSession(): StoredAdminSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAdminSession;
    if (!parsed?.token || !parsed?.expiresAt || parsed.expiresAt <= Date.now()) {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const initialSession = readStoredSession();

interface AdminState {
  mode: AppPrivilegeMode;
  adminToken: string | null;
  expiresAt: number | null;
  isAdminSessionValid: () => boolean;
  getAdminHeaders: () => Record<string, string>;
  setAdminSession: (token: string, expiresInSeconds?: number) => void;
  clearAdminLocal: () => void;
  exitAdminMode: () => Promise<void>;
}

export const useAdminStore = create<AdminState>((set, get) => ({
  mode: initialSession ? "admin" : "student",
  adminToken: initialSession?.token || null,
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

  setAdminSession: (token, expiresInSeconds = 7200) => {
    const expiresAt = Date.now() + expiresInSeconds * 1000;
    try {
      sessionStorage.setItem(
        ADMIN_SESSION_STORAGE_KEY,
        JSON.stringify({ token, expiresAt }),
      );
    } catch {}
    set({
      mode: "admin",
      adminToken: token,
      expiresAt,
    });
  },

  clearAdminLocal: () => {
    try {
      sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    } catch {}
    set({
      mode: "student",
      adminToken: null,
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

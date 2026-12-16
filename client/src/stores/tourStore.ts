import { create } from "zustand";
import pkg from "../../package.json";
import { api } from "../lib/api";
import { useAuthStore } from "./authStore";
import { useOverlayQueueStore } from "./overlayQueueStore";

export type TourMode = "onboarding" | "post_update" | "manual";

export interface TourStep {
  id: string;
  route: string;
  selector: string;
  title: string;
  description: string;
  durationMs?: number;
  preAction?: "tour-open-ai-chat" | "tour-open-ai-voice" | "tour-close-ai";
}

export const APP_TOUR_STEPS: TourStep[] = [
  {
    id: "today",
    route: "/today",
    selector: '[data-tour="today"], main > div > div:first-child, main',
    title: "Offline-First Today & Quick Mark",
    description:
      "Mark Present, Absent, or Off in one tap. Offline attendance works everywhere and syncs automatically when you reconnect.",
    durationMs: 3800,
  },
  {
    id: "subjects",
    route: "/subjects",
    selector: '[data-tour="subjects-forecast-btn"], main > div > div:first-child, main',
    title: "Subjects & Quick Forecast",
    description:
      "Inspect per-subject attendance, then tap Forecast Predictive right here to project your semester.",
    durationMs: 3800,
  },
  {
    id: "forecast",
    route: "/predictive",
    selector: '[data-tour="forecast-buffer"], main > div > div:first-child, main',
    title: "Forecast Attendance & Safe Buffer",
    description:
      "Check your planned leave buffer, simulation bounds, and end-of-semester simulator through Last Teaching Day.",
    durationMs: 4600,
  },
  {
    id: "timetable",
    route: "/timetable",
    selector: 'main > div > div:first-child, main',
    title: "Timetable & OCR Import",
    description:
      "Configure your weekly slots, merge labs, or import your entire timetable in seconds with OCR.",
    durationMs: 3600,
  },
  {
    id: "calendar",
    route: "/calendar",
    selector: 'main > div > div:first-child, main',
    title: "Academic Calendar & Events",
    description:
      "Track Green 100% days, Purple mixed days, holidays, exams, and semester milestones on one calendar.",
    durationMs: 3800,
  },
  {
    id: "semester-journey",
    route: "/semester",
    selector: '[data-tour="semester-overview-top"], main > div > div:first-child',
    title: "Semester Overview & Journey",
    description:
      "Manage events, AI Calendar Import, Semester Progress, and your live Semester Journey.",
    durationMs: 4200,
  },
  {
    id: "semester-holidays",
    route: "/semester/holidays",
    selector: '[data-tour="semester-holidays"], main > div > div:last-child, main',
    title: "Holidays & Academic Breaks",
    description:
      "Browse official institute holidays by year and keep your attendance projections accurate.",
    durationMs: 3800,
  },
  {
    id: "classrooms",
    route: "/classrooms",
    selector: 'main > div > div:first-child, main',
    title: "ClassroomHub",
    description:
      "Stay synced with your batch — view verified schedules, official CR announcements, and peer rosters.",
    durationMs: 3800,
  },
  {
    id: "settings-alerts-dnd",
    route: "/settings",
    selector: '[data-tour="settings-timetable-alerts"]',
    title: "Timetable Alerts & Auto-DND",
    description:
      "Configure class reminders (5–15 min), room locations, heads-up alerts, and automatic DND muting during lectures.",
    durationMs: 4800,
  },
  {
    id: "settings-general",
    route: "/settings",
    selector: '[data-tour="settings-general"]',
    title: "Criteria, Theme & Animation Sounds",
    description:
      "Set your target percentage, toggle Dark or Light mode, and turn on micro-physics animation sounds.",
    durationMs: 4200,
  },
  {
    id: "linked-devices",
    route: "/settings/devices",
    selector: '[data-tour="linked-devices-card"], [data-tour="settings-account-card"]',
    title: "Linked Devices",
    description:
      "See every Android and desktop session signed into your account and revoke any session anytime.",
    durationMs: 4200,
  },
  {
    id: "security-vault",
    route: "/settings/passcode",
    selector: '[data-tour="passcode-setup-card"], [data-tour="settings-account-card"]',
    title: "Security Vault & App Lock",
    description:
      "Lock AttendX with a 4-digit PIN and fingerprint biometrics to keep your attendance records private.",
    durationMs: 4200,
  },
  {
    id: "peer-sync",
    route: "/settings/peer-sync",
    selector: '[data-tour="peer-sync-card"], main',
    title: "Peer Sync",
    description:
      "Share or mirror timetables directly with classmates via a single-use 6-digit code with a live countdown.",
    durationMs: 4400,
  },
  {
    id: "semester-wrap",
    route: "/wrap",
    selector: "main > div > div:first-child, main",
    title: "Semester Wrap & Replay",
    description:
      "Relive your semester record, streaks, and top subjects in an interactive animated Replay ready to share.",
    durationMs: 4400,
  },
  {
    id: "attendx-ai-chat",
    route: "/today",
    selector: '[data-tour="ai-chat-window"]',
    title: "AttendX AI Assistant",
    description:
      "Type \"Hi\" or ask about safe bunks, today's classes, and attendance logs — AttendX AI responds in milliseconds.",
    durationMs: 5200,
    preAction: "tour-open-ai-chat",
  },
  {
    id: "attendx-ai-voice",
    route: "/today",
    selector: '[data-tour="ai-voice-orb"]',
    title: "Voice Mode & Hands-Free Mode",
    description:
      "\"Here for you · Welcome to AttendX\" — speak naturally or switch on Hands-Free continuous voice loop.",
    durationMs: 5200,
    preAction: "tour-open-ai-voice",
  },
  {
    id: "feedback-support",
    route: "/settings",
    selector: '[data-tour="settings-feedback-card"]',
    title: "Send Feedback & FAQs",
    description:
      "Send your valuable feedback directly to us, browse FAQs, or view full release history.",
    durationMs: 4200,
    preAction: "tour-close-ai",
  },
  {
    id: "share-app",
    route: "/settings",
    selector: '[data-tour="settings-support"]',
    title: "Share AttendX",
    description:
      "Share AttendX with your classmates right from Settings, or reach out via Contact us.",
    durationMs: 4500,
  },
];

const SEEN_TOUR_VERSION_KEY = "attendx_seen_tour_version";
const SESSION_PROMPT_DISMISSED_KEY = "attendx_tour_prompt_dismissed_session";

function getUserTourDoneKey(userId?: string | null): string | null {
  return userId ? `attendx_app_tour_done_${userId}` : null;
}

export function hasLocallyCompletedAppTour(userId?: string | null): boolean {
  try {
    const key = getUserTourDoneKey(userId);
    return Boolean(key && localStorage.getItem(key) === "1");
  } catch {
    return false;
  }
}

function persistAppTourDone(isAutoMode = true): void {
  try {
    if (isAutoMode) {
      sessionStorage.setItem(SESSION_PROMPT_DISMISSED_KEY, "1");
    }
    localStorage.setItem(SEEN_TOUR_VERSION_KEY, getCurrentAppVersion());
    const authState = useAuthStore.getState();
    const userKey = getUserTourDoneKey(authState.user?.id);
    if (userKey) {
      localStorage.setItem(userKey, "1");
    }
    if (authState.user && authState.user.hasTakenAppTour !== true) {
      authState.setUser({ ...authState.user, hasTakenAppTour: true });
    }
    if (authState.isAuthenticated) {
      api
        .patch(
          "/users/onboarding-status",
          { hasTakenAppTour: true },
          { silent: true, skipToast: true } as any,
        )
        .catch(() => {});
    }
  } catch {}
}

export function getCurrentAppVersion(): string {
  return String(pkg.version || localStorage.getItem("app_version") || "")
    .replace(/^v/i, "")
    .trim();
}

interface TourState {
  isEntryOpen: boolean;
  isTourActive: boolean;
  stepIndex: number;
  mode: TourMode;
  maybePromptTour: (
    mode?: TourMode,
    userMeta?: { hasTakenAppTour?: boolean },
  ) => void;
  openEntrySheet: (mode?: TourMode) => void;
  dismissPrompt: () => void;
  startTour: (mode?: TourMode) => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (index: number) => void;
  endTour: () => void;
}

export const useTourStore = create<TourState>((set, get) => ({
  isEntryOpen: false,
  isTourActive: false,
  stepIndex: 0,
  mode: "post_update",

  maybePromptTour: (mode = "onboarding", userMeta) => {
    try {
      const queue = useOverlayQueueStore.getState();
      if (!queue.versionGateCleared || !queue.profileResolved) {
        return;
      }
      const userId = useAuthStore.getState().user?.id;
      // Prompt only users who have never taken, skipped, or dismissed the app tour
      if (userMeta?.hasTakenAppTour !== false || hasLocallyCompletedAppTour(userId)) {
        queue.markTourResolved(true);
        return;
      }
      if (sessionStorage.getItem(SESSION_PROMPT_DISMISSED_KEY) === "1") {
        queue.markTourResolved(true);
        return;
      }
      if (get().isEntryOpen || get().isTourActive) return;
      if (!queue.claimOverlay("tour")) return;
      queue.markTourResolved(false);
      set({ isEntryOpen: true, isTourActive: false, stepIndex: 0, mode });
    } catch {}
  },

  openEntrySheet: (mode = "manual") => {
    const queue = useOverlayQueueStore.getState();
    if (!queue.claimOverlay("tour", { force: true })) return;
    set({ isEntryOpen: true, isTourActive: false, stepIndex: 0, mode });
  },

  dismissPrompt: () => {
    // Mark tour as handled permanently so dismissing via button or X never re-prompts unnecessarily
    persistAppTourDone(true);
    useOverlayQueueStore.getState().markTourResolved(true);
    set({ isEntryOpen: false, isTourActive: false, stepIndex: 0 });
  },

  startTour: (mode = "manual") => {
    try {
      const queue = useOverlayQueueStore.getState();
      queue.markTourResolved(false);
      queue.claimOverlay("tour", { force: mode === "manual" });
      persistAppTourDone(mode !== "manual");
    } catch {}
    set({ isEntryOpen: false, isTourActive: true, stepIndex: 0, mode });
  },

  nextStep: () => {
    const { stepIndex } = get();
    if (stepIndex + 1 >= APP_TOUR_STEPS.length) {
      get().endTour();
      return;
    }
    set({ stepIndex: stepIndex + 1 });
  },

  prevStep: () => {
    const { stepIndex } = get();
    if (stepIndex > 0) {
      set({ stepIndex: stepIndex - 1 });
    }
  },

  goToStep: (index: number) => {
    if (index >= 0 && index < APP_TOUR_STEPS.length) {
      set({ stepIndex: index });
    }
  },

  endTour: () => {
    try {
      window.dispatchEvent(new CustomEvent("tour-close-ai"));
      persistAppTourDone(true);
    } catch {}
    useOverlayQueueStore.getState().markTourResolved(true);
    set({ isEntryOpen: false, isTourActive: false, stepIndex: 0 });
  },
}));

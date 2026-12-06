import { create } from "zustand";

export type ActiveOverlayType =
  | null
  | "forced_update"
  | "profile"
  | "tour"
  | "banner"
  | "transition";

interface OverlayQueueState {
  activeOverlay: ActiveOverlayType;
  profileResolved: boolean;
  tourResolved: boolean;
  bannerResolved: boolean;
  claimOverlay: (type: Exclude<ActiveOverlayType, null>) => boolean;
  releaseOverlay: (type: Exclude<ActiveOverlayType, null>) => void;
  markProfileResolved: (resolved?: boolean) => void;
  markTourResolved: (resolved?: boolean) => void;
  markBannerResolved: (resolved?: boolean) => void;
  resetQueue: () => void;
}

/**
 * Coordinates startup modal/overlay presentation in strict priority order:
 * 1. Personal Details (`profile`)
 * 2. App Tour (`tour`)
 * 3. App Banner (`banner`)
 * 4. Semester Transition / Holiday (`transition`)
 */
export const useOverlayQueueStore = create<OverlayQueueState>((set, get) => ({
  activeOverlay: null,
  profileResolved: false,
  tourResolved: false,
  bannerResolved: false,

  claimOverlay: (type) => {
    const cur = get().activeOverlay;
    if (cur && cur !== type) {
      if (type !== "forced_update") return false;
    }
    set({ activeOverlay: type });
    return true;
  },

  releaseOverlay: (type) => {
    if (get().activeOverlay === type) {
      set({ activeOverlay: null });
    }
  },

  markProfileResolved: (resolved = true) => {
    set((s) => ({
      profileResolved: resolved,
      activeOverlay: resolved && s.activeOverlay === "profile" ? null : s.activeOverlay,
    }));
  },

  markTourResolved: (resolved = true) => {
    set((s) => ({
      tourResolved: resolved,
      activeOverlay: resolved && s.activeOverlay === "tour" ? null : s.activeOverlay,
    }));
  },

  markBannerResolved: (resolved = true) => {
    set((s) => ({
      bannerResolved: resolved,
      activeOverlay: resolved && s.activeOverlay === "banner" ? null : s.activeOverlay,
    }));
  },

  resetQueue: () => {
    set((s) => ({
      activeOverlay: s.activeOverlay === "forced_update" ? "forced_update" : null,
      profileResolved: false,
      tourResolved: false,
      bannerResolved: false,
    }));
  },
}));

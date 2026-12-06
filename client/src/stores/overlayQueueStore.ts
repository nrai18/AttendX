import { create } from "zustand";

export type ActiveOverlayType =
  | null
  | "forced_update"
  | "profile"
  | "tour"
  | "banner"
  | "transition"
  | "greeting"
  | "permission";

interface OverlayQueueState {
  activeOverlay: ActiveOverlayType;
  versionGateCleared: boolean;
  profileResolved: boolean;
  tourResolved: boolean;
  bannerResolved: boolean;
  setVersionGateCleared: (cleared: boolean) => void;
  claimOverlay: (type: Exclude<ActiveOverlayType, null>, options?: { force?: boolean }) => boolean;
  releaseOverlay: (type: Exclude<ActiveOverlayType, null>) => void;
  markProfileResolved: (resolved?: boolean) => void;
  markTourResolved: (resolved?: boolean) => void;
  markBannerResolved: (resolved?: boolean) => void;
  resetQueue: () => void;
}

/**
 * Coordinates startup modal/overlay presentation in strict priority order:
 * 0. Version Expiry / Update Gate (`versionGateCleared`)
 * 1. Personal Details (`profile`)
 * 2. App Tour (`tour`)
 * 3. App Banner (`banner`)
 * 4. Semester Transition / Holiday (`transition`)
 */
export const useOverlayQueueStore = create<OverlayQueueState>((set, get) => ({
  activeOverlay: null,
  versionGateCleared: false,
  profileResolved: false,
  tourResolved: false,
  bannerResolved: false,

  setVersionGateCleared: (cleared) => {
    set((s) => ({
      versionGateCleared: cleared,
      activeOverlay:
        !cleared && s.activeOverlay && s.activeOverlay !== "forced_update"
          ? null
          : s.activeOverlay,
    }));
  },

  claimOverlay: (type, options) => {
    const s = get();
    if (type === "forced_update") {
      set({ activeOverlay: "forced_update" });
      return true;
    }

    const force = Boolean(options?.force);
    if (!s.versionGateCleared) return false;
    if (s.activeOverlay === "forced_update") return false;
    if (s.activeOverlay && s.activeOverlay !== type) return false;

    if (!force) {
      if (type === "tour" && !s.profileResolved) return false;
      if (type === "banner" && (!s.profileResolved || !s.tourResolved)) return false;
      if (type === "transition" && (!s.profileResolved || !s.tourResolved || !s.bannerResolved)) {
        return false;
      }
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

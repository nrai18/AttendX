import { create } from "zustand";
import { capacitorStorage } from "./capacitorStorage";
import { persist, createJSONStorage } from "zustand/middleware";
import { Preferences } from "@capacitor/preferences"; // FE-H06 FIX: Import Capacitor Preferences

interface SyncState {
  activeCode: string;
  expiresAt: number | null;
  totalDurationSeconds: number;
  pillDismissed: boolean;
  setActiveCode: (code: string, expiresInSeconds: number) => void;
  dismissPill: () => void;
  clearActiveCode: () => void;
}



export const useSyncStore = create<SyncState>()(
  persist(
    (set) => ({
      activeCode: "",
      expiresAt: null,
      totalDurationSeconds: 300,
      pillDismissed: false,
      setActiveCode: (code, expiresInSeconds) =>
        set({
          activeCode: code,
          expiresAt: Date.now() + expiresInSeconds * 1000,
          totalDurationSeconds: Math.max(1, expiresInSeconds),
          pillDismissed: false,
        }),
      dismissPill: () => set({ pillDismissed: true }),
      clearActiveCode: () =>
        set({
          activeCode: "",
          expiresAt: null,
          totalDurationSeconds: 300,
          pillDismissed: false,
        }),
    }),
    {
      name: "attendx-sync-storage",
      storage: createJSONStorage(() => capacitorStorage), // FE-H06 FIX: Apply storage wrapper
    }
  )
);

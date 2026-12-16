import { create } from "zustand";
import { Capacitor } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import { triggerDynamicHUD } from "../components/ui/dynamic-island-hud";

export type ThemeMode = "light" | "dark";

interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode, event?: any, suppressHUD?: boolean) => void;
  toggleTheme: (event?: any) => void;
}

const getInitialTheme = (): ThemeMode => {
  const saved = localStorage.getItem("app_theme");
  if (saved === "light" || saved === "dark") {
    return saved;
  }
  return "dark"; // Default to dark if empty or 'system' was saved previously
};

export const applyThemeToDOM = (targetTheme: ThemeMode, withTransition: boolean = false) => {
  const root = document.documentElement;
  const isDark = targetTheme === "dark";

  if (isDark) {
    root.classList.remove("light");
    root.classList.add("dark");
    root.style.colorScheme = "dark";
  } else {
    root.classList.remove("dark");
    root.classList.add("light");
    root.style.colorScheme = "light";
  }

  // Keep Android/iOS native status bar icons readable on both Light and Dark surfaces
  if (Capacitor.isNativePlatform()) {
    StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
    StatusBar.setBackgroundColor({ color: isDark ? "#050508" : "#f8fafc" }).catch(() => {});
  }

  if (withTransition) {
    root.classList.add("theme-transitioning");
    setTimeout(() => {
      root.classList.remove("theme-transitioning");
    }, 280);
  }
};

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: getInitialTheme(),

  setTheme: (theme: string, event?: any, suppressHUD?: boolean) => {
    const validTheme = theme === "light" ? "light" : "dark";
    const currentTheme = get().theme;
    if (validTheme === currentTheme) return;

    localStorage.setItem("app_theme", validTheme);

    // Dynamic Island HUD pill notification for switching modes
    if (!suppressHUD) {
      triggerDynamicHUD({
        type: validTheme === "dark" ? "moon" : "sun",
        label: validTheme === "dark" ? "Dark Mode" : "Light Mode",
        durationMs: 2200,
      });
    }

    // Instant zero-freeze theme switch (no compositor ViewTransition snapshot stall or DOM-wide CSS transition broadcast)
    set({ theme: validTheme });
    applyThemeToDOM(validTheme, false);
  },

  toggleTheme: (event?: any) => {
    const current = get().theme;
    get().setTheme(current === "light" ? "dark" : "light", event);
  },
}));

if (typeof document !== "undefined") {
  applyThemeToDOM(getInitialTheme(), false);
}

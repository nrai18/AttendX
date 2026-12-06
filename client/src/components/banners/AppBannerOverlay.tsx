import React, { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useLocation } from "react-router-dom";
import { motion, AnimatePresence, useMotionValue, animate } from "framer-motion";
import { X, ArrowRight, Sparkles } from "lucide-react";
import { api, API_BASE_URL } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import { useOverlayQueueStore } from "../../stores/overlayQueueStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useScrollLock } from "../../hooks/useScrollLock";
import { useAnimationPopupStore } from "../../stores/animationPopupStore";
import { useAppLockStore } from "../../stores/appLockStore";
import { useThemeStore } from "../../stores/themeStore";
import { ConfettiBurst, SparkleCluster } from "../wrap/WrapMotionPrimitives";
import { resolveEmojis } from "../../utils/emoji";

function parseHexRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, "");
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((c) => c + c)
          .join("")
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function getRelativeLuminance(rgb: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

function getCtaTextColor(accentHex: string): string {
  const rgb = parseHexRgb(accentHex);
  if (!rgb) return "#090d0b";
  return getRelativeLuminance(rgb) > 0.42 ? "#090d0b" : "#ffffff";
}

function getReadableBadgeColor(accentHex: string, isDark: boolean): string {
  if (isDark) return accentHex;
  const rgb = parseHexRgb(accentHex);
  if (!rgb) return "#15803d";
  const lum = getRelativeLuminance(rgb);
  if (lum <= 0.32) return accentHex;
  const factor = lum > 0.6 ? 0.45 : 0.6;
  const r = Math.round(rgb[0] * factor);
  const g = Math.round(rgb[1] * factor);
  const b = Math.round(rgb[2] * factor);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export interface AppBannerItem {
  id: string;
  title: string;
  subtitle?: string | null;
  badge?: string | null;
  imageUrl?: string | null;
  ctaLabel?: string;
  ctaRoute?: string | null;
  animationType?: "dimensional_rift" | "spotlight_card" | "celebration" | string;
  accentColor?: string;
  showOnce?: boolean;
}

const RIFT_SPINE: ReadonlyArray<[number, number, number, number]> = [
  // [baseX, y, leftExpand, rightExpand] in 0..100 percentage space
  [72, 0, 34, 28],
  [57, 18, 32, 33],
  [62, 32, 30, 28],
  [43, 50, 29, 37],
  [49, 65, 27, 36],
  [24, 88, 18, 22],
];

function computeRiftGeometry(p: number) {
  const t = Math.max(0, Math.min(1, p));
  const leftPts: Array<[number, number]> = [];
  const rightPts: Array<[number, number]> = [];

  for (const [bx, y, lExp, rExp] of RIFT_SPINE) {
    const lx = Math.max(0, bx - 0.6 - lExp * t);
    const rx = Math.min(100, bx + 0.6 + rExp * t);
    leftPts.push([Number(lx.toFixed(2)), y]);
    rightPts.push([Number(rx.toFixed(2)), y]);
  }

  const polygon = [
    ...leftPts.map(([x, y]) => `${x}% ${y}%`),
    ...[...rightPts].reverse().map(([x, y]) => `${x}% ${y}%`),
  ].join(", ");

  const toPath = (pts: Array<[number, number]>) =>
    pts.map(([x, y], idx) => `${idx === 0 ? "M" : "L"} ${x} ${y}`).join(" ");

  return {
    clipPath: `polygon(${polygon})`,
    leftD: toPath(leftPts),
    rightD: toPath(rightPts),
  };
}

const SEEN_BANNERS_KEY = "attendx_seen_banners_v1";

const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{15,120}$/;

function extractDriveIdClient(cleaned: string): string | null {
  if (DRIVE_ID_RE.test(cleaned) && !cleaned.includes(".")) return cleaned;
  const patterns = [
    /drive\.google\.com\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/i,
    /docs\.google\.com\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/i,
    /lh\d+\.googleusercontent\.com\/d\/([^/?#=]+)/i,
    /(?:drive|drive\.usercontent|docs)\.google\.com\/(?:open|uc|thumbnail|download)\?(?:[^#]*&)?id=([^&#]+)/i,
  ];
  for (const re of patterns) {
    const m = cleaned.match(re);
    if (m?.[1] && DRIVE_ID_RE.test(m[1])) return m[1];
  }
  return null;
}

function normalizeBannerImageUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  let cleaned = rawUrl.trim().replace(/^["']+|["']+$/g, "").trim();
  if (!cleaned) return null;

  const driveId = extractDriveIdClient(cleaned);
  if (driveId) {
    return `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}`;
  }

  // Convert GitHub blob URLs into raw image URLs
  const ghBlobMatch = cleaned.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i);
  if (ghBlobMatch) {
    return `https://raw.githubusercontent.com/${ghBlobMatch[1]}/${ghBlobMatch[2]}/${ghBlobMatch[3]}`;
  }

  // Resolve backend-hosted /api/system/media/<id> against configured API_BASE_URL for native/web parity
  if (cleaned.startsWith("/api/")) {
    const base = String(API_BASE_URL || "/api").replace(/\/api\/?$/, "");
    return base ? `${base}${cleaned}` : cleaned;
  }

  return cleaned;
}

const PENDING_DISMISS_KEY = "attendx_pending_banner_dismiss_v1";

function seenStorageKey(userId?: string | null): string {
  return userId ? `${SEEN_BANNERS_KEY}:${userId}` : SEEN_BANNERS_KEY;
}

function getSeenBannerIds(userId?: string | null): Set<string> {
  try {
    const raw = localStorage.getItem(seenStorageKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function markBannerSeenLocal(id: string, userId?: string | null) {
  try {
    const key = seenStorageKey(userId);
    const set = getSeenBannerIds(userId);
    set.add(id);
    localStorage.setItem(key, JSON.stringify([...set].slice(-100)));
  } catch {}
}

function getPendingDismissIds(userId?: string | null): string[] {
  try {
    const key = userId ? `${PENDING_DISMISS_KEY}:${userId}` : PENDING_DISMISS_KEY;
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function setPendingDismissIds(ids: string[], userId?: string | null) {
  try {
    const key = userId ? `${PENDING_DISMISS_KEY}:${userId}` : PENDING_DISMISS_KEY;
    if (ids.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(Array.from(new Set(ids)).slice(-50)));
    }
  } catch {}
}

export const AppBannerOverlay: React.FC<{ disabled?: boolean }> = ({ disabled = false }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hydrated = useAuthStore((s) => s._hasHydrated);
  const userId = useAuthStore((s) => s.user?.id);
  const {
    versionGateCleared,
    profileResolved,
    tourResolved,
    activeOverlay,
    claimOverlay,
    releaseOverlay,
    markBannerResolved,
  } = useOverlayQueueStore();
  const isExcludedRoute =
    location.pathname.startsWith("/wrap") ||
    location.pathname.startsWith("/replay") ||
    location.pathname.startsWith("/whats-new") ||
    location.pathname === "/login" ||
    location.pathname === "/signup" ||
    location.pathname === "/";
  const [activeBanner, setActiveBanner] = useState<AppBannerItem | null>(null);
  const activeBannerRef = useRef<AppBannerItem | null>(null);
  const [riftOpened, setRiftOpened] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [riftGeo, setRiftGeo] = useState(() => computeRiftGeometry(0));
  const riftProgress = useMotionValue(0);
  const seenInMemoryRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activeBannerRef.current = activeBanner;
    if (typeof window !== "undefined") {
      (window as any).__ATTENDX_BANNER_OPEN__ = Boolean(activeBanner);
    }
  }, [activeBanner]);

  useEffect(() => {
    seenInMemoryRef.current.clear();
  }, [userId]);

  const persistDismissRemote = useCallback(async (bannerId: string) => {
    try {
      await api.post(
        `/system/banners/${encodeURIComponent(bannerId)}/dismiss`,
        {},
        { silent: true, skipToast: true } as any,
      );
      const remaining = getPendingDismissIds(userId).filter((id) => id !== bannerId);
      setPendingDismissIds(remaining, userId);
    } catch {
      const pending = getPendingDismissIds(userId);
      setPendingDismissIds([...pending, bannerId], userId);
    }
  }, [userId]);

  const isLocked = useAppLockStore((s) => s.isLocked);
  const isAnimPopupOpen = useAnimationPopupStore((s) => s.isOpen);
  const theme = useThemeStore((s) => s.theme);
  const isDarkTheme =
    theme === "dark" ||
    (typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark"));

  const hasScreenBlockerOpen = useCallback(() => {
    if (typeof window !== "undefined") {
      if ((window as any).__ATTENDX_FORCED_UPDATE__) return true;
      if ((window as any).__ATTENDX_GREETING_OPEN__) return true;
      if ((window as any).__ATTENDX_PERMISSION_OPEN__) return true;
    }
    if (useAppLockStore.getState().isLocked) return true;
    if (useAnimationPopupStore.getState().isOpen) return true;
    return false;
  }, []);

  const fetchActiveBanners = useCallback(async () => {
    if (!hydrated || !isAuthenticated || disabled || !versionGateCleared) {
      return;
    }
    const q = useOverlayQueueStore.getState();
    if (!q.versionGateCleared || !q.profileResolved || !q.tourResolved) {
      return;
    }
    if (activeBannerRef.current) {
      return;
    }
    if (hasScreenBlockerOpen()) {
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      markBannerResolved(true);
      return;
    }
    try {
      const pending = getPendingDismissIds(userId);
      for (const pendingId of pending) {
        await persistDismissRemote(pendingId);
      }
      const res = await api.get("/system/banners/active", {
        silent: true,
        skipToast: true,
        timeout: 5000,
      } as any);
      const latestQueue = useOverlayQueueStore.getState();
      if (
        !latestQueue.versionGateCleared ||
        !latestQueue.profileResolved ||
        !latestQueue.tourResolved ||
        latestQueue.activeOverlay !== null ||
        hasScreenBlockerOpen() ||
        activeBannerRef.current
      ) {
        return;
      }
      const list: AppBannerItem[] = Array.isArray(res?.data) ? res.data : [];
      const seen = getSeenBannerIds(userId);
      const next = list.find((b) =>
        b.showOnce === false
          ? !seenInMemoryRef.current.has(b.id)
          : !seen.has(b.id) && !seenInMemoryRef.current.has(b.id),
      );
      if (next) {
        if (claimOverlay("banner")) {
          setImgFailed(false);
          setRiftOpened(false);
          setActiveBanner(next);
        }
      } else {
        markBannerResolved(true);
      }
    } catch {
      const latestQueue = useOverlayQueueStore.getState();
      if (
        latestQueue.versionGateCleared &&
        latestQueue.profileResolved &&
        latestQueue.tourResolved &&
        latestQueue.activeOverlay === null &&
        !hasScreenBlockerOpen() &&
        !activeBannerRef.current
      ) {
        markBannerResolved(true);
      }
    }
  }, [
    hydrated,
    isAuthenticated,
    disabled,
    versionGateCleared,
    userId,
    hasScreenBlockerOpen,
    claimOverlay,
    markBannerResolved,
    persistDismissRemote,
  ]);

  useEffect(() => {
    if (!hydrated || !isAuthenticated || disabled || !versionGateCleared || isExcludedRoute) {
      setActiveBanner(null);
      releaseOverlay("banner");
      return;
    }
    if (
      typeof window !== "undefined" &&
      (import.meta.env.DEV || window.location.hostname === "localhost")
    ) {
      const previewType = new URLSearchParams(window.location.search).get("previewBanner");
      if (previewType) {
        if (!claimOverlay("banner", { force: true })) return;
        const anim =
          previewType === "spotlight"
            ? "spotlight_card"
            : previewType === "celebration"
              ? "celebration"
              : "dimensional_rift";
        setImgFailed(false);
        setRiftOpened(false);
        setActiveBanner({
          id: `preview-${anim}`,
          title:
            anim === "dimensional_rift"
              ? "Semester Replay '26 is Live"
              : anim === "celebration"
                ? "New Milestone Unlocked 🎉"
                : "ClassroomHub Sync Ready",
          subtitle:
            "Experience your full attendance story, top streaks, and bunk milestones — or jump straight into your batch hub.",
          badge:
            anim === "dimensional_rift"
              ? "LIMITED EVENT"
              : anim === "celebration"
                ? "CELEBRATION"
                : "NEW FEATURE",
          imageUrl: "/attendx_app_icon.png",
          ctaLabel: "Explore Now",
          ctaRoute: "/wrap",
          animationType: anim,
          accentColor: "#6ee755",
          showOnce: false,
        });
        return;
      }
    }
    // Priority 3: strictly wait until screen is completely empty after Version (0), Profile (1), and Tour (2)
    if (
      !profileResolved ||
      !tourResolved ||
      activeOverlay !== null ||
      isLocked ||
      isAnimPopupOpen ||
      hasScreenBlockerOpen()
    ) {
      return;
    }

    let lastFetchAt = 0;
    const maybeFetch = (force = false) => {
      if (activeBannerRef.current || hasScreenBlockerOpen()) return;
      if (useOverlayQueueStore.getState().activeOverlay !== null) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      if (!force && now - lastFetchAt < 55_000) return;
      lastFetchAt = now;
      fetchActiveBanners();
    };

    const t = window.setTimeout(() => maybeFetch(true), 450);
    const poll = window.setInterval(() => maybeFetch(false), 60_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") maybeFetch(false);
    };
    const onFocus = () => maybeFetch(false);
    const onRefresh = () => maybeFetch(true);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("attendx-refresh-banners", onRefresh);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("attendx-refresh-banners", onRefresh);
    };
  }, [
    hydrated,
    isAuthenticated,
    disabled,
    versionGateCleared,
    isExcludedRoute,
    profileResolved,
    tourResolved,
    activeOverlay,
    isLocked,
    isAnimPopupOpen,
    hasScreenBlockerOpen,
    claimOverlay,
    releaseOverlay,
    fetchActiveBanners,
  ]);

  useEffect(() => {
    const handleAdminPreview = (ev: Event) => {
      const detail = (ev as CustomEvent<AppBannerItem>).detail;
      if (!detail || !detail.title) return;
      claimOverlay("banner", { force: true });
      setImgFailed(false);
      setRiftOpened(false);
      setActiveBanner({
        ...detail,
        id: detail.id?.startsWith("preview-")
          ? detail.id
          : `preview-live-${Date.now()}`,
        showOnce: false,
      });
    };
    window.addEventListener("attendx-preview-banner", handleAdminPreview);
    return () => window.removeEventListener("attendx-preview-banner", handleAdminPreview);
  }, [claimOverlay]);

  useEffect(() => {
    if (!activeBanner) return;
    if (activeBanner.animationType === "dimensional_rift") {
      riftProgress.set(0);
      setRiftGeo(computeRiftGeometry(0));
      const controls = animate(riftProgress, 1, {
        duration: 0.9,
        ease: [0.16, 1, 0.3, 1],
        onUpdate: (latest) => {
          setRiftGeo(computeRiftGeometry(latest));
        },
      });
      const t = window.setTimeout(() => setRiftOpened(true), 960);
      return () => {
        controls.stop();
        window.clearTimeout(t);
      };
    }
    setRiftOpened(true);
  }, [activeBanner, riftProgress]);

  const closeBanner = useCallback(() => {
    if (activeBanner && !activeBanner.id.startsWith("preview-")) {
      seenInMemoryRef.current.add(activeBanner.id);
      if (activeBanner.showOnce !== false) {
        markBannerSeenLocal(activeBanner.id, userId);
        void persistDismissRemote(activeBanner.id);
      }
    }
    setActiveBanner(null);
    markBannerResolved(true);
  }, [activeBanner, userId, markBannerResolved, persistDismissRemote]);

  useScrollLock(Boolean(activeBanner));

  useEffect(() => {
    if (!activeBanner) return;
    const unregister = useBackHandlerStore.getState().register(() => {
      closeBanner();
      return true;
    });
    return () => unregister();
  }, [activeBanner, closeBanner]);

  const handleCta = () => {
    if (!activeBanner) return;
    const route = activeBanner.ctaRoute;
    closeBanner();
    if (route) {
      if (/^https?:\/\//i.test(route)) {
        window.open(route, "_blank", "noopener,noreferrer");
      } else {
        navigate(route);
      }
    }
  };

  if (!activeBanner || typeof document === "undefined") return null;

  const isRift = activeBanner.animationType === "dimensional_rift";
  const isSpotlight = activeBanner.animationType === "spotlight_card";
  const isCelebration = activeBanner.animationType === "celebration";
  const accent = activeBanner.accentColor || "#6ee755";
  const badgeColor = getReadableBadgeColor(accent, isDarkTheme);
  const ctaTextColor = getCtaTextColor(accent);
  const celebrationPalette = [
    accent,
    "#fbbf24",
    "#34d399",
    "#fb7185",
    "#38bdf8",
    "#a78bfa",
  ];
  const resolvedBannerImageUrl = normalizeBannerImageUrl(activeBanner.imageUrl);

  return createPortal(
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className={`fixed inset-0 z-[10045] flex items-center justify-center p-4 ${
          isDarkTheme ? "bg-black/75" : "bg-slate-950/55"
        } ${riftOpened ? "backdrop-blur-sm" : ""}`}
        onClick={closeBanner}
      >
        {/* Spotlight Overhead Beam & Stage Halo (Light + Dark mode parity) */}
        {isSpotlight && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45 }}
            className="pointer-events-none fixed inset-0 overflow-hidden"
          >
            <motion.div
              initial={{ opacity: 0, scaleY: 0.5, y: -40 }}
              animate={{ opacity: isDarkTheme ? 0.65 : 0.45, scaleY: 1, y: 0 }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              className="absolute left-1/2 -translate-x-1/2 -top-24 w-[min(92vw,540px)] h-[75vh] origin-top"
              style={{
                background: `conic-gradient(from 152deg at 50% 0%, transparent 0deg, ${accent}55 24deg, ${accent}22 44deg, transparent 62deg)`,
                filter: "blur(20px)",
              }}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: [0.35, 0.6, 0.45], scale: [0.95, 1.06, 1] }}
              transition={{ duration: 2.2, repeat: Infinity, repeatType: "mirror" }}
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(92vw,460px)] h-[min(92vw,460px)] rounded-full"
              style={{
                background: `radial-gradient(circle, ${accent}38 0%, transparent 70%)`,
              }}
            />
          </motion.div>
        )}

        {/* Celebration Mode: Confetti Cannon + Shockwave Ring + Twinkling Sparkles */}
        {isCelebration && (
          <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden flex items-center justify-center">
            <motion.div
              key={`wave-${activeBanner.id}`}
              initial={{ scale: 0.35, opacity: 0.9 }}
              animate={{ scale: 2.35, opacity: 0 }}
              transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
              className="w-64 h-64 rounded-full border-4"
              style={{
                borderColor: accent,
                boxShadow: `0 0 36px ${accent}66`,
              }}
            />
            <ConfettiBurst
              key={`confetti-${activeBanner.id}`}
              delayMs={60}
              colors={celebrationPalette}
              count={72}
            />
            <SparkleCluster
              color={isDarkTheme ? accent : badgeColor}
              delay={0.12}
              className="max-w-lg max-h-[540px] m-auto"
            />
          </div>
        )}

        {/* Dimensional Rift Screen-Tear Reveal (single continuous ease curve, 100x100 locked geometry) */}
        {isRift && !riftOpened && (
          <div
            className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
            style={{ transform: "translateZ(0)" }}
          >
            {/* Expanding jagged portal — exact same 0..100 vertices as the SVG borders */}
            <div
              className="absolute inset-0"
              style={{
                clipPath: riftGeo.clipPath,
                willChange: "clip-path",
                transform: "translateZ(0)",
                background: `radial-gradient(circle at 55% 42%, ${accent}44 0%, #07120b 75%)`,
              }}
            >
              {resolvedBannerImageUrl && !imgFailed && (
                <img
                  src={resolvedBannerImageUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover opacity-90"
                />
              )}
            </div>

            {/* Glowing jagged rift edges locked 1:1 to portal clipPath in 0..100 space */}
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 w-full h-full"
              preserveAspectRatio="none"
              style={{ transform: "translateZ(0)" }}
            >
              <path
                d={riftGeo.leftD}
                fill="none"
                stroke={accent}
                strokeOpacity={0.3}
                strokeWidth="16"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={riftGeo.leftD}
                fill="none"
                stroke={accent}
                strokeWidth="4.5"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={riftGeo.rightD}
                fill="none"
                stroke={accent}
                strokeOpacity={0.3}
                strokeWidth="16"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={riftGeo.rightD}
                fill="none"
                stroke={accent}
                strokeWidth="4.5"
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}

        <motion.div
          initial={
            isRift
              ? { opacity: 0, scaleY: 0.15, scaleX: 0.72 }
              : isCelebration
                ? { opacity: 0, y: 36, scale: 0.82, rotate: -1.5 }
                : { opacity: 0, y: 24, scale: 0.92 }
          }
          animate={
            riftOpened
              ? { opacity: 1, scaleY: 1, scaleX: 1, y: 0, scale: 1, rotate: 0 }
              : { opacity: 0, scaleY: 0.15, scaleX: 0.72 }
          }
          transition={
            isCelebration
              ? { type: "spring", stiffness: 330, damping: 19 }
              : { type: "spring", stiffness: 280, damping: 24 }
          }
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 w-full max-w-md max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] flex flex-col rounded-3xl overflow-hidden bg-white text-slate-900 dark:bg-[#0c1410] dark:text-white border border-slate-900/15 dark:border-white/15 shadow-2xl"
          style={{
            boxShadow: isSpotlight
              ? `0 24px 72px -10px rgba(0,0,0,0.6), 0 0 42px ${accent}44, 0 0 0 1px ${accent}55`
              : `0 24px 64px -12px rgba(0,0,0,0.6), 0 0 0 1px ${accent}33`,
          }}
        >
          <button
            onClick={closeBanner}
            aria-label="Close announcement"
            className="absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full bg-white/95 hover:bg-white border border-slate-900/15 text-slate-900 shadow-md dark:bg-black/70 dark:hover:bg-black/90 dark:border-white/20 dark:text-white flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4 text-slate-900 dark:text-white" />
          </button>

          {resolvedBannerImageUrl && !imgFailed ? (
            <div className="relative h-44 sm:h-48 w-full shrink-0 overflow-hidden bg-slate-100 dark:bg-black/60">
              <img
                src={resolvedBannerImageUrl}
                alt={resolveEmojis(activeBanner.title)}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className={
                  resolvedBannerImageUrl.includes("attendx_app_icon")
                    ? "w-full h-full object-contain p-6 bg-white/95 dark:bg-black/40"
                    : "w-full h-full object-cover"
                }
              />
              <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-transparent dark:from-[#0c1410]" />
            </div>
          ) : (
            <div
              className="h-20 w-full shrink-0 relative overflow-hidden"
              style={{
                background: isDarkTheme
                  ? `radial-gradient(circle at 25% 20%, ${accent}40 0%, transparent 72%)`
                  : `radial-gradient(circle at 25% 20%, ${accent}2b 0%, transparent 75%)`,
              }}
            />
          )}

          <div className="p-5 sm:p-6 pt-3 space-y-3.5 overflow-y-auto">
            {activeBanner.badge && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border"
                style={{
                  color: badgeColor,
                  borderColor: `${badgeColor}55`,
                  backgroundColor: isDarkTheme ? `${accent}1a` : `${accent}24`,
                }}
              >
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>{resolveEmojis(activeBanner.badge)}</span>
              </span>
            )}

            <h3 className="text-xl sm:text-2xl font-black tracking-tight leading-snug text-slate-900 dark:text-white">
              {resolveEmojis(activeBanner.title)}
            </h3>

            {activeBanner.subtitle && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-white/75 leading-relaxed">
                {resolveEmojis(activeBanner.subtitle)}
              </p>
            )}

            <div className="pt-1 flex items-center gap-2.5">
              <button
                onClick={handleCta}
                className="flex-1 py-3 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition hover:brightness-95"
                style={{ backgroundColor: accent, color: ctaTextColor }}
              >
                <span style={{ color: ctaTextColor }}>
                  {resolveEmojis(activeBanner.ctaLabel || "Explore")}
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" style={{ color: ctaTextColor }} />
              </button>
              <button
                onClick={closeBanner}
                className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 border border-slate-300/70 text-slate-800 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] dark:border-white/10 dark:text-white/90 font-semibold text-xs cursor-pointer transition"
              >
                Dismiss
              </button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
};

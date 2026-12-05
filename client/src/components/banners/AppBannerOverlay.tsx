import React, { useEffect, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence, useMotionValue, animate } from "framer-motion";
import { X, ArrowRight, Sparkles } from "lucide-react";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useScrollLock } from "../../hooks/useScrollLock";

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

function getSeenBannerIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_BANNERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function markBannerSeen(id: string) {
  try {
    const set = getSeenBannerIds();
    set.add(id);
    localStorage.setItem(SEEN_BANNERS_KEY, JSON.stringify([...set].slice(-50)));
  } catch {}
}

export const AppBannerOverlay: React.FC<{ disabled?: boolean }> = ({ disabled = false }) => {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [activeBanner, setActiveBanner] = useState<AppBannerItem | null>(null);
  const [riftOpened, setRiftOpened] = useState(false);
  const [riftGeo, setRiftGeo] = useState(() => computeRiftGeometry(0));
  const riftProgress = useMotionValue(0);

  const fetchActiveBanners = useCallback(async () => {
    if (!isAuthenticated || disabled) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const res = await api.get("/system/banners/active", {
        silent: true,
        skipToast: true,
        timeout: 5000,
      } as any);
      const list: AppBannerItem[] = Array.isArray(res?.data) ? res.data : [];
      const seen = getSeenBannerIds();
      const next = list.find((b) => (b.showOnce === false ? true : !seen.has(b.id)));
      if (next) {
        setRiftOpened(false);
        setActiveBanner(next);
      }
    } catch {}
  }, [isAuthenticated, disabled]);

  useEffect(() => {
    if (disabled) return;
    if (
      typeof window !== "undefined" &&
      (import.meta.env.DEV || window.location.hostname === "localhost")
    ) {
      const previewType = new URLSearchParams(window.location.search).get("previewBanner");
      if (previewType) {
        const anim = previewType === "spotlight" ? "spotlight_card" : "dimensional_rift";
        setRiftOpened(false);
        setActiveBanner({
          id: `preview-${anim}`,
          title: anim === "dimensional_rift" ? "Semester Replay '26 is Live" : "ClassroomHub Sync Ready",
          subtitle:
            "Experience your full attendance story, top streaks, and bunk milestones — or jump straight into your batch hub.",
          badge: anim === "dimensional_rift" ? "LIMITED EVENT" : "NEW FEATURE",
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
    if (!isAuthenticated) return;
    let lastFetchAt = 0;
    const maybeFetch = (force = false) => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      if (!force && now - lastFetchAt < 55_000) return;
      lastFetchAt = now;
      fetchActiveBanners();
    };

    const t = window.setTimeout(() => maybeFetch(true), 1400);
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
  }, [isAuthenticated, disabled, fetchActiveBanners]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__ATTENDX_BANNER_OPEN__ = Boolean(activeBanner);
      if (!activeBanner) {
        window.dispatchEvent(new CustomEvent("attendx-banner-closed"));
      }
    }
    return () => {
      if (typeof window !== "undefined") {
        (window as any).__ATTENDX_BANNER_OPEN__ = false;
      }
    };
  }, [activeBanner]);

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
    if (activeBanner) {
      markBannerSeen(activeBanner.id);
    }
    setActiveBanner(null);
  }, [activeBanner]);

  useScrollLock(Boolean(activeBanner));

  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as any).__ATTENDX_BANNER_OPEN__ = Boolean(activeBanner);
      if (!activeBanner) {
        window.dispatchEvent(new CustomEvent("attendx-banner-closed"));
      }
    }
    return () => {
      if (typeof window !== "undefined") {
        (window as any).__ATTENDX_BANNER_OPEN__ = false;
      }
    };
  }, [activeBanner]);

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
  const accent = activeBanner.accentColor || "#6ee755";

  return createPortal(
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className={`fixed inset-0 z-[10045] flex items-center justify-center p-4 bg-black/75 ${
          riftOpened ? "backdrop-blur-sm" : ""
        }`}
        onClick={closeBanner}
      >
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
              {activeBanner.imageUrl && (
                <img
                  src={activeBanner.imageUrl}
                  alt=""
                  className="w-full h-full object-contain p-10 sm:p-16 scale-110 opacity-95"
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
              : { opacity: 0, y: 28, scale: 0.94 }
          }
          animate={
            riftOpened
              ? { opacity: 1, scaleY: 1, scaleX: 1, y: 0 }
              : { opacity: 0, scaleY: 0.15, scaleX: 0.72 }
          }
          transition={{ type: "spring", stiffness: 280, damping: 24 }}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-md rounded-3xl overflow-hidden bg-white text-slate-900 dark:bg-[#0c1410] dark:text-white border border-slate-900/15 dark:border-white/15 shadow-2xl"
          style={{
            boxShadow: `0 24px 64px -12px rgba(0,0,0,0.65), 0 0 0 1px ${accent}33`,
          }}
        >
          <button
            onClick={closeBanner}
            aria-label="Close announcement"
            className="absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full bg-white/95 hover:bg-white border border-slate-900/15 text-slate-900 shadow-md dark:bg-black/70 dark:hover:bg-black/90 dark:border-white/20 dark:text-white flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4 text-slate-900 dark:text-white" />
          </button>

          {activeBanner.imageUrl ? (
            <div className="relative h-48 w-full overflow-hidden bg-slate-100 dark:bg-black/40">
              <img
                src={activeBanner.imageUrl}
                alt={activeBanner.title}
                className="w-full h-full object-contain p-4"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-transparent dark:from-[#0c1410]" />
            </div>
          ) : (
            <div
              className="h-24 w-full relative overflow-hidden"
              style={{
                background: `radial-gradient(circle at 25% 20%, ${accent}40 0%, transparent 72%)`,
              }}
            />
          )}

          <div className="p-5 sm:p-6 pt-3 space-y-3.5">
            {activeBanner.badge && (
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border"
                style={{
                  color: accent,
                  borderColor: `${accent}66`,
                  backgroundColor: `${accent}1a`,
                }}
              >
                <Sparkles className="w-3 h-3" />
                {activeBanner.badge}
              </span>
            )}

            <h3 className="text-xl sm:text-2xl font-black tracking-tight leading-snug text-slate-900 dark:text-white">
              {activeBanner.title}
            </h3>

            {activeBanner.subtitle && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-white/75 leading-relaxed">
                {activeBanner.subtitle}
              </p>
            )}

            <div className="pt-1 flex items-center gap-2.5">
              <button
                onClick={handleCta}
                className="flex-1 py-3 px-4 rounded-2xl font-bold text-xs sm:text-sm text-slate-950 flex items-center justify-center gap-2 cursor-pointer transition hover:brightness-95"
                style={{ backgroundColor: accent }}
              >
                <span>{activeBanner.ctaLabel || "Explore"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={closeBanner}
                className="py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] dark:text-white/85 font-semibold text-xs cursor-pointer transition"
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

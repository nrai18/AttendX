import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useCacheStore } from "../../stores/cacheStore";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { formatLocalDate, parseLocalDate } from "../../services/NotificationService";

const EASE_OUT_CUBIC: [number, number, number, number] = [0.22, 1, 0.36, 1];
const DEFAULT_CONFETTI_COLORS = ["#b7f357", "#34d399", "#fbbf24", "#f472b6", "#ffffff"];

/**
 * Word-by-word kinetic headline entrance inspired by BitChord's KineticText.
 * Arrives from slightly above with staggered cubic-out easing.
 */
export const KineticText: React.FC<{
  text: string;
  className?: string;
  startDelay?: number;
  wordStagger?: number;
  as?: "h1" | "h2" | "h3" | "p";
  highlightWord?: string;
  highlightClassName?: string;
}> = ({
  text,
  className = "",
  startDelay = 0.06,
  wordStagger = 0.048,
  as = "h2",
  highlightWord,
  highlightClassName = "text-[#b7f357]",
}) => {
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text]);
  const Tag = as;

  return (
    <Tag className={className}>
      {words.map((word, idx) => {
        const isHighlighted =
          highlightWord &&
          word.toLowerCase().replace(/[^a-z0-9%]/gi, "") ===
            highlightWord.toLowerCase().replace(/[^a-z0-9%]/gi, "");
        return (
          <motion.span
            key={`${word}-${idx}`}
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: 0.38,
              delay: startDelay + idx * wordStagger,
              ease: EASE_OUT_CUBIC,
            }}
            className={`inline-block mr-[0.26em] last:mr-0 ${isHighlighted ? highlightClassName : ""}`}
          >
            {word}
          </motion.span>
        );
      })}
    </Tag>
  );
};

/**
 * BitChord-style CountUp number that smoothly interpolates from 0 to target
 * using easeOutCubic while preserving decimal precision.
 */
export const CountUpNumber: React.FC<{
  value: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  durationMs?: number;
  delayMs?: number;
  className?: string;
}> = ({
  value,
  decimals = 0,
  suffix = "",
  prefix = "",
  durationMs = 950,
  delayMs = 150,
  className = "",
}) => {
  const [display, setDisplay] = useState<number>(0);

  useEffect(() => {
    const target = Number.isFinite(value) ? value : 0;
    let rafId = 0;
    let startTs = 0;
    const timeoutId = window.setTimeout(() => {
      const step = (ts: number) => {
        if (!startTs) startTs = ts;
        const raw = Math.min(1, (ts - startTs) / Math.max(1, durationMs));
        const eased = 1 - Math.pow(1 - raw, 3);
        setDisplay(target * eased);
        if (raw < 1) {
          rafId = window.requestAnimationFrame(step);
        } else {
          setDisplay(target);
        }
      };
      rafId = window.requestAnimationFrame(step);
    }, delayMs);

    return () => {
      window.clearTimeout(timeoutId);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [value, durationMs, delayMs]);

  const formatted =
    decimals > 0
      ? Number(display.toFixed(decimals)).toFixed(decimals)
      : Math.round(display).toString();

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
};

/**
 * BitChord-style Slam reveal: overshoots from large scale down into place.
 */
export const SlamReveal: React.FC<{
  children: React.ReactNode;
  delay?: number;
  fromScale?: number;
  className?: string;
}> = ({ children, delay = 0.2, fromScale = 2.0, className = "" }) => (
  <motion.div
    initial={{ opacity: 0, scale: fromScale }}
    animate={{ opacity: 1, scale: 1 }}
    transition={{
      type: "spring",
      stiffness: 320,
      damping: 20,
      delay,
    }}
    className={className}
  >
    {children}
  </motion.div>
);

/**
 * Slow concentric counter-rotating SVG arcs behind a hero subject or badge,
 * matching BitChord's OrbitRings.
 */
export const OrbitRings: React.FC<{
  color?: string;
  size?: number;
  paused?: boolean;
  className?: string;
}> = ({ color = "#b7f357", size = 250, paused = false, className = "" }) => {
  const half = size / 2;
  const radii = [half * 0.62, half * 0.79, half * 0.96];
  const sweeps = [250, 200, 150];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.78 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.75, ease: EASE_OUT_CUBIC, delay: 0.08 }}
      style={{ width: size, height: size, willChange: "transform, opacity" }}
      className={`pointer-events-none select-none ${className}`}
    >
      {radii.map((r, i) => {
        const circumference = 2 * Math.PI * r;
        const dash = (sweeps[i] / 360) * circumference;
        const opacity = 0.42 - i * 0.11;
        const duration = 18 + i * 7;
        const targetDeg = i % 2 === 0 ? 360 : -360;
        return (
          <motion.svg
            key={i}
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            initial={{ rotate: i * 40 }}
            animate={paused ? undefined : { rotate: i * 40 + targetDeg }}
            transition={
              paused
                ? undefined
                : { duration, repeat: Infinity, ease: "linear" }
            }
            style={{ position: "absolute", inset: 0, willChange: "transform" }}
          >
            <circle
              cx={half}
              cy={half}
              r={r}
              fill="none"
              stroke={color}
              strokeOpacity={opacity}
              strokeWidth={2.2 - i * 0.4}
              strokeLinecap="round"
              strokeDasharray={`${dash} ${circumference}`}
            />
          </motion.svg>
        );
      })}
    </motion.div>
  );
};

/**
 * Lightweight radial confetti burst on a single canvas layer (zero DOM bloat).
 */
export const ConfettiBurst: React.FC<{
  delayMs?: number;
  colors?: string[];
  count?: number;
  paused?: boolean;
  className?: string;
}> = ({
  delayMs = 380,
  colors = DEFAULT_CONFETTI_COLORS,
  count = 46,
  paused = false,
  className = "",
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const colorsRef = useRef(colors);
  colorsRef.current = colors;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(200, rect.width || 320);
    const height = Math.max(200, rect.height || 320);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const palette = colorsRef.current;
    const particles = Array.from({ length: count }, (_, idx) => {
      const s1 = Math.sin(idx * 12.9898) * 43758.5453;
      const s2 = Math.sin(idx * 78.233) * 19341.1234;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      return {
        angle: r1 * Math.PI * 2,
        speed: 0.45 + r2 * 0.75,
        spin: r1 * 360,
        size: 4 + r2 * 6,
        color: palette[idx % palette.length],
        isRect: idx % 2 === 0,
      };
    });

    let rafId = 0;
    let lastTs = 0;
    let elapsedMs = -delayMs;
    const DURATION_S = 1.55;
    const reach = Math.min(width, height) / 2;
    const gravity = reach * 0.9;

    const render = (ts: number) => {
      if (lastTs && !pausedRef.current) {
        elapsedMs += Math.min(64, ts - lastTs);
      }
      lastTs = ts;

      ctx.clearRect(0, 0, width, height);
      if (elapsedMs < 0) {
        rafId = window.requestAnimationFrame(render);
        return;
      }

      const t = elapsedMs / 1000;
      if (t <= DURATION_S) {
        const fade = Math.max(0, 1 - Math.pow(t / DURATION_S, 2));
        const drag = 1 - Math.exp(-t * 3.2);
        ctx.globalAlpha = fade;

        for (const p of particles) {
          const speed = p.speed * reach * 1.65;
          const x = width / 2 + Math.cos(p.angle) * speed * (drag / 3.2);
          const y =
            height / 2 +
            Math.sin(p.angle) * speed * (drag / 3.2) +
            0.5 * gravity * t * t;

          ctx.fillStyle = p.color;
          if (p.isRect) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(((p.spin + t * 520) * Math.PI) / 180);
            ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
            ctx.restore();
          } else {
            ctx.beginPath();
            ctx.arc(x, y, p.size / 2.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        rafId = window.requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 w-full h-full ${className}`}
    />
  );
};

/**
 * BitChord Opener-style 4-digit slam ("2 0 2 6") with sequential spring slam
 * and a micro container shake when the final digit lands.
 */
export const YearSlamHero: React.FC<{
  year: string | number;
  startDelay?: number;
  className?: string;
}> = ({ year, startDelay = 0.16, className = "" }) => {
  const digits = useMemo(() => String(year).slice(0, 4).split(""), [year]);
  const landDelay = startDelay + Math.max(0, digits.length - 1) * 0.11 + 0.16;

  return (
    <motion.div
      animate={{
        x: [0, -4, 4, -2, 2, 0],
        y: [0, 2, -2, 1, 0],
      }}
      transition={{
        delay: landDelay,
        duration: 0.28,
        ease: "easeOut",
      }}
      style={{ willChange: "transform" }}
      className={`flex items-center justify-center gap-0.5 select-none pointer-events-none ${className}`}
    >
      {digits.map((digit, idx) => (
        <motion.span
          key={`${digit}-${idx}`}
          initial={{ opacity: 0, scale: 2.35 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{
            duration: 0.32,
            ease: [0.16, 1.18, 0.32, 1],
            delay: startDelay + idx * 0.11,
          }}
          style={{
            willChange: "transform, opacity",
            textShadow: "0 6px 20px rgba(0,0,0,0.65)",
          }}
          className="inline-block font-black tracking-tighter text-white leading-none"
        >
          {digit}
        </motion.span>
      ))}
    </motion.div>
  );
};

/**
 * Celebratory 4-point twinkling sparkles layered around hero reveals.
 */
export const SparkleCluster: React.FC<{
  color?: string;
  delay?: number;
  paused?: boolean;
  className?: string;
}> = ({ color = "#b7f357", delay = 0.3, paused = false, className = "" }) => {
  const spots = useMemo(
    () => [
      { top: "8%", left: "12%", size: 14, d: 0 },
      { top: "14%", right: "10%", size: 18, d: 0.12 },
      { bottom: "16%", left: "8%", size: 12, d: 0.22 },
      { bottom: "12%", right: "14%", size: 16, d: 0.08 },
      { top: "48%", left: "4%", size: 10, d: 0.18 },
      { top: "44%", right: "5%", size: 11, d: 0.26 },
    ],
    [],
  );

  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {spots.map((sp, i) => (
        <motion.svg
          key={i}
          viewBox="0 0 24 24"
          width={sp.size}
          height={sp.size}
          style={{
            position: "absolute",
            top: sp.top,
            left: sp.left,
            right: sp.right,
            bottom: sp.bottom,
          }}
          initial={{ opacity: 0, scale: 0, rotate: -25 }}
          animate={
            paused
              ? { opacity: 0.75, scale: 1, rotate: 0 }
              : {
                  opacity: [0, 0.95, 0.35, 0.9, 0.45],
                  scale: [0, 1.18, 0.85, 1.05, 0.9],
                  rotate: [0, 15, 0, -10, 0],
                }
          }
          transition={{
            delay: delay + sp.d,
            duration: 2.8 + (i % 3) * 0.5,
            repeat: paused ? 0 : Infinity,
            ease: "easeInOut",
          }}
        >
          <path
            d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z"
            fill={i % 2 === 0 ? color : "#ffffff"}
          />
        </motion.svg>
      ))}
    </div>
  );
};

export type HeatmapCellTone = "green" | "purple" | "red" | "yellow" | "peak" | "boundary" | "empty" | "future" | "out";

export interface HeatmapRow {
  letter: string;
  monthKey: string;
  cells: HeatmapCellTone[];
  peakRangeMask: boolean[];
}

export function buildSemesterHeatmapRows(params: {
  startDate?: string | null;
  endDate?: string | null;
  commencementDate?: string | null;
  lastTeachingDate?: string | null;
  peakDate?: string | null;
  peakStartDate?: string | null;
  peakEndDate?: string | null;
  dayTones?: Record<string, "green" | "purple" | "red" | "yellow">;
  months?: Array<{ monthIso?: string; label: string; pct: number }>;
}): HeatmapRow[] {
  const cacheState = useCacheStore.getState();
  const calendarCache = cacheState.calendar || {};
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const subjectLogsMap = cacheState.subject_logs || {};
  const todayCache = cacheState.today || {};

  // 1. Aggregate logs per YYYY-MM-DD from subject_logs & today caches
  const dayTallies = new Map<string, { present: number; absent: number; off: number }>();
  const seenLogKeys = new Set<string>();
  const recordLog = (dateKey: string, status: string, uniqueId: string) => {
    if (!dateKey || seenLogKeys.has(uniqueId)) return;
    seenLogKeys.add(uniqueId);
    const st = status.toLowerCase();
    const cur = dayTallies.get(dateKey) || { present: 0, absent: 0, off: 0 };
    if (st === "present" || st === "attended" || st === "medical" || st === "od") {
      cur.present += 1;
    } else if (st === "absent" || st === "missed") {
      cur.absent += 1;
    } else if (st === "off" || st === "cancelled") {
      cur.off += 1;
    }
    dayTallies.set(dateKey, cur);
  };

  const toIsoKey = (raw: any): string => {
    if (!raw) return "";
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = parseLocalDate(raw);
    return Number.isNaN(d.getTime()) ? s.slice(0, 10) : formatLocalDate(d);
  };

  for (const entry of Object.values(subjectLogsMap) as any[]) {
    const logs = Array.isArray(entry?.logs) ? entry.logs : [];
    logs.forEach((log: any, idx: number) => {
      const dateKey = toIsoKey(log?.date);
      const uid = String(log?.id || `${dateKey}_${log?.subjectId || log?.subject || ""}_${log?.timetableSlotId || log?.time || idx}`);
      recordLog(dateKey, String(log?.status || ""), uid);
    });
  }
  for (const [rawDateKey, dayEntry] of Object.entries(todayCache) as Array<[string, any]>) {
    const dateKey = toIsoKey(rawDateKey);
    const agenda = Array.isArray(dayEntry?.agenda) ? dayEntry.agenda : [];
    agenda.forEach((item: any, idx: number) => {
      if (!item?.status) return;
      const uid = String(item?.id || `${dateKey}_${item?.subjectId || item?.subjectName || ""}_${item?.timetableSlotId || item?.startTime || idx}`);
      recordLog(dateKey, String(item.status), uid);
    });
  }
  // Read both cache.all_logs and attendanceStore.historyLogs (never short-circuiting on empty [])
  const cachedAllLogs: any[] = Array.isArray(cacheState.all_logs)
    ? cacheState.all_logs
    : Array.isArray((cacheState.all_logs as any)?.logs)
      ? (cacheState.all_logs as any).logs
      : [];
  const storeHistoryLogs: any[] = Array.isArray(useAttendanceStore.getState().historyLogs)
    ? useAttendanceStore.getState().historyLogs
    : [];
  const combinedLogs = cachedAllLogs.length > 0 ? cachedAllLogs : storeHistoryLogs;
  combinedLogs.forEach((log: any, idx: number) => {
    const dateKey = toIsoKey(log?.date || log?.logDate);
    if (!dateKey) return;
    const uid = String(log?.id || `${dateKey}_${log?.subjectId || log?.subject || ""}_${log?.timetableSlotId || log?.time || idx}`);
    recordLog(dateKey, String(log?.status || ""), uid);
  });

  // 2. Also incorporate cached calendar day statuses & authoritative snapshot dayTones
  const cacheDayTone = new Map<string, HeatmapCellTone>();
  if (params.dayTones && typeof params.dayTones === "object") {
    for (const [k, tone] of Object.entries(params.dayTones)) {
      const dateKey = toIsoKey(k);
      if (dateKey && tone) cacheDayTone.set(dateKey, tone);
    }
  }
  for (const calEntry of Object.values(calendarCache) as any[]) {
    const days = Array.isArray(calEntry?.days) ? calEntry.days : [];
    for (const d of days) {
      const dateKey = toIsoKey(d?.date);
      if (!dateKey) continue;
      const st = String(d?.status || "").toLowerCase();
      if (st === "mixed" || st === "partial") cacheDayTone.set(dateKey, "purple");
      else if (st === "present" || st === "attended" || st === "all_present") cacheDayTone.set(dateKey, "green");
      else if (st === "absent" || st === "missed" || st === "all_absent") cacheDayTone.set(dateKey, "red");
      else if (st === "off" || st === "cancelled" || st === "holiday") cacheDayTone.set(dateKey, "yellow");
    }
  }

  // 3. Build complete month list from semester startDate..endDate (or snapshot.months fallback)
  const monthIsos: Array<{ monthIso: string; letter: string }> = [];
  const startRaw = params.startDate ? String(params.startDate).slice(0, 10) : "";
  const endRaw = params.endDate ? String(params.endDate).slice(0, 10) : "";
  if (startRaw && endRaw) {
    const [sy, sm] = startRaw.split("-").map(Number);
    const [ey, em] = endRaw.split("-").map(Number);
    if (sy && sm && ey && em) {
      let y = sy;
      let m = sm;
      let guard = 0;
      while ((y < ey || (y === ey && m <= em)) && guard < 12) {
        const dt = new Date(y, m - 1, 1);
        const letter = dt.toLocaleDateString("en-US", { month: "short" }).slice(0, 1).toUpperCase();
        monthIsos.push({
          monthIso: `${y}-${String(m).padStart(2, "0")}`,
          letter,
        });
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        guard += 1;
      }
    }
  }

  if (monthIsos.length === 0 && params.months && params.months.length > 0) {
    for (const m of params.months) {
      if (m.monthIso) {
        monthIsos.push({
          monthIso: m.monthIso.slice(0, 7),
          letter: m.label.slice(0, 1).toUpperCase(),
        });
      }
    }
  }

  const peakDateKey = params.peakDate ? String(params.peakDate).slice(0, 10) : "";
  const semEvents = Array.isArray(cacheState.semester?.events) ? cacheState.semester.events : [];
  const commEv = semEvents.find((e: any) => /commencement\s+of\s+classes/i.test(String(e?.title || "")));
  const commencementKey = params.commencementDate
    ? String(params.commencementDate).slice(0, 10)
    : commEv?.date
    ? String(commEv.date).slice(0, 10)
    : startRaw;
  const ltdKey = params.lastTeachingDate
    ? String(params.lastTeachingDate).slice(0, 10)
    : endRaw;

  const peakStartKey = params.peakStartDate
    ? String(params.peakStartDate).slice(0, 10)
    : peakDateKey;
  const peakEndKey = params.peakEndDate
    ? String(params.peakEndDate).slice(0, 10)
    : peakDateKey;

  return monthIsos.map(({ monthIso, letter }) => {
    const [y, m] = monthIso.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const cells: HeatmapCellTone[] = [];
    const peakRangeMask: boolean[] = [];

    for (let day = 1; day <= 31; day++) {
      if (day > daysInMonth) {
        cells.push("out");
        peakRangeMask.push(false);
        continue;
      }
      const dateKey = `${monthIso}-${String(day).padStart(2, "0")}`;
      const inPeakSpan = Boolean(
        peakStartKey &&
          peakEndKey &&
          dateKey >= peakStartKey &&
          dateKey <= peakEndKey,
      );
      peakRangeMask.push(inPeakSpan);
      // Keep the day's own inner color even inside the peak span unless it has no tally/cache tone
      if (peakDateKey && dateKey === peakDateKey && !dayTallies.has(dateKey) && !cacheDayTone.has(dateKey)) {
        cells.push("peak");
        continue;
      }
      // Mark Semester Commencement & Last Teaching Day milestones visibly in sky blue
      if ((commencementKey && dateKey === commencementKey) || (ltdKey && dateKey === ltdKey)) {
        cells.push("boundary");
        continue;
      }
      const tally = dayTallies.get(dateKey);
      if (tally) {
        if (tally.present > 0 && tally.absent > 0) {
          cells.push("purple");
        } else if (tally.present > 0) {
          cells.push("green");
        } else if (tally.absent > 0) {
          cells.push("red");
        } else if (tally.off > 0) {
          cells.push("yellow");
        } else {
          cells.push(cacheDayTone.get(dateKey) || "empty");
        }
        continue;
      }

      const cachedTone = cacheDayTone.get(dateKey);
      if (cachedTone && cachedTone !== "empty") {
        cells.push(cachedTone);
        continue;
      }

      // Before commencement, after Last Teaching Day, and weekends without extra classes -> Off (yellow)
      const dow = new Date(y, m - 1, day).getDay();
      const isWeekend = dow === 0 || dow === 6;
      const isBeforeCommencement = Boolean(commencementKey && dateKey < commencementKey);
      const isAfterLtd = Boolean(ltdKey && dateKey > ltdKey);
      if (isWeekend || isBeforeCommencement || isAfterLtd) {
        cells.push("yellow");
      } else if (dateKey > todayIso) {
        cells.push("future");
      } else {
        cells.push("empty");
      }
    }

    return { letter, monthKey: monthIso, cells, peakRangeMask };
  });
}

/**
 * BitChord BusiestDay-style month-by-day contribution heatmap grid.
 * Renders every semester month (31 day columns) with real green, purple, red,
 * yellow, boundary, white unmarked, and eye-opening blinking peak-week cells.
 */
export const SemesterHeatmapGrid: React.FC<{
  startDate?: string | null;
  endDate?: string | null;
  commencementDate?: string | null;
  lastTeachingDate?: string | null;
  peakDate?: string | null;
  peakStartDate?: string | null;
  peakEndDate?: string | null;
  dayTones?: Record<string, "green" | "purple" | "red" | "yellow">;
  months?: Array<{ monthIso?: string; label: string; pct: number }>;
  bestStreakLen: number;
}> = ({
  startDate,
  endDate,
  commencementDate,
  lastTeachingDate,
  peakDate,
  peakStartDate,
  peakEndDate,
  dayTones,
  months,
  bestStreakLen,
}) => {
  const mutationVersion = useCacheStore((s) => s.mutationVersion);
  const allLogsLen = useCacheStore((s) =>
    Array.isArray(s.all_logs)
      ? s.all_logs.length
      : Array.isArray((s.all_logs as any)?.logs)
        ? (s.all_logs as any).logs.length
        : 0,
  );
  const historyLogsLen = useAttendanceStore((s) => (Array.isArray(s.historyLogs) ? s.historyLogs.length : 0));
  const rows = useMemo(
    () =>
      buildSemesterHeatmapRows({
        startDate,
        endDate,
        commencementDate,
        lastTeachingDate,
        peakDate,
        peakStartDate,
        peakEndDate,
        dayTones,
        months,
      }),
    [
      startDate,
      endDate,
      commencementDate,
      lastTeachingDate,
      peakDate,
      peakStartDate,
      peakEndDate,
      dayTones,
      months,
      mutationVersion,
      allLogsLen,
      historyLogsLen,
    ],
  );

  return (
    <div className="rounded-2xl bg-black/35 border border-white/12 p-3 space-y-2 overflow-hidden">
      <style>{`
        @keyframes peakWeekEyeOpen {
          0% { transform: scaleY(0.12) scaleX(0.92); opacity: 0.35; }
          60% { transform: scaleY(1.12) scaleX(1.04); opacity: 1; }
          100% { transform: scaleY(1) scaleX(1); opacity: 1; }
        }
        @keyframes peakWeekBlink {
          0%, 100% {
            box-shadow: 0 0 0 1.5px #fde047, 0 0 9px rgba(253, 224, 71, 0.95);
          }
          50% {
            box-shadow: 0 0 0 1.5px rgba(253, 224, 71, 0.25), 0 0 2px rgba(253, 224, 71, 0.2);
          }
        }
        .peak-week-cell {
          position: relative;
          z-index: 2;
          animation:
            peakWeekEyeOpen 0.45s cubic-bezier(0.22, 1, 0.36, 1) both,
            peakWeekBlink 1.35s ease-in-out 0.45s infinite;
        }
      `}</style>
      <div className="flex items-center justify-between text-[10px] font-mono uppercase text-emerald-200/80">
        <span>SEMESTER PULSE GRID</span>
        <span className="text-white/75">Peak streak: {bestStreakLen}d</span>
      </div>
      <div className="space-y-1">
        {rows.map((row) => (
          <div key={row.monthKey} className="flex items-center gap-1.5">
            <span className="w-3 text-[9px] font-mono font-bold text-white/55 shrink-0">
              {row.letter}
            </span>
            <div
              className="grid gap-[2px] flex-1"
              style={{ gridTemplateColumns: "repeat(31, minmax(0, 1fr))" }}
            >
              {row.cells.map((tone, cIdx) => {
                const isPeakWeekCell = row.peakRangeMask?.[cIdx] && tone !== "out";
                return (
                  <span
                    key={cIdx}
                    className={`aspect-square rounded-[2px] block transition-colors duration-200 ${
                      isPeakWeekCell ? "peak-week-cell" : ""
                    } ${
                      tone === "out"
                        ? "opacity-0"
                        : tone === "peak"
                        ? "bg-gradient-to-br from-yellow-300 via-amber-200 to-lime-300"
                        : tone === "boundary"
                        ? "bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.85)]"
                        : tone === "green"
                        ? "bg-[#6ee755]"
                        : tone === "purple"
                        ? "bg-[#c084fc]"
                        : tone === "red"
                        ? "bg-[#fb7185]"
                        : tone === "yellow"
                        ? "bg-[#fbbf24]"
                        : tone === "future"
                        ? "bg-white/[0.04]"
                        : "bg-white/90"
                    }`}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[9.5px] font-mono text-white/65">
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-[#6ee755]" /> 100%</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-[#c084fc]" /> Mixed</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-[#fb7185]" /> Missed</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-[#fbbf24]" /> Off</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-white/90" /> Unmarked</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-sky-400" /> Start/End</span>
        <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-[2px] bg-gradient-to-br from-yellow-300 via-amber-200 to-lime-300 ring-1 ring-white/80 shadow-[0_0_4px_#fde047]" /> Peak</span>
      </div>
    </div>
  );
};

/**
 * BitChord ReplayYearButton-style TopBar split-flap pill (`REPLAY'26 ▶`).
 * Letters drop in alternating from top/bottom with spring overshoot,
 * rest calmly, and periodically cycle every ~5.5s.
 */
export const ReplayYearPill: React.FC<{
  year?: number;
  onClick: () => void;
  className?: string;
}> = ({ year = new Date().getFullYear(), onClick, className = "" }) => {
  const glyphs = useMemo(
    () => `REPLAY'${String(year % 100).padStart(2, "0")}`.split(""),
    [year],
  );
  const [cycleKey, setCycleKey] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setCycleKey((k) => k + 1);
    }, 5500);
    return () => window.clearInterval(id);
  }, []);

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.94 }}
      className={`inline-flex items-center gap-1 h-6 sm:h-7 px-2 sm:px-2.5 rounded-full bg-[#b7f357] text-[#111509] font-black text-[9.5px] sm:text-[10px] tracking-tight shadow-sm overflow-hidden cursor-pointer shrink-0 select-none ${className}`}
      title="Open Semester Replay"
      aria-label="Open Semester Replay"
    >
      <span key={cycleKey} className="inline-flex items-center overflow-hidden">
        {glyphs.map((ch, idx) => {
          const fromDir = idx % 2 === 0 ? -14 : 14;
          return (
            <motion.span
              key={`${idx}-${ch}`}
              initial={{ y: fromDir, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{
                type: "spring",
                stiffness: 380,
                damping: 22,
                delay: idx * 0.035,
              }}
              className="inline-block leading-none"
            >
              {ch}
            </motion.span>
          );
        })}
      </span>
      <motion.span
        key={`play-${cycleKey}`}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{
          type: "spring",
          stiffness: 420,
          damping: 20,
          delay: glyphs.length * 0.035 + 0.06,
        }}
        className="inline-flex items-center justify-center text-[8px] leading-none"
      >
        ▶
      </motion.span>
    </motion.button>
  );
};

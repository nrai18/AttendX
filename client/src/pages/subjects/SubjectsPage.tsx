import { useCacheStore } from "../../stores/cacheStore";
import { useOfflineStore } from "../../stores/offlineStore";
import React, { useState, useEffect, useRef } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Loader2,
  AlertCircle,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  XCircle,
  Shield,
  LayoutDashboard,
  Sparkles,
} from "lucide-react";
import { PageSkeleton } from "../../components/common/PageSkeleton";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { CreateSemesterModal } from "../../components/semester/CreateSemesterModal";
import { SubjectModal } from "../../components/subjects/SubjectModal";
import { useAuthStore } from "../../stores/authStore";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { useNavigate, useLocation } from "react-router-dom";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import {
  hapticMedium,
  hapticHeavy,
  hapticSelection,
  hapticSuccess,
} from "../../utils/haptics";
import { SoundFX } from "../../utils/soundEffects";
import { triggerDynamicHUD } from "../../components/ui/dynamic-island-hud";
import { confirmDeleteToast } from "../../components/ui/confirm-delete-toast";

interface Subject {
  id: string;
  name: string;
  code?: string;
  faculty?: string;
  colorHex?: string;
  targetAttendance?: number;
  _count?: { attendance: number };
}

interface SubjectStat {
  id: string;
  name: string;
  code?: string;
  colorHex?: string;
  target: number;
  attended: number;
  missed: number;
  off: number;
  total: number;
  percentage: number;
  canMiss: number;
  needAttend: number;
}

const getStatusMessage = (
  stat: SubjectStat,
): { text: string; color: string } => {
  if (stat.total === 0)
    return {
      text: "No classes recorded yet",
      color: "text-foreground dark:text-white/70",
    };
  if (stat.percentage >= stat.target) {
    return stat.canMiss > 0
      ? {
          text: `Can miss ${stat.canMiss} lecture${stat.canMiss > 1 ? "s" : ""}`,
          color: "text-emerald-600 dark:text-emerald-300",
        }
      : {
          text: "Can't miss the next lecture",
          color: "text-amber-700 dark:text-yellow-300",
        };
  }
  return {
    text: `Need to attend ${stat.needAttend} lecture${stat.needAttend > 1 ? "s" : ""}`,
    color: "text-red-600 dark:text-red-300",
  };
};

const StatBadge: React.FC<{ stat: SubjectStat }> = ({ stat }) => {
  const rawPct = Number(stat.percentage);
  const pct = isNaN(rawPct) ? 0 : Math.round(rawPct * 10) / 10;
  const target = Number(stat.target ?? 75);
  const isGood = pct >= target;
  const isWarning = pct >= target && (stat.canMiss ?? 0) === 0;

  let bgColor = isGood
    ? isWarning
      ? "bg-yellow-500/20 border-yellow-500/30"
      : "bg-emerald-500/20 border-emerald-500/30"
    : "bg-red-500/20 border-red-500/30";
  let textColor = isGood
    ? isWarning
      ? "text-amber-600 dark:text-yellow-300"
      : "text-emerald-600 dark:text-emerald-300"
    : "text-red-600 dark:text-red-300";

  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border px-3 py-2 min-w-[72px] ${bgColor}`}
    >
      <span className={`text-xl font-bold leading-none ${textColor}`}>
        {pct}
      </span>
      <div className="w-full h-px bg-black/10 dark:bg-white/10 my-1" />
      <span className={`text-xs font-semibold ${textColor}`}>{target}</span>
    </div>
  );
};

const SubjectCard: React.FC<{
  stat: SubjectStat;
  onEdit: () => void;
  onDelete: () => void;
  isFluttering?: boolean;
  isPopping?: boolean;
}> = ({ stat, onEdit, onDelete, isFluttering, isPopping }) => {
  const navigate = useNavigate();
  const statusMsg = getStatusMessage(stat);
  const pct = stat.percentage;

  // When deleting: render the Break-into-Butterfly Metamorphosis & 3D Flight Rig
  if (isFluttering) {
    return (
      <div
        id={`subject-card-${stat.id}`}
        className="relative w-full pointer-events-none select-none"
        style={{
          minHeight: "135px",
          perspective: "1200px",
          zIndex: 60,
          animation: "cardSlotCollapse 4.0s ease-in-out forwards",
        }}
      >
        {/* Phase 1: Card Physically Breaks into 4 Geometric Shards (0.0s – 0.75s) */}
        <div className="relative w-full h-[135px] overflow-visible">
          {/* Top-Left Shard */}
          <div
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{
              clipPath: "polygon(0 0, 53% 0, 47% 50%, 0 47%)",
              animation:
                "shardBreakTL 0.75s cubic-bezier(0.25, 0.8, 0.25, 1) forwards",
            }}
          >
            <div className="w-full bg-white/70 dark:bg-black/40 backdrop-blur-xl border border-white/60 dark:border-white/10 rounded-2xl p-4 relative shadow-lg">
              <div
                className="absolute top-0 left-0 w-1.5 h-full rounded-l-2xl"
                style={{ backgroundColor: stat.colorHex || "#8b5cf6" }}
              />
              <div className="pl-3 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-bold text-foreground dark:text-white leading-tight truncate">
                      {stat.name}
                    </h3>
                    <p
                      className={`text-xs mt-0.5 font-medium ${statusMsg.color}`}
                    >
                      {statusMsg.text}
                    </p>
                  </div>
                  <StatBadge stat={stat} />
                </div>
                <div className="h-1.5 bg-black/20 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(pct, 100)}%`,
                      backgroundColor:
                        pct >= stat.target
                          ? stat.canMiss === 0
                            ? "#eab308"
                            : "#10b981"
                          : "#ef4444",
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Top-Right Shard */}
          <div
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{
              clipPath: "polygon(53% 0, 100% 0, 100% 53%, 47% 50%)",
              animation:
                "shardBreakTR 0.75s cubic-bezier(0.25, 0.8, 0.25, 1) forwards",
            }}
          >
            <div className="w-full bg-white/70 dark:bg-black/40 backdrop-blur-xl border border-white/60 dark:border-white/10 rounded-2xl p-4 relative shadow-lg">
              <div
                className="absolute top-0 left-0 w-1.5 h-full rounded-l-2xl"
                style={{ backgroundColor: stat.colorHex || "#8b5cf6" }}
              />
              <div className="pl-3 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-bold text-foreground dark:text-white leading-tight truncate">
                      {stat.name}
                    </h3>
                    <p
                      className={`text-xs mt-0.5 font-medium ${statusMsg.color}`}
                    >
                      {statusMsg.text}
                    </p>
                  </div>
                  <StatBadge stat={stat} />
                </div>
                <div className="h-1.5 bg-black/20 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(pct, 100)}%`,
                      backgroundColor:
                        pct >= stat.target
                          ? stat.canMiss === 0
                            ? "#eab308"
                            : "#10b981"
                          : "#ef4444",
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom-Left Shard */}
          <div
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{
              clipPath: "polygon(0 47%, 47% 50%, 50% 100%, 0 100%)",
              animation:
                "shardBreakBL 0.75s cubic-bezier(0.25, 0.8, 0.25, 1) forwards",
            }}
          >
            <div className="w-full bg-white/70 dark:bg-black/40 backdrop-blur-xl border border-white/60 dark:border-white/10 rounded-2xl p-4 relative shadow-lg">
              <div
                className="absolute top-0 left-0 w-1.5 h-full rounded-l-2xl"
                style={{ backgroundColor: stat.colorHex || "#8b5cf6" }}
              />
              <div className="pl-3 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-bold text-foreground dark:text-white leading-tight truncate">
                      {stat.name}
                    </h3>
                    <p
                      className={`text-xs mt-0.5 font-medium ${statusMsg.color}`}
                    >
                      {statusMsg.text}
                    </p>
                  </div>
                  <StatBadge stat={stat} />
                </div>
                <div className="h-1.5 bg-black/20 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(pct, 100)}%`,
                      backgroundColor:
                        pct >= stat.target
                          ? stat.canMiss === 0
                            ? "#eab308"
                            : "#10b981"
                          : "#ef4444",
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom-Right Shard */}
          <div
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{
              clipPath: "polygon(47% 50%, 100% 53%, 100% 100%, 50% 100%)",
              animation:
                "shardBreakBR 0.75s cubic-bezier(0.25, 0.8, 0.25, 1) forwards",
            }}
          >
            <div className="w-full bg-white/70 dark:bg-black/40 backdrop-blur-xl border border-white/60 dark:border-white/10 rounded-2xl p-4 relative shadow-lg">
              <div
                className="absolute top-0 left-0 w-1.5 h-full rounded-l-2xl"
                style={{ backgroundColor: stat.colorHex || "#8b5cf6" }}
              />
              <div className="pl-3 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-bold text-foreground dark:text-white leading-tight truncate">
                      {stat.name}
                    </h3>
                    <p
                      className={`text-xs mt-0.5 font-medium ${statusMsg.color}`}
                    >
                      {statusMsg.text}
                    </p>
                  </div>
                  <StatBadge stat={stat} />
                </div>
                <div className="h-1.5 bg-black/20 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(pct, 100)}%`,
                      backgroundColor:
                        pct >= stat.target
                          ? stat.canMiss === 0
                            ? "#eab308"
                            : "#10b981"
                          : "#ef4444",
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Golden Fracture Crack Lightning Network */}
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 400 140"
            preserveAspectRatio="none"
            style={{ animation: "fractureFlash 0.5s ease-out forwards" }}
          >
            <defs>
              <linearGradient
                id={`fracture-glow-${stat.id}`}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
                <stop offset="50%" stopColor="#FFD700" stopOpacity="0.95" />
                <stop
                  offset="100%"
                  stopColor={stat.colorHex || "#a855f7"}
                  stopOpacity="0.85"
                />
              </linearGradient>
            </defs>
            <path
              d="M 200 0 L 195 25 L 205 50 L 190 75 L 210 100 L 198 120 L 200 140"
              stroke={`url(#fracture-glow-${stat.id})`}
              strokeWidth="3"
              fill="none"
              style={{ filter: "drop-shadow(0 0 8px #FFD700)" }}
            />
            <path
              d="M 195 25 L 140 18 L 80 40 L 0 35"
              stroke={`url(#fracture-glow-${stat.id})`}
              strokeWidth="2.2"
              fill="none"
              style={{ filter: "drop-shadow(0 0 6px #FFD700)" }}
            />
            <path
              d="M 190 75 L 130 90 L 70 80 L 0 95"
              stroke={`url(#fracture-glow-${stat.id})`}
              strokeWidth="2.2"
              fill="none"
              style={{ filter: "drop-shadow(0 0 6px #FFD700)" }}
            />
            <path
              d="M 205 50 L 260 35 L 320 48 L 400 30"
              stroke={`url(#fracture-glow-${stat.id})`}
              strokeWidth="2.2"
              fill="none"
              style={{ filter: "drop-shadow(0 0 6px #FFD700)" }}
            />
            <path
              d="M 210 100 L 270 115 L 340 105 L 400 118"
              stroke={`url(#fracture-glow-${stat.id})`}
              strokeWidth="2.2"
              fill="none"
              style={{ filter: "drop-shadow(0 0 6px #FFD700)" }}
            />
          </svg>
        </div>

        {/* Phase 2: The Metamorphosed 3D Flapping Butterfly Entity (emerges at 0.15s and flies away) */}
        <div
          className="absolute inset-0 flex items-center justify-center pointer-events-none"
          style={{ zIndex: 70 }}
        >
          {/* Flight Trajectory Rig */}
          <div
            className="relative"
            style={{
              animation:
                "butterflyFlightTrajectory 4.0s cubic-bezier(0.25, 0.85, 0.35, 1) forwards",
              transformStyle: "preserve-3d",
              perspective: "1000px",
            }}
          >
            {/* The Butterfly Creature Body + Wings Assembly */}
            <div
              className="relative flex items-center justify-center"
              style={{
                width: "140px",
                height: "110px",
                transformStyle: "preserve-3d",
              }}
            >
              {/* LEFT WING (Forewing + Hindwing) with 3D Flapping */}
              <div
                className="absolute top-0 right-1/2 w-[75px] h-[110px]"
                style={{
                  transformOrigin: "right 55%",
                  transformStyle: "preserve-3d",
                  animation:
                    "butterflyWingFlapLeft 0.18s ease-in-out infinite alternate",
                  filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.35))",
                }}
              >
                <svg
                  viewBox="0 0 100 130"
                  className="w-full h-full"
                  style={{ overflow: "visible" }}
                >
                  <defs>
                    <linearGradient
                      id={`b-wing-l-grad-${stat.id}`}
                      x1="100%"
                      y1="50%"
                      x2="0%"
                      y2="50%"
                    >
                      <stop
                        offset="0%"
                        stopColor="#ffffff"
                        stopOpacity="0.95"
                      />
                      <stop
                        offset="25%"
                        stopColor={stat.colorHex || "#a855f7"}
                        stopOpacity="0.92"
                      />
                      <stop
                        offset="65%"
                        stopColor="#38bdf8"
                        stopOpacity="0.85"
                      />
                      <stop
                        offset="100%"
                        stopColor="#1e1b4b"
                        stopOpacity="0.95"
                      />
                    </linearGradient>
                    <radialGradient
                      id={`b-cell-l-grad-${stat.id}`}
                      cx="60%"
                      cy="50%"
                      r="50%"
                    >
                      <stop
                        offset="0%"
                        stopColor="#fef08a"
                        stopOpacity="0.95"
                      />
                      <stop
                        offset="50%"
                        stopColor={stat.colorHex || "#a855f7"}
                        stopOpacity="0.75"
                      />
                      <stop
                        offset="100%"
                        stopColor="#0f172a"
                        stopOpacity="0.9"
                      />
                    </radialGradient>
                  </defs>

                  {/* Forewing Outer Contour */}
                  <path
                    d="M 98 62 C 92 40, 78 15, 42 2 C 20 -4, 4 12, 6 36 C 8 52, 22 66, 48 72 C 72 78, 92 68, 98 62 Z"
                    fill={`url(#b-wing-l-grad-${stat.id})`}
                    stroke="#ffffff"
                    strokeWidth="1.4"
                  />
                  {/* Forewing Translucent Inner Cell */}
                  <path
                    d="M 95 60 C 88 42, 72 20, 44 10 C 26 16, 18 28, 20 42 C 22 56, 38 64, 60 67 C 80 70, 90 64, 95 60 Z"
                    fill={`url(#b-cell-l-grad-${stat.id})`}
                    opacity="0.88"
                  />
                  {/* Forewing Intricate Structural Veins */}
                  <path
                    d="M 96 62 Q 60 30, 42 4"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    strokeOpacity="0.9"
                    fill="none"
                  />
                  <path
                    d="M 75 42 Q 40 25, 12 20"
                    stroke="#ffffff"
                    strokeWidth="1.1"
                    strokeOpacity="0.85"
                    fill="none"
                  />
                  <path
                    d="M 68 50 Q 35 42, 8 38"
                    stroke="#ffffff"
                    strokeWidth="1.1"
                    strokeOpacity="0.85"
                    fill="none"
                  />
                  <path
                    d="M 72 58 Q 45 58, 18 56"
                    stroke="#ffffff"
                    strokeWidth="1.1"
                    strokeOpacity="0.85"
                    fill="none"
                  />

                  {/* Hindwing Outer Contour (Bottom Lobe) */}
                  <path
                    d="M 96 66 C 85 75, 65 88, 50 105 C 38 120, 22 128, 14 116 C 6 104, 12 88, 25 78 C 45 64, 75 62, 96 66 Z"
                    fill={`url(#b-wing-l-grad-${stat.id})`}
                    stroke="#ffffff"
                    strokeWidth="1.4"
                  />
                  {/* Hindwing Translucent Cell */}
                  <path
                    d="M 92 68 C 80 78, 62 90, 48 104 C 38 114, 26 118, 20 110 C 16 100, 20 88, 32 80 C 48 70, 72 66, 92 68 Z"
                    fill={`url(#b-cell-l-grad-${stat.id})`}
                    opacity="0.88"
                  />
                  {/* Hindwing Veins */}
                  <path
                    d="M 94 68 Q 60 85, 26 112"
                    stroke="#ffffff"
                    strokeWidth="1.3"
                    strokeOpacity="0.85"
                    fill="none"
                  />
                  <path
                    d="M 70 78 Q 45 92, 16 95"
                    stroke="#ffffff"
                    strokeWidth="1.0"
                    strokeOpacity="0.85"
                    fill="none"
                  />

                  {/* Pearlescent Bioluminescent Margin Spots */}
                  <circle
                    cx="8"
                    cy="24"
                    r="2.4"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="10"
                    cy="38"
                    r="2.4"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="16"
                    cy="54"
                    r="2.4"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="15"
                    cy="114"
                    r="2.2"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="28"
                    cy="122"
                    r="2.2"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                </svg>
              </div>

              {/* RIGHT WING (Forewing + Hindwing) with Mirrored 3D Flapping */}
              <div
                className="absolute top-0 left-1/2 w-[75px] h-[110px]"
                style={{
                  transformOrigin: "left 55%",
                  transformStyle: "preserve-3d",
                  animation:
                    "butterflyWingFlapRight 0.18s ease-in-out infinite alternate",
                  filter: "drop-shadow(0 6px 14px rgba(0,0,0,0.35))",
                }}
              >
                <svg
                  viewBox="0 0 100 130"
                  className="w-full h-full -scale-x-100"
                  style={{ overflow: "visible" }}
                >
                  <defs>
                    <linearGradient
                      id={`b-wing-r-grad-${stat.id}`}
                      x1="100%"
                      y1="50%"
                      x2="0%"
                      y2="50%"
                    >
                      <stop
                        offset="0%"
                        stopColor="#ffffff"
                        stopOpacity="0.95"
                      />
                      <stop
                        offset="25%"
                        stopColor={stat.colorHex || "#a855f7"}
                        stopOpacity="0.92"
                      />
                      <stop
                        offset="65%"
                        stopColor="#38bdf8"
                        stopOpacity="0.85"
                      />
                      <stop
                        offset="100%"
                        stopColor="#1e1b4b"
                        stopOpacity="0.95"
                      />
                    </linearGradient>
                    <radialGradient
                      id={`b-cell-r-grad-${stat.id}`}
                      cx="60%"
                      cy="50%"
                      r="50%"
                    >
                      <stop
                        offset="0%"
                        stopColor="#fef08a"
                        stopOpacity="0.95"
                      />
                      <stop
                        offset="50%"
                        stopColor={stat.colorHex || "#a855f7"}
                        stopOpacity="0.75"
                      />
                      <stop
                        offset="100%"
                        stopColor="#0f172a"
                        stopOpacity="0.9"
                      />
                    </radialGradient>
                  </defs>

                  {/* Forewing Outer Contour */}
                  <path
                    d="M 98 62 C 92 40, 78 15, 42 2 C 20 -4, 4 12, 6 36 C 8 52, 22 66, 48 72 C 72 78, 92 68, 98 62 Z"
                    fill={`url(#b-wing-r-grad-${stat.id})`}
                    stroke="#ffffff"
                    strokeWidth="1.4"
                  />
                  {/* Forewing Translucent Inner Cell */}
                  <path
                    d="M 95 60 C 88 42, 72 20, 44 10 C 26 16, 18 28, 20 42 C 22 56, 38 64, 60 67 C 80 70, 90 64, 95 60 Z"
                    fill={`url(#b-cell-r-grad-${stat.id})`}
                    opacity="0.88"
                  />
                  {/* Forewing Intricate Structural Veins */}
                  <path
                    d="M 96 62 Q 60 30, 42 4"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    strokeOpacity="0.9"
                    fill="none"
                  />
                  <path
                    d="M 75 42 Q 40 25, 12 20"
                    stroke="#ffffff"
                    strokeWidth="1.1"
                    strokeOpacity="0.85"
                    fill="none"
                  />
                  <path
                    d="M 68 50 Q 35 42, 8 38"
                    stroke="#ffffff"
                    strokeWidth="1.1"
                    strokeOpacity="0.85"
                    fill="none"
                  />
                  <path
                    d="M 72 58 Q 45 58, 18 56"
                    stroke="#ffffff"
                    strokeWidth="1.1"
                    strokeOpacity="0.85"
                    fill="none"
                  />

                  {/* Hindwing Outer Contour (Bottom Lobe) */}
                  <path
                    d="M 96 66 C 85 75, 65 88, 50 105 C 38 120, 22 128, 14 116 C 6 104, 12 88, 25 78 C 45 64, 75 62, 96 66 Z"
                    fill={`url(#b-wing-r-grad-${stat.id})`}
                    stroke="#ffffff"
                    strokeWidth="1.4"
                  />
                  {/* Hindwing Translucent Cell */}
                  <path
                    d="M 92 68 C 80 78, 62 90, 48 104 C 38 114, 26 118, 20 110 C 16 100, 20 88, 32 80 C 48 70, 72 66, 92 68 Z"
                    fill={`url(#b-cell-r-grad-${stat.id})`}
                    opacity="0.88"
                  />
                  {/* Hindwing Veins */}
                  <path
                    d="M 94 68 Q 60 85, 26 112"
                    stroke="#ffffff"
                    strokeWidth="1.3"
                    strokeOpacity="0.85"
                    fill="none"
                  />
                  <path
                    d="M 70 78 Q 45 92, 16 95"
                    stroke="#ffffff"
                    strokeWidth="1.0"
                    strokeOpacity="0.85"
                    fill="none"
                  />

                  {/* Pearlescent Bioluminescent Margin Spots */}
                  <circle
                    cx="8"
                    cy="24"
                    r="2.4"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="10"
                    cy="38"
                    r="2.4"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="16"
                    cy="54"
                    r="2.4"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="15"
                    cy="114"
                    r="2.2"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                  <circle
                    cx="28"
                    cy="122"
                    r="2.2"
                    fill="#ffffff"
                    filter="drop-shadow(0 0 3px #fff)"
                  />
                </svg>
              </div>

              {/* CENTRAL BUTTERFLY BODY & CURVED ANTENNAE */}
              <div
                className="absolute z-30 flex flex-col items-center pointer-events-none"
                style={{
                  top: "16px",
                  left: "50%",
                  transform: "translateX(-50%)",
                }}
              >
                {/* Curved Antennae with Glowing Golden Tips */}
                <div className="relative w-10 h-7 flex justify-between px-0.5 -mb-1">
                  <div className="relative w-4 h-6">
                    <svg viewBox="0 0 20 30" className="w-full h-full">
                      <path
                        d="M 18 28 Q 14 12, 4 4"
                        stroke="#fde047"
                        strokeWidth="1.8"
                        fill="none"
                      />
                      <circle
                        cx="4"
                        cy="4"
                        r="2.5"
                        fill="#FFD700"
                        style={{ filter: "drop-shadow(0 0 5px #FFD700)" }}
                      />
                    </svg>
                  </div>
                  <div className="relative w-4 h-6">
                    <svg
                      viewBox="0 0 20 30"
                      className="w-full h-full -scale-x-100"
                    >
                      <path
                        d="M 18 28 Q 14 12, 4 4"
                        stroke="#fde047"
                        strokeWidth="1.8"
                        fill="none"
                      />
                      <circle
                        cx="4"
                        cy="4"
                        r="2.5"
                        fill="#FFD700"
                        style={{ filter: "drop-shadow(0 0 5px #FFD700)" }}
                      />
                    </svg>
                  </div>
                </div>

                {/* Head */}
                <div
                  className="w-3.5 h-3.5 rounded-full shadow-md -mb-1 z-10"
                  style={{
                    background:
                      "radial-gradient(circle at 35% 35%, #fef08a, #ca8a04, #1c1917)",
                    boxShadow: "0 0 8px rgba(253, 224, 71, 0.9)",
                  }}
                />

                {/* Thorax */}
                <div
                  className="w-4 h-7 rounded-full shadow-lg relative -mb-1 z-10"
                  style={{
                    background: `linear-gradient(to bottom, #ca8a04, ${stat.colorHex || "#a855f7"}, #1e1b4b)`,
                    boxShadow: "0 0 10px rgba(255, 215, 0, 0.7)",
                  }}
                >
                  <div className="w-1.5 h-1.5 rounded-full bg-white/70 mx-auto mt-1" />
                </div>

                {/* Segmented Abdomen */}
                <div
                  className="w-2.5 h-10 rounded-full shadow-md flex flex-col items-center justify-between py-1"
                  style={{
                    background:
                      "linear-gradient(to bottom, #1e1b4b, #3b82f6, #0f172a)",
                  }}
                >
                  <div className="w-1.5 h-0.5 rounded-full bg-amber-400/80" />
                  <div className="w-1.5 h-0.5 rounded-full bg-amber-400/70" />
                  <div className="w-1 h-0.5 rounded-full bg-amber-400/60" />
                </div>
              </div>
            </div>

            {/* Glowing Stardust Fairy Dust Stream */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none w-32 h-32">
              {[
                {
                  delay: "0.1s",
                  left: "25%",
                  top: "70%",
                  size: "5px",
                  color: "#FFD700",
                },
                {
                  delay: "0.4s",
                  left: "75%",
                  top: "60%",
                  size: "6px",
                  color: stat.colorHex || "#a855f7",
                },
                {
                  delay: "0.7s",
                  left: "45%",
                  top: "85%",
                  size: "4px",
                  color: "#38bdf8",
                },
                {
                  delay: "1.0s",
                  left: "65%",
                  top: "75%",
                  size: "5px",
                  color: "#f43f5e",
                },
                {
                  delay: "1.3s",
                  left: "30%",
                  top: "95%",
                  size: "6px",
                  color: "#FFD700",
                },
                {
                  delay: "1.6s",
                  left: "80%",
                  top: "85%",
                  size: "4px",
                  color: "#ffffff",
                },
                {
                  delay: "1.9s",
                  left: "50%",
                  top: "90%",
                  size: "5px",
                  color: "#38bdf8",
                },
              ].map((spark, i) => (
                <div
                  key={i}
                  className="absolute rounded-full"
                  style={{
                    left: spark.left,
                    top: spark.top,
                    width: spark.size,
                    height: spark.size,
                    backgroundColor: spark.color,
                    boxShadow: `0 0 10px ${spark.color}`,
                    animation: `butterflySparkDrift 1.6s ease-out ${spark.delay} infinite`,
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      id={`subject-card-${stat.id}`}
      onClick={() => {
        hapticSelection();
        navigate(`/subjects/${stat.id}`);
      }}
      style={
        isPopping
          ? {
              animation:
                "sparkPopEnter 4.0s cubic-bezier(0.16, 1, 0.3, 1) forwards",
              zIndex: 10,
            }
          : undefined
      }
      className="bg-white/60 dark:bg-black/30 backdrop-blur-xl border border-white/60 dark:border-white/10 rounded-2xl p-4 hover:border-white/80 dark:hover:border-white/40 transition-all group relative overflow-hidden cursor-pointer shadow-lg"
    >
      <div
        className="absolute top-0 left-0 w-1.5 h-full rounded-l-2xl"
        style={{ backgroundColor: stat.colorHex || "#8b5cf6" }}
      />
      <div className="pl-3 space-y-3">
        {/* Top row: name + badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <h3 className="text-base font-bold text-foreground dark:text-white leading-tight transition-colors break-words">
              {stat.name}
            </h3>
            <p className={`text-xs mt-0.5 font-medium ${statusMsg.color}`}>
              {statusMsg.text}
            </p>
          </div>
          <StatBadge stat={stat} />
        </div>

        {/* Progress bar */}
        <div className="h-1.5 bg-black/20 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${Math.min(pct, 100)}%`,
              backgroundColor:
                pct >= stat.target
                  ? stat.canMiss === 0
                    ? "#eab308"
                    : "#10b981"
                  : "#ef4444",
            }}
          />
        </div>

        {/* Stats row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
              Att:{" "}
              <span className="text-foreground font-semibold">
                {Number(stat.attended) || 0}
              </span>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block" />
              Miss:{" "}
              <span className="text-foreground font-semibold">
                {typeof stat.missed === "number" && !isNaN(stat.missed)
                  ? stat.missed
                  : Math.max(
                      0,
                      (Number(stat.total) || 0) - (Number(stat.attended) || 0),
                    )}
              </span>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />
              Off:{" "}
              <span className="text-foreground font-semibold">
                {typeof stat.off === "number" && !isNaN(stat.off)
                  ? stat.off
                  : 0}
              </span>
            </span>
            <span className="text-foreground dark:text-white/70">
              Tot:{" "}
              <span className="text-foreground font-semibold">
                {Number(stat.total) || 0}
              </span>
            </span>
          </div>
          {/* Edit/Delete — always visible on mobile (no hover on touch), revealed on hover for desktop */}
          <div className="flex items-center gap-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
            <button
              onClick={(e) => {
                e.stopPropagation();
                hapticMedium();
                onEdit();
              }}
              className="p-2 sm:p-1.5 rounded-xl bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/20 text-muted-foreground hover:text-foreground active:scale-90 transition-all border border-black/5 dark:border-white/10"
              title="Edit Subject"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                hapticHeavy();
                onDelete();
              }}
              className="p-2 sm:p-1.5 rounded-xl bg-black/5 dark:bg-white/10 hover:bg-rose-500/20 text-muted-foreground hover:text-rose-500 active:scale-90 transition-all border border-black/5 dark:border-white/10"
              title="Remove Subject"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const sanitizeSubjectStat = (s: any): SubjectStat => {
  const att = Number(s?.attended) || 0;
  const tot = Number(s?.total) || 0;
  const rawMissed =
    typeof s?.missed === "number" && !isNaN(s.missed)
      ? s.missed
      : Math.max(0, tot - att);
  const missed = isNaN(rawMissed)
    ? Math.max(0, tot - att)
    : Math.max(0, rawMissed);
  const rawOff = typeof s?.off === "number" && !isNaN(s.off) ? s.off : 0;
  const off = isNaN(rawOff) ? 0 : Math.max(0, rawOff);
  const pct = tot > 0 ? (att / tot) * 100 : Number(s?.percentage) || 0;
  const target = Number(s?.target ?? useAuthStore.getState().user?.targetAttendance ?? 75);

  const canMiss =
    tot > 0 && target > 0 && 100 * att >= target * tot
      ? Math.floor((100 * att - target * tot) / target)
      : 0;
  const needAttend =
    tot > 0 && target < 100 && 100 * att < target * tot
      ? Math.ceil((target * tot - 100 * att) / (100 - target))
      : 0;

  return {
    ...s,
    id: s?.id || s?.subjectId || "",
    name: s?.name || s?.subjectName || "Subject",
    code: s?.code || s?.subjectCode || "",
    colorHex: s?.colorHex || "#8b5cf6",
    attended: att,
    missed,
    off,
    total: tot,
    percentage: isNaN(pct) ? 0 : Number(pct.toFixed(1)),
    target,
    canMiss,
    needAttend,
  };
};

export const SubjectsPage = () => {
  const cachedSubjectsData = useCacheStore((state) => state.subjects);
  const setCache = useCacheStore((state) => state.setCache);
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const storeSubjects = useAttendanceStore.getState().subjects;
  const storeSemId =
    useAttendanceStore.getState().activeSemesterId ||
    useCacheStore.getState().semester?.activeSemester?.id ||
    null;
  const [subjectStats, setSubjectStats] = useState<SubjectStat[]>(() => {
    const storeActive = storeSubjects?.filter((s: any) => (Number(s.total) || 0) > 0);
    if (storeActive && storeActive.length > 0) {
      return storeActive.map(sanitizeSubjectStat);
    }
    const raw =
      cachedSubjectsData?.stats ||
      (storeSubjects?.length ? (storeSubjects as any) : []);
    return Array.isArray(raw) ? raw.map(sanitizeSubjectStat) : [];
  });
  const [subjects, setSubjects] = useState<Subject[]>(() => {
    const cachedSubs = cachedSubjectsData?.subjects;
    if (Array.isArray(cachedSubs) && cachedSubs.length > 0) return cachedSubs;
    const cachedStatsList = cachedSubjectsData?.stats;
    if (Array.isArray(cachedStatsList) && cachedStatsList.length > 0) {
      return cachedStatsList.map(sanitizeSubjectStat) as any;
    }
    return storeSubjects?.length ? (storeSubjects as any) : [];
  });
  const [isLoading, setIsLoading] = useState(
    () => !cachedSubjectsData && (!storeSubjects || storeSubjects.length === 0),
  );
  const [isAdding, setIsAdding] = useState(false);
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [flutterDeletingSubjectId, setFlutterDeletingSubjectId] = useState<
    string | null
  >(null);
  const [dyingSubjects, setDyingSubjects] = useState<
    Array<{ stat: SubjectStat; sub?: Subject; index: number }>
  >([]);
  const [poppingSubjectId, setPoppingSubjectId] = useState<string | null>(null);
  const [activeSemesterId, setActiveSemesterId] = useState<string | null>(
    () => cachedSubjectsData?.activeSemesterId || storeSemId,
  );
  const [isCreateSemesterOpen, setIsCreateSemesterOpen] = useState(false);
  const location = useLocation();
  const deletedSubjectIdsRef = useRef<Set<string>>(new Set());
  const fetchSeqRef = useRef<number>(0);

  useEffect(() => {
    if (location.hash === "#add-subject") {
      setIsAdding(true);
    }
  }, [location.hash]);

  useEffect(() => {
    const unregister = useBackHandlerStore.getState().register(() => {
      if (isAdding) {
        setIsAdding(false);
        setEditingSubject(null);
        return true;
      }
      if (isCreateSemesterOpen) {
        setIsCreateSemesterOpen(false);
        return true;
      }
      return false;
    });
    return () => unregister();
  }, [isAdding, isCreateSemesterOpen]);

  const fetchData = async () => {
    const mySeq = ++fetchSeqRef.current;
    try {
      if (
        !cachedSubjectsData &&
        subjects.length === 0 &&
        (!storeSubjects || storeSubjects.length === 0)
      ) {
        setIsLoading(true);
      }
      const knownSemId =
        activeSemesterId ||
        cachedSubjectsData?.activeSemesterId ||
        useAttendanceStore.getState().activeSemesterId ||
        useCacheStore.getState().semester?.activeSemester?.id ||
        null;

      // OFFLINE FIRST: When device is offline, skip network roundtrips and resolve from cache
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const cache = useCacheStore.getState().subjects;
        const attState = useAttendanceStore.getState();
        const fallbackSubs =
          cache?.subjects && cache.subjects.length > 0
            ? cache.subjects
            : cache?.stats && cache.stats.length > 0
              ? cache.stats
              : attState.subjects || [];
        const fallbackStats =
          cache?.stats && cache.stats.length > 0
            ? cache.stats
            : attState.subjects || [];
        const validCacheSubs = fallbackSubs.filter(
          (s: any) => !deletedSubjectIdsRef.current.has(s.id),
        );
        const validCacheStats = fallbackStats
          .filter((s: any) => !deletedSubjectIdsRef.current.has(s.id))
          .map(sanitizeSubjectStat);
        setSubjects(validCacheSubs);
        setSubjectStats(validCacheStats);
        if (cache?.activeSemesterId || attState.activeSemesterId) {
          setActiveSemesterId(cache?.activeSemesterId || attState.activeSemesterId);
        }
        setIsLoading(false);
        return;
      }

      // Safe Parallel Resolution: Use Promise.allSettled to protect against partial network drops
      const [subjectsSettled, semesterSettled, statsSettled] =
        await Promise.allSettled([
          api.get("/subjects"),
          api.get("/semesters/active"),
          knownSemId
            ? api.get(`/attendance/stats?semesterId=${knownSemId}`)
            : Promise.resolve(null),
        ]);

      if (mySeq !== fetchSeqRef.current) return;

      const subjectsRes =
        subjectsSettled.status === "fulfilled" ? subjectsSettled.value : null;
      const semesterRes =
        semesterSettled.status === "fulfilled" ? semesterSettled.value : null;
      const parallelStatsRes =
        statsSettled.status === "fulfilled" ? statsSettled.value : null;

      // CRITICAL 500 / TIMEOUT RESILIENCE: Only accept [] if server genuinely returned an array; fallback on network/500 failure
      let validServer: any[] = [];
      const hasAuthoritativeSubjects = Boolean(
        subjectsRes && Array.isArray(subjectsRes.data),
      );
      if (hasAuthoritativeSubjects) {
        validServer = subjectsRes!.data.filter(
          (s: any) => !deletedSubjectIdsRef.current.has(s.id),
        );
      } else {
        const cachedSubs =
          useCacheStore.getState().subjects?.subjects ||
          useCacheStore.getState().subjects?.stats ||
          useAttendanceStore.getState().subjects ||
          [];
        validServer = (Array.isArray(cachedSubs) ? cachedSubs : []).filter(
          (s: any) => !deletedSubjectIdsRef.current.has(s.id),
        );
      }

      const serverIds = new Set(validServer.map((s: any) => s.id));

      if (hasAuthoritativeSubjects || validServer.length > 0) {
        setSubjects((prev) => {
          const recentLocals = prev.filter(
            (p: any) =>
              !serverIds.has(p.id) &&
              !deletedSubjectIdsRef.current.has(p.id) &&
              Date.now() - ((p as any)._localCreatedAt || 0) < 15000,
          );
          return [...recentLocals, ...validServer].sort((a: any, b: any) =>
            (a.name || "").localeCompare(b.name || ""),
          );
        });
      }

      let semester = semesterRes?.data;
      if (!semester) {
        semester =
          useCacheStore.getState().semester?.activeSemester ||
          (useAttendanceStore.getState().hasActiveSemester
            ? { id: useAttendanceStore.getState().activeSemesterId }
            : null);
      }

      if (semester && semester.id) {
        setActiveSemesterId(semester.id);
        let statsData: any = null;
        if (parallelStatsRes && knownSemId === semester.id) {
          statsData = parallelStatsRes.data;
        } else {
          try {
            const freshStats = await api.get(`/attendance/stats?semesterId=${semester.id}`);
            statsData = freshStats.data;
          } catch (e) {
            console.warn("[SubjectsPage] Failed to fetch fresh stats (500/timeout), using fallback:", e);
          }
        }

        if (mySeq !== fetchSeqRef.current) return;

        const hasPendingMutations = useOfflineStore
          .getState()
          .queue.some(
            (q: any) =>
              q.url?.includes("/attendance/mark") ||
              q.url?.includes("/attendance/mark-day") ||
              q.url?.includes("/subjects"),
          );

        let validStats: any[] = [];
        const hasAuthoritativeStats = Boolean(statsData && !hasPendingMutations);
        if (hasAuthoritativeStats) {
          const rawStats = Array.isArray(statsData)
            ? statsData
            : statsData?.subjects || [];
          validStats = rawStats
            .filter((s: any) => !deletedSubjectIdsRef.current.has(s.id))
            .map(sanitizeSubjectStat);
        } else {
          const cachedStats =
            useCacheStore.getState().subjects?.stats ||
            useAttendanceStore.getState().subjects ||
            [];
          validStats = (Array.isArray(cachedStats) ? cachedStats : [])
            .filter((s: any) => !deletedSubjectIdsRef.current.has(s.id))
            .map(sanitizeSubjectStat);
        }

        if (hasAuthoritativeStats || validStats.length > 0) {
          setSubjectStats(validStats);
          if (hasAuthoritativeStats) {
            useAttendanceStore
              .getState()
              .syncSubjectStats(validStats, semester.id, statsData?.simulationBounds);
          }
          const existingCachedSubs = useCacheStore.getState().subjects?.subjects || [];
          const nextCachedSubs =
            hasAuthoritativeSubjects && validServer.length > 0
              ? validServer
              : validServer.length > 0
                ? validServer
                : existingCachedSubs.length > 0
                  ? existingCachedSubs
                  : validServer;
          setCache("subjects", {
            subjects: nextCachedSubs,
            stats: validStats,
            activeSemesterId: semester.id,
          });
        }
      } else if (semesterSettled.status === "fulfilled" && !semesterRes?.data) {
        // Only wipe if server explicitly 200 OK confirmed NO active semester
        setActiveSemesterId(null);
        setSubjectStats([]);
        setCache("subjects", {
          subjects: validServer,
          stats: [],
          activeSemesterId: null,
        });
      }
    } catch (error) {
      if (mySeq !== fetchSeqRef.current) return;
      console.error("Failed to fetch subjects:", error);
      const cache = useCacheStore.getState().subjects;
      const attendanceState = useAttendanceStore.getState();
      const storeActive = (attendanceState.subjects || []).filter(
        (s: any) => (Number(s.total) || 0) > 0 && !deletedSubjectIdsRef.current.has(s.id)
      );
      const allLogs = useCacheStore.getState().subject_logs?.["all"]?.logs || attendanceState.historyLogs || [];

      if (cache && cache.activeSemesterId) {
        const validCacheSubs = (cache.subjects || []).filter(
          (s: any) => !deletedSubjectIdsRef.current.has(s.id),
        );
        let validCacheStats = (cache.stats || [])
          .filter((s: any) => !deletedSubjectIdsRef.current.has(s.id))
          .map(sanitizeSubjectStat);

        // Self-heal: If cached stats are wiped (0 classes), rebuild from attendanceStore or logs
        const cacheTotalClasses = validCacheStats.reduce((acc: number, s: any) => acc + (s.total || 0), 0);
        if (cacheTotalClasses === 0 && storeActive.length > 0) {
          validCacheStats = storeActive.map(sanitizeSubjectStat);
        } else if (cacheTotalClasses === 0 && allLogs.length > 0) {
          validCacheStats = validCacheSubs.map((sub: any) => {
            const subLogs = allLogs.filter((l: any) => l.subjectId === sub.id || l.subject?.id === sub.id);
            let att = 0; let tot = 0; let missed = 0; let off = 0;
            subLogs.forEach((l: any) => {
              const st = String(l.status || "").toLowerCase();
              if (["present", "attended", "medical", "od"].includes(st)) { att++; tot++; }
              else if (["absent", "missed"].includes(st)) { missed++; tot++; }
              else if (["off", "cancelled"].includes(st)) { off++; }
            });
            const pct = tot > 0 ? (att / tot) * 100 : 0;
            return sanitizeSubjectStat({ ...sub, attended: att, total: tot, missed, off, percentage: pct });
          });
        }
        setSubjects(validCacheSubs);
        setSubjectStats(validCacheStats);
        setActiveSemesterId(cache.activeSemesterId);
      } else {
        const attendanceState = useAttendanceStore.getState();
        if (
          attendanceState.hasActiveSemester &&
          attendanceState.activeSemesterId
        ) {
          setActiveSemesterId(attendanceState.activeSemesterId);
          const validStoreSubs = (attendanceState.subjects || []).filter(
            (s: any) => !deletedSubjectIdsRef.current.has(s.id),
          );
          setSubjects(validStoreSubs as any);
          setSubjectStats(validStoreSubs.map(sanitizeSubjectStat) as any);
        }
      }
    } finally {
      if (mySeq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchData();

    const handleUpdate = (evt?: any) => {
      if (evt?.detail?.passive || evt?.detail?.source === "today-page" || evt?.detail?.source === "subjects-sync") {
        return;
      }
      fetchData();
    };
    window.addEventListener("attendance-updated", handleUpdate as EventListener);
    return () => window.removeEventListener("attendance-updated", handleUpdate as EventListener);
  }, []);

  const handleEdit = (subject: Subject) => {
    setEditingSubject(subject);
    setIsAdding(true);
  };

  const handleDelete = async (id: string) => {
    const subjectToDelete = subjects.find((s) => s.id === id);
    const statIndex = mergedStats.findIndex((s) => s.id === id);
    const statToDelete = statIndex >= 0 ? mergedStats[statIndex] : undefined;
    confirmDeleteToast({
      title: "Delete Subject",
      description:
        "Are you sure you want to remove this subject? Its timetable slots and attendance logs will also be deleted.",
      itemName: subjectToDelete?.name || statToDelete?.name,
      confirmLabel: "Delete Subject",
      onConfirm: async () => {
        hapticHeavy();

        // Smoothly frame the shattering card and pan upward to keep the full -650px butterfly S-curve visible
        const cardEl = document.getElementById(`subject-card-${id}`);
        if (cardEl) {
          const getScrollContainer = (el: HTMLElement): HTMLElement | null => {
            let cur: HTMLElement | null = el.parentElement;
            while (cur && cur !== document.body && cur !== document.documentElement) {
              const st = window.getComputedStyle(cur);
              const scrollableY =
                (st.overflowY === "auto" || st.overflowY === "scroll") &&
                cur.scrollHeight > cur.clientHeight + 4;
              if (
                scrollableY &&
                (cur.scrollTop > 0 ||
                  (window.scrollY === 0 &&
                    document.documentElement.scrollHeight <= window.innerHeight + 4))
              ) {
                return cur;
              }
              cur = cur.parentElement;
            }
            return null;
          };

          const scrollHost = getScrollContainer(cardEl);
          const getScrollTop = () =>
            scrollHost
              ? scrollHost.scrollTop
              : window.scrollY || document.documentElement.scrollTop || 0;
          const getViewportHeight = () =>
            scrollHost ? scrollHost.clientHeight : window.innerHeight;
          const scrollToY = (top: number) => {
            const clamped = Math.max(0, top);
            if (scrollHost) {
              scrollHost.scrollTo({ top: clamped, behavior: "smooth" });
            } else {
              window.scrollTo({ top: clamped, behavior: "smooth" });
            }
          };

          const cardRect = cardEl.getBoundingClientRect();
          const hostTop = scrollHost ? scrollHost.getBoundingClientRect().top : 0;
          const cardRelTop = cardRect.top - hostTop;
          const initialScrollTop = getScrollTop();
          const vh = getViewportHeight();
          const cardCenterContentY =
            initialScrollTop + cardRelTop + cardRect.height / 2;

          const safeTopClearance = 96;
          const desiredLowerCenter = Math.max(220, vh - 170);
          const stage1Scroll = Math.max(0, cardCenterContentY - desiredLowerCenter);
          const apexScroll = Math.max(0, cardCenterContentY - 650 - safeTopClearance);

          const immediateTarget =
            cardRelTop + cardRect.height > vh - 80
              ? stage1Scroll
              : Math.min(initialScrollTop, stage1Scroll);

          if (Math.abs(immediateTarget - initialScrollTop) > 8) {
            scrollToY(immediateTarget);
          }

          if (apexScroll < immediateTarget - 16) {
            setTimeout(() => {
              scrollToY(apexScroll);
            }, 900);
          }
        }

        // 1. Register in deleted set and render shatter/butterfly snapshot for 4.0s
        deletedSubjectIdsRef.current.add(id);
        setFlutterDeletingSubjectId(id);
        if (statToDelete) {
          setDyingSubjects((prev) =>
            prev.some((d) => d.stat.id === id)
              ? prev
              : [
                  ...prev,
                  {
                    stat: statToDelete,
                    sub: subjectToDelete,
                    index: Math.max(0, statIndex),
                  },
                ],
          );
        }
        SoundFX.playButterflyFlutterSound();
        triggerDynamicHUD({
          type: "butterfly",
          label: "Subject Deleted",
          durationMs: 4500,
        });
        setTimeout(() => {
          setDyingSubjects((prev) => prev.filter((d) => d.stat.id !== id));
          setFlutterDeletingSubjectId((curr) => (curr === id ? null : curr));
        }, 4000);

        // 2. Immediately evict from React state, cacheStore, attendanceStore, and pending offline queue at 0ms
        setSubjects((prev) =>
          prev.filter(
            (s) => s.id !== id && !deletedSubjectIdsRef.current.has(s.id),
          ),
        );
        setSubjectStats((prev) =>
          prev.filter(
            (s) => s.id !== id && !deletedSubjectIdsRef.current.has(s.id),
          ),
        );

        const cache = useCacheStore.getState();
        const curCache = cache.subjects;
        if (curCache) {
          cache.setCache("subjects", {
            ...curCache,
            subjects: (curCache.subjects || []).filter(
              (s: any) =>
                s.id !== id && !deletedSubjectIdsRef.current.has(s.id),
            ),
            stats: (curCache.stats || []).filter(
              (s: any) =>
                s.id !== id && !deletedSubjectIdsRef.current.has(s.id),
            ),
          });
        }
        if (cache.timetable?.slots) {
          cache.setCache("timetable", {
            ...cache.timetable,
            slots: cache.timetable.slots.filter(
              (sl: any) => sl.subjectId !== id,
            ),
          });
        }
        if (cache.subject_logs) {
          const nextLogsCache: Record<string, any> = { ...cache.subject_logs };
          delete nextLogsCache[id];
          for (const aggKey of ["all", "overall"] as const) {
            const agg = nextLogsCache[aggKey];
            if (agg && typeof agg === "object") {
              nextLogsCache[aggKey] = {
                ...agg,
                logs: Array.isArray(agg.logs) ? agg.logs.filter((l: any) => l.subjectId !== id) : agg.logs,
                subjects: Array.isArray(agg.subjects) ? agg.subjects.filter((s: any) => s.id !== id) : agg.subjects,
              };
            }
          }
          cache.setCache("subject_logs", nextLogsCache);
        }
        if (Array.isArray(cache.all_logs)) {
          cache.setCache(
            "all_logs",
            cache.all_logs.filter((l: any) => l.subjectId !== id),
          );
        }
        if (cache.subjects_overview) {
          cache.setCache(
            "subjects_overview",
            Array.isArray(cache.subjects_overview)
              ? cache.subjects_overview.filter((s: any) => s.id !== id)
              : null,
          );
        }

        useAttendanceStore.setState((state) => {
          const remaining = state.subjects.filter(
            (s: any) =>
              s.id !== id && !deletedSubjectIdsRef.current.has(s.id),
          );
          const totalAttended = remaining.reduce(
            (sum: number, s: any) => sum + (Number(s.attended) || 0),
            0,
          );
          const totalClasses = remaining.reduce(
            (sum: number, s: any) => sum + (Number(s.total) || 0),
            0,
          );
          return {
            subjects: remaining,
            totalAttended,
            totalClasses,
            overallPercentage:
              totalClasses > 0 ? (totalAttended / totalClasses) * 100 : 0,
          };
        });

        useOfflineStore.setState((state) => ({
          queue: state.queue.filter((req) => {
            if (req.url.includes(`/subjects/${id}`)) return false;
            if (id.startsWith("temp") && req.tempId === id) return false;
            if (id.startsWith("temp") && req.data?.subjectId === id) return false;
            return true;
          }),
        }));

        fetchSeqRef.current += 1;
        if (!id.startsWith("temp")) {
          try {
            const delRes = await api.delete(`/subjects/${id}`);
            if (!delRes?.data?._queued) {
              await Promise.all([
                fetchData(),
                useAttendanceStore.getState().fetchStats(true),
              ]).catch(() => {});
            }
          } catch (error: any) {
            if (error?.response?.status !== 404) {
              console.error("Failed to delete subject:", error);
              toast.error(
                error?.response?.data?.message || "Failed to delete subject",
              );
              deletedSubjectIdsRef.current.delete(id);
              await Promise.all([
                fetchData(),
                useAttendanceStore.getState().fetchStats(true),
              ]).catch(() => {});
              return;
            }
          }
        }

        window.dispatchEvent(new Event("attendance-updated"));
        window.dispatchEvent(new Event("timetable-updated"));
      },
    });
  };

  // Compute overall stats across all subjects
  const safeStats = Array.isArray(subjectStats)
    ? subjectStats.map(sanitizeSubjectStat)
    : [];
  const safeSubjects = Array.isArray(subjects) ? subjects : [];
  const overallAttended = safeStats.reduce(
    (sum, s) => sum + (Number(s.attended) || 0),
    0,
  );
  const overallTotal = safeStats.reduce(
    (sum, s) => sum + (Number(s.total) || 0),
    0,
  );
  const rawOverallMissed = safeStats.reduce(
    (sum, s) =>
      sum +
      (typeof s.missed === "number" && !isNaN(s.missed)
        ? s.missed
        : Math.max(0, (Number(s.total) || 0) - (Number(s.attended) || 0))),
    0,
  );
  const overallMissed = isNaN(rawOverallMissed)
    ? Math.max(0, overallTotal - overallAttended)
    : Math.max(0, rawOverallMissed);
  const rawOverallOff = safeStats.reduce(
    (sum, s) => sum + (typeof s.off === "number" && !isNaN(s.off) ? s.off : 0),
    0,
  );
  const overallOff = isNaN(rawOverallOff) ? 0 : Math.max(0, rawOverallOff);
  const overallPct =
    overallTotal > 0 ? (overallAttended / overallTotal) * 100 : 0;
  // Always use user.targetAttendance as the single source of truth — never average subject targets
  const overallTarget = user?.targetAttendance ?? 75;
  const overallStat: SubjectStat = {
    id: "overall",
    name: "Overall",
    colorHex: overallPct >= overallTarget ? "#10b981" : "#ef4444",
    target: overallTarget,
    attended: overallAttended,
    missed: overallMissed,
    off: overallOff,
    total: overallTotal,
    percentage: isNaN(overallPct) ? 0 : Number(overallPct.toFixed(1)),
    canMiss:
      overallTotal > 0 && overallTarget > 0 && 100 * overallAttended >= overallTarget * overallTotal
        ? Math.floor(
            (100 * overallAttended - overallTarget * overallTotal) /
              overallTarget,
          )
        : 0,
    needAttend:
      overallTotal > 0 && overallTarget < 100 && 100 * overallAttended < overallTarget * overallTotal
        ? Math.ceil(
            (overallTarget * overallTotal - 100 * overallAttended) /
              (100 - overallTarget),
          )
        : 0,
  };

  if (isLoading) {
    return <PageSkeleton type="grid" />;
  }

  // Merge subjectStats with subject info (for subjects with no recorded attendance yet)
  const sortedSafeSubjects = [...safeSubjects].sort((a: any, b: any) =>
    (a.name || "").localeCompare(b.name || ""),
  );
  const mergedStats: SubjectStat[] = sortedSafeSubjects.map((sub) => {
    const stat = safeStats.find((s) => s.id === sub.id);
    const attended = Number(stat?.attended ?? (sub as any).attended ?? 0) || 0;
    const total = Number(stat?.total ?? (sub as any).total ?? 0) || 0;
    const rawMissed =
      typeof stat?.missed === "number" && !isNaN(stat.missed)
        ? stat.missed
        : typeof (sub as any).missed === "number" && !isNaN((sub as any).missed)
          ? (sub as any).missed
          : Math.max(0, total - attended);
    const missed = isNaN(rawMissed)
      ? Math.max(0, total - attended)
      : Math.max(0, rawMissed);
    const rawOff =
      typeof stat?.off === "number" && !isNaN(stat.off)
        ? stat.off
        : typeof (sub as any).off === "number" && !isNaN((sub as any).off)
          ? (sub as any).off
          : 0;
    const off = isNaN(rawOff) ? 0 : Math.max(0, rawOff);
    const pct =
      total > 0
        ? (attended / total) * 100
        : Number(stat?.percentage ?? (sub as any).percentage) || 0;

    const currentTarget = Number((sub as any).targetAttendance ?? stat?.target ?? user?.targetAttendance ?? 75);
    const canMiss =
      total > 0 && currentTarget > 0 && 100 * attended >= currentTarget * total
        ? Math.floor((100 * attended - currentTarget * total) / currentTarget)
        : 0;
    const needAttend =
      total > 0 && currentTarget < 100 && 100 * attended < currentTarget * total
        ? Math.ceil((currentTarget * total - 100 * attended) / (100 - currentTarget))
        : 0;

    return {
      ...(stat || {}),
      id: sub.id,
      name: sub.name,
      code: sub.code,
      colorHex: sub.colorHex || stat?.colorHex || "#8b5cf6",
      target: currentTarget,
      attended,
      missed,
      off,
      total,
      percentage: isNaN(pct) ? 0 : Number(pct.toFixed(1)),
      canMiss,
      needAttend,
    };
  });

  return (
    <div className="relative min-h-full w-full flex flex-col pb-36 md:pb-12">
      <style>{`
        @keyframes sparkPopEnter {
          0% { transform: scale(0.88) translateY(16px); box-shadow: 0 0 0 rgba(245, 158, 11, 0); }
          25% { transform: scale(1.02) translateY(-4px); box-shadow: 0 0 35px rgba(245, 158, 11, 0.45); }
          60% { transform: scale(1) translateY(0); box-shadow: 0 0 20px rgba(245, 158, 11, 0.25); }
          100% { transform: scale(1) translateY(0); box-shadow: none; }
        }
        @keyframes shardBreakTL {
          0% {
            transform: translate3d(0, 0, 0) rotate(0deg);
            opacity: 1;
            filter: brightness(1);
          }
          20% {
            transform: translate3d(-10px, -6px, 10px) rotate(-4deg);
            filter: brightness(1.6) drop-shadow(0 0 12px #FFD700);
            opacity: 1;
          }
          100% {
            transform: translate3d(-45px, 60px, -20px) rotate(-18deg) scale(0.85);
            opacity: 0;
            filter: blur(6px);
          }
        }
        @keyframes shardBreakTR {
          0% {
            transform: translate3d(0, 0, 0) rotate(0deg);
            opacity: 1;
            filter: brightness(1);
          }
          20% {
            transform: translate3d(12px, -8px, 10px) rotate(5deg);
            filter: brightness(1.6) drop-shadow(0 0 12px #FFD700);
            opacity: 1;
          }
          100% {
            transform: translate3d(50px, 65px, -20px) rotate(22deg) scale(0.85);
            opacity: 0;
            filter: blur(6px);
          }
        }
        @keyframes shardBreakBL {
          0% {
            transform: translate3d(0, 0, 0) rotate(0deg);
            opacity: 1;
            filter: brightness(1);
          }
          20% {
            transform: translate3d(-8px, 10px, 10px) rotate(-6deg);
            filter: brightness(1.6) drop-shadow(0 0 12px #FFD700);
            opacity: 1;
          }
          100% {
            transform: translate3d(-35px, 85px, -20px) rotate(-24deg) scale(0.8);
            opacity: 0;
            filter: blur(6px);
          }
        }
        @keyframes shardBreakBR {
          0% {
            transform: translate3d(0, 0, 0) rotate(0deg);
            opacity: 1;
            filter: brightness(1);
          }
          20% {
            transform: translate3d(10px, 12px, 10px) rotate(6deg);
            filter: brightness(1.6) drop-shadow(0 0 12px #FFD700);
            opacity: 1;
          }
          100% {
            transform: translate3d(40px, 90px, -20px) rotate(26deg) scale(0.8);
            opacity: 0;
            filter: blur(6px);
          }
        }
        @keyframes fractureFlash {
          0% { opacity: 0; transform: scale(0.98); }
          25% { opacity: 1; transform: scale(1.02); filter: drop-shadow(0 0 16px #FFD700); }
          60% { opacity: 0.8; }
          100% { opacity: 0; transform: scale(1.05); }
        }
        @keyframes cardSlotCollapse {
          0%, 25% {
            min-height: 135px;
            margin-bottom: 12px;
            opacity: 1;
          }
          55% {
            min-height: 50px;
            margin-bottom: 6px;
          }
          80%, 100% {
            min-height: 0px;
            height: 0px;
            margin-bottom: 0px;
            padding-top: 0px;
            padding-bottom: 0px;
            opacity: 1;
          }
        }
        @keyframes butterflyFlightTrajectory {
          0% {
            transform: translate3d(0, 0, 0) scale(0.2) rotateZ(0deg);
            opacity: 0;
          }
          8% {
            transform: translate3d(0, -12px, 20px) scale(1) rotateZ(-4deg);
            opacity: 1;
          }
          20% {
            transform: translate3d(-35px, -70px, 45px) scale(1.05) rotateZ(-14deg);
            opacity: 1;
          }
          40% {
            transform: translate3d(50px, -170px, 75px) scale(1) rotateZ(18deg);
            opacity: 0.98;
          }
          62% {
            transform: translate3d(-28px, -290px, 110px) scale(0.92) rotateZ(-12deg);
            opacity: 0.95;
          }
          80% {
            transform: translate3d(75px, -410px, 140px) scale(0.78) rotateZ(18deg);
            opacity: 0.85;
          }
          92% {
            transform: translate3d(130px, -530px, 165px) scale(0.48) rotateZ(22deg);
            opacity: 0.55;
          }
          100% {
            transform: translate3d(180px, -650px, 190px) scale(0.1) rotateZ(25deg);
            opacity: 0;
            visibility: hidden;
          }
        }
        @keyframes butterflyWingFlapLeft {
          0% {
            transform: rotateY(70deg) rotateZ(-5deg);
          }
          100% {
            transform: rotateY(-32deg) rotateZ(5deg);
          }
        }
        @keyframes butterflyWingFlapRight {
          0% {
            transform: rotateY(-70deg) rotateZ(5deg);
          }
          100% {
            transform: rotateY(32deg) rotateZ(-5deg);
          }
        }
        @keyframes butterflySparkDrift {
          0% {
            transform: translate(0, 0) scale(1);
            opacity: 0.9;
          }
          50% {
            transform: translate(-12px, 28px) scale(0.8);
            opacity: 0.75;
          }
          100% {
            transform: translate(16px, 58px) scale(0.1);
            opacity: 0;
          }
        }
      `}</style>
      <div className="relative z-10 w-full flex-1 space-y-6 pb-28 md:pb-8">
        <div className="flex justify-between items-center">
          <div>
            <h1
              className="text-5xl md:text-7xl lg:text-8xl font-black text-foreground dark:text-white leading-[0.9] drop-shadow-2xl"
              style={{ fontFamily: "Impact, sans-serif" }}
            >
              SUBJ<span className="text-[#FFD700]">E</span>CTS
            </h1>
            <p className="text-sm md:text-base text-foreground dark:text-white/80 font-medium">
              Your semester attendance overview.
            </p>
          </div>
          <button
            onClick={() => {
              if (!activeSemesterId) {
                toast.error(
                  "Please create an active semester first before adding subjects.",
                );
                setIsCreateSemesterOpen(true);
                return;
              }
              setEditingSubject(null);
              setIsAdding(true);
            }}
            className="flex items-center gap-2 bg-foreground hover:bg-foreground/90 text-background px-4 py-2 rounded-full text-sm font-bold transition-all shadow-md cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Add Subject</span>
          </button>
        </div>

        {/* Quick Actions (Moved from MobileNav) */}
        <div className="grid grid-cols-2 gap-3 mb-2">
          <div
            onClick={() => navigate("/semester")}
            className="bg-white/60 dark:bg-black/30 backdrop-blur-md border border-white/60 dark:border-white/10 hover:border-white/80 dark:hover:border-white/40 rounded-xl p-3 flex items-center gap-3 cursor-pointer transition-all active:scale-[0.98]"
          >
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-700 dark:bg-[#FFD700]/20 dark:text-[#FFD700] ring-1 ring-amber-500/30 dark:ring-[#FFD700]/35 shadow-sm">
              <LayoutDashboard className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-foreground dark:text-white leading-tight">
                Semester
              </p>
              <p className="text-[10px] font-medium text-foreground/70 dark:text-white/75">
                Overview
              </p>
            </div>
          </div>
          <div
            data-tour="subjects-forecast-btn"
            onClick={() => navigate("/predictive")}
            className="bg-white/60 dark:bg-black/30 backdrop-blur-md border border-white/60 dark:border-white/10 hover:border-white/80 dark:hover:border-white/40 rounded-xl p-3 flex items-center gap-3 cursor-pointer transition-all active:scale-[0.98]"
          >
            <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300 ring-1 ring-emerald-500/30 dark:ring-emerald-400/35 shadow-sm">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-foreground dark:text-white leading-tight">
                Forecast
              </p>
              <p className="text-[10px] font-medium text-foreground/70 dark:text-white/75">
                Predictive
              </p>
            </div>
          </div>
        </div>

        {!activeSemesterId && (
          <div className="bg-indigo-950/20 border border-indigo-500/30 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-foreground dark:text-white">
                No Active Semester
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Create an active semester to enable attendance percentage
                calculations and safe buffer metrics.
              </p>
            </div>
            <button
              onClick={() => setIsCreateSemesterOpen(true)}
              className="preserve-dark flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-full text-xs font-bold transition-all shadow-lg shadow-indigo-600/30 shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Semester</span>
            </button>
          </div>
        )}

        {mergedStats.length === 0 &&
        dyingSubjects.length === 0 &&
        !isLoading &&
        !isAdding ? (
          <div className="text-center py-12 bg-white/60 dark:bg-black/30 backdrop-blur-xl border border-white/60 dark:border-white/10 rounded-2xl">
            <AlertCircle className="w-12 h-12 text-foreground dark:text-muted-foreground dark:text-white/40 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-foreground dark:text-white mb-2">
              No subjects yet
            </h3>
            <p className="text-foreground dark:text-white/60 max-w-sm mx-auto mb-6">
              You haven't added any subjects to track. Start by adding the
              subjects you are studying this semester.
            </p>
            {!activeSemesterId ? (
              <button
                onClick={() => setIsCreateSemesterOpen(true)}
                className="preserve-dark inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-lg shadow-indigo-600/30 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create Active Semester First
              </button>
            ) : (
              <button
                onClick={() => setIsAdding(true)}
                className="inline-flex items-center gap-2 bg-primary/20 text-primary hover:bg-primary/30 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Subject
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3 pb-8">
            {/* Overall Hero Card */}
            {mergedStats.length > 0 &&
              (() => {
                const pct = Math.min(overallPct, 100);
                const radius = 54;
                const circumference = 2 * Math.PI * radius;
                const strokeDash = (pct / 100) * circumference;
                const isGood = overallPct >= overallTarget;
                const ringColor = isGood ? "#10b981" : "#ef4444";
                const bgGlow = isGood
                  ? "from-emerald-500/10"
                  : "from-rose-500/10";

                return (
                  <div
                    onClick={() => navigate("/subjects/overall")}
                    className={`relative rounded-3xl border border-border overflow-hidden bg-white/60 dark:bg-black/30 backdrop-blur-2xl p-5 sm:p-6 shadow-2xl border-white/60 dark:border-white/10 hover:border-white/80 dark:hover:border-white/40 cursor-pointer transition-all group`}
                  >
                    {/* Subtle background glow */}
                    <div
                      className="absolute -top-16 -right-16 w-64 h-64 rounded-full blur-3xl opacity-15 pointer-events-none"
                      style={{ backgroundColor: ringColor }}
                    />

                    <div className="relative z-10 flex flex-col md:flex-row items-center gap-5 sm:gap-6">
                      {/* Circular Ring */}
                      <div className="relative flex-shrink-0 w-[132px] h-[132px] sm:w-[140px] sm:h-[140px]">
                        <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                          {/* Track */}
                          <circle
                            cx="70"
                            cy="70"
                            r={radius}
                            fill="none"
                            stroke="currentColor"
                            className="text-muted/40"
                            strokeWidth="10"
                          />
                          {/* Progress */}
                          <circle
                            cx="70"
                            cy="70"
                            r={radius}
                            fill="none"
                            stroke={ringColor}
                            strokeWidth="10"
                            strokeLinecap="round"
                            strokeDasharray={`${strokeDash} ${circumference}`}
                            style={{ transition: "stroke-dasharray 0.8s ease" }}
                          />
                          {/* Target marker */}
                          <circle
                            cx="70"
                            cy="70"
                            r={radius}
                            fill="none"
                            stroke="currentColor"
                            className="text-muted-foreground/30"
                            strokeWidth="2"
                            strokeDasharray={`2 ${circumference - 2}`}
                            strokeDashoffset={
                              -((overallTarget / 100) * circumference)
                            }
                          />
                        </svg>
                        {/* Centre text */}
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-3xl font-black text-foreground leading-none">
                            {(overallPct ?? 0).toFixed(1)}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium mt-0.5">
                            %
                          </span>
                        </div>
                      </div>

                      {/* Right content */}
                      <div className="flex-1 w-full min-w-0 space-y-4 text-center md:text-left">
                        <div>
                          <div className="flex items-center justify-center md:justify-start gap-2 mb-1">
                            <Shield
                              className="w-4 h-4"
                              style={{ color: ringColor }}
                            />
                            <h2 className="text-lg font-bold text-foreground dark:text-white drop-shadow-md">
                              Overall Attendance
                            </h2>
                          </div>
                          <p
                            className={`text-sm font-semibold`}
                            style={{ color: ringColor }}
                          >
                            {getStatusMessage(overallStat).text}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">
                            Target:{" "}
                            <span className="text-foreground font-semibold">
                              {overallTarget}%
                            </span>
                            {isGood ? (
                              <span className="text-emerald-600 dark:text-emerald-300 font-semibold ml-2">
                                +
                                {(
                                  (overallPct ?? 0) - (overallTarget ?? 75)
                                ).toFixed(1)}
                                % buffer
                              </span>
                            ) : (
                              <span className="text-rose-600 dark:text-rose-400 font-semibold ml-2">
                                {(
                                  (overallTarget ?? 75) - (overallPct ?? 0)
                                ).toFixed(1)}
                                % short
                              </span>
                            )}
                          </p>
                        </div>

                        {/* Stats grid */}
                        <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                          {[
                            {
                              label: "Attended",
                              value: overallAttended,
                              color: "text-emerald-600 dark:text-emerald-300",
                              bg: "bg-emerald-500/10",
                            },
                            {
                              label: "Missed",
                              value: overallMissed,
                              color: "text-rose-600 dark:text-rose-400",
                              bg: "bg-rose-500/10",
                            },
                            {
                              label: "Off",
                              value: overallOff,
                              color: "text-amber-600 dark:text-amber-400",
                              bg: "bg-amber-500/10",
                            },
                            {
                              label: "Total",
                              value: overallTotal,
                              color: "text-foreground",
                              bg: "bg-muted",
                            },
                          ].map(({ label, value, color, bg }) => (
                            <div
                              key={label}
                              className={`${bg} rounded-xl p-2 sm:p-2.5 text-center min-w-0`}
                            >
                              <p className={`text-base sm:text-lg font-bold tabular-nums ${color}`}>
                                {value}
                              </p>
                              <p className="text-[9px] sm:text-[10px] text-muted-foreground mt-0.5 uppercase tracking-wide font-medium truncate">
                                {label}
                              </p>
                            </div>
                          ))}
                        </div>

                        {/* Linear progress bar */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] text-muted-foreground font-medium">
                            <span>0%</span>
                            <span>Target {overallTarget}%</span>
                            <span>100%</span>
                          </div>
                          <div className="h-2 bg-black/20 rounded-full overflow-hidden relative">
                            {/* Target line */}
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-muted-foreground/40 z-10"
                              style={{ left: `${overallTarget}%` }}
                            />
                            <div
                              className="h-full rounded-full transition-all duration-700"
                              style={{
                                width: `${Math.min(overallPct, 100)}%`,
                                backgroundColor: ringColor,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

            {/* Per-subject cards */}
            {(() => {
              const displayStats = [...mergedStats];
              dyingSubjects.forEach((d) => {
                if (!displayStats.some((s) => s.id === d.stat.id)) {
                  const idx = Math.min(d.index, displayStats.length);
                  displayStats.splice(idx, 0, d.stat);
                }
              });
              return displayStats;
            })().map((stat, idx) => {
              const sub =
                subjects.find((s) => s.id === stat.id) ||
                dyingSubjects.find((d) => d.stat.id === stat.id)?.sub;
              const isDying = dyingSubjects.some((d) => d.stat.id === stat.id);
              return (
                <SubjectCard
                  key={stat.id || `fallback-${idx}`}
                  stat={stat}
                  onEdit={() => sub && handleEdit(sub)}
                  onDelete={() => handleDelete(stat.id)}
                  isFluttering={flutterDeletingSubjectId === stat.id || isDying}
                  isPopping={poppingSubjectId === stat.id}
                />
              );
            })}
          </div>
        )}

        <CreateSemesterModal
          isOpen={isCreateSemesterOpen}
          onClose={() => setIsCreateSemesterOpen(false)}
          onSuccess={(newSem) => {
            if (newSem?.id) setActiveSemesterId(newSem.id);
            fetchData();
          }}
        />
        <SubjectModal
          isOpen={isAdding}
          onClose={() => {
            setIsAdding(false);
            setEditingSubject(null);
          }}
          onSuccess={(savedSubject?: Subject) => {
            if (savedSubject && savedSubject.id) {
              deletedSubjectIdsRef.current.delete(savedSubject.id);
              const subjectWithLocal = {
                ...savedSubject,
                _localCreatedAt: Date.now(),
              } as any;
              setSubjects((prev) => {
                const exists = prev.some((s) => s.id === savedSubject.id);
                const list = exists
                  ? prev.map((s) =>
                      s.id === savedSubject.id ? subjectWithLocal : s,
                    )
                  : [...prev, subjectWithLocal];
                return [...list].sort((a: any, b: any) =>
                  (a.name || "").localeCompare(b.name || ""),
                );
              });
              setPoppingSubjectId(savedSubject.id);
              setTimeout(() => {
                setPoppingSubjectId((curr) =>
                  curr === savedSubject.id ? null : curr,
                );
              }, 4000);

              // Automatically scroll smoothly to the newly created / updated subject card so the user sees it animate in!
              const scrollToSubject = (attempts = 0) => {
                requestAnimationFrame(() => {
                  const el = document.getElementById(
                    `subject-card-${savedSubject.id}`,
                  );
                  if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "center" });
                  } else if (attempts < 8) {
                    setTimeout(() => scrollToSubject(attempts + 1), 60);
                  }
                });
              };
              scrollToSubject();
            }
            setTimeout(() => {
              fetchData();
            }, 600);
          }}
          semesterId={activeSemesterId || undefined}
          subject={editingSubject}
        />
      </div>
    </div>
  );
};

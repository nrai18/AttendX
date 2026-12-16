import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import { Plus, LogOut, Sun, Moon, Loader2, Lock } from "lucide-react";
import { Button } from "../ui/button";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { useCacheStore } from "../../stores/cacheStore";
import { useThemeStore } from "../../stores/themeStore";
import { useAppLockStore } from "../../stores/appLockStore";
import { SoundFX } from "../../utils/soundEffects";
import { hapticLight, hapticMedium, hapticWarning } from "../../utils/haptics";
import { UpdateSnoozedIndicator } from "../updates/UpdateSnoozedIndicator";
import { UpdateManager } from "../../services/updater/updateManager";
import { nativeUpdater } from "../../services/updater/nativeUpdater";
import { ReplayYearPill } from "../wrap/WrapMotionPrimitives";

interface TopBarProps {
  title?: string;
  onAddClick?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  title,
  onAddClick,
}) => {
  const [showUpdateCapsule, setShowUpdateCapsule] = React.useState(() => {
    return nativeUpdater.isAvailable() && UpdateManager.isVisible();
  });

  React.useEffect(() => {
    const handleUpdateChange = () => {
      setShowUpdateCapsule(nativeUpdater.isAvailable() && UpdateManager.isVisible());
    };
    window.addEventListener("native-update-dismissed", handleUpdateChange);
    window.addEventListener("open-update-sheet", handleUpdateChange);
    window.addEventListener("native-update-available", handleUpdateChange);
    return () => {
      window.removeEventListener("native-update-dismissed", handleUpdateChange);
      window.removeEventListener("open-update-sheet", handleUpdateChange);
      window.removeEventListener("native-update-available", handleUpdateChange);
    };
  }, []);

  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const location = useLocation();
  const navigate = useNavigate();
  const isReports = location.pathname.startsWith("/report");
  const isSemester = location.pathname.startsWith("/semester");
  const isSubjects = location.pathname === "/subjects" || location.pathname.startsWith("/subjects/");
  const isSettings = location.pathname.startsWith("/settings") || location.pathname.startsWith("/admin");
  const isToday = location.pathname.startsWith("/today");
  const isTimetable = location.pathname.startsWith("/timetable");
  const isPredictive = location.pathname.startsWith("/predictive");
  const isClassrooms = location.pathname.startsWith("/classrooms");
  
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);
  const handleLogout = async () => {
    hapticWarning();
    setIsLoggingOut(true);
    await logout();
  };
  
  const { overallPercentage, hasActiveSemester, isLoading: attLoading, totalClasses, subjects, events: attEvents } = useAttendanceStore();
  const cacheSemester = useCacheStore((state) => state.semester);
  const cacheTimetable = useCacheStore((state) => state.timetable);
  const targetPercentage = user?.targetAttendance ?? 75;
  const { theme, toggleTheme } = useThemeStore();
  const isPasscodeEnabled = useAppLockStore((state) => state.isEnabled);
  const lockNow = useAppLockStore((state) => state.lockNow);
  const isWrapOrWhatsNew = location.pathname.startsWith("/wrap") || location.pathname.startsWith("/replay") || location.pathname.startsWith("/whats-new");

  // Show TopBar Replay pill only at the ending of the semester (Nov–Dec / May–Jun or final weeks before Last Teaching Day / semester end)
  const { showReplayPill, replayYear } = React.useMemo(() => {
    if (!hasActiveSemester || totalClasses <= 0 || isWrapOrWhatsNew) {
      return { showReplayPill: false, replayYear: new Date().getFullYear() };
    }
    const now = new Date();
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const activeSem = cacheSemester?.activeSemester || cacheTimetable?.activeSemester;
    const events = cacheSemester?.events || attEvents || [];

    const endRaw = activeSem?.endDate ? String(activeSem.endDate).split("T")[0] : "";
    const endDt = endRaw ? new Date(`${endRaw}T00:00:00`) : null;
    const yearFromSem = endDt && !isNaN(endDt.getTime()) ? endDt.getFullYear() : now.getFullYear();

    const ltdEvent = Array.isArray(events)
      ? events.find((e: any) =>
          /\b(last\s*(teaching|working)\s*day|end\s*of\s*classes)\b/i.test(String(e?.title || "")),
        )
      : null;
    const ltdRaw = ltdEvent?.date ? String(ltdEvent.date).split("T")[0] : "";
    const ltdDt = ltdRaw ? new Date(`${ltdRaw}T00:00:00`) : null;

    const DAY_MS = 86400000;
    const isNearLtd =
      ltdDt && !isNaN(ltdDt.getTime())
        ? todayMs >= ltdDt.getTime() - 21 * DAY_MS
        : false;
    const isNearSemEnd =
      endDt && !isNaN(endDt.getTime())
        ? todayMs >= endDt.getTime() - 45 * DAY_MS && todayMs <= endDt.getTime() + 14 * DAY_MS
        : false;
    const month = now.getMonth(); // 0-indexed: May=4, Jun=5, Nov=10, Dec=11
    const isEndingMonth = month === 4 || month === 5 || month === 10 || month === 11;

    return {
      showReplayPill: Boolean(isNearLtd || isNearSemEnd || (!endDt && !ltdDt && isEndingMonth)),
      replayYear: yearFromSem,
    };
  }, [hasActiveSemester, totalClasses, isWrapOrWhatsNew, cacheSemester, cacheTimetable, attEvents]);

  // Route-specific styling
  const headerBg = isWrapOrWhatsNew
    ? "preserve-dark bg-[#0d0e0d]/90 border-white/10"
    : isClassrooms
    ? "bg-white/90 dark:bg-[#000000]/90 border-neutral-200 dark:border-white/[0.08]"
    : isReports || isPredictive 
    ? "bg-[#EED3CF]/80 dark:bg-[#1A090C]/80 border-[#74313A]/20 dark:border-[#EED3CF]/20" 
    : (isSemester || isSettings || isToday || isTimetable || isSubjects) 
    ? "bg-transparent border-border/30" 
    : "bg-background/80 border-border";
  const positionClass = "sticky top-0";
  const textColor = isWrapOrWhatsNew ? "text-white" : isClassrooms ? "text-neutral-900 dark:text-white" : (isReports || isPredictive) ? "text-[#111827] dark:text-[#FDF8F5]" : isSubjects ? "text-foreground dark:text-white" : "text-foreground";
  const mutedTextColor = isWrapOrWhatsNew ? "text-white/65" : isClassrooms ? "text-neutral-500 dark:text-neutral-400" : (isReports || isPredictive) ? "text-[#74313A]/60 dark:text-[#EED3CF]/60" : isSubjects ? "text-muted-foreground dark:text-white/80" : "text-muted-foreground";
  const hoverBg = isWrapOrWhatsNew ? "hover:bg-white/10" : isClassrooms ? "hover:bg-neutral-100 dark:hover:bg-white/5" : (isReports || isPredictive) ? "hover:bg-[#74313A]/5 dark:hover:bg-[#EED3CF]/5" : "hover:bg-muted/80";
  const hoverText = isWrapOrWhatsNew ? "hover:text-white" : isClassrooms ? "hover:text-black dark:hover:text-white" : (isReports || isPredictive) ? "hover:text-[#74313A] dark:hover:text-[#EED3CF]" : isSubjects ? "hover:text-foreground dark:hover:text-white" : "hover:text-foreground";

  // Badge styling
  const badgeBg = isWrapOrWhatsNew
    ? "bg-white/[0.07] border-white/15"
    : isClassrooms
    ? "bg-neutral-100 dark:bg-white/5 border-neutral-200 dark:border-white/[0.08]"
    : isReports 
    ? "bg-[#74313A]/5 dark:bg-[#EED3CF]/5 border-[#74313A]/10 dark:border-[#EED3CF]/10" 
    : "bg-muted/60 border-border";
  
  const badgeGoodText = isWrapOrWhatsNew
    ? "text-[#b7f357]"
    : isReports 
    ? "text-[#74313A] dark:text-[#EED3CF]" 
    : "text-emerald-500 dark:text-emerald-400";
    
  const badgeBadText = isReports
    ? "text-rose-600 dark:text-rose-400"
    : "text-rose-500 dark:text-rose-400";

  return (
    <header
      className={`${positionClass} z-40 backdrop-blur-md border-b px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] transition-colors ${headerBg}`}
    >
      <div className="flex items-center justify-between w-full">
        {/* Title / User Greeting */}
        <div className="min-w-0 flex-1 truncate pr-2">
          <h1 className={`text-xl font-bold tracking-tight truncate ${textColor}`}>
            {title || user?.name || "AttendX"}
          </h1>
        </div>
        {/* Native Update Pending Capsule */}
        {nativeUpdater.isAvailable() && showUpdateCapsule && UpdateManager.getActiveNativeUpdate() && (
          <UpdateSnoozedIndicator
            tag={UpdateManager.getActiveNativeUpdate()?.tag}
            onClick={() => {
              window.dispatchEvent(new CustomEvent("open-update-sheet"));
            }}
          />
        )}

        {/* Right Side Controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 max-w-[70%] overflow-x-auto no-scrollbar">
          {/* BitChord-style TopBar Split-Flap Replay Pill (semester ending only) */}
          {showReplayPill && (
            <ReplayYearPill
              year={replayYear}
              onClick={() => {
                hapticLight();
                navigate("/wrap?story=1");
              }}
              className={isToday ? "inline-flex" : "hidden sm:inline-flex"}
            />
          )}

          {/* Attendance Percentage Badge */}
          {hasActiveSemester && (
            <div
              className={`flex items-center gap-1.5 border rounded-xl px-2 sm:px-3 py-1 sm:py-1.5 text-xs font-mono font-semibold ${badgeBg}`}
            >
              {attLoading && totalClasses === 0 && subjects.length === 0 ? (
                <span className={`font-bold animate-pulse ${mutedTextColor}`}>
                  ··%
                </span>
              ) : (
                <span
                  className={`font-bold ${overallPercentage >= targetPercentage ? badgeGoodText : badgeBadText}`}
                >
                  {(overallPercentage ?? 0).toFixed(2)}%
                </span>
              )}
              <span
                className={`hidden sm:inline ${
                  isWrapOrWhatsNew
                    ? "text-white/25"
                    : isReports || isPredictive
                      ? "text-[#74313A]/20 dark:text-[#EED3CF]/20"
                      : "text-muted-foreground/40"
                }`}
              >
                |
              </span>
              <span
                className={`hidden sm:inline ${
                  isWrapOrWhatsNew
                    ? "text-white/55"
                    : isReports || isPredictive
                      ? "text-[#74313A]/50 dark:text-[#EED3CF]/50"
                      : "text-muted-foreground"
                }`}
              >
                {targetPercentage}%
              </span>
            </div>
          )}

          {/* Quick Lock Vault Button (app-only, visible when Passcode Lock is enabled) */}
          {Capacitor.isNativePlatform() && isPasscodeEnabled && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                hapticMedium();
                SoundFX.playLogoutChimeSound();
                lockNow();
              }}
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl shrink-0 ${mutedTextColor} hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer active:scale-90 transition-transform`}
              title="Lock AttendX"
              aria-label="Lock AttendX"
            >
              <Lock className="w-4 h-4" />
            </Button>
          )}

          {/* Theme Toggle Button */}
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => {
              hapticLight();
              toggleTheme(e);
            }}
            className={`w-9 h-9 rounded-xl ${mutedTextColor} ${hoverText} ${hoverBg} cursor-pointer transition-colors active:scale-95`}
            title={`Current: ${theme} theme. Click to toggle.`}
          >
            {theme === "light" ? (
              <Sun
                className={
                  isReports || isPredictive
                    ? "w-4 h-4"
                    : "w-4 h-4 text-amber-500"
                }
              />
            ) : (
              <Moon
                className={
                  isReports || isPredictive
                    ? "w-4 h-4"
                    : isSubjects
                      ? "w-4 h-4 text-indigo-400 dark:text-white/90"
                      : "w-4 h-4 text-indigo-400"
                }
              />
            )}
          </Button>

          {/* Quick Action Button */}
          {onAddClick && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onAddClick}
              className={`w-9 h-9 rounded-xl ${mutedTextColor} ${hoverText} ${hoverBg} cursor-pointer`}
            >
              <Plus className="w-5 h-5" />
            </Button>
          )}

          {/* Logout Button */}
          <Button
            variant="ghost"
            size="icon"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className={`w-9 h-9 rounded-xl ${mutedTextColor} hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer active:scale-90 transition-transform disabled:opacity-50`}
            title="Log Out"
          >
            {isLoggingOut ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogOut className="w-4 h-4" />
            )}
          </Button>
        </div>
      </div>
    </header>
  );
};

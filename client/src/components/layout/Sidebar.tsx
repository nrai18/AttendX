import React from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  CalendarDays,
  Table,
  Calendar,
  BookOpen,
  Settings,
  LogOut,
  LayoutDashboard,
  Sparkles,
  Loader2,
  BarChart3,
  HelpCircle,
  ShieldCheck,
} from "lucide-react";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import { useAdminStore, isRootAdminAccount } from "../../stores/adminStore";
import { useLocalAvatar } from "../../utils/avatarCache";
import { cn } from "../../lib/utils";
import { hapticSelection, hapticWarning } from "../../utils/haptics";

const navItems = [
  { label: "Today", path: "/today", icon: CalendarDays },
  { label: "Forecast", path: "/predictive", icon: Sparkles },
  { label: "Timetable", path: "/timetable", icon: Table },
  { label: "Calendar", path: "/calendar", icon: Calendar },
  { label: "Subjects", path: "/subjects", icon: BookOpen },
  { label: "Semester Overview", path: "/semester", icon: LayoutDashboard },
  { label: "Settings", path: "/settings", icon: Settings },
];

export const Sidebar: React.FC = () => {
  const user = useAuthStore((state) => state.user);
  const adminMode = useAdminStore((s) => s.mode);
  const adminToken = useAdminStore((s) => s.adminToken);
  const showAdminLink =
    adminMode === "admin" &&
    Boolean(adminToken) &&
    isRootAdminAccount(user);
  const visibleNavItems = showAdminLink
    ? [...navItems, { label: "Admin Console", path: "/admin", icon: ShieldCheck }]
    : navItems;
  const localAvatarUrl = useLocalAvatar(user?.id, user?.avatarUrl);
  const logout = useAuthStore((state) => state.logout);
  const location = useLocation();
  const isReports = location.pathname.startsWith("/report");
  const isSemester = location.pathname.startsWith("/semester");
  const isSettings = location.pathname.startsWith("/settings") || location.pathname.startsWith("/admin");
  const isToday = location.pathname.startsWith("/today");
  const isTimetable = location.pathname.startsWith("/timetable");
  const isPredictive = location.pathname.startsWith("/predictive");
  const isSubjects = location.pathname.startsWith("/subjects");
  const isClassrooms = location.pathname.startsWith("/classrooms");
  const isWrapOrWhatsNew = location.pathname.startsWith("/wrap") || location.pathname.startsWith("/replay") || location.pathname.startsWith("/whats-new");
  
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);
  const handleLogout = async () => {
    hapticWarning();
    setIsLoggingOut(true);
    await logout();
  };

  const sidebarBg = isWrapOrWhatsNew
    ? "preserve-dark bg-[#0d0e0d] border-white/10"
    : isClassrooms
    ? "bg-white dark:bg-[#000000] border-neutral-200 dark:border-white/[0.08]"
    : (isReports || isPredictive) 
    ? "bg-[#EED3CF]/80 dark:bg-[#1A090C]/80 border-[#EED3CF]/30 dark:border-[#74313A]/30" 
    : (isSemester || isSettings || isToday || isTimetable) 
    ? "bg-transparent border-border/30 backdrop-blur-xl" 
    : "bg-card border-border";
  const textColor = isWrapOrWhatsNew
    ? "text-white"
    : isClassrooms
    ? "text-neutral-900 dark:text-white"
    : (isReports || isPredictive) 
    ? "text-[#111827] dark:text-[#FDF8F5]" 
    : "text-foreground";
  const mutedTextColor = isWrapOrWhatsNew
    ? "text-white/60"
    : isClassrooms
    ? "text-neutral-500 dark:text-neutral-400"
    : (isReports || isPredictive) 
    ? "text-[#74313A]/60 dark:text-[#EED3CF]/60" 
    : "text-muted-foreground";

  return (
    <aside className={`hidden md:flex flex-col w-64 h-screen ${sidebarBg} border-r p-4 sticky top-0 z-40 transition-colors`}>
      {/* Brand Logo */}
      <div className="flex items-center gap-3 px-4 py-5 mb-2">
        <div className="bg-white rounded overflow-hidden shadow-sm flex items-center justify-center">
          <img src="/attendx_logo_lockup.png" alt="AttendX Logo" className="h-9 w-auto object-contain" />
        </div>
        <div className="flex flex-col">
          <span className={`text-xl font-bold tracking-tight leading-tight ${textColor}`}>AttendX</span>
          <p className={`text-[11px] font-medium whitespace-nowrap leading-tight ${mutedTextColor}`}>IIIT Una Academic</p>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 overflow-y-auto min-h-0 pr-0.5">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={() => hapticSelection()}
              className={({ isActive }) => {
                if (isActive && isWrapOrWhatsNew) {
                  return "flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm transition-all duration-200 bg-[#b7f357] text-[#111508] shadow-md";
                }
                if (isActive && isClassrooms) {
                  return "preserve-dark flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm transition-all duration-200 bg-neutral-900 text-white dark:bg-white dark:text-black shadow-md shadow-black/10 dark:shadow-white/10";
                }
                if (isActive && (isReports || isPredictive)) {
                  return "flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all duration-200 bg-[#74313A] text-[#FDF8F5] shadow-md shadow-[#74313A]/20";
                }
                if (isActive && isSubjects) {
                  return "flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all duration-200 bg-foreground text-background shadow-md shadow-black/10 dark:shadow-white/10";
                }
                if (isActive && isToday) {
                  return "preserve-dark flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all duration-200 bg-purple-600 text-white shadow-md shadow-purple-600/20";
                }
                
                return cn(
                  "flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium text-sm transition-all duration-200",
                  isActive
                    ? "bg-primary text-primary-foreground font-semibold shadow-md shadow-primary/20"
                    : isWrapOrWhatsNew
                    ? "text-white/65 hover:text-white hover:bg-white/10"
                    : isClassrooms
                    ? "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-white/5"
                    : (isReports || isPredictive)
                      ? "text-[#74313A]/60 dark:text-[#EED3CF]/60 hover:text-[#74313A] dark:hover:text-[#EED3CF] hover:bg-[#74313A]/10 dark:hover:bg-[#EED3CF]/10"
                      : isSubjects
                      ? "text-muted-foreground hover:text-foreground hover:bg-foreground/5 dark:hover:bg-foreground/10"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                );
              }}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* User Profile Card Footer */}
      <div className={`pt-4 border-t ${isWrapOrWhatsNew ? "border-white/10" : isClassrooms ? "border-neutral-200 dark:border-white/[0.08]" : (isReports || isPredictive) ? "border-[#EED3CF]/30 dark:border-[#74313A]/30" : "border-border"}`}>
        <div className={`flex items-center justify-between p-2 rounded-xl border group ${isWrapOrWhatsNew ? "bg-white/[0.06] border-white/10" : isClassrooms ? "bg-neutral-50 dark:bg-[#0c0d0e] border-neutral-200 dark:border-white/[0.08]" : (isReports || isPredictive) ? "bg-[#74313A]/5 dark:bg-[#EED3CF]/5 border-[#EED3CF]/30 dark:border-[#74313A]/30" : "bg-muted/40 border-border"}`}>
          <NavLink 
            to="/settings?action=edit-profile" 
            className="flex items-center gap-2.5 min-w-0 flex-1 hover:opacity-80 transition-opacity cursor-pointer"
          >
            <div className={`w-8 h-8 avatar-circle rounded-full overflow-hidden flex items-center justify-center font-bold text-xs shrink-0 ${isWrapOrWhatsNew ? "bg-white/15 text-white" : isClassrooms ? "bg-neutral-200 dark:bg-white/10 text-neutral-900 dark:text-white" : (isReports || isPredictive) ? "bg-[#74313A]/20 text-[#74313A] dark:bg-[#EED3CF]/20 dark:text-[#EED3CF]" : "bg-primary/20 text-primary"}`}>
              {localAvatarUrl ? (<img src={localAvatarUrl} alt="Avatar" className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.src = "https://api.dicebear.com/7.x/notionists/svg?seed=" + encodeURIComponent(user?.name || "U"); }} />) : (user?.name?.[0] || "U")}
            </div>
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-medium truncate transition-colors ${textColor} ${isWrapOrWhatsNew ? "group-hover:text-[#b7f357]" : (isReports || isPredictive) ? "group-hover:text-[#74313A] dark:group-hover:text-[#EED3CF]" : "group-hover:text-primary"}`}>{user?.name}</p>
              <p className={`text-[10px] truncate ${mutedTextColor}`}>{user?.email}</p>
            </div>
          </NavLink>
          <button
            onClick={handleLogout}
            disabled={isLoggingOut}
            className={`p-1.5 transition-colors cursor-pointer shrink-0 ml-1 disabled:opacity-50 active:scale-90 ${isWrapOrWhatsNew ? "text-white/60 hover:text-rose-400" : (isReports || isPredictive) ? "text-[#74313A]/60 dark:text-[#EED3CF]/60 hover:text-rose-600 dark:hover:text-rose-400" : "text-muted-foreground hover:text-rose-500"}`}
            title="Log Out"
          >
            {isLoggingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </aside>
  );
};

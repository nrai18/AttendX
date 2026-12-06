import React, { useEffect, useLayoutEffect, useRef } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { BottomNav } from "./BottomNav";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { useAuthStore } from "../../stores/authStore";
import { AttendanceAnimationPopup } from "../common/AttendanceAnimationPopup";
import { FloatingChatbot } from "../common/FloatingChatbot";
import { NotificationService } from "../../services/NotificationService";

interface AppShellProps {
  title?: string;
  onAddClick?: () => void;
}

export const AppShell: React.FC<AppShellProps> = ({ title, onAddClick }) => {
  const { fetchStats } = useAttendanceStore();
  const userId = useAuthStore((state) => state.user?.id);
  const location = useLocation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    // If returning back to /settings from a settings sub-route (e.g. /settings/faq)
    const isReturningToSettings = location.pathname === "/settings" && prevPathRef.current.startsWith("/settings");
    prevPathRef.current = location.pathname;

    if (isReturningToSettings) {
      const savedSettingsScroll = Number(sessionStorage.getItem("attendx_settings_scroll")) || 0;
      if (savedSettingsScroll > 0) {
        window.scrollTo({ top: savedSettingsScroll, behavior: "instant" });
        requestAnimationFrame(() => {
          window.scrollTo({ top: savedSettingsScroll, behavior: "instant" });
        });
        return;
      }
    }

    // Scroll to top on distinct route changes
    if (!/^\/settings\/(changelog|history|update-history|feedback|support|linked-devices|devices|edit-profile|profile|app-info)$/.test(location.pathname)) window.scrollTo({ top: 0, behavior: "instant" });

    // Force the correct favicon on route change
    let link: HTMLLinkElement | null = document.querySelector("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.getElementsByTagName('head')[0].appendChild(link);
    }
    link.href = '/attendx_app_icon.png';
  }, [location.pathname]);

  useEffect(() => {
    fetchStats();
    const handleUpdate = (evt?: any) => {
      if (evt?.detail?.passive || evt?.detail?.source === "today-page" || evt?.detail?.source === "subjects-sync") return; fetchStats();
    };
    
    const handlePushRoute = (e: any) => {
      if (e.detail) {
        try {
          sessionStorage.removeItem("pending_push_route");
        } catch (_) {}
        navigateRef.current(e.detail);
      }
    };
    
    window.addEventListener("attendance-updated", handleUpdate as EventListener);
    window.addEventListener("push_route", handlePushRoute);
    try {
      const pendingRoute = sessionStorage.getItem("pending_push_route");
      if (pendingRoute) {
        sessionStorage.removeItem("pending_push_route");
        navigateRef.current(pendingRoute);
      }
    } catch (_) {}
    return () => {
      window.removeEventListener("attendance-updated", handleUpdate);
      window.removeEventListener("push_route", handlePushRoute);
    };
  }, [fetchStats, userId]);

  const isReports = location.pathname.startsWith("/report");
  const isSubjects = location.pathname === "/subjects" || location.pathname.startsWith("/subjects/");
  const isSettings = location.pathname.startsWith("/settings") || location.pathname.startsWith("/admin");
  const isSemester = location.pathname.startsWith("/semester");
  const isToday = location.pathname.startsWith("/today");
  const isTimetable = location.pathname.startsWith("/timetable");
  const isPredictive = location.pathname.startsWith("/predictive");
  const isCalendar = location.pathname.startsWith("/calendar");
  const isClassrooms = location.pathname.startsWith("/classrooms");
  const isWrapReplay = location.pathname.startsWith("/wrap") || location.pathname.startsWith("/replay");
  const isWrapOrWhatsNew = isWrapReplay || location.pathname.startsWith("/whats-new");

  useLayoutEffect(() => {
    // Reset all dynamically applied page themes
    document.body.classList.remove("theme-nova-green", "theme-terrascape", "theme-aether", "theme-frovia", "theme-orbital", "theme-classrooms-black");

    if (isSettings) {
      document.body.classList.add("theme-nova-green");
    } else if (isToday) {
      document.body.classList.add("theme-terrascape");
    } else if (isTimetable) {
      document.body.classList.add("theme-aether");
    } else if (isPredictive) {
      document.body.classList.add("theme-frovia");
    } else if (isCalendar) {
      document.body.classList.add("theme-orbital");
    } else if (isClassrooms) {
      document.body.classList.add("theme-classrooms-black");
    }

    return () => {
      document.body.classList.remove("theme-nova-green", "theme-terrascape", "theme-aether", "theme-frovia", "theme-orbital", "theme-classrooms-black");
    };
  }, [isSettings, isToday, isTimetable, isPredictive, isCalendar, isClassrooms]);

  return (
    <div className={`${isWrapReplay ? "h-[100dvh] overflow-hidden" : "min-h-screen"} ${isClassrooms ? "bg-white dark:bg-[#000000]" : isWrapOrWhatsNew ? "preserve-dark bg-[#0d0e0d] text-white" : isSemester ? "theme-peakpath bg-transparent" : isSettings ? "bg-transparent" : isReports ? "bg-[#FDF8F5] dark:bg-[#1A090C]" : "bg-transparent"} text-foreground flex flex-col md:flex-row antialiased ${isClassrooms ? "selection:bg-white selection:text-black" : isSettings || isSemester ? "selection:bg-primary selection:text-primary-foreground" : "selection:bg-[#74313A] selection:text-white"}`}>
      {/* Sidebar for Desktop */}
      {!isWrapReplay && <Sidebar />}

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 ${isWrapReplay ? "h-full overflow-hidden" : "pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-6"} ${isSubjects ? "bg-subjects-gradient" : ""}`}>
        {/* Top Header */}
        {!isWrapReplay && <TopBar title={title} onAddClick={onAddClick} />}

        {/* Page Content */}
        <main className={`flex-1 w-full max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 ${isWrapReplay ? "h-full overflow-y-auto no-scrollbar" : "overflow-x-hidden"}`}>
          <Outlet />
        </main>
      </div>

      {/* Bottom Navigation for Mobile */}
      {!isWrapReplay && <BottomNav />}

      {/* 2-Second Popup Animation Overlay */}
      <AttendanceAnimationPopup />


      {/* Floating AI Ordinance & Policy Chatbot */}
      {!isWrapReplay && <FloatingChatbot />}
    </div>
  );
};

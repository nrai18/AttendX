import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { 
  Loader2, 
  Users, 
  Plus, 
  Hash, 
  LogIn, 
  Copy, 
  Check, 
  Share2,
  CalendarDays, 
  Megaphone, 
  ShieldCheck, 
  Sparkles, 
  ArrowRight,
  ArrowLeft,
  BookOpen,
  GraduationCap,
  Layers,
  X,
  Trash2,
  AlertTriangle
} from "lucide-react";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { SoundFX } from "../../utils/soundEffects";
import { hapticMedium, hapticLight, hapticSuccess, hapticHeavy, hapticSelection } from "../../utils/haptics";
import { triggerDynamicHUD } from "../../components/ui/dynamic-island-hud";
import { ClassroomRosterModal } from "../../components/classroom/ClassroomRosterModal";
import { getClassroomBannerTheme } from "../../components/classroom/ClassroomBanner";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useCacheStore } from "../../stores/cacheStore";
import { useScrollLock } from "../../hooks/useScrollLock";

interface Classroom {
  id: string;
  name: string;
  section?: string;
  department?: string;
  batch?: string;
  joinCode: string;
  userRole: "admin" | "member";
  canPost?: boolean;
  broadcastPermission?: "admins" | "everyone" | "only_selected" | "everyone_except";
  allowedPosterIds?: string[];
  deniedPosterIds?: string[];
  _count: { members: number };
  createdBy: { name: string; email?: string };
  isDeleted?: boolean;
  isRemoved?: boolean;
}

export const ClassroomsPage = () => {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const handledJoinCodeRef = useRef<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const cachedClassrooms = useCacheStore.getState().classrooms;
  const [classrooms, setClassrooms] = useState<Classroom[]>(
    Array.isArray(cachedClassrooms) ? cachedClassrooms : []
  );
  const [isLoading, setIsLoading] = useState(!cachedClassrooms || cachedClassrooms.length === 0);
  
  // Modals state
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [inlineJoinCode, setInlineJoinCode] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteConfirmClassroom, setDeleteConfirmClassroom] = useState<Classroom | null>(null);
  const [selectedRosterClassroom, setSelectedRosterClassroom] = useState<Classroom | null>(null);
  
  // Form fields for creation
  const [newClassName, setNewClassName] = useState("");
  const [newSection, setNewSection] = useState("");
  const [newDepartment, setNewDepartment] = useState("");
  const [newBatch, setNewBatch] = useState("");
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [whooshingHubIds, setWhooshingHubIds] = useState<string[]>([]);
  const whooshingHubIdsRef = useRef<string[]>([]);
  const [newlyCreatedHubId, setNewlyCreatedHubId] = useState<string | null>(null);

  const mergeWithWhooshing = (nextList: Classroom[], currentList: Classroom[]): Classroom[] => {
    const activeWhoosh = whooshingHubIdsRef.current;
    if (activeWhoosh.length === 0) return nextList;
    const nextIds = new Set(nextList.map((c) => c.id));
    const retained = currentList.filter((c) => activeWhoosh.includes(c.id) && !nextIds.has(c.id));
    return retained.length > 0 ? [...nextList, ...retained] : nextList;
  };

  const fetchClassrooms = async (silent = false) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const fallback = useCacheStore.getState().classrooms;
      if (Array.isArray(fallback)) {
        setClassrooms((prev) => mergeWithWhooshing(fallback, prev));
      }
      setIsLoading(false);
      return;
    }
    try {
      if (!silent && classrooms.length === 0) {
        setIsLoading(true);
      }
      const res = await api.get("/classrooms", {
        silent: silent,
        skipToast: silent,
      });
      const list = Array.isArray(res.data) ? res.data : [];
      setClassrooms((prev) => mergeWithWhooshing(list, prev));
      useCacheStore.getState().cacheClassrooms(list);
    } catch (error) {
      console.error("Failed to fetch classrooms:", error);
      const fallback = useCacheStore.getState().classrooms;
      if (Array.isArray(fallback) && fallback.length > 0) {
        setClassrooms(fallback);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchClassrooms();

    const handleLiveEvent = () => {
      fetchClassrooms(true);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchClassrooms(true);
      }
    };

    const unsubCache = useCacheStore.subscribe((state) => {
      if (Array.isArray(state.classrooms)) {
        setClassrooms((prev) => {
          const next = mergeWithWhooshing(state.classrooms as Classroom[], prev);
          if (JSON.stringify(prev) !== JSON.stringify(next)) {
            return next;
          }
          return prev;
        });
      }
    });

    // 1. Event-driven updates (FCM pushes, tab focus, visibility change)
    window.addEventListener("fcm_classroom_broadcast", handleLiveEvent);
    window.addEventListener("fcm_classroom_access_updated", handleLiveEvent);
    window.addEventListener("fcm_classroom_deleted", handleLiveEvent);
    window.addEventListener("focus", handleLiveEvent);
    document.addEventListener("visibilitychange", handleVisibility);

    // 2. High-frequency 3.5s polling loop for live zero-refresh updates when online
    const interval = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        (typeof navigator === "undefined" || navigator.onLine)
      ) {
        fetchClassrooms(true);
      }
    }, 3500);

    return () => {
      clearInterval(interval);
      unsubCache();
      window.removeEventListener("fcm_classroom_broadcast", handleLiveEvent);
      window.removeEventListener("fcm_classroom_access_updated", handleLiveEvent);
      window.removeEventListener("fcm_classroom_deleted", handleLiveEvent);
      window.removeEventListener("focus", handleLiveEvent);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  // Hardware back button support for open modals
  useScrollLock(Boolean(deleteConfirmClassroom || showJoinModal || showCreateModal));

  useEffect(() => {
    const joinParam = searchParams.get("join");
    if (!joinParam) {
      handledJoinCodeRef.current = null;
      return;
    }
    const normalizedCode = joinParam.trim().toUpperCase().slice(0, 6);
    if (!normalizedCode) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("join");
      setSearchParams(nextParams, { replace: true });
      return;
    }

    // Prevent processing the same join code more than once across re-renders
    if (handledJoinCodeRef.current === normalizedCode) return;

    const existing = classrooms.find(
      (c) => !c.isDeleted && c.joinCode?.toUpperCase() === normalizedCode
    );

    if (existing) {
      handledJoinCodeRef.current = normalizedCode;
      hapticLight();
      toast.info(`Opening ${existing.name}`);
      // Atomically replace /classrooms?join=CODE with /classrooms/:id (no competing setSearchParams call)
      navigateRef.current(`/classrooms/${existing.id}`, { replace: true });
      return;
    }

    // Cold-start race guard: wait for initial classroom fetch to settle before opening the Join modal
    if (isLoading) return;

    handledJoinCodeRef.current = normalizedCode;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("join");
    setSearchParams(nextParams, { replace: true });
    hapticSelection();
    setJoinCodeInput(normalizedCode);
    setInlineJoinCode(normalizedCode);
    setShowJoinModal(true);
  }, [searchParams, classrooms, isLoading, setSearchParams]);

  useEffect(() => {
    const unregister = useBackHandlerStore.getState().register(() => {
      if (selectedRosterClassroom) {
        setSelectedRosterClassroom(null);
        return true;
      }
      if (deleteConfirmClassroom) {
        setDeleteConfirmClassroom(null);
        return true;
      }
      if (showJoinModal) {
        setShowJoinModal(false);
        return true;
      }
      if (showCreateModal) {
        setShowCreateModal(false);
        return true;
      }
      return false;
    });
    return unregister;
  }, [selectedRosterClassroom, deleteConfirmClassroom, showJoinModal, showCreateModal]);

  const handleCopyCode = (code: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    hapticSuccess();
    toast.success(`Join code ${code} copied to clipboard`);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const handleShareClassroom = async (cls: Classroom, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    hapticLight();
    const inviteUrl = `https://attendx.tech/classrooms?join=${encodeURIComponent(cls.joinCode)}`;
    const shareTitle = `Join ${cls.name} on AttendX`;
    const shareText = `Join my AttendX Classroom Hub "${cls.name}"${cls.section ? ` (Sec ${cls.section})` : ""} using code ${cls.joinCode}:`;

    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({
          title: shareTitle,
          text: shareText,
          url: inviteUrl,
          dialogTitle: "Share Classroom Invite",
        });
        hapticSuccess();
        return;
      }
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: inviteUrl,
        });
        hapticSuccess();
        return;
      }
    } catch (err: any) {
      const msg = String(err?.message || err || "").toLowerCase();
      if (msg.includes("cancel") || err?.name === "AbortError") {
        return;
      }
    }

    try {
      await navigator.clipboard.writeText(inviteUrl);
      hapticSuccess();
      toast.success("Classroom invite link copied to clipboard");
    } catch {
      toast.info(`Share link: ${inviteUrl}`);
    }
  };

  const handleJoin = async (e: React.FormEvent, codeToUse?: string) => {
    e.preventDefault();
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("Connect to the internet to join a classroom hub");
      return;
    }
    const targetCode = (codeToUse || joinCodeInput || inlineJoinCode).trim().toUpperCase();
    if (!targetCode) {
      toast.error("Please enter a 6-character join code");
      return;
    }
    try {
      setIsSubmitting(true);
      const res = await api.post("/classrooms/join", { joinCode: targetCode });
      if (res.data?._queued) {
        toast.error("Unable to verify join code offline. Check your connection.");
        return;
      }
      await fetchClassrooms(true);
      setShowJoinModal(false);
      setJoinCodeInput("");
      setInlineJoinCode("");
      const joinedHub = res.data?.classroom || res.data;
      if (joinedHub?.id) {
        setNewlyCreatedHubId(joinedHub.id);
        setTimeout(() => {
          setNewlyCreatedHubId((curr) => (curr === joinedHub.id ? null : curr));
        }, 1400);
      }
      SoundFX.playWhooshSound(0.26);
      hapticSuccess();
      triggerDynamicHUD({
        type: "success",
        label: "Classroom Hub Joined!",
        subtitle: `${joinedHub?.name || targetCode} synced to your agenda`,
        durationMs: 4400,
      });
      try {
        localStorage.setItem("onboarding_classroom", "true");
        window.dispatchEvent(new CustomEvent("onboarding-step-completed", { detail: { step: "classroom" } }));
      } catch (_) {}
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to join classroom");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("Connect to the internet to create a classroom hub");
      return;
    }
    if (!newClassName.trim()) {
      toast.error("Classroom name is required");
      return;
    }
    try {
      setIsSubmitting(true);
      const createdTitle = newClassName.trim();
      const res = await api.post("/classrooms/create", { 
        name: createdTitle,
        section: newSection.trim() || undefined,
        department: newDepartment.trim() || undefined,
        batch: newBatch.trim() || undefined,
      });
      if (res.data?._queued) {
        toast.error("Unable to create classroom hub offline. Check your connection.");
        return;
      }
      await fetchClassrooms(true);
      setShowCreateModal(false);
      if (res.data?.id) {
        setNewlyCreatedHubId(res.data.id);
        setTimeout(() => {
          setNewlyCreatedHubId((curr) => (curr === res.data.id ? null : curr));
        }, 1400);
      }
      SoundFX.playWhooshSound(0.28);
      hapticSuccess();
      triggerDynamicHUD({
        type: "hub",
        label: "Classroom Hub Created!",
        subtitle: `${createdTitle} • Share code ${res.data?.joinCode || ""} with peers`,
        durationMs: 4600,
      });
      setNewClassName("");
      setNewSection("");
      setNewDepartment("");
      setNewBatch("");
      try {
        localStorage.setItem("onboarding_classroom", "true");
        window.dispatchEvent(new CustomEvent("onboarding-step-completed", { detail: { step: "classroom" } }));
      } catch (_) {}
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to create classroom");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteClassroom = async (classroomId: string) => {
    try {
      const targetClassroom = classrooms.find(c => c.id === classroomId) || deleteConfirmClassroom;
      const targetName = targetClassroom?.name || "Classroom Hub";

      // 1. Instant aerodynamic whoosh flight & haptics
      SoundFX.playWhooshSound(0.32);
      hapticHeavy();

      // 2. Whoosh trajectory on the card
      if (!whooshingHubIdsRef.current.includes(classroomId)) {
        whooshingHubIdsRef.current = [...whooshingHubIdsRef.current, classroomId];
      }
      setWhooshingHubIds(prev => (prev.includes(classroomId) ? prev : [...prev, classroomId]));
      setDeleteConfirmClassroom(null);

      // 3. Fire API immediately & sync cacheStore so reloading/offline state never loses deletion
      setIsSubmitting(true);
      const nextCached = (useCacheStore.getState().classrooms || classrooms).filter((c) => c.id !== classroomId);
      useCacheStore.getState().cacheClassrooms(nextCached);

      const deletePromise = api.delete(`/classrooms/${classroomId}`).catch((error: any) => {
        if (targetClassroom) {
          const cur = useCacheStore.getState().classrooms || [];
          if (!cur.some((c: any) => c.id === targetClassroom.id)) {
            useCacheStore.getState().cacheClassrooms([...cur, targetClassroom]);
          }
        }
        throw error;
      });

      // 4. Dynamic Island HUD notification as card whooshes off
      setTimeout(() => {
        triggerDynamicHUD({
          type: "trash",
          label: "Classroom Hub Disbanded",
          subtitle: `${targetName} • Enrolled peers alerted via push`,
          durationMs: 4500,
        });
      }, 550);

      // 5. Commit UI removal after full 1.25s whoosh flight completes
      setTimeout(async () => {
        whooshingHubIdsRef.current = whooshingHubIdsRef.current.filter((id) => id !== classroomId);
        setClassrooms(prev => prev.filter(c => c.id !== classroomId));
        setWhooshingHubIds(prev => prev.filter(id => id !== classroomId));
        try {
          await deletePromise;
          fetchClassrooms(true);
        } catch (error: any) {
          toast.error(error.response?.data?.message || "Failed to disband classroom");
          fetchClassrooms(true);
        } finally {
          setIsSubmitting(false);
        }
      }, 1250);
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to disband classroom");
    }
  };

  const handleLeaveClassroom = async (classroomId: string) => {
    try {
      const targetClassroom = classrooms.find(c => c.id === classroomId);
      const targetName = targetClassroom?.name || "Section Hub";

      // 1. Instant aerodynamic whoosh flight & haptics
      SoundFX.playWhooshSound(0.28);
      hapticMedium();

      // 2. Whoosh trajectory on the card
      if (!whooshingHubIdsRef.current.includes(classroomId)) {
        whooshingHubIdsRef.current = [...whooshingHubIdsRef.current, classroomId];
      }
      setWhooshingHubIds(prev => (prev.includes(classroomId) ? prev : [...prev, classroomId]));

      setIsSubmitting(true);
      const nextCached = (useCacheStore.getState().classrooms || classrooms).filter((c) => c.id !== classroomId);
      useCacheStore.getState().cacheClassrooms(nextCached);

      const leavePromise = api.delete(`/classrooms/${classroomId}/leave`).catch((error: any) => {
        if (targetClassroom) {
          const cur = useCacheStore.getState().classrooms || [];
          if (!cur.some((c: any) => c.id === targetClassroom.id)) {
            useCacheStore.getState().cacheClassrooms([...cur, targetClassroom]);
          }
        }
        throw error;
      });

      // 3. Dynamic Island HUD notification
      setTimeout(() => {
        triggerDynamicHUD({
          type: "trash",
          label: "Classroom Hub Removed",
          subtitle: `${targetName} cleared from your dashboard`,
          durationMs: 4000,
        });
      }, 550);

      // 4. Commit UI removal after full 1.25s whoosh flight completes
      setTimeout(async () => {
        whooshingHubIdsRef.current = whooshingHubIdsRef.current.filter((id) => id !== classroomId);
        setClassrooms(prev => prev.filter(c => c.id !== classroomId));
        setWhooshingHubIds(prev => prev.filter(id => id !== classroomId));
        try {
          await leavePromise;
          fetchClassrooms(true);
        } catch (error: any) {
          toast.error(error.response?.data?.message || "Failed to remove classroom");
          fetchClassrooms(true);
        } finally {
          setIsSubmitting(false);
        }
      }, 1250);
    } catch (error: any) {
      toast.error(error.response?.data?.message || "Failed to remove classroom");
    }
  };

  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-neutral-900 dark:text-white" />
        <p className="text-xs text-muted-foreground font-mono tracking-wider uppercase">Loading academic channels...</p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-8 max-w-5xl mx-auto w-full pb-28 md:pb-12 animate-in fade-in slide-in-from-bottom-2 duration-300 ease-out">
      {/* Header with Academic Context */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-border/40 pb-6">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
          <button
            onClick={() => {
              hapticLight();
              navigate("/settings");
            }}
            className="p-2.5 mt-1 sm:mt-0 hover:bg-neutral-100 dark:hover:bg-white/5 rounded-xl transition-colors text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white border border-neutral-200 dark:border-white/10 shrink-0 cursor-pointer active:scale-95 shadow-xs"
            title="Back to Settings"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[11px] font-mono tracking-wide uppercase bg-black/5 dark:bg-white/[0.04] text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-white/10 mb-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Batch Channels & Timetable Sync
            </div>
            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-foreground leading-tight">
              Classrooms & Sections
            </h1>
            <p className="text-sm text-muted-foreground mt-1 max-w-xl">
              Synchronize verified schedules, official CR announcements, and peer section rosters.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 w-full lg:w-auto shrink-0 flex-wrap">
          <button 
            onClick={() => {
              hapticMedium();
              setShowJoinModal(true);
            }}
            className="flex-1 lg:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0c0d0e] hover:bg-neutral-100 dark:hover:bg-white/5 text-neutral-900 dark:text-white text-xs font-semibold tracking-wide transition-all shadow-xs active:scale-[0.98] shrink-0 whitespace-nowrap"
          >
            <LogIn className="w-4 h-4 text-neutral-700 dark:text-neutral-300" />
            Join with Code
          </button>
          <button 
            onClick={() => {
              hapticMedium();
              setShowCreateModal(true);
            }}
            className="preserve-dark flex-1 lg:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-black hover:bg-neutral-800 dark:hover:bg-neutral-100 text-xs font-semibold tracking-wide transition-all shadow-xs active:scale-[0.98] shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create Hub
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {classrooms.length === 0 ? (
        <div className="space-y-6">
          {/* Dual Action Cards (High Density Replacement for the Empty Void) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Action Card 1: Student Join Card */}
            <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#08080a] p-6 flex flex-col justify-between space-y-5 hover:border-neutral-300 dark:hover:border-white/20 transition-all shadow-xs">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-neutral-100 dark:bg-white/5 border border-neutral-200 dark:border-white/10 flex items-center justify-center text-neutral-800 dark:text-neutral-200">
                    <GraduationCap className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-600 dark:text-neutral-400 px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-white/5 border border-neutral-200 dark:border-white/10">
                    Student Access
                  </span>
                </div>
                <h3 className="text-lg font-bold text-foreground">
                  Join Your Section
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Enter the 6-character code from your Class Representative (CR) to instantly mirror your section's weekly timetable and lecture alerts.
                </p>
              </div>

              <form 
                onSubmit={(e) => handleJoin(e, inlineJoinCode)}
                className="space-y-3 pt-2 border-t border-border/40"
              >
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Hash className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input 
                      type="text" 
                      value={inlineJoinCode}
                      onChange={(e) => setInlineJoinCode(e.target.value.toUpperCase())}
                      maxLength={6}
                      className="w-full pl-9 pr-3 py-2.5 bg-neutral-50 dark:bg-[#050507] border border-neutral-300 dark:border-white/15 rounded-xl text-neutral-900 dark:text-white font-mono text-sm tracking-widest uppercase focus:border-neutral-900 dark:focus:border-white focus:ring-1 focus:ring-neutral-900/10 dark:focus:ring-white/10 outline-none transition-all"
                    />
                  </div>
                  <button 
                    type="submit"
                    disabled={isSubmitting || inlineJoinCode.trim().length === 0}
                    onClick={() => hapticMedium()}
                    className="preserve-dark px-4 py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-black hover:bg-neutral-800 dark:hover:bg-neutral-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold tracking-wide transition-all inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <>
                        Join
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground/80 flex items-center gap-1 font-mono">
                  <span>💡</span> Ask your CR or faculty for your 6-digit sync key.
                </p>
              </form>
            </div>

            {/* Action Card 2: CR Hub Creator */}
            <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#08080a] p-6 flex flex-col justify-between space-y-5 hover:border-neutral-300 dark:hover:border-white/20 transition-all shadow-xs">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                    <Layers className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20">
                    CR / Faculty Hub
                  </span>
                </div>
                <h3 className="text-lg font-bold text-foreground">
                  Establish a Batch Hub
                </h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Are you a Class Representative? Set up your department section (e.g. CSE 5A) to broadcast emergency slot shifts, lab demos, and timetable updates.
                </p>
              </div>

              <div className="pt-2 border-t border-border/40">
                <button 
                  onClick={() => {
                    hapticMedium();
                    setShowCreateModal(true);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0c0d0e] hover:bg-neutral-100 dark:hover:bg-white/5 text-neutral-900 dark:text-white text-xs font-semibold tracking-wide transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Configure New Section Hub
                </button>
                <p className="text-[11px] text-muted-foreground/80 mt-2 text-center font-mono">
                  Generates an instant 6-character sync key for peers.
                </p>
              </div>
            </div>
          </div>

          {/* Capabilities Grid */}
          <div className="pt-4">
            <h4 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-3 px-1">
              Synchronized Section Infrastructure
            </h4>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#08080a] space-y-2">
                <div className="flex items-center gap-2 text-foreground font-semibold text-sm">
                  <CalendarDays className="w-4 h-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
                  Timetable Sync
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Inherit CR-verified lecture and laboratory schedules without manual slot entry.
                </p>
              </div>

              <div className="p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#08080a] space-y-2">
                <div className="flex items-center gap-2 text-foreground font-semibold text-sm">
                  <Megaphone className="w-4 h-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
                  Verified CR Broadcasts
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Direct classroom notices for room changes, cancellations, and syllabus notes.
                </p>
              </div>

              <div className="p-4 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#08080a] space-y-2">
                <div className="flex items-center gap-2 text-foreground font-semibold text-sm">
                  <ShieldCheck className="w-4 h-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
                  Distraction Free
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Academic-only communication channel free from group chat spam or lost attachments.
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Active Classrooms Grid */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <style>{`
            @keyframes hubWhooshTrajectory {
              0% {
                transform: perspective(800px) translateY(0) translateX(0) scale(1) rotateY(0deg) rotateZ(0deg);
                opacity: 1;
                filter: blur(0px);
              }
              20% {
                transform: perspective(800px) translateY(-6px) translateX(-18px) scale(1.02) rotateY(-8deg) rotateZ(-2deg);
                opacity: 0.95;
                box-shadow: 0 8px 32px rgba(244, 63, 94, 0.35);
              }
              100% {
                transform: perspective(800px) translateY(-32px) translateX(125%) scale(0.6) rotateY(28deg) rotateZ(12deg);
                opacity: 0;
                filter: blur(10px);
                visibility: hidden;
              }
            }

            @keyframes hubWhooshIn {
              0% {
                transform: perspective(800px) translateY(-35px) scale(0.88) rotateX(16deg);
                opacity: 0;
                filter: blur(8px);
              }
              65% {
                transform: perspective(800px) translateY(4px) scale(1.02) rotateX(-2deg);
                opacity: 1;
                filter: blur(0px);
              }
              100% {
                transform: perspective(800px) translateY(0) scale(1) rotateX(0deg);
                opacity: 1;
                filter: blur(0px);
              }
            }
          `}</style>
          {classrooms.map((cls) => {
            const isAdmin = cls.userRole === "admin";
            const isCopied = copiedCode === cls.joinCode;
            const isWhooshing = whooshingHubIds.includes(cls.id);
            const isNewlyCreated = newlyCreatedHubId === cls.id;
            const bannerTheme = getClassroomBannerTheme(cls.name, cls.department, cls.section);
            
            return (
              <div 
                key={cls.id}
                style={{
                  animation: isWhooshing
                    ? "hubWhooshTrajectory 1.25s cubic-bezier(0.22, 1, 0.36, 1) forwards"
                    : isNewlyCreated
                    ? "hubWhooshIn 1.25s cubic-bezier(0.16, 1, 0.3, 1) forwards"
                    : undefined,
                  pointerEvents: isWhooshing ? "none" : undefined,
                }}
                className={`group rounded-2xl sm:rounded-3xl border transition-all duration-300 flex flex-col justify-between overflow-hidden shadow-xs hover:shadow-xl ${
                  cls.isDeleted || cls.isRemoved
                    ? "bg-rose-500/[0.04] dark:bg-[#0e0708] border-dashed border-rose-500/50 hover:border-rose-500/80 shadow-rose-950/20 opacity-80 grayscale-[0.45]"
                    : "bg-white dark:bg-[#0c0d0e] border-neutral-200 dark:border-white/10 hover:border-neutral-400 dark:hover:border-white/25"
                }`}
              >
                {/* 1. Google Classroom Thematic Top Header Banner */}
                <div className="relative h-32 sm:h-36 w-full overflow-hidden p-4 sm:p-5 flex flex-col justify-between select-none">
                  {/* Full-Bleed Vector SVG Illustration */}
                  <div className={`absolute inset-0 pointer-events-none transition-opacity ${cls.isDeleted || cls.isRemoved ? "opacity-35" : "opacity-100"}`}>
                    {bannerTheme.renderIllustration()}
                  </div>

                  {/* Top Row: Academic Tags & Status Badges */}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {cls.department && (
                        <span className="text-[10px] font-mono uppercase font-semibold px-2 py-0.5 rounded-full bg-slate-950/45 backdrop-blur-md text-slate-100 border border-white/15">
                          {cls.department}
                        </span>
                      )}
                      {cls.section && (
                        <span className="text-[10px] font-mono uppercase font-semibold px-2 py-0.5 rounded-full bg-slate-950/45 backdrop-blur-md text-slate-100 border border-white/15">
                          Sec {cls.section}
                        </span>
                      )}
                    </div>

                    {cls.isDeleted || cls.isRemoved ? (
                      <span className="inline-flex items-center gap-1 bg-rose-500/85 backdrop-blur-md text-slate-50 text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md shadow-xs">
                        <AlertTriangle className="w-3 h-3" />
                        {cls.isRemoved ? "Removed" : "Disbanded"}
                      </span>
                    ) : isAdmin ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="inline-flex items-center gap-1 bg-emerald-500/85 backdrop-blur-md text-slate-50 text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full shadow-xs">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-50 animate-pulse" />
                          CR / Admin
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDeleteConfirmClassroom(cls);
                          }}
                          title="Disband Classroom"
                          className="w-7 h-7 rounded-full bg-slate-950/45 hover:bg-rose-500/85 backdrop-blur-md text-slate-100 hover:text-slate-50 flex items-center justify-center transition-colors border border-white/15 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] font-mono uppercase text-slate-100 px-2 py-0.5 rounded-full bg-slate-950/45 backdrop-blur-md border border-white/15 shrink-0">
                        Member
                      </span>
                    )}
                  </div>

                  {/* Bottom Row inside Banner: Class Title & Instructor/Creator */}
                  <div className="relative z-10 space-y-0.5">
                    <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-50 drop-shadow-md line-clamp-1 group-hover:text-amber-200 transition-colors">
                      {cls.name}
                    </h3>
                    <p className="text-xs text-slate-100/85 font-medium drop-shadow-xs line-clamp-1">
                      {cls.isRemoved ? (
                        <span className="text-rose-300 font-semibold">⚠️ You were removed from this classroom</span>
                      ) : cls.isDeleted ? (
                        <span className="text-rose-300 font-semibold">⚠️ Section disbanded by CR</span>
                      ) : (
                        `Created by ${cls.createdBy?.name || "Academic Representative"}`
                      )}
                    </p>
                  </div>
                </div>

                {/* 2. Lower Action Bar */}
                <div className="p-4 sm:p-5 pt-3 sm:pt-3.5 bg-white dark:bg-[#0c0d0e] flex items-center justify-between gap-3 flex-wrap border-t border-neutral-100 dark:border-white/[0.06]">
                  <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        hapticLight();
                        setSelectedRosterClassroom(cls);
                      }}
                      className="inline-flex items-center gap-1.5 font-mono text-xs px-2.5 py-1.5 rounded-xl bg-neutral-100/90 dark:bg-white/[0.06] border border-neutral-200/90 dark:border-white/10 hover:border-neutral-400 dark:hover:border-white/20 text-neutral-800 dark:text-neutral-200 hover:text-foreground transition-all cursor-pointer shadow-2xs active:scale-95"
                      title="View enrolled classmates"
                    >
                      <Users className="w-3.5 h-3.5 text-neutral-600 dark:text-neutral-400" />
                      <span className="font-semibold text-foreground">{cls._count.members}</span> {cls._count.members === 1 ? "Peer" : "Peers"}
                    </button>

                    {!cls.isDeleted && (
                      <button
                        type="button"
                        onClick={(e) => handleCopyCode(cls.joinCode, e)}
                        title="Copy Join Code"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-neutral-100/90 dark:bg-white/[0.06] hover:bg-neutral-200 dark:hover:bg-white/10 text-neutral-900 dark:text-white font-mono text-[11px] border border-neutral-200/90 dark:border-white/10 transition-colors shadow-2xs active:scale-95 cursor-pointer"
                      >
                        <Hash className="w-3 h-3 text-neutral-500 dark:text-neutral-400" />
                        <span className="tracking-wider font-semibold">{cls.joinCode}</span>
                        {isCopied ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3 text-neutral-400 hover:text-foreground" />
                        )}
                      </button>
                    )}

                    {!cls.isDeleted && (
                      <button
                        type="button"
                        onClick={(e) => handleShareClassroom(cls, e)}
                        title="Share Classroom Invite Link"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-neutral-100/90 dark:bg-white/[0.06] hover:bg-neutral-200 dark:hover:bg-white/10 text-neutral-900 dark:text-white text-[11px] font-semibold border border-neutral-200/90 dark:border-white/10 transition-colors shadow-2xs active:scale-95 cursor-pointer"
                      >
                        <Share2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        <span>Share</span>
                      </button>
                    )}
                  </div>

                  {cls.isDeleted || cls.isRemoved ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleLeaveClassroom(cls.id);
                      }}
                      className="inline-flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/40 border border-rose-400 ring-2 ring-rose-500/30 transition-all active:scale-95 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-white" />
                      Remove Hub
                    </button>
                  ) : (
                    <Link
                      to={`/classrooms/${cls.id}`}
                      onClick={() => {
                        hapticLight();
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-900 dark:text-white hover:text-emerald-600 dark:hover:text-emerald-400 px-3.5 py-1.5 rounded-xl bg-neutral-100 dark:bg-white/5 hover:bg-neutral-200 dark:hover:bg-white/10 border border-neutral-200/80 dark:border-white/10 transition-all shadow-2xs active:scale-95 group/link"
                    >
                      Enter Hub
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover/link:translate-x-1 text-emerald-500" />
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Delete / Disband Classroom Confirmation Modal */}
      {deleteConfirmClassroom && createPortal(
        <div
          onClick={() => setDeleteConfirmClassroom(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center px-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] sm:p-4 bg-white/50 dark:bg-black/60 backdrop-blur-xl animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white/85 dark:bg-[#0d0e11]/85 backdrop-blur-2xl border border-slate-900/10 dark:border-white/15 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-5 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">Disband Section Hub</h3>
                  <p className="text-xs text-muted-foreground">Permanent CR Deletion</p>
                </div>
              </div>
              <button 
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDeleteConfirmClassroom(null);
                }}
                className="w-8 h-8 rounded-full hover:bg-slate-900/10 dark:hover:bg-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/60 dark:bg-white/[0.04] border border-slate-900/10 dark:border-white/10 space-y-1.5 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">
                Are you sure you want to delete <span className="text-rose-500 font-bold">{deleteConfirmClassroom.name}</span>?
              </p>
              <p>
                • All enrolled peers will be notified via high-priority push notification that this classroom was disbanded.
              </p>
              <p>
                • The hub will be greyed out on peers' devices with an alert to remove it from their dashboards.
              </p>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button 
                type="button" 
                onClick={() => setDeleteConfirmClassroom(null)} 
                className="px-4 py-2.5 text-xs font-semibold rounded-xl text-muted-foreground hover:text-foreground hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button 
                type="button"
                disabled={isSubmitting}
                onClick={() => handleDeleteClassroom(deleteConfirmClassroom.id)}
                className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-slate-50 rounded-xl text-xs font-semibold tracking-wide transition-all disabled:opacity-40 inline-flex items-center gap-1.5 active:scale-[0.98] cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Disbanding...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Disband Classroom
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Join Modal */}
      {showJoinModal && createPortal(
        <div
          onClick={() => setShowJoinModal(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center px-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] sm:p-4 bg-white/50 dark:bg-black/60 backdrop-blur-xl animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white/85 dark:bg-[#0d0e11]/85 backdrop-blur-2xl border border-slate-900/10 dark:border-white/15 rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-5 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-foreground">Join Classroom</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Enter your 6-character section sync key.</p>
              </div>
              <button 
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowJoinModal(false);
                }}
                className="w-8 h-8 rounded-full hover:bg-slate-900/10 dark:hover:bg-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => handleJoin(e, joinCodeInput)} className="space-y-4">
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-2">
                  6-Digit Join Code
                </label>
                <input 
                  type="text" 
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  maxLength={6}
                  autoFocus
                  className="w-full bg-white/70 dark:bg-black/30 border border-slate-900/15 dark:border-white/15 rounded-2xl p-3.5 text-neutral-900 dark:text-white font-mono text-center tracking-[0.4em] text-2xl font-bold focus:border-slate-900 dark:focus:border-white focus:ring-2 focus:ring-slate-900/10 dark:focus:ring-white/10 outline-none transition-all uppercase"
                  required
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button 
                  type="button" 
                  onClick={() => setShowJoinModal(false)} 
                  className="px-4 py-2.5 text-xs font-semibold rounded-xl text-muted-foreground hover:text-foreground hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={isSubmitting || joinCodeInput.trim().length === 0} 
                  className="px-5 py-2.5 bg-slate-900 text-slate-50 dark:bg-slate-50 dark:text-slate-950 hover:opacity-90 rounded-xl text-xs font-semibold tracking-wide transition-all disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Connecting...
                    </>
                  ) : (
                    "Join Hub"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Create Modal */}
      {showCreateModal && createPortal(
        <div
          onClick={() => setShowCreateModal(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center px-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] sm:p-4 bg-white/50 dark:bg-black/60 backdrop-blur-xl animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white/85 dark:bg-[#0d0e11]/85 backdrop-blur-2xl border border-slate-900/10 dark:border-white/15 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-5 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-foreground">Create Section Hub</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Establish an academic group for your batch.</p>
              </div>
              <button 
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowCreateModal(false);
                }}
                className="w-8 h-8 rounded-full hover:bg-slate-900/10 dark:hover:bg-white/10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-1.5">
                  Classroom / Hub Name <span className="text-rose-500">*</span>
                </label>
                <input 
                  type="text" 
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  className="w-full bg-white/70 dark:bg-black/30 border border-slate-900/15 dark:border-white/15 rounded-xl px-3.5 py-2.5 text-neutral-900 dark:text-white text-sm focus:border-slate-900 dark:focus:border-white focus:ring-1 focus:ring-slate-900/10 dark:focus:ring-white/10 outline-none transition-all"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-1.5">
                    Section
                  </label>
                  <input 
                    type="text" 
                    value={newSection}
                    onChange={(e) => setNewSection(e.target.value)}
                    className="w-full bg-white/70 dark:bg-black/30 border border-slate-900/15 dark:border-white/15 rounded-xl px-3.5 py-2.5 text-neutral-900 dark:text-white text-sm focus:border-slate-900 dark:focus:border-white focus:ring-1 focus:ring-slate-900/10 dark:focus:ring-white/10 outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-1.5">
                    Department
                  </label>
                  <input 
                    type="text" 
                    value={newDepartment}
                    onChange={(e) => setNewDepartment(e.target.value)}
                    className="w-full bg-white/70 dark:bg-black/30 border border-slate-900/15 dark:border-white/15 rounded-xl px-3.5 py-2.5 text-neutral-900 dark:text-white text-sm focus:border-slate-900 dark:focus:border-white focus:ring-1 focus:ring-slate-900/10 dark:focus:ring-white/10 outline-none transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono uppercase tracking-wider text-muted-foreground mb-1.5">
                  Academic Batch / Year (Optional)
                </label>
                <input 
                  type="text" 
                  value={newBatch}
                  onChange={(e) => setNewBatch(e.target.value)}
                  className="w-full bg-white/70 dark:bg-black/30 border border-slate-900/15 dark:border-white/15 rounded-xl px-3.5 py-2.5 text-neutral-900 dark:text-white text-sm focus:border-slate-900 dark:focus:border-white focus:ring-1 focus:ring-slate-900/10 dark:focus:ring-white/10 outline-none transition-all"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button 
                  type="button" 
                  onClick={() => setShowCreateModal(false)} 
                  className="px-4 py-2.5 text-xs font-semibold rounded-xl text-muted-foreground hover:text-foreground hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={isSubmitting || !newClassName.trim()} 
                  className="px-5 py-2.5 bg-slate-900 text-slate-50 dark:bg-slate-50 dark:text-slate-950 hover:opacity-90 rounded-xl text-xs font-semibold tracking-wide transition-all disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    "Create Hub"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
      {/* Classroom Roster & Classmates Modal */}
      {selectedRosterClassroom && (
        <ClassroomRosterModal
          isOpen={Boolean(selectedRosterClassroom)}
          onClose={() => setSelectedRosterClassroom(null)}
          classroomId={selectedRosterClassroom.id}
          classroomName={selectedRosterClassroom.name}
          isCrOrAdmin={selectedRosterClassroom.userRole === "admin"}
          canBroadcast={selectedRosterClassroom.canPost ?? selectedRosterClassroom.userRole === "admin"}
          isDeleted={Boolean(selectedRosterClassroom.isDeleted)}
          initialPermission={selectedRosterClassroom.broadcastPermission || "admins"}
          initialAllowedPosterIds={selectedRosterClassroom.allowedPosterIds || []}
          initialDeniedPosterIds={selectedRosterClassroom.deniedPosterIds || []}
          onPermissionsUpdated={(newPerms) => {
            setClassrooms((prev) =>
              prev.map((c) =>
                c.id === selectedRosterClassroom.id
                  ? {
                      ...c,
                      broadcastPermission: newPerms.broadcastPermission,
                      allowedPosterIds: newPerms.allowedPosterIds,
                      deniedPosterIds: newPerms.deniedPosterIds,
                    }
                  : c
              )
            );
            setSelectedRosterClassroom((prev) =>
              prev
                ? {
                    ...prev,
                    broadcastPermission: newPerms.broadcastPermission,
                    allowedPosterIds: newPerms.allowedPosterIds,
                    deniedPosterIds: newPerms.deniedPosterIds,
                  }
                : null
            );
            fetchClassrooms(true);
          }}
        />
      )}
    </div>
  );
};

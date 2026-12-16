import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { User as UserIcon, Gift, X, Sparkles, Check, Lock, Eye, EyeOff, Clock, ChevronDown } from "lucide-react";
import { api } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import { useSyncStore } from "../../stores/syncStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useOverlayQueueStore } from "../../stores/overlayQueueStore";
import { useScrollLock } from "../../hooks/useScrollLock";

const LATER_KEY = "attendx_profile_prompt_later_at";
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000; // 3 days before auto-opening sheet again

export const ProfileCompletionPrompt: React.FC<{ disabled?: boolean }> = ({
  disabled = false,
}) => {
  const location = useLocation();
  const { user, isAuthenticated, _hasHydrated, setUser } = useAuthStore();

  const missingDetails = useMemo(() => {
    if (!isAuthenticated || !user) return false;
    return !user.birthday || !user.gender;
  }, [isAuthenticated, user]);

  const isExcludedRoute =
    location.pathname.startsWith("/wrap") ||
    location.pathname.startsWith("/replay") ||
    location.pathname.startsWith("/whats-new") ||
    location.pathname === "/login" ||
    location.pathname === "/signup" ||
    location.pathname === "/";

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const [saving, setSaving] = useState(false);

  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [name, setName] = useState(user?.name || "");
  const [birthday, setBirthday] = useState(
    user?.birthday ? String(user.birthday).slice(0, 10) : "",
  );
  const [gender, setGender] = useState(user?.gender || "");
  const [department, setDepartment] = useState(user?.department || "");
  const [autoTerminateMonths, setAutoTerminateMonths] = useState<number>(
    user?.autoTerminateMonths == null ? 1 : Number(user.autoTerminateMonths),
  );
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setName(user.name || "");
    setBirthday(user.birthday ? String(user.birthday).slice(0, 10) : "");
    setGender(user.gender || "");
    setDepartment(user.department || "");
    setAutoTerminateMonths(
      user.autoTerminateMonths == null ? 1 : Number(user.autoTerminateMonths),
    );
  }, [user]);

  const {
    activeOverlay,
    versionGateCleared,
    claimOverlay,
    releaseOverlay,
    markProfileResolved,
    resetQueue,
  } = useOverlayQueueStore();

  useEffect(() => {
    if (!isAuthenticated) {
      setIsSheetOpen(false);
      setNudgeDismissed(false);
      resetQueue();
    }
  }, [isAuthenticated, resetQueue]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!_hasHydrated || !isAuthenticated) return;
    if (disabled || !versionGateCleared || isExcludedRoute) {
      setIsSheetOpen(false);
      releaseOverlay("profile");
      return;
    }
    if (isOffline) {
      setIsSheetOpen(false);
      releaseOverlay("profile");
      markProfileResolved(true);
      return;
    }
    if (!missingDetails) {
      markProfileResolved(true);
      return;
    }
    try {
      const lastLater = Number(localStorage.getItem(LATER_KEY) || "0");
      if (lastLater && Date.now() - lastLater < SNOOZE_MS) {
        markProfileResolved(true);
        return;
      }
    } catch {}

    const t = window.setTimeout(() => {
      if (claimOverlay("profile")) {
        setIsSheetOpen(true);
      }
    }, 1200);
    return () => window.clearTimeout(t);
  }, [
    _hasHydrated,
    isAuthenticated,
    missingDetails,
    disabled,
    versionGateCleared,
    isExcludedRoute,
    isOffline,
    activeOverlay,
    claimOverlay,
    releaseOverlay,
    markProfileResolved,
  ]);

  const handleLater = useCallback(() => {
    try {
      localStorage.setItem(LATER_KEY, String(Date.now()));
    } catch {}
    setIsSheetOpen(false);
    markProfileResolved(true);
  }, [markProfileResolved]);

  useEffect(() => {
    const onOpen = () => {
      if (!missingDetails || isOffline) return;
      if (!claimOverlay("profile", { force: true })) return;
      setIsSheetOpen(true);
    };
    window.addEventListener("attendx-open-profile-prompt", onOpen);
    return () => window.removeEventListener("attendx-open-profile-prompt", onOpen);
  }, [claimOverlay, missingDetails, isOffline]);

  useScrollLock(isSheetOpen);

  useEffect(() => {
    if (!isSheetOpen) return;
    const unregister = useBackHandlerStore.getState().register(() => {
      handleLater();
      return true;
    });
    return () => unregister();
  }, [isSheetOpen, handleLater]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    setPasswordError(null);
    const trimmedPass = newPassword.trim();
    if (trimmedPass.length > 0 && trimmedPass.length < 6) {
      setPasswordError("Password must be at least 6 characters.");
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        name: name.trim() || user.name,
      };
      if (birthday) {
        payload.birthday = /^\d{4}-\d{2}-\d{2}$/.test(birthday)
          ? `${birthday}T00:00:00.000Z`
          : birthday;
      }
      if (gender) payload.gender = gender;
      if (department.trim()) payload.department = department.trim();
      payload.autoTerminateMonths = autoTerminateMonths === 0 ? null : autoTerminateMonths;
      if (trimmedPass.length >= 6) payload.newPassword = trimmedPass;

      const res = await api.patch("/users/me", payload);
      if (trimmedPass.length >= 6) {
        try {
          const PasswordCred = (window as any).PasswordCredential;
          if (PasswordCred && navigator.credentials?.store && user.email) {
            navigator.credentials
              .store(
                new PasswordCred({
                  id: user.email,
                  password: trimmedPass,
                  name: payload.name || user.email,
                }),
              )
              .catch(() => {});
          }
        } catch {}
      }
      if (res?.data) {
        setUser({ ...user, ...res.data });
      } else {
        setUser({ ...user, ...payload, ...(trimmedPass ? { hasPassword: true } : {}) });
      }
      setNewPassword("");
      setIsSheetOpen(false);
      setNudgeDismissed(true);
      markProfileResolved(true);
      try {
        const { triggerDynamicHUD } = await import("../ui/dynamic-island-hud");
        triggerDynamicHUD({
          type: "success",
          title: "Profile Completed",
          subtitle: "We've saved your personal details!",
          durationMs: 3800,
        });
      } catch {}
    } catch {
      // api interceptor handles errors cleanly
    } finally {
      setSaving(false);
    }
  };

  const isPeerSyncPillVisible = useSyncStore((s) =>
    Boolean(s.activeCode && s.expiresAt && s.expiresAt > Date.now() && !s.pillDismissed),
  );
  if (!missingDetails || disabled || !versionGateCleared || isExcludedRoute || isOffline || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <>
      {/* Celebratory Personal Details Bottom Sheet */}
      <AnimatePresence>
        {isSheetOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-md p-0 sm:p-4"
            onClick={handleLater}
          >
            <motion.form
              onSubmit={handleSave}
              initial={{ y: 64, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 64, opacity: 0 }}
              transition={{ type: "spring", stiffness: 300, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="preserve-dark w-full sm:max-w-md max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top,0px))] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#0e1411] text-white border border-white/15 p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[#b7f357] font-bold mb-1">
                    <Sparkles className="w-3 h-3" />
                    <span>Personalize AttendX</span>
                  </div>
                  <h3 className="text-xl font-black tracking-tight leading-snug">
                    It&apos;s all about{" "}
                    <span className="italic font-serif text-[#b7f357]">celebrating you</span>
                  </h3>
                  <p className="text-xs text-white/70 mt-1">
                    Complete your profile so we can surprise you on your special days!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLater}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white/75 cursor-pointer shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-white/65">
                    Name
                  </span>
                  <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/[0.06] border border-white/10">
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your full name"
                      className="bg-transparent flex-1 text-white placeholder:text-white/35 focus:outline-none text-xs"
                    />
                    <UserIcon className="w-4 h-4 text-white/45 shrink-0" />
                  </div>
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-white/65">
                    Birthday
                  </span>
                  <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/[0.06] border border-white/10">
                    <input
                      type="date"
                      value={birthday}
                      onChange={(e) => setBirthday(e.target.value)}
                      className="bg-transparent flex-1 text-white focus:outline-none text-xs [color-scheme:dark]"
                    />
                    <Gift className="w-4 h-4 text-[#b7f357] shrink-0" />
                  </div>
                </label>

                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-white/65 block">
                    Gender
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: "male", label: "Male" },
                      { id: "female", label: "Female" },
                      { id: "other", label: "Other" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setGender(opt.id)}
                        className={`py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition ${
                          gender === opt.id
                            ? "bg-[#b7f357]/20 border-[#b7f357] text-[#b7f357]"
                            : "bg-white/[0.05] border-white/10 text-white/75 hover:bg-white/[0.08]"
                        }`}
                      >
                        {gender === opt.id && <Check className="w-3 h-3" />}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-white/65">
                    Department / Branch (Optional)
                  </span>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g. CSE, ECE"
                    className="w-full px-3 py-2.5 rounded-xl bg-white/[0.06] border border-white/10 text-white placeholder:text-white/35 focus:outline-none text-xs"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-white/65 flex items-center gap-1.5">
                    <Clock className="w-3 h-3 text-[#b7f357]" />
                    Auto-Log Out Inactive Sessions
                  </span>
                  <div className="relative">
                    <select
                      value={autoTerminateMonths}
                      onChange={(e) => setAutoTerminateMonths(Number(e.target.value))}
                      className="w-full appearance-none px-3 py-2.5 pr-8 rounded-xl bg-[#181f0e] border border-white/15 text-white focus:outline-none text-xs cursor-pointer"
                    >
                      <option value={1}>1 month (Default)</option>
                      <option value={3}>3 months</option>
                      <option value={6}>6 months</option>
                      <option value={12}>1 year</option>
                      <option value={0}>Never</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-white/50 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                  <p className="text-[10px] text-white/50 leading-snug">
                    Signed-in sessions inactive past this window are automatically logged out with an email alert (default: 1 month). Adjust anytime in Edit Profile or Linked Devices.
                  </p>
                </label>

                {!user?.hasPassword && (
                  <label className="block space-y-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-white/65">
                      Set Password for Email Login (Optional)
                    </span>
                    <input
                      type="email"
                      name="username"
                      autoComplete="username"
                      value={user?.email || ""}
                      readOnly
                      tabIndex={-1}
                      className="sr-only"
                    />
                    <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/[0.06] border border-white/10">
                      <Lock className="w-4 h-4 text-white/45 shrink-0" />
                      <input
                        type={showNewPassword ? "text" : "password"}
                        name="new-password"
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          if (passwordError) setPasswordError(null);
                        }}
                        placeholder="Min 6 characters"
                        className="bg-transparent flex-1 text-white placeholder:text-white/35 focus:outline-none text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((p) => !p)}
                        className="text-white/55 hover:text-white cursor-pointer shrink-0"
                        aria-label={showNewPassword ? "Hide password" : "Show password"}
                      >
                        {showNewPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                    {passwordError && (
                      <p className="text-[11px] text-rose-400 font-medium">{passwordError}</p>
                    )}
                  </label>
                )}
              </div>

              <div className="pt-1 space-y-2">
                <button
                  type="submit"
                  disabled={
                    saving ||
                    (!birthday &&
                      !gender &&
                      newPassword.trim().length < 6 &&
                      autoTerminateMonths === Number(user?.autoTerminateMonths ?? 1))
                  }
                  className="w-full py-3 rounded-2xl bg-[#b7f357] hover:brightness-95 disabled:opacity-45 text-[#111509] font-extrabold text-xs sm:text-sm cursor-pointer transition"
                >
                  {saving ? "Saving..." : "Update Profile"}
                </button>
                <button
                  type="button"
                  onClick={handleLater}
                  className="w-full py-2 text-xs text-white/70 hover:text-white underline decoration-dotted underline-offset-4 cursor-pointer"
                >
                  I&apos;ll do it later
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Bottom Nudge Pill (kept strictly clear of BottomNav, AttendX AI dock, and PeerSyncTimerPill) */}
      <AnimatePresence>
        {!isSheetOpen && !nudgeDismissed && activeOverlay === null && (
          <motion.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            className={`preserve-dark fixed left-3 right-3 mx-auto max-w-[368px] md:mx-0 md:right-auto md:left-[calc(16rem+1.5rem)] md:w-[min(340px,calc(100vw-16rem-15.5rem))] z-[45] rounded-full bg-[#121915]/95 backdrop-blur-xl border border-white/15 px-3 py-2 shadow-2xl flex items-center justify-between gap-2.5 text-white transition-[bottom] duration-200 ${
              isPeerSyncPillVisible
                ? "bottom-[calc(14.5rem+env(safe-area-inset-bottom,0px))] md:bottom-[5.75rem]"
                : "bottom-[calc(9.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#b7f357]/15 border border-[#b7f357]/30 text-[#b7f357] flex items-center justify-center shrink-0">
                <Gift className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">Complete your profile</div>
                <div className="text-[10px] text-white/65 truncate">
                  Add your birthday &amp; details
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (!claimOverlay("profile")) return;
                  setIsSheetOpen(true);
                }}
                className="px-3 py-1.5 rounded-full bg-white text-black font-bold text-[11px] hover:bg-white/90 cursor-pointer transition"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => setNudgeDismissed(true)}
                aria-label="Dismiss profile nudge"
                className="p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10 cursor-pointer transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  );
};

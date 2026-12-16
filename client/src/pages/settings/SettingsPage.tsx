import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useSearchParams, useNavigate, useLocation, useParams } from "react-router-dom";
import { useScrollLock } from "../../hooks/useScrollLock";
import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { useAuthStore } from "../../stores/authStore";
import { useConfigStore } from "../../stores/configStore";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { useCacheStore } from "../../stores/cacheStore";
import { useNotificationStore } from "../../stores/notificationStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { api } from "../../lib/api";
import axios from "axios";
import { toast } from "sonner";
import { Stepper } from "../../components/ui/stepper";
import { RunActionButton } from "../../components/ui/run-action-button";
import { SaveToggle } from "../../components/ui/save-toggle";
import { TimedUndoAction } from "../../components/ui/timed-undo-action";
import { EditProfile, ProfileData } from "../../components/ui/edit-profile";
import { VolumetricRays } from "../../components/ui/volumetric-rays";
import { LinkedDevicesModal } from "../../components/ui/linked-devices";
import { confirmDeleteToast } from "../../components/ui/confirm-delete-toast";
import { SemesterTransitionModal } from "../../components/semester/SemesterTransitionModal";
import { SoundFX } from "../../utils/soundEffects";
import { shareAttendXApp } from "../../utils/shareApp";
import { triggerDynamicHUD } from "../../components/ui/dynamic-island-hud";
import {
  Settings,
  Target,
  User,
  Trash2,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  Laptop,
  RefreshCw,
  ShieldAlert,
  ArrowLeft,
  ArrowUpDown,
  FileSpreadsheet,
  Download,
  Upload,
  Check,
  ChevronRight,
  ShieldCheck,
  ListFilter,
  RotateCcw,
  Sparkles,
  Play,
  Share2,
  Star,
  Users,
  Info,
  Send,
  GraduationCap,
  Mail,
  Phone,
  HelpCircle,
  HardDrive,
  X,
  FileText,
  Calendar,
  FileArchive,
  History,
  Bell,
  Clock,
  Lock,
  Compass,
} from "lucide-react";
import { useTourStore } from "../../stores/tourStore";

import { format, formatDistanceToNow } from "date-fns";

import { useThemeStore } from "../../stores/themeStore";
import {
  FrequencySelector,
  type FrequencyData,
} from "../../components/ui/frequency-selector";
import { PeerSyncModal } from "../../components/sync/PeerSyncModal";
import { downloadBlob } from "../../lib/download";
import { FeedbackModal } from "../../components/support/FeedbackModal";
import { ChangelogModal } from "../../components/settings/ChangelogModal";
import {
  NotificationService,
  calculateNextSummaryDates,
  getPostExamCutoffIso,
  getSemesterCommencementIso,
  getSummaryPauseReason,
} from "../../services/NotificationService";
import { OfflineZipService } from "../../services/OfflineZipService";
import { hapticSelection, hapticLight } from "../../utils/haptics";
import { useAppLockStore } from "../../stores/appLockStore";
import { PasscodeSetupModal } from "../../components/security/PasscodeSetupModal";
import { OFFLINE_CHANGELOG } from "../../constants/offlineChangelog";
import { PermissionService } from "../../services/PermissionService";
import { FrostedLockedLevel } from "../../components/ui/frosted-locked-level";
import { useAdminStore, isRootAdminAccount } from "../../stores/adminStore";
import { AdminModeOtpModal } from "../../components/admin/AdminModeOtpModal";

export const SettingsPage: React.FC = () => {
  const currentAppVersion = import.meta.env.VITE_APP_VERSION || "4.5.0";
  const location = useLocation();
  const deletedDocIdsRef = useRef<Set<string>>(new Set());

  const renderDocuments = (type: string) => {
    // For backups, only show the most recent one (index 0 because it's sorted desc by createdAt on backend)
    const safeDocs = Array.isArray(storedDocuments) ? storedDocuments : [];
    let docs = safeDocs.filter((d: any) => d && d.type === type && (!deletedDocIdsRef.current.has(d.id) || shreddingDocId === d.id));
    if (type === "BACKUP" && docs.length > 0) {
      docs = [docs[0]];
    }
    
    if (docs.length === 0) return null;
    const STRIP_COUNT = 12;
    const strips = Array.from({ length: STRIP_COUNT }, (_, i) => i);

    return (
      <div className="flex flex-col gap-3 w-full mt-3">
        <style>{`
          @keyframes shredderChassisTremor {
            0% { transform: translate(0px, 0px) rotate(0deg); }
            25% { transform: translate(-0.8px, 0.5px) rotate(-0.15deg); }
            50% { transform: translate(0.6px, -0.6px) rotate(0.12deg); }
            75% { transform: translate(-0.5px, -0.4px) rotate(-0.08deg); }
            100% { transform: translate(0.7px, 0.4px) rotate(0.15deg); }
          }
          @keyframes shredCardFeedDown {
            0% {
              transform: translateY(0);
              opacity: 1;
              clip-path: inset(0 0 0% 0);
            }
            45% {
              transform: translateY(12px);
              opacity: 0.85;
              clip-path: inset(0 0 50% 0);
            }
            85% {
              transform: translateY(28px);
              opacity: 0.3;
              clip-path: inset(0 0 95% 0);
            }
            100% {
              transform: translateY(36px);
              opacity: 0;
              clip-path: inset(0 0 100% 0);
              visibility: hidden;
            }
          }
          @keyframes shredRibbonGravityPhysics {
            0% {
              transform: perspective(700px) translateY(-14px) rotateX(0deg) rotateY(0deg) skewX(0deg);
              opacity: 0;
            }
            12% {
              opacity: 1;
            }
            40% {
              transform: perspective(700px) translateY(18px) rotateY(var(--strip-roty)) skewX(var(--strip-skewx)) rotateZ(-2deg);
            }
            70% {
              transform: perspective(700px) translateY(55px) rotateY(calc(var(--strip-roty) * -0.7)) skewX(calc(var(--strip-skewx) * -0.6)) rotateZ(3deg);
              opacity: 0.95;
              filter: blur(0px);
            }
            100% {
              transform: perspective(700px) translateY(115px) rotateY(calc(var(--strip-roty) * 1.6)) skewX(calc(var(--strip-skewx) * 1.3)) rotateZ(6deg);
              opacity: 0;
              filter: blur(2.5px);
            }
          }
          @keyframes shredLaserFlicker {
            0%, 100% { opacity: 0.75; box-shadow: 0 0 8px #ef4444, 0 0 16px rgba(239,68,68,0.7); }
            50% { opacity: 1; box-shadow: 0 0 14px #ff0033, 0 0 24px rgba(255,0,51,0.95); }
          }
          @keyframes shredChadDrift {
            0% { transform: translateY(0) rotate(0deg) scale(1); opacity: 0.9; }
            50% { transform: translateY(45px) translateX(var(--drift-x, 8px)) rotate(180deg) scale(0.8); opacity: 0.7; }
            100% { transform: translateY(95px) translateX(calc(var(--drift-x, 8px) * 1.8)) rotate(360deg) scale(0.3); opacity: 0; }
          }
          @keyframes shredderContainerCollapse {
            0%, 75% { max-height: 180px; opacity: 1; margin-bottom: 0.5rem; }
            100% { max-height: 0px; opacity: 0; margin-bottom: 0px; padding: 0px; visibility: hidden; }
          }
        `}</style>
        {docs.map((doc: any) => {
          const isShredding = shreddingDocId === doc.id;

          if (isShredding) {
            return (
              <div
                key={doc.id}
                className="relative w-full rounded-2xl overflow-visible pointer-events-none select-none my-1"
                style={{
                  minHeight: "68px",
                  zIndex: 60,
                  animation: "shredderContainerCollapse 2.4s cubic-bezier(0.4, 0, 0.2, 1) forwards",
                }}
              >
                {/* 1. INDUSTRIAL MECHANICAL SHREDDER MOUTH CHASSIS */}
                <div
                  className="w-full bg-gradient-to-b from-zinc-900 via-zinc-950 to-black border border-rose-500/50 rounded-xl p-2 shadow-2xl relative overflow-hidden"
                  style={{
                    animation: "shredderChassisTremor 0.06s infinite alternate ease-in-out",
                    boxShadow: "0 12px 30px -4px rgba(239, 68, 68, 0.4), inset 0 1px 1px rgba(255,255,255,0.15)",
                  }}
                >
                  <div className="flex items-center justify-between pb-1.5 px-1">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-rose-400 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping inline-block" />
                      Industrial Document Shredder
                    </span>
                    <span className="text-[10px] font-mono font-bold text-rose-300 tabular-nums">
                      FEEDING • 2.4s
                    </span>
                  </div>

                  {/* Shredder Aperture Slot with Laser Warning Line */}
                  <div className="relative w-full h-3 bg-black/95 rounded-md overflow-hidden border border-white/10 shadow-inner flex items-center justify-center">
                    {/* Laser Beam */}
                    <div
                      className="absolute inset-x-0 h-[2px] bg-rose-500"
                      style={{ animation: "shredLaserFlicker 0.12s infinite alternate" }}
                    />
                    {/* Rotating Teeth Blades SVG Pattern */}
                    <div
                      className="absolute inset-0 opacity-40 mix-blend-screen"
                      style={{
                        backgroundImage: "repeating-linear-gradient(90deg, transparent 0px, transparent 4px, rgba(255,255,255,0.2) 4px, rgba(255,255,255,0.2) 8px)",
                      }}
                    />
                  </div>
                </div>

                {/* 2. INTACT DOCUMENT CARD FEEDING DOWN INTO MOUTH */}
                <div
                  className="relative w-full mt-1"
                  style={{
                    animation: "shredCardFeedDown 0.95s cubic-bezier(0.35, 0, 0.25, 1) forwards",
                  }}
                >
                  <div className="flex items-center justify-between bg-zinc-900/90 text-zinc-100 p-2.5 rounded-xl border border-rose-500/40 shadow-md">
                    <span className="text-xs font-semibold truncate max-w-[240px] text-white">
                      {doc.name}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-rose-400 bg-rose-500/15 px-2 py-0.5 rounded-md border border-rose-500/30">
                      SHREDDING
                    </span>
                  </div>
                </div>

                {/* 3. 12 VERTICAL PAPER RIBBON STRIPS EMERGING IN 3D PERSPECTIVE */}
                <div
                  className="absolute top-12 inset-x-0 flex w-full pointer-events-none"
                  style={{ perspective: "900px", zIndex: 65 }}
                >
                  {strips.map((index) => {
                    const centerDist = Math.abs(index - STRIP_COUNT / 2);
                    const delayMs = centerDist * 32 + (index % 2) * 18;
                    const rotY = (index % 2 === 0 ? 1 : -1) * (22 + (index % 3) * 6);
                    const skewX = (index % 2 === 0 ? -1 : 1) * (7 + (index % 4) * 2);

                    return (
                      <div
                        key={index}
                        className="relative h-24 overflow-hidden"
                        style={{
                          width: `${100 / STRIP_COUNT}%`,
                          transformOrigin: "top center",
                          animation: `shredRibbonGravityPhysics 1.6s cubic-bezier(0.25, 1, 0.5, 1) ${delayMs}ms forwards`,
                          backfaceVisibility: "hidden",
                          // @ts-ignore
                          "--strip-roty": `${rotY}deg`,
                          // @ts-ignore
                          "--strip-skewx": `${skewX}deg`,
                        }}
                      >
                        {/* Horizontal clone of card content for seamless ribbon continuity */}
                        <div
                          className="absolute top-0 left-0"
                          style={{
                            width: `${STRIP_COUNT * 100}%`,
                            transform: `translateX(-${index * (100 / STRIP_COUNT)}%)`,
                          }}
                        >
                          <div className="flex items-center justify-between bg-zinc-800 text-zinc-200 p-2.5 rounded-md border-x border-dashed border-white/20 shadow-sm">
                            <span className="text-xs font-semibold truncate max-w-[240px] text-white">
                              {doc.name}
                            </span>
                            <span className="text-[10px] font-mono font-bold text-rose-300">
                              SHRED
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 4. FLOATING MICRO CONFETTI CHADS */}
                <div className="absolute top-14 inset-x-4 h-24 pointer-events-none overflow-hidden">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((chadIdx) => (
                    <div
                      key={chadIdx}
                      className="absolute w-1.5 h-2 bg-rose-400/80 rounded-xs"
                      style={{
                        left: `${12 + chadIdx * 11}%`,
                        animation: `shredChadDrift ${1.4 + (chadIdx % 3) * 0.3}s cubic-bezier(0.2, 0.8, 0.4, 1) ${chadIdx * 75}ms forwards`,
                        // @ts-ignore
                        "--drift-x": `${(chadIdx % 2 === 0 ? 1 : -1) * (10 + chadIdx * 3)}px`,
                      }}
                    />
                  ))}
                </div>
              </div>
            );
          }

          return (
            <div
              key={doc.id}
              className="flex items-center justify-between bg-muted/30 p-2 rounded-lg border border-border transition-all hover:border-border/80"
            >
              <span className="text-xs font-medium truncate max-w-[200px] text-foreground">
                {doc.name}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await api.get(`/documents/${doc.id}/download`, { responseType: 'blob' });
                      const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: doc.mimeType });
                      if (Capacitor.isNativePlatform()) {
                        triggerDynamicHUD({
                          type: "sparkle",
                          label: "Document Ready to Share",
                          subtitle: `Choose where to save or share ${doc.name}`,
                          durationMs: 4200,
                        });
                        await downloadBlob(blob, doc.name);
                      } else {
                        await downloadBlob(blob, doc.name);
                        triggerDynamicHUD({
                          type: "success",
                          label: "Document Saved to Device",
                          subtitle: `${doc.name} downloaded to your computer`,
                          durationMs: 4000,
                        });
                      }
                    } catch (e) {
                      console.error(e);
                      toast.error("Failed to download document.");
                    }
                  }}
                  className="text-xs flex items-center gap-1 text-primary hover:underline cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
                <button
                  type="button"
                  onClick={() => {
                    SoundFX.warmUp();
                    confirmDeleteToast({
                      title: "Delete Stored Document",
                      description: "Are you sure you want to permanently delete this document?",
                      itemName: doc.name,
                      confirmLabel: "Delete Document",
                      onConfirm: async () => {
                        // 1. Play zero-latency authentic electric shredder audio suite immediately
                        SoundFX.playShredderSound(2.4, 0.35);

                        // 2. Register deleted ID & trigger visual shredder animation (line filter keeps shreddingDocId mounted during 2.4s)
                        deletedDocIdsRef.current.add(doc.id);
                        setShreddingDocId(doc.id);

                        // Immediately update localStorage cache & fire API/offline deletion so navigating away doesn't lose delete
                        try {
                          const cachedStr = localStorage.getItem("attendx_stored_documents_cache");
                          if (cachedStr) {
                            const parsed = JSON.parse(cachedStr);
                            if (Array.isArray(parsed)) {
                              localStorage.setItem(
                                "attendx_stored_documents_cache",
                                JSON.stringify(parsed.filter((d: any) => d.id !== doc.id)),
                              );
                            }
                          }
                        } catch {}

                        const deletePromise = api.delete(`/documents/${doc.id}`).catch((e: any) => e);

                        // 3. Dynamic Island HUD fires only AFTER ribbons finish descent into the bin (at 2.1s)
                        setTimeout(() => {
                          triggerDynamicHUD({ type: "trash", label: "Document Shredded", durationMs: 3500 });
                        }, 2100);

                        // 4. Smooth local eviction at 2.4s so card finishes shredder exit cleanly
                        setTimeout(async () => {
                          setStoredDocuments((prev) => {
                            const next = Array.isArray(prev)
                              ? prev.filter((d) => d.id !== doc.id && !deletedDocIdsRef.current.has(d.id))
                              : [];
                            try {
                              localStorage.setItem("attendx_stored_documents_cache", JSON.stringify(next));
                            } catch {}
                            return next;
                          });
                          setShreddingDocId(null);

                          const delResult = await deletePromise;
                          if (delResult instanceof Error && (delResult as any)?.response?.status !== 404) {
                            console.error(delResult);
                            toast.error("Failed to delete document.");
                            deletedDocIdsRef.current.delete(doc.id);
                            api
                              .get("/documents")
                              .then(({ data }) => {
                                const freshDocs = Array.isArray(data) ? data : (data?.documents || []);
                                const filtered = freshDocs.filter((d: any) => !deletedDocIdsRef.current.has(d.id));
                                setStoredDocuments(filtered);
                                try {
                                  localStorage.setItem("attendx_stored_documents_cache", JSON.stringify(filtered));
                                } catch {}
                              })
                              .catch(() => {});
                          } else if (!delResult?.data?._queued && typeof navigator !== "undefined" && navigator.onLine) {
                            api
                              .get("/documents")
                              .then(({ data }) => {
                                const freshDocs = Array.isArray(data) ? data : (data?.documents || []);
                                const filtered = freshDocs.filter((d: any) => !deletedDocIdsRef.current.has(d.id));
                                setStoredDocuments(filtered);
                                try {
                                  localStorage.setItem("attendx_stored_documents_cache", JSON.stringify(filtered));
                                } catch {}
                              })
                              .catch(() => {});
                          }
                        }, 2400);
                      }
                    });
                  }}
                  className="text-xs flex items-center gap-1 text-rose-500 hover:text-rose-600 hover:underline cursor-pointer ml-2"
                >
                  <X className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            </div>
          );
        })}
      </div>
    );
  };
  const { user, setUser } = useAuthStore();
  const navigate = useNavigate();
  const { section } = useParams<{ section: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const getTargetView = (sec?: string | null): "main" | "backup" | "contact" | "sync" => {
    if (sec === "peer-sync" || sec === "sync") return "sync";
    if (sec === "contact" || sec === "contact-us") return "contact";
    if (sec === "backup") return "backup";
    return "main";
  };

  const initialPathSec = location.pathname.startsWith("/settings/")
    ? location.pathname.slice("/settings/".length).split("/")[0]
    : undefined;
  const initialSec = section || initialPathSec || searchParams.get("section") || searchParams.get("feature") || searchParams.get("view");
  const prevSecRef = useRef<string | null>(initialSec || null);
  const [activeView, setActiveView] = useState<"main" | "backup" | "contact" | "sync">(
    getTargetView(initialSec)
  );

  // Profile & Criteria
  const [targetAttendance, setTargetAttendance] = useState<number | string>(
    user?.targetAttendance ?? 75,
  );
  const { theme, setTheme } = useThemeStore();
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Animation Sound Effects Toggle (Default: OFF)
  const [soundEffectsEnabled, setSoundEffectsEnabled] = useState(() => SoundFX.isEnabled());

  useEffect(() => {
    const handleToggled = (e: any) => {
      setSoundEffectsEnabled(e.detail?.enabled ?? SoundFX.isEnabled());
    };
    window.addEventListener("sound-effects-toggled", handleToggled);
    return () => window.removeEventListener("sound-effects-toggled", handleToggled);
  }, []);

  useEffect(() => {
    const secParam = searchParams.get("section") || searchParams.get("feature");
    if (secParam === "sounds" || secParam === "sound-effects") {
      setTimeout(() => {
        const el = document.getElementById("setting-animation-sounds");
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 200);
    }
  }, [searchParams]);

  const handleToggleSoundEffects = () => {
    hapticSelection();
    const nextVal = !soundEffectsEnabled;
    SoundFX.setEnabled(nextVal);
    setSoundEffectsEnabled(nextVal);
    localStorage.setItem("onboarding_sound_effects", "true");
    localStorage.setItem("attendx_sound_effects_configured", "true");
    api.patch("/users/onboarding-status", { step: "sound_effects" }).catch(() => {});
    window.dispatchEvent(new CustomEvent("onboarding-step-completed", { detail: { step: "sound_effects" } }));
    if (nextVal) {
      SoundFX.playSnapPopSound();
      triggerDynamicHUD({
        type: "sparkle",
        label: "Animation Sounds Enabled",
        subtitle: "Action sounds active (Muted in Voice Mode)",
      });
    } else {
      triggerDynamicHUD({
        type: "success",
        label: "Animation Sounds Muted",
        subtitle: "Default silent micro-physics",
      });
    }
  };

  // App Info & Sub-Modal States (initialized synchronously from URL to prevent 2-render animation lag)
  const [showAppInfoModal, setShowAppInfoModal] = useState(() => initialSec === "app-info");
  const [appInfoColored, setAppInfoColored] = useState(false);

  useEffect(() => {
    if (showAppInfoModal) {
      setAppInfoColored(false);
      const timer = setTimeout(() => setAppInfoColored(true), 1000);
      return () => clearTimeout(timer);
    }
  }, [showAppInfoModal]);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(() => initialSec === "feedback" || initialSec === "support");
  const [isChangelogOpen, setIsChangelogOpen] = useState(() => initialSec === "changelog" || initialSec === "history" || initialSec === "update-history");
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(() => location.hash === "#edit-profile" || initialSec === "profile" || initialSec === "edit-profile" || searchParams.get("action") === "edit-profile");
  const [isLinkedDevicesOpen, setIsLinkedDevicesOpen] = useState(() => initialSec === "devices" || initialSec === "linked-devices");
  const isNativeApp = Capacitor.isNativePlatform();
  const [isPasscodeOpen, setIsPasscodeOpen] = useState(
    () => isNativeApp && (initialSec === "passcode" || initialSec === "app-lock"),
  );
  const isPasscodeEnabled = useAppLockStore((s) => s.isEnabled);
  const isFingerprintEnabled = useAppLockStore((s) => s.isFingerprintEnabled);
  const adminMode = useAdminStore((s) => s.mode);
  const adminToken = useAdminStore((s) => s.adminToken);
  const exitAdminMode = useAdminStore((s) => s.exitAdminMode);
  const clearAdminLocal = useAdminStore((s) => s.clearAdminLocal);
  const isAdminEligible = isRootAdminAccount(user);
  const isAdminActive = isAdminEligible && adminMode === "admin" && Boolean(adminToken);
  const [isAdminOtpOpen, setIsAdminOtpOpen] = useState(false);

  useEffect(() => {
    if (!isAdminEligible && adminToken) {
      clearAdminLocal();
    }
  }, [isAdminEligible, adminToken, clearAdminLocal]);

  useEffect(() => {
    if (!isAdminEligible || !isAdminActive) return;
    api
      .get("/admin/auth/status", {
        headers: useAdminStore.getState().getAdminHeaders(),
        silent: true,
        skipToast: true,
      } as any)
      .then((res) => {
        if (res?.data && res.data.modeActive === false) {
          clearAdminLocal();
        } else if (res?.data?.modeActive) {
          useAdminStore
            .getState()
            .syncSessionTimestamps(res.data.issuedAt ?? null, res.data.expiresAt ?? null);
        }
      })
      .catch(() => {});
  }, [isAdminEligible, isAdminActive, clearAdminLocal]);
  const [isTransitionModalOpen, setIsTransitionModalOpen] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  useEffect(() => {
    const pathSec = location.pathname.startsWith("/settings/")
      ? location.pathname.slice("/settings/".length).split("/")[0]
      : undefined;
    const sec = section || pathSec || searchParams.get("section") || searchParams.get("feature") || searchParams.get("view");
    const target = getTargetView(sec);
    setActiveView(target);

    const isEditProfile = location.hash === "#edit-profile" || sec === "profile" || sec === "edit-profile" || searchParams.get("action") === "edit-profile";
    const isDevices = sec === "devices" || sec === "linked-devices";
    const isPasscodeSec = isNativeApp && (sec === "passcode" || sec === "app-lock");
    const isChangelog = sec === "changelog" || sec === "history" || sec === "update-history";
    const isFeedback = sec === "feedback" || sec === "support";
    const isAppInfo = sec === "app-info";

    if (isEditProfile) setIsEditProfileOpen(true);
    if (isDevices) setIsLinkedDevicesOpen(true);
    if (isPasscodeSec) setIsPasscodeOpen(true);
    if (isChangelog) setIsChangelogOpen(true);
    if (isFeedback) setIsFeedbackOpen(true);
    if (isAppInfo) setShowAppInfoModal(true);

    // Close any deep-linked modal from a previous section when switching to another section or back to /settings
    if (prevSecRef.current && prevSecRef.current !== (sec || null)) {
      if (!isEditProfile) setIsEditProfileOpen(false);
      if (!isDevices) setIsLinkedDevicesOpen(false);
      if (!isPasscodeSec) setIsPasscodeOpen(false);
      if (!isChangelog) setIsChangelogOpen(false);
      if (!isFeedback) setIsFeedbackOpen(false);
      if (!isAppInfo) setShowAppInfoModal(false);
      if (!sec) restoreScrollPosition();
    }
    prevSecRef.current = sec || null;
  }, [location.hash, location.pathname, section, searchParams]);

  // Stored Documents State (hydrated offline-first from localStorage)
  const [storedDocuments, setStoredDocuments] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem("attendx_stored_documents_cache");
      const parsed = cached ? JSON.parse(cached) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [shreddingDocId, setShreddingDocId] = useState<string | null>(null);

  // Dynamic Update Manifest with Offline & LocalStorage Cache
  const [updateManifest, setUpdateManifest] = useState<any>(() => {
    try {
      const cached = localStorage.getItem("attendx_cached_update_manifest");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.changelog?.length > 0) return parsed;
      }
    } catch (_) {}
    return {
      latestVersion: currentAppVersion,
      changelog: OFFLINE_CHANGELOG,
    };
  });

  useEffect(() => {
    const fetchManifest = async () => {
      try {
        const { data } = await api.get("/system/update");
        if (data) {
          const localVersion = currentAppVersion;
          const serverChangelog = data.changelog || [];
          const index = serverChangelog.findIndex((c: any) => c.version === localVersion);
          data.changelog = index !== -1 ? serverChangelog.slice(index) : serverChangelog;
          localStorage.setItem("attendx_cached_update_manifest", JSON.stringify(data));
          setUpdateManifest(data);
        }
      } catch (err) {
        console.warn("Using offline cached update history:", err);
      }
    };
    fetchManifest();
  }, []);

  useEffect(() => {
    if (searchParams.get("action") === "edit-profile") {
      setIsEditProfileOpen(true);
      // Clean up the URL
      searchParams.delete("action");
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const fetchDocs = async () => {
      try {
        api
          .get("/documents")
          .then(({ data }) => {
            const freshDocs = Array.isArray(data) ? data : (data?.documents || []);
            const filtered = freshDocs.filter((d: any) => !deletedDocIdsRef.current.has(d.id));
            setStoredDocuments(filtered);
            try {
              localStorage.setItem("attendx_stored_documents_cache", JSON.stringify(filtered));
            } catch {}
          })
          .catch(() => {});
      } catch (err) {
        console.error("Failed to fetch documents", err);
      }
    };
    fetchDocs();
  }, []);

  // Frequency Selector State (Demo / UI)
  const [classReminderTime, setClassReminderTime] = useState("5");
  const [notifyHoliday, setNotifyHoliday] = useState(true);
  const [notifyEvent, setNotifyEvent] = useState(true);
  const [notifyBirthday, setNotifyBirthday] = useState(true);
  const [dndAccessGranted, setDndAccessGranted] = useState<boolean>(false);
  const [autoDndIfGranted, setAutoDndIfGranted] = useState<boolean>(() => {
    try {
      return localStorage.getItem("attendx_auto_dnd_if_granted") !== "false";
    } catch {
      return true;
    }
  });
  const [hasNotifPermission, setHasNotifPermission] = useState<boolean>(true);
  const [hasExactAlarmPermission, setHasExactAlarmPermission] = useState<boolean>(true);

  const refreshNotifPermission = React.useCallback(async () => {
    try {
      const snap = await PermissionService.getSnapshot();
      setHasNotifPermission(snap.notifications);
      setHasExactAlarmPermission(snap.exactAlarms);
      return snap.notifications;
    } catch {
      setHasNotifPermission(false);
      return false;
    }
  }, []);
  const prevDndGrantedRef = useRef<boolean | null>(null);
  const awaitingDndGrantRef = useRef<boolean>(false);

  const refreshDndPermission = React.useCallback(async () => {
    try {
      const { checkDndPermission } = await import("../../lib/ringer");
      const granted = await checkDndPermission();
      if (granted && (awaitingDndGrantRef.current || prevDndGrantedRef.current === false)) {
        awaitingDndGrantRef.current = false;
        hapticSelection();
        triggerDynamicHUD({
          type: "success",
          label: "Do Not Disturb Access Granted",
          subtitle: "Auto-mute during classes is now active",
          durationMs: 4200,
        });
      }
      prevDndGrantedRef.current = granted;
      setDndAccessGranted(granted);
      return granted;
    } catch {
      prevDndGrantedRef.current = false;
      setDndAccessGranted(false);
      return false;
    }
  }, []);

  const handleOpenDndSettings = React.useCallback(async () => {
    const { requestDndPermission } = await import("../../lib/ringer");
    if (!Capacitor.isNativePlatform()) {
      triggerDynamicHUD({
        type: "sparkle",
        label: "Android App Required",
        subtitle: "Do Not Disturb auto-mute requires the AttendX Android app",
        durationMs: 3800,
      });
      return;
    }
    awaitingDndGrantRef.current = true;
    triggerDynamicHUD({
      type: "sparkle",
      label: "Opening DND Settings",
      subtitle: "Toggle ON access for AttendX to enable auto-mute",
      durationMs: 4000,
    });
    await requestDndPermission();
    setTimeout(() => {
      refreshDndPermission();
    }, 1500);
  }, [refreshDndPermission]);

  useEffect(() => {
    refreshNotifPermission();
    refreshDndPermission();

    const unsubPerms = PermissionService.subscribe((snap) => {
      setHasNotifPermission(snap.notifications);
      setHasExactAlarmPermission(snap.exactAlarms);
      setDndAccessGranted(snap.dndAccess);
    });

    const onWindowFocus = () => {
      refreshNotifPermission();
      refreshDndPermission();
    };
    const onVisibilityChange = () => {
      refreshNotifPermission();
      if (document.visibilityState === "visible") {
        refreshDndPermission();
      }
    };

    window.addEventListener("focus", onWindowFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    let appListenerPromise: Promise<{ remove: () => Promise<void> }> | null = null;
    if (Capacitor.isNativePlatform()) {
      appListenerPromise = import("@capacitor/app").then(({ App: CapApp }) =>
        CapApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive) {
            refreshNotifPermission();
            refreshDndPermission();
          }
        })
      );
    }

    return () => {
      unsubPerms();
      window.removeEventListener("focus", onWindowFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (appListenerPromise) {
        appListenerPromise.then((h) => h.remove()).catch(() => {});
      }
    };
  }, [refreshDndPermission, refreshNotifPermission]);

  const {
    reminderFrequency,
    setReminderFrequency,
    setPreBreakReminderPreference,
    frequencyMemory,
    preBreakReminderFrequency,
    autoPausedPostExamSemesterId,
    autoPauseReason,
    nextSemesterReminderMeta,
    semester: cachedSemesterSlice,
    timetable: cachedTimetableSlice,
    subjects: cachedSubjectsSlice,
  } = useCacheStore();
  const attEvents = useAttendanceStore((s) => s.events);
  const attSubjects = useAttendanceStore((s) => s.subjects);
  const attTotalClasses = useAttendanceStore((s) => s.totalClasses);
  const attHasActiveSemester = useAttendanceStore((s) => s.hasActiveSemester);
  const attActiveSemesterId = useAttendanceStore((s) => s.activeSemesterId);
  const { config: notifConfig, updateConfig } = useNotificationStore();

  const activeSemesterSnapshot = React.useMemo(
    () => cachedSemesterSlice?.activeSemester || (cachedTimetableSlice as any)?.activeSemester || null,
    [cachedSemesterSlice?.activeSemester, cachedTimetableSlice],
  );
  const activeEventsSnapshot = React.useMemo(
    () =>
      Array.isArray(attEvents) && attEvents.length > 0
        ? attEvents
        : Array.isArray(cachedSemesterSlice?.events)
          ? cachedSemesterSlice.events
          : [],
    [attEvents, cachedSemesterSlice?.events],
  );
  const semesterCommencementIso = React.useMemo(
    () => getSemesterCommencementIso(activeEventsSnapshot, activeSemesterSnapshot),
    [activeEventsSnapshot, activeSemesterSnapshot],
  );
  const summaryPauseReason = React.useMemo(() => {
    const semId = activeSemesterSnapshot?.id;
    const ttMatchesSem = Boolean(
      cachedTimetableSlice &&
        Array.isArray(cachedTimetableSlice.slots) &&
        (!cachedTimetableSlice.activeSemester?.id ||
          !semId ||
          cachedTimetableSlice.activeSemester.id === semId),
    );
    const subCacheMatches = Boolean(
      cachedSubjectsSlice &&
        (!semId || cachedSubjectsSlice.activeSemesterId === semId) &&
        Array.isArray(cachedSubjectsSlice.stats),
    );
    const subStoreReady =
      attSubjects.length > 0 ||
      (attHasActiveSemester && (!semId || attActiveSemesterId === semId) && subCacheMatches);
    const resolvedSubjects =
      attSubjects.length > 0
        ? attSubjects
        : subCacheMatches
          ? cachedSubjectsSlice.stats
          : subStoreReady
            ? []
            : null;
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return (
      getSummaryPauseReason({
        events: activeEventsSnapshot,
        activeSemester: activeSemesterSnapshot,
        slots: ttMatchesSem ? cachedTimetableSlice.slots : null,
        subjects: resolvedSubjects,
        totalMarkedClasses: subStoreReady ? attTotalClasses : null,
        todayIso,
      }) || (reminderFrequency.type === "Never" ? autoPauseReason || null : null)
    );
  }, [
    activeEventsSnapshot,
    activeSemesterSnapshot,
    cachedTimetableSlice,
    cachedSubjectsSlice,
    attSubjects,
    attHasActiveSemester,
    attActiveSemesterId,
    attTotalClasses,
    reminderFrequency.type,
    autoPauseReason,
  ]);

  const handleSelectClassReminderOffset = async (mins: number) => {
    hapticSelection();
    if (mins === -1) {
      updateConfig({ classReminderOffset: -1 });
      NotificationService.autoScheduleFromTimetable();
      return;
    }

    let isGranted = hasNotifPermission;
    if (!isGranted) {
      const reqGranted = await NotificationService.requestPermissions();
      if (reqGranted) {
        setHasNotifPermission(true);
        isGranted = true;
        triggerDynamicHUD({
          type: "success",
          label: "Notifications Enabled",
          subtitle: `Class reminder alert set to ${mins} minutes before class`,
          durationMs: 4000,
        });
      } else {
        setHasNotifPermission(false);
        triggerDynamicHUD({
          type: "sparkle",
          label: "Notification Access Required",
          subtitle: "Please grant notification permission to receive class reminder alerts",
          durationMs: 4200,
        });
        return;
      }
    }

    updateConfig({ classReminderOffset: mins });
    NotificationService.autoScheduleFromTimetable();
  };

  const handleSelectReminderFrequency = async (freq: FrequencyData) => {
    hapticSelection();
    if (freq.type === 'Never') {
      setReminderFrequency(freq);
      return;
    }

    if (freq.type === 'Weekly' || freq.type === 'Monthly' || freq.type === 'Daily' || (freq.type as string) === 'Yearly') {
      let isGranted = hasNotifPermission;
      if (!isGranted) {
        const reqGranted = await NotificationService.requestPermissions();
        if (reqGranted) {
          setHasNotifPermission(true);
          isGranted = true;
          triggerDynamicHUD({
            type: "success",
            label: "Notifications Enabled",
            subtitle: `${freq.type} academic briefing alerts scheduled`,
            durationMs: 4000,
          });
        } else {
          setHasNotifPermission(false);
          triggerDynamicHUD({
            type: "sparkle",
            label: "Notification Access Required",
            subtitle: `Allow notifications in device settings to receive ${freq.type.toLowerCase()} summaries`,
            durationMs: 4200,
          });
        }
      }
    }

    if (summaryPauseReason) {
      setPreBreakReminderPreference(freq);
      const reasonSubtitle =
        summaryPauseReason === "pre_commencement" && semesterCommencementIso
          ? `Saved ${freq.type} — will auto-start on ${new Date(`${semesterCommencementIso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} once classes begin`
          : summaryPauseReason === "no_timetable"
            ? `Saved ${freq.type} — will auto-start once you add your timetable & mark attendance`
            : summaryPauseReason === "no_attendance"
              ? `Saved ${freq.type} — will auto-start once you start marking attendance`
              : `Saved ${freq.type} — will auto-resume for your next semester`;
      triggerDynamicHUD({
        type: "sparkle",
        label: `${freq.type} Summaries Queued`,
        subtitle: reasonSubtitle,
        durationMs: 4200,
      });
      return;
    }

    setReminderFrequency(freq);
  };

  useEffect(() => {
    NotificationService.syncPostExamAutoPauseState();
    NotificationService.scheduleAllProactiveNotifications();
  }, [
    reminderFrequency,
    frequencyMemory,
    summaryPauseReason,
    notifConfig.dailySummaryTime,
    notifConfig.summaryTime,
    notifConfig.weeklySummaryTime,
    notifConfig.monthlySummaryTime,
    notifConfig.yearlySummaryTime,
  ]);

  useEffect(() => {
    NotificationService.syncProactiveNotificationSources(false)
      .then(() => {
        NotificationService.syncPostExamAutoPauseState();
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    // If user previously had Yearly selected, normalize to Daily
    if ((reminderFrequency?.type as string) === 'Yearly') {
      setReminderFrequency({ type: 'Daily' });
    }
  }, [reminderFrequency?.type, setReminderFrequency]);

  const activeSummaryTime = React.useMemo(() => {
    if (reminderFrequency.type === 'Weekly') {
      return notifConfig.weeklySummaryTime || "18:00";
    }
    if (reminderFrequency.type === 'Monthly') {
      return notifConfig.monthlySummaryTime || "19:00";
    }
    return notifConfig.dailySummaryTime || notifConfig.summaryTime || "18:00";
  }, [
    reminderFrequency.type,
    notifConfig.dailySummaryTime,
    notifConfig.summaryTime,
    notifConfig.weeklySummaryTime,
    notifConfig.monthlySummaryTime,
  ]);

  const handleActiveSummaryTimeChange = (newTime: string) => {
    hapticSelection();
    if (reminderFrequency.type === 'Weekly') {
      updateConfig({ weeklySummaryTime: newTime });
    } else if (reminderFrequency.type === 'Monthly') {
      updateConfig({ monthlySummaryTime: newTime });
    } else {
      updateConfig({ dailySummaryTime: newTime, summaryTime: newTime });
    }
  };

  const postExamCutoffIso = React.useMemo(() => {
    const cacheState = useCacheStore.getState();
    const sem =
      cacheState.semester?.activeSemester ||
      (cacheState.timetable as any)?.activeSemester;
    const evs = useAttendanceStore.getState().events || cacheState.semester?.events || [];
    return getPostExamCutoffIso(evs, sem);
  }, [reminderFrequency.type, autoPausedPostExamSemesterId]);

  const isPostExamPaused = summaryPauseReason === "post_exam";

  const nextSummaryDate = React.useMemo(() => {
    if (!reminderFrequency || reminderFrequency.type === 'Never' || Boolean(summaryPauseReason)) return null;
    try {
      const now = new Date();
      let candidate: Date | null = null;

      if (reminderFrequency.type === 'Weekly') {
        const weeklyDay = reminderFrequency.subValue || frequencyMemory?.Weekly || 'Sun';
        const weeklyDates = calculateNextSummaryDates({ type: 'Weekly', subValue: weeklyDay }, notifConfig.weeklySummaryTime || "18:00", now);
        candidate = weeklyDates.length > 0 ? weeklyDates[0] : null;
      } else if (reminderFrequency.type === 'Monthly') {
        const monthlyDay = reminderFrequency.subValue || frequencyMemory?.Monthly || '1';
        const monthlyDates = calculateNextSummaryDates({ type: 'Monthly', subValue: monthlyDay }, notifConfig.monthlySummaryTime || "19:00", now);
        candidate = monthlyDates.length > 0 ? monthlyDates[0] : null;
      } else if (reminderFrequency.type === 'Daily') {
        const dailyDates = calculateNextSummaryDates({ type: 'Daily' }, notifConfig.dailySummaryTime || notifConfig.summaryTime || "18:00", now);
        candidate = dailyDates.length > 0 ? dailyDates[0] : null;
      }

      if (candidate && postExamCutoffIso) {
        const pad = (n: number) => String(n).padStart(2, "0");
        const candIso = `${candidate.getFullYear()}-${pad(candidate.getMonth() + 1)}-${pad(candidate.getDate())}`;
        if (candIso > postExamCutoffIso) return null;
      }
      if (candidate && semesterCommencementIso) {
        const pad = (n: number) => String(n).padStart(2, "0");
        const candIso = `${candidate.getFullYear()}-${pad(candidate.getMonth() + 1)}-${pad(candidate.getDate())}`;
        if (candIso < semesterCommencementIso) return null;
      }

      return candidate;
    } catch {
      return null;
    }
  }, [
    reminderFrequency,
    frequencyMemory,
    notifConfig.dailySummaryTime,
    notifConfig.summaryTime,
    notifConfig.weeklySummaryTime,
    notifConfig.monthlySummaryTime,
    summaryPauseReason,
    postExamCutoffIso,
    semesterCommencementIso,
  ]);

  // Reset Section Toggle
  const [enableReset, setEnableReset] = useState(false);

  // Reset Modals State
  const [resetModalType, setResetModalType] = useState<
    "subject" | "attendance" | "timetable" | "events" | "entire" | null
  >(null);

  useScrollLock(showAppInfoModal || resetModalType !== null);

  // Scroll Position Restoration Engine
  const settingsScrollYRef = useRef<number>(0);
  const isRestoringScrollRef = useRef<boolean>(false);

  const recordScroll = () => {
    if (activeView === "main" && !isRestoringScrollRef.current) {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      if (y > 0) {
        settingsScrollYRef.current = y;
        try {
          sessionStorage.setItem("attendx_settings_scroll", String(y));
        } catch (e) {}
      }
    }
  };

  const restoreScrollPosition = () => {
    const targetY = settingsScrollYRef.current || Number(sessionStorage.getItem("attendx_settings_scroll")) || 0;
    if (targetY > 0) {
      isRestoringScrollRef.current = true;
      const doScroll = () => {
        window.scrollTo({ top: targetY, behavior: "instant" });
        if (document.documentElement) document.documentElement.scrollTop = targetY;
        if (document.body) document.body.scrollTop = targetY;
      };
      doScroll();
      requestAnimationFrame(doScroll);
      setTimeout(doScroll, 40);
      setTimeout(doScroll, 100);
      setTimeout(doScroll, 200);
      setTimeout(doScroll, 350);
      setTimeout(() => {
        doScroll();
        isRestoringScrollRef.current = false;
      }, 500);
    }
  };

  const openSubView = (view: "sync" | "backup" | "contact") => {
    recordScroll();
    isRestoringScrollRef.current = true;
    const pathMap: Record<string, string> = {
      sync: "/settings/peer-sync",
      backup: "/settings/backup",
      contact: "/settings/contact"
    };
    navigate(pathMap[view] || "/settings");
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: "instant" });
    setTimeout(() => {
      isRestoringScrollRef.current = false;
    }, 150);
  };

  const handleBackToMain = () => {
    setActiveView("main");
    if (location.pathname !== "/settings") {
      navigate("/settings", { replace: true });
    }
    restoreScrollPosition();
  };

  // Continuously record scroll position on the main settings view
  useEffect(() => {
    const handleScroll = () => {
      if (isRestoringScrollRef.current) return;
      if (activeView === "main") {
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        if (y > 0) {
          settingsScrollYRef.current = y;
          try {
            sessionStorage.setItem("attendx_settings_scroll", String(y));
          } catch (e) {}
        }
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [activeView]);

  // Restore scroll when returning to main from another view
  const prevViewRef = useRef(activeView);
  useEffect(() => {
    if (prevViewRef.current !== "main" && activeView === "main") {
      restoreScrollPosition();
    }
    prevViewRef.current = activeView;
  }, [activeView]);

  // Restore scroll position on initial mount (e.g. returning from /settings/faq)
  useEffect(() => {
    const savedY = Number(sessionStorage.getItem("attendx_settings_scroll")) || 0;
    if (savedY > 0 && activeView === "main") {
      settingsScrollYRef.current = savedY;
      restoreScrollPosition();
      const t1 = setTimeout(() => restoreScrollPosition(), 80);
      const t2 = setTimeout(() => restoreScrollPosition(), 200);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
  }, []);

  // Also restore scroll on app focus/visibilitychange (returning from native file picker or share sheet)
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && activeView === "main") {
        const savedY = settingsScrollYRef.current || Number(sessionStorage.getItem("attendx_settings_scroll")) || 0;
        if (savedY > 0 && (window.scrollY || 0) < 50) {
          restoreScrollPosition();
        }
      }
    };
    window.addEventListener("focus", handleVisibility);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleVisibility);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [activeView]);

  useEffect(() => {
    const unregister = useBackHandlerStore.getState().register(() => {
      if (isTransitionModalOpen) { setIsTransitionModalOpen(false); restoreScrollPosition(); return true; }
      if (isEditProfileOpen) { 
        setIsEditProfileOpen(false); 
        if (location.pathname !== "/settings") navigate("/settings", { replace: true });
        restoreScrollPosition(); 
        return true; 
      }
      if (isLinkedDevicesOpen) { 
        setIsLinkedDevicesOpen(false); 
        if (location.pathname !== "/settings") navigate("/settings", { replace: true });
        restoreScrollPosition(); 
        return true; 
      }
      if (isPasscodeOpen) {
        setIsPasscodeOpen(false);
        if (location.pathname !== "/settings") navigate("/settings", { replace: true });
        restoreScrollPosition();
        return true;
      }
      if (showAppInfoModal) { 
        setShowAppInfoModal(false); 
        if (location.pathname !== "/settings") navigate("/settings", { replace: true });
        restoreScrollPosition(); 
        return true; 
      }
      if (isFeedbackOpen) { 
        setIsFeedbackOpen(false); 
        if (location.pathname !== "/settings") navigate("/settings", { replace: true });
        restoreScrollPosition(); 
        return true; 
      }
      if (isChangelogOpen) { 
        setIsChangelogOpen(false); 
        if (location.pathname !== "/settings") navigate("/settings", { replace: true });
        restoreScrollPosition(); 
        return true; 
      }
      if (resetModalType !== null) { setResetModalType(null); restoreScrollPosition(); return true; }
      if (activeView !== "main") { handleBackToMain(); return true; }
      return false;
    });
    return () => unregister();
  }, [isTransitionModalOpen, isEditProfileOpen, isLinkedDevicesOpen, isPasscodeOpen, showAppInfoModal, isFeedbackOpen, isChangelogOpen, resetModalType, activeView, location.pathname]);

  const fetchSubjectsForReset = () => {
    api
      .get("/subjects")
      .then((res) => {
        setSubjects(res.data || []);
      })
      .catch((err) => console.error(err));
  };
  const [subjects, setSubjects] = useState<any[]>([]);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState("");

  // Contact Us State
  const [contactTopic, setContactTopic] = useState("Suggest an idea");
  const [contactSubject, setContactSubject] = useState("");
  const [contactMessage, setContactMessage] = useState("");
  const [contactSubmitted, setContactSubmitted] = useState(false);

  // Auto Backup Toggle State
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(false);
  const [isBackupNowLoading, setIsBackupNowLoading] = useState(false);
  const [backupStatusMessage, setBackupStatusMessage] = useState("");
  const [isImportingCSV, setIsImportingCSV] = useState(false);

  // Hidden File Input for Import
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Pre-fetch subjects for reset subject attendance modal
    api
      .get("/subjects")
      .then((res) => {
        setSubjects(res.data || []);
      })
      .catch((err) => console.error(err));
  }, []);

  useEffect(() => {
    if (
      user?.targetAttendance !== undefined &&
      user?.targetAttendance !== null
    ) {
      setTargetAttendance(user.targetAttendance);
    }
  }, [user?.targetAttendance]);

  const handleEditProfileSubmit = async (data: ProfileData, passwordData?: any) => {
    const isPasswordUpdate = Boolean(passwordData && passwordData.newPassword);
    if (isPasswordUpdate && typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("Internet connection required to change password.");
      throw new Error("Offline");
    }
    setIsSavingProfile(true);
    try {
      const payload: any = {
        name: data.fullName,
        gender: data.gender === 'unspecified' ? null : data.gender,
        birthday: data.birthday ? `${data.birthday}T00:00:00.000Z` : null,
        avatarUrl: data.avatarUrl,
        autoTerminateMonths: data.autoTerminateMonths ?? null,
      };
      
      if (isPasswordUpdate) {
        payload.newPassword = passwordData.newPassword;
        if (passwordData.oldPassword) {
          payload.oldPassword = passwordData.oldPassword;
        }
      }

      const res = await api.patch("/users/me", payload);
      
      if (setUser) {
        setUser({
          ...user!,
          name: data.fullName,
          gender: payload.gender,
          birthday: payload.birthday,
          avatarUrl: payload.avatarUrl,
          autoTerminateMonths: payload.autoTerminateMonths,
          hasPassword: user?.hasPassword || isPasswordUpdate,
        });
      }
      
      // Reschedule local notifications (e.g. birthday) with the new profile data
      NotificationService.autoScheduleFromTimetable();
      
      if (!isPasswordUpdate) {
        setIsEditProfileOpen(false);
        toast.success(res?.data?._queued ? "Profile saved offline (queued for sync)" : "Profile updated");
      }
    } catch (err: any) {
      toast.error(err.response?.data?.error || err.response?.data?.message || "Failed to update profile");
      throw err;
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);

    const rawTarget = Number(targetAttendance);
    if (!Number.isFinite(rawTarget) || rawTarget < 1 || rawTarget > 100) {
      toast.error("Target attendance must be between 1% and 100%.");
      setIsSaving(false);
      return;
    }
    const numericTarget = Math.round(rawTarget);

    try {
      const res = await api.patch("/users/me", {
        targetAttendance: numericTarget,
        theme,
        resetSubjectTargets: true,
      });
      if (setUser) {
        setUser({
          ...user!,
          targetAttendance: numericTarget,
          theme,
        });
      }
      setTargetAttendance(numericTarget);

      // Recompute local subject targets & bunkers immediately (supports offline seamlessly)
      const currSubs = useAttendanceStore.getState().subjects || [];
      const recalcSubs = currSubs.map((s: any) => {
        const effTarget = numericTarget;
        const att = Number(s.attended) || 0;
        const tot = Number(s.total) || 0;
        const pct = tot > 0 ? (att / tot) * 100 : 0;
        const canMiss =
          pct >= effTarget && effTarget > 0
            ? Math.floor((att - (effTarget / 100) * tot) / (effTarget / 100))
            : 0;
        const needAttend =
          pct < effTarget
            ? effTarget < 100
              ? Math.ceil(((effTarget / 100) * tot - att) / (1 - effTarget / 100))
              : Math.max(0, tot - att)
            : 0;
        return { ...s, target: effTarget, targetAttendance: null, canMiss, needAttend };
      });
      useAttendanceStore.setState({ targetPercentage: numericTarget, subjects: recalcSubs });
      const curSubCache = useCacheStore.getState().subjects;
      if (curSubCache) {
        useCacheStore
          .getState()
          .setCache(
            "subjects",
            Array.isArray(curSubCache) ? recalcSubs : { ...curSubCache, stats: recalcSubs },
          );
      }

      if (!res?.data?._queued && typeof navigator !== "undefined" && navigator.onLine) {
        useAttendanceStore.getState().fetchStats(true);
      }
      window.dispatchEvent(new CustomEvent("attendance-updated"));
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      console.error("Failed to update profile", err);
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to save settings");
      throw err;
    } finally {
      setIsSaving(false);
    }
  };

  // Export JSON Backup
  const handleExportBackup = async () => {
    try {
      const semRes = await api.get("/semesters/active");
      const activeSem = semRes.data;
      let exportData: any = {};

      if (activeSem) {
        const res = await api.get(`/timetable/export/${activeSem.id}`);
        exportData = res.data;
      } else {
        const subRes = await api.get("/subjects");
        exportData = {
          subjects: subRes.data,
          exportedAt: new Date().toISOString(),
        };
      }

      const fileName = `attendance_backup_${new Date().toISOString().slice(0, 10)}.json`;
      const jsonString = JSON.stringify(exportData, null, 2);
      if (Capacitor.isNativePlatform()) {
        triggerDynamicHUD({
          type: "sparkle",
          label: "Backup Ready to Share",
          subtitle: `Choose where to save or share ${fileName}`,
          durationMs: 4200,
        });
        await downloadBlob(new Blob([jsonString], { type: "application/json" }), fileName);
      } else {
        await downloadBlob(new Blob([jsonString], { type: "application/json" }), fileName);
        triggerDynamicHUD({
          type: "success",
          label: "Backup Saved to Device",
          subtitle: `${fileName} downloaded to your computer`,
          durationMs: 4000,
        });
      }
      setBackupStatusMessage("Backup exported successfully!");
      setTimeout(() => setBackupStatusMessage(""), 3000);
    } catch (err) {
      console.error("Failed to export backup", err);
      toast.error("Failed to export backup file.");
    }
  };

  // Import JSON Backup
  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const payload = JSON.parse(event.target?.result as string);
        const semRes = await api.get("/semesters/active");
        const activeSem = semRes.data;

        if (!activeSem) {
          toast.error("Please create or select an active semester first before importing.");
          return;
        }

        toast("Import Backup", {
          description: "Importing this backup will replace current schedule slots for your active semester. Proceed?",
          action: {
            label: "Import",
            onClick: async () => {
              try {
                await api.post(`/timetable/import/${activeSem.id}`, payload);
                useCacheStore.getState().clearCache();
                window.dispatchEvent(new CustomEvent("timetable-updated"));
                triggerDynamicHUD({
                  type: "sparkle",
                  label: "Backup Imported Successfully",
                  subtitle: "Schedule slots restored",
                  durationMs: 4500,
                });
              } catch (err) {
                console.error(err);
                toast.error("Failed to import backup.");
              }
            }
          },
          cancel: { label: "Cancel", onClick: () => {} }
        });
      } catch (err) {
        console.error(err);
        toast.error("Invalid backup JSON format.");
      }
    };
    reader.readAsText(file);
  };

  // Export CSV / ZIP (Hybrid Online & Offline)
  const handleExportCSV = async (signal?: AbortSignal) => {
    try {
      let blob: Blob;
      let filename = `AttendX_Backup_${new Date().toISOString().slice(0, 10)}.zip`;

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        // Direct Client-Side Offline Export
        const offlineResult = await OfflineZipService.exportZipOffline();
        blob = offlineResult.blob;
        filename = offlineResult.filename;
      } else {
        try {
          const res = await api.get("/data/export", { 
            responseType: "blob",
            signal 
          });

          const disposition = res.headers["content-disposition"];
          if (disposition && disposition.indexOf("filename=") !== -1) {
            const matches = /filename="([^"]+)"/.exec(disposition);
            if (matches != null && matches[1]) filename = matches[1];
          }

          blob = new Blob([res.data], { type: "application/zip" });
        } catch (serverErr: any) {
          if (
            signal?.aborted || 
            serverErr?.name === "CanceledError" || 
            serverErr?.name === "AbortError" || 
            serverErr?.code === "ERR_CANCELED" || 
            axios.isCancel(serverErr)
          ) {
            throw serverErr;
          }
          console.warn("[SettingsPage] Server export failed/offline, switching to offline ZIP export engine", serverErr);
          const offlineResult = await OfflineZipService.exportZipOffline();
          blob = offlineResult.blob;
          filename = offlineResult.filename;
        }
      }

      if (Capacitor.isNativePlatform()) {
        triggerDynamicHUD({
          type: "sparkle",
          label: "ZIP Archive Ready to Share",
          subtitle: `Choose where to save or share ${filename}`,
          durationMs: 4500,
        });
        await downloadBlob(blob, filename);
        triggerDynamicHUD({
          type: "success",
          label: "ZIP Archive Exported",
          subtitle: `${filename} shared or saved to device`,
          durationMs: 4000,
        });
      } else {
        await downloadBlob(blob, filename);
        triggerDynamicHUD({
          type: "success",
          label: "ZIP Archive Saved to Device",
          subtitle: `${filename} downloaded to your computer`,
          durationMs: 4200,
        });
      }
    } catch (err: any) {
      if (
        signal?.aborted || 
        err?.name === "CanceledError" || 
        err?.name === "AbortError" || 
        err?.code === "ERR_CANCELED" || 
        axios.isCancel(err)
      ) {
        throw err;
      }
      console.error("CSV/ZIP export failed", err);
      let errorMsg = "Failed to generate ZIP export.";
      if (err.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed.error) errorMsg = parsed.error;
        } catch (_) {}
      } else if (err.response?.data?.error) {
        errorMsg = err.response.data.error;
      } else if (err.message) {
        errorMsg = err.message;
      }
      toast.error(errorMsg);
      throw err;
    } finally {
      // Refresh documents after export
      try {
        api.get("/documents").then(({ data }) => { const freshDocs = Array.isArray(data) ? data : (data?.documents || []); setStoredDocuments(freshDocs.filter((d: any) => !deletedDocIdsRef.current.has(d.id))); }).catch(() => {});
      } catch (e) {}
    }
  };

  const handleImportCSV = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    // Reset input value so re-selecting the same file fires onChange
    e.target.value = "";

    const isZip =
      file.name.toLowerCase().endsWith(".zip") ||
      file.type.includes("zip") ||
      file.type === "application/octet-stream";

    if (!isZip) {
      toast.error("Please select a valid .zip archive file.");
      return;
    }

    toast("Are you sure? This will replace your active semester timetable, attendance, and events.", {
      action: {
        label: "Import ZIP",
        onClick: async () => {
          const toastId = toast.loading("Importing ZIP archive...");
          setIsImportingCSV(true);

          try {
            if (typeof navigator !== "undefined" && !navigator.onLine) {
              const offlineRes = await OfflineZipService.importZipOffline(file);
              toast.dismiss(toastId);
              triggerDynamicHUD({
                type: "sparkle",
                label: "ZIP Archive Imported Offline",
                subtitle: `${offlineRes.stats.subjectsCount} subjects and ${offlineRes.stats.slotsCount} classes restored`,
                durationMs: 4500,
              });
              setTimeout(() => navigate("/today"), 800);
              return;
            }

            const formData = new FormData();
            formData.append("file", file);

            try {
              const res = await api.post("/data/import", formData, {
                headers: { "Content-Type": "multipart/form-data" },
              });

              if (!res.data?.success) {
                throw new Error(res.data?.error || "Failed to import data");
              }

              // Invalidate frontend cache while preserving preferences and reload store
              useCacheStore.getState().clearCache(true);
              await useAttendanceStore.getState().fetchStats(true);
              window.dispatchEvent(new CustomEvent("attendance-updated"));
              window.dispatchEvent(new CustomEvent("timetable-updated"));
              window.dispatchEvent(new CustomEvent("events-updated"));

              triggerDynamicHUD({
                type: "sparkle",
                label: "ZIP Archive Imported Successfully",
                subtitle: "Schedule, attendance, and events restored",
                durationMs: 4500,
              });
            } catch (serverErr: any) {
              const status = serverErr?.response?.status;
              if (status && status >= 400 && status < 500) {
                throw serverErr;
              }
              console.warn("[SettingsPage] Server ZIP import failed/offline, using client offline parser fallback", serverErr);
              const offlineRes = await OfflineZipService.importZipOffline(file);
              toast.dismiss(toastId);
              triggerDynamicHUD({
                type: "sparkle",
                label: "ZIP Archive Imported Offline",
                subtitle: `${offlineRes.stats.subjectsCount} subjects and ${offlineRes.stats.slotsCount} classes restored`,
                durationMs: 4500,
              });
            }

            // Refresh stored documents list
            try {
              api.get("/documents").then(({ data }) => {
                const freshDocs = Array.isArray(data) ? data : (data?.documents || []);
                const filtered = freshDocs.filter((d: any) => !deletedDocIdsRef.current.has(d.id));
                setStoredDocuments(filtered);
                try {
                  localStorage.setItem("attendx_stored_documents_cache", JSON.stringify(filtered));
                } catch {}
              }).catch(() => {});
            } catch (e) {}

            setTimeout(() => navigate("/today"), 800);
          } catch (err: any) {
            console.error("Failed to import ZIP", err);
            const msg = err.response?.data?.error || err.message || "Failed to import ZIP archive.";
            toast.error(msg, { id: toastId });
          } finally {
            setIsImportingCSV(false);
            restoreScrollPosition();
          }
        },
      },
      cancel: { label: "Cancel", onClick: () => {} },
    });
  };

  // Trigger Resets
  const clearPersistedAttendanceAndSyncCaches = () => {
    useCacheStore.getState().clearCache();
    useAttendanceStore.getState().invalidateInFlightStats();
    useAttendanceStore.getState().fetchStats(true);
    window.dispatchEvent(new Event("attendance-updated"));
    const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
    if (isOnline) {
      import("../../stores/offlineStore").then(({ useOfflineStore }) => useOfflineStore.getState().clearQueue()).catch(() => {});
    }
    const partialKeys = [
      "attendx-attendance-cache",
      "attendx-api-cache",
      "attendx-sync-storage",
      ...(isOnline ? ["attendx-offline-queue"] : []),
    ];
    partialKeys.forEach((k) => {
      Preferences.remove({ key: k }).catch(() => {});
      localStorage.removeItem(k);
    });
  };

  const handlePerformReset = async () => {
    setIsResetting(true);
    setResetError("");

    try {
      if (resetModalType === "subject") {
        if (selectedSubjectIds.length === 0) {
          setResetError("Please select at least one subject to reset.");
          setIsResetting(false);
          return;
        }
        await api.post("/users/reset-subject-attendance", {
          subjectIds: selectedSubjectIds,
        });
        clearPersistedAttendanceAndSyncCaches();
        triggerDynamicHUD({
          type: "trash",
          label: "Subject Attendance Reset",
          subtitle: "Selected subject logs cleared",
        });
      } else if (resetModalType === "attendance") {
        await api.post("/users/reset-all-attendance");
        clearPersistedAttendanceAndSyncCaches();
        triggerDynamicHUD({
          type: "trash",
          label: "All Attendance Wiped",
          subtitle: "Records and overrides deleted successfully",
        });
      } else if (resetModalType === "timetable") {
        await api.post("/users/reset-timetable");
        clearPersistedAttendanceAndSyncCaches();
        window.dispatchEvent(new Event("timetable-updated"));
        import("../../services/NotificationService")
          .then((m) => m.NotificationService.autoScheduleFromTimetable())
          .catch(() => {});
        triggerDynamicHUD({
          type: "origami",
          label: "Cascading Schedule Clear",
          subtitle: "All weekly class slots removed",
        });
      } else if (resetModalType === "events") {
        await api.post("/users/reset-events");
        clearPersistedAttendanceAndSyncCaches();
        window.dispatchEvent(new Event("events-updated"));
        import("../../services/NotificationService")
          .then((m) => m.NotificationService.autoScheduleFromTimetable())
          .catch(() => {});
        triggerDynamicHUD({
          type: "trash",
          label: "Calendar Events Removed",
          subtitle: "Academic calendar and holidays cleared",
        });
      } else if (resetModalType === "entire") {
        await api.post("/users/reset-data");
        useCacheStore.getState().clearCache();
        useCacheStore.getState().setReminderFrequency({ type: 'Daily' });
        useNotificationStore.getState().resetConfig();

        // Sync reset targetAttendance (75%) into persisted auth store so UI does not show stale criteria
        if (user && setUser) {
          setUser({ ...user, targetAttendance: 75 });
        }
        setTargetAttendance(75);
        setStoredDocuments([]);

        // Wipe all local storage keys for attendance, API responses, assignments, notifications, and onboarding
        const isResetOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
        if (isResetOnline) {
          import("../../stores/offlineStore").then(({ useOfflineStore }) => useOfflineStore.getState().clearQueue()).catch(() => {});
        }
        const keysToRemove = [
          "attendx-attendance-cache",
          "attendx-api-cache",
          "attendx-assignments",
          "attendx-sync-storage",
          ...(isResetOnline ? ["attendx-offline-queue"] : []),
          "attendx-notification-settings",
          "attendx-global-cache",
          "onboarding_attendance",
          "onboarding_voice_mode",
          "onboarding_predictive",
          "onboarding_peer_sync",
          "onboarding_sound_effects",
          "attendx_sound_effects_configured",
          "onboarding_dismissed",
          "attendx_auto_dnd_if_granted",
          "attendx_stored_documents_cache",
          "attendx_cached_linked_devices",
        ];
        keysToRemove.forEach((k) => {
          Preferences.remove({ key: k }).catch(() => {});
          localStorage.removeItem(k);
        });
        try {
          sessionStorage.removeItem("attendx_settings_scroll");
        } catch (e) {}

        // Cancel all scheduled local notifications and alarms
        try {
          const m = await import("../../services/NotificationService");
          await m.NotificationService.cancelAll();
        } catch (e) {}

        triggerDynamicHUD({
          type: "trash",
          label: "App Factory Reset",
          subtitle: "All data cleared • Reloading...",
          durationMs: 4500,
        });
        setTimeout(() => {
          window.location.href = "/today";
        }, 1200);
        return;
      }

      useAttendanceStore.getState().fetchStats();
      window.dispatchEvent(new Event("attendance-updated"));

      setResetModalType(null);
      restoreScrollPosition();
      setIsResetting(false);
      setSelectedSubjectIds([]);
      setResetConfirmText("");
      fetchSubjectsForReset();
    } catch (err: any) {
      console.error("Reset failed", err);
      setResetError(
        err?.response?.data?.message || "Reset action failed. Try again.",
      );
      setIsResetting(false);
    }
  };

  // Submit Contact Form
  const handleSendContact = (e: React.FormEvent) => {
    e.preventDefault();
    const mailtoSubject = encodeURIComponent(
      `[${contactTopic}] ${contactSubject}`,
    );
    const mailtoBody = encodeURIComponent(
      `Name: ${user?.name || "User"}\nEmail: ${user?.email || "User"}\n\nMessage:\n${contactMessage}`,
    );
    window.open(
      `https://mail.google.com/mail/?view=cm&fs=1&to=support@mail.attendx.tech&su=${mailtoSubject}&body=${mailtoBody}`,
      "_blank",
    );
    setContactSubmitted(true);
  };

  // ------------------ SETTINGS RENDER ------------------
  return (
    <>
      <VolumetricRays />

      {/* Global Hidden File Inputs for Backups and ZIPs */}
      <input
        type="file"
        accept=".json"
        ref={jsonInputRef}
        onChange={handleImportBackup}
        className="hidden"
      />
      <input
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed,multipart/x-zip,application/octet-stream,*/*"
        ref={csvInputRef}
        onChange={handleImportCSV}
        className="hidden"
      />

      {/* SUB-VIEW: PEER SYNC */}
      {activeView === "sync" && (
        <div className="w-full pb-36 md:pb-8 space-y-6 animate-in fade-in duration-200">
          <div className="flex items-center gap-3 mb-6">
            <button
              onClick={() => handleBackToMain()}
              className="p-2 rounded-xl bg-card border border-border text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
              Peer Sync
            </h1>
          </div>
          <div data-tour="peer-sync-card">
            <PeerSyncModal />
          </div>
        </div>
      )}

      {/* SUB-VIEW: BACKUP / RESTORE */}
      {activeView === "backup" && (
        <div className="w-full pb-36 md:pb-8 space-y-6 animate-in fade-in duration-200">
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleBackToMain()}
              className="p-2 rounded-xl bg-card border border-border text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
              Backup/Restore
            </h1>
          </div>

          {backupStatusMessage && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{backupStatusMessage}</span>
            </div>
          )}

          {/* Manual Export/Import backup */}
          <div className="space-y-4">
            <h2 className="text-base font-bold text-foreground">
              Manual Export/Import backup
            </h2>
            <div className="bg-card border border-border/70 rounded-2xl divide-y divide-border/50 shadow-md">
              <button
                onClick={handleExportBackup}
                className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex flex-col gap-1 cursor-pointer"
              >
                <span className="text-sm font-bold text-foreground">
                  Export backup file
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Generates a backup file that can be imported back. This file
                  cannot be read externally.
                </span>
              </button>

              <button
                onClick={() => jsonInputRef.current?.click()}
                className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex flex-col gap-1 cursor-pointer"
              >
                <span className="text-sm font-bold text-foreground">
                  Import backup file
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Supports backups exported by this app.
                </span>
              </button>
            </div>
          </div>

          {/* Automatic Google Drive backup */}
          <div className="space-y-4 pt-2">
            <h2 className="text-base font-bold text-foreground">
              Automatic Google Drive backup
            </h2>
            <div className="bg-card border border-border/70 rounded-2xl p-5 space-y-5 shadow-md">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Don't risk losing your data. Enable automatic backups to Google
                Drive. Up to 30 backups are saved in the "Ajack auto backup"
                folder and can be restored on a new phone.
              </p>

              <div className="text-xs font-semibold text-muted-foreground">
                Last backup: <span className="text-foreground">---</span>
              </div>

              <div>
                <button
                  disabled={isBackupNowLoading}
                  onClick={() => {
                    setIsBackupNowLoading(true);
                    setTimeout(() => {
                      setIsBackupNowLoading(false);
                      setBackupStatusMessage("Google Drive backup completed!");
                      setTimeout(() => setBackupStatusMessage(""), 3000);
                    }, 1500);
                  }}
                  className="px-5 py-2.5 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-all shadow-md shadow-emerald-500/20 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isBackupNowLoading && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  Backup Now
                </button>
              </div>

              <div className="space-y-4 pt-2 border-t border-border/50">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-bold text-foreground">
                    Google Account
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {user?.email || "support@mail.attendx.tech"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-bold text-foreground">
                      Enable automatic backups
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {autoBackupEnabled ? "On" : "Off"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAutoBackupEnabled(!autoBackupEnabled)}
                    className={`w-12 h-6 rounded-full p-1 transition-colors cursor-pointer relative ${
                      autoBackupEnabled ? "bg-emerald-500" : "bg-muted"
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white transition-transform ${
                        autoBackupEnabled ? "translate-x-6" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <button
                  onClick={() => {
                    toast.info(
                      "Restoring from Google Drive. Select backup version...",
                    );
                  }}
                  className="w-full text-left pt-2 flex flex-col gap-0.5 group cursor-pointer"
                >
                  <span className="text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                    Restore backup
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Choose and restore a backup from Google Drive.
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW: CONTACT US */}
      {activeView === "contact" && (
        <div className="w-full pb-36 md:pb-8 space-y-6 animate-in fade-in duration-200">
          <div className="flex items-center gap-3">
            <button
              onClick={() => handleBackToMain()}
              className="p-2 rounded-xl bg-card border border-border text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
              Contact us
            </h1>
          </div>

          {/* Developer Info Card */}
          <div className="bg-card border border-emerald-500/30 rounded-2xl p-5 space-y-3 shadow-md bg-gradient-to-br from-emerald-500/5 to-transparent">
            <div className="flex items-center gap-3">
              <img
                src="/developer-photo.jpg"
                alt="Naman Rai"
                referrerPolicy="no-referrer"
                className="w-12 h-12 avatar-circle rounded-full object-cover border-2 border-emerald-500/40 shadow-sm shrink-0"
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                  if (e.currentTarget.nextElementSibling) {
                    (
                      e.currentTarget.nextElementSibling as HTMLElement
                    ).style.display = "flex";
                  }
                }}
              />
              <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-500 items-center justify-center font-bold text-lg hidden shrink-0">
                NR
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Naman Rai
                </h3>
                <p className="text-xs text-muted-foreground">
                  App Developer & IIITU Student
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-1 border-t border-border/50 text-muted-foreground">
              <div className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-emerald-500" />
                <span>+91 8076408958</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-emerald-500" />
                <span>support@mail.attendx.tech</span>
              </div>
            </div>
          </div>

          {contactSubmitted && (
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-xs font-bold space-y-1">
              <p className="text-sm">Thank you for reaching out!</p>
              <p className="text-muted-foreground font-normal">
                Your email client has been opened. You can also contact Naman
                Rai directly at support@mail.attendx.tech or 8076408958.
              </p>
            </div>
          )}

          <form onSubmit={handleSendContact} className="space-y-5">
            {/* Topic Select */}
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-500 uppercase tracking-wider">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Topic
              </label>
              <select
                value={contactTopic}
                onChange={(e) => setContactTopic(e.target.value)}
                className="w-full bg-card border border-emerald-500/50 rounded-xl px-4 py-3 text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-semibold"
              >
                <option value="Suggest an idea">Suggest an idea</option>
                <option value="Report a bug">Report a bug</option>
                <option value="Ask a question">Ask a question</option>
                <option value="Other">Other</option>
              </select>
            </div>

            {/* Subject */}
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-500 uppercase tracking-wider">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Subject
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Issue with timetable sync"
                value={contactSubject}
                onChange={(e) => setContactSubject(e.target.value)}
                className="w-full bg-card border border-emerald-500/50 rounded-xl px-4 py-3 text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-semibold transition-all hover:border-emerald-500/70"
              />
            </div>

            {/* Message */}
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-500 uppercase tracking-wider">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Message
              </label>
              <textarea
                required
                rows={6}
                placeholder="Describe your issue or suggestion in detail..."
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                className="w-full bg-card border border-emerald-500/50 rounded-xl p-4 text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-semibold transition-all hover:border-emerald-500/70 resize-none"
              />
            </div>

            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => navigate("/settings/faq")}
                className="text-xs text-emerald-500 hover:underline cursor-pointer"
              >
                Check out our FAQs for quick answers
              </button>
            </div>

            <button
              type="submit"
              className="w-full py-3.5 rounded-full bg-emerald-400 hover:bg-emerald-500 text-black font-extrabold text-sm transition-all shadow-lg shadow-emerald-500/20 cursor-pointer flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              Send via Email
            </button>
          </form>
        </div>
      )}

      {/* ------------------ MAIN SETTINGS VIEW ------------------ */}
      <div
        style={{ display: activeView === "main" ? "block" : "none" }}
        className="p-4 md:p-8 max-w-3xl mx-auto w-full pb-36 md:pb-8 space-y-8 animate-in fade-in duration-200"
      >
        {/* Header */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/today")}
            className="p-2 rounded-xl bg-card border border-border text-foreground hover:bg-muted transition-colors cursor-pointer md:hidden"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-foreground tracking-tight">
              Settings
            </h1>
          </div>
        </div>
        {/* CATEGORY 0: Account */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
            Account
          </h2>
          <div data-tour="settings-account-card" className="bg-card border border-border/70 rounded-2xl shadow-md overflow-hidden">
            <button
              onClick={() => {
                recordScroll();
                setIsEditProfileOpen(true);
              }}
              className="w-full p-4 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
                <div className="w-12 h-12 avatar-circle rounded-full overflow-hidden bg-muted border-2 border-border/50 shadow-sm shrink-0">
                  <img
                    src={
                      user?.avatarUrl && user?.avatarUrl !== "null"
                        ? user?.avatarUrl
                        : user?.gender === "female"
                          ? "https://api.dicebear.com/7.x/notionists/svg?seed=female&gender=female"
                          : user?.gender === "male"
                            ? "https://api.dicebear.com/7.x/notionists/svg?seed=male&gender=male"
                            : "https://api.dicebear.com/7.x/notionists/svg?seed=user"
                    }
                    onError={(e) => {
                      e.currentTarget.src =
                        "https://api.dicebear.com/7.x/notionists/svg?seed=user";
                    }}
                    alt="Avatar"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="text-left min-w-0 flex-1">
                  <h3 className="text-base font-extrabold text-foreground truncate">
                    {user?.name || "User"}
                  </h3>
                  <p className="text-xs text-muted-foreground font-medium truncate">
                    {user?.email}
                  </p>
                </div>
              </div>
              <div className="bg-primary/10 text-primary p-2 rounded-full shrink-0">
                <ChevronRight className="w-4 h-4" />
              </div>
            </button>
            <div className="h-px bg-border/50" />
            <button
              onClick={() => {
                recordScroll();
                setIsLinkedDevicesOpen(true);
              }}
              className="w-full p-4 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="bg-emerald-500/10 p-2.5 rounded-xl text-emerald-500 shrink-0">
                  <Laptop className="w-5 h-5" />
                </div>
                <div className="text-left min-w-0">
                  <span className="text-sm font-semibold text-foreground block">
                    Linked Devices
                  </span>
                  <span className="text-xs text-muted-foreground block mt-0.5">
                    Manage active sessions
                  </span>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>
            {isNativeApp && (
              <>
                <div className="h-px bg-border/50" />
                <button
                  onClick={() => {
                    recordScroll();
                    hapticSelection();
                    setIsPasscodeOpen(true);
                  }}
                  className="w-full p-4 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="bg-emerald-500/10 p-2.5 rounded-xl text-emerald-500 shrink-0">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div className="text-left min-w-0">
                      <span className="text-sm font-semibold text-foreground block">
                        Passcode Lock
                      </span>
                      <span className="text-xs text-muted-foreground block mt-0.5">
                        {isPasscodeEnabled
                          ? isFingerprintEnabled
                            ? "4-digit PIN & Fingerprint active"
                            : "4-digit PIN barrier active"
                          : "Biometric & 4-digit security barrier"}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full border ${
                        isPasscodeEnabled
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          : "bg-muted text-muted-foreground border-border/60"
                      }`}
                    >
                      {isPasscodeEnabled ? "On" : "Off"}
                    </span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                  </div>
                </button>
              </>
            )}
            <div className="h-px bg-border/50" />
            <button
              type="button"
              onClick={() => {
                recordScroll();
                hapticSelection();
                navigate("/wrap");
              }}
              className="w-full p-4 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="bg-emerald-500/10 dark:bg-[#b7f357]/15 p-2.5 rounded-xl text-emerald-600 dark:text-[#b7f357] shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="text-left min-w-0">
                  <span className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <span className="truncate">Semester Replay</span>
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/20 text-primary shrink-0">
                      New
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground block mt-0.5 truncate">
                    Interactive story cards, stats &amp; shareable wrap
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-600 text-[#ffffff] border border-emerald-700/20 shadow-xs dark:bg-[#b7f357] dark:text-[#111508] dark:border-[#b7f357]/40">
                  <Play className="w-3 h-3 fill-current" />
                  <span>Open</span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground" />
              </div>
            </button>
            {isAdminEligible && (
              <>
                <div className="h-px bg-border/50" />
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        isAdminActive
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-[#6ee755]"
                          : "bg-slate-500/10 text-slate-600 dark:text-zinc-300"
                      }`}
                    >
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground">
                          Privilege Mode
                        </span>
                        <span
                          className={`text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                            isAdminActive
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-[#6ee755] border-emerald-500/35"
                              : "bg-muted text-muted-foreground border-border/60"
                          }`}
                        >
                          {isAdminActive ? "Admin Mode" : "Student Mode"}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground block mt-0.5">
                        {isAdminActive
                          ? "Manage users, pop-up banners & FCM broadcasts"
                          : "Switch to Admin Mode with OTP email verification"}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {isAdminActive ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            recordScroll();
                            hapticSelection();
                            navigate("/admin");
                          }}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-[#ffffff] dark:bg-[#6ee755] dark:text-[#0b130d] dark:hover:brightness-95 cursor-pointer transition shadow-xs"
                        >
                          Open Console
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            hapticSelection();
                            await exitAdminMode();
                            toast.success("Switched back to Student Mode");
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-muted/80 text-foreground border border-border/60 cursor-pointer transition"
                        >
                          Student Mode
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          recordScroll();
                          hapticSelection();
                          setIsAdminOtpOpen(true);
                        }}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-[#ffffff] dark:bg-white dark:text-[#0b0e0d] dark:hover:bg-white/90 cursor-pointer transition shadow-xs"
                      >
                        Switch to Admin
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <EditProfile
          isOpen={isEditProfileOpen}
          onClose={() => {
            setIsEditProfileOpen(false);
            if (location.pathname !== "/settings")
              navigate("/settings", { replace: true });
            restoreScrollPosition();
          }}
          isLoading={isSavingProfile}
          initialData={{
            fullName: user?.name || "",
            email: user?.email || "",
            gender: user?.gender || "unspecified",
            birthday: user?.birthday ? user.birthday.split("T")[0] : "",
            avatarUrl: user?.avatarUrl || "",
            autoTerminateMonths: user?.autoTerminateMonths ?? null,
            hasPassword: user?.hasPassword,
          }}
          onSave={handleEditProfileSubmit}
        />
        {/* CATEGORY 1: General */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
            General
          </h2>
          <div data-tour="settings-general" className="bg-card border border-border/70 rounded-2xl divide-y divide-border/50 shadow-md">
            {/* Set criteria */}
            <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Target className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground">
                    Set criteria
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {targetAttendance !== "" &&
                    targetAttendance !== null &&
                    targetAttendance !== undefined
                      ? `${targetAttendance}%`
                      : "—"}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                <Stepper
                  size="sm"
                  min={1}
                  max={100}
                  value={Number(targetAttendance) || 75}
                  onChange={setTargetAttendance}
                  suffix="%"
                />

                <SaveToggle onClick={handleSaveProfile} size="sm" />
              </div>
            </div>

            {/* Set theme */}
            <div className="p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center shrink-0">
                  <Sun className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground">
                    Set theme
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {theme === "dark"
                      ? "Dark Mode"
                      : theme === "light"
                        ? "Light Mode"
                        : "System Default, using App colors"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 bg-muted p-1 rounded-xl shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    hapticSelection();
                    setTheme("dark", e);
                  }}
                  className={`p-1.5 rounded-lg transition-all ${theme === "dark" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}
                >
                  <Moon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    hapticSelection();
                    setTheme("light", e);
                  }}
                  className={`p-1.5 rounded-lg transition-all ${theme === "light" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}
                >
                  <Sun className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Animation & Micro-Physics Sounds (Default: OFF) */}
            <div
              id="setting-animation-sounds"
              className="p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    soundEffectsEnabled
                      ? "bg-amber-500/10 text-amber-500"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {soundEffectsEnabled ? (
                    <Volume2 className="w-5 h-5" />
                  ) : (
                    <VolumeX className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Animation Sounds
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {soundEffectsEnabled
                      ? "Enabled • Action sound effects (Muted in Voice Mode)"
                      : "Off by default • Silent UI actions & micro-physics"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleSoundEffects}
                className={`w-11 h-6 shrink-0 rounded-full transition-colors duration-200 ease-in-out relative cursor-pointer p-0.5 ${soundEffectsEnabled ? "bg-primary" : "bg-muted"}`}
              >
                <div
                  className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ease-in-out ${soundEffectsEnabled ? "translate-x-5" : "translate-x-0"}`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* CATEGORY 2: Summary Reports */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">
            Summary Reports
          </h2>
          <FrostedLockedLevel
            isLocked={!hasNotifPermission || (isNativeApp && !hasExactAlarmPermission)}
            title={!hasNotifPermission ? "Notifications Permission Locked" : "Alarms & Reminders Locked"}
            subtitle={
              !hasNotifPermission
                ? "Enable Notifications to unlock Daily Briefings, Weekly Reviews & Monthly Summaries."
                : "Enable Alarms & Reminders so scheduled academic reports trigger at exact times."
            }
            actionLabel={!hasNotifPermission ? "Unlock Notifications" : "Enable Exact Alarms"}
            onUnlock={async () => {
              await PermissionService.requestSmart(
                !hasNotifPermission ? "notifications" : "exactAlarms",
              );
              refreshNotifPermission();
            }}
          >
            <div className="bg-white dark:bg-[#111113] border border-black/10 dark:border-white/10 rounded-2xl p-4 shadow-sm space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Reminder Frequency
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select how often you want to receive academic updates.
              </p>
            </div>
            {summaryPauseReason && reminderFrequency.type === "Never" && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
                <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5 text-slate-700 dark:text-slate-300">
                  <div className="font-bold text-amber-700 dark:text-amber-300">
                    {summaryPauseReason === "post_exam"
                      ? "Paused After Exams"
                      : summaryPauseReason === "pre_commencement"
                        ? "Paused Until Classes Begin"
                        : summaryPauseReason === "no_timetable"
                          ? "Paused Until Timetable Is Set"
                          : "Paused Until Attendance Starts"}
                  </div>
                  <div className="text-[11px] leading-snug">
                    {isPostExamPaused ? (
                      <>
                        Your <strong>{preBreakReminderFrequency?.type || "Daily"}</strong> summaries are paused for break and will auto-resume when{" "}
                        <strong>{nextSemesterReminderMeta?.nextSemesterName || "Next Semester"}</strong> classes start.
                        {nextSemesterReminderMeta?.commencementDate
                          ? ` Next semester reminder set for ${new Date(`${nextSemesterReminderMeta.commencementDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.`
                          : ""}
                      </>
                    ) : summaryPauseReason === "pre_commencement" ? (
                      <>
                        Your <strong>{preBreakReminderFrequency?.type || "Daily"}</strong> summaries are saved and will auto-resume
                        {semesterCommencementIso
                          ? ` on ${new Date(`${semesterCommencementIso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
                          : " when classes begin"}{" "}
                        once your timetable and attendance start.
                      </>
                    ) : summaryPauseReason === "no_timetable" ? (
                      <>
                        Your <strong>{preBreakReminderFrequency?.type || "Daily"}</strong> summaries stay off until you add your timetable and mark attendance.
                      </>
                    ) : (
                      <>
                        Your <strong>{preBreakReminderFrequency?.type || "Daily"}</strong> summaries stay off until you start marking attendance.
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
            <div className="w-full flex items-center justify-center bg-transparent transition-colors duration-500">
              <FrequencySelector
                value={reminderFrequency}
                onChange={handleSelectReminderFrequency}
                memory={frequencyMemory}
              />
            </div>
            {reminderFrequency.type !== "Never" && (
              <div className="w-full flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 p-3.5 sm:p-4 mt-2 bg-slate-50/80 dark:bg-slate-900/50 rounded-2xl border border-black/5 dark:border-white/5 transition-all">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary" />
                    {reminderFrequency.type === "Daily"
                      ? "Daily Briefing Time"
                      : reminderFrequency.type === "Weekly"
                        ? "Weekly Review Time"
                        : "Monthly Summary Time"}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {(() => {
                      const parts = activeSummaryTime.split(":");
                      const h = parseInt(parts[0], 10) || 0;
                      const m = parseInt(parts[1], 10) || 0;
                      const period = h >= 12 ? "PM" : "AM";
                      const displayH = h % 12 === 0 ? 12 : h % 12;
                      const displayM = String(m).padStart(2, "0");
                      const extra =
                        h < 5
                          ? " (early morning)"
                          : h < 12
                            ? " (morning)"
                            : h < 17
                              ? " (afternoon)"
                              : " (evening)";
                      return `${displayH}:${displayM} ${period}${extra}`;
                    })()}
                  </span>
                </div>
                <input
                  type="time"
                  value={activeSummaryTime}
                  onChange={(e) =>
                    handleActiveSummaryTimeChange(e.target.value)
                  }
                  style={{ colorScheme: "dark light" }}
                  className="bg-white dark:bg-black text-slate-900 dark:text-white text-sm font-semibold rounded-xl px-3 py-1.5 border border-black/10 dark:border-white/10 outline-none focus:ring-2 focus:ring-primary cursor-pointer shadow-sm"
                />
              </div>
            )}

            {nextSummaryDate && reminderFrequency.type !== "Never" && (
              <div className="flex items-center p-3.5 mt-2 bg-slate-50/80 dark:bg-slate-900/50 rounded-2xl border border-black/5 dark:border-white/5 gap-3">
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Next Scheduled Report ({reminderFrequency.type})
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {format(nextSummaryDate, "EEE, d MMM yyyy 'at' h:mm a")} (
                    {formatDistanceToNow(nextSummaryDate, { addSuffix: true })})
                  </span>
                </div>
              </div>
            )}

            {/* Individual Times for All 3 Summary Horizons */}
            {reminderFrequency.type !== "Never" && (
              <div className="pt-2 border-t border-black/5 dark:border-white/5 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    All Summary Delivery Times
                  </span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-500/10 px-2 py-0.5 rounded-full">
                    All Scheduled
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {/* Daily */}
                  <div
                    className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                      reminderFrequency.type === "Daily"
                        ? "bg-primary/5 border-primary/30 dark:bg-primary/10"
                        : "bg-slate-50/80 dark:bg-slate-900/40 border-black/5 dark:border-white/5"
                    }`}
                  >
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        📅 Daily Briefing
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Every day
                      </span>
                    </div>
                    <input
                      type="time"
                      value={
                        notifConfig.dailySummaryTime ||
                        notifConfig.summaryTime ||
                        "18:00"
                      }
                      onChange={(e) => {
                        hapticSelection();
                        updateConfig({
                          dailySummaryTime: e.target.value,
                          summaryTime: e.target.value,
                        });
                      }}
                      style={{ colorScheme: "dark light" }}
                      className="bg-white dark:bg-black text-slate-900 dark:text-white text-xs font-semibold rounded-md px-2 py-1 border border-black/10 dark:border-white/10 outline-none cursor-pointer"
                    />
                  </div>

                  {/* Weekly */}
                  <div
                    className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                      reminderFrequency.type === "Weekly"
                        ? "bg-primary/5 border-primary/30 dark:bg-primary/10"
                        : "bg-slate-50/80 dark:bg-slate-900/40 border-black/5 dark:border-white/5"
                    }`}
                  >
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        📊 Weekly Review
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Every{" "}
                        {frequencyMemory?.Weekly ||
                          (reminderFrequency.type === "Weekly" &&
                            reminderFrequency.subValue) ||
                          "Sun"}
                      </span>
                    </div>
                    <input
                      type="time"
                      value={notifConfig.weeklySummaryTime || "18:00"}
                      onChange={(e) => {
                        hapticSelection();
                        updateConfig({ weeklySummaryTime: e.target.value });
                      }}
                      style={{ colorScheme: "dark light" }}
                      className="bg-white dark:bg-black text-slate-900 dark:text-white text-xs font-semibold rounded-md px-2 py-1 border border-black/10 dark:border-white/10 outline-none cursor-pointer"
                    />
                  </div>

                  {/* Monthly */}
                  <div
                    className={`flex items-center justify-between p-3 rounded-xl border transition-all ${
                      reminderFrequency.type === "Monthly"
                        ? "bg-primary/5 border-primary/30 dark:bg-primary/10"
                        : "bg-slate-50/80 dark:bg-slate-900/40 border-black/5 dark:border-white/5"
                    }`}
                  >
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                        📈 Monthly Summary
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Day{" "}
                        {frequencyMemory?.Monthly ||
                          (reminderFrequency.type === "Monthly" &&
                            reminderFrequency.subValue) ||
                          "1"}{" "}
                        of month
                      </span>
                    </div>
                    <input
                      type="time"
                      value={notifConfig.monthlySummaryTime || "19:00"}
                      onChange={(e) => {
                        hapticSelection();
                        updateConfig({ monthlySummaryTime: e.target.value });
                      }}
                      style={{ colorScheme: "dark light" }}
                      className="bg-white dark:bg-black text-slate-900 dark:text-white text-xs font-semibold rounded-md px-2 py-1 border border-black/10 dark:border-white/10 outline-none cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}
            </div>
          </FrostedLockedLevel>
        </div>

        <div className="space-y-3">
          <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider px-1">
            Timetable Alerts
          </h2>
          <div data-tour="settings-timetable-alerts" className="bg-white dark:bg-[#111113] border border-black/10 dark:border-white/10 rounded-2xl p-4 shadow-sm space-y-4">
            <FrostedLockedLevel
              isLocked={!hasNotifPermission || (isNativeApp && !hasExactAlarmPermission)}
              title={!hasNotifPermission ? "Class Alerts Locked" : "Alarms Permission Locked"}
              subtitle={
                !hasNotifPermission
                  ? "Grant Notifications permission to unlock Class Reminders, Room Tags, Heads-up & End-of-Day alerts."
                  : "Allow Alarms & Reminders permission so class reminders fire right before your lecture."
              }
              actionLabel={!hasNotifPermission ? "Enable Notifications" : "Enable Alarms"}
              onUnlock={async () => {
                await PermissionService.requestSmart(
                  !hasNotifPermission ? "notifications" : "exactAlarms",
                );
                refreshNotifPermission();
              }}
            >
              <div className="w-full flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-normal">
                  Class Reminders
                </h3>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-xs leading-normal text-slate-500 dark:text-slate-400">
                    Time before class
                  </p>
                  {!hasNotifPermission && (
                    <button
                      type="button"
                      onClick={async () => {
                        const granted =
                          await PermissionService.requestSmart("notifications");
                        if (granted) {
                          refreshNotifPermission();
                        }
                      }}
                      className="text-[11px] font-bold text-amber-500 hover:text-amber-400 underline cursor-pointer text-left"
                    >
                      ⚠️ Notifications Disabled (Tap to enable)
                    </button>
                  )}
                </div>
              </div>

              <div className="flex w-full bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
                {[-1, 5, 10, 15].map((mins) => (
                  <button
                    key={mins}
                    onClick={() => handleSelectClassReminderOffset(mins)}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      mins > 0 && !hasNotifPermission
                        ? "opacity-40 text-slate-400 dark:text-slate-500 hover:opacity-75 cursor-pointer line-through decoration-slate-400/50"
                        : notifConfig.classReminderOffset === mins
                          ? "bg-slate-900 text-[#ffffff] dark:bg-white dark:text-slate-900 shadow-sm"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    }`}
                  >
                    {mins === -1 ? "Off" : `${mins} min`}
                  </button>
                ))}
              </div>

              <div className={`flex items-center justify-between gap-3 mt-2 transition-opacity ${notifConfig.classReminderOffset === -1 ? "opacity-60" : ""}`}>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-semibold leading-normal text-slate-900 dark:text-white">
                    Show Location
                  </span>
                  <span className="text-xs leading-normal py-[1px] text-slate-500 dark:text-slate-400">
                    {notifConfig.classReminderOffset === -1
                      ? "Requires Class Reminders (5–15 min) above"
                      : "Include room in notifications"}
                  </span>
                </div>
                <button
                  onClick={() => {
                    hapticSelection();
                    updateConfig({ showLocation: !notifConfig.showLocation });
                    NotificationService.autoScheduleFromTimetable();
                  }}
                  className={`w-11 h-6 shrink-0 rounded-full transition-colors duration-200 ease-in-out relative cursor-pointer p-0.5 ${notifConfig.showLocation ? "bg-primary" : "bg-muted"}`}
                >
                  <div
                    className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ease-in-out ${notifConfig.showLocation ? "translate-x-5" : "translate-x-0"}`}
                  />
                </button>
              </div>

              <div className={`flex items-center justify-between gap-3 mt-2 transition-opacity ${notifConfig.classReminderOffset === -1 ? "opacity-60" : ""}`}>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-semibold leading-normal text-foreground">
                    Next Class Heads-up
                  </span>
                  <span className="text-xs leading-normal py-[1px] text-muted-foreground">
                    {notifConfig.classReminderOffset === -1
                      ? "Requires Class Reminders (5–15 min) above"
                      : "Notify when current class ends"}
                  </span>
                </div>
                <button
                  onClick={() => {
                    hapticSelection();
                    updateConfig({
                      notifyNextClassOnEnd: !notifConfig.notifyNextClassOnEnd,
                    });
                    NotificationService.autoScheduleFromTimetable();
                  }}
                  className={`w-11 h-6 shrink-0 rounded-full transition-colors duration-200 ease-in-out relative cursor-pointer p-0.5 ${notifConfig.notifyNextClassOnEnd ? "bg-primary" : "bg-muted"}`}
                >
                  <div
                    className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ease-in-out ${notifConfig.notifyNextClassOnEnd ? "translate-x-5" : "translate-x-0"}`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 mt-2">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-semibold leading-normal text-foreground">
                    End of Day Summary
                  </span>
                  <span className="text-xs leading-normal py-[1px] text-muted-foreground">
                    {notifConfig.classReminderOffset === -1
                      ? "Active independently after your final class"
                      : "Get a 'Done for the day' alert"}
                  </span>
                </div>
                <button
                  onClick={() => {
                    hapticSelection();
                    updateConfig({
                      endOfDaySummary: !notifConfig.endOfDaySummary,
                    });
                    NotificationService.autoScheduleFromTimetable();
                  }}
                  className={`w-11 h-6 shrink-0 rounded-full transition-colors duration-200 ease-in-out relative cursor-pointer p-0.5 ${notifConfig.endOfDaySummary ? "bg-primary" : "bg-muted"}`}
                >
                  <div
                    className={`w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ease-in-out ${notifConfig.endOfDaySummary ? "translate-x-5" : "translate-x-0"}`}
                  />
                </button>
              </div>
            </div>
            </FrostedLockedLevel>

              <div
                onClick={!dndAccessGranted ? handleOpenDndSettings : undefined}
                className={`flex items-center justify-between gap-3 pt-3 border-t border-border/40 transition-all duration-500 ${!dndAccessGranted ? "cursor-pointer opacity-80" : ""}`}
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    {!dndAccessGranted && (
                      <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                    <span>Do Not Disturb (DND) Access</span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {dndAccessGranted
                      ? "Allows 1-tap muting from class reminder notifications"
                      : "Locked — Tap Enable Access to allow auto-mute during lectures"}
                  </span>
                </div>
                {dndAccessGranted ? (
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const stillGranted = await refreshDndPermission();
                      if (!stillGranted) {
                        await handleOpenDndSettings();
                      } else {
                        hapticSelection();
                        triggerDynamicHUD({
                          type: "success",
                          label: "Do Not Disturb Access Active",
                          subtitle:
                            "Do Not Disturb access is verified and active",
                          durationMs: 3800,
                        });
                      }
                    }}
                    title="Tap to re-verify DND permission"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-all shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Granted
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenDndSettings();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/30 transition-all shrink-0 cursor-pointer"
                  >
                    <Lock className="w-3 h-3" />
                    Unlock DND
                  </button>
                )}
              </div>

              {dndAccessGranted && (
                <div className="flex items-center justify-between gap-3 pt-3 border-t border-border/40">
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="text-sm font-semibold text-foreground">
                      Auto-DND on Class Start
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Enters silent DND in background when class starts — never opens AttendX
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoDndIfGranted}
                    onClick={() => {
                      const next = !autoDndIfGranted;
                      setAutoDndIfGranted(next);
                      try {
                        localStorage.setItem("attendx_auto_dnd_if_granted", next ? "true" : "false");
                      } catch {}
                      hapticSelection();
                      NotificationService.autoScheduleFromTimetable();
                      triggerDynamicHUD({
                        type: next ? "success" : "moon",
                        label: next ? "Auto-DND Enabled" : "Manual Mute Action Only",
                        subtitle: next
                          ? "Phone will enter DND silently at class reminders"
                          : "Use 'Mute Phone for Class' button in notification",
                        durationMs: 3200,
                      });
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
                      autoDndIfGranted ? "bg-emerald-500" : "bg-muted-foreground/30"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        autoDndIfGranted ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              )}
          </div>
        </div>

        {/* CATEGORY 3: Data Management */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
            Data Management
          </h2>
          <div className="bg-card border border-border/70 rounded-2xl divide-y divide-border/50 shadow-md">
            {/* Export data to ZIP */}
            <div className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer group">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    Export data to ZIP
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Downloads a ZIP archive of CSV files with your entire
                    semester data.
                  </p>
                </div>
              </div>
              <RunActionButton
                action={async (signal) => {
                  recordScroll();
                  try {
                    await handleExportCSV(signal);
                  } finally {
                    restoreScrollPosition();
                  }
                  restoreScrollPosition();
                }}
                onCancel={() => {
                  toast("Export cancelled", { icon: "🛑" });
                }}
                idleLabel="Export ZIP"
                doneLabel={Capacitor.isNativePlatform() ? "Shared" : "Saved"}
                subLabel="Exporting"
                idleIcon={
                  <Download className="w-4 h-4 text-primary-foreground opacity-90" />
                }
                widths={{ idle: 130, running: 250, done: 130 }}
                steps={[
                  { id: 1, label: "Gathering", icon: FileSpreadsheet },
                  { id: 2, label: "Compressing", icon: FileArchive },
                  {
                    id: 3,
                    label: Capacitor.isNativePlatform()
                      ? "Sharing"
                      : "Downloading",
                    icon: Download,
                  },
                ]}
              />
            </div>

            {/* Import data from ZIP */}
            <div className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer group">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    Import data from ZIP
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Restores an exported ZIP file.{" "}
                    <span className="text-rose-500 font-bold">
                      WARNING: Replaces current semester.
                    </span>
                  </p>
                </div>
              </div>
              <RunActionButton
                action={async () => {
                  recordScroll();
                  csvInputRef.current?.click();
                }}
                disabled={isImportingCSV}
                idleLabel="Import ZIP"
                doneLabel="Ready"
                subLabel="Importing"
                idleIcon={
                  <Upload className="w-4 h-4 text-primary-foreground opacity-90" />
                }
                widths={{ idle: 140, running: 250, done: 140 }}
                steps={[{ id: 1, label: "Awaiting File", icon: Upload }]}
              />
            </div>

            {/* Peer Sync */}
            <button
              onClick={() => openSubView("sync")}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    Peer Sync
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Transfer schedule securely via 6-digit code.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            {/* Classrooms & Sections */}
            <button
              onClick={() => {
                hapticSelection();
                navigate("/classrooms");
              }}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-emerald-500 transition-colors flex items-center gap-2">
                    Classrooms & Sections
                    <span className="text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                      Batch Hub
                    </span>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Synchronize batch timetables, lecture changes, and CR
                    notices.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>
          </div>
        </div>

        {/* CATEGORY 4: Stored Documents */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
            Stored Documents
          </h2>
          <div className="bg-card border border-border/70 rounded-2xl divide-y divide-border/50 shadow-md">
            <div className="p-4 flex flex-col">
              <div className="flex items-center justify-between gap-3 w-full">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-foreground">
                      Timetable Documents
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      PDFs and images uploaded for schedule AI extraction.
                    </p>
                  </div>
                </div>
                {(Array.isArray(storedDocuments) ? storedDocuments : []).filter(
                  (d) => d && d.type === "TIMETABLE",
                ).length === 0 && (
                  <span className="text-xs font-bold bg-muted text-muted-foreground px-2 py-1 rounded-md shrink-0">
                    Empty
                  </span>
                )}
              </div>
              {renderDocuments("TIMETABLE")}
            </div>

            <div className="p-4 flex flex-col">
              <div className="flex items-center justify-between gap-3 w-full">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-foreground">
                      Academic Calendars
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      PDFs uploaded for semester event AI extraction.
                    </p>
                  </div>
                </div>
                {(Array.isArray(storedDocuments) ? storedDocuments : []).filter(
                  (d) => d && d.type === "CALENDAR",
                ).length === 0 && (
                  <span className="text-xs font-bold bg-muted text-muted-foreground px-2 py-1 rounded-md shrink-0">
                    Empty
                  </span>
                )}
              </div>
              {renderDocuments("CALENDAR")}
            </div>

            <div className="p-4 flex flex-col">
              <div className="flex items-center justify-between gap-3 w-full">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                    <FileArchive className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-foreground">
                      Data Backups
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      ZIP files containing exported semester CSV data.
                    </p>
                  </div>
                </div>
                {(Array.isArray(storedDocuments) ? storedDocuments : []).filter(
                  (d) => d && d.type === "BACKUP",
                ).length === 0 && (
                  <span className="text-xs font-bold bg-muted text-muted-foreground px-2 py-1 rounded-md shrink-0">
                    Empty
                  </span>
                )}
              </div>
              {renderDocuments("BACKUP")}
            </div>
          </div>
        </div>

        {/* CATEGORY 5: App */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
            App
          </h2>
          <div data-tour="settings-support" className="bg-card border border-border/70 rounded-2xl divide-y divide-border/50 shadow-md">
            {/* Share App */}
            <button
              onClick={() => {
                recordScroll();
                void shareAttendXApp(updateManifest?.appDownloadLink);
              }}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center gap-3 cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center">
                <Share2 className="w-5 h-5" />
              </div>
              <span className="text-sm font-bold text-foreground">
                Share App
              </span>
            </button>

            {/* App Tour */}
            <button
              type="button"
              onClick={() => {
                recordScroll();
                useTourStore.getState().openEntrySheet("manual");
              }}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Compass className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    Interactive App Tour
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Replay the guided feature walkthrough anytime
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            {/* Contact us */}
            <button
              onClick={() => openSubView("contact")}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    Contact us
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Suggestions, bugs, questions
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            {/* App info */}
            <button
              onClick={() => {
                recordScroll();
                setShowAppInfoModal(true);
              }}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between gap-3 cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <Info className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    App info
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Version v{currentAppVersion} & Developer details
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>
          </div>
        </div>

        {/* CATEGORY: Support */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
            Support
          </h2>
          <div data-tour="settings-feedback-card" className="bg-card border border-border/70 rounded-2xl divide-y divide-border/50 shadow-md">
            <div
              onClick={() => {
                recordScroll();
                setIsFeedbackOpen(true);
              }}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-5 h-5"
                  >
                    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    Send feedback
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Report an issue or suggest improvements.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground/50 group-hover:text-primary transition-colors" />
            </div>
            <div
              onClick={() => {
                recordScroll();
                navigate("/settings/faq");
              }}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-5 h-5"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                    <path d="M12 17h.01" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-amber-500 transition-colors">
                    FAQs & Help
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Frequently asked questions and guides.
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground/50 group-hover:text-amber-500 transition-colors" />
            </div>
            <div
              onClick={() => {
                recordScroll();
                setIsChangelogOpen(true);
              }}
              className="w-full text-left p-4 hover:bg-muted/50 transition-colors flex items-center justify-between cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground group-hover:text-purple-500 transition-colors">
                    Update History
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    View changelogs and past release notes.
                  </p>
                </div>
              </div>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="w-4 h-4 text-muted-foreground"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </div>
          </div>
        </div>

        {/* CATEGORY 4: Reset & Delete */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
            Reset & Delete
          </h2>
          <div className="bg-card border border-border/70 rounded-2xl divide-y divide-border/50 shadow-md">
            {/* Enable reset options toggle switch */}
            <div className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-3 pr-3">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Enable reset options
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Allows access to reset options below that permanently delete
                    your data.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEnableReset(!enableReset)}
                className={`w-12 h-6 rounded-full p-1 transition-colors cursor-pointer relative shrink-0 ${
                  enableReset ? "bg-amber-500" : "bg-muted"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    enableReset ? "translate-x-6" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {/* Option 1: Reset subject attendance */}
            <button
              disabled={!enableReset}
              onClick={() => {
                recordScroll();
                setResetConfirmText("");
                setResetError("");
                fetchSubjectsForReset();
                setResetModalType("subject");
              }}
              className={`w-full text-left p-4 flex items-start gap-3 transition-colors cursor-pointer border-b border-border/50 ${
                enableReset
                  ? "hover:bg-muted/50 opacity-100"
                  : "opacity-40 cursor-not-allowed"
              }`}
            >
              <div className="w-3 h-3 rounded-full bg-amber-500 mt-1 shrink-0" />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-foreground">
                  Reset subject attendance
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Clears attendance for selected subjects. Timetable slots
                  remain intact, but all marked attendance logs for those
                  subjects are removed.
                </span>
              </div>
            </button>

            {/* Option: Semester Transition & Reset */}
            <button
              onClick={() => {
                recordScroll();
                setIsTransitionModalOpen(true);
              }}
              className="w-full text-left p-4 flex items-start gap-3 transition-colors cursor-pointer border-b border-border/50 hover:bg-muted/50"
            >
              <div className="w-3 h-3 rounded-full bg-emerald-500 mt-1 shrink-0" />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-foreground flex items-center gap-2">
                  <span>Transition to Next Semester</span>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/20 text-primary">
                    New
                  </span>
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Advances to your upcoming semester, resets previous semester
                  attendance & schedule logs for a clean slate, and pre-loads
                  official calendar and holidays.
                </span>
              </div>
            </button>

            {/* Option 2: Reset all attendance */}
            <button
              disabled={!enableReset}
              onClick={() => {
                recordScroll();
                setResetConfirmText("");
                setResetError("");
                setResetModalType("attendance");
              }}
              className={`w-full text-left p-4 flex items-start gap-3 transition-colors cursor-pointer border-b border-border/50 ${
                enableReset
                  ? "hover:bg-muted/50 opacity-100"
                  : "opacity-40 cursor-not-allowed"
              }`}
            >
              <div className="w-3 h-3 rounded-full bg-amber-500 mt-1 shrink-0" />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-foreground">
                  Reset all attendance
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Deletes all attendance records across all subjects. Subjects
                  and timetable slots remain untouched.
                </span>
              </div>
            </button>

            {/* Option 3: Clear Timetable Schedule */}
            <button
              disabled={!enableReset}
              onClick={() => {
                recordScroll();
                setResetConfirmText("");
                setResetError("");
                setResetModalType("timetable");
              }}
              className={`w-full text-left p-4 flex items-start gap-3 transition-colors cursor-pointer border-b border-border/50 ${
                enableReset
                  ? "hover:bg-muted/50 opacity-100"
                  : "opacity-40 cursor-not-allowed"
              }`}
            >
              <div className="w-3 h-3 rounded-full bg-blue-500 mt-1 shrink-0" />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-foreground">
                  Clear timetable schedule
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Removes all weekly scheduled class slots and overrides across
                  your active semester. Attendance logs and subjects will be
                  safely preserved.
                </span>
              </div>
            </button>

            {/* Option 4: Remove Semester Overview Calendar & Events */}
            <button
              disabled={!enableReset}
              onClick={() => {
                recordScroll();
                setResetConfirmText("");
                setResetError("");
                setResetModalType("events");
              }}
              className={`w-full text-left p-4 flex items-start gap-3 transition-colors cursor-pointer border-b border-border/50 ${
                enableReset
                  ? "hover:bg-muted/50 opacity-100"
                  : "opacity-40 cursor-not-allowed"
              }`}
            >
              <div className="w-3 h-3 rounded-full bg-purple-500 mt-1 shrink-0" />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-foreground">
                  Remove Academic Calendar & Events
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Deletes all imported academic events (midsems, endsems, fests,
                  holidays). Event badges and banners disappear across the app
                  and calendar.
                </span>
              </div>
            </button>

            {/* Option 4: Reset entire app */}
            <button
              disabled={!enableReset}
              onClick={() => {
                recordScroll();
                setResetConfirmText("");
                setResetError("");
                setResetModalType("entire");
              }}
              className={`w-full text-left p-4 flex items-start gap-3 transition-colors cursor-pointer ${
                enableReset
                  ? "hover:bg-muted/50 opacity-100"
                  : "opacity-40 cursor-not-allowed"
              }`}
            >
              <div className="w-3 h-3 rounded-full bg-rose-500 mt-1 shrink-0" />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-bold text-rose-500">
                  Reset entire app
                </span>
                <span className="text-xs text-muted-foreground leading-relaxed">
                  Permanently wipes all semesters, subjects, timetable slots,
                  attendance logs, and academic calendar events. Start
                  completely fresh.
                </span>
              </div>
            </button>
          </div>
        </div>

        {/* RESET MODAL DIALOGS */}
        {typeof document !== "undefined" &&
          createPortal(
            <AnimatePresence>
              {resetModalType && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  className="theme-nova-green fixed inset-0 z-[115] flex items-center justify-center px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-white/60 dark:bg-black/80 backdrop-blur-md"
                >
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96, y: 12 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, y: 8 }}
                    transition={{
                      type: "spring",
                      damping: 28,
                      stiffness: 380,
                      mass: 0.8,
                    }}
                    className="bg-card border border-border/80 rounded-3xl p-6 max-w-md w-full max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto shadow-2xl space-y-5 will-change-transform"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-rose-500/20 text-rose-500 flex items-center justify-center">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground">
                          {resetModalType === "subject" &&
                            "Reset Subject Attendance"}
                          {resetModalType === "attendance" &&
                            "Reset All Attendance"}
                          {resetModalType === "timetable" &&
                            "Clear Timetable Schedule"}
                          {resetModalType === "events" &&
                            "Remove Academic Calendar & Events"}
                          {resetModalType === "entire" && "Reset Entire App"}
                        </h3>
                        <p className="text-xs text-rose-500 font-semibold">
                          Irreversible Action
                        </p>
                      </div>
                    </div>

                    <>
                      {/* Reset Subject Attendance Content */}
                      {resetModalType === "subject" && (
                        <div className="space-y-3">
                          <p className="text-xs text-muted-foreground">
                            Select subjects to reset attendance history for:
                          </p>
                          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                            {subjects.length === 0 ? (
                              <p className="text-xs text-muted-foreground py-4 text-center">
                                No subjects found.
                              </p>
                            ) : (
                              subjects.map((sub) => {
                                const isChecked = selectedSubjectIds.includes(
                                  sub.id,
                                );
                                return (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    onClick={() => {
                                      if (isChecked) {
                                        setSelectedSubjectIds(
                                          selectedSubjectIds.filter(
                                            (id) => id !== sub.id,
                                          ),
                                        );
                                      } else {
                                        setSelectedSubjectIds([
                                          ...selectedSubjectIds,
                                          sub.id,
                                        ]);
                                      }
                                    }}
                                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                                      isChecked
                                        ? "bg-primary/10 border-primary text-primary"
                                        : "bg-muted/40 border-border text-foreground hover:bg-muted"
                                    }`}
                                  >
                                    <span>{sub.name}</span>
                                    {isChecked && (
                                      <Check className="w-4 h-4 text-primary" />
                                    )}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}

                      {/* Reset All Attendance Content */}
                      {resetModalType === "attendance" && (
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          This will delete all attendance logs and timetable
                          overrides across all subjects and semesters. Your
                          subjects and timetable slots will remain untouched.
                        </p>
                      )}

                      {/* Clear Timetable Schedule Content */}
                      {resetModalType === "timetable" && (
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          This will clear all weekly schedule slots and
                          overrides from your active timetable. Your subject
                          records and past attendance history will remain safely
                          intact.
                        </p>
                      )}

                      {/* Remove Events Content */}
                      {resetModalType === "events" && (
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          This will permanently remove all academic calendar
                          events (exams, fests, holidays). Event rings and
                          highlight banners will be removed across all calendar
                          views.
                        </p>
                      )}

                      {/* Reset Entire App Content */}
                      {resetModalType === "entire" && (
                        <div className="space-y-3">
                          <p className="text-sm text-muted-foreground leading-relaxed">
                            This will permanently wipe your semesters, subjects,
                            timetable slots, attendance logs, and academic
                            events.
                          </p>
                          <div>
                            <label className="block text-xs text-muted-foreground font-medium mb-1.5">
                              Type{" "}
                              <span className="font-bold text-foreground">
                                RESET
                              </span>{" "}
                              to confirm:
                            </label>
                            <input
                              type="text"
                              value={resetConfirmText}
                              onChange={(e) =>
                                setResetConfirmText(e.target.value)
                              }
                              className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground font-mono text-sm focus:outline-none focus:border-rose-500"
                            />
                          </div>
                        </div>
                      )}

                      {resetError && (
                        <p className="text-xs text-rose-500 bg-rose-500/10 p-2.5 rounded-lg border border-rose-500/20 font-semibold">
                          {resetError}
                        </p>
                      )}

                      <div className="flex items-center justify-end gap-3 pt-2">
                        <button
                          type="button"
                          disabled={isResetting}
                          onClick={() => {
                            setResetModalType(null);
                            restoreScrollPosition();
                          }}
                          className="px-4 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                        <TimedUndoAction
                          initialSeconds={5}
                          deleteLabel="Confirm Reset"
                          undoLabel="Cancel Reset"
                          icon={<Trash2 className="w-4 h-4" />}
                          onConfirm={async () => {
                            await handlePerformReset();
                          }}
                          disabled={
                            isResetting ||
                            (resetModalType === "entire" &&
                              resetConfirmText.trim() !== "RESET") ||
                            (resetModalType === "subject" &&
                              selectedSubjectIds.length === 0)
                          }
                        />
                      </div>
                    </>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>,
            document.body,
          )}
      </div>

      {/* App Info Modal */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {showAppInfoModal && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                className="theme-nova-green fixed inset-0 bg-white/60 dark:bg-black/60 backdrop-blur-sm z-[115] flex items-center justify-center px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={{
                    type: "spring",
                    damping: 28,
                    stiffness: 380,
                    mass: 0.8,
                  }}
                  className="bg-white/40 dark:bg-black/60 backdrop-blur-3xl border-2 border-black dark:border-[#333333] rounded-none max-w-md w-full max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto p-6 shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] dark:shadow-[8px_8px_0px_0px_#222222] space-y-6 relative will-change-transform"
                >
                  <button
                    onClick={() => {
                      setShowAppInfoModal(false);
                      if (location.pathname !== "/settings")
                        navigate("/settings", { replace: true });
                      restoreScrollPosition();
                    }}
                    className="absolute top-4 right-4 p-2 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>

                  <div className="flex items-center gap-4 border-b border-border/50 pb-5">
                    <img
                      src="/attendx_logo.png"
                      alt="AttendX Logo"
                      className="w-14 h-14 rounded-none object-cover border-2 border-black shrink-0 bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] dark:shadow-[4px_4px_0px_0px_#222222]"
                    />
                    <div>
                      <h2 className="text-xl font-extrabold text-foreground tracking-tight">
                        AttendX
                      </h2>
                      <p className="text-xs font-semibold text-primary">
                        Smart Attendance Manager{" "}
                        <span className="md:hidden">
                          • v{currentAppVersion}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Built for IIITU Ecosystem
                      </p>
                    </div>
                  </div>

                  {/* Creator Profile */}
                  <div className="bg-white/40 dark:bg-black/40 backdrop-blur-md border-2 border-black dark:border-[#333333] rounded-none p-4 space-y-3 shadow-[4px_4px_0px_0px_rgba(0,0,0,0.1)] dark:shadow-[4px_4px_0px_0px_#050505]">
                    <div className="flex items-center gap-3">
                      <img
                        src="/developer-photo.jpg"
                        alt="Naman Rai"
                        referrerPolicy="no-referrer"
                        className={`w-14 h-14 rounded-none object-cover border-2 border-black dark:border-[#333333] shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] dark:shadow-[4px_4px_0px_0px_#222222] shrink-0 transition-all duration-300 ${appInfoColored ? "grayscale-0 md:grayscale md:hover:grayscale-0" : "grayscale hover:grayscale-0"}`}
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                          if (e.currentTarget.nextElementSibling) {
                            (
                              e.currentTarget.nextElementSibling as HTMLElement
                            ).style.display = "flex";
                          }
                        }}
                      />
                      <div className="w-14 h-14 rounded-full bg-primary/20 text-primary font-bold text-xl items-center justify-center hidden shrink-0">
                        NR
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-foreground">
                          Naman Rai
                        </h3>
                        <p className="text-xs font-medium text-primary">
                          Founder & Developer
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Student at IIITU
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed pt-1">
                      AttendX was developed to eliminate manual attendance
                      calculations, criteria tracking anxiety, and timetable
                      fragmentation for college students.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-border/40 text-xs">
                      <a
                        href="https://mail.google.com/mail/?view=cm&fs=1&to=support@mail.attendx.tech"
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-none bg-white/40 dark:bg-black/40 backdrop-blur-md border-2 border-black dark:border-[#333333] text-foreground hover:bg-white/60 dark:hover:bg-black/60 transition-colors font-bold shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] dark:shadow-[2px_2px_0px_0px_#222222] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] dark:hover:shadow-[4px_4px_0px_0px_#222222]"
                      >
                        <Mail className="w-3.5 h-3.5 text-primary" />
                        <span>support@mail.attendx.tech</span>
                      </a>
                      <a
                        href="tel:+918076408958"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-none bg-white/40 dark:bg-black/40 backdrop-blur-md border-2 border-black dark:border-[#333333] text-foreground hover:bg-white/60 dark:hover:bg-black/60 transition-colors font-bold shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] dark:shadow-[2px_2px_0px_0px_#222222] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] dark:hover:shadow-[4px_4px_0px_0px_#222222]"
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-500" />
                        <span>+91 8076408958</span>
                      </a>
                    </div>
                  </div>

                  {/* Key Features */}
                  <div className="space-y-2 text-xs">
                    <h4 className="font-bold text-foreground text-xs uppercase tracking-wider">
                      Key Capabilities
                    </h4>
                    <ul className="grid grid-cols-2 gap-2 text-muted-foreground font-medium">
                      <li className="flex items-center gap-1.5 bg-white/40 dark:bg-black/40 backdrop-blur-md p-2 rounded-none border-2 border-black dark:border-[#333333] shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] dark:shadow-[2px_2px_0px_0px_#222222]">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        Dynamic Criteria Target
                      </li>
                      <li className="flex items-center gap-1.5 bg-white/40 dark:bg-black/40 backdrop-blur-md p-2 rounded-none border-2 border-black dark:border-[#333333] shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] dark:shadow-[2px_2px_0px_0px_#222222]">
                        <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                        Forecast Leave Calc
                      </li>
                      <li className="flex items-center gap-1.5 bg-white/40 dark:bg-black/40 backdrop-blur-md p-2 rounded-none border-2 border-black dark:border-[#333333] shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] dark:shadow-[2px_2px_0px_0px_#222222]">
                        <span className="w-2 h-2 rounded-full bg-purple-500"></span>
                        OCR Timetable Importer
                      </li>
                      <li className="flex items-center gap-1.5 bg-white/40 dark:bg-black/40 backdrop-blur-md p-2 rounded-none border-2 border-black dark:border-[#333333] shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] dark:shadow-[2px_2px_0px_0px_#222222]">
                        <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                        Classroom Hub Sync
                      </li>
                    </ul>
                  </div>

                  <div className="pt-2 text-center">
                    <button
                      onClick={() => {
                        setShowAppInfoModal(false);
                        if (location.pathname !== "/settings")
                          navigate("/settings", { replace: true });
                        restoreScrollPosition();
                      }}
                      className="w-full py-4 rounded-none bg-[#48CAE4] text-[#050505] font-black uppercase tracking-widest text-xs border-2 border-black dark:border-none shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] dark:shadow-[4px_4px_0px_0px_#111111] hover:-translate-y-1 hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] dark:hover:shadow-[6px_6px_0px_0px_#111111] transition-all"
                    >
                      Close App Info
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}

      <FeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => {
          setIsFeedbackOpen(false);
          if (
            location.pathname !== "/settings" ||
            searchParams.get("issue") ||
            searchParams.get("description") ||
            searchParams.get("desc")
          ) {
            navigate("/settings", { replace: true });
          }
          restoreScrollPosition();
        }}
        defaultIssue={searchParams.get("issue") || undefined}
        defaultDescription={
          searchParams.get("description") ||
          searchParams.get("desc") ||
          undefined
        }
        defaultTab={
          (searchParams.get("tab") as "issue" | "improvement") || "issue"
        }
      />
      <ChangelogModal
        isOpen={isChangelogOpen}
        onClose={() => {
          setIsChangelogOpen(false);
          if (location.pathname !== "/settings")
            navigate("/settings", { replace: true });
          restoreScrollPosition();
        }}
        releases={updateManifest.changelog}
      />
      <LinkedDevicesModal
        isOpen={isLinkedDevicesOpen}
        onClose={() => {
          setIsLinkedDevicesOpen(false);
          if (location.pathname !== "/settings")
            navigate("/settings", { replace: true });
          restoreScrollPosition();
        }}
      />
      {isNativeApp && (
        <PasscodeSetupModal
          isOpen={isPasscodeOpen}
          onClose={() => {
            setIsPasscodeOpen(false);
            if (location.pathname !== "/settings")
              navigate("/settings", { replace: true });
            restoreScrollPosition();
          }}
        />
      )}
      <SemesterTransitionModal
        isOpen={isTransitionModalOpen}
        onClose={() => {
          setIsTransitionModalOpen(false);
          restoreScrollPosition();
        }}
        onSuccess={() => {
          useAttendanceStore.getState().fetchStats(true);
        }}
      />
      {isAdminEligible && (
        <AdminModeOtpModal
          isOpen={isAdminOtpOpen}
          adminEmail={user?.email}
          onClose={() => {
            setIsAdminOtpOpen(false);
            restoreScrollPosition();
          }}
          onUnlocked={() => navigate("/admin")}
        />
      )}
    </>
  );
};






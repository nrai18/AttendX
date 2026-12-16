import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  Clock,
  Eye,
  Image as ImageIcon,
  Laptop,
  Layers,
  Loader2,
  LogOut,
  Mail,
  Megaphone,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Upload,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { api, API_BASE_URL } from "../../lib/api";
import { useAuthStore } from "../../stores/authStore";
import { useAdminStore, isRootAdminAccount } from "../../stores/adminStore";
import { useCacheStore } from "../../stores/cacheStore";
import { AdminModeOtpModal } from "../../components/admin/AdminModeOtpModal";
import { VolumetricRays } from "../../components/ui/volumetric-rays";
import { resolveEmojis, QUICK_ADMIN_EMOJIS } from "../../utils/emoji";
import { toast } from "sonner";
import { triggerDynamicHUD } from "../../components/ui/dynamic-island-hud";

interface AdminStats {
  totalUsers: number;
  googleUsers: number;
  usersWithPassword: number;
  activeUsers24h: number;
  activeUsers7d: number;
  activeFcmDevices: number;
  usersWithPushEnabled: number;
  totalSemesters: number;
  totalAttendanceLogs: number;
  totalClassrooms: number;
  activeBannersCount: number;
  topDepartments: Array<{ department: string; count: number }>;
  versionBreakdown: Array<{ version: string; sessions: number }>;
}

interface AdminUserDevice {
  id: string;
  name: string;
  os?: string | null;
  browser?: string | null;
  deviceType?: string | null;
  location?: string | null;
  hasFcm: boolean;
  lastActiveAt?: string | null;
}

function renderDeviceIcon(dev: AdminUserDevice) {
  const hint = `${dev.deviceType || ""} ${dev.os || ""} ${dev.name || ""}`;
  if (/tablet|ipad|\bpad\b/i.test(hint)) {
    return <Tablet className="w-3 h-3 text-primary/80 shrink-0" />;
  }
  if (
    String(dev.deviceType || "").toLowerCase() === "desktop" ||
    /windows|macos|mac os|\bmac\b|linux|ubuntu|fedora|chromeos|chromium/i.test(hint)
  ) {
    return <Laptop className="w-3 h-3 text-primary/80 shrink-0" />;
  }
  return <Smartphone className="w-3 h-3 text-primary/80 shrink-0" />;
}

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  rollNumber?: string | null;
  department?: string | null;
  batch?: string | null;
  autoTerminateMonths?: number | null;
  hasTakenAppTour?: boolean;
  createdAt: string;
  activePushDevices: number;
  activeSessionsCount?: number;
  lastActiveAt?: string | null;
  latestDevice?: string | null;
  latestLocation?: string | null;
  devices?: AdminUserDevice[];
  isRootAdmin?: boolean;
}

function formatInactivityShort(months?: number | null): string {
  if (!months || months <= 0) return "Never";
  if (months === 12) return "1 year";
  return months === 1 ? "1 month" : `${months} months`;
}

function formatLastActiveSummary(iso?: string | null): string {
  if (!iso) return "No recorded sessions";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "No recorded sessions";
  const diffMs = Date.now() - dt.getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  let rel = "just now";
  if (mins >= 60 * 24) {
    const days = Math.floor(mins / (60 * 24));
    rel = `${days}d ago`;
  } else if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    rel = `${hrs}h ago`;
  } else if (mins >= 1) {
    rel = `${mins}m ago`;
  }
  const stamp = dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return `${rel} (${stamp})`;
}

interface AdminBannerRow {
  id: string;
  title: string;
  subtitle?: string | null;
  badge?: string | null;
  imageUrl?: string | null;
  ctaLabel: string;
  ctaRoute?: string | null;
  animationType: string;
  accentColor: string;
  showOnce: boolean;
  isActive: boolean;
  priority: number;
  startsAt: string;
  endsAt?: string | null;
  seenCount?: number;
}

interface BroadcastPreviewResult {
  totalMatchedUsers: number;
  excludedUsersCount: number;
  excludedUsers: Array<{ id: string; name: string; email: string }>;
  eligibleUsersCount: number;
  pushReadyUsersCount: number;
  targetTokenCount: number;
  sampleRecipients: Array<{ id: string; name: string; email: string }>;
  resolvedTitle?: string | null;
  resolvedBody?: string | null;
  resolvedImageUrl: string | null;
  resolvedRoute: string | null;
}

interface AdminMediaRow {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  sourceUrl: string;
  mediaPath: string;
  hostedUrl: string;
  createdAt: string;
}

const ROUTE_PRESETS = [
  { label: "Today", value: "/today" },
  { label: "Replay '26", value: "/wrap" },
  { label: "Classrooms", value: "/classrooms" },
  { label: "Timetable", value: "/timetable" },
  { label: "Calendar", value: "/calendar" },
  { label: "Subjects", value: "/subjects" },
  { label: "Semester", value: "/semester" },
  { label: "Settings", value: "/settings" },
  { label: "What's New", value: "/whats-new" },
];

const ACCENT_PRESETS = [
  "#6ee755",
  "#10b981",
  "#6366f1",
  "#f59e0b",
  "#ec4899",
  "#ef4444",
];

const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{15,120}$/;

function normalizePreviewImageUrl(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "";
  let cleaned = raw.trim().replace(/^["']+|["']+$/g, "").trim();
  if (!cleaned) return "";
  if (DRIVE_ID_RE.test(cleaned) && !cleaned.includes(".")) {
    return `https://lh3.googleusercontent.com/d/${encodeURIComponent(cleaned)}`;
  }
  const drivePatterns = [
    /drive\.google\.com\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/i,
    /docs\.google\.com\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/i,
    /lh\d+\.googleusercontent\.com\/d\/([^/?#=]+)/i,
    /(?:drive|drive\.usercontent|docs)\.google\.com\/(?:open|uc|thumbnail|download)\?(?:[^#]*&)?id=([^&#]+)/i,
  ];
  for (const re of drivePatterns) {
    const m = cleaned.match(re);
    if (m?.[1] && DRIVE_ID_RE.test(m[1])) {
      return `https://lh3.googleusercontent.com/d/${encodeURIComponent(m[1])}`;
    }
  }
  const ghBlobMatch = cleaned.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i,
  );
  if (ghBlobMatch) {
    return `https://raw.githubusercontent.com/${ghBlobMatch[1]}/${ghBlobMatch[2]}/${ghBlobMatch[3]}`;
  }
  if (cleaned.startsWith("/api/")) {
    const base = String(API_BASE_URL || "/api").replace(/\/api\/?$/, "");
    return base ? `${base}${cleaned}` : cleaned;
  }
  return cleaned;
}

export const AdminConsolePage: React.FC = () => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const {
    mode,
    adminToken,
    issuedAt,
    expiresAt,
    getAdminHeaders,
    syncSessionTimestamps,
    clearAdminLocal,
    exitAdminMode,
  } = useAdminStore();

  const isEligible = isRootAdminAccount(user);
  const isVerified = isEligible && mode === "admin" && Boolean(adminToken);

  const [sessionRemainingSec, setSessionRemainingSec] = useState<number>(() =>
    expiresAt ? Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)) : 0,
  );

  useEffect(() => {
    if (!isVerified || !expiresAt) {
      setSessionRemainingSec(0);
      return;
    }
    const updateTick = () => {
      const rem = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setSessionRemainingSec(rem);
      if (rem <= 0) {
        clearAdminLocal();
        toast.error("Admin session expired. Verify OTP to continue.");
        setIsOtpModalOpen(true);
      }
    };
    updateTick();
    const id = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(id);
  }, [isVerified, expiresAt, clearAdminLocal]);

  useEffect(() => {
    if (!isEligible || !isVerified) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    api
      .get("/admin/auth/status", {
        headers: getAdminHeaders(),
        silent: true,
        skipToast: true,
      } as any)
      .then((res) => {
        if (res?.data?.modeActive === false) {
          clearAdminLocal();
          setIsOtpModalOpen(true);
        } else if (res?.data?.modeActive) {
          syncSessionTimestamps(res.data.issuedAt ?? null, res.data.expiresAt ?? null);
        }
      })
      .catch(() => {});
  }, [isEligible, isVerified, getAdminHeaders, syncSessionTimestamps, clearAdminLocal]);

  const formatSessionRemaining = (totalSec: number) => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return [hrs, mins, secs].map((n) => String(n).padStart(2, "0")).join(":");
  };

  const sessionLoginTimeLabel = issuedAt
    ? new Date(issuedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const sessionExpiryTimeLabel = expiresAt
    ? new Date(expiresAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const cachedAdmin = useCacheStore.getState().admin_console || null;

  const [isOtpModalOpen, setIsOtpModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"overview" | "banners" | "broadcast" | "media">(
    "overview",
  );
  const [isUsingCachedView, setIsUsingCachedView] = useState<boolean>(
    () => typeof navigator !== "undefined" && !navigator.onLine,
  );
  const [cachedAtMs, setCachedAtMs] = useState<number | null>(
    () => cachedAdmin?.cachedAt || null,
  );

  // Media Vault (Google Drive import & file upload)
  const [mediaItems, setMediaItems] = useState<AdminMediaRow[]>(
    () => (Array.isArray(cachedAdmin?.media) ? cachedAdmin.media : []),
  );
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [driveImportInput, setDriveImportInput] = useState("");
  const [driveImportLabel, setDriveImportLabel] = useState("");
  const [importingDrive, setImportingDrive] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Stats & Users
  const [stats, setStats] = useState<AdminStats | null>(
    () => cachedAdmin?.stats || null,
  );
  const [loadingStats, setLoadingStats] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [users, setUsers] = useState<AdminUserRow[]>(
    () => (Array.isArray(cachedAdmin?.users) ? cachedAdmin.users : []),
  );
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [userSortBy, setUserSortBy] = useState<
    | "last_active_desc"
    | "last_active_asc"
    | "newest"
    | "devices_desc"
    | "fcm_desc"
    | "name_asc"
  >("last_active_desc");
  const [userFilters, setUserFilters] = useState({
    hasFcm: false,
    multiDevice: false,
    noDevices: false,
    inactive30d: false,
    excludedOnly: false,
  });
  const [deleteTargetUser, setDeleteTargetUser] = useState<AdminUserRow | null>(null);
  const [deleteReason, setDeleteReason] = useState<"inactivity" | "admin">("inactivity");
  const [deleteNote, setDeleteNote] = useState("");
  const [deletingUser, setDeletingUser] = useState(false);
  const [sendingDemoMails, setSendingDemoMails] = useState(false);

  // Banners
  const [banners, setBanners] = useState<AdminBannerRow[]>(
    () => (Array.isArray(cachedAdmin?.banners) ? cachedAdmin.banners : []),
  );
  const [loadingBanners, setLoadingBanners] = useState(false);
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [bannerTitle, setBannerTitle] = useState("");
  const [bannerSubtitle, setBannerSubtitle] = useState("");
  const [bannerBadge, setBannerBadge] = useState("LIMITED EVENT");
  const [bannerImageUrl, setBannerImageUrl] = useState("");
  const [bannerImageError, setBannerImageError] = useState(false);
  const [bannerCtaLabel, setBannerCtaLabel] = useState("Explore Now");
  const [bannerCtaRoute, setBannerCtaRoute] = useState("/wrap");
  const [bannerAnim, setBannerAnim] = useState<
    "dimensional_rift" | "spotlight_card" | "celebration"
  >("dimensional_rift");
  const [bannerAccent, setBannerAccent] = useState("#6ee755");
  const [bannerShowOnce, setBannerShowOnce] = useState(true);
  const [bannerActive, setBannerActive] = useState(true);
  const [bannerPriority, setBannerPriority] = useState(10);
  const [bannerExpiryDays, setBannerExpiryDays] = useState<string>("14");
  const [editingBannerEndsAt, setEditingBannerEndsAt] = useState<string | null>(null);
  const [savingBanner, setSavingBanner] = useState(false);

  // FCM Broadcast
  const [fcmTitle, setFcmTitle] = useState("");
  const [fcmBody, setFcmBody] = useState("");
  const [fcmImageUrl, setFcmImageUrl] = useState("");
  const [fcmImageError, setFcmImageError] = useState(false);
  const [fcmRoute, setFcmRoute] = useState("/today");
  const [fcmTargetCondition, setFcmTargetCondition] = useState<
    "all" | "missing_birthday" | "missing_password" | "self_test" | "custom_list"
  >("all");
  const [includeEmailsText, setIncludeEmailsText] = useState("");
  const [exceptionEmails, setExceptionEmails] = useState<string[]>(
    () => (Array.isArray(cachedAdmin?.exceptionEmails) ? cachedAdmin.exceptionEmails : []),
  );
  const [exceptionInput, setExceptionInput] = useState("");
  const [showExcludeChecklist, setShowExcludeChecklist] = useState(false);
  const [excludeChecklistSearch, setExcludeChecklistSearch] = useState("");
  const [previewResult, setPreviewResult] =
    useState<BroadcastPreviewResult | null>(() => cachedAdmin?.previewResult || null);
  const [previewingFcm, setPreviewingFcm] = useState(false);
  const [sendingFcm, setSendingFcm] = useState(false);

  const activeFilterCount = useMemo(() => {
    const checkedCount = Object.values(userFilters).filter(Boolean).length;
    return checkedCount + (userSortBy !== "last_active_desc" ? 1 : 0);
  }, [userFilters, userSortBy]);

  const filteredAndSortedUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;

    const list = users.filter((u) => {
      if (q) {
        const deviceMatch = (u.devices || []).some(
          (d) =>
            d.name.toLowerCase().includes(q) ||
            (d.location || "").toLowerCase().includes(q),
        );
        const matchesQuery =
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.rollNumber || "").toLowerCase().includes(q) ||
          (u.department || "").toLowerCase().includes(q) ||
          deviceMatch;
        if (!matchesQuery) return false;
      }

      if (userFilters.hasFcm && u.activePushDevices <= 0) return false;
      const devCount = u.devices?.length ?? u.activeSessionsCount ?? 0;
      if (userFilters.multiDevice && devCount < 2) return false;
      if (userFilters.noDevices && devCount > 0) return false;
      if (userFilters.inactive30d) {
        const lastMs = u.lastActiveAt ? new Date(u.lastActiveAt).getTime() : 0;
        if (lastMs > thirtyDaysAgoMs) return false;
      }
      if (
        userFilters.excludedOnly &&
        !exceptionEmails.includes(u.email.toLowerCase())
      ) {
        return false;
      }
      return true;
    });

    const getTimeMs = (iso?: string | null) =>
      iso ? new Date(iso).getTime() || 0 : 0;

    list.sort((a, b) => {
      switch (userSortBy) {
        case "last_active_asc": {
          const aTime = getTimeMs(a.lastActiveAt);
          const bTime = getTimeMs(b.lastActiveAt);
          if (aTime !== bTime) return aTime - bTime;
          return a.name.localeCompare(b.name);
        }
        case "newest":
          return getTimeMs(b.createdAt) - getTimeMs(a.createdAt);
        case "devices_desc": {
          const aDev = a.devices?.length ?? a.activeSessionsCount ?? 0;
          const bDev = b.devices?.length ?? b.activeSessionsCount ?? 0;
          if (bDev !== aDev) return bDev - aDev;
          return getTimeMs(b.lastActiveAt) - getTimeMs(a.lastActiveAt);
        }
        case "fcm_desc":
          if (b.activePushDevices !== a.activePushDevices) {
            return b.activePushDevices - a.activePushDevices;
          }
          return getTimeMs(b.lastActiveAt) - getTimeMs(a.lastActiveAt);
        case "name_asc":
          return a.name.localeCompare(b.name);
        case "last_active_desc":
        default: {
          const diff = getTimeMs(b.lastActiveAt) - getTimeMs(a.lastActiveAt);
          if (diff !== 0) return diff;
          return getTimeMs(b.createdAt) - getTimeMs(a.createdAt);
        }
      }
    });

    return list;
  }, [users, userSearch, userFilters, userSortBy, exceptionEmails]);

  const normalizedBannerPreviewUrl = useMemo(
    () => normalizePreviewImageUrl(bannerImageUrl),
    [bannerImageUrl],
  );
  const normalizedFcmPreviewUrl = useMemo(
    () => normalizePreviewImageUrl(fcmImageUrl),
    [fcmImageUrl],
  );

  const persistAdminCache = useCallback((patch: Record<string, any>) => {
    const prev = useCacheStore.getState().admin_console || {};
    const now = Date.now();
    useCacheStore.getState().setCache("admin_console", {
      ...prev,
      ...patch,
      cachedAt: now,
    });
    setCachedAtMs(now);
  }, []);

  const handleAdminApiError = useCallback(
    (err: any, fallback: string, hasCachedData: boolean = false) => {
      const code = err?.response?.data?.code;
      if (code === "ADMIN_OTP_REQUIRED" || err?.response?.status === 403) {
        clearAdminLocal();
        setIsOtpModalOpen(true);
        toast.error(err?.response?.data?.message || fallback);
        return;
      }
      const isNetworkOrServerDown =
        (typeof navigator !== "undefined" && !navigator.onLine) ||
        !err?.response ||
        err?.response?.status >= 500 ||
        err?.code === "ERR_NETWORK" ||
        err?.code === "ECONNABORTED";
      if (isNetworkOrServerDown) {
        setIsUsingCachedView(true);
        if (hasCachedData) {
          // Keep cached data navigable across all tabs without spamming repeated failure toasts
          return;
        }
      }
      toast.error(err?.response?.data?.message || fallback);
    },
    [clearAdminLocal],
  );

  const fetchStats = useCallback(async () => {
    if (!useAdminStore.getState().isAdminSessionValid()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsUsingCachedView(true);
      return;
    }
    setLoadingStats(true);
    try {
      const res = await api.get("/admin/stats", {
        headers: useAdminStore.getState().getAdminHeaders(),
      } as any);
      setStats(res.data);
      setIsUsingCachedView(false);
      persistAdminCache({ stats: res.data });
    } catch (err: any) {
      const hasCached = Boolean(useCacheStore.getState().admin_console?.stats);
      handleAdminApiError(err, "Failed to load admin analytics.", hasCached);
    } finally {
      setLoadingStats(false);
    }
  }, [handleAdminApiError, persistAdminCache]);

  const fetchUsers = useCallback(
    async (queryStr = "") => {
      if (!useAdminStore.getState().isAdminSessionValid()) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setIsUsingCachedView(true);
        return;
      }
      setLoadingUsers(true);
      try {
        const res = await api.get(
          `/admin/users?search=${encodeURIComponent(queryStr)}&limit=200`,
          { headers: useAdminStore.getState().getAdminHeaders() } as any,
        );
        const list = Array.isArray(res.data?.users) ? res.data.users : [];
        setUsers(list);
        setIsUsingCachedView(false);
        if (!queryStr.trim()) {
          persistAdminCache({ users: list });
        }
      } catch (err: any) {
        const hasCached =
          Array.isArray(useCacheStore.getState().admin_console?.users) &&
          useCacheStore.getState().admin_console!.users!.length > 0;
        handleAdminApiError(err, "Failed to load user roster.", hasCached);
      } finally {
        setLoadingUsers(false);
      }
    },
    [handleAdminApiError, persistAdminCache],
  );

  const fetchBanners = useCallback(async () => {
    if (!useAdminStore.getState().isAdminSessionValid()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsUsingCachedView(true);
      return;
    }
    setLoadingBanners(true);
    try {
      const res = await api.get("/admin/banners", {
        headers: useAdminStore.getState().getAdminHeaders(),
      } as any);
      const list = Array.isArray(res.data) ? res.data : [];
      setBanners(list);
      setIsUsingCachedView(false);
      persistAdminCache({ banners: list });
    } catch (err: any) {
      const hasCached = Boolean(useCacheStore.getState().admin_console?.banners);
      handleAdminApiError(err, "Failed to load banners.", hasCached);
    } finally {
      setLoadingBanners(false);
    }
  }, [handleAdminApiError, persistAdminCache]);

  const fetchMedia = useCallback(async () => {
    if (!useAdminStore.getState().isAdminSessionValid()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsUsingCachedView(true);
      return;
    }
    setLoadingMedia(true);
    try {
      const res = await api.get("/admin/media", {
        headers: useAdminStore.getState().getAdminHeaders(),
      } as any);
      const list = Array.isArray(res.data?.media) ? res.data.media : [];
      setMediaItems(list);
      setIsUsingCachedView(false);
      persistAdminCache({ media: list });
    } catch (err: any) {
      const hasCached = Boolean(useCacheStore.getState().admin_console?.media);
      handleAdminApiError(err, "Failed to load Media Vault.", hasCached);
    } finally {
      setLoadingMedia(false);
    }
  }, [handleAdminApiError, persistAdminCache]);

  useEffect(() => {
    persistAdminCache({ exceptionEmails });
  }, [exceptionEmails, persistAdminCache]);

  useEffect(() => {
    if (previewResult) {
      persistAdminCache({ previewResult });
    }
  }, [previewResult, persistAdminCache]);

  useEffect(() => {
    const onOnline = () => {
      setIsUsingCachedView(false);
      if (isEligible && isVerified) {
        fetchStats();
        fetchUsers(userSearch);
        fetchBanners();
        fetchMedia();
      }
    };
    const onOffline = () => setIsUsingCachedView(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [isEligible, isVerified, userSearch, fetchStats, fetchUsers, fetchBanners, fetchMedia]);

  useEffect(() => {
    if (!isEligible) {
      if (adminToken) clearAdminLocal();
      return;
    }
    if (!isVerified) {
      setIsOtpModalOpen(true);
      return;
    }
    fetchStats();
    fetchUsers("");
    fetchBanners();
    fetchMedia();
  }, [isEligible, isVerified, adminToken, clearAdminLocal, fetchStats, fetchUsers, fetchBanners, fetchMedia]);

  if (!isEligible) {
    return (
      <>
        <VolumetricRays />
        <div className="p-4 md:p-8 max-w-xl mx-auto w-full py-16 text-center space-y-4">
          <div className="bg-card border border-border/70 rounded-2xl p-6 shadow-md space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-500 flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-extrabold text-foreground">Restricted Access</h1>
            <p className="text-sm text-muted-foreground">
              This console is available only to authorized administrator accounts.
            </p>
            <button
              type="button"
              onClick={() => navigate("/settings")}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-primary text-primary-foreground cursor-pointer"
            >
              Return to Settings
            </button>
          </div>
        </div>
      </>
    );
  }

  const resetBannerForm = () => {
    setEditingBannerId(null);
    setBannerTitle("");
    setBannerSubtitle("");
    setBannerBadge("LIMITED EVENT");
    setBannerImageUrl("");
    setBannerImageError(false);
    setBannerCtaLabel("Explore Now");
    setBannerCtaRoute("/wrap");
    setBannerAnim("dimensional_rift");
    setBannerAccent("#6ee755");
    setBannerShowOnce(true);
    setBannerActive(true);
    setBannerPriority(10);
    setBannerExpiryDays("14");
    setEditingBannerEndsAt(null);
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bannerTitle.trim()) {
      toast.error("Banner title is required.");
      return;
    }
    setSavingBanner(true);
    try {
      const days = Number(bannerExpiryDays);
      const endsAt =
        bannerExpiryDays === "keep"
          ? editingBannerEndsAt
          : bannerExpiryDays !== "none" && Number.isFinite(days) && days > 0
            ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
            : null;

      const payload = {
        title: bannerTitle.trim(),
        subtitle: bannerSubtitle.trim() || null,
        badge: bannerBadge.trim() || null,
        imageUrl: bannerImageUrl.trim() || null,
        ctaLabel: bannerCtaLabel.trim() || "Explore",
        ctaRoute: bannerCtaRoute.trim() || null,
        animationType: bannerAnim,
        accentColor: bannerAccent.trim() || "#6ee755",
        showOnce: bannerShowOnce,
        isActive: bannerActive,
        priority: Number(bannerPriority) || 0,
        endsAt,
      };

      if (editingBannerId) {
        await api.patch(`/admin/banners/${editingBannerId}`, payload, {
          headers: getAdminHeaders(),
        } as any);
        toast.success("Banner updated & audit email sent.");
      } else {
        await api.post("/admin/banners", payload, {
          headers: getAdminHeaders(),
        } as any);
        toast.success("Banner published & audit email sent.");
      }

      resetBannerForm();
      await Promise.all([fetchBanners(), fetchStats()]);
      window.dispatchEvent(new CustomEvent("attendx-refresh-banners"));
    } catch (err: any) {
      handleAdminApiError(err, "Failed to save banner.");
    } finally {
      setSavingBanner(false);
    }
  };

  const handleToggleBannerActive = async (b: AdminBannerRow) => {
    try {
      await api.patch(
        `/admin/banners/${b.id}`,
        { isActive: !b.isActive },
        { headers: getAdminHeaders() } as any,
      );
      toast.success(b.isActive ? "Banner paused" : "Banner activated");
      await Promise.all([fetchBanners(), fetchStats()]);
    } catch (err: any) {
      handleAdminApiError(err, "Failed to toggle banner status.");
    }
  };

  const handleDeleteBanner = async (b: AdminBannerRow) => {
    try {
      await api.delete(`/admin/banners/${b.id}`, {
        headers: getAdminHeaders(),
      } as any);
      toast.success(`Deleted banner "${b.title}"`);
      if (editingBannerId === b.id) resetBannerForm();
      await Promise.all([fetchBanners(), fetchStats()]);
    } catch (err: any) {
      handleAdminApiError(err, "Failed to delete banner.");
    }
  };

  const parseEmailList = (raw: string) =>
    raw
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@"));

  const addExceptionEmailsFromInput = () => {
    const parsed = parseEmailList(exceptionInput);
    if (parsed.length === 0) return;
    setExceptionEmails((prev) => Array.from(new Set([...prev, ...parsed])));
    setExceptionInput("");
    setPreviewResult(null);
  };

  const toggleExceptionEmail = (email: string) => {
    const normalized = email.trim().toLowerCase();
    setExceptionEmails((prev) =>
      prev.includes(normalized)
        ? prev.filter((e) => e !== normalized)
        : [...prev, normalized],
    );
    setPreviewResult(null);
  };

  const buildBroadcastPayload = () => {
    const pendingTyped = parseEmailList(exceptionInput);
    const mergedExceptions = Array.from(
      new Set([...exceptionEmails, ...pendingTyped]),
    );
    const includeEmails = parseEmailList(includeEmailsText);
    return {
      title: fcmTitle.trim(),
      body: fcmBody.trim(),
      imageUrl: fcmImageUrl.trim() || undefined,
      route: fcmRoute.trim() || undefined,
      targetCondition: fcmTargetCondition,
      includeEmails:
        fcmTargetCondition === "custom_list" ? includeEmails : undefined,
      excludeEmails: mergedExceptions,
    };
  };

  const handlePreviewBroadcast = async () => {
    setPreviewingFcm(true);
    try {
      const payload = buildBroadcastPayload();
      const res = await api.post("/admin/broadcast/preview", payload, {
        headers: getAdminHeaders(),
      } as any);
      setPreviewResult(res.data);
      toast.success(
        `Verified ${res.data?.targetTokenCount || 0} device(s), ${res.data?.excludedUsersCount || 0} exception(s) skipped`,
      );
    } catch (err: any) {
      handleAdminApiError(err, "Failed to preview broadcast recipients.");
    } finally {
      setPreviewingFcm(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fcmTitle.trim() || !fcmBody.trim()) {
      toast.error("Title and message body are required.");
      return;
    }
    setSendingFcm(true);
    try {
      const payload = buildBroadcastPayload();
      const res = await api.post("/admin/broadcast", payload, {
        headers: getAdminHeaders(),
      } as any);
      const purgedCount = Number(res.data?.purgedTokensCount || 0);
      const liveTargetTokens =
        res.data?.updatedTargetTokenCount ?? res.data?.targetTokenCount ?? 0;
      const livePushUsers =
        res.data?.updatedPushReadyUsersCount ?? res.data?.pushReadyUsersCount ?? 0;
      triggerDynamicHUD({
        type: "success",
        title: "Broadcast Dispatched",
        subtitle: `${res.data?.successCount || 0}/${res.data?.targetTokenCount || 0} devices • ${purgedCount > 0 ? `${purgedCount} dead unlinked` : `${res.data?.excludedUsersCount || 0} skipped`}`,
        durationMs: 4200,
      });
      toast.success(
        `Delivered to ${res.data?.successCount || 0}/${res.data?.targetTokenCount || 0} devices${
          purgedCount > 0 ? ` (${purgedCount} unsuccessful FCM token${purgedCount > 1 ? "s" : ""} unlinked)` : ""
        }.`,
      );
      setPreviewResult({
        totalMatchedUsers: res.data?.totalMatchedUsers || 0,
        excludedUsersCount: res.data?.excludedUsersCount || 0,
        excludedUsers: res.data?.excludedUsers || [],
        eligibleUsersCount: res.data?.eligibleUsersCount || 0,
        pushReadyUsersCount: livePushUsers,
        targetTokenCount: liveTargetTokens,
        sampleRecipients: res.data?.sampleRecipients || [],
        resolvedTitle: res.data?.resolvedTitle || resolveEmojis(fcmTitle.trim()) || null,
        resolvedBody: res.data?.resolvedBody || resolveEmojis(fcmBody.trim()) || null,
        resolvedImageUrl: res.data?.resolvedImageUrl || null,
        resolvedRoute: res.data?.resolvedRoute || null,
      });
      // Immediately re-sync updated live FCM counts from DB after any token unlinks
      Promise.all([fetchStats(), fetchUsers(userSearch)]).catch(() => {});
    } catch (err: any) {
      handleAdminApiError(err, "Failed to dispatch FCM broadcast.");
    } finally {
      setSendingFcm(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTargetUser) return;
    setDeletingUser(true);
    try {
      await api.delete(`/admin/users/${deleteTargetUser.id}`, {
        headers: getAdminHeaders(),
        data: {
          reason: deleteReason,
          note: deleteNote.trim() || undefined,
        },
      } as any);
      triggerDynamicHUD({
        type: "success",
        title: "Account Terminated",
        subtitle: `${deleteTargetUser.email} purged from database`,
        durationMs: 3800,
      });
      toast.success(
        `Deleted ${deleteTargetUser.email} and sent ${
          deleteReason === "inactivity" ? "inactivity" : "admin"
        } termination email.`,
      );
      setUsers((prev) => prev.filter((item) => item.id !== deleteTargetUser.id));
      setDeleteTargetUser(null);
      setDeleteNote("");
      Promise.all([fetchStats(), fetchUsers(userSearch)]).catch(() => {});
    } catch (err: any) {
      handleAdminApiError(err, "Failed to terminate user account.");
    } finally {
      setDeletingUser(false);
    }
  };

  const handleSendDemoTerminationMails = async () => {
    setSendingDemoMails(true);
    try {
      const res = await api.post(
        "/admin/users/demo-termination-emails",
        { email: user?.email },
        { headers: getAdminHeaders() } as any,
      );
      toast.success(
        `Demo inactivity & admin termination emails sent to ${res.data?.targetEmail || user?.email}.`,
      );
    } catch (err: any) {
      handleAdminApiError(err, "Failed to send demo termination emails.");
    } finally {
      setSendingDemoMails(false);
    }
  };

  const handleImportDriveImage = async (
    target?: "banner" | "fcm",
    rawOverride?: string,
  ) => {
    const raw = (rawOverride ?? driveImportInput).trim();
    if (!raw) {
      toast.error("Paste any Google Drive share link or File ID first.");
      return;
    }
    setImportingDrive(true);
    try {
      const res = await api.post(
        "/admin/media/google-drive",
        {
          url: raw,
          name: driveImportLabel.trim() || undefined,
        },
        { headers: getAdminHeaders() } as any,
      );
      const hosted = res.data?.hostedUrl || res.data?.mediaPath;
      const bannerVal = res.data?.mediaPath || hosted;
      if (target === "banner") {
        setBannerImageUrl(bannerVal);
        setBannerImageError(false);
        toast.success("Google Drive image imported & hosted permanently for Banner!");
      } else if (target === "fcm") {
        setFcmImageUrl(res.data?.hostedUrl || res.data?.directDriveUrl || hosted);
        setFcmImageError(false);
        setPreviewResult(null);
        toast.success("Google Drive image imported & hosted for FCM Broadcast!");
      } else {
        setDriveImportInput("");
        setDriveImportLabel("");
        toast.success("Google Drive image saved to Media Vault!");
      }
      await fetchMedia();
    } catch (err: any) {
      handleAdminApiError(err, "Failed to import Google Drive image.");
    } finally {
      setImportingDrive(false);
    }
  };

  const handleUploadImageFile = async (
    file: File | undefined,
    target?: "banner" | "fcm",
  ) => {
    if (!file) return;
    setUploadingMedia(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("name", file.name);
      const res = await api.post("/admin/media/upload", fd, {
        headers: {
          ...getAdminHeaders(),
          "Content-Type": "multipart/form-data",
        },
      } as any);
      if (target === "banner") {
        setBannerImageUrl(res.data?.mediaPath || res.data?.hostedUrl || "");
        setBannerImageError(false);
        toast.success("Image uploaded & attached to Banner!");
      } else if (target === "fcm") {
        setFcmImageUrl(res.data?.hostedUrl || res.data?.mediaPath || "");
        setFcmImageError(false);
        setPreviewResult(null);
        toast.success("Image uploaded & attached to FCM Broadcast!");
      } else {
        toast.success("Image saved to Media Vault!");
      }
      await fetchMedia();
    } catch (err: any) {
      handleAdminApiError(err, "Failed to upload image.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleDeleteMedia = async (id: string) => {
    try {
      await api.delete(`/admin/media/${id}`, {
        headers: getAdminHeaders(),
      } as any);
      setMediaItems((prev) => prev.filter((m) => m.id !== id));
      toast.success("Removed media from vault.");
    } catch (err: any) {
      handleAdminApiError(err, "Failed to remove media.");
    }
  };

  return (
    <>
      <VolumetricRays />
      <div className="p-4 md:p-8 max-w-4xl mx-auto w-full pb-36 md:pb-10 space-y-6 animate-in fade-in duration-200">
        {/* Settings-Aligned Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/settings")}
              aria-label="Back to Settings"
              className="p-2 rounded-xl bg-card border border-border/70 text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0 shadow-xs"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-2xl md:text-3xl font-extrabold text-foreground tracking-tight truncate">
                Admin Console
              </h1>
              <p className="text-xs text-muted-foreground font-medium break-words">
                {user?.email}
                {isVerified && sessionLoginTimeLabel
                  ? ` • Logged in ${sessionLoginTimeLabel}`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isVerified && expiresAt && (
              <span
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-mono font-bold border shadow-xs tabular-nums ${
                  sessionRemainingSec <= 120
                    ? "bg-card text-rose-600 dark:bg-rose-500/12 dark:text-rose-300 border-rose-500/45 dark:border-rose-500/30 animate-pulse"
                    : sessionRemainingSec <= 900
                      ? "bg-card text-amber-700 dark:bg-amber-500/12 dark:text-amber-300 border-amber-500/45 dark:border-amber-500/30"
                      : "bg-card text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300 border-emerald-600/35 dark:border-emerald-500/25"
                }`}
                title={`2h Admin Session${sessionLoginTimeLabel ? ` • Logged in ${sessionLoginTimeLabel}` : ""}${sessionExpiryTimeLabel ? ` • Expires ${sessionExpiryTimeLabel}` : ""}`}
              >
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{formatSessionRemaining(sessionRemainingSec)} left</span>
              </span>
            )}
            {isUsingCachedView && (
              <span
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-card text-amber-700 dark:bg-amber-500/10 dark:text-amber-300 border border-amber-500/45 dark:border-amber-500/30 shadow-xs"
                title={cachedAtMs ? `Showing cached snapshot from ${new Date(cachedAtMs).toLocaleTimeString()}` : "Offline cached view"}
              >
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
                <span>Cached View</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                fetchStats();
                fetchUsers(userSearch);
                fetchBanners();
                fetchMedia();
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-card hover:bg-muted text-foreground border border-border/70 flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            {isVerified ? (
              <button
                type="button"
                onClick={async () => {
                  await exitAdminMode();
                  toast.success("Switched to Student Mode");
                  navigate("/settings");
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-card hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Student Mode</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsOtpModalOpen(true)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:brightness-95 cursor-pointer transition shadow-xs"
              >
                Verify OTP
              </button>
            )}
          </div>
        </div>

        {!isVerified ? (
          <div className="bg-card border border-border/70 rounded-2xl p-8 text-center space-y-3 shadow-md">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-extrabold text-foreground">
              Verification Required
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">
              Verify your 6-digit OTP code sent to{" "}
              <span className="font-mono font-semibold text-foreground">
                {user?.email}
              </span>
              .
            </p>
            <button
              type="button"
              onClick={() => setIsOtpModalOpen(true)}
              className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-primary text-primary-foreground hover:brightness-95 cursor-pointer transition"
            >
              Verify with Email OTP
            </button>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-card border border-border/70 shadow-md">
              {[
                { id: "overview" as const, label: "Users & Stats", icon: Users },
                { id: "banners" as const, label: "App Banners", icon: Sparkles },
                { id: "broadcast" as const, label: "FCM Broadcast", icon: Megaphone },
                { id: "media" as const, label: "Drive & Media", icon: ImageIcon },
              ].map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      active
                        ? "bg-primary text-primary-foreground font-bold shadow-sm shadow-primary/20"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: USERS & TELEMETRY */}
            {activeTab === "overview" && (
              <div className="space-y-6">
                {loadingStats && !stats ? (
                  <div className="bg-card border border-border/70 rounded-2xl p-8 shadow-md text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span>Loading statistics...</span>
                  </div>
                ) : (
                  stats && (
                    <>
                      <div className="space-y-2.5">
                        <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
                          Overview
                        </h2>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-border/50 border border-border/70 rounded-2xl shadow-md overflow-hidden">
                          {[
                            { label: "Users", value: stats.totalUsers, sub: `${stats.googleUsers} Google` },
                            { label: "Active 24h", value: stats.activeUsers24h, sub: `${stats.activeUsers7d} in 7d` },
                            { label: "Push Ready", value: stats.usersWithPushEnabled, sub: `${stats.activeFcmDevices} devices` },
                            { label: "Live Banners", value: stats.activeBannersCount, sub: `${banners.length} total` },
                            { label: "Classrooms", value: stats.totalClassrooms, sub: `${stats.totalSemesters} sems` },
                            { label: "Logs", value: stats.totalAttendanceLogs, sub: `${stats.usersWithPassword} w/ pass` },
                          ].map((kpi) => (
                            <div key={kpi.label} className="p-4 space-y-0.5 bg-card">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
                                {kpi.label}
                              </span>
                              <div className="text-2xl font-extrabold text-foreground tracking-tight tabular-nums">
                                {kpi.value.toLocaleString()}
                              </div>
                              <span className="text-xs text-muted-foreground block truncate">
                                {kpi.sub}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-2.5">
                          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1 flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5" />
                            <span>Client Versions</span>
                          </h2>
                          <div className="bg-card border border-border/70 rounded-2xl shadow-md p-4 divide-y divide-border/50">
                            {stats.versionBreakdown.map((v) => (
                              <div
                                key={v.version}
                                className="flex items-center justify-between text-xs py-2.5 first:pt-0 last:pb-0"
                              >
                                <span className="font-mono font-semibold text-foreground">
                                  {v.version}
                                </span>
                                <span className="font-mono font-bold text-primary">
                                  {v.sessions} {v.sessions === 1 ? "session" : "sessions"}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1 flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5" />
                            <span>Departments</span>
                          </h2>
                          <div className="bg-card border border-border/70 rounded-2xl shadow-md p-4 divide-y divide-border/50">
                            {stats.topDepartments.length === 0 ? (
                              <p className="text-xs text-muted-foreground py-2">
                                No department entries recorded.
                              </p>
                            ) : (
                              stats.topDepartments.map((d) => (
                                <div
                                  key={d.department}
                                  className="flex items-center justify-between text-xs py-2.5 first:pt-0 last:pb-0"
                                >
                                  <span className="font-semibold text-foreground truncate pr-2">
                                    {d.department}
                                  </span>
                                  <span className="font-mono font-bold text-foreground">
                                    {d.count}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </>
                  )
                )}

                {/* User Directory */}
                <div className="space-y-2.5">
                  <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
                    User Directory
                  </h2>
                  <div className="bg-card border border-border/70 rounded-2xl shadow-md overflow-hidden">
                    <div className="p-4 border-b border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-foreground">
                          Registered Accounts
                        </span>
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                          {filteredAndSortedUsers.length}/{users.length}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative flex-1 sm:w-56">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <input
                            type="text"
                            value={userSearch}
                            onChange={(e) => setUserSearch(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") fetchUsers(userSearch);
                            }}
                            aria-label="Filter accounts"
                            className="w-full pl-8 pr-3 py-2 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsFilterOpen((prev) => !prev)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition border ${
                            isFilterOpen || activeFilterCount > 0
                              ? "bg-primary text-primary-foreground border-primary/80 hover:brightness-95"
                              : "bg-muted/60 hover:bg-muted text-foreground border-border/70"
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>
                            Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => fetchUsers(userSearch)}
                          disabled={loadingUsers}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-muted/60 hover:bg-muted text-foreground border border-border/70 cursor-pointer transition disabled:opacity-50"
                          title="Reload registered accounts from server"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? "animate-spin" : ""}`} />
                        </button>
                        <button
                          type="button"
                          onClick={handleSendDemoTerminationMails}
                          disabled={sendingDemoMails}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-muted/60 hover:bg-muted text-foreground border border-border/70 cursor-pointer transition disabled:opacity-50"
                          title="Send sample session inactivity, account inactivity, and admin termination emails to your root admin inbox"
                        >
                          {sendingDemoMails ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Mail className="w-3.5 h-3.5" />
                          )}
                          Demo Mails
                        </button>
                      </div>
                    </div>

                    {isFilterOpen && (
                      <div className="p-4 bg-muted/25 border-b border-border/60 space-y-3.5 text-xs">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-bold block">
                              Filter Checkboxes
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {[
                                {
                                  key: "hasFcm" as const,
                                  label: "Active FCM Push Ready",
                                },
                                {
                                  key: "multiDevice" as const,
                                  label: "Multiple Devices (2+)",
                                },
                                {
                                  key: "noDevices" as const,
                                  label: "No Active Devices (0)",
                                },
                                {
                                  key: "inactive30d" as const,
                                  label: "Inactive 30+ Days",
                                },
                                {
                                  key: "excludedOnly" as const,
                                  label: "Excluded from FCM",
                                },
                              ].map((opt) => (
                                <label
                                  key={opt.key}
                                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition ${
                                    userFilters[opt.key]
                                      ? "bg-primary/10 border-primary/40 text-foreground font-semibold"
                                      : "bg-card/80 border-border/60 text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={userFilters[opt.key]}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setUserFilters((prev) => ({
                                        ...prev,
                                        [opt.key]: checked,
                                        ...(opt.key === "multiDevice" && checked
                                          ? { noDevices: false }
                                          : {}),
                                        ...(opt.key === "noDevices" && checked
                                          ? { multiDevice: false, hasFcm: false }
                                          : {}),
                                      }));
                                    }}
                                    className="w-3.5 h-3.5 accent-emerald-500 rounded cursor-pointer shrink-0"
                                  />
                                  <span className="text-xs leading-tight">{opt.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-bold block">
                              Sort Order
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {[
                                {
                                  id: "last_active_desc" as const,
                                  label: "Last Active (Newest)",
                                },
                                {
                                  id: "last_active_asc" as const,
                                  label: "Most Inactive First",
                                },
                                {
                                  id: "devices_desc" as const,
                                  label: "Most Devices First",
                                },
                                {
                                  id: "fcm_desc" as const,
                                  label: "Most FCM Tokens First",
                                },
                                {
                                  id: "newest" as const,
                                  label: "Newest Registered",
                                },
                                {
                                  id: "name_asc" as const,
                                  label: "Name (A → Z)",
                                },
                              ].map((s) => (
                                <label
                                  key={s.id}
                                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer transition ${
                                    userSortBy === s.id
                                      ? "bg-primary/10 border-primary/40 text-foreground font-semibold"
                                      : "bg-card/80 border-border/60 text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={userSortBy === s.id}
                                    onChange={() => setUserSortBy(s.id)}
                                    className="w-3.5 h-3.5 accent-emerald-500 rounded cursor-pointer shrink-0"
                                  />
                                  <span className="text-xs leading-tight">{s.label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/40">
                          <span className="text-[11px] text-muted-foreground">
                            Showing <strong className="text-foreground">{filteredAndSortedUsers.length}</strong> of {users.length} accounts
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setUserFilters({
                                  hasFcm: false,
                                  multiDevice: false,
                                  noDevices: false,
                                  inactive30d: false,
                                  excludedOnly: false,
                                });
                                setUserSortBy("last_active_desc");
                                setUserSearch("");
                              }}
                              className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-muted hover:bg-muted/80 text-foreground cursor-pointer transition"
                            >
                              Reset Filters
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsFilterOpen(false)}
                              className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-primary text-primary-foreground cursor-pointer hover:brightness-95 transition"
                            >
                              Done
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="divide-y divide-border/50 max-h-[34rem] overflow-y-auto">
                      {filteredAndSortedUsers.length === 0 ? (
                        <div className="p-8 text-center text-xs text-muted-foreground">
                          No registered accounts match your selected filters or search query.
                        </div>
                      ) : (
                        filteredAndSortedUsers.map((u) => {
                          const isExcluded = exceptionEmails.includes(u.email.toLowerCase());
                          const devices = u.devices || [];
                          return (
                            <div
                              key={u.id}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 text-xs hover:bg-muted/25 transition-colors"
                            >
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-foreground break-words">
                                    {u.name}
                                  </span>
                                  {u.isRootAdmin && (
                                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold">
                                      ADMIN
                                    </span>
                                  )}
                                  {u.rollNumber && (
                                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                      {u.rollNumber}
                                    </span>
                                  )}
                                  {u.activePushDevices > 0 && (
                                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-bold">
                                      {u.activePushDevices} FCM
                                    </span>
                                  )}
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted/70 text-muted-foreground">
                                    {u.activeSessionsCount ?? devices.length} device{(u.activeSessionsCount ?? devices.length) === 1 ? "" : "s"}
                                  </span>
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                                    Auto-term: {formatInactivityShort(u.autoTerminateMonths)}
                                  </span>
                                  <span
                                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                                      u.hasTakenAppTour
                                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
                                        : "bg-muted text-muted-foreground border-border/60"
                                    }`}
                                  >
                                    {u.hasTakenAppTour ? "Tour Done" : "Tour Pending"}
                                  </span>
                                </div>
                                <div className="text-muted-foreground break-words">
                                  {u.email}
                                  {u.department ? ` • ${u.department}` : ""}
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                  <Clock className="w-3 h-3 text-primary/80 shrink-0" />
                                  <span className="break-words">
                                    Last active:{" "}
                                    <strong className="text-foreground/90 font-medium">
                                      {formatLastActiveSummary(u.lastActiveAt)}
                                    </strong>
                                  </span>
                                </div>
                                {devices.length > 0 && (
                                  <div className="flex flex-col sm:flex-row sm:flex-wrap gap-1.5 pt-0.5 w-full">
                                    {devices.map((dev, idx) => (
                                      <span
                                        key={dev.id || idx}
                                        className="inline-flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-muted/50 border border-border/60 text-[10.5px] leading-snug text-foreground/90 w-full sm:w-auto max-w-full"
                                      >
                                        <span className="mt-0.5 shrink-0">{renderDeviceIcon(dev)}</span>
                                        <span className="min-w-0 flex-1 break-words">
                                          <span className="font-medium text-foreground">
                                            {dev.name}
                                          </span>
                                          {dev.location && (
                                            <span className="text-muted-foreground">
                                              {" "}• {dev.location}
                                            </span>
                                          )}
                                        </span>
                                        {dev.hasFcm && (
                                          <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-bold shrink-0 self-center">
                                            FCM
                                          </span>
                                        )}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0 sm:pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => toggleExceptionEmail(u.email)}
                                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold shrink-0 cursor-pointer border transition ${
                                    isExcluded
                                      ? "bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35"
                                      : "bg-muted/50 hover:bg-muted text-foreground border-border/60"
                                  }`}
                                >
                                  {isExcluded ? "Excluded" : "Exclude from FCM"}
                                </button>
                                {!u.isRootAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeleteTargetUser(u);
                                      setDeleteReason("inactivity");
                                      setDeleteNote("");
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-semibold shrink-0 cursor-pointer border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 transition"
                                    aria-label={`Delete ${u.email}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: APP BANNERS */}
            {activeTab === "banners" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <div className="space-y-2.5">
                  <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
                    {editingBannerId ? "Edit Pop-Up Banner" : "Banner Composer"}
                  </h2>
                  <form
                    onSubmit={handleSaveBanner}
                    className="bg-card border border-border/70 rounded-2xl p-4 sm:p-5 space-y-4 shadow-md"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-xl bg-primary/10 text-primary">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <span className="text-sm font-bold text-foreground">
                          {editingBannerId ? "Modify Banner" : "New App Banner"}
                        </span>
                      </div>
                      {editingBannerId && (
                        <button
                          type="button"
                          onClick={resetBannerForm}
                          className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5 sm:col-span-2">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-foreground">
                            Title *
                          </span>
                          <input
                            type="text"
                            required
                            value={bannerTitle}
                            onChange={(e) => setBannerTitle(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                          />
                        </label>
                        <div className="flex flex-wrap items-center gap-1">
                          {QUICK_ADMIN_EMOJIS.map((em) => (
                            <button
                              key={`bt-${em}`}
                              type="button"
                              onClick={() => setBannerTitle((prev) => `${prev}${em}`)}
                              className="w-7 h-7 rounded-lg bg-muted/40 hover:bg-muted border border-border/50 text-sm flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                              title={`Append ${em}`}
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                        {bannerTitle && resolveEmojis(bannerTitle) !== bannerTitle && (
                          <div className="text-xs text-primary font-semibold px-1">
                            Resolved: {resolveEmojis(bannerTitle)}
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5 sm:col-span-2">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-foreground">
                            Subtitle
                          </span>
                          <textarea
                            rows={2}
                            value={bannerSubtitle}
                            onChange={(e) => setBannerSubtitle(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                          />
                        </label>
                        {bannerSubtitle && resolveEmojis(bannerSubtitle) !== bannerSubtitle && (
                          <div className="text-xs text-primary font-semibold px-1">
                            Resolved: {resolveEmojis(bannerSubtitle)}
                          </div>
                        )}
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground">
                          Badge
                        </span>
                        <input
                          type="text"
                          value={bannerBadge}
                          onChange={(e) => setBannerBadge(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                        {bannerBadge && resolveEmojis(bannerBadge) !== bannerBadge && (
                          <span className="text-[11px] text-primary font-semibold block px-0.5">
                            Resolved: {resolveEmojis(bannerBadge)}
                          </span>
                        )}
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground">
                          Animation Style
                        </span>
                        <select
                          value={bannerAnim}
                          onChange={(e) => setBannerAnim(e.target.value as any)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        >
                          <option value="dimensional_rift">Dimensional Rift</option>
                          <option value="spotlight_card">Spotlight Card</option>
                          <option value="celebration">Celebration</option>
                        </select>
                      </label>
                    </div>

                    {/* Image URL + Preview */}
                    <div className="space-y-2">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-primary" />
                          <span>Image URL or Google Drive Link</span>
                        </span>
                        <input
                          type="text"
                          value={bannerImageUrl}
                          onChange={(e) => {
                            setBannerImageUrl(e.target.value);
                            setBannerImageError(false);
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={importingDrive || !bannerImageUrl.trim()}
                          onClick={() => handleImportDriveImage("banner", bannerImageUrl)}
                          className="px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-muted/60 hover:bg-muted border border-border/60 text-foreground disabled:opacity-50 cursor-pointer flex items-center gap-1.5 transition"
                        >
                          {importingDrive && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>Import Drive Link</span>
                        </button>
                        <label className="px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-muted/60 hover:bg-muted border border-border/60 text-foreground cursor-pointer flex items-center gap-1.5 transition">
                          {uploadingMedia ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                          <span>Upload Image</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              handleUploadImageFile(file, "banner");
                            }}
                          />
                        </label>
                      </div>
                      {normalizedBannerPreviewUrl && (
                        <div className="rounded-xl border border-border/70 overflow-hidden bg-muted/30">
                          {!bannerImageError ? (
                            <img
                              src={normalizedBannerPreviewUrl}
                              alt="Banner preview"
                              referrerPolicy="no-referrer"
                              onError={() => setBannerImageError(true)}
                              className="w-full h-36 object-cover"
                            />
                          ) : (
                            <div className="p-3 text-xs text-rose-500">
                              Failed to load image preview. Verify link permissions.
                            </div>
                          )}
                          <div className="px-3 py-1.5 text-[10px] font-mono text-muted-foreground truncate border-t border-border/50">
                            {normalizedBannerPreviewUrl}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Route & CTA */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-foreground">
                            Button Label
                          </span>
                          <input
                            type="text"
                            value={bannerCtaLabel}
                            onChange={(e) => setBannerCtaLabel(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-foreground flex items-center gap-1">
                            <RouteIcon className="w-3.5 h-3.5 text-primary" />
                            <span>Target Route</span>
                          </span>
                          <input
                            type="text"
                            value={bannerCtaRoute}
                            onChange={(e) => setBannerCtaRoute(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ROUTE_PRESETS.map((r) => (
                          <button
                            key={r.value}
                            type="button"
                            onClick={() => setBannerCtaRoute(r.value)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border transition ${
                              bannerCtaRoute === r.value
                                ? "bg-primary/15 border-primary/40 text-primary"
                                : "bg-muted/40 border-border/60 text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Accent, Expiry & Behavior */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground">
                          Duration
                        </span>
                        <select
                          value={bannerExpiryDays}
                          onChange={(e) => setBannerExpiryDays(e.target.value)}
                          className="w-full px-3 py-2.5 rounded-xl bg-card border border-border/70 text-xs text-foreground"
                        >
                          {editingBannerId && editingBannerEndsAt && (
                            <option value="keep">
                              Keep current ({new Date(editingBannerEndsAt).toLocaleDateString()})
                            </option>
                          )}
                          <option value="1">24 Hours</option>
                          <option value="3">3 Days</option>
                          <option value="7">7 Days</option>
                          <option value="14">14 Days</option>
                          <option value="30">30 Days</option>
                          <option value="none">No Expiry</option>
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground">
                          Priority
                        </span>
                        <input
                          type="number"
                          value={bannerPriority}
                          onChange={(e) => setBannerPriority(Number(e.target.value))}
                          className="w-full px-3 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs font-mono text-foreground"
                        />
                      </label>

                      <div className="space-y-1 col-span-2 sm:col-span-1">
                        <span className="text-xs font-semibold text-foreground block">
                          Accent
                        </span>
                        <div className="flex items-center gap-1.5 pt-2">
                          {ACCENT_PRESETS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setBannerAccent(c)}
                              className={`w-5 h-5 rounded-full cursor-pointer border-2 transition-transform ${
                                bannerAccent === c
                                  ? "border-foreground scale-110"
                                  : "border-transparent"
                              }`}
                              style={{ backgroundColor: c }}
                              aria-label={`Color ${c}`}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-xs text-foreground pt-1">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bannerShowOnce}
                          onChange={(e) => setBannerShowOnce(e.target.checked)}
                        />
                        <span>Show once per user</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={bannerActive}
                          onChange={(e) => setBannerActive(e.target.checked)}
                        />
                        <span>Publish immediately</span>
                      </label>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          window.dispatchEvent(
                            new CustomEvent("attendx-preview-banner", {
                              detail: {
                                id: `preview-composer-${Date.now()}`,
                                title: resolveEmojis(bannerTitle.trim()) || "Banner Preview 🎉",
                                subtitle: bannerSubtitle.trim()
                                  ? resolveEmojis(bannerSubtitle.trim())
                                  : null,
                                badge: bannerBadge.trim()
                                  ? resolveEmojis(bannerBadge.trim())
                                  : null,
                                imageUrl: bannerImageUrl.trim() || null,
                                ctaLabel: resolveEmojis(bannerCtaLabel.trim()) || "Explore",
                                ctaRoute: bannerCtaRoute.trim() || null,
                                animationType: bannerAnim,
                                accentColor: bannerAccent || "#6ee755",
                                showOnce: false,
                              },
                            }),
                          );
                        }}
                        className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-muted/60 hover:bg-muted text-foreground border border-border/70 flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <Eye className="w-4 h-4" />
                        <span>Preview Animation</span>
                      </button>
                      <button
                        type="submit"
                        disabled={savingBanner}
                        className="flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-primary hover:brightness-95 text-primary-foreground cursor-pointer flex items-center justify-center gap-2 transition shadow-sm shadow-primary/20"
                      >
                        {savingBanner ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Plus className="w-4 h-4" />
                        )}
                        <span>
                          {editingBannerId ? "Save Banner" : "Publish Banner"}
                        </span>
                      </button>
                    </div>
                  </form>
                </div>

                {/* Existing Banners */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                      Published Banners ({banners.length})
                    </h2>
                    {loadingBanners && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />}
                  </div>
                  <div className="bg-card border border-border/70 rounded-2xl shadow-md divide-y divide-border/50 max-h-[680px] overflow-y-auto">
                    {banners.length === 0 ? (
                      <p className="text-xs text-muted-foreground py-8 text-center">
                        No banners created yet.
                      </p>
                    ) : (
                      banners.map((b) => {
                        const expired =
                          b.endsAt && new Date(b.endsAt).getTime() < Date.now();
                        return (
                          <div key={b.id} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-full border ${
                                      expired
                                        ? "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30"
                                        : b.isActive
                                          ? "bg-primary/15 text-primary border-primary/30"
                                          : "bg-muted text-muted-foreground border-border/60"
                                    }`}
                                  >
                                    {expired ? "Expired" : b.isActive ? "Live" : "Paused"}
                                  </span>
                                  {b.badge && (
                                    <span className="text-[10px] font-mono text-muted-foreground">
                                      {resolveEmojis(b.badge)}
                                    </span>
                                  )}
                                  <span className="text-[10px] font-mono text-muted-foreground">
                                    • {b.seenCount ?? 0} views
                                  </span>
                                </div>
                                <h4 className="text-sm font-bold text-foreground mt-1 truncate">
                                  {resolveEmojis(b.title)}
                                </h4>
                                {b.subtitle && (
                                  <p className="text-xs text-muted-foreground line-clamp-2">
                                    {resolveEmojis(b.subtitle)}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground flex-wrap">
                              {b.ctaRoute && <span>Route: {b.ctaRoute}</span>}
                              <span>• {b.animationType}</span>
                              {b.endsAt && (
                                <span>
                                  • Ends {new Date(b.endsAt).toLocaleDateString()}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => {
                                  window.dispatchEvent(
                                    new CustomEvent("attendx-preview-banner", {
                                      detail: {
                                        ...b,
                                        id: `preview-saved-${b.id}`,
                                        showOnce: false,
                                      },
                                    }),
                                  );
                                }}
                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-muted/60 hover:bg-muted border border-border/60 text-foreground flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleBannerActive(b)}
                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-muted/60 hover:bg-muted border border-border/60 text-foreground flex items-center gap-1 cursor-pointer"
                              >
                                {b.isActive ? (
                                  <>
                                    <Pause className="w-3 h-3" />
                                    <span>Pause</span>
                                  </>
                                ) : (
                                  <>
                                    <Play className="w-3 h-3" />
                                    <span>Activate</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBannerId(b.id);
                                  setBannerTitle(b.title);
                                  setBannerSubtitle(b.subtitle || "");
                                  setBannerBadge(b.badge || "");
                                  setBannerImageUrl(b.imageUrl || "");
                                  setBannerImageError(false);
                                  setBannerCtaLabel(b.ctaLabel || "Explore");
                                  setBannerCtaRoute(b.ctaRoute || "");
                                  setBannerAnim((b.animationType as any) || "dimensional_rift");
                                  setBannerAccent(b.accentColor || "#6ee755");
                                  setBannerShowOnce(b.showOnce);
                                  setBannerActive(b.isActive);
                                  setBannerPriority(b.priority);
                                  setEditingBannerEndsAt(b.endsAt || null);
                                  setBannerExpiryDays(b.endsAt ? "keep" : "none");
                                }}
                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-muted/60 hover:bg-muted border border-border/60 text-foreground cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBanner(b)}
                                className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/25 flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: FCM BROADCAST */}
            {activeTab === "broadcast" && (
              <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
                <div className="lg:col-span-3 space-y-2.5">
                  <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
                    Broadcast Composer
                  </h2>
                  <form
                    onSubmit={handleSendBroadcast}
                    className="bg-card border border-border/70 rounded-2xl p-4 sm:p-5 space-y-4 shadow-md"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-xl bg-primary/10 text-primary">
                        <Bell className="w-4 h-4" />
                      </div>
                      <span className="text-sm font-bold text-foreground">
                        Push Notification
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground">
                          Title *
                        </span>
                        <input
                          type="text"
                          required
                          value={fcmTitle}
                          onChange={(e) => setFcmTitle(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-1">
                        {QUICK_ADMIN_EMOJIS.map((em) => (
                          <button
                            key={`ft-${em}`}
                            type="button"
                            onClick={() => setFcmTitle((prev) => `${prev}${em}`)}
                            className="w-7 h-7 rounded-lg bg-muted/40 hover:bg-muted border border-border/50 text-sm flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                            title={`Append ${em}`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                      {fcmTitle && resolveEmojis(fcmTitle) !== fcmTitle && (
                        <div className="text-xs text-primary font-semibold px-1">
                          Resolved: {resolveEmojis(fcmTitle)}
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground">
                          Message *
                        </span>
                        <textarea
                          rows={3}
                          required
                          value={fcmBody}
                          onChange={(e) => setFcmBody(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </label>
                      {fcmBody && resolveEmojis(fcmBody) !== fcmBody && (
                        <div className="text-xs text-primary font-semibold px-1">
                          Resolved: {resolveEmojis(fcmBody)}
                        </div>
                      )}
                    </div>

                    {/* Image URL + Preview */}
                    <div className="space-y-2">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-primary" />
                          <span>Image URL or Google Drive Link</span>
                        </span>
                        <input
                          type="text"
                          value={fcmImageUrl}
                          onChange={(e) => {
                            setFcmImageUrl(e.target.value);
                            setFcmImageError(false);
                            setPreviewResult(null);
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={importingDrive || !fcmImageUrl.trim()}
                          onClick={() => handleImportDriveImage("fcm", fcmImageUrl)}
                          className="px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-muted/60 hover:bg-muted border border-border/60 text-foreground disabled:opacity-50 cursor-pointer flex items-center gap-1.5 transition"
                        >
                          {importingDrive && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>Import Drive Link</span>
                        </button>
                        <label className="px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-muted/60 hover:bg-muted border border-border/60 text-foreground cursor-pointer flex items-center gap-1.5 transition">
                          {uploadingMedia ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                          <span>Upload Image</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              handleUploadImageFile(file, "fcm");
                            }}
                          />
                        </label>
                      </div>
                      {normalizedFcmPreviewUrl && (
                        <div className="rounded-xl border border-border/70 overflow-hidden bg-muted/30">
                          {!fcmImageError ? (
                            <img
                              src={normalizedFcmPreviewUrl}
                              alt="Push image preview"
                              referrerPolicy="no-referrer"
                              onError={() => setFcmImageError(true)}
                              className="w-full h-32 object-cover"
                            />
                          ) : (
                            <div className="p-3 text-xs text-rose-500">
                              Failed to load image preview.
                            </div>
                          )}
                          <div className="px-3 py-1.5 text-[10px] font-mono text-muted-foreground truncate border-t border-border/50">
                            {normalizedFcmPreviewUrl}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Routing */}
                    <div className="space-y-2">
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <RouteIcon className="w-3.5 h-3.5 text-primary" />
                          <span>Tap Route</span>
                        </span>
                        <input
                          type="text"
                          value={fcmRoute}
                          onChange={(e) => {
                            setFcmRoute(e.target.value);
                            setPreviewResult(null);
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {ROUTE_PRESETS.map((r) => (
                          <button
                            key={r.value}
                            type="button"
                            onClick={() => {
                              setFcmRoute(r.value);
                              setPreviewResult(null);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border transition ${
                              fcmRoute === r.value
                                ? "bg-primary/15 border-primary/40 text-primary"
                                : "bg-muted/40 border-border/60 text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Audience */}
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-foreground">
                        Audience
                      </span>
                      <select
                        value={fcmTargetCondition}
                        onChange={(e) => {
                          setFcmTargetCondition(e.target.value as any);
                          setPreviewResult(null);
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border/70 text-xs text-foreground"
                      >
                        <option value="all">All Users</option>
                        <option value="self_test">Self-Test (My Devices Only)</option>
                        <option value="missing_birthday">Users Missing Birthday</option>
                        <option value="missing_password">Users Missing Password</option>
                        <option value="custom_list">Specific Emails Only</option>
                      </select>
                    </label>

                    {fcmTargetCondition === "custom_list" && (
                      <label className="block space-y-1">
                        <span className="text-xs font-semibold text-foreground">
                          Target Emails
                        </span>
                        <textarea
                          rows={2}
                          value={includeEmailsText}
                          onChange={(e) => {
                            setIncludeEmailsText(e.target.value);
                            setPreviewResult(null);
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs font-mono text-foreground"
                        />
                      </label>
                    )}

                    {/* Exception Exclusions */}
                    <div className="space-y-2.5 rounded-xl p-3.5 bg-muted/30 border border-border/70">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                          Excluded Emails{exceptionEmails.length > 0 ? ` (${exceptionEmails.length})` : ""}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowExcludeChecklist((prev) => !prev)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border transition ${
                              showExcludeChecklist
                                ? "bg-primary text-primary-foreground border-primary/80"
                                : "bg-background/80 hover:bg-muted text-foreground border-border/70"
                            }`}
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>{showExcludeChecklist ? "Hide Checklist" : "Select from Checklist"}</span>
                          </button>
                          {exceptionEmails.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setExceptionEmails([]);
                                setPreviewResult(null);
                              }}
                              className="px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-600 dark:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 cursor-pointer transition"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="search"
                          name="fcm_exclude_manual"
                          autoComplete="off"
                          spellCheck={false}
                          value={exceptionInput}
                          onChange={(e) => setExceptionInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addExceptionEmailsFromInput();
                            }
                          }}
                          aria-label="Excluded email addresses"
                          className="flex-1 px-3 py-2 rounded-xl bg-background/80 border border-border/70 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                        <button
                          type="button"
                          onClick={addExceptionEmailsFromInput}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:brightness-95 cursor-pointer transition"
                        >
                          Add
                        </button>
                      </div>

                      {showExcludeChecklist && (
                        <div className="rounded-xl bg-card/90 border border-border/70 p-2.5 space-y-2">
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                              <input
                                type="search"
                                autoComplete="off"
                                value={excludeChecklistSearch}
                                onChange={(e) => setExcludeChecklistSearch(e.target.value)}
                                aria-label="Search checklist accounts"
                                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-muted/40 border border-border/60 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                              />
                            </div>
                          </div>
                          <div className="max-h-52 overflow-y-auto divide-y divide-border/40 pr-1">
                            {users
                              .filter((u) => {
                                const q = excludeChecklistSearch.trim().toLowerCase();
                                if (!q) return true;
                                return (
                                  u.name.toLowerCase().includes(q) ||
                                  u.email.toLowerCase().includes(q) ||
                                  (u.rollNumber || "").toLowerCase().includes(q)
                                );
                              })
                              .map((u) => {
                                const checked = exceptionEmails.includes(u.email.toLowerCase());
                                return (
                                  <label
                                    key={u.id}
                                    className={`flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer rounded-lg transition ${
                                      checked ? "bg-rose-500/10" : "hover:bg-muted/40"
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleExceptionEmail(u.email)}
                                        className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer shrink-0"
                                      />
                                      <div className="min-w-0 flex-1">
                                        <div className="text-xs font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                                          <span className="break-words">{u.name}</span>
                                          {u.activePushDevices > 0 && (
                                            <span className="font-mono text-[9px] px-1.5 py-0.2 rounded bg-primary/15 text-primary font-bold shrink-0">
                                              {u.activePushDevices} FCM
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] font-mono text-muted-foreground break-all">
                                          {u.email}
                                        </div>
                                      </div>
                                    </div>
                                    {checked && (
                                      <span className="text-[10px] font-bold text-rose-600 dark:text-rose-300 shrink-0">
                                        Excluded
                                      </span>
                                    )}
                                  </label>
                                );
                              })}
                          </div>
                        </div>
                      )}

                      {exceptionEmails.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {exceptionEmails.map((em) => (
                            <span
                              key={em}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-mono bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30"
                            >
                              <span>{em}</span>
                              <button
                                type="button"
                                onClick={() => toggleExceptionEmail(em)}
                                className="cursor-pointer hover:opacity-75"
                                aria-label={`Remove ${em}`}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={handlePreviewBroadcast}
                        disabled={previewingFcm}
                        className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-muted/60 hover:bg-muted text-foreground border border-border/70 flex items-center justify-center gap-2 cursor-pointer transition"
                      >
                        {previewingFcm ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                        <span>Check Recipients</span>
                      </button>
                      <button
                        type="submit"
                        disabled={sendingFcm}
                        className="flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-primary hover:brightness-95 text-primary-foreground cursor-pointer flex items-center justify-center gap-2 transition shadow-sm shadow-primary/20"
                      >
                        {sendingFcm ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>Dispatch Broadcast</span>
                      </button>
                    </div>
                  </form>
                </div>

                {/* Recipient & Route Inspector */}
                <div className="lg:col-span-2 space-y-2.5">
                  <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider px-1">
                    Recipient Inspector
                  </h2>
                  <div className="bg-card border border-border/70 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-md">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-primary" />
                      <span className="text-sm font-bold text-foreground">
                        Verification Summary
                      </span>
                    </div>
                    {!previewResult ? (
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Run Check Recipients to inspect matched users, exclusions, route, and resolved media URL.
                      </p>
                    ) : (
                      <div className="space-y-3 text-xs">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="rounded-xl p-3 bg-muted/40 border border-border/60">
                            <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                              Matched Users
                            </span>
                            <span className="text-lg font-extrabold text-foreground tabular-nums">
                              {previewResult.totalMatchedUsers}
                            </span>
                          </div>
                          <div className="rounded-xl p-3 bg-rose-500/10 border border-rose-500/25">
                            <span className="text-[10px] font-semibold uppercase text-rose-600 dark:text-rose-300 block">
                              Skipped
                            </span>
                            <span className="text-lg font-extrabold tabular-nums text-rose-600 dark:text-rose-300">
                              {previewResult.excludedUsersCount}
                            </span>
                          </div>
                          <div className="rounded-xl p-3 bg-muted/40 border border-border/60">
                            <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                              Push-Ready
                            </span>
                            <span className="text-lg font-extrabold text-foreground tabular-nums">
                              {previewResult.pushReadyUsersCount}
                            </span>
                          </div>
                          <div className="rounded-xl p-3 bg-primary/10 border border-primary/25">
                            <span className="text-[10px] font-semibold uppercase text-primary block">
                              Devices
                            </span>
                            <span className="text-lg font-extrabold tabular-nums text-primary">
                              {previewResult.targetTokenCount}
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl p-3 bg-muted/30 border border-border/60 space-y-1 font-mono text-[11px]">
                          {(previewResult.resolvedTitle || fcmTitle.trim()) && (
                            <div className="font-sans">
                              <span className="text-muted-foreground font-mono">Title: </span>
                              <span className="font-bold text-foreground">
                                {previewResult.resolvedTitle || resolveEmojis(fcmTitle.trim())}
                              </span>
                            </div>
                          )}
                          {(previewResult.resolvedBody || fcmBody.trim()) && (
                            <div className="font-sans line-clamp-2">
                              <span className="text-muted-foreground font-mono">Body: </span>
                              <span className="text-foreground">
                                {previewResult.resolvedBody || resolveEmojis(fcmBody.trim())}
                              </span>
                            </div>
                          )}
                          <div>
                            <span className="text-muted-foreground">Route: </span>
                            <span className="font-bold text-foreground">
                              {previewResult.resolvedRoute || "/today"}
                            </span>
                          </div>
                          <div className="truncate">
                            <span className="text-muted-foreground">Image: </span>
                            <span className="text-foreground">
                              {previewResult.resolvedImageUrl || "None"}
                            </span>
                          </div>
                        </div>

                        {previewResult.excludedUsers.length > 0 && (
                          <div className="space-y-1">
                            <span className="text-[10px] font-semibold uppercase text-rose-600 dark:text-rose-300">
                              Excluded Accounts
                            </span>
                            <div className="max-h-36 overflow-y-auto space-y-1">
                              {previewResult.excludedUsers.map((eu) => (
                                <div
                                  key={eu.id}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-[11px] flex justify-between gap-2"
                                >
                                  <span className="font-semibold text-foreground truncate">{eu.name}</span>
                                  <span className="font-mono text-muted-foreground truncate">{eu.email}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {previewResult.sampleRecipients.length > 0 && (
                          <div className="space-y-1">
                            <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                              Sample Recipients
                            </span>
                            <div className="max-h-36 overflow-y-auto space-y-1">
                              {previewResult.sampleRecipients.map((ru) => (
                                <div
                                  key={ru.id}
                                  className="px-2.5 py-1.5 rounded-lg bg-muted/40 border border-border/50 text-[11px] flex justify-between gap-2"
                                >
                                  <span className="font-semibold text-foreground truncate">{ru.name}</span>
                                  <span className="font-mono text-muted-foreground truncate">{ru.email}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: GOOGLE DRIVE & HOSTED MEDIA VAULT */}
            {activeTab === "media" && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-card border border-border/70 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-md">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-xl bg-primary/10 text-primary">
                        <ImageIcon className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-bold text-foreground">
                        Google Drive Import
                      </h3>
                    </div>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-foreground">
                        Drive URL or File ID *
                      </span>
                      <input
                        type="text"
                        value={driveImportInput}
                        onChange={(e) => setDriveImportInput(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-foreground">
                        Label
                      </span>
                      <input
                        type="text"
                        value={driveImportLabel}
                        onChange={(e) => setDriveImportLabel(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={importingDrive || !driveImportInput.trim()}
                      onClick={() => handleImportDriveImage()}
                      className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-primary hover:brightness-95 text-primary-foreground disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 transition shadow-sm shadow-primary/20"
                    >
                      {importingDrive && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Import Image</span>
                    </button>
                  </div>

                  <div className="bg-card border border-border/70 rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-md flex flex-col justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-xl bg-primary/10 text-primary">
                        <Upload className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-bold text-foreground">
                        Device / Phone Drive Upload
                      </h3>
                    </div>
                    <label className="w-full py-8 rounded-2xl border-2 border-dashed border-border hover:border-primary/60 bg-muted/20 hover:bg-muted/40 transition flex flex-col items-center justify-center gap-2 cursor-pointer text-center px-4">
                      {uploadingMedia ? (
                        <Loader2 className="w-6 h-6 animate-spin text-primary" />
                      ) : (
                        <Upload className="w-6 h-6 text-primary" />
                      )}
                      <span className="text-xs font-bold text-foreground">
                        {uploadingMedia ? "Uploading..." : "Select Image File"}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        PNG, JPEG, WEBP, GIF up to 5 MB
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          handleUploadImageFile(file);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                      Media Vault ({mediaItems.length})
                    </h2>
                    {loadingMedia && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />}
                  </div>
                  <div className="bg-card border border-border/70 rounded-2xl p-4 sm:p-5 shadow-md">
                    {mediaItems.length === 0 ? (
                      <p className="text-xs text-muted-foreground py-8 text-center">
                        No hosted images yet.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {mediaItems.map((m) => {
                          const previewSrc = normalizePreviewImageUrl(m.mediaPath);
                          return (
                            <div
                              key={m.id}
                              className="rounded-xl border border-border/70 overflow-hidden bg-muted/20 flex flex-col"
                            >
                              <div className="h-36 bg-muted/40 overflow-hidden">
                                <img
                                  src={previewSrc}
                                  alt={m.name}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                                <div>
                                  <p className="text-xs font-bold text-foreground truncate">
                                    {m.name}
                                  </p>
                                  <p className="text-[10px] font-mono text-muted-foreground">
                                    {Math.round(m.size / 1024)} KB • {m.mimeType}
                                  </p>
                                </div>
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBannerImageUrl(m.mediaPath);
                                      setBannerImageError(false);
                                      setActiveTab("banners");
                                      toast.success("Image selected for Banner");
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-primary/15 text-primary border border-primary/30 cursor-pointer"
                                  >
                                    Use in Banner
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFcmImageUrl(m.hostedUrl || m.mediaPath);
                                      setFcmImageError(false);
                                      setPreviewResult(null);
                                      setActiveTab("broadcast");
                                      toast.success("Image selected for FCM Broadcast");
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-muted hover:bg-muted/80 text-foreground border border-border/60 cursor-pointer"
                                  >
                                    Use in FCM
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMedia(m.id)}
                                    className="px-2 py-1 rounded-lg text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/25 cursor-pointer"
                                    aria-label={`Delete ${m.name}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {deleteTargetUser && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
            <div className="w-full max-w-md bg-card border border-border/80 rounded-2xl shadow-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      Terminate User Account
                    </h3>
                    <p className="text-xs text-muted-foreground break-words">
                      {deleteTargetUser.name} ({deleteTargetUser.email})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !deletingUser && setDeleteTargetUser(null)}
                  className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground cursor-pointer"
                  aria-label="Close termination modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="rounded-xl bg-muted/40 border border-border/60 p-3 text-xs space-y-1">
                <div>
                  <span className="text-muted-foreground">Last active:</span>{" "}
                  <strong className="text-foreground">
                    {formatLastActiveSummary(deleteTargetUser.lastActiveAt)}
                  </strong>
                </div>
                <div>
                  <span className="text-muted-foreground">User timeout setting:</span>{" "}
                  <strong className="text-foreground">
                    {formatInactivityShort(deleteTargetUser.autoTerminateMonths ?? 1)}
                  </strong>
                </div>
                <p className="text-[11px] text-rose-600 dark:text-rose-300 pt-1">
                  This permanently removes the user row and all linked semesters, subjects, attendance logs, linked sessions, classrooms, notes, and stored documents.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Email Notification Type
                </p>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteReason("inactivity")}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      deleteReason === "inactivity"
                        ? "border-amber-500/60 bg-amber-500/10"
                        : "border-border/60 bg-muted/20 hover:bg-muted/40"
                    }`}
                  >
                    <div className="text-xs font-bold text-foreground">
                      Inactivity Termination Mail ({formatInactivityShort(deleteTargetUser.autoTerminateMonths ?? 1)})
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Notifies them their account exceeded their inactivity choice and explains how to register again and change it in Profile.
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteReason("admin")}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      deleteReason === "admin"
                        ? "border-rose-500/60 bg-rose-500/10"
                        : "border-border/60 bg-muted/20 hover:bg-muted/40"
                    }`}
                  >
                    <div className="text-xs font-bold text-foreground">
                      Account Terminated by Admin Mail
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      Notifies them that an AttendX administrator permanently terminated the account.
                    </div>
                  </button>
                </div>
              </div>

              {deleteReason === "admin" && (
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Optional Note Included in Email
                  </span>
                  <input
                    type="text"
                    value={deleteNote}
                    onChange={(e) => setDeleteNote(e.target.value)}
                    placeholder="Reason for administrative removal"
                    className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/70 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deletingUser}
                  onClick={() => setDeleteTargetUser(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-muted/80 text-foreground cursor-pointer transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingUser}
                  onClick={handleConfirmDeleteUser}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer transition disabled:opacity-50"
                >
                  {deletingUser && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {deletingUser ? "Deleting..." : "Delete User & Send Mail"}
                </button>
              </div>
            </div>
          </div>
        )}

        <AdminModeOtpModal
          isOpen={isOtpModalOpen}
          adminEmail={user?.email || ""}
          onClose={() => setIsOtpModalOpen(false)}
          onUnlocked={() => {
            fetchStats();
            fetchUsers(userSearch);
            fetchBanners();
            fetchMedia();
          }}
        />
      </div>
    </>
  );
};

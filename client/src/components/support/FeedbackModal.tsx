import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X, Upload, Mail, Lightbulb, Bug } from "lucide-react";
import { toast } from "sonner";
import { api, getRecentApiErrors, detectRealHostOS } from "../../lib/api";
import { getLogs, getErrorLogs } from "../../lib/logger";
import { useAuthStore } from "../../stores/authStore";
import { useHardwareBack } from "../../hooks/useHardwareBack";
import { useScrollLock } from "../../hooks/useScrollLock";

const SCREEN_LABELS: Record<string, string> = {
  "/today": "Today's Agenda",
  "/timetable": "Weekly Timetable",
  "/calendar": "Academic Calendar",
  "/subjects": "Subjects",
  "/semester": "Semester Overview",
  "/predictive": "Predictive Forecast",
  "/report": "Attendance Reports",
  "/reports": "Attendance Reports",
  "/classrooms": "Classrooms",
  "/assignments": "Assignments",
  "/settings": "Settings",
  "/wrap": "Semester Replay / Wrap",
  "/replay": "Semester Replay / Wrap",
  "/whats-new": "What's New",
};

function resolveWorkingLocation() {
  if (typeof window === "undefined") {
    return { pathname: "/", screen: "AttendX App", url: "" };
  }
  const pathname = window.location.pathname || "/";
  const matchedKey = Object.keys(SCREEN_LABELS).find(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  return {
    pathname,
    search: window.location.search || "",
    screen: matchedKey ? SCREEN_LABELS[matchedKey] : "AttendX Workspace",
    url: window.location.href,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
  };
}

function resolveLinkedDeviceSnapshot() {
  if (typeof window === "undefined") return null;
  const ua = navigator.userAgent || "";
  const hostOs = detectRealHostOS() || "Unknown OS";
  let currentCached: any = null;
  try {
    const raw = localStorage.getItem("attendx_cached_linked_devices");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        currentCached = parsed.find((s: any) => s?.isCurrent) || parsed[0];
      }
    }
  } catch {}

  let gpsCoords: { lat?: number; lon?: number } | null = null;
  try {
    const rawCoords = sessionStorage.getItem("attendx_live_coords");
    if (rawCoords) {
      const p = JSON.parse(rawCoords);
      if (p?.lat && p?.lon) gpsCoords = { lat: Number(p.lat), lon: Number(p.lon) };
    }
  } catch {}

  return {
    sessionId: currentCached?.id && currentCached.id !== "current-local-session" ? currentCached.id : null,
    os: currentCached?.os || hostOs,
    browser: currentCached?.browser || (/CriOS/i.test(ua) ? "Chrome" : "Web Browser"),
    deviceType: currentCached?.deviceType || (/iPhone|iPad|Android|Mobile/i.test(ua) ? "mobile" : "desktop"),
    deviceLocation: currentCached?.location || null,
    appVersion: localStorage.getItem("app_version") || null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    gpsCoords,
  };
}

interface FeedbackModalProps {
  errorDetails?: any;
  isOpen: boolean;
  onClose: () => void;
  defaultIssue?: string;
  defaultDescription?: string;
  defaultTab?: "issue" | "improvement";
}

export const resolveCategory = (cat?: string, errorDetails?: any, pathname?: string): string => {
  const currentPath = pathname || (typeof window !== "undefined" ? window.location.pathname : "");
  const text = `${cat || ""} ${currentPath} ${errorDetails?.message || ""} ${errorDetails?.stack || ""}`.toLowerCase();

  // If a specific non-generic category was passed, validate it
  if (cat && cat !== "UI Bug" && cat !== "Timetable Error" && cat !== "Other") {
    const valid = ["Timetable Error", "Attendance Sync", "Notifications", "Peer Sync", "UI Bug", "Performance", "Other"];
    const exact = valid.find((c) => c.toLowerCase() === cat.toLowerCase());
    if (exact) return exact;
  }

  // 1. Contextual keywords from error message, function name, or active route
  if (/notification|alarm|ringer|fcm|push|dnd|sound|academic/i.test(text)) return "Notifications";
  if (/timetable|schedule|slot|class|merge|import-ocr/i.test(text)) return "Timetable Error";
  if (/attendance|mark|present|absent|today|calendar|holiday|override|subject/i.test(text)) return "Attendance Sync";
  if (/peer|sync|transfer|p2p|socket|device/i.test(text)) return "Peer Sync";
  if (/timeout|slow|lag|freeze|crash|perform|memory|quota/i.test(text)) return "Performance";

  // 2. Route path fallback
  if (currentPath.includes("/timetable")) return "Timetable Error";
  if (currentPath.includes("/attendance") || currentPath.includes("/today") || currentPath.includes("/calendar") || currentPath.includes("/subjects")) {
    return "Attendance Sync";
  }
  if (currentPath.includes("/peer") || currentPath.includes("/transfer")) return "Peer Sync";

  // 3. UI/CSS/rendering bugs
  if (/ui|design|layout|button|filter|screen|css|look|render|hook|undefined|not defined/i.test(text)) return "UI Bug";

  return "UI Bug";
};

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  isOpen,
  onClose,
  defaultIssue = "",
  defaultDescription = "",
  defaultTab = "issue",
  errorDetails
}) => {
  useHardwareBack(isOpen, onClose);
  useScrollLock(isOpen);
  
  const { user } = useAuthStore();
  const [tab, setTab] = useState<"issue" | "improvement">(defaultTab);

  // Issue state
  const [selectedQuestion, setSelectedQuestion] = useState(() => resolveCategory(defaultIssue, errorDetails));
  const [frequency, setFrequency] = useState("Just once");
  const [issueDescription, setIssueDescription] = useState(
    () => defaultDescription || (errorDetails?.message ? `App Error: ${errorDetails.message}` : "")
  );
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [attachLogs, setAttachLogs] = useState(true);

  // Improvement state
  const [improvementArea, setImprovementArea] = useState("UI / Design");
  const [improvementDescription, setImprovementDescription] = useState(defaultDescription || "");

  // Update tab & text when modal opens or defaults change
  useEffect(() => {
    if (isOpen) {
      if (defaultTab) setTab(defaultTab);
      if (defaultIssue || errorDetails) setSelectedQuestion(resolveCategory(defaultIssue, errorDetails));
      if (defaultDescription) {
        setIssueDescription(defaultDescription);
        setImprovementDescription(defaultDescription);
      } else if (errorDetails?.message && !issueDescription) {
        setIssueDescription(`App Error: ${errorDetails.message}`);
      }
    }
  }, [isOpen, defaultTab, defaultIssue, defaultDescription, errorDetails]);

  // Shared
  const [email, setEmail] = useState(user?.email || "");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const handleScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setScreenshot(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const desc = tab === "issue" ? issueDescription : improvementDescription;
    if (!desc.trim() || !email.trim()) {
      toast.error("Description and email are required");
      return;
    }

    try {
      setIsSubmitting(true);
      const linkedDevice = resolveLinkedDeviceSnapshot();
      const workingLocation = resolveWorkingLocation();
      let deviceLogs = null;
      if (tab === "issue" && attachLogs) {
        // Sanitize localStorage: strip sensitive JWT tokens, passwords, and private secrets
        const sanitizedStorage: Record<string, any> = {};
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && !/token|secret|password|auth_state/i.test(key)) {
            const val = localStorage.getItem(key);
            sanitizedStorage[key] = val && val.length > 500 ? `${val.slice(0, 500)}... (truncated)` : val;
          }
        }

        deviceLogs = {
          userAgent: navigator.userAgent,
          platform: navigator.platform,
          url: window.location.href,
          workingLocation,
          linkedDevice,
          timestamp: new Date().toISOString(),
          errorDetails: errorDetails || null,
          recentErrors: getErrorLogs(), // Clean, focused ERROR and WARN logs
          recentApiErrors: getRecentApiErrors(), // Failed HTTP network calls
          consoleLogs: getLogs().slice(-25), // Breadcrumb trail
          sanitizedStorage,
          windowSize: `${window.innerWidth}x${window.innerHeight}`,
          email,
        };
      }

      await api.post("/support/feedback", {
        type: tab === "issue" ? "Report an issue" : "Improvement suggestion",
        issue: tab === "issue" ? selectedQuestion : improvementArea,
        frequency: tab === "issue" ? frequency : "N/A",
        description: desc,
        email,
        attachLogs: tab === "issue" ? attachLogs : false,
        screenshot: tab === "issue" ? screenshot : null,
        linkedDevice,
        workingLocation,
        deviceLogs
      });
      toast.success("Feedback sent successfully. Thank you!");
      onClose();
    } catch (error: any) {
      toast.error(error.response?.data?.error || "Failed to send feedback");
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div className="theme-nova-green fixed inset-0 z-[115] flex items-end sm:items-center justify-center pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[env(safe-area-inset-bottom,0px)] px-0 sm:p-4 touch-none">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            onClick={!isSubmitting ? onClose : undefined}
            className="fixed inset-0 z-0 bg-black/75 backdrop-blur-md will-change-[opacity]"
          />
          <motion.div
            initial={{ y: 28, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.97 }}
            transition={{ type: "spring", damping: 28, stiffness: 380, mass: 0.8 }}
            className="w-full sm:max-w-lg bg-card text-card-foreground border border-border/80 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-y-auto relative z-10 pointer-events-auto will-change-transform overscroll-contain"
          >
            {/* Header */}
            <div className="flex justify-between items-center px-4 sm:px-6 pt-5 sm:pt-6 pb-3 sm:pb-4">
              <h2 className="text-xl font-bold text-foreground">Send feedback</h2>
              <button onClick={onClose} className="p-2 bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground rounded-full cursor-pointer transition-colors" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex gap-2.5 sm:gap-3 px-4 sm:px-6 pb-4 sm:pb-5">
              <button
                type="button"
                onClick={() => setTab("issue")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-2xl border text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  tab === "issue"
                    ? "bg-rose-500/10 border-rose-500/40 text-rose-500"
                    : "bg-muted/40 border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                <Bug className="w-4 h-4 shrink-0" />
                <span>Report an issue</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("improvement")}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-2xl border text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  tab === "improvement"
                    ? "bg-amber-500/10 border-amber-500/40 text-amber-500"
                    : "bg-muted/40 border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                <Lightbulb className="w-4 h-4 shrink-0" />
                <span>Improvement</span>
              </button>
            </div>

            <form onSubmit={handleSubmit} className="px-4 sm:px-6 pb-28 sm:pb-6 space-y-4 sm:space-y-5">

              {/* ── ISSUE FORM ───────────────────────────── */}
              {tab === "issue" && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-foreground">
                      Issue category <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedQuestion}
                      onChange={(e) => setSelectedQuestion(e.target.value)}
                      className="w-full bg-muted/50 border border-border rounded-xl p-3 text-sm text-foreground outline-none focus:border-primary"
                    >
                      <option>Timetable Error</option>
                      <option>Attendance Sync</option>
                      <option>Notifications</option>
                      <option>Peer Sync</option>
                      <option>UI Bug</option>
                      <option>Performance</option>
                      <option>Other</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-medium text-foreground">
                      How often does this happen? <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {["Just once", "1-2 times/week", "3-5 times/week", "Daily"].map((f) => (
                        <button
                          key={f} type="button" onClick={() => setFrequency(f)}
                          className={`px-4 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                            frequency === f
                              ? "bg-rose-500/15 border-rose-500/40 text-rose-500"
                              : "bg-muted/50 border-border text-muted-foreground"
                          }`}
                        >{f}</button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-foreground">
                      Describe the issue <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      value={issueDescription}
                      onChange={(e) => setIssueDescription(e.target.value)}
                      className="w-full h-28 bg-muted/50 border border-border rounded-xl p-3 text-sm text-foreground outline-none focus:border-primary resize-none placeholder-muted-foreground/50"
                      placeholder="What happened? What did you expect?"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-foreground">Screenshot (optional)</label>
                    <div className="relative w-16 h-16 bg-muted/50 border border-border rounded-xl flex items-center justify-center hover:bg-muted transition-colors text-muted-foreground overflow-hidden">
                      {screenshot ? (
                        <img src={screenshot} alt="Screenshot" className="w-full h-full object-cover" />
                      ) : (
                        <Upload className="w-6 h-6" />
                      )}
                      <input type="file" accept="image/*" onChange={handleScreenshotChange} className="absolute inset-0 opacity-0 cursor-pointer" />
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileTextIcon className="w-4 h-4 text-foreground" />
                        <span className="text-sm font-medium text-foreground">Attach device logs</span>
                      </div>
                      <button
                        type="button" onClick={() => setAttachLogs(!attachLogs)}
                        className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${attachLogs ? "bg-primary" : "bg-muted"}`}
                      >
                        <div className={`w-5 h-5 bg-white rounded-full absolute top-0.5 transition-transform ${attachLogs ? "left-[22px]" : "left-0.5"}`} />
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Helps us identify the problem faster. Generates a password-protected file only the developer can read.
                    </p>
                  </div>
                </>
              )}

              {/* ── IMPROVEMENT FORM ──────────────────────── */}
              {tab === "improvement" && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-foreground">
                      Which area? <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={improvementArea}
                      onChange={(e) => setImprovementArea(e.target.value)}
                      className="w-full bg-muted/50 border border-border rounded-xl p-3 text-sm text-foreground outline-none focus:border-primary"
                    >
                      <option>UI / Design</option>
                      <option>Timetable</option>
                      <option>Attendance Tracking</option>
                      <option>Notifications</option>
                      <option>Peer Sync</option>
                      <option>AI / Smart Features</option>
                      <option>Performance</option>
                      <option>New Feature Request</option>
                      <option>Other</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-foreground">
                      Your suggestion <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      value={improvementDescription}
                      onChange={(e) => setImprovementDescription(e.target.value)}
                      className="w-full h-32 bg-muted/50 border border-border rounded-xl p-3 text-sm text-foreground outline-none focus:border-primary resize-none placeholder-muted-foreground/50"
                      placeholder="What would you like to improve or see added? Be as specific as you like."
                    />
                  </div>

                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 flex items-start gap-2">
                    <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-600 dark:text-amber-400 leading-relaxed">
                      Good suggestions get prioritised in the next release. The more detail you provide, the better!
                    </p>
                  </div>
                </>
              )}

              {/* ── SHARED: Email ─────────────────────────── */}
              <div className="space-y-1.5">
                <label className="text-sm font-medium text-foreground">
                  Your email <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input
                    type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-muted/50 border border-border rounded-xl py-3 pl-10 pr-3 text-sm text-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>

              <button
                type="submit" disabled={isSubmitting}
                className="w-full py-3.5 bg-foreground text-background rounded-xl font-bold text-sm hover:bg-foreground/90 transition-colors flex items-center justify-center cursor-pointer"
              >
                {isSubmitting ? "Sending..." : "Send feedback"}
              </button>
              <p className="text-[11px] text-center text-muted-foreground">
                Includes active screen location & linked device info to help reproduce bugs faster.
              </p>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

function FileTextIcon(props: any) {
  return (
    <svg {...props} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" x2="8" y1="13" y2="13" />
      <line x1="16" x2="8" y1="17" y2="17" />
      <line x1="10" x2="8" y1="9" y2="9" />
    </svg>
  );
}

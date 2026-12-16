import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { ShieldCheck, Mail, Lock, Loader2, X, KeyRound } from "lucide-react";
import { api } from "../../lib/api";
import { useAdminStore } from "../../stores/adminStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useScrollLock } from "../../hooks/useScrollLock";
import { toast } from "sonner";
import { triggerDynamicHUD } from "../ui/dynamic-island-hud";

interface AdminModeOtpModalProps {
  isOpen: boolean;
  adminEmail?: string;
  onClose: () => void;
  onUnlocked?: () => void;
}

export const AdminModeOtpModal: React.FC<AdminModeOtpModalProps> = ({
  isOpen,
  adminEmail = "",
  onClose,
  onUnlocked,
}) => {
  const setAdminSession = useAdminStore((s) => s.setAdminSession);
  const [otp, setOtp] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [requesting, setRequesting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) {
      setOtp("");
      setErrorMsg(null);
      return;
    }
    const unregister = useBackHandlerStore.getState().register(() => {
      onClose();
      return true;
    });
    return () => unregister();
  }, [isOpen, onClose]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const handleRequestOtp = async () => {
    if (requesting || cooldown > 0) return;
    setRequesting(true);
    setErrorMsg(null);
    try {
      const res = await api.post("/admin/auth/request-otp", {});
      setCodeSent(true);
      setCooldown(Number(res.data?.cooldownSeconds || 45));
      toast.success(`Security code sent to ${adminEmail}`);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        "Could not dispatch Admin verification email.";
      setErrorMsg(msg);
      if (err?.response?.data?.retryAfterSeconds) {
        setCooldown(Number(err.response.data.retryAfterSeconds));
      }
    } finally {
      setRequesting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = otp.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length !== 6) {
      setErrorMsg("Enter the 6-digit verification code sent to your email.");
      return;
    }
    setVerifying(true);
    setErrorMsg(null);
    try {
      const res = await api.post("/admin/auth/verify-otp", { code: cleaned });
      const token = res.data?.adminToken;
      const expiresIn = Number(res.data?.expiresInSeconds || 7200);
      const issuedAt = typeof res.data?.issuedAt === "number" ? res.data.issuedAt : null;
      const expiresAt = typeof res.data?.expiresAt === "number" ? res.data.expiresAt : null;
      if (!token) {
        throw new Error("Missing admin session token in server response.");
      }
      setAdminSession(token, expiresIn, issuedAt, expiresAt);
      triggerDynamicHUD({
        type: "success",
        title: "Admin Mode Unlocked",
        subtitle: "2-hour verified session active",
        durationMs: 3600,
      });
      onClose();
      onUnlocked?.();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message || "Invalid or expired verification code.";
      setErrorMsg(msg);
    } finally {
      setVerifying(false);
    }
  };

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-[10065] flex items-end sm:items-center justify-center p-3 sm:p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-md"
      >
        <motion.div
          initial={{ y: 28, opacity: 0, scale: 0.97 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 28, opacity: 0, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md rounded-3xl bg-card text-foreground border border-border/70 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))]"
        >
          <div className="p-5 sm:p-6 border-b border-border/50 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-primary/15 border border-primary/30 text-primary flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-primary">
                  <Lock className="w-3 h-3" />
                  <span>Root Admin Verification</span>
                </span>
                <h3 className="text-lg font-extrabold tracking-tight mt-0.5">
                  Switch to Admin Mode
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Requires a single-use 6-digit security code mailed to{" "}
                  <span className="font-mono font-semibold text-foreground">
                    {adminEmail}
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-muted hover:bg-muted/80 text-foreground flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={handleVerifyOtp}
            className="p-5 sm:p-6 space-y-4 overflow-y-auto"
          >
            <div className="rounded-2xl p-3.5 bg-muted/40 border border-border/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Mail className="w-4 h-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{adminEmail}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {codeSent
                      ? "Code active for 5 min"
                      : "OTP & audit trail will be emailed"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRequestOtp}
                disabled={requesting || cooldown > 0}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-primary text-primary-foreground hover:brightness-95 disabled:opacity-50 shrink-0 cursor-pointer transition flex items-center gap-1.5"
              >
                {requesting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {cooldown > 0
                    ? `Resend (${cooldown}s)`
                    : codeSent
                      ? "Resend Code"
                      : "Send Code"}
                </span>
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground font-bold flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                <span>6-Digit Verification Code</span>
              </span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full px-4 py-3 rounded-2xl bg-muted/60 border border-border/70 font-mono text-xl font-black tracking-[0.45em] text-center text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </label>

            {errorMsg && (
              <div className="rounded-xl px-3.5 py-2.5 text-xs font-semibold bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-2xl text-xs font-bold bg-muted hover:bg-muted/80 text-foreground border border-border/60 cursor-pointer transition-colors"
              >
                Stay Student
              </button>
              <button
                type="submit"
                disabled={verifying || otp.length !== 6}
                className="flex-1 py-2.5 px-4 rounded-2xl text-xs sm:text-sm font-bold bg-primary text-primary-foreground hover:brightness-95 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2 transition"
              >
                {verifying && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Verify &amp; Enter Admin Mode</span>
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
};

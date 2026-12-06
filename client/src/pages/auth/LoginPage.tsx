import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { Mail, Lock, Loader2, ArrowRight, ArrowLeft, CheckCircle2, Eye, EyeOff, Key } from "lucide-react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { OtpInput } from "../../components/ui/otp-input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../../components/ui/card";
import { useAuthStore, isUserAuthenticated } from "../../stores/authStore";
import { API_BASE_URL, api } from "../../lib/api";
import { Capacitor } from "@capacitor/core";
import { hapticMedium, hapticSuccess, hapticError } from "../../utils/haptics";
import { SoundFX } from "../../utils/soundEffects";
import {
  clearPendingNativeAuthResult,
  ensureGoogleSignInInitialized,
  getCachedLocationHeaders,
  isGoogleSignInCanceledError,
  signInWithNativeGoogle,
  warmUpAuthServer,
} from "../../utils/nativeGoogleAuth";

interface LoginPageProps {
  initialForgotPassword?: boolean;
}

export const LoginPage: React.FC<LoginPageProps> = ({ initialForgotPassword = false }) => {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const location = useLocation();
  const setAuth = useAuthStore((state) => state.setAuth);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleStatus, setGoogleStatus] = useState("Signing in with Google...");
  const [lastAuthMethod, setLastAuthMethod] = useState<"password" | "google">("password");
  const [error, setError] = useState<string | null>(null);

  // Forgot Password State
  const isForgotPath = initialForgotPassword || location.pathname === "/forgot-password" || location.pathname === "/reset-password";
  const [forgotPasswordMode, setForgotPasswordMode] = useState(isForgotPath);

  useEffect(() => {
    if (isForgotPath) {
      setForgotPasswordMode(true);
    }
  }, [isForgotPath]);

  // Pre-fill email or display retry prompt from query parameters
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const emailParam = params.get("email");
    if (emailParam && !email) {
      setEmail(emailParam);
    }
    if (params.get("retry") === "1" || params.get("session_expired") === "1") {
      setError("Authentication failed or session expired. Please try logging in again.");
    }
  }, [location.search]);

  useEffect(() => {
    const unregister = useBackHandlerStore.getState().register(() => {
      if (loading) {
        return true;
      }
      const isAuth = isUserAuthenticated();
      if (isAuth) {
        navigateRef.current("/settings", { replace: true });
        return true;
      }
      if (forgotPasswordMode || isForgotPath) {
        setForgotPasswordMode(false);
        setResetEmailSent(false);
        setOtpValidated(false);
        setResetToken("");
        setOtp("");
        setNewPassword("");
        setConfirmPassword("");
        setError(null);
        navigateRef.current("/login", { replace: true });
        return true;
      }
      return false;
    });
    return () => unregister();
  }, [forgotPasswordMode, isForgotPath, loading]);
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [otp, setOtp] = useState("");
  const [otpValidated, setOtpValidated] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resendTimer, setResendTimer] = useState(0);

  // Timer effect
  useEffect(() => {
    let interval: any;
    if (resendTimer > 0) {
      interval = setInterval(() => {
        setResendTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [resendTimer]);

  useEffect(() => {
    // Wake Render backend & pre-initialize GoogleSignIn immediately while user is on Login screen
    warmUpAuthServer();
    if (Capacitor.isNativePlatform()) {
      ensureGoogleSignInInitialized().catch(console.error);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const token = hashParams.get("oauth_token");
    const refreshToken = hashParams.get("refresh_token") || undefined;
    const err = params.get("error");
    
    if (err) {
      setError("Google Sign-In failed. Please try again.");
      window.history.replaceState({}, document.title, window.location.pathname);
    } else if (token) {
      setLoading(true);
      // Clear the hash immediately for security
      window.history.replaceState({}, document.title, window.location.pathname);
        
        api.get("/users/me", { headers: { Authorization: `Bearer ${token}` } })
            .then(res => {
              SoundFX.playLoginChimeSound();
              setAuth(res.data, token, refreshToken);
              let target = "/today";
              try {
                const saved = sessionStorage.getItem("post_login_redirect");
                if (saved && saved.startsWith("/")) {
                  sessionStorage.removeItem("post_login_redirect");
                  target = saved;
                }
              } catch {}
              navigate(target, { replace: true });
            })
            .catch(e => {
              console.error(e);
              setError("Failed to verify Google Login.");
              setLoading(false);
            });
    }
  }, [navigate, setAuth]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      return;
    }

    try {
      hapticMedium();
      setLastAuthMethod("password");
      setLoading(true);
      setError(null);
      const headers = getCachedLocationHeaders();
      let res: any;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          res = await api.post(
            "/auth/login",
            { email, password },
            { headers, timeout: 45_000, silent: true }
          );
          break;
        } catch (attemptErr: any) {
          const st = attemptErr?.response?.status;
          const retryable = !attemptErr?.response || st === 0 || st >= 500 || attemptErr?.code === "ECONNABORTED";
          if (!retryable || attempt === 2) throw attemptErr;
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
      if (!res?.data?.user || !res?.data?.accessToken || res?.data?._queued) {
        throw new Error("Unable to complete sign-in. Please check your connection and try again.");
      }
      hapticSuccess();
      SoundFX.playLoginChimeSound();
      try {
        const PasswordCred = (window as any).PasswordCredential;
        if (PasswordCred && navigator.credentials?.store) {
          navigator.credentials
            .store(
              new PasswordCred({
                id: email.trim(),
                password,
                name: res.data.user?.name || email.trim(),
              }),
            )
            .catch(() => {});
        }
      } catch {}
      setAuth(res.data.user, res.data.accessToken, res.data.refreshToken);
      let target = "/today";
      try {
        const saved = sessionStorage.getItem("post_login_redirect");
        if (saved && saved.startsWith("/")) {
          sessionStorage.removeItem("post_login_redirect");
          target = saved;
        }
      } catch {}
      navigate(target, { replace: true });
    } catch (e: any) {
      hapticError();
      const isNetworkOrTimeout = !e?.response || e?.code === "ECONNABORTED" || e?.response?.status >= 500;
      setError(
        e?.response?.data?.message ||
          (isNetworkOrTimeout
            ? "Connection to server failed or timed out. Please try again."
            : e?.message || "Login failed. Please check your credentials and try again.")
      );
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      setError("Please enter your email address first.");
      return;
    }
    
    try {
      setLoading(true);
      setError(null);
      const res = await api.post("/auth/forgot-password", { email });
      setResetToken(res.data.token || "");
      setResetEmailSent(true);
      setResendTimer(60);
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!email || resendTimer > 0) return;
    try {
      setLoading(true);
      setError(null);
      const res = await api.post("/auth/forgot-password", { email });
      setResetToken(res.data.token || "");
      setResendTimer(60);
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to resend OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleValidateOtp = async () => {
    if (!otp || !resetToken || otp.length !== 6) return;
    try {
      setLoading(true);
      setError(null);
      await api.post("/auth/validate-otp", { token: resetToken, otp });
      setOtpValidated(true);
    } catch (e: any) {
      setError(e.response?.data?.message || "Invalid OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!otp || !newPassword || !confirmPassword || !resetToken) {
      setError("All fields are required");
      return;
    }
    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    
    try {
      setLoading(true);
      setError(null);
      await api.post("/auth/reset-password", { token: resetToken, otp, newPassword });
      setPasswordChanged(true);
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to reset password. Invalid OTP or expired.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordChanged) return;
    if (!resetEmailSent) {
      handleForgotPassword(e);
    } else if (!otpValidated) {
      handleValidateOtp();
    } else {
      handleResetPassword();
    }
  };

  const handleGoogleLogin = async () => {
    hapticMedium();
    setLastAuthMethod("google");
    if (Capacitor.isNativePlatform()) {
      try {
        setLoading(true);
        setGoogleLoading(true);
        setGoogleStatus("Opening Google...");
        setError(null);
        const authResult = await signInWithNativeGoogle((status) => setGoogleStatus(status));

        clearPendingNativeAuthResult();
        hapticSuccess();
        SoundFX.playLoginChimeSound();
        setAuth(authResult.user, authResult.accessToken, authResult.refreshToken);
        let target = "/today";
        try {
          const saved = sessionStorage.getItem("post_login_redirect");
          if (saved && saved.startsWith("/")) {
            sessionStorage.removeItem("post_login_redirect");
            target = saved;
          }
        } catch {}
        navigate(target, { replace: true });
      } catch (err: any) {
        hapticError();
        console.error("Native Google Login failed:", err);
        if (!isGoogleSignInCanceledError(err)) {
          const isTimeoutOrServer5xx =
            err?.code === "ECONNABORTED" ||
            err?.message === "Network Error" ||
            err?.response?.status >= 500;
          setError(
            err?.response?.data?.message ||
              (isTimeoutOrServer5xx
                ? "Server is taking longer than usual to wake up. Tap Try Again to retry."
                : String(err?.message || "Google Sign-In failed. Please try again."))
          );
        }
      } finally {
        setLoading(false);
        setGoogleLoading(false);
        setGoogleStatus("Signing in with Google...");
      }
    } else {
      const cached = getCachedLocationHeaders();
      const qs = cached["x-attendx-lat"] && cached["x-attendx-lon"]
        ? `?lat=${cached["x-attendx-lat"]}&lon=${cached["x-attendx-lon"]}`
        : "";
      window.location.href = `${API_BASE_URL}/auth/google${qs}`;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050505] flex flex-col items-center justify-center p-4 relative overflow-hidden text-slate-900 dark:text-slate-50 antialiased">
      
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] hidden blur-[120px] rounded-full pointer-events-none opacity-50" />
      
      <Button 
        variant="ghost" 
        onClick={() => {
          const isAuth = isUserAuthenticated();
          if (isAuth) {
            navigate("/settings", { replace: true });
          } else if (forgotPasswordMode || isForgotPath) {
            setForgotPasswordMode(false);
            navigate("/login", { replace: true });
          } else {
            navigate("/", { replace: true });
          }
        }}
        className="absolute left-4 md:left-8 flex items-center gap-2 text-slate-600 dark:text-slate-50/60 hover:text-slate-900 dark:hover:text-slate-50 z-20 transition-all duration-300 active:scale-90 hover:gap-3 cursor-pointer" style={{ top: "calc(env(safe-area-inset-top) + 16px)" }}
      >
        <ArrowLeft className="w-4 h-4 transition-transform duration-300" />
        Back
      </Button>

      <div className="w-full max-w-md z-10 space-y-6">
        <div className="text-center space-y-2">
          <img src="/attendx_logo_lockup.png" alt="AttendX Logo" className="h-16 w-auto object-contain mx-auto mb-6 dark:brightness-0 dark:invert" />
          <h1 className="text-3xl font-extrabold tracking-tight">Welcome Back</h1>
          <p className="text-sm text-slate-600 dark:text-slate-50/60">Log in to manage your attendance</p>
        </div>

        <Card className="bg-white dark:bg-[#111111] rounded-none border-slate-300 dark:border-[#333333] shadow-2xl backdrop-blur-xl">
          {forgotPasswordMode ? (
            <form onSubmit={handleForgotSubmit}>
              <CardHeader className="space-y-1">
                <CardTitle className="text-xl">Reset Password</CardTitle>
                <CardDescription>Enter your email to receive a 6-digit verification code</CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {error && (
                  <div className="p-3 text-xs rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 font-medium text-center">
                    {error}
                  </div>
                )}
                
                {passwordChanged ? (
                  <div className="flex flex-col items-center justify-center py-4 space-y-3 text-center">
                    <div className="w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center text-emerald-500 mb-2">
                      <CheckCircle2 className="w-8 h-8" />
                    </div>
                    <h3 className="font-bold text-lg text-slate-900 dark:text-slate-50">Password Changed!</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-50/60">
                      Your password has been successfully reset.
                    </p>
                    <Button 
                      type="button" 
                      onClick={() => {
                        if (useAuthStore.getState().isAuthenticated) {
                          navigate("/today");
                        } else {
                          if (isForgotPath) {
                            navigate("/login");
                          }
                          setForgotPasswordMode(false);
                        }
                        setPasswordChanged(false);
                        setResetEmailSent(false);
                        setOtp("");
                        setOtpValidated(false);
                        setResetToken("");
                        setNewPassword("");
                        setConfirmPassword("");
                        setError(null);
                      }} 
                      className="w-full mt-4 bg-[#E63946] hover:bg-[#E63946]/90 text-white font-semibold h-11 rounded-xl"
                    >
                      {useAuthStore.getState().isAuthenticated ? "Return to Dashboard" : "Return to Login"}
                    </Button>
                  </div>
                ) : resetEmailSent ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 p-3 rounded-xl text-xs font-medium">
                      <span>OTP sent to your email.</span>
                      <button 
                        type="button" 
                        onClick={handleResendOtp}
                        disabled={resendTimer > 0 || loading || otpValidated}
                        className="text-emerald-600 hover:text-emerald-500 disabled:opacity-50 transition-colors font-bold underline"
                      >
                        {resendTimer > 0 ? `Resend in ${resendTimer}s` : "Resend"}
                      </button>
                    </div>
                    
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <Label className="text-sm font-semibold tracking-wide">Enter 6-Digit OTP</Label>
                        {otpValidated && (
                          <span className="flex items-center gap-1 text-xs font-bold text-emerald-500">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Verified
                          </span>
                        )}
                      </div>
                      <OtpInput
                        value={otp}
                        onChange={(val) => {
                          setOtp(val);
                          if (error) setError(null);
                        }}
                        disabled={loading || otpValidated}
                        isValidated={otpValidated}
                        hasError={Boolean(error && !otpValidated)}
                        autoFocus={true}
                      />
                    </div>
                    {otpValidated && (
                      <>
                        <div className="space-y-2">
                          <Label htmlFor="new-password">New Password</Label>
                          <div className="relative">
                            <Lock className="absolute left-3 top-3 w-4 h-4 text-slate-600 dark:text-slate-50/60" />
                            <Input
                              id="new-password"
                              type={showPassword ? "text" : "password"}
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              required
                              className="pl-9 pr-10 bg-slate-50 dark:bg-[#050505]/50 border-slate-300 dark:border-[#333333] focus:border-primary text-slate-900 dark:text-slate-50"
                              placeholder="Enter new password"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword(!showPassword)}
                              className="absolute right-3 top-3 text-slate-600 dark:text-slate-50/60 hover:text-slate-900 dark:hover:text-slate-50 transition-colors"
                            >
                              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="confirm-password">Confirm Password</Label>
                          <div className="relative">
                            <Lock className="absolute left-3 top-3 w-4 h-4 text-slate-600 dark:text-slate-50/60" />
                            <Input
                              id="confirm-password"
                              type={showPassword ? "text" : "password"}
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              required
                              className="pl-9 pr-10 bg-slate-50 dark:bg-[#050505]/50 border-slate-300 dark:border-[#333333] focus:border-primary text-slate-900 dark:text-slate-50"
                              placeholder="Confirm new password"
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="reset-email">Email</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-3 w-4 h-4 text-slate-600 dark:text-slate-50/60" />
                      <Input
                        id="reset-email"
                        name="email"
                        type="email"
                        autoComplete="username"
                        value={email}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
                        required
                        className="pl-9 bg-slate-50 dark:bg-[#050505]/50 border-slate-300 dark:border-[#333333] focus:border-primary text-slate-900 dark:text-slate-50"
                      />
                    </div>
                  </div>
                )}
              </CardContent>

              <CardFooter className="flex flex-col space-y-4 pt-2">
                {!passwordChanged && (
                  resetEmailSent ? (
                    otpValidated ? (
                      <Button 
                        type="submit" 
                        disabled={loading || newPassword.length < 6 || confirmPassword.length < 6} 
                        className="w-full bg-[#E63946] hover:bg-[#E63946]/90 text-white font-semibold h-11 rounded-xl"
                      >
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Reset Password"}
                      </Button>
                    ) : (
                      <Button 
                        type="submit" 
                        disabled={loading || otp.length !== 6} 
                        className="w-full bg-[#E63946] hover:bg-[#E63946]/90 text-white font-semibold h-11 rounded-xl"
                      >
                        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Verify OTP"}
                      </Button>
                    )
                  ) : (
                    <Button 
                      type="submit" 
                      disabled={loading} 
                      className="w-full bg-[#E63946] hover:bg-[#E63946]/90 text-white font-semibold h-11 rounded-xl"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send OTP Code"}
                    </Button>
                  )
                )}
                
                <button 
                  type="button" 
                  onClick={() => {
                    const isAuth = isUserAuthenticated();
                    if (isAuth) {
                      navigate("/settings", { replace: true });
                    } else {
                      setForgotPasswordMode(false);
                      navigate("/login", { replace: true });
                    }
                    setResetEmailSent(false);
                    setOtpValidated(false);
                    setResetToken("");
                    setOtp("");
                    setNewPassword("");
                    setConfirmPassword("");
                    setError(null);
                  }}
                  className="text-sm text-slate-600 dark:text-slate-50/60 hover:text-slate-900 dark:hover:text-slate-50 flex items-center justify-center transition-colors h-11"
                >
                  <ArrowLeft className="w-4 h-4 mr-2" /> {isUserAuthenticated() ? "Back to Settings" : "Back to login"}
                </button>
              </CardFooter>
            </form>
          ) : (
            <>
              <form onSubmit={handleSubmit} method="POST" action="#">
                <CardHeader className="space-y-1">
                <CardTitle className="text-xl">Sign In</CardTitle>
                <CardDescription>Enter your credentials to access your account</CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {error && (
                  <div className="p-3 text-xs rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 dark:text-rose-400 font-medium flex items-center justify-between gap-2 animate-in fade-in duration-200">
                    <span className="leading-snug">{error}</span>
                    {error.includes("Account does not exist") ? (
                      <Link to="/signup" className="text-rose-600 dark:text-rose-300 underline hover:opacity-80 shrink-0 font-semibold">
                        Sign Up
                      </Link>
                    ) : (
                      <button
                        type={lastAuthMethod === "google" ? "button" : "submit"}
                        onClick={lastAuthMethod === "google" ? handleGoogleLogin : undefined}
                        disabled={loading}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 font-bold shrink-0 transition-colors cursor-pointer"
                      >
                        Try Again
                      </button>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 w-4 h-4 text-slate-600 dark:text-slate-50/60" />
                    <Input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
                      required
                      className="pl-9 bg-slate-50 dark:bg-[#050505]/50 border-slate-300 dark:border-[#333333] focus:border-primary text-slate-900 dark:text-slate-50"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    <button 
                      type="button" 
                      onClick={() => {
                        setForgotPasswordMode(true);
                        setError(null);
                      }}
                      className="text-xs text-[#E63946] hover:underline hover:text-[#E63946]/80 font-medium"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 w-4 h-4 text-slate-600 dark:text-slate-50/60" />
                    <Input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
                      required
                      className="pl-9 pr-10 bg-slate-50 dark:bg-[#050505]/50 border-slate-300 dark:border-[#333333] focus:border-primary text-slate-900 dark:text-slate-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-3 text-slate-600 dark:text-slate-50/60 hover:text-slate-900 dark:hover:text-slate-50 transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </CardContent>

              <CardFooter className="flex flex-col space-y-4 pt-4">
                <Button type="submit" disabled={loading} className="preserve-dark w-full bg-[#E63946] hover:bg-[#E63946]/90 text-white font-semibold h-11 rounded-xl transition-all duration-300 relative overflow-hidden group">
                    <AnimatePresence mode="wait">
                      {loading && !googleLoading ? (
                        <motion.div
                          key="loading"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          transition={{ duration: 0.2 }}
                          className="flex items-center justify-center gap-2"
                        >
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Authenticating...</span>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="idle"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          transition={{ duration: 0.2 }}
                          className="flex items-center justify-center w-full"
                        >
                          Log In <ArrowRight className="w-4 h-4 ml-2 transition-transform duration-300 group-hover:translate-x-1" />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </Button>
                
                <div className="relative w-full py-2">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-300 dark:border-[#333333]"></div>
                  </div>
                  <div className="relative flex justify-center text-xs uppercase">
                    <span className="bg-white dark:bg-[#111111] rounded-none px-2 text-slate-600 dark:text-slate-50/60">Or continue with</span>
                  </div>
                </div>
                
                <Button 
                  type="button" 
                  variant="outline" 
                  className="w-full h-11 rounded-xl border-slate-300 dark:border-[#333333] hover:bg-slate-100 dark:hover:bg-[#050505]/50 font-semibold text-slate-900 dark:text-slate-50 bg-transparent"
                  onClick={handleGoogleLogin}
                  disabled={loading}
                >
                  {googleLoading ? (
                    <span className="flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{googleStatus}</span>
                    </span>
                  ) : (
                    <>
                      <svg viewBox="0 0 24 24" className="w-5 h-5 mr-2" xmlns="http://www.w3.org/2000/svg">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                      </svg>
                      Google
                    </>
                  )}
                </Button>
              </CardFooter>
            </form>
            </>
          )}
        </Card>

        <p className="text-center text-sm text-slate-600 dark:text-slate-50/60">
          Don't have an account? <Link to="/signup" className="text-[#E63946] hover:underline font-medium">Sign up</Link>
        </p>
      </div>
    </div>
  );
};





const SENSITIVE_KEY_RE =
  /^(pass(word)?|passwordHash|otp|code|token|accessToken|refreshToken|adminToken|fcmToken|secret|auth(orization)?|cookie|session|credential|apiKey|privateKey|encryptedDbDump)$/i;

const SENSITIVE_SUBSTRING_KEY_RE =
  /(password|secret|token|otp|auth|cookie|credential|private.?key|api.?key)/i;

const SENSITIVE_SUBJECT_RE =
  /\b(code|otp|verification|password|reset|secret|token|security)\b|\b\d{4,8}\b/i;

export function maskEmail(email?: string | null): string {
  if (!email || typeof email !== "string") return "[unknown]";
  const cleaned = email.trim();
  const at = cleaned.indexOf("@");
  if (at <= 0 || at === cleaned.length - 1) return "[redacted-email]";
  const local = cleaned.slice(0, at);
  const domain = cleaned.slice(at + 1);
  if (local.length <= 2) {
    return `${local[0]}*@${domain}`;
  }
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function sanitizeSubjectForLog(
  subject?: string | null,
  context?: string | null,
): string {
  if (context === "admin_otp" || context === "admin_audit" || context === "password_reset") {
    return `[redacted:${context}]`;
  }
  if (!subject || typeof subject !== "string") return "[no-subject]";
  if (SENSITIVE_SUBJECT_RE.test(subject)) {
    return context ? `[redacted:${context}]` : "[redacted-security-subject]";
  }
  return scrubSensitiveText(subject);
}

export function sanitizePathForLog(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const [pathname, query] = rawUrl.split("?");
  if (!query) return pathname;
  const safeParams = query
    .split("&")
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf("=");
      const k = eq >= 0 ? pair.slice(0, eq) : pair;
      if (SENSITIVE_SUBSTRING_KEY_RE.test(k) || /^code$/i.test(k)) {
        return `${k}=[REDACTED]`;
      }
      return pair;
    });
  return `${pathname}?${safeParams.join("&")}`;
}

export function scrubSensitiveText(input?: string | null): string {
  if (!input || typeof input !== "string") return "";
  return input
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]")
    .replace(/\bre_[A-Za-z0-9_]{10,}\b/g, "re_[REDACTED]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_API_KEY]")
    .replace(
      /\b(otp|code|pin|password|token|secret)\b\s*[:=]\s*["']?[^\s"',;}{]+["']?/gi,
      (_m, key) => `${key}: [REDACTED]`,
    )
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (em) =>
      maskEmail(em),
    );
}

export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[MaxDepth]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return scrubSensitiveText(value);
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redactSensitiveValue(item, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k) || SENSITIVE_SUBSTRING_KEY_RE.test(k)) {
      out[k] = "[REDACTED]";
    } else if (/email/i.test(k) && typeof v === "string") {
      out[k] = maskEmail(v);
    } else {
      out[k] = redactSensitiveValue(v, depth + 1);
    }
  }
  return out;
}

export function sanitizeErrorForLog(err: any): {
  name: string;
  statusCode: number | null;
  message: string;
} {
  return {
    name: String(err?.name || "Error"),
    statusCode:
      typeof err?.statusCode === "number"
        ? err.statusCode
        : typeof err?.status === "number"
          ? err.status
          : null,
    message: scrubSensitiveText(err?.message || String(err || "Unknown error")),
  };
}

import crypto from "crypto";
import type { Request } from "express";

export const ROOT_ADMIN_EMAILS: readonly string[] = [
  "rai18naman@gmail.com",
  "24247@iiitu.ac.in",
  "nrai38904@gmail.com",
];

export const PRIMARY_ADMIN_EMAIL = ROOT_ADMIN_EMAILS[0];

const ROOT_ADMIN_EMAIL_SET = new Set(
  ROOT_ADMIN_EMAILS.map((email) => email.trim().toLowerCase()),
);

export function isRootAdminEmail(email?: string | null): boolean {
  if (!email || typeof email !== "string") return false;
  return ROOT_ADMIN_EMAIL_SET.has(email.trim().toLowerCase());
}

export function deriveAdminElevationSecret(): string {
  const configured = process.env.ADMIN_ELEVATION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  const baseSecret =
    process.env.JWT_ACCESS_SECRET ||
    process.env.JWT_REFRESH_SECRET ||
    (process.env.NODE_ENV !== "production"
      ? "attendx_dev_admin_secret_only"
      : "");
  if (!baseSecret) {
    throw new Error(
      "FATAL: Missing JWT_ACCESS_SECRET / ADMIN_ELEVATION_SECRET for Admin Mode.",
    );
  }
  return crypto
    .createHmac("sha256", baseSecret)
    .update("attendx:root-admin-elevation:v1")
    .digest("hex");
}

const DRIVE_FILE_ID_REGEX = /^[a-zA-Z0-9_-]{15,120}$/;

/**
 * Extracts a clean Google Drive File ID from any common Drive link format or bare ID:
 * - https://drive.google.com/file/d/<ID>/view?usp=sharing
 * - https://drive.google.com/file/u/0/d/<ID>/view
 * - https://drive.google.com/open?id=<ID>
 * - https://drive.google.com/uc?export=view&id=<ID>
 * - https://drive.google.com/thumbnail?id=<ID>&sz=w1200
 * - https://drive.usercontent.google.com/download?id=<ID>
 * - https://lh3.googleusercontent.com/d/<ID>
 * - Bare Drive ID (15..120 safe chars)
 */
export function extractGoogleDriveFileId(rawInput?: string | null): string | null {
  if (!rawInput || typeof rawInput !== "string") return null;
  const cleaned = rawInput.trim().replace(/^["']+|["']+$/g, "").trim();
  if (!cleaned) return null;

  if (DRIVE_FILE_ID_REGEX.test(cleaned) && !cleaned.includes(".")) {
    return cleaned;
  }

  const patterns = [
    /drive\.google\.com\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/i,
    /docs\.google\.com\/file\/(?:u\/\d+\/)?d\/([^/?#]+)/i,
    /lh\d+\.googleusercontent\.com\/d\/([^/?#=]+)/i,
    /(?:drive|drive\.usercontent|docs)\.google\.com\/(?:open|uc|thumbnail|download)\?(?:[^#]*&)?id=([^&#]+)/i,
  ];

  for (const re of patterns) {
    const m = cleaned.match(re);
    if (m?.[1] && DRIVE_FILE_ID_REGEX.test(m[1])) {
      return m[1];
    }
  }
  return null;
}

/**
 * Normalizes banner & notification image URLs consistently across web/Android/FCM.
 * Converts Google Drive share links into lh3.googleusercontent.com/d/<ID> to avoid
 * Cross-Origin-Resource-Policy: same-site blocks on drive.google.com/uc.
 */
export function normalizeAdminImageUrl(
  rawUrl?: string | null,
  options?: { forFcm?: boolean; publicOrigin?: string },
): string | undefined {
  if (!rawUrl || typeof rawUrl !== "string") return undefined;
  let cleaned = rawUrl.trim().replace(/^["']+|["']+$/g, "").trim();
  if (!cleaned) return undefined;

  const driveId = extractGoogleDriveFileId(cleaned);
  if (driveId) {
    cleaned = `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}`;
  } else {
    // Reject unsafe schemes (allow only https://, http://, or app-relative /path)
    if (!/^(https?:\/\/|\/)/i.test(cleaned)) {
      return undefined;
    }
    const ghBlobMatch = cleaned.match(
      /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i,
    );
    if (ghBlobMatch) {
      cleaned = `https://raw.githubusercontent.com/${ghBlobMatch[1]}/${ghBlobMatch[2]}/${ghBlobMatch[3]}`;
    }
  }

  if (options?.forFcm) {
    if (cleaned.startsWith("/")) {
      const origin = (
        options.publicOrigin ||
        process.env.PUBLIC_API_ORIGIN ||
        process.env.RENDER_EXTERNAL_URL ||
        "https://www.attendx.tech"
      ).replace(/\/+$/, "");
      cleaned = `${origin}${cleaned}`;
    }
    if (cleaned.includes("/svg?")) {
      cleaned = cleaned.replace("/svg?", "/png?");
    } else if (cleaned.endsWith(".svg")) {
      cleaned = cleaned.replace(/\.svg$/i, ".png");
    }
  }

  return cleaned;
}

export function extractAdminRequestMeta(req: Request): {
  ip: string;
  device: string;
  requestedAt: string;
} {
  const fwd = req.headers["x-forwarded-for"];
  const rawIp = Array.isArray(fwd)
    ? fwd[0]
    : typeof fwd === "string"
      ? fwd.split(",")[0]
      : req.ip || req.socket?.remoteAddress || "Unknown IP";

  const hardware = req.headers["x-attendx-hardware"];
  const version = req.headers["x-attendx-version"];
  const ua = req.headers["user-agent"] || "Unknown Client";
  const deviceParts: string[] = [];
  if (typeof hardware === "string" && hardware.trim()) {
    deviceParts.push(hardware.trim());
  }
  if (typeof version === "string" && version.trim()) {
    deviceParts.push(`v${version.trim().replace(/^v/i, "")}`);
  }
  const device =
    deviceParts.length > 0 ? `${deviceParts.join(" • ")} (${String(ua).slice(0, 80)})` : String(ua).slice(0, 120);

  const requestedAt = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "medium",
  });

  return {
    ip: String(rawIp || "Unknown IP").trim(),
    device,
    requestedAt: `${requestedAt} IST`,
  };
}

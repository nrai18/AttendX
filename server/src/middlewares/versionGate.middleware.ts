import { Request, Response, NextFunction } from "express";
import { SystemController } from "../controllers/system.controller";
import { sanitizeDownloadUrl } from "../utils/url";
import {
  MAX_ALLOWED_RELEASE_LAG,
  isVersionBlocked,
  normalizeSemver,
} from "../utils/versionPolicy";

const EXEMPT_PREFIXES = [
  "/api/health",
  "/api/system",
  "/api/download",
  "/api/auth/logout",
  "/api/auth/refresh",
];

/**
 * Blocks native Android APK clients that are >= MAX_ALLOWED_RELEASE_LAG (2)
 * versions behind the latest release with HTTP 426 Upgrade Required.
 */
export function versionGateMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const path = req.originalUrl.split("?")[0];
  if (EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return next();
  }

  const platformHeader = String(req.header("X-Attendx-Platform") || "");
  const osHeader = String(req.header("X-Attendx-OS") || "").toLowerCase();
  const isNativeClient =
    platformHeader === "Mobile App" || osHeader === "android" || osHeader === "ios";
  if (!isNativeClient) {
    return next();
  }

  const clientVer = normalizeSemver(req.header("X-Attendx-Version"));
  if (!clientVer) {
    return next();
  }

  const { latestVersion, minSupportedVersion } = SystemController.getVersionPolicySummary();
  if (isVersionBlocked(clientVer, minSupportedVersion)) {
    return res.status(426).json({
      code: "FORCE_UPDATE_REQUIRED",
      message: `AttendX v${clientVer} is no longer supported. Please update to v${latestVersion} to continue.`,
      clientVersion: clientVer,
      minSupportedVersion,
      latestVersion,
      maxAllowedLag: MAX_ALLOWED_RELEASE_LAG,
      apkUrl: sanitizeDownloadUrl(process.env.APP_DOWNLOAD_LINK),
    });
  }

  return next();
}

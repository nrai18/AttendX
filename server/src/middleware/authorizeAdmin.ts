import crypto from "crypto";
import jwt from "jsonwebtoken";
import { NextFunction, Response } from "express";
import { AuthenticatedRequest } from "./authenticate";
import { prisma } from "../lib/prisma";
import { redisClient } from "../lib/redis";
import { deriveAdminElevationSecret, isRootAdminEmail } from "../config/admin";

export type AdminAuthenticatedRequest = AuthenticatedRequest & {
  adminUser?: {
    id: string;
    email: string;
    name: string;
    role: string;
    jti?: string;
  };
};

const ADMIN_SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 hours max per OTP elevation
const memoryAdminSessions = new Map<string, number>();

function isRedisReady(): boolean {
  return redisClient.status === "ready" || redisClient.status === "connect";
}

function adminSessionRedisKey(userId: string, jti: string): string {
  return `admin:mode:session:${userId}:${jti}`;
}

export async function issueAdminModeToken(user: {
  id: string;
  email: string;
}): Promise<{
  token: string;
  jti: string;
  expiresInSeconds: number;
  issuedAt: number;
  expiresAt: number;
}> {
  const jti = crypto.randomUUID();
  const issuedAt = Date.now();
  const expiresAt = issuedAt + ADMIN_SESSION_TTL_SECONDS * 1000;
  memoryAdminSessions.set(`${user.id}:${jti}`, expiresAt);

  if (isRedisReady()) {
    try {
      await redisClient.set(
        adminSessionRedisKey(user.id, jti),
        JSON.stringify({ email: user.email, issuedAt }),
        "EX",
        ADMIN_SESSION_TTL_SECONDS,
      );
    } catch {}
  }

  const token = jwt.sign(
    {
      userId: user.id,
      email: user.email,
      jti,
      purpose: "admin_mode",
    },
    deriveAdminElevationSecret(),
    { expiresIn: ADMIN_SESSION_TTL_SECONDS },
  );

  return {
    token,
    jti,
    expiresInSeconds: ADMIN_SESSION_TTL_SECONDS,
    issuedAt,
    expiresAt,
  };
}

export async function revokeAdminModeToken(
  userId: string,
  rawToken?: string | null,
): Promise<boolean> {
  if (!rawToken || typeof rawToken !== "string") return false;
  try {
    const decoded = jwt.verify(
      rawToken.trim(),
      deriveAdminElevationSecret(),
    ) as any;
    if (
      decoded?.purpose === "admin_mode" &&
      decoded?.userId === userId &&
      decoded?.jti
    ) {
      memoryAdminSessions.delete(`${userId}:${decoded.jti}`);
      if (isRedisReady()) {
        await redisClient
          .del(adminSessionRedisKey(userId, decoded.jti))
          .catch(() => {});
      }
      return true;
    }
  } catch {}
  return false;
}

export async function verifyAdminModeToken(
  userId: string,
  userEmail: string,
  rawToken?: string | null,
): Promise<{
  valid: boolean;
  jti?: string;
  issuedAt?: number;
  expiresAt?: number;
}> {
  if (!rawToken || typeof rawToken !== "string") {
    return { valid: false };
  }
  try {
    const decoded = jwt.verify(
      rawToken.trim(),
      deriveAdminElevationSecret(),
    ) as any;

    if (
      !decoded ||
      decoded.purpose !== "admin_mode" ||
      decoded.userId !== userId ||
      String(decoded.email || "").toLowerCase() !== userEmail.toLowerCase() ||
      !decoded.jti
    ) {
      return { valid: false };
    }

    const issuedAt =
      typeof decoded.iat === "number" ? decoded.iat * 1000 : undefined;
    const expiresAt =
      typeof decoded.exp === "number" ? decoded.exp * 1000 : undefined;

    const memKey = `${userId}:${decoded.jti}`;
    if (isRedisReady()) {
      const val = await redisClient
        .get(adminSessionRedisKey(userId, decoded.jti))
        .catch(() => "__REDIS_ERR__");
      if (val === "__REDIS_ERR__") {
        const memExp = memoryAdminSessions.get(memKey);
        if (memExp && memExp > Date.now()) {
          return { valid: true, jti: decoded.jti, issuedAt, expiresAt };
        }
        return { valid: false };
      }
      if (val) {
        memoryAdminSessions.set(memKey, expiresAt || Date.now() + 10 * 60 * 1000);
        return { valid: true, jti: decoded.jti, issuedAt, expiresAt };
      }
      memoryAdminSessions.delete(memKey);
      return { valid: false };
    }

    const memExp = memoryAdminSessions.get(memKey);
    if (memExp && memExp > Date.now()) {
      return { valid: true, jti: decoded.jti, issuedAt, expiresAt };
    }

    return { valid: false };
  } catch {
    return { valid: false };
  }
}

/**
 * Verifies that the caller's live database user exists, is not deleted,
 * and matches one of the allowlisted Root Admin emails.
 */
export const requireRootAdminIdentity = async (
  req: AdminAuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        deletedAt: true,
      },
    });

    if (!dbUser || dbUser.deletedAt) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (!isRootAdminEmail(dbUser.email)) {
      return res.status(403).json({
        message: "Forbidden: Root admin access is restricted.",
      });
    }

    req.adminUser = {
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name || "Admin",
      role: dbUser.role,
    };

    next();
  } catch (err: any) {
    console.error("[authorizeAdmin:identity]", err?.message || err);
    return res.status(500).json({ message: "Failed to verify admin identity" });
  }
};

/**
 * Requires BOTH verified Root Admin DB identity AND an active OTP-verified
 * X-Admin-Token session (cannot be bypassed by role flags or local storage).
 */
export const requireVerifiedAdminMode = async (
  req: AdminAuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  await requireRootAdminIdentity(req, res, async () => {
    const admin = req.adminUser;
    if (!admin) return;

    const rawToken =
      (req.headers["x-admin-token"] as string | undefined) || undefined;
    const verification = await verifyAdminModeToken(
      admin.id,
      admin.email,
      rawToken,
    );
    if (!verification.valid) {
      return res.status(403).json({
        code: "ADMIN_OTP_REQUIRED",
        message:
          "Admin Mode session expired or unverified. Please verify via OTP email.",
      });
    }

    admin.jti = verification.jti;
    next();
  });
};

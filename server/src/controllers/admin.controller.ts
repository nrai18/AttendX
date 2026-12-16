import { Response } from "express";
import { AuthenticatedRequest } from "../middleware/authenticate";
import { AdminAuthenticatedRequest, issueAdminModeToken, revokeAdminModeToken, verifyAdminModeToken } from "../middleware/authorizeAdmin";
import { prisma } from "../lib/prisma";
import { redisClient } from "../lib/redis";
import { AcademicTemplateService } from "../services/academic_template.service";
import { EmailService } from "../services/email.service";
import { extractAdminRequestMeta, extractGoogleDriveFileId, isRootAdminEmail, normalizeAdminImageUrl, PRIMARY_ADMIN_EMAIL } from "../config/admin";
import { UserService } from "../services/user.service";
import { detectValidatedDocument } from "../utils/fileValidation";
import { resolveEmojis } from "../utils/emoji";
import { sanitizeErrorForLog } from "../utils/logSanitizer";
import crypto from "crypto";

const MAX_ADMIN_MEDIA_BYTES = 5 * 1024 * 1024;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function detectSafeImageBuffer(buf?: Buffer | null): { mimeType: string; ext: string } | null {
  if (!buf || buf.length < 4 || buf.length > MAX_ADMIN_MEDIA_BYTES) return null;
  const doc = detectValidatedDocument(buf);
  if (doc && doc.mimeType.startsWith("image/")) {
    return doc;
  }
  // GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { mimeType: "image/gif", ext: ".gif" };
  }
  return null;
}

function getRequestPublicOrigin(req: AuthenticatedRequest): string {
  const envOrigin = process.env.PUBLIC_API_ORIGIN || process.env.RENDER_EXTERNAL_URL;
  if (envOrigin && /^https?:\/\//i.test(envOrigin)) {
    return envOrigin.trim().replace(/\/+$/, "");
  }
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https")
    .split(",")[0]
    .trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "").split(",")[0].trim();
  return host ? `${proto}://${host}` : "https://www.attendx.tech";
}

interface StoredAdminOtp {
  salt: string;
  hash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

const ADMIN_OTP_TTL_SECONDS = 300;
const ADMIN_OTP_COOLDOWN_MS = 45_000;
const MAX_OTP_ATTEMPTS = 5;
const memoryOtpStore = new Map<string, StoredAdminOtp>();

function isRedisReady(): boolean {
  return redisClient.status === "ready" || redisClient.status === "connect";
}

function otpRedisKey(userId: string): string {
  return `admin:otp:${userId}`;
}

function hashAdminOtp(otp: string, salt: string): string {
  return crypto.createHmac("sha256", salt).update(otp).digest("hex");
}

async function getStoredAdminOtp(userId: string): Promise<StoredAdminOtp | null> {
  if (isRedisReady()) {
    try {
      const raw = await redisClient.get(otpRedisKey(userId));
      if (raw) {
        const parsed = JSON.parse(raw) as StoredAdminOtp;
        if (parsed.expiresAt > Date.now()) return parsed;
      }
    } catch {}
  }
  const mem = memoryOtpStore.get(userId);
  if (mem && mem.expiresAt > Date.now()) return mem;
  memoryOtpStore.delete(userId);
  return null;
}

async function saveStoredAdminOtp(userId: string, record: StoredAdminOtp) {
  memoryOtpStore.set(userId, record);
  if (isRedisReady()) {
    try {
      const ttl = Math.max(10, Math.ceil((record.expiresAt - Date.now()) / 1000));
      await redisClient.set(otpRedisKey(userId), JSON.stringify(record), "EX", ttl);
    } catch {}
  }
}

async function clearStoredAdminOtp(userId: string) {
  memoryOtpStore.delete(userId);
  if (isRedisReady()) {
    try {
      await redisClient.del(otpRedisKey(userId));
    } catch {}
  }
}

export class AdminController {
  static async getAdminAuthStatus(req: AdminAuthenticatedRequest, res: Response) {
    const admin = req.adminUser!;
    const rawToken = (req.headers["x-admin-token"] as string | undefined) || undefined;
    const verification = await verifyAdminModeToken(admin.id, admin.email, rawToken);
    const remainingSeconds =
      verification.valid && verification.expiresAt
        ? Math.max(0, Math.floor((verification.expiresAt - Date.now()) / 1000))
        : 0;
    return res.status(200).json({
      eligible: true,
      adminEmail: admin.email,
      modeActive: verification.valid,
      issuedAt: verification.valid ? verification.issuedAt ?? null : null,
      expiresAt: verification.valid ? verification.expiresAt ?? null : null,
      remainingSeconds,
    });
  }

  static async requestAdminOtp(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const admin = req.adminUser!;
      const existing = await getStoredAdminOtp(admin.id);
      const now = Date.now();
      if (existing && now - existing.lastSentAt < ADMIN_OTP_COOLDOWN_MS) {
        const waitSec = Math.ceil((ADMIN_OTP_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
        return res.status(429).json({
          message: `Please wait ${waitSec}s before requesting another Admin verification code.`,
          retryAfterSeconds: waitSec,
        });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = hashAdminOtp(otp, salt);
      const record: StoredAdminOtp = {
        salt,
        hash,
        expiresAt: now + ADMIN_OTP_TTL_SECONDS * 1000,
        attempts: 0,
        lastSentAt: now,
      };
      await saveStoredAdminOtp(admin.id, record);

      const meta = extractAdminRequestMeta(req);
      const emailResult = await EmailService.sendAdminSecurityOtpEmail(
        admin.email,
        admin.name,
        otp,
        meta,
      );

      if (!emailResult.success) {
        await clearStoredAdminOtp(admin.id);
        return res.status(502).json({
          message: "Failed to dispatch Admin OTP email. Check server mail configuration.",
        });
      }

      return res.status(200).json({
        message: `High-security verification code sent to ${admin.email}.`,
        expiresInSeconds: ADMIN_OTP_TTL_SECONDS,
        cooldownSeconds: Math.ceil(ADMIN_OTP_COOLDOWN_MS / 1000),
      });
    } catch (error: any) {
      console.error("AdminController.requestAdminOtp Error:", sanitizeErrorForLog(error).message);
      return res.status(500).json({ message: "Failed to issue Admin verification code." });
    }
  }

  static async verifyAdminOtp(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const admin = req.adminUser!;
      const rawCode = String(req.body?.code || req.body?.otp || "").trim();
      if (!/^\d{6}$/.test(rawCode)) {
        return res.status(400).json({ message: "Enter a valid 6-digit verification code." });
      }

      const stored = await getStoredAdminOtp(admin.id);
      if (!stored) {
        return res.status(400).json({
          message: "Verification code expired or not requested. Request a new code.",
        });
      }

      if (stored.attempts >= MAX_OTP_ATTEMPTS) {
        await clearStoredAdminOtp(admin.id);
        return res.status(429).json({
          message: "Too many failed attempts. Please request a fresh Admin OTP code.",
        });
      }

      const expectedBuf = Buffer.from(stored.hash, "hex");
      const candidateBuf = Buffer.from(hashAdminOtp(rawCode, stored.salt), "hex");
      const matched =
        expectedBuf.length === candidateBuf.length &&
        crypto.timingSafeEqual(expectedBuf, candidateBuf);

      if (!matched) {
        const nextAttempts = stored.attempts + 1;
        if (nextAttempts >= MAX_OTP_ATTEMPTS) {
          await clearStoredAdminOtp(admin.id);
        } else {
          await saveStoredAdminOtp(admin.id, { ...stored, attempts: nextAttempts });
        }
        return res.status(401).json({
          message: `Invalid verification code (${Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts)} attempts remaining).`,
        });
      }

      await clearStoredAdminOtp(admin.id);
      const session = await issueAdminModeToken({ id: admin.id, email: admin.email });
      const meta = extractAdminRequestMeta(req);

      EmailService.sendAdminAuditAlertEmail(admin.email, admin.name, {
        action: "Admin Mode Activated",
        summary: "Root admin privilege elevation succeeded via 6-digit OTP verification.",
        details: {
          "Session Token ID": session.jti.slice(0, 8),
          "Validity Window": "2 hours (auto-revoked on Student Mode switch)",
        },
        meta,
      }).catch(() => {});

      return res.status(200).json({
        mode: "admin",
        adminToken: session.token,
        expiresInSeconds: session.expiresInSeconds,
        issuedAt: session.issuedAt,
        expiresAt: session.expiresAt,
      });
    } catch (error: any) {
      console.error("AdminController.verifyAdminOtp Error:", sanitizeErrorForLog(error).message);
      return res.status(500).json({ message: "Failed to verify Admin OTP." });
    }
  }

  static async exitAdminMode(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const admin = req.adminUser!;
      const rawToken = (req.headers["x-admin-token"] as string | undefined) || undefined;
      const revoked = await revokeAdminModeToken(admin.id, rawToken);
      if (revoked) {
        EmailService.sendAdminAuditAlertEmail(admin.email, admin.name, {
          action: "Admin Mode Exited",
          summary: "Switched back to Student Mode and revoked elevated Admin Mode token.",
          details: { Mode: "Student Mode" },
          meta: extractAdminRequestMeta(req),
        }).catch(() => {});
      }
      return res.status(200).json({ mode: "student", revoked });
    } catch {
      return res.status(200).json({ mode: "student" });
    }
  }

  static async getAppStats(_req: AdminAuthenticatedRequest, res: Response) {
    try {
      const now = new Date();
      const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      const [
        totalUsers,
        googleUsers,
        usersWithPassword,
        active24hRows,
        active7dRows,
        fcmSessionRows,
        totalSemesters,
        totalAttendanceLogs,
        totalClassrooms,
        activeBannersCount,
        deptRows,
        versionSessionRows,
      ] = await Promise.all([
        prisma.user.count({ where: { deletedAt: null } }),
        prisma.user.count({ where: { deletedAt: null, googleId: { not: null } } }),
        prisma.user.count({ where: { deletedAt: null, passwordHash: { not: null } } }),
        prisma.refreshToken.findMany({
          where: { lastActive: { gte: dayAgo }, user: { deletedAt: null } },
          select: { userId: true },
          distinct: ["userId"],
        }),
        prisma.refreshToken.findMany({
          where: { lastActive: { gte: weekAgo }, user: { deletedAt: null } },
          select: { userId: true },
          distinct: ["userId"],
        }),
        prisma.refreshToken.findMany({
          where: {
            fcmToken: { not: null },
            expiresAt: { gt: now },
            user: { deletedAt: null },
          },
          select: { userId: true, fcmToken: true },
        }),
        prisma.semester.count(),
        prisma.attendance.count(),
        prisma.classroom.count(),
        prisma.appBanner.count({
          where: {
            isActive: true,
            startsAt: { lte: now },
            OR: [{ endsAt: null }, { endsAt: { gte: now } }],
          },
        }),
        prisma.user.groupBy({
          by: ["department"],
          where: { deletedAt: null, department: { not: null } },
          _count: { id: true },
          orderBy: { _count: { id: "desc" } },
          take: 8,
        }),
        prisma.refreshToken.findMany({
          where: { expiresAt: { gt: now }, user: { deletedAt: null } },
          select: { browser: true, os: true },
        }),
      ]);

      const distinctFcmUsers = new Set<string>();
      const distinctFcmTokens = new Set<string>();
      for (const row of fcmSessionRows) {
        const tok = String(row.fcmToken || "").trim();
        if (tok) {
          distinctFcmUsers.add(row.userId);
          distinctFcmTokens.add(tok);
        }
      }

      const versionMap = new Map<string, number>();
      for (const s of versionSessionRows) {
        const browserStr = String(s.browser || "");
        const verMatch = browserStr.match(/v?(\d+\.\d+\.\d+)/i);
        const label = verMatch ? `v${verMatch[1]}` : s.os === "android" ? "Android (legacy)" : "Web Browser";
        versionMap.set(label, (versionMap.get(label) || 0) + 1);
      }

      const versionBreakdown = Array.from(versionMap.entries())
        .map(([version, sessions]) => ({ version, sessions }))
        .sort((a, b) => b.sessions - a.sessions)
        .slice(0, 8);

      return res.status(200).json({
        totalUsers,
        googleUsers,
        usersWithPassword,
        activeUsers24h: active24hRows.length,
        activeUsers7d: active7dRows.length,
        activeFcmDevices: distinctFcmTokens.size,
        usersWithPushEnabled: distinctFcmUsers.size,
        totalSemesters,
        totalAttendanceLogs,
        totalClassrooms,
        activeBannersCount,
        topDepartments: deptRows.map((d) => ({
          department: d.department || "Unspecified",
          count: d._count.id,
        })),
        versionBreakdown,
      });
    } catch (error: any) {
      console.error("AdminController.getAppStats Error:", error);
      return res.status(500).json({ message: "Failed to load admin analytics." });
    }
  }

  static async listUsersForAdmin(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const search = String(req.query.search || "").trim();
      const limit = Math.min(500, Math.max(10, parseInt(String(req.query.limit || "200"), 10) || 200));

      const where: any = { deletedAt: null };
      if (search) {
        where.OR = [
          { email: { contains: search, mode: "insensitive" } },
          { name: { contains: search, mode: "insensitive" } },
          { rollNumber: { contains: search, mode: "insensitive" } },
          { department: { contains: search, mode: "insensitive" } },
        ];
      }

      const now = new Date();
      const users = await prisma.user.findMany({
        where,
        take: limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          email: true,
          rollNumber: true,
          department: true,
          batch: true,
          autoTerminateMonths: true,
          hasTakenAppTour: true,
          createdAt: true,
          refreshTokens: {
            where: { expiresAt: { gt: now } },
            orderBy: { lastActive: "desc" },
            select: {
              id: true,
              fcmToken: true,
              lastActive: true,
              browser: true,
              os: true,
              deviceType: true,
              location: true,
            },
          },
        },
      });

      return res.status(200).json({
        users: users.map((u) => {
          const activeFcmDevices = u.refreshTokens.filter((t) => Boolean(t.fcmToken)).length;
          const devices = u.refreshTokens.map((t) => ({
            id: t.id,
            name: `${t.browser || t.deviceType || "App"} on ${t.os || "Device"}`,
            os: t.os || null,
            browser: t.browser || null,
            deviceType: t.deviceType || null,
            location:
              t.location && t.location !== "Unknown Location" ? t.location : null,
            hasFcm: Boolean(t.fcmToken),
            lastActiveAt: t.lastActive,
          }));
          const latestToken = u.refreshTokens[0] || null;
          const latestDevice = devices[0]?.name || null;
          return {
            id: u.id,
            name: u.name,
            email: u.email,
            rollNumber: u.rollNumber,
            department: u.department,
            batch: u.batch,
            autoTerminateMonths: u.autoTerminateMonths,
            hasTakenAppTour: Boolean(u.hasTakenAppTour),
            createdAt: u.createdAt,
            activePushDevices: activeFcmDevices,
            activeSessionsCount: u.refreshTokens.length,
            lastActiveAt: latestToken ? latestToken.lastActive : null,
            latestDevice,
            latestLocation: latestToken?.location || null,
            devices,
            isRootAdmin: isRootAdminEmail(u.email),
          };
        }),
      });
    } catch (error: any) {
      console.error("AdminController.listUsersForAdmin Error:", error);
      return res.status(500).json({ message: "Failed to load user directory." });
    }
  }

  static async getFeedbackLogs(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
      const skip = (page - 1) * limit;

      const [feedbacks, total] = await Promise.all([
        prisma.feedback.findMany({
          skip,
          take: limit,
          orderBy: { createdAt: "desc" },
          include: {
            user: {
              select: { name: true, email: true, rollNumber: true, role: true }
            }
          }
        }),
        prisma.feedback.count()
      ]);

      // Strip out the heavy encryptedDbDump from the listing to save bandwidth
      const sanitizedFeedbacks = feedbacks.map(f => {
        const { encryptedDbDump, ...rest } = f;
        return {
          ...rest,
          hasDbDump: !!encryptedDbDump
        };
      });

      res.json({
        feedbacks: sanitizedFeedbacks,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit)
        }
      });
    } catch (error: any) {
      console.error("AdminController.getFeedbackLogs Error:", error);
      res.status(500).json({ message: "Failed to fetch feedback logs" });
    }
  }

  static async downloadDecryptedLog(req: AuthenticatedRequest, res: Response) {
    try {
      const id = req.params.id as string;

      const feedback = await prisma.feedback.findUnique({
        where: { id }
      });

      if (!feedback) {
        return res.status(404).json({ message: "Feedback not found" });
      }

      if (!feedback.encryptedDbDump) {
        return res.status(404).json({ message: "No encrypted logs attached to this feedback" });
      }

      const key = process.env.LOG_ENCRYPTION_KEY;
      if (!key || key.length !== 32) {
        throw new Error("Server configuration error: LOG_ENCRYPTION_KEY is missing or invalid.");
      }

      const encryptedBuffer = Buffer.from(feedback.encryptedDbDump, "base64");

      // The first 16 bytes are the IV
      const iv = encryptedBuffer.slice(0, 16);
      const encryptedData = encryptedBuffer.slice(16);

      const decipher = crypto.createDecipheriv("aes-256-cbc", Buffer.from(key), iv);
      const decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="logs_${feedback.id}.zip"`);
      res.send(decrypted);

    } catch (error: any) {
      console.error("AdminController.downloadDecryptedLog Error:", error);
      res.status(500).json({ message: "Failed to decrypt and download logs" });
    }
  }

  static async previewBroadcast(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const {
        title,
        body,
        imageUrl,
        route,
        targetCondition = "all",
        includeUserIds,
        includeEmails,
        excludeUserIds,
        excludeEmails,
      } = req.body || {};

      const { PushNotificationService } = await import("../services/push_notification.service");
      const preview = await PushNotificationService.resolveBroadcastRecipients({
        targetCondition,
        adminUserId: req.adminUser?.id,
        includeUserIds: Array.isArray(includeUserIds) ? includeUserIds : undefined,
        includeEmails: Array.isArray(includeEmails) ? includeEmails : undefined,
        excludeUserIds: Array.isArray(excludeUserIds) ? excludeUserIds : undefined,
        excludeEmails: Array.isArray(excludeEmails) ? excludeEmails : undefined,
      });

      const resolvedImageUrl = imageUrl
        ? normalizeAdminImageUrl(String(imageUrl), {
            forFcm: true,
            publicOrigin: getRequestPublicOrigin(req),
          }) || null
        : null;

      return res.status(200).json({
        totalMatchedUsers: preview.totalMatchedUsers,
        excludedUsersCount: preview.excludedUsersCount,
        excludedUsers: preview.excludedUsers,
        eligibleUsersCount: preview.eligibleUsersCount,
        pushReadyUsersCount: preview.pushReadyUsersCount,
        targetTokenCount: preview.targetTokenCount,
        sampleRecipients: preview.sampleRecipients,
        resolvedTitle: title ? resolveEmojis(String(title)).trim() : null,
        resolvedBody: body ? resolveEmojis(String(body)).trim() : null,
        resolvedImageUrl,
        resolvedRoute: route ? String(route).trim() : null,
      });
    } catch (error: any) {
      console.error("AdminController.previewBroadcast Error:", error);
      return res.status(500).json({ message: "Failed to compute broadcast preview." });
    }
  }

  static async broadcastNotification(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const {
        title,
        body,
        data,
        imageUrl,
        route,
        targetCondition = "all",
        includeUserIds,
        includeEmails,
        excludeUserIds,
        excludeEmails,
      } = req.body || {};

      if (!title || !body) {
        return res.status(400).json({ message: "Title and body are required." });
      }

      const resolvedTitle = resolveEmojis(String(title)).trim();
      const resolvedBody = resolveEmojis(String(body)).trim();

      const origin = getRequestPublicOrigin(req);
      const rawImg = imageUrl ? String(imageUrl).trim() : "";
      const safeImageUrl = rawImg
        ? normalizeAdminImageUrl(rawImg, { forFcm: true, publicOrigin: origin })
        : undefined;
      if (rawImg && !safeImageUrl) {
        return res.status(400).json({ message: "Invalid notification imageUrl scheme." });
      }

      const { PushNotificationService } = await import("../services/push_notification.service");
      const result = await PushNotificationService.broadcastFiltered({
        title: resolvedTitle,
        body: resolvedBody,
        imageUrl: safeImageUrl,
        publicOrigin: origin,
        route: route ? String(route).trim() : data?.route || data?.url || undefined,
        data: data && typeof data === "object" ? data : {},
        filters: {
          targetCondition,
          adminUserId: req.adminUser?.id,
          includeUserIds: Array.isArray(includeUserIds) ? includeUserIds : undefined,
          includeEmails: Array.isArray(includeEmails) ? includeEmails : undefined,
          excludeUserIds: Array.isArray(excludeUserIds) ? excludeUserIds : undefined,
          excludeEmails: Array.isArray(excludeEmails) ? excludeEmails : undefined,
        },
      });

      const admin = req.adminUser;
      EmailService.sendAdminAuditAlertEmail(
        admin?.email || PRIMARY_ADMIN_EMAIL,
        admin?.name || "Admin",
        {
          action: "FCM Broadcast Dispatched",
          summary: `Sent push broadcast "${resolvedTitle}" to ${result.pushReadyUsersCount} user(s) across ${result.targetTokenCount} device token(s) with ${result.excludedUsersCount} exception(s) skipped.`,
          details: {
            Title: resolvedTitle,
            Body: resolvedBody,
            Audience: String(targetCondition),
            "Target Route": result.resolvedRoute || "Default (/today)",
            "Image URL": result.resolvedImageUrl || "None",
            "Matched Users": result.totalMatchedUsers,
            "Exceptions Skipped": result.excludedUsersCount,
            "Exception Emails":
              result.excludedUsers.map((u) => u.email).slice(0, 10).join(", ") || "None",
            "Delivered Devices": `${result.successCount}/${result.targetTokenCount}`,
            "Failed Devices": result.failureCount,
            "Unlinked Dead Tokens": result.purgedTokensCount ?? 0,
            "Remaining Active Push Users": result.updatedPushReadyUsersCount ?? result.pushReadyUsersCount,
          },
          meta: extractAdminRequestMeta(req),
        },
      ).catch(() => {});

      res.json({
        message: "Broadcast dispatched successfully.",
        resolvedTitle,
        resolvedBody,
        ...result,
      });
    } catch (error: any) {
      console.error("AdminController.broadcastNotification Error:", error);
      res.status(500).json({ message: error?.message || "Failed to broadcast notification." });
    }
  }

  static async deleteUserByAdmin(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const targetUserId = String(req.params.id || "").trim();
      if (!UUID_REGEX.test(targetUserId)) {
        return res.status(400).json({ message: "Invalid user ID format." });
      }

      const rawReason = String(req.body?.reason || "admin").trim().toLowerCase();
      const reason: "inactivity" | "admin" =
        rawReason === "inactivity" ? "inactivity" : "admin";
      const note =
        typeof req.body?.note === "string" && req.body.note.trim()
          ? req.body.note.trim().slice(0, 500)
          : undefined;

      const target = await prisma.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, email: true, name: true, autoTerminateMonths: true },
      });

      if (!target) {
        return res.status(404).json({ message: "User account not found." });
      }

      if (isRootAdminEmail(target.email) || target.id === req.adminUser?.id) {
        return res.status(403).json({
          message: "Root administrator accounts cannot be terminated from this console.",
        });
      }

      const result = await UserService.deleteAccount(target.id, {
        reason,
        adminEmail: req.adminUser?.email || PRIMARY_ADMIN_EMAIL,
        note,
        throwIfMissing: true,
      });

      const admin = req.adminUser;
      EmailService.sendAdminAuditAlertEmail(
        admin?.email || PRIMARY_ADMIN_EMAIL,
        admin?.name || "Admin",
        {
          action: "User Account Terminated",
          summary: `Permanently deleted ${target.email} (${target.name}) and all linked database rows via Privilege Console (${reason === "inactivity" ? "Inactivity Termination Notice" : "Admin Termination Notice"}).`,
          details: {
            "Deleted User": target.email,
            "User Name": target.name,
            "Termination Reason":
              reason === "inactivity"
                ? `Inactivity (${EmailService.formatInactivityMonthsLabel(target.autoTerminateMonths ?? 1)})`
                : "Administrator action",
            ...(note ? { Note: note } : {}),
          },
          meta: extractAdminRequestMeta(req),
        }
      ).catch(() => {});

      return res.status(200).json({
        message: `Account ${target.email} permanently deleted and notification email dispatched.`,
        deletedUserId: result?.deletedUserId || target.id,
        email: target.email,
        reason,
      });
    } catch (error: any) {
      console.error("AdminController.deleteUserByAdmin Error:", error);
      return res.status(500).json({
        message: error?.message || "Failed to terminate user account.",
      });
    }
  }

  static async sendDemoTerminationEmails(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const targetEmail = String(
        req.body?.email || req.adminUser?.email || PRIMARY_ADMIN_EMAIL
      )
        .toLowerCase()
        .trim();

      if (!isRootAdminEmail(targetEmail)) {
        return res.status(403).json({
          message: "Demo termination emails can only be sent to verified Root Admin emails.",
        });
      }

      const now = new Date();
      const oneMonthAgo = new Date(now.getTime() - 32 * 24 * 60 * 60 * 1000);
      const adminName = req.adminUser?.name || "Naman Rai";

      const [sessionMail, accountInactivityMail, accountAdminMail] = await Promise.all([
        EmailService.sendSessionTerminatedInactivityEmail(targetEmail, {
          name: adminName,
          deviceName: "AttendX Android App on Pixel 9",
          location: "Una, Himachal Pradesh, India",
          lastActiveAt: oneMonthAgo,
          inactivityMonths: 1,
          terminatedAt: now,
          isDemo: true,
        }),
        EmailService.sendAccountTerminatedEmail(targetEmail, {
          name: adminName,
          reason: "inactivity",
          inactivityMonths: 1,
          lastActiveAt: oneMonthAgo,
          terminatedAt: now,
          isDemo: true,
        }),
        EmailService.sendAccountTerminatedEmail(targetEmail, {
          name: adminName,
          reason: "admin",
          lastActiveAt: oneMonthAgo,
          terminatedAt: now,
          adminEmail: req.adminUser?.email || PRIMARY_ADMIN_EMAIL,
          note: "Demo preview of administrator-initiated account termination notice.",
          isDemo: true,
        }),
      ]);

      return res.status(200).json({
        message: `Demo termination emails sent to ${targetEmail}.`,
        targetEmail,
        deliveries: {
          sessionInactivity: sessionMail,
          accountInactivity: accountInactivityMail,
          accountAdmin: accountAdminMail,
        },
      });
    } catch (error: any) {
      console.error("AdminController.sendDemoTerminationEmails Error:", error);
      return res.status(500).json({
        message: error?.message || "Failed to send demo termination emails.",
      });
    }
  }

  static async listAcademicTemplates(req: AuthenticatedRequest, res: Response) {
    try {
      const summary = await AcademicTemplateService.listAllTemplates();
      res.json(summary);
    } catch (error: any) {
      console.error("AdminController.listAcademicTemplates Error:", error);
      res.status(500).json({ message: error.message || "Failed to list academic templates" });
    }
  }

  static async getHolidayTemplate(req: AuthenticatedRequest, res: Response) {
    try {
      const year = parseInt(String(req.params.year), 10);
      const data = await AcademicTemplateService.getHolidayList(year);
      res.json(data);
    } catch (error: any) {
      console.error("AdminController.getHolidayTemplate Error:", error);
      res.status(500).json({ message: error.message || "Failed to load holiday template" });
    }
  }

  static async updateHolidayTemplate(req: AuthenticatedRequest, res: Response) {
    try {
      const year = parseInt(String(req.params.year), 10);
      const { fixedHolidays, restrictedHolidays, rewriteActiveSemesters = true } = req.body;
      const result = await AcademicTemplateService.upsertHolidayTemplate(
        year,
        { year, fixedHolidays, restrictedHolidays },
        req.user?.userId,
        rewriteActiveSemesters !== false
      );
      res.json({
        message: `Holiday list for ${year} updated (v${result.version}) and active semesters refreshed.`,
        ...result,
      });
    } catch (error: any) {
      console.error("AdminController.updateHolidayTemplate Error:", error);
      res.status(400).json({ message: error.message || "Failed to update holiday template" });
    }
  }

  static async getAcademicCalendarTemplate(req: AuthenticatedRequest, res: Response) {
    try {
      const year = parseInt(String(req.params.year), 10);
      const semesterType = String(req.params.semesterType).toLowerCase() as "even" | "odd";
      const data = await AcademicTemplateService.getAcademicCalendar({ year, semesterType });
      res.json(data);
    } catch (error: any) {
      console.error("AdminController.getAcademicCalendarTemplate Error:", error);
      res.status(500).json({ message: error.message || "Failed to load academic calendar template" });
    }
  }

  static async updateAcademicCalendarTemplate(req: AuthenticatedRequest, res: Response) {
    try {
      const year = parseInt(String(req.params.year), 10);
      const semesterType = String(req.params.semesterType).toLowerCase() as "even" | "odd";
      const { academicYear, events, rewriteActiveSemesters = true } = req.body;
      const result = await AcademicTemplateService.upsertAcademicCalendarTemplate(
        year,
        semesterType,
        { academicYear, semesterType, year, events },
        req.user?.userId,
        rewriteActiveSemesters !== false
      );
      res.json({
        message: `Academic calendar ${year} (${semesterType}) updated (v${result.version}) and active semesters refreshed.`,
        ...result,
      });
    } catch (error: any) {
      console.error("AdminController.updateAcademicCalendarTemplate Error:", error);
      res.status(400).json({ message: error.message || "Failed to update academic calendar template" });
    }
  }

  static async propagateAcademicTemplates(req: AuthenticatedRequest, res: Response) {
    try {
      const { kind = "all", year, semesterType } = req.body || {};
      const result = await AcademicTemplateService.propagateToMatchingSemesters({
        kind,
        year: year ? parseInt(String(year), 10) : undefined,
        semesterType: semesterType ? (String(semesterType).toLowerCase() as "even" | "odd") : undefined,
      });
      res.json({
        message: `Propagated backend templates across ${result.updatedSemesters} active semester(s) and invalidated forecast caches.`,
        ...result,
      });
    } catch (error: any) {
      console.error("AdminController.propagateAcademicTemplates Error:", error);
      res.status(500).json({ message: error.message || "Failed to propagate templates" });
    }
  }

  /**
   * Lists permanent DB-hosted admin media assets imported from Google Drive or uploaded from device.
   */
  static async listAdminMedia(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const origin = getRequestPublicOrigin(req);
      const items = await prisma.storedDocument.findMany({
        where: { type: "ADMIN_MEDIA" },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          name: true,
          mimeType: true,
          size: true,
          fileUrl: true,
          createdAt: true,
        },
      });
      return res.status(200).json({
        media: items.map((item) => ({
          id: item.id,
          name: item.name,
          mimeType: item.mimeType,
          size: item.size,
          sourceUrl: item.fileUrl,
          mediaPath: `/api/system/media/${item.id}`,
          hostedUrl: `${origin}/api/system/media/${item.id}`,
          createdAt: item.createdAt,
        })),
      });
    } catch (error: any) {
      console.error("AdminController.listAdminMedia Error:", error);
      return res.status(500).json({ message: "Failed to load admin media vault." });
    }
  }

  /**
   * Imports any public/shared Google Drive image URL or File ID into AttendX permanent DB storage,
   * bypassing third-party browser CORS/CORP blocks and returning reliable Banner & FCM URLs.
   */
  static async importGoogleDriveMedia(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const admin = req.adminUser!;
      const rawDriveInput = String(req.body?.url || req.body?.driveUrl || req.body?.fileId || "").trim();
      const customLabel = String(req.body?.name || req.body?.label || "").trim();

      const fileId = extractGoogleDriveFileId(rawDriveInput);
      if (!fileId) {
        return res.status(400).json({
          message:
            "Enter a valid Google Drive share link (drive.google.com/file/d/...) or Google Drive File ID.",
        });
      }

      const encodedId = encodeURIComponent(fileId);
      const candidateUrls = [
        `https://lh3.googleusercontent.com/d/${encodedId}`,
        `https://drive.google.com/thumbnail?id=${encodedId}&sz=w1600`,
        `https://drive.google.com/uc?export=download&id=${encodedId}`,
      ];

      let fetchedBuffer: Buffer | null = null;
      let detectedImage: { mimeType: string; ext: string } | null = null;
      let resolvedSourceUrl = candidateUrls[0];
      let sawHtmlWall = false;

      for (const candidateUrl of candidateUrls) {
        try {
          const resp = await fetch(candidateUrl, {
            method: "GET",
            redirect: "follow",
            headers: {
              "User-Agent": "AttendX-Media-Fetcher/1.0",
              Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.8",
            },
            signal: AbortSignal.timeout(12000),
          });
          if (!resp.ok) continue;

          const contentType = String(resp.headers.get("content-type") || "").toLowerCase();
          const contentLen = Number(resp.headers.get("content-length") || 0);
          if (contentLen > MAX_ADMIN_MEDIA_BYTES) {
            return res.status(413).json({
              message: "Google Drive image exceeds the 5 MB size limit.",
            });
          }

          const arrBuf = await resp.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length > MAX_ADMIN_MEDIA_BYTES) {
            return res.status(413).json({
              message: "Google Drive image exceeds the 5 MB size limit.",
            });
          }

          const validImg = detectSafeImageBuffer(buf);
          if (validImg) {
            fetchedBuffer = buf;
            detectedImage = validImg;
            resolvedSourceUrl = candidateUrl;
            break;
          }
          if (contentType.includes("text/html")) {
            sawHtmlWall = true;
          }
        } catch {
          // Try next Google Drive CDN endpoint
        }
      }

      if (!fetchedBuffer || !detectedImage) {
        return res.status(400).json({
          message: sawHtmlWall
            ? 'Google Drive returned a login/permission page. Set the file sharing in Google Drive to "Anyone with the link" -> Viewer, or use Upload File to pick it from your device Drive.'
            : "Could not load a PNG, JPEG, WEBP, or GIF image from that Google Drive link/ID.",
        });
      }

      const displayName = (customLabel || `drive_${fileId.slice(0, 12)}${detectedImage.ext}`).slice(0, 120);
      const doc = await prisma.storedDocument.create({
        data: {
          userId: admin.id,
          name: displayName,
          type: "ADMIN_MEDIA",
          mimeType: detectedImage.mimeType,
          size: fetchedBuffer.length,
          fileUrl: `https://lh3.googleusercontent.com/d/${encodedId}`,
          fileData: Uint8Array.from(fetchedBuffer),
        },
        select: { id: true, name: true, mimeType: true, size: true, createdAt: true },
      });

      const origin = getRequestPublicOrigin(req);
      const mediaPath = `/api/system/media/${doc.id}`;
      const hostedUrl = `${origin}${mediaPath}`;
      const directDriveUrl = `https://lh3.googleusercontent.com/d/${encodedId}`;

      EmailService.sendAdminAuditAlertEmail(admin.email, admin.name, {
        action: "Google Drive Image Imported",
        summary: `Imported Google Drive image "${doc.name}" into permanent Admin Media Vault.`,
        details: {
          "Media ID": doc.id,
          "Drive File ID": fileId,
          Source: resolvedSourceUrl,
          Size: `${Math.round(doc.size / 1024)} KB (${doc.mimeType})`,
          "Direct Drive CDN": directDriveUrl,
        },
        meta: extractAdminRequestMeta(req),
      }).catch(() => {});

      return res.status(201).json({
        id: doc.id,
        name: doc.name,
        mimeType: doc.mimeType,
        size: doc.size,
        fileId,
        mediaPath,
        hostedUrl,
        directDriveUrl,
        createdAt: doc.createdAt,
      });
    } catch (error: any) {
      console.error("AdminController.importGoogleDriveMedia Error:", error);
      return res.status(500).json({ message: "Failed to import Google Drive image." });
    }
  }

  /**
   * Direct file upload endpoint (works with desktop files and Android OS Drive file picker).
   */
  static async uploadAdminMedia(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const admin = req.adminUser!;
      const file = (req as any).file as { buffer: Buffer; originalname: string; mimetype: string } | undefined;
      if (!file?.buffer) {
        return res.status(400).json({ message: "Please select an image file to upload." });
      }
      if (file.buffer.length > MAX_ADMIN_MEDIA_BYTES) {
        return res.status(413).json({ message: "Image exceeds the 5 MB limit." });
      }
      const detected = detectSafeImageBuffer(file.buffer);
      if (!detected) {
        return res.status(400).json({ message: "Only valid PNG, JPEG, WEBP, or GIF images are allowed." });
      }

      const customLabel = String(req.body?.name || file.originalname || `upload${detected.ext}`).trim().slice(0, 120);
      const doc = await prisma.storedDocument.create({
        data: {
          userId: admin.id,
          name: customLabel,
          type: "ADMIN_MEDIA",
          mimeType: detected.mimeType,
          size: file.buffer.length,
          fileUrl: "uploaded:admin_media",
          fileData: Uint8Array.from(file.buffer),
        },
        select: { id: true, name: true, mimeType: true, size: true, createdAt: true },
      });

      const origin = getRequestPublicOrigin(req);
      const mediaPath = `/api/system/media/${doc.id}`;
      const hostedUrl = `${origin}${mediaPath}`;

      EmailService.sendAdminAuditAlertEmail(admin.email, admin.name, {
        action: "Admin Image Uploaded",
        summary: `Uploaded image "${doc.name}" into Admin Media Vault.`,
        details: {
          "Media ID": doc.id,
          Size: `${Math.round(doc.size / 1024)} KB (${doc.mimeType})`,
        },
        meta: extractAdminRequestMeta(req),
      }).catch(() => {});

      return res.status(201).json({
        id: doc.id,
        name: doc.name,
        mimeType: doc.mimeType,
        size: doc.size,
        mediaPath,
        hostedUrl,
        createdAt: doc.createdAt,
      });
    } catch (error: any) {
      console.error("AdminController.uploadAdminMedia Error:", error);
      return res.status(500).json({ message: "Failed to upload image." });
    }
  }

  static async deleteAdminMedia(req: AdminAuthenticatedRequest, res: Response) {
    try {
      const id = String(req.params.id || "").trim();
      if (!UUID_REGEX.test(id)) {
        return res.status(400).json({ message: "Invalid media ID." });
      }
      const deleted = await prisma.storedDocument.deleteMany({
        where: { id, type: "ADMIN_MEDIA" },
      });
      if (deleted.count === 0) {
        return res.status(404).json({ message: "Media item not found." });
      }
      return res.status(200).json({ deleted: true, id });
    } catch (error: any) {
      console.error("AdminController.deleteAdminMedia Error:", error);
      return res.status(500).json({ message: "Failed to delete media." });
    }
  }

  /**
   * Public read-only image stream exclusively for type === "ADMIN_MEDIA".
   * Never exposes private student documents.
   */
  static async servePublicAdminMedia(req: AuthenticatedRequest, res: Response) {
    try {
      const id = String(req.params.id || "").trim();
      if (!UUID_REGEX.test(id)) {
        return res.status(404).json({ message: "Not found" });
      }
      const doc = await prisma.storedDocument.findFirst({
        where: { id, type: "ADMIN_MEDIA" },
        select: { mimeType: true, fileData: true, name: true },
      });
      if (!doc || !doc.fileData) {
        return res.status(404).json({ message: "Media not found" });
      }

      const buf = Buffer.isBuffer(doc.fileData) ? doc.fileData : Buffer.from(doc.fileData);
      res.setHeader("Content-Type", doc.mimeType || "image/png");
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Cache-Control", "public, max-age=86400, immutable");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      return res.status(200).send(buf);
    } catch {
      return res.status(404).json({ message: "Media not found" });
    }
  }
}

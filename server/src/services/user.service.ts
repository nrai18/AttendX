import { prisma } from "../lib/prisma";
import { TimetableService } from "./timetable.service";
import bcrypt from "bcryptjs";
import { EmailService } from "./email.service";
import { CacheService } from "./cache.service";
import { resolveSafeUploadPath } from "../utils/fileValidation";
import { isRootAdminEmail } from "../config/admin";
import { invalidateSessionCache } from "../middleware/authenticate";

export class UserService { 

  static async deleteAccount(
    userId: string,
    options?: {
      reason?: "self" | "inactivity" | "admin";
      adminEmail?: string;
      note?: string;
      throwIfMissing?: boolean;
    }
  ) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        refreshTokens: {
          orderBy: { lastActive: "desc" },
          take: 1,
          select: { lastActive: true },
        },
      },
    });
    if (!user) {
      if (options?.throwIfMissing) {
        throw new Error("User not found");
      }
      return;
    }

    const latestActiveAt = user.refreshTokens?.[0]?.lastActive || user.createdAt;
    const fsPromises = require('fs/promises');

    // 1. Delete stored documents from filesystem (after verifying safe path)
    const docs = await prisma.storedDocument.findMany({ where: { userId } });
    for (const doc of docs) {
      const filePath = resolveSafeUploadPath(doc.fileUrl);
      if (filePath) {
        try {
          await fsPromises.unlink(filePath).catch(() => {});
        } catch(e) {}
      }
    }

    // 2. Clean up all user records atomically in leaf-to-root order
    await prisma.$transaction(async (tx) => {
      await tx.shareTransfer.deleteMany({ where: { senderUserId: userId } });
      await tx.classroomPollVote.deleteMany({
        where: {
          OR: [
            { userId },
            { poll: { OR: [{ createdById: userId }, { classroom: { createdById: userId } }] } },
          ],
        },
      });
      await tx.classroomPollOption.deleteMany({
        where: {
          poll: { OR: [{ createdById: userId }, { classroom: { createdById: userId } }] },
        },
      });
      await tx.classroomPoll.deleteMany({
        where: {
          OR: [{ createdById: userId }, { classroom: { createdById: userId } }],
        },
      });
      await tx.announcement.deleteMany({
        where: {
          OR: [{ createdById: userId }, { classroom: { createdById: userId } }],
        },
      });
      await tx.assignmentCompletion.deleteMany({
        where: {
          OR: [
            { userId },
            { assignment: { OR: [{ userId }, { subject: { userId } }, { classroom: { createdById: userId } }] } },
          ],
        },
      });
      await tx.assignment.deleteMany({
        where: { OR: [{ userId }, { subject: { userId } }, { classroom: { createdById: userId } }] },
      });
      await tx.note.deleteMany({
        where: { OR: [{ userId }, { subject: { userId } }, { classroom: { createdById: userId } }] },
      });
      await tx.export.deleteMany({
        where: { OR: [{ userId }, { semester: { userId } }, { subject: { userId } }] },
      });
      await tx.attendance.deleteMany({
        where: {
          OR: [{ userId }, { subject: { userId } }, { timetableSlot: { semester: { userId } } }],
        },
      });
      await tx.timetableOverride.deleteMany({ where: { semester: { userId } } });
      await tx.timetableSlot.deleteMany({ where: { semester: { userId } } });
      await tx.event.deleteMany({ where: { OR: [{ userId }, { semester: { userId } }] } });
      await tx.classroomMember.deleteMany({
        where: { OR: [{ userId }, { classroom: { createdById: userId } }] },
      });
      await tx.classroom.deleteMany({ where: { createdById: userId } });
      await tx.subject.deleteMany({ where: { userId } });
      await tx.semester.deleteMany({ where: { userId } });
      await tx.feedback.deleteMany({ where: { userId } });
      await tx.storedDocument.deleteMany({ where: { userId } });
      await tx.notificationPreferences.deleteMany({ where: { userId } });
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.user.delete({ where: { id: userId } });
    });

    try {
      const { invalidateSessionCache } = require("../middleware/authenticate");
      invalidateSessionCache(undefined, userId);
    } catch {}

    try {
      await CacheService.invalidateUser(userId);
    } catch (e) {}

    if (user.email) {
      const reason = options?.reason || "self";
      if (reason === "inactivity" || reason === "admin") {
        EmailService.sendAccountTerminatedEmail(user.email, {
          name: user.name,
          reason,
          inactivityMonths: user.autoTerminateMonths ?? 1,
          lastActiveAt: latestActiveAt,
          adminEmail: options?.adminEmail,
          note: options?.note,
        }).catch((err) => {
          console.error("[UserService:Email] Failed to dispatch account termination email:", err);
        });
      } else {
        EmailService.sendAccountDeletionEmail(user.email, user.name || "User").catch(console.error);
      }
    }

    return {
      deletedUserId: user.id,
      email: user.email,
      name: user.name,
    };
  }

  static async getProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        rollNumber: true,
        avatarUrl: true,
        role: true,
        department: true,
        batch: true,
        targetAttendance: true,
        theme: true,
        gender: true,
        birthday: true,
        autoTerminateMonths: true,
        passwordHash: true,
        googleId: true,
        hasTakenAppTour: true,
        createdAt: true,
      },
    });
    if (!user) throw new Error("User not found");
    const { passwordHash, ...rest } = user;
    return {
      ...rest,
      hasPassword: !!passwordHash,
      isAdminEligible: isRootAdminEmail(user.email),
    };
  }

  static async updateProfile(userId: string, data: any, keepSessionId?: string) {
    const { newPassword, oldPassword } = data || {};

    // SEC-FIX: Strictly allowlist user-editable profile fields to prevent mass assignment
    // (e.g. role escalation, email hijack, or direct passwordHash overwrite).
    const allowedFields = [
      "name",
      "rollNumber",
      "avatarUrl",
      "department",
      "batch",
      "targetAttendance",
      "theme",
      "gender",
      "birthday",
      "autoTerminateMonths",
    ] as const;

    const updateData: Record<string, any> = {};
    for (const key of allowedFields) {
      if (data && data[key] !== undefined) {
        updateData[key] = data[key];
      }
    }

    let hadExistingPassword = false;
    let targetUserEmail = "";
    let targetUserName = "";

    if (newPassword) {
      if (typeof newPassword !== "string" || newPassword.length < 6) {
        throw new Error("New password must be at least 6 characters");
      }
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new Error("User not found");

      hadExistingPassword = !!user.passwordHash;
      targetUserEmail = user.email;
      targetUserName = user.name || "Student";
      
      if (user.passwordHash) {
        if (!oldPassword) throw new Error("Current password is required to set a new password");
        const isValid = await bcrypt.compare(String(oldPassword), user.passwordHash);
        if (!isValid) throw new Error("Incorrect current password");
      }
      
      updateData.passwordHash = await bcrypt.hash(newPassword, 10);
    }

    if (updateData.birthday !== undefined) {
      if (!updateData.birthday) {
        updateData.birthday = null;
      } else {
        const rawBday = String(updateData.birthday).trim();
        const isoBday = /^\d{4}-\d{2}-\d{2}$/.test(rawBday)
          ? `${rawBday}T00:00:00.000Z`
          : rawBday;
        const parsedBday = new Date(isoBday);
        if (Number.isNaN(parsedBday.getTime())) {
          throw new Error("Invalid birthday date format.");
        }
        updateData.birthday = parsedBday;
      }
      updateData.lastBirthdayEmailSentAt = null;
    }

    if (updateData.autoTerminateMonths !== undefined) {
      if (
        updateData.autoTerminateMonths === null ||
        updateData.autoTerminateMonths === "" ||
        Number(updateData.autoTerminateMonths) === 0
      ) {
        updateData.autoTerminateMonths = null;
      } else {
        const parsedMonths = Number(updateData.autoTerminateMonths);
        if (![1, 3, 6, 12].includes(parsedMonths)) {
          throw new Error("Inactivity auto-terminate window must be Never, 1, 3, 6, or 12 months.");
        }
        updateData.autoTerminateMonths = parsedMonths;
      }
    }

    if (updateData.targetAttendance !== undefined) {
      const parsedTarget = Number(updateData.targetAttendance);
      if (!Number.isFinite(parsedTarget) || parsedTarget < 1 || parsedTarget > 100) {
        throw new Error("Target attendance must be a number between 1 and 100.");
      }
      updateData.targetAttendance = Math.round(parsedTarget);
      if (data?.resetSubjectTargets === true) {
        await prisma.subject.updateMany({
          where: { userId },
          data: { targetAttendance: null }
        });
      }
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        email: true,
        name: true,
        rollNumber: true,
        avatarUrl: true,
        role: true,
        department: true,
        batch: true,
        targetAttendance: true,
        theme: true,
        gender: true,
        birthday: true,
        autoTerminateMonths: true,
        passwordHash: true,
      },
    });

    const { passwordHash, ...rest } = updatedUser;

    if (newPassword) {
      await prisma.refreshToken.deleteMany({
        where: {
          userId,
          ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
        },
      });
      invalidateSessionCache(undefined, userId, keepSessionId);
    }

    if (newPassword && targetUserEmail) {
      const timeStr = new Date().toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      });

      if (hadExistingPassword) {
        EmailService.sendPasswordChangedEmail(targetUserEmail, targetUserName, timeStr).catch((err) => {
          console.error("[UserService:Email] Failed to dispatch password changed email:", err);
        });
      } else {
        EmailService.sendPasswordCreatedEmail(targetUserEmail, targetUserName, timeStr).catch((err) => {
          console.error("[UserService:Email] Failed to dispatch password created email:", err);
        });
      }
    }

    return {
      ...rest,
      hasPassword: !!passwordHash,
      isAdminEligible: isRootAdminEmail(updatedUser.email),
    };
  }

  static async pruneInactiveSessionsForUser(userId: string, keepSessionId?: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, name: true, autoTerminateMonths: true },
    });
    if (!user?.autoTerminateMonths || user.autoTerminateMonths <= 0) {
      return [];
    }

    const cutoffDate = new Date();
    cutoffDate.setMonth(cutoffDate.getMonth() - user.autoTerminateMonths);

    const inactive = await prisma.refreshToken.findMany({
      where: {
        userId,
        lastActive: { lt: cutoffDate },
        id: keepSessionId ? { not: keepSessionId } : undefined,
      },
      select: {
        id: true,
        browser: true,
        os: true,
        deviceType: true,
        location: true,
        lastActive: true,
      },
    });

    if (inactive.length === 0) return [];

    await prisma.refreshToken.deleteMany({
      where: { id: { in: inactive.map((t) => t.id) } },
    });

    try {
      const { invalidateSessionCache } = require("../middleware/authenticate");
      for (const t of inactive) {
        invalidateSessionCache(t.id);
      }
    } catch {}

    await CacheService.del(userId, "user:sessions").catch(() => {});

    if (user.email) {
      for (const t of inactive) {
        const deviceName = `${t.browser || t.deviceType || "App"} on ${t.os || "Device"}`;
        EmailService.sendSessionTerminatedInactivityEmail(user.email, {
          name: user.name,
          deviceName,
          location: t.location,
          lastActiveAt: t.lastActive,
          inactivityMonths: user.autoTerminateMonths,
        }).catch((err) => {
          console.error("[UserService:Email] Failed to dispatch session inactivity mail:", err);
        });
      }
    }

    return inactive.map((t) => t.id);
  }

  static async getSessions(userId: string, sessionId?: string, req?: any) {
    // Non-blocking asynchronous garbage collection in the background
    setImmediate(async () => {
      try {
        const expired = await prisma.refreshToken.findMany({
          where: {
            userId,
            expiresAt: { lt: new Date() },
            id: sessionId ? { not: sessionId } : undefined
          },
          select: { id: true }
        });

        if (expired.length > 0) {
          await prisma.refreshToken.deleteMany({ where: { id: { in: expired.map((t) => t.id) } } });
          try {
            const { invalidateSessionCache } = require("../middleware/authenticate");
            for (const t of expired) {
              invalidateSessionCache(t.id);
            }
          } catch {}
          await CacheService.del(userId, "user:sessions").catch(() => {});
        }

        await this.pruneInactiveSessionsForUser(userId, sessionId);
      } catch (error) {}
    });

    const rawSessions = await CacheService.getOrSet(userId, "user:sessions", async () => {
      const now = new Date();
      const sessions = await prisma.refreshToken.findMany({
        where: {
          userId,
          expiresAt: { gt: now }
        },
        orderBy: { lastActive: "desc" },
        select: {
          id: true,
          userAgent: true,
          ipAddress: true,
          location: true,
          deviceType: true,
          os: true,
          browser: true,
          lastActive: true,
          createdAt: true
        }
      });

      return sessions.map((s: any) => {
        let { os, browser, deviceType, location, userAgent } = s;

        // Normalize stale "web" os value stored in old sessions
        if (os === 'web') {
          os = 'Browser';
          browser = 'Browser';
          deviceType = 'desktop';
        }

        // Heal previously misclassified iOS Chrome/Safari sessions stored as macOS
        if (
          typeof userAgent === 'string' &&
          /iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent)
        ) {
          os = 'iOS';
          deviceType = /iPad/i.test(userAgent) ? 'tablet' : 'mobile';
          if (/CriOS/i.test(userAgent)) browser = 'Chrome';
          else if (/FxiOS/i.test(userAgent)) browser = 'Firefox';
          else if (/EdgiOS/i.test(userAgent)) browser = 'Microsoft Edge';
        }

        // Normalize stale "Unknown OS" or null
        if (!os || os === 'Unknown OS') {
          os = 'Unknown Device';
        }

        // If location looks like a raw geoip dump with just country code or unknown, prefer showing nothing
        if (location === 'Unknown Location' || location === ', ') {
          location = null;
        }

        return {
          ...s,
          os,
          browser,
          deviceType,
          location
        };
      });
    });

    const sessionsList = [...(rawSessions || [])];

    // Live-refresh current device location when GPS coordinates or a changed IP are present
    if (sessionId && req) {
      const currentIdx = sessionsList.findIndex((s: any) => s.id === sessionId);
      const currentSession = currentIdx !== -1 ? sessionsList[currentIdx] : null;
      const hasGpsHeaders = Boolean(req.headers?.["x-attendx-lat"] && req.headers?.["x-attendx-lon"]);
      const uaHeader = String(req.headers?.["user-agent"] || "");
      const isIosRequest = /iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|OPiOS/i.test(uaHeader);
      const realOsHeader = typeof req.headers?.["x-attendx-real-os"] === "string" ? req.headers["x-attendx-real-os"].trim() : "";
      const osOutOfSync = Boolean(
        currentSession &&
        !isIosRequest &&
        (realOsHeader === "Windows" || realOsHeader === "macOS" || realOsHeader === "Linux") &&
        currentSession.os !== realOsHeader
      );
      const appVersionHeader =
        typeof req.headers?.["x-attendx-version"] === "string"
          ? req.headers["x-attendx-version"].trim()
          : "";
      const versionOutOfSync = Boolean(
        currentSession &&
        appVersionHeader &&
        appVersionHeader !== "Unknown" &&
        typeof currentSession.browser === "string" &&
        currentSession.browser.includes("AttendX") &&
        !currentSession.browser.includes(appVersionHeader)
      );
      const forwarded = req.headers?.["x-forwarded-for"];
      const reqIp = (typeof forwarded === "string" ? forwarded.split(",")[0].trim() : req.ip) || null;
      const isPrivateOrLocalIp =
        !reqIp ||
        reqIp === "127.0.0.1" ||
        reqIp === "::1" ||
        reqIp.startsWith("192.168.") ||
        reqIp.startsWith("10.") ||
        reqIp.startsWith("172.16.");
      const ipChanged = Boolean(!isPrivateOrLocalIp && currentSession && reqIp !== currentSession.ipAddress);

      if (hasGpsHeaders || ipChanged || osOutOfSync || versionOutOfSync || (currentSession && !currentSession.location && !isPrivateOrLocalIp)) {
        try {
          const { getDeviceDetails } = require("../utils/device");
          const fresh = await getDeviceDetails(req);
          const freshLoc = fresh?.location;
          const isValidLoc =
            freshLoc &&
            freshLoc !== "Unknown Location" &&
            freshLoc !== "Local Network" &&
            !freshLoc.includes("Asia");

          const nextLoc = isValidLoc ? freshLoc : currentSession?.location;
          const nextOs = osOutOfSync ? realOsHeader : currentSession?.os;
          const nextDeviceType = osOutOfSync ? "desktop" : currentSession?.deviceType;
          const nextBrowser =
            (osOutOfSync || versionOutOfSync) && fresh?.browser
              ? fresh.browser
              : currentSession?.browser;
          const nextUa =
            (osOutOfSync || versionOutOfSync) && fresh?.userAgent
              ? fresh.userAgent
              : currentSession?.userAgent;

          if (currentSession && (nextLoc !== currentSession.location || osOutOfSync || versionOutOfSync)) {
            sessionsList[currentIdx] = {
              ...currentSession,
              location: nextLoc,
              os: nextOs,
              deviceType: nextDeviceType,
              browser: nextBrowser,
              userAgent: nextUa,
              ipAddress: fresh.ipAddress || currentSession.ipAddress,
              lastActive: new Date(),
            };
            prisma.refreshToken
              .update({
                where: { id: sessionId },
                data: {
                  location: nextLoc,
                  os: nextOs,
                  deviceType: nextDeviceType,
                  browser: nextBrowser,
                  userAgent: nextUa,
                  ipAddress: fresh.ipAddress || currentSession.ipAddress,
                  lastActive: new Date(),
                },
              })
              .then(() => CacheService.del(userId, "user:sessions"))
              .catch(() => {});
          }
        } catch {}
      }
    }

    return sessionsList.map((s: any) => ({
      ...s,
      isCurrent: s.id === sessionId
    }));
  }

  static async revokeSession(userId: string, sessionId: string) {
    const deleted = await prisma.refreshToken.deleteMany({ where: { userId, id: sessionId } });
    if (deleted.count > 0) {
      await CacheService.del(userId, "user:sessions").catch(() => {});
    }
    return { success: deleted.count > 0, count: deleted.count };
  }

  static async revokeAllOtherSessions(userId: string, currentSessionId: string) {
    const deleted = await prisma.refreshToken.deleteMany({ where: { userId, id: { not: currentSessionId } } });
    await CacheService.del(userId, "user:sessions").catch(() => {});
    return { success: true, count: deleted.count };
  }

  static async resetTimetable(userId: string) {
    // 1. Detach attendance records referencing overrides before deleting overrides,
    // and clean up timetable overrides (extra classes, cancelled, rescheduled)
    await prisma.$transaction(async (tx) => {
      await tx.attendance.updateMany({
        where: { userId, overrideId: { not: null } },
        data: { overrideId: null },
      });
      await tx.timetableOverride.deleteMany({
        where: { semester: { userId } }
      });

      // 2. Soft-archive active timetable slots by setting validUntil = now
      // This removes them from active schedule while preserving the archived timetable version
      await tx.timetableSlot.updateMany({
        where: { semester: { userId }, validUntil: null },
        data: { validUntil: new Date() }
      });
    });

    return { success: true, message: "Timetable schedule cleared and archived successfully." };
  }

  static async resetEvents(userId: string) {
    await prisma.event.deleteMany({
      where: {
        OR: [
          { userId },
          { semester: { userId } }
        ]
      }
    });
    return { success: true, message: "Events cleared successfully." };
  }

  static async resetData(userId: string) {
    const fsPromises = require('fs/promises');
    const path = require('path');

    // 1. Fetch document paths and trigger async filesystem unlinks concurrently
    const docs = await prisma.storedDocument.findMany({ where: { userId }, select: { fileUrl: true } });
    const unlinkPromises = docs.map((doc: any) => {
      const filePath = resolveSafeUploadPath(doc.fileUrl);
      if (filePath) {
        return fsPromises.unlink(filePath).catch((e: any) => {
          if (e.code !== 'ENOENT') console.error("Failed to delete physical file during reset:", e);
        });
      }
      return Promise.resolve();
    });

    // Stage 1 (Parallel): Delete leaves & child rows that have foreign keys pointing to other tables
    await Promise.all([
      Promise.allSettled(unlinkPromises),
      prisma.storedDocument.deleteMany({ where: { userId } }),
      prisma.shareTransfer.deleteMany({ where: { senderUserId: userId } }),
      prisma.export.deleteMany({ where: { userId } }),
      prisma.attendance.deleteMany({ where: { userId } }),
      prisma.assignmentCompletion.deleteMany({ where: { userId } }),
      prisma.classroomMember.deleteMany({ where: { userId } }),
    ]);

    // Stage 2 (Parallel): Tables unblocked by Stage 1 (attendance & completions gone)
    await Promise.all([
      prisma.timetableOverride.deleteMany({ where: { semester: { userId } } }),
      prisma.assignment.deleteMany({ where: { OR: [{ userId }, { classroom: { createdById: userId } }] } }),
      prisma.note.deleteMany({ where: { OR: [{ userId }, { classroom: { createdById: userId } }] } }),
      prisma.event.deleteMany({ where: { OR: [{ userId }, { semester: { userId } }] } }),
    ]);

    // Stage 3 (Parallel): Tables unblocked by Stage 2 (overrides, assignments, notes gone)
    await Promise.all([
      prisma.timetableSlot.deleteMany({ where: { semester: { userId } } }),
      prisma.classroom.deleteMany({ where: { createdById: userId } }).catch(() => {}),
    ]);

    // Stage 4: Delete subjects (unblocked by timetableSlots, overrides, attendance)
    await prisma.subject.deleteMany({ where: { userId } });

    // Stage 5 (Parallel): Delete semesters, reset user flags, and invalidate caches
    await Promise.all([
      prisma.semester.deleteMany({ where: { userId } }),
      prisma.user.update({
        where: { id: userId },
        data: {
          hasUsedVoiceMode: false,
          hasUsedPredictive: false,
          hasUsedPeerSync: false,
          onboardingDismissed: false,
          targetAttendance: 75,
        }
      }),
      CacheService.invalidateUser(userId),
    ]);

    return { success: true, message: "All app data reset successfully." };
  }

  static async resetSubjectAttendance(userId: string, subjectIds: string[]) {
    const overridesToDelete = await prisma.timetableOverride.findMany({
      where: {
        semester: { userId },
        OR: [
          { subjectId: { in: subjectIds } },
          { originalSlot: { subjectId: { in: subjectIds } } },
        ],
      },
      select: { id: true },
    });
    const overrideIds = overridesToDelete.map((o) => o.id);

    await prisma.attendance.deleteMany({
      where: {
        userId,
        OR: [
          { subjectId: { in: subjectIds } },
          ...(overrideIds.length > 0 ? [{ overrideId: { in: overrideIds } }] : []),
        ],
      },
    });

    // Clean up extra classes and slot overrides for these subjects to prevent phantom rows
    if (overrideIds.length > 0) {
      await prisma.timetableOverride.deleteMany({
        where: { id: { in: overrideIds } },
      });
    }

    return { success: true, message: "Subject attendance reset successfully." };
  }

  static async resetAllAttendance(userId: string) {
    await prisma.attendance.deleteMany({
      where: { userId },
    });

    // Also clear all timetable overrides (extra classes, cancelled, rescheduled)
    await prisma.timetableOverride.deleteMany({
      where: { semester: { userId } },
    });

    return { success: true, message: "All attendance records reset successfully." };
  }
}

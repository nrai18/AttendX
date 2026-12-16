import { Response } from "express";
import { UserService } from "../services/user.service";
import { AuthenticatedRequest } from "../middleware/authenticate";
import { CacheService } from "../services/cache.service";
import { prisma } from "../lib/prisma";
import { clearRefreshCookie } from "../utils/cookie";

export class UserController { 

  static async deleteAccount(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      await UserService.deleteAccount(userId);
      const { invalidateSessionCache } = require("../middleware/authenticate");
      invalidateSessionCache(undefined, userId);
      await CacheService.invalidateUser(userId);
      // Ensure the refresh token cookie is cleared if they delete themselves
      clearRefreshCookie(res);
      res.status(200).json({ message: "Account deleted permanently" });
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to delete account" });
    }
  }

  static async getMe(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const user = await UserService.getProfile(userId);
      res.status(200).json(user);
    } catch (error: any) {
      res.status(404).json({ message: error.message });
    }
  }

  static async getAvatarData(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const user = await UserService.getProfile(userId);
      const rawUrl = String(user?.avatarUrl || "").trim();
      if (!rawUrl || rawUrl === "null") {
        return res.status(404).json({ message: "No avatar configured" });
      }
      if (rawUrl.startsWith("data:image/")) {
        return res.status(200).json({ dataUrl: rawUrl });
      }
      if (!/^https:\/\//i.test(rawUrl)) {
        return res.status(400).json({ message: "Unsupported avatar URL" });
      }
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        return res.status(400).json({ message: "Invalid avatar URL" });
      }
      const host = parsedUrl.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host.endsWith(".local") ||
        host.endsWith(".internal") ||
        /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]|fe80:|fc00:|fd00:)/i.test(host)
      ) {
        return res.status(403).json({ message: "Forbidden avatar host" });
      }
      const dns = await import("dns/promises");
      const net = await import("net");
      const isPrivateIp = (ip: string): boolean => {
        if (net.isIPv4(ip)) {
          const [a, b] = ip.split(".").map(Number);
          return (
            a === 10 ||
            a === 127 ||
            a === 0 ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 100 && b >= 64 && b <= 127)
          );
        }
        const norm = ip.toLowerCase();
        return norm === "::1" || norm === "::" || norm.startsWith("fe80:") || norm.startsWith("fc") || norm.startsWith("fd");
      };
      try {
        const records = await dns.lookup(host, { all: true });
        if (!records.length || records.some((r) => isPrivateIp(r.address))) {
          return res.status(403).json({ message: "Forbidden avatar host" });
        }
      } catch {
        return res.status(400).json({ message: "Could not resolve avatar host" });
      }

      const upstream = await fetch(parsedUrl.toString(), {
        headers: { "User-Agent": "AttendX-Avatar-Cache/1.0" },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (!upstream.ok) {
        return res.status(502).json({ message: "Failed to fetch upstream avatar" });
      }
      const contentType = upstream.headers.get("content-type") || "image/jpeg";
      if (!contentType.startsWith("image/")) {
        return res.status(400).json({ message: "Upstream resource is not an image" });
      }
      const arrayBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      if (buf.length === 0 || buf.length > 2 * 1024 * 1024) {
        return res.status(413).json({ message: "Avatar payload size out of bounds" });
      }
      const dataUrl = `data:${contentType.split(";")[0]};base64,${buf.toString("base64")}`;
      return res.status(200).json({ dataUrl });
    } catch (error: any) {
      return res.status(500).json({ message: error?.message || "Failed to cache avatar" });
    }
  }
  static async getOnboardingStatus(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;

      const statusPayload = await CacheService.getOrSet(userId, "onboarding:status", async () => {
        const [activeSemester, user] = await Promise.all([
          prisma.semester.findFirst({ where: { userId, isActive: true }, select: { id: true } }),
          CacheService.getOrSet<any>(userId, "user:record", () =>
            prisma.user.findUnique({ where: { id: userId } })
          ),
        ]);
        const hasSemester = !!activeSemester;

        let hasSubjects = false;
        let hasTimetable = false;
        let hasCalendar = false;
        let hasAttendance = false;

        const [firstAtt, attLoggedCache, soundConfigured, firstClassroom] = await Promise.all([
          prisma.attendance.findFirst({ where: { userId }, select: { id: true } }),
          CacheService.getOrSet(userId, "pref:has_attendance", async () => false),
          CacheService.getOrSet(userId, "pref:sound_effects", async () => false),
          prisma.classroomMember.findFirst({ where: { userId }, select: { id: true } }),
        ]);
        hasAttendance = !!firstAtt || Boolean(attLoggedCache);

        if (hasSemester) {
          const [firstSub, firstSlot, firstEv] = await Promise.all([
            prisma.subject.findFirst({ where: { semesterId: activeSemester.id }, select: { id: true } }),
            prisma.timetableSlot.findFirst({ where: { semesterId: activeSemester.id, validUntil: null }, select: { id: true } }),
            prisma.event.findFirst({ where: { semesterId: activeSemester.id }, select: { id: true } }),
          ]);

          hasSubjects = !!firstSub;
          hasTimetable = !!firstSlot;
          hasCalendar = !!firstEv;
        } else {
          const anySub = await prisma.subject.findFirst({ where: { userId }, select: { id: true } });
          hasSubjects = !!anySub;
        }

        return {
          hasSemester,
          hasSubjects,
          hasTimetable,
          hasCalendar,
          hasAttendance,
          hasUsedVoiceMode: user?.hasUsedVoiceMode ?? false,
          hasUsedPredictive: user?.hasUsedPredictive ?? false,
          hasUsedPeerSync: user?.hasUsedPeerSync ?? false,
          hasConfiguredSound: Boolean(soundConfigured),
          hasJoinedClassroom: !!firstClassroom,
          onboardingDismissed: user?.onboardingDismissed ?? false,
          hasTakenAppTour: user?.hasTakenAppTour ?? false,
        };
      });

      res.status(200).json(statusPayload);
    } catch (error: any) {
      console.error("[UserController.getOnboardingStatus] Failed to fetch onboarding status:", error);
      res.status(500).json({ message: error.message || "Failed to fetch onboarding status" });
    }
  }

  static async updateOnboardingStatus(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const { hasUsedVoiceMode, hasUsedPredictive, hasUsedPeerSync, onboardingDismissed, hasTakenAppTour, step } = req.body;

      const dataToUpdate: any = {};
      if (hasUsedVoiceMode !== undefined) dataToUpdate.hasUsedVoiceMode = !!hasUsedVoiceMode;
      if (hasUsedPredictive !== undefined) dataToUpdate.hasUsedPredictive = !!hasUsedPredictive;
      if (hasUsedPeerSync !== undefined) dataToUpdate.hasUsedPeerSync = !!hasUsedPeerSync;
      if (onboardingDismissed !== undefined) dataToUpdate.onboardingDismissed = !!onboardingDismissed;
      if (hasTakenAppTour !== undefined) dataToUpdate.hasTakenAppTour = !!hasTakenAppTour;

      if (step === "attendance" || step === "onboarding_attendance") {
        await CacheService.set(userId, "pref:has_attendance", true);
      }
      if (step === "voice_mode" || step === "onboarding_voice_mode") dataToUpdate.hasUsedVoiceMode = true;
      if (step === "predictive" || step === "onboarding_predictive") dataToUpdate.hasUsedPredictive = true;
      if (step === "peer_sync" || step === "onboarding_peer_sync") dataToUpdate.hasUsedPeerSync = true;
      if (step === "sound_effects" || step === "onboarding_sound_effects") {
        await CacheService.set(userId, "pref:sound_effects", true);
      }
      if (step === "dismiss") dataToUpdate.onboardingDismissed = true;
      if (step === "app_tour") dataToUpdate.hasTakenAppTour = true;

      let updatedUser: any = null;
      if (Object.keys(dataToUpdate).length > 0) {
        updatedUser = await prisma.user.update({
          where: { id: userId },
          data: dataToUpdate,
          select: {
            hasUsedVoiceMode: true,
            hasUsedPredictive: true,
            hasUsedPeerSync: true,
            onboardingDismissed: true,
            hasTakenAppTour: true,
          }
        });
      } else {
        updatedUser = await prisma.user.findUnique({
          where: { id: userId },
          select: {
            hasUsedVoiceMode: true,
            hasUsedPredictive: true,
            hasUsedPeerSync: true,
            onboardingDismissed: true,
            hasTakenAppTour: true,
          }
        });
      }

      // Invalidate onboarding and user record caches immediately so stale data is never served
      await Promise.all([
        CacheService.del(userId, "onboarding:status"),
        CacheService.del(userId, "user:record"),
      ]);

      const [firstAtt, attLoggedCache, soundConfigured] = await Promise.all([
        prisma.attendance.findFirst({ where: { userId }, select: { id: true } }),
        CacheService.getOrSet(userId, "pref:has_attendance", async () => false),
        CacheService.getOrSet(userId, "pref:sound_effects", async () => false),
      ]);
      const hasAttendance = !!firstAtt || Boolean(attLoggedCache);

      res.status(200).json({
        success: true,
        ...updatedUser,
        hasAttendance,
        hasConfiguredSound: Boolean(soundConfigured),
      });
    } catch (error: any) {
      console.error("[UserController.updateOnboardingStatus] Failed to update onboarding status:", error);
      res.status(500).json({ message: error.message || "Failed to update onboarding status" });
    }
  }

  static async updateMe(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const sessionId = req.user!.sessionId;
      
      const { fcmToken, ...userData } = req.body;
      
      if (fcmToken !== undefined) {
        const normalizedToken = typeof fcmToken === 'string' && fcmToken.trim() ? fcmToken.trim() : null;
        if (normalizedToken) {
          await prisma.refreshToken.updateMany({
            where: {
              fcmToken: normalizedToken,
              ...(sessionId ? { id: { not: sessionId } } : { userId: { not: userId } }),
            },
            data: { fcmToken: null }
          });
        }
        if (sessionId) {
          await prisma.refreshToken.updateMany({
            where: { id: sessionId },
            data: { fcmToken: normalizedToken }
          });
        } else {
          const latestSession = await prisma.refreshToken.findFirst({
            where: { userId },
            orderBy: { lastActive: 'desc' },
          });
          if (latestSession) {
            await prisma.refreshToken.update({
              where: { id: latestSession.id },
              data: { fcmToken: normalizedToken }
            });
          }
        }
      }

      if (Object.keys(userData).length > 0) {
        const updatedUser = await UserService.updateProfile(userId, userData, req.user!.sessionId);
        await CacheService.invalidateUser(userId);
        res.status(200).json(updatedUser);
      } else {
        const updatedUser = await UserService.getProfile(userId);
        res.status(200).json(updatedUser);
      }
    } catch (error: any) {
      res.status(400).json({ message: error.message });
    }
  }

  static async resetData(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const result = await UserService.resetData(userId);
      await CacheService.invalidateUser(userId);
      res.status(200).json(result);
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to reset app data" });
    }
  }

  static async resetSubjectAttendance(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const { subjectIds } = req.body;
      if (
        !subjectIds ||
        !Array.isArray(subjectIds) ||
        subjectIds.length === 0 ||
        !subjectIds.every((id) => typeof id === "string" && id.trim().length > 0)
      ) {
        return res.status(400).json({ message: "Invalid or empty subjectIds array" });
      }
      const cleanIds = subjectIds.map((id: string) => id.trim());
      const result = await UserService.resetSubjectAttendance(userId, cleanIds);
      await CacheService.invalidateUser(userId);
      res.status(200).json(result);
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to reset subject attendance" });
    }
  }

  static async resetAllAttendance(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const result = await UserService.resetAllAttendance(userId);
      await CacheService.invalidateUser(userId);
      res.status(200).json(result);
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to reset all attendance" });
    }
  }

  static async resetTimetable(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const result = await UserService.resetTimetable(userId);
      await CacheService.invalidateUser(userId);
      res.status(200).json(result);
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to reset timetable" });
    }
  }

  static async resetEvents(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const result = await UserService.resetEvents(userId);
      await CacheService.invalidateUser(userId);
      res.status(200).json(result);
    } catch (error: any) {
      res.status(500).json({ message: error.message || "Failed to reset events" });
    }
  }

  static async getSessions(req: AuthenticatedRequest, res: Response) { 
    try {
      const userId = req.user!.userId;
      const sessionId = req.user!.sessionId;
      const sessions = await UserService.getSessions(userId, sessionId, req);
      res.status(200).json(sessions);
    } catch (error: any) {
      console.error("[UserController.getSessions] Failed to fetch user sessions:", error);
      res.status(500).json({ message: error.message || "Failed to fetch user sessions" });
    }
  }

  static async revokeAllOtherSessions(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      let sessionIdToKeep = req.user!.sessionId;
      
      // Safety check: Ensure we don't accidentally revoke the session tied to the user's current refresh cookie
      // This happens if a user logs in twice in different tabs, but clicks 'Terminate' using an older access token
      const refreshToken = req.cookies?.refreshToken || req.body?.refreshToken;
      if (typeof refreshToken === "string" && refreshToken.trim()) {
         try {
           const { AuthService } = require("../services/auth.service");
           const hashedRefresh = await AuthService.hashToken(refreshToken.trim());
           const tokenRecord = await prisma.refreshToken.findUnique({ where: { token: hashedRefresh } });
           if (tokenRecord && tokenRecord.userId === userId) {
             sessionIdToKeep = tokenRecord.id;
           }
         } catch(e) {}
      }

      if (!sessionIdToKeep) {
        return res.status(400).json({ message: "Current session context missing. Please sign in again." });
      }
      const result = await UserService.revokeAllOtherSessions(userId, sessionIdToKeep);
      const { invalidateSessionCache } = require("../middleware/authenticate");
      invalidateSessionCache(undefined, userId, sessionIdToKeep);
      res.status(200).json(result);
    } catch (error: any) {
      console.error("[UserController.revokeAllOtherSessions] Failed to revoke sessions:", error);
      res.status(500).json({ message: error.message || "Failed to revoke sessions" });
    }
  }

  static async revokeSession(req: AuthenticatedRequest, res: Response) {
    try {
      const userId = req.user!.userId;
      const sessionId = req.params.sessionId as string;
      const result = await UserService.revokeSession(userId, sessionId);
      if (result.count === 0) {
        return res.status(404).json({ message: "Session not found" });
      }
      const { invalidateSessionCache } = require("../middleware/authenticate");
      invalidateSessionCache(sessionId);
      res.status(200).json(result);
    } catch (error: any) {
      console.error("[UserController.revokeSession] Failed to revoke session:", error);
      res.status(500).json({ message: error.message || "Failed to revoke session" });
    }
  }
}

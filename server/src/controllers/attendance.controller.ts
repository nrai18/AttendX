import { Response } from "express";
import { AttendanceService } from "../services/attendance.service";
import { AuthenticatedRequest } from "../middleware/authenticate";
import { CacheService } from "../services/cache.service";
import { PredictiveRagService } from "../services/predictive_rag.service";
import { redisClient } from "../lib/redis";
import { prisma } from "../lib/prisma";

export class AttendanceController {
  private static getTodayIstKey(): string {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }

  static async getTodayAgenda(req: AuthenticatedRequest, res: Response) {
    const { date, force } = req.query;
    if (!date || typeof date !== "string") {
      return res.status(400).json({ message: "Date is required (YYYY-MM-DD)" });
    }

    const cacheKey = `agenda:v4:${date}:${AttendanceController.getTodayIstKey()}`;
    if (force === "true") {
      await CacheService.del(req.user!.userId, cacheKey);
    }

    const agenda = await CacheService.getOrSet(
      req.user!.userId,
      cacheKey,
      () => AttendanceService.getTodayAgenda(req.user!.userId, date)
    );
    res.json(agenda);
  }

  static async markAttendance(req: AuthenticatedRequest, res: Response) {
    const { subjectId, date, status, remarks, timetableSlotId, overrideId, attendanceId } = req.body;
    
    if (!subjectId || !date || !status) {
      return res.status(400).json({ message: "subjectId, date, and status are required" });
    }

    // SEC-M02 FIX: Input validation to prevent arbitrary string injection
    const validStatuses = ["PRESENT", "ABSENT", "CANCELLED", "OFF", "CLEAR", "NOT_MARKED", "MEDICAL", "OD"];
    if (!validStatuses.includes(status.toUpperCase())) {
      return res.status(400).json({ message: "Invalid attendance status" });
    }
    
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD" });
    }
    
    if (remarks && String(remarks).length > 200) {
      return res.status(400).json({ message: "Remarks cannot exceed 200 characters" });
    }

    const record = await AttendanceService.markAttendance(req.user!.userId, {
      subjectId,
      date,
      status,
      remarks,
      timetableSlotId,
      overrideId, attendanceId,
    });
    
    await CacheService.invalidateUser(req.user!.userId);
    res.status(200).json(record);
  }

  static async markFullDay(req: AuthenticatedRequest, res: Response) {
    const { date, status, remarks, semesterId } = req.body;
    
    if (!date || !status) {
      return res.status(400).json({ message: "date and status are required" });
    }

    const validStatuses = ["PRESENT", "ABSENT", "OFF", "CLEAR", "NOT_MARKED"];
    if (!validStatuses.includes(status.toUpperCase())) {
      return res.status(400).json({ message: "Invalid status for full day marking" });
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ message: "Invalid date format. Expected YYYY-MM-DD" });
    }

    if (remarks && String(remarks).length > 200) {
      return res.status(400).json({ message: "Remarks cannot exceed 200 characters" });
    }

    const result = await AttendanceService.markFullDay(req.user!.userId, {
      date,
      status: status.toLowerCase(),
      remarks: remarks?.trim() || undefined,
      semesterId,
    });

    await CacheService.invalidateUser(req.user!.userId);
    res.status(200).json(result);
  }

  static async getSubjectStats(req: AuthenticatedRequest, res: Response) {
    const { semesterId, force } = req.query;
    const requestedSemId = typeof semesterId === "string" && semesterId.trim() ? semesterId.trim() : undefined;
    let resolvedSemId = requestedSemId;
    if (!resolvedSemId) {
      const activeSem = await CacheService.getOrSet(req.user!.userId, "semesters:active", () =>
        prisma.semester.findFirst({ where: { userId: req.user!.userId, isActive: true } })
      );
      resolvedSemId = activeSem?.id;
    }
    const todayIst = AttendanceController.getTodayIstKey();
    const cacheKey = `stats:${resolvedSemId || "default"}:${todayIst}`;
    if (force === "true") {
      await CacheService.del(req.user!.userId, cacheKey);
      await CacheService.del(req.user!.userId, `stats:default:${todayIst}`);
      await CacheService.invalidateUser(req.user!.userId);
    }
    const stats = await CacheService.getOrSet(
      req.user!.userId,
      cacheKey,
      () => AttendanceService.getSubjectStats(req.user!.userId, resolvedSemId)
    );
    res.json(stats);
  }

  static async getSingleSubjectStats(req: AuthenticatedRequest, res: Response) {
    const { subjectId } = req.params;
    const { force } = req.query;
    const cacheKey = `singleStats:${subjectId}:${AttendanceController.getTodayIstKey()}`;
    if (force === "true") {
      await CacheService.del(req.user!.userId, cacheKey);
    }
    try {
      const stats = await CacheService.getOrSet(
        req.user!.userId,
        cacheKey,
        () => AttendanceService.getSingleSubjectStats(req.user!.userId, String(subjectId))
      );
      res.json(stats);
    } catch (error: any) {
      if (error.message === "Subject not found") {
        return res.status(404).json({ message: "Subject not found" });
      }
      console.error(error);
      res.status(500).json({ message: "Internal server error" });
    }
  }

  static async getMonthlyCalendar(req: AuthenticatedRequest, res: Response) {
    const { month, force } = req.query; // YYYY-MM
    if (!month || typeof month !== "string") {
      return res.status(400).json({ message: "month is required (YYYY-MM)" });
    }

    try {
      const userId = req.user!.userId;
      if (force === "true") {
        const freshCalendar = await AttendanceService.getMonthlyCalendar(userId, month);
        CacheService.set(userId, `calendar:v6:${month}`, freshCalendar).catch(() => {});
        return res.json(freshCalendar);
      }

      const calendar = await CacheService.getOrSet(
        userId,
        `calendar:v6:${month}`,
        () => AttendanceService.getMonthlyCalendar(userId, month)
      );
      res.json(calendar);
    } catch (error: any) {
      console.error("Calendar Error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  }

  static async getAttendanceLogs(req: AuthenticatedRequest, res: Response) {
    const { subjectId, semesterId, force } = req.query;
    const cacheKey = `logs:v4:${subjectId || 'all'}:${semesterId || 'all'}`;
    if (force === "true") {
      await CacheService.del(req.user!.userId, cacheKey);
      await CacheService.invalidateUser(req.user!.userId);
    }
    try {
      const logsData = await CacheService.getOrSet(
        req.user!.userId,
        cacheKey,
        () => AttendanceService.getAttendanceLogs(req.user!.userId, {
          subjectId: subjectId as string | undefined,
          semesterId: semesterId as string | undefined,
        })
      );
      res.json(logsData);
    } catch (error: any) {
      console.error("Get logs error:", error);
      res.status(500).json({ message: "Internal server error" });
    }
  }

  static async getPredictiveInsights(req: AuthenticatedRequest, res: Response) {
    try {
      // Force refresh parameter if user wants a fresh AI insight instead of cache
      const force = req.query.force === "true";
      if (force) {
        await CacheService.invalidateUser(req.user!.userId);
      }
      
      let insights;
      try {
        insights = await CacheService.getOrSet(
          req.user!.userId,
          `predictive_insights_v2`,
          async () => {
            const data = await PredictiveRagService.generateInsights(req.user!.userId);
            // PredictiveRagService swallows errors and returns a fake object, so detect it!
            if (data.keyReasons?.[0] === "Could not connect to Gemini API") {
              throw new Error("Gemini AI API Unavailable");
            }
            // Save a long-lived backup that survives cache invalidations (non-blocking so Redis WAN timeouts never stall response)
            if (redisClient.status === "ready") {
              redisClient.set(`backup:predictive_insights_v2:${req.user!.userId}`, JSON.stringify(data)).catch(() => {});
            }
            return data;
          }
        );
      } catch (error: any) {
        console.error("Primary predictive insights fetch failed, attempting fallback:", error.message);
        const backupData = redisClient && redisClient.status === "ready" ? await redisClient.get(`backup:predictive_insights_v2:${req.user!.userId}`) : null;
        if (backupData) {
          insights = JSON.parse(backupData);
        } else {
          throw error;
        }
      }
      res.json(insights);
    } catch (error: any) {
      console.error("Predictive insights error:", error);
      res.status(503).json({ message: "Cloud AI Insights are currently unavailable due to high demand. Please try again later." });
    }
  }
  static async updateBoundaries(req: AuthenticatedRequest, res: Response) {
    const { semesterId, startDate, endDate } = req.body;
    
    if (!semesterId || !startDate || !endDate) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    try {
      await AttendanceService.updateBoundaries(req.user!.userId, semesterId, startDate, endDate);
      await CacheService.invalidateUser(req.user!.userId);
      res.json({ message: "Boundaries updated successfully" });
    } catch (error: any) {
      if (error.message === "Semester not found or unauthorized") {
        return res.status(404).json({ message: error.message });
      }
      console.error(error);
      res.status(500).json({ message: "Internal server error" });
    }
  }
}


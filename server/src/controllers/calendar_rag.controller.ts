import { Response } from "express";
import { AuthenticatedRequest } from "../middleware/authenticate";
import { CalendarRagService } from "../services/calendar_rag.service";
import { DocumentService } from "../services/document.service";
import { EventService } from "../services/event.service";
import { CacheService } from "../services/cache.service";
import { redisClient } from "../lib/redis";
import { prisma } from "../lib/prisma";

const isRedisReady = () => redisClient.status === "ready" || redisClient.status === "connect";

function getRagCacheKey(userId: string, semesterId?: any): string {
  const sem = typeof semesterId === "string" && semesterId.trim() ? semesterId.trim() : "global";
  return `rag_cache:${userId}:${sem}`;
}

export class CalendarRagController {
  static async getCache(req: AuthenticatedRequest, res: Response) {
    try {
      if (!isRedisReady()) return res.json({ events: null });
      const data = await redisClient.get(getRagCacheKey(req.user!.userId, req.query.semesterId));
      if (data) {
        return res.json({ events: JSON.parse(data) });
      }
      return res.json({ events: null });
    } catch (e: any) {
      console.error("RAG Cache Get Error:", e);
      return res.json({ events: null });
    }
  }

  static async clearCache(req: AuthenticatedRequest, res: Response) {
    try {
      if (isRedisReady()) {
        await redisClient.del(getRagCacheKey(req.user!.userId, req.query.semesterId || req.body?.semesterId)).catch(() => {});
        await redisClient.del(`rag_cache:${req.user!.userId}`).catch(() => {});
      }
      return res.json({ message: "Cleared" });
    } catch (e: any) {
      return res.status(500).json({ error: "Failed to clear cache" });
    }
  }

  static async parseDocument(req: AuthenticatedRequest, res: Response) {
    if (!req.file) { return res.status(400).json({ error: "No file provided" }); }
    const semesterId = typeof req.body?.semesterId === "string" ? req.body.semesterId.trim() : "";
    if (semesterId) {
      const ownsSem = await prisma.semester.findFirst({
        where: { id: semesterId, userId: req.user!.userId },
        select: { id: true },
      });
      if (!ownsSem) {
        return res.status(403).json({ error: "Forbidden: Unauthorized semester access" });
      }
    }

    const { detectValidatedDocument } = require("../utils/fileValidation");
    const validated = detectValidatedDocument(req.file.buffer);
    if (!validated) {
      return res.status(400).json({ error: "Unsupported or invalid file format. Only PDF, PNG, JPEG, or WEBP files are allowed." });
    }
    
    try {
      const customGuidelines = typeof req.body?.customGuidelines === "string" ? req.body.customGuidelines : undefined;
      const includeHolidays = req.body?.includeHolidays === "true" || req.body?.includeHolidays === true;
      const events = await CalendarRagService.extractEventsFromDocument(
        req.file.buffer, 
        validated.mimeType,
        { customGuidelines, includeHolidays },
      );
      
      try {
        await DocumentService.storeDocument(req.user!.userId, req.file.buffer, req.file.originalname, validated.mimeType, "CALENDAR");
      } catch (e) {
        console.error("Failed to store calendar document", e);
      }

      if (isRedisReady()) {
        await redisClient
          .set(getRagCacheKey(req.user!.userId, semesterId), JSON.stringify(events), "EX", 24 * 60 * 60)
          .catch(() => {});
      }
      res.json({ events });
    } catch (error: any) {
      console.error("RAG Document Parse Error:", error);
      res.status(500).json({ error: error.message || "Failed to parse document" });
    }
  }

  static async saveEvents(req: AuthenticatedRequest, res: Response) {
    const { semesterId, events } = req.body;
    if (!semesterId || !events || !Array.isArray(events)) {
      return res.status(400).json({ error: "Missing required fields" });
    }
    
    try {
      const created = await EventService.saveWizardEvents(req.user!.userId, semesterId, events);
      await CacheService.invalidateUser(req.user!.userId);
      if (isRedisReady()) {
        await redisClient.del(getRagCacheKey(req.user!.userId, semesterId)).catch(() => {});
        await redisClient.del(`rag_cache:${req.user!.userId}`).catch(() => {});
      }
      res.json({ message: "Events saved successfully", events: created });
    } catch (error: any) {
      console.error("Save RAG Events Error:", error);
      res.status(500).json({ error: error.message || "Failed to save events" });
    }
  }
}

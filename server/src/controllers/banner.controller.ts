import { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { redisClient } from "../lib/redis";
import { AuthenticatedRequest } from "../middleware/authenticate";

const ACTIVE_BANNERS_CACHE_KEY = "app:banners:active";

function isRedisReady(): boolean {
  return redisClient.status === "ready" || redisClient.status === "connect";
}

async function invalidateBannerCache() {
  if (!isRedisReady()) return;
  try {
    await redisClient.del(ACTIVE_BANNERS_CACHE_KEY);
  } catch {}
}

export class BannerController {
  /**
   * Public/client endpoint returning currently active published banners.
   */
  static async getActiveBanners(_req: Request, res: Response) {
    if (isRedisReady()) {
      try {
        const cached = await redisClient.get(ACTIVE_BANNERS_CACHE_KEY);
        if (cached) {
          return res.status(200).json(JSON.parse(cached));
        }
      } catch {}
    }

    const now = new Date();
    try {
      const banners = await prisma.appBanner.findMany({
        where: {
          isActive: true,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gte: now } }],
        },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
        take: 10,
      });
      if (isRedisReady()) {
        try {
          await redisClient.set(ACTIVE_BANNERS_CACHE_KEY, JSON.stringify(banners), "EX", 60);
        } catch {}
      }
      return res.status(200).json(banners);
    } catch {
      return res.status(200).json([]);
    }
  }

  static async listAllBanners(_req: AuthenticatedRequest, res: Response) {
    const banners = await prisma.appBanner.findMany({
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
    });
    return res.status(200).json(banners);
  }

  static async createBanner(req: AuthenticatedRequest, res: Response) {
    const {
      title,
      subtitle,
      badge,
      imageUrl,
      ctaLabel,
      ctaRoute,
      animationType,
      accentColor,
      showOnce,
      isActive,
      priority,
      startsAt,
      endsAt,
    } = req.body || {};

    if (!title || String(title).trim().length === 0) {
      return res.status(400).json({ message: "Banner title is required." });
    }

    const banner = await prisma.appBanner.create({
      data: {
        title: String(title).trim(),
        subtitle: subtitle ? String(subtitle).trim() : null,
        badge: badge ? String(badge).trim() : null,
        imageUrl: imageUrl ? String(imageUrl).trim() : null,
        ctaLabel: ctaLabel ? String(ctaLabel).trim() : "Explore",
        ctaRoute: ctaRoute ? String(ctaRoute).trim() : null,
        animationType: ["dimensional_rift", "spotlight_card", "celebration"].includes(
          String(animationType || ""),
        )
          ? String(animationType)
          : "dimensional_rift",
        accentColor: accentColor ? String(accentColor).trim() : "#6ee755",
        showOnce: showOnce !== undefined ? Boolean(showOnce) : true,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        priority: Number.isFinite(Number(priority)) ? Number(priority) : 0,
        startsAt: startsAt ? new Date(startsAt) : new Date(),
        endsAt: endsAt ? new Date(endsAt) : null,
        createdBy: req.user?.userId || null,
      },
    });
    await invalidateBannerCache();
    return res.status(201).json(banner);
  }

  static async updateBanner(req: AuthenticatedRequest, res: Response) {
    const id = String(req.params.id || "");
    const existing = await prisma.appBanner.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ message: "Banner not found." });
    }

    const patch: any = {};
    const body = req.body || {};
    if (body.title !== undefined) patch.title = String(body.title).trim();
    if (body.subtitle !== undefined) patch.subtitle = body.subtitle ? String(body.subtitle).trim() : null;
    if (body.badge !== undefined) patch.badge = body.badge ? String(body.badge).trim() : null;
    if (body.imageUrl !== undefined) patch.imageUrl = body.imageUrl ? String(body.imageUrl).trim() : null;
    if (body.ctaLabel !== undefined) patch.ctaLabel = String(body.ctaLabel).trim() || "Explore";
    if (body.ctaRoute !== undefined) patch.ctaRoute = body.ctaRoute ? String(body.ctaRoute).trim() : null;
    if (body.animationType !== undefined) patch.animationType = String(body.animationType);
    if (body.accentColor !== undefined) patch.accentColor = String(body.accentColor);
    if (body.showOnce !== undefined) patch.showOnce = Boolean(body.showOnce);
    if (body.isActive !== undefined) patch.isActive = Boolean(body.isActive);
    if (body.priority !== undefined) patch.priority = Number(body.priority) || 0;
    if (body.endsAt !== undefined) patch.endsAt = body.endsAt ? new Date(body.endsAt) : null;

    const updated = await prisma.appBanner.update({ where: { id }, data: patch });
    await invalidateBannerCache();
    return res.status(200).json(updated);
  }

  static async deleteBanner(req: AuthenticatedRequest, res: Response) {
    const id = String(req.params.id || "");
    await prisma.appBanner.deleteMany({ where: { id } });
    await invalidateBannerCache();
    return res.status(200).json({ deleted: true });
  }
}

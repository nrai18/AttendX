import crypto from 'crypto';
import { Response, Request } from "express";
import { AuthenticatedRequest } from "../middleware/authenticate";
import { prisma } from "../lib/prisma";
import { redisClient } from "../lib/redis";
import { TransferService } from "../services/transfer.service";
import { PushNotificationService } from "../services/push_notification.service";

// In-memory cache to deduplicate rapid confirm-sync calls within a 2-minute window
const confirmedSyncTokens = new Map<string, number>();
// In-memory cache of recently redeemed transfer codes keyed by `${senderUserId}:${code}`
const redeemedTransferCodes = new Map<string, { redeemedAt: number; retrieverName: string | null }>();

const SYNC_TOKEN_SECRET = process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET || process.env.SESSION_SECRET || "attendx-sync-token-fallback";

function signSyncTokenPayload(payloadObj: Record<string, any>): string {
  const b64 = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", SYNC_TOKEN_SECRET).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

function verifySyncToken(token: string): Record<string, any> | null {
  if (!token || typeof token !== "string") return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const b64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expected = crypto.createHmac("sha256", SYNC_TOKEN_SECRET).update(b64).digest("base64url");
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (parsed?.exp && Date.now() > Number(parsed.exp)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeAvatarUrl(url?: string | null, seedName?: string): string {
  if (url && typeof url === "string" && url.trim().length > 0) {
    const clean = url.trim();
    if (!clean.startsWith("data:") && clean.length <= 500 && /^https?:\/\//i.test(clean)) {
      if (clean.includes("/svg?")) {
        return clean.replace("/svg?", "/png?");
      }
      if (clean.endsWith(".svg")) {
        return clean.replace(/\.svg$/, ".png");
      }
      return clean;
    }
  }
  const name = seedName || "Student";
  return `https://api.dicebear.com/7.x/notionists/png?seed=${encodeURIComponent(name)}&size=256`;
}

export class TransferController {
  
  // POST /api/transfer/send
  static async sendTransfer(req: AuthenticatedRequest, res: Response) {
    const { contextType, dateRange } = req.body;
    let payload = req.body.payload;
    const senderUserId = req.user!.userId;

    try {
      if (!contextType) {
        return res.status(400).json({ message: "contextType is required." });
      }

      // Build payload BEFORE deleting existing share transfers so a build error preserves the old code
      if (!payload || Object.keys(payload).length === 0) {
        payload = await TransferService.buildPayload(senderUserId, contextType, dateRange);
      }
      await prisma.shareTransfer.deleteMany({
        where: { senderUserId }
      });

      // 2. Generate cryptographically secure 6-digit code & insert directly with collision retry
      const expiresAt = new Date();
      expiresAt.setMinutes(expiresAt.getMinutes() + 5);

      let created = false;
      let code = "";
      for (let attempt = 0; attempt < 5 && !created; attempt++) {
        code = crypto.randomInt(100000, 1000000).toString();
        try {
          await prisma.shareTransfer.create({
            data: {
              code,
              senderUserId,
              contextType,
              payload,
              expiresAt
            }
          });
          created = true;
        } catch (err: any) {
          if (err.code !== 'P2002') throw err;
        }
      }
      if (!created) throw new Error("Failed to generate a unique transfer code. Please try again.");

      return res.status(200).json({ code, expiresIn: 300 });

    } catch (error: any) {
      console.error(error);
      const msg = error.message || "Failed to generate transfer code.";
      return res.status(500).json({ message: msg });
    }
  }

  // POST /api/transfer/retrieve
  static async retrieveTransfer(req: AuthenticatedRequest, res: Response) {
    const { code } = req.body;
    const receiverUserId = req.user!.userId;

    try {
      if (!code || typeof code !== "string" || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ message: "Invalid 6-digit code." });
      }

      // 1. Find the code and receiver profile in parallel
      const [transfer, retriever] = await Promise.all([
        prisma.shareTransfer.findUnique({
          where: { code }
        }),
        prisma.user.findUnique({
          where: { id: receiverUserId },
          select: { name: true, email: true, avatarUrl: true }
        })
      ]);

      if (!transfer || transfer.expiresAt < new Date()) {
        if (transfer) {
          // Cleanup expired code lazily (non-blocking)
          prisma.shareTransfer.delete({ where: { code } }).catch(() => {});
        }
        return res.status(404).json({ message: "Code is invalid or has expired." });
      }

      // 2. Security Guardrail: Prevent self-retrieval
      if (transfer.senderUserId === receiverUserId) {
        return res.status(403).json({ message: "Cannot retrieve your own shared code." });
      }

      // 3. Fetch sender info
      const sender = await prisma.user.findUnique({
        where: { id: transfer.senderUserId },
        select: { name: true, email: true, avatarUrl: true }
      });

      const safeRetrieverAvatar = sanitizeAvatarUrl(retriever?.avatarUrl, retriever?.name || "Student");

      // Stash the senderUserId + retriever info in the response so the client
      // can call /transfer/confirm-sync AFTER the import succeeds.
      // We do NOT fire the push notification here to avoid duplicate / premature notifications.

      return res.status(200).json({
        contextType: transfer.contextType,
        payload: transfer.payload,
        sender,
        _syncToken: signSyncTokenPayload({
          code,
          senderUserId: transfer.senderUserId,
          receiverUserId: req.user!.userId,
          retrieverName: retriever?.name ?? null,
          retrieverEmail: retriever?.email ?? null,
          retrieverAvatarUrl: safeRetrieverAvatar,
          exp: Date.now() + 15 * 60_000,
        }),
      });

    } catch (error) {
      console.error(error);
      return res.status(500).json({ message: "Failed to retrieve transfer." });
    }
  }

  // POST /api/transfer/confirm-sync
  // Called by the client AFTER a successful timetable import. Fires the push
  // notification to the original sender exactly once, with the retriever's avatar.
  static async confirmSync(req: AuthenticatedRequest, res: Response) {
    const { _syncToken } = req.body;
    if (!_syncToken) {
      return res.status(400).json({ message: "_syncToken is required." });
    }

    try {
      // 1. Deduplicate rapid repeated calls with the same token over full 16m token validity window
      const now = Date.now();
      for (const [key, timestamp] of confirmedSyncTokens.entries()) {
        if (now - timestamp > 16 * 60_000) confirmedSyncTokens.delete(key);
      }
      if (confirmedSyncTokens.has(_syncToken)) {
        console.log("[ConfirmSync] Dropped duplicate confirm-sync request.");
        return res.status(200).json({ ok: true, duplicate: true });
      }
      confirmedSyncTokens.set(_syncToken, now);

      if (redisClient.status === "ready" || redisClient.status === "connect") {
        try {
          const claimed = await redisClient.set(`confirm_sync_lock:${_syncToken}`, "1", "EX", 960, "NX");
          if (claimed === null) {
            return res.status(200).json({ ok: true, duplicate: true });
          }
        } catch {}
      }

      const parsed = verifySyncToken(_syncToken);
      if (!parsed) {
        return res.status(403).json({ message: "Invalid or expired _syncToken." });
      }

      const { code, senderUserId, receiverUserId, retrieverName, retrieverEmail, retrieverAvatarUrl } = parsed;

      if (!senderUserId || (receiverUserId && receiverUserId !== req.user!.userId)) {
        return res.status(403).json({ message: "Forbidden _syncToken." });
      }

      // Single-use atomic enforcement: ensure only the first receiver claims and confirms this code
      if (code && typeof code === "string") {
        const statusKey = `${senderUserId}:${code}`;
        for (const [k, v] of redeemedTransferCodes.entries()) {
          if (now - v.redeemedAt > 16 * 60_000) redeemedTransferCodes.delete(k);
        }

        if (redisClient.status === "ready" || redisClient.status === "connect") {
          try {
            const firstClaim = await redisClient.set(
              `peer_sync_claimed:${statusKey}`,
              String(req.user!.userId),
              "EX",
              960,
              "NX"
            );
            if (firstClaim === null) {
              return res.status(200).json({ ok: true, duplicate: true });
            }
          } catch {}
        }

        const deleted = await prisma.shareTransfer
          .deleteMany({ where: { code, senderUserId } })
          .catch(() => ({ count: 1 }));
        if (deleted.count === 0 && redeemedTransferCodes.has(statusKey)) {
          return res.status(200).json({ ok: true, duplicate: true });
        }

        redeemedTransferCodes.set(statusKey, { redeemedAt: now, retrieverName: retrieverName ?? null });
        if (redisClient.status === "ready" || redisClient.status === "connect") {
          redisClient
            .set(
              `peer_sync_redeemed:${statusKey}`,
              JSON.stringify({ retrieverName: retrieverName ?? null }),
              "EX",
              960
            )
            .catch(() => {});
        }
      }

      const safeAvatar = sanitizeAvatarUrl(retrieverAvatarUrl, retrieverName);

      // Fire push notification to the sender asynchronously — do not block HTTP response
      PushNotificationService.sendToUser(
        senderUserId,
        "Schedule Synced! 🎉",
        `${retrieverName || "A user"} just imported your Peer Sync schedule.`,
        {
          type: "PEER_SYNC_REDEEMED",
          retrieverName: retrieverName ?? "",
          retrieverEmail: retrieverEmail ?? "",
          avatarUrl: safeAvatar,
          imageUrl: safeAvatar,
          route: "/today",
          url: "/today",
        },
        safeAvatar   // imageUrl — shows retriever's photo in the notification
      ).catch((err) => console.error("[ConfirmSync] FCM error:", err));

      return res.status(200).json({ ok: true });
    } catch (error) {
      console.error("[ConfirmSync] Error:", error);
      return res.status(500).json({ message: "Failed to send sync confirmation." });
    }
  }

  // DELETE /api/transfer/cancel/:code
  static async cancelTransfer(req: AuthenticatedRequest, res: Response) {
    const { code } = req.params;
    const senderUserId = req.user!.userId;
    if (!code || typeof code !== "string" || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: "Invalid 6-digit code." });
    }
    try {
      await prisma.shareTransfer.deleteMany({ where: { code, senderUserId } });
      return res.status(200).json({ ok: true });
    } catch (error) {
      console.error("[CancelTransfer] Error:", error);
      return res.status(500).json({ message: "Failed to cancel transfer code." });
    }
  }

  // GET /api/transfer/status/:code
  static async getTransferStatus(req: AuthenticatedRequest, res: Response) {
    const { code } = req.params;
    const userId = req.user!.userId;

    if (!code || typeof code !== "string" || code.length !== 6) {
      return res.status(400).json({ status: "expired" });
    }

    try {
      const statusKey = `${userId}:${code}`;
      const redeemed = redeemedTransferCodes.get(statusKey);
      if (redeemed) {
        return res.status(200).json({
          status: "synced",
          retrieverName: redeemed.retrieverName,
        });
      }

      if (redisClient.status === "ready" || redisClient.status === "connect") {
        try {
          const cached = await redisClient.get(`peer_sync_redeemed:${statusKey}`);
          if (cached) {
            const parsedRedeem = JSON.parse(cached);
            return res.status(200).json({
              status: "synced",
              retrieverName: parsedRedeem?.retrieverName ?? null,
            });
          }
        } catch {}
      }

      const transfer = await prisma.shareTransfer.findFirst({
        where: { code, senderUserId: userId },
        select: { expiresAt: true },
      });

      if (!transfer || transfer.expiresAt <= new Date()) {
        if (transfer) {
          prisma.shareTransfer.delete({ where: { code } }).catch(() => {});
        }
        return res.status(200).json({ status: "expired" });
      }

      const expiresIn = Math.max(0, Math.floor((transfer.expiresAt.getTime() - Date.now()) / 1000));
      return res.status(200).json({
        status: "active",
        expiresAt: transfer.expiresAt.getTime(),
        expiresIn,
      });
    } catch (error) {
      console.error("[TransferStatus] Error:", error);
      return res.status(500).json({ status: "error" });
    }
  }

  // GET /api/transfer/cron/cleanup
  static async cleanup(req: Request, res: Response) {
    try {
      await prisma.shareTransfer.deleteMany({
        where: {
          expiresAt: {
            lte: new Date()
          }
        }
      });
      return res.status(200).json({ status: "cleaned" });
    } catch (error) {
      return res.status(500).json({ error: "Cleanup failed" });
    }
  }
}

import { Request, Response, NextFunction } from "express";
import { redisClient } from "../lib/redis";

interface CachedIdempotentResponse {
  statusCode: number;
  body: any;
  expiresAt: number;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const IN_MEMORY_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const REDIS_CACHE_TTL_SEC = 600;
const IN_FLIGHT_TTL_SEC = 30;
const MAX_CACHE_ENTRIES = 1000;

const memoryResponses = new Map<string, CachedIdempotentResponse>();
const memoryInFlight = new Set<string>();

function isRedisReady(): boolean {
  return redisClient.status === "ready" || redisClient.status === "connect";
}

function pruneMemoryCache() {
  if (memoryResponses.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [k, v] of memoryResponses.entries()) {
    if (v.expiresAt <= now) memoryResponses.delete(k);
  }
  while (memoryResponses.size > MAX_CACHE_ENTRIES) {
    const oldestKey = memoryResponses.keys().next().value;
    if (!oldestKey) break;
    memoryResponses.delete(oldestKey);
  }
}

async function getCachedResponse(key: string): Promise<CachedIdempotentResponse | null> {
  const mem = memoryResponses.get(key);
  if (mem) {
    if (mem.expiresAt > Date.now()) return mem;
    memoryResponses.delete(key);
  }
  if (!isRedisReady()) return null;
  try {
    const raw = await redisClient.get(`idem:res:${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      statusCode: parsed.statusCode,
      body: parsed.body,
      expiresAt: Date.now() + IN_MEMORY_CACHE_TTL_MS,
    };
  } catch {
    return null;
  }
}

async function setCachedResponse(key: string, statusCode: number, body: any): Promise<void> {
  const entry: CachedIdempotentResponse = {
    statusCode,
    body,
    expiresAt: Date.now() + IN_MEMORY_CACHE_TTL_MS,
  };
  memoryResponses.set(key, entry);
  pruneMemoryCache();
  if (isRedisReady()) {
    try {
      await redisClient.set(
        `idem:res:${key}`,
        JSON.stringify({ statusCode, body }),
        "EX",
        REDIS_CACHE_TTL_SEC,
      );
    } catch {
      // L1 memory cache already holds the response
    }
  }
}

async function acquireInFlight(key: string): Promise<boolean> {
  if (memoryInFlight.has(key)) return false;
  if (isRedisReady()) {
    try {
      const ok = await redisClient.set(`idem:lock:${key}`, "1", "EX", IN_FLIGHT_TTL_SEC, "NX");
      if (ok !== "OK") return false;
    } catch {
      // Fallback to in-process lock if Redis errors
    }
  }
  memoryInFlight.add(key);
  return true;
}

async function releaseInFlight(key: string): Promise<void> {
  memoryInFlight.delete(key);
  if (isRedisReady()) {
    try {
      await redisClient.del(`idem:lock:${key}`);
    } catch {
      // Lock expires automatically via TTL
    }
  }
}

/**
 * Guarantees at-most-once execution for offline-queued or retried mutations
 * carrying an `X-Idempotency-Key` header.
 */
export async function idempotencyMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  // Skip unauthenticated and auth endpoints so tokens/credentials are never shared across NAT/campus IPs
  const reqPath = (req.originalUrl || "").split("?")[0];
  if (reqPath.startsWith("/api/auth")) {
    return next();
  }

  const authHeader = req.header("Authorization") || "";
  if (!authHeader.startsWith("Bearer ") || authHeader.length < 24) {
    return next();
  }

  const rawKey = req.header("X-Idempotency-Key");
  if (!rawKey || rawKey.trim().length < 3 || rawKey.length > 128) {
    return next();
  }

  const crypto = require("crypto");
  const tokenHash = crypto.createHash("sha256").update(authHeader).digest("hex").slice(0, 24);
  const scopeKey = `${req.method.toUpperCase()}:${reqPath}:${tokenHash}:${rawKey.trim()}`;

  // 1. Check completed response cache
  const existing = await getCachedResponse(scopeKey);
  if (existing) {
    res.setHeader("X-Idempotency-Replayed", "true");
    return res.status(existing.statusCode).json(existing.body);
  }

  // 2. Acquire in-flight lock (wait briefly if another tab/retry is executing it right now)
  let acquired = await acquireInFlight(scopeKey);
  if (!acquired) {
    for (let attempt = 0; attempt < 25; attempt++) {
      await new Promise((r) => setTimeout(r, 120));
      const completed = await getCachedResponse(scopeKey);
      if (completed) {
        res.setHeader("X-Idempotency-Replayed", "true");
        return res.status(completed.statusCode).json(completed.body);
      }
      acquired = await acquireInFlight(scopeKey);
      if (acquired) break;
    }
    if (!acquired) {
      return res.status(409).json({
        message: "Duplicate request is currently in progress. Please retry shortly.",
      });
    }
  }

  let settled = false;
  const origJson = res.json.bind(res);
  res.json = ((body: any) => {
    if (!settled) {
      settled = true;
      const status = res.statusCode || 200;
      // Never cache 401/403 auth failures or 5xx transient errors so auth refresh/retries can succeed
      if (status >= 200 && status < 500 && status !== 401 && status !== 403) {
        setCachedResponse(scopeKey, status, body).catch(() => {});
      }
      releaseInFlight(scopeKey).catch(() => {});
    }
    return origJson(body);
  }) as any;

  res.on("close", () => {
    if (!settled) {
      settled = true;
      releaseInFlight(scopeKey).catch(() => {});
    }
  });

  return next();
}

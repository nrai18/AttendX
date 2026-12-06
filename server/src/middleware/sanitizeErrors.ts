import { Request, Response, NextFunction } from 'express';

export const sanitizeErrorsMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const originalJson = res.json;
  const originalSend = res.send;

  // In production, we aggressively mask all error details to prevent leaking backend code or DB queries.
  const isProd = process.env.NODE_ENV === "production";

  const SAFE_ERROR_FIELDS = [
    'code',
    'transient',
    'apkUrl',
    'latestVersion',
    'minSupportedVersion',
    'maxAllowedLag',
    'clientVersion',
    'reply',
    'response',
    'actions',
    'citations',
    'intent',
    'needsSetup',
    'retryAfter',
  ] as const;

  const buildSafeErrorBody = (res: Response, raw: any) => {
    const isServerFault = res.statusCode >= 500;
    const clientMsg =
      typeof raw?.message === 'string' && raw.message.trim()
        ? raw.message
        : typeof raw?.error === 'string' && raw.error.trim()
          ? raw.error
          : null;
    const safeMsg = isServerFault
      ? (raw?.transient && clientMsg ? clientMsg : 'An unexpected error occurred. (Error sanitized for security)')
      : (clientMsg || 'Request failed.');

    const sanitized: Record<string, any> = {
      message: safeMsg,
    };
    if (typeof raw?.error === 'string' || !raw?.message) {
      sanitized.error = safeMsg;
    }
    for (const key of SAFE_ERROR_FIELDS) {
      if (raw && raw[key] !== undefined) {
        sanitized[key] = raw[key];
      }
    }
    return sanitized;
  };

  res.json = function (body) {
    if (res.statusCode >= 400 && isProd) {
      if (body && typeof body === 'object') {
        body = buildSafeErrorBody(res, body);
      }
    }
    return originalJson.call(this, body);
  };

  res.send = function (body) {
    if (res.statusCode >= 400 && isProd) {
      if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          if (parsed && typeof parsed === 'object') {
            return originalSend.call(this, JSON.stringify(buildSafeErrorBody(res, parsed)));
          }
          return originalSend.call(this, JSON.stringify(buildSafeErrorBody(res, { message: parsed })));
        } catch (e) {
          body = "An unexpected error occurred. (Error sanitized for security)";
        }
      } else if (body && typeof body === 'object') {
        body = buildSafeErrorBody(res, body);
      }
    }
    return originalSend.call(this, body);
  };

  next();
};

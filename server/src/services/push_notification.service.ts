import { isFirebaseInitialized } from '../lib/firebase';
import { getMessaging } from 'firebase-admin/messaging';
import { prisma } from '../lib/prisma';
import { normalizeAdminImageUrl } from '../config/admin';

export interface BroadcastFilterOptions {
  targetCondition?: 'all' | 'missing_birthday' | 'missing_password' | 'self_test' | 'custom_list';
  adminUserId?: string;
  includeUserIds?: string[];
  includeEmails?: string[];
  excludeUserIds?: string[];
  excludeEmails?: string[];
}

export class PushNotificationService {
  private static sanitizeImageUrl(imageUrl?: string, publicOrigin?: string): string | undefined {
    return normalizeAdminImageUrl(imageUrl, { forFcm: true, publicOrigin });
  }

  private static serializeData(data?: any, safeImageUrl?: string): Record<string, string> {
    const MAX_FIELD_LEN = 900;
    const MAX_TOTAL_BYTES = 3500;
    const truncate = (s: string, max = MAX_FIELD_LEN) =>
      s.length > max ? `${s.slice(0, max - 1)}…` : s;

    const stringifiedData: Record<string, string> = {};
    if (data) {
      for (const [key, val] of Object.entries(data)) {
        if (val === undefined || val === null) continue;
        let str = typeof val === 'string' ? val : JSON.stringify(val);
        // Never embed data:image base64 URIs in FCM data payload (exceeds 4KB FCM limit)
        if ((key === 'avatarUrl' || key === 'imageUrl') && str.startsWith('data:')) {
          continue;
        }
        stringifiedData[key] = truncate(str);
      }
    }
    if (safeImageUrl && !safeImageUrl.startsWith('data:')) {
      stringifiedData.imageUrl = truncate(safeImageUrl, 500);
      stringifiedData.avatarUrl = truncate(safeImageUrl, 500);
    }

    // Enforce FCM 4KB total payload headroom
    const trimOrder = ['content', 'body', 'subtitle', 'title', 'retrieverEmail', 'avatarUrl', 'imageUrl'];
    for (const k of trimOrder) {
      if (Buffer.byteLength(JSON.stringify(stringifiedData), 'utf8') <= MAX_TOTAL_BYTES) break;
      if (stringifiedData[k] && stringifiedData[k].length > 160) {
        stringifiedData[k] = truncate(stringifiedData[k], 160);
      }
    }
    if (Buffer.byteLength(JSON.stringify(stringifiedData), 'utf8') > MAX_TOTAL_BYTES) {
      delete stringifiedData.content;
      delete stringifiedData.body;
    }
    return stringifiedData;
  }

  private static buildAndroidNotificationPayload(
    title: string,
    body: string,
    tag: string,
    safeImageUrl?: string
  ) {
    return {
      priority: 'high' as const,
      notification: {
        title,
        body,
        icon: 'ic_stat_attendx',
        color: '#10B981',
        channelId: 'class_alerts',
        tag,
        ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
      },
    };
  }

  private static readonly PERMANENT_DEAD_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
  ]);

  private static isPermanentOrTokenFailure(errorCode?: string, errorMessage?: string): boolean {
    if (!errorCode) return false;
    if (this.PERMANENT_DEAD_TOKEN_CODES.has(errorCode)) return true;
    if (errorCode === 'messaging/invalid-argument') {
      const msg = String(errorMessage || '').toLowerCase();
      return msg.includes('registration token') || msg.includes('not a valid fcm registration token');
    }
    return false;
  }

  private static async unlinkDeadTokens(tokens: string[]): Promise<number> {
    if (!tokens.length) return 0;
    const uniqueTokens = Array.from(new Set(tokens.filter(Boolean)));
    if (!uniqueTokens.length) return 0;

    const matchingRows = await prisma.refreshToken
      .findMany({
        where: { fcmToken: { in: uniqueTokens } },
        select: { userId: true },
      })
      .catch(() => [] as { userId: string }[]);

    const updated = await prisma.refreshToken
      .updateMany({
        where: { fcmToken: { in: uniqueTokens } },
        data: { fcmToken: null },
      })
      .catch(() => ({ count: 0 }));

    if (matchingRows.length > 0) {
      try {
        const { CacheService } = require('./cache.service');
        const affectedUsers = Array.from(new Set(matchingRows.map((r) => r.userId)));
        await Promise.all(
          affectedUsers.map((uid) =>
            CacheService.del(uid, 'user:sessions').catch(() => {})
          )
        );
      } catch {
        // Non-fatal cache invalidation
      }
    }

    if (updated.count > 0) {
      console.log(
        `[PushNotification] Unlinked ${updated.count} unsuccessful FCM token(s) from database.`
      );
    }
    return updated.count;
  }

  private static async purgeFailedTokens(tokens: string[], response: any): Promise<number> {
    if (!response || response.failureCount <= 0) return 0;
    const failedTokens: string[] = [];
    response.responses.forEach((resp: any, idx: number) => {
      if (!resp.success) {
        const errorCode = resp.error?.code;
        if (this.isPermanentOrTokenFailure(errorCode, resp.error?.message)) {
          failedTokens.push(tokens[idx]);
        }
      }
    });
    if (failedTokens.length > 0) {
      return await this.unlinkDeadTokens(failedTokens);
    }
    return 0;
  }

  /**
   * Send a push notification to a specific user across all active (non-expired) registered device tokens
   */
  static async sendToUser(userId: string, title: string, body: string, data?: any, imageUrl?: string) {
    if (!isFirebaseInitialized) return false;

    try {
      const sessions = await prisma.refreshToken.findMany({
        where: {
          userId,
          fcmToken: { not: null },
          expiresAt: { gt: new Date() },
        },
        select: { fcmToken: true, lastActive: true },
        orderBy: { lastActive: 'desc' },
      });

      const tokens = Array.from(
        new Set(
          sessions
            .map((s) => (s.fcmToken || '').trim())
            .filter((t) => t.length > 0)
        )
      );
      if (tokens.length === 0) return false;

      const safeImageUrl = this.sanitizeImageUrl(imageUrl);
      const stringifiedData = this.serializeData(data, safeImageUrl);
      const notificationPayload: any = { title, body, ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}) };
      const uniqueTag = `${data?.type || 'attendx'}_${data?.id || data?.announcementId || Date.now()}`;
      const androidPayload = this.buildAndroidNotificationPayload(title, body, uniqueTag, safeImageUrl);

      if (tokens.length === 1) {
        try {
          await getMessaging().send({
            token: tokens[0],
            notification: notificationPayload,
            android: androidPayload,
            data: stringifiedData,
          });
        } catch (err: any) {
          if (this.isPermanentOrTokenFailure(err?.code, err?.message)) {
            await this.unlinkDeadTokens([tokens[0]]);
            return false;
          }
          throw err;
        }
      } else {
        const response = await getMessaging().sendEachForMulticast({
          tokens,
          notification: notificationPayload,
          android: androidPayload,
          data: stringifiedData,
        });
        await this.purgeFailedTokens(tokens, response);
        if (response.successCount === 0) return false;
      }
      return true;
    } catch (error) {
      console.error("[PushNotification] Failed to send to user:", error);
      return false;
    }
  }

  /**
   * Broadcast a notification to all users with an active FCM token
   */
  static async broadcastMessage(title: string, body: string, data?: any, imageUrl?: string) {
    if (!isFirebaseInitialized) return false;

    try {
      const sessions = await prisma.refreshToken.findMany({
        where: {
          fcmToken: { not: null },
          expiresAt: { gt: new Date() },
        },
        select: { fcmToken: true },
      });

      const tokens = Array.from(
        new Set(sessions.map((s) => (s.fcmToken || '').trim()).filter((t) => t.length > 0))
      );
      if (tokens.length === 0) return true;

      const BATCH_SIZE = 500;
      let successCount = 0;
      let failureCount = 0;

      const safeImageUrl = this.sanitizeImageUrl(imageUrl);
      const stringifiedData = this.serializeData(data, safeImageUrl);
      const notificationPayload: any = { title, body, ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}) };
      const uniqueTag = `${data?.type || 'broadcast'}_${data?.version || data?.id || Date.now()}`;
      const androidPayload = this.buildAndroidNotificationPayload(title, body, uniqueTag, safeImageUrl);

      for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
        const batch = tokens.slice(i, i + BATCH_SIZE);
        const response = await getMessaging().sendEachForMulticast({
          tokens: batch,
          notification: notificationPayload,
          android: androidPayload,
          data: stringifiedData,
        });
        successCount += response.successCount;
        failureCount += response.failureCount;
        await this.purgeFailedTokens(batch, response);
      }

      console.log(`[PushNotification] Broadcasted to ${successCount} devices, ${failureCount} failed.`);
      return true;
    } catch (error) {
      console.error("[PushNotification] Broadcast failed:", error);
      return false;
    }
  }

  /**
   * Broadcast a notification to users matching a specific condition
   */
  static async broadcastToTarget(targetCondition: 'missing_birthday' | 'missing_password', title: string, body: string, data?: any, imageUrl?: string) {
    if (!isFirebaseInitialized) return false;

    try {
      const userQuery = targetCondition === 'missing_birthday'
        ? { birthday: null }
        : targetCondition === 'missing_password'
          ? { passwordHash: null }
          : {};

      const users = await prisma.user.findMany({
        where: userQuery,
        select: { id: true },
      });
      const userIds = users.map((u) => u.id);
      if (userIds.length === 0) return true;

      const sessions = await prisma.refreshToken.findMany({
        where: {
          userId: { in: userIds },
          fcmToken: { not: null },
          expiresAt: { gt: new Date() },
        },
        select: { fcmToken: true },
      });

      const tokens = Array.from(
        new Set(sessions.map((s) => (s.fcmToken || '').trim()).filter((t) => t.length > 0))
      );
      if (tokens.length === 0) return true;

      const BATCH_SIZE = 500;
      let successCount = 0;
      let failureCount = 0;

      const safeImageUrl = this.sanitizeImageUrl(imageUrl);
      const stringifiedData = this.serializeData(data, safeImageUrl);
      const notificationPayload: any = { title, body, ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}) };
      const uniqueTag = `${data?.type || targetCondition}_${Date.now()}`;
      const androidPayload = this.buildAndroidNotificationPayload(title, body, uniqueTag, safeImageUrl);

      for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
        const batch = tokens.slice(i, i + BATCH_SIZE);
        const response = await getMessaging().sendEachForMulticast({
          tokens: batch,
          notification: notificationPayload,
          android: androidPayload,
          data: stringifiedData,
        });
        successCount += response.successCount;
        failureCount += response.failureCount;
        await this.purgeFailedTokens(batch, response);
      }

      console.log(`[PushNotification] Targeted Broadcast (${targetCondition}) sent to ${successCount} devices, ${failureCount} failed.`);
      return true;
    } catch (error) {
      console.error("[PushNotification] Targeted Broadcast failed:", error);
      return false;
    }
  }

  /**
   * Resolves target users, exception exclusions, and deduplicated active FCM tokens
   * so admin dry-run previews and live broadcasts use the exact same resolution logic.
   */
  static async resolveBroadcastRecipients(filters: BroadcastFilterOptions = {}) {
    const condition = filters.targetCondition || 'all';
    const includeEmails = (filters.includeEmails || [])
      .map((e) => String(e).trim().toLowerCase())
      .filter(Boolean);
    const includeUserIds = (filters.includeUserIds || [])
      .map((id) => String(id).trim())
      .filter(Boolean);
    const excludeEmails = (filters.excludeEmails || [])
      .map((e) => String(e).trim().toLowerCase())
      .filter(Boolean);
    const excludeUserIds = new Set(
      (filters.excludeUserIds || []).map((id) => String(id).trim()).filter(Boolean)
    );

    const where: any = { deletedAt: null };
    if (condition === 'missing_birthday') {
      where.birthday = null;
    } else if (condition === 'missing_password') {
      where.passwordHash = null;
    } else if (condition === 'self_test') {
      where.id = filters.adminUserId || '__none__';
    } else if (condition === 'custom_list') {
      const orClauses: any[] = [];
      if (includeUserIds.length > 0) orClauses.push({ id: { in: includeUserIds } });
      if (includeEmails.length > 0) {
        orClauses.push({ email: { in: includeEmails, mode: 'insensitive' } });
      }
      if (orClauses.length === 0) {
        return {
          totalMatchedUsers: 0,
          excludedUsersCount: 0,
          excludedUsers: [] as Array<{ id: string; name: string; email: string }>,
          eligibleUsersCount: 0,
          pushReadyUsersCount: 0,
          targetTokenCount: 0,
          tokens: [] as string[],
          sampleRecipients: [] as Array<{ id: string; name: string; email: string }>,
        };
      }
      where.OR = orClauses;
    }

    const matchedUsers = await prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true },
      orderBy: { createdAt: 'desc' },
    });

    const excludeEmailSet = new Set(excludeEmails);
    const excludedUsers: Array<{ id: string; name: string; email: string }> = [];
    const eligibleUsers: Array<{ id: string; name: string; email: string }> = [];

    for (const u of matchedUsers) {
      const isExcluded =
        condition !== 'self_test' &&
        (excludeUserIds.has(u.id) || excludeEmailSet.has(u.email.toLowerCase()));
      if (isExcluded) {
        excludedUsers.push({ id: u.id, name: u.name, email: u.email });
      } else {
        eligibleUsers.push({ id: u.id, name: u.name, email: u.email });
      }
    }

    const eligibleIds = eligibleUsers.map((u) => u.id);
    const sessions = eligibleIds.length > 0
      ? await prisma.refreshToken.findMany({
          where: {
            userId: { in: eligibleIds },
            fcmToken: { not: null },
            expiresAt: { gt: new Date() },
          },
          select: { fcmToken: true, userId: true },
        })
      : [];

    const pushReadyUserSet = new Set<string>();
    const tokenSet = new Set<string>();
    for (const s of sessions) {
      const tok = (s.fcmToken || '').trim();
      if (tok) {
        tokenSet.add(tok);
        pushReadyUserSet.add(s.userId);
      }
    }

    const pushEligibleSamples = eligibleUsers
      .filter((u) => pushReadyUserSet.has(u.id))
      .slice(0, 12);

    return {
      totalMatchedUsers: matchedUsers.length,
      excludedUsersCount: excludedUsers.length,
      excludedUsers,
      eligibleUsersCount: eligibleUsers.length,
      pushReadyUsersCount: pushReadyUserSet.size,
      targetTokenCount: tokenSet.size,
      tokens: Array.from(tokenSet),
      sampleRecipients: pushEligibleSamples,
    };
  }

  /**
   * Dispatches a filtered FCM broadcast with normalized imageUrl, deep-link route, and exclusion list.
   */
  static async broadcastFiltered(params: {
    title: string;
    body: string;
    imageUrl?: string;
    publicOrigin?: string;
    route?: string;
    data?: Record<string, any>;
    filters?: BroadcastFilterOptions;
  }) {
    if (!isFirebaseInitialized) {
      throw new Error('Firebase Admin SDK is not initialized on this server.');
    }

    const resolution = await this.resolveBroadcastRecipients(params.filters);
    const safeImageUrl = this.sanitizeImageUrl(params.imageUrl, params.publicOrigin);
    const trimmedRoute = params.route ? String(params.route).trim() : '';

    if (resolution.tokens.length === 0) {
      return {
        ...resolution,
        successCount: 0,
        failureCount: 0,
        purgedTokensCount: 0,
        updatedTargetTokenCount: 0,
        updatedPushReadyUsersCount: resolution.pushReadyUsersCount,
        resolvedImageUrl: safeImageUrl || null,
        resolvedRoute: trimmedRoute || null,
      };
    }

    const mergedData: Record<string, any> = {
      type: 'broadcast',
      ...(params.data || {}),
      ...(trimmedRoute ? { route: trimmedRoute, url: trimmedRoute } : {}),
    };
    const stringifiedData = this.serializeData(mergedData, safeImageUrl);
    const notificationPayload: any = {
      title: params.title,
      body: params.body,
      ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
    };
    const uniqueTag = `${mergedData.type || 'broadcast'}_${Date.now()}`;
    const androidPayload = this.buildAndroidNotificationPayload(
      params.title,
      params.body,
      uniqueTag,
      safeImageUrl,
    );

    const BATCH_SIZE = 500;
    let successCount = 0;
    let failureCount = 0;
    let purgedTokensCount = 0;

    for (let i = 0; i < resolution.tokens.length; i += BATCH_SIZE) {
      const batch = resolution.tokens.slice(i, i + BATCH_SIZE);
      const response = await getMessaging().sendEachForMulticast({
        tokens: batch,
        notification: notificationPayload,
        android: androidPayload,
        data: stringifiedData,
      });
      successCount += response.successCount;
      failureCount += response.failureCount;
      purgedTokensCount += await this.purgeFailedTokens(batch, response);
    }

    const updatedTargetTokenCount = Math.max(
      0,
      resolution.tokens.length - purgedTokensCount
    );
    const updatedPushReadyUsersCount = await prisma.user
      .count({
        where: { refreshTokens: { some: { fcmToken: { not: null } } } },
      })
      .catch(() => 0);

    return {
      ...resolution,
      successCount,
      failureCount,
      purgedTokensCount,
      updatedTargetTokenCount,
      updatedPushReadyUsersCount,
      resolvedImageUrl: safeImageUrl || null,
      resolvedRoute: trimmedRoute || null,
    };
  }

  /**
   * Broadcast an FCM notification to all enrolled members of a classroom (excluding sender).
   * Announcements are sent as high-priority data-only payloads so AttendXMessagingService always runs
   * in background/killed states to pre-buffer feeds and render unique non-overwriting tray alerts.
   */
  static async sendToClassroomMembers(classroomId: string, excludeUserId: string, title: string, body: string, data?: any) {
    if (!isFirebaseInitialized) return false;

    try {
      const [members, classroom] = await Promise.all([
        prisma.classroomMember.findMany({
          where: {
            classroomId,
            userId: { not: excludeUserId },
          },
          select: { userId: true },
        }),
        prisma.classroom.findUnique({
          where: { id: classroomId },
          select: { deniedPosterIds: true },
        }),
      ]);

      const removedUserIds = new Set(
        (classroom?.deniedPosterIds || [])
          .filter((entry) => typeof entry === "string" && entry.startsWith("removed:"))
          .map((entry) => entry.slice("removed:".length)),
      );
      const userIds = members
        .map((m) => m.userId)
        .filter((uid) => !removedUserIds.has(uid));

      if (userIds.length === 0) return true;

      const sessions = await prisma.refreshToken.findMany({
        where: {
          userId: { in: userIds },
          fcmToken: { not: null },
          expiresAt: { gt: new Date() },
        },
        select: { fcmToken: true },
      });

      const tokens = Array.from(
        new Set(sessions.map((s) => (s.fcmToken || '').trim()).filter((t) => t.length > 0))
      );
      if (tokens.length === 0) return true;

      const stringifiedData = this.serializeData({
        route: `/classrooms/${classroomId}`,
        url: `/classrooms/${classroomId}`,
        classroomId,
        pushTitle: title,
        pushBody: body,
        ...(data || {}),
      });

      const msgType = String(data?.type || '').toLowerCase();
      const isAnnouncement =
        msgType === 'classroom_announcement' ||
        msgType === 'classroom_broadcast' ||
        msgType === 'announcement' ||
        msgType === 'classroom_poll_created' ||
        msgType === 'classroom_poll_closed' ||
        msgType === 'classroom_poll_stopped';

      const uniqueTag = `classroom_${classroomId}_${data?.announcementId || data?.pollId || data?.id || msgType || 'update'}_${Date.now()}`;
      const BATCH_SIZE = 500;
      for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
        const batch = tokens.slice(i, i + BATCH_SIZE);
        const payload: any = isAnnouncement
          ? {
              tokens: batch,
              android: { priority: 'high' as const },
              data: stringifiedData,
            }
          : {
              tokens: batch,
              notification: { title, body },
              android: this.buildAndroidNotificationPayload(title, body, uniqueTag),
              data: stringifiedData,
            };

        const response = await getMessaging().sendEachForMulticast(payload);
        await this.purgeFailedTokens(batch, response);
      }

      console.log(`[PushNotification] Broadcasted classroom notification to ${tokens.length} member device(s).`);
      return true;
    } catch (error) {
      console.error("[PushNotification] Failed to send classroom broadcast:", error);
      return false;
    }
  }
}

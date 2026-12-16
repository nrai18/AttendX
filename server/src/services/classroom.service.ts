import { prisma } from "../lib/prisma";
import { PushNotificationService } from "./push_notification.service";
import { ClassroomPollService } from "./classroom_poll.service";
import { CacheService } from "./cache.service";

export class ClassroomService {
  /**
   * Generates a random 6-character alphanumeric code
   */
  private static generateJoinCode(): string {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  }

  /**
   * Creates a new classroom and adds the creator as an admin member.
   */
  static async createClassroom(userId: string, data: {
    name: string;
    section?: string;
    department?: string;
    batch?: string;
    semesterId?: string;
  }) {
    let joinCode = "";
    let isUnique = false;

    // Ensure the join code is unique
    while (!isUnique) {
      joinCode = this.generateJoinCode();
      const existing = await prisma.classroom.findUnique({ where: { joinCode } });
      if (!existing) isUnique = true;
    }

    // Create classroom and the initial admin member in a transaction
    const created = await prisma.$transaction(async (tx) => {
      const classroom = await tx.classroom.create({
        data: {
          ...data,
          joinCode,
          createdById: userId,
        },
      });

      await tx.classroomMember.create({
        data: {
          classroomId: classroom.id,
          userId,
          role: "admin",
        },
      });

      return classroom;
    });
    CacheService.del(userId, "onboarding:status").catch(() => {});
    return created;
  }

  /**
   * Joins an existing classroom using a join code.
   */
  static async joinClassroom(userId: string, joinCode: string) {
    if (typeof joinCode !== "string" || !joinCode.trim()) {
      const err = new Error("Invalid join code");
      (err as any).status = 400;
      throw err;
    }
    const normalizedCode = joinCode.trim().toUpperCase();
    const classroom = await prisma.classroom.findUnique({
      where: { joinCode: normalizedCode },
    });

    if (!classroom || classroom.deletedAt) {
      throw new Error("Invalid join code or this classroom has been disbanded");
    }

    const existingMember = await prisma.classroomMember.findUnique({
      where: {
        classroomId_userId: {
          classroomId: classroom.id,
          userId,
        },
      },
    });

    if (existingMember) {
      throw new Error("You are already a member of this classroom");
    }

    const membership = await prisma.classroomMember.create({
      data: {
        classroomId: classroom.id,
        userId,
        role: "member",
      },
      include: {
        classroom: true,
      }
    });
    CacheService.del(userId, "onboarding:status").catch(() => {});
    return membership;
  }

  /**
   * Gets all classrooms the user is a member of.
   */
  static async getUserClassrooms(userId: string) {
    const members = await prisma.classroomMember.findMany({
      where: { userId },
      include: {
        classroom: {
          include: {
            _count: {
              select: { members: true },
            },
            createdBy: {
              select: { name: true, email: true },
            }
          }
        },
      },
      orderBy: {
        joinedAt: 'desc'
      }
    });

    return members.map(m => {
      const deniedList = m.classroom.deniedPosterIds || [];
      const isRemoved = deniedList.includes(`removed:${userId}`);
      const isCrOrAdmin = !isRemoved && (m.role === "admin" || m.classroom.createdById === userId);
      const perm = m.classroom.broadcastPermission || "admins";
      const allowedList = m.classroom.allowedPosterIds || [];
      let canPost = false;
      if (!isRemoved) {
        if (isCrOrAdmin) {
          canPost = true;
        } else if (perm === "everyone") {
          canPost = true;
        } else if (perm === "only_selected") {
          canPost = allowedList.includes(userId);
        } else if (perm === "everyone_except") {
          canPost = !deniedList.includes(userId);
        }
      }

      const removedCount = deniedList.filter((id) => id.startsWith("removed:")).length;
      const activeMemberCount = Math.max(0, (m.classroom._count?.members || 0) - removedCount);

      return {
        ...m.classroom,
        _count: {
          ...m.classroom._count,
          members: activeMemberCount,
        },
        userRole: isCrOrAdmin ? "admin" : m.role,
        canPost,
        joinedAt: m.joinedAt,
        isDeleted: Boolean(m.classroom.deletedAt),
        isRemoved,
      };
    });
  }

  /**
   * Gets the feed (announcements and assignments) for a specific classroom.
   */
  static async getClassroomFeed(userId: string, classroomId: string) {
    // Verify membership
    const member = await prisma.classroomMember.findUnique({
      where: {
        classroomId_userId: {
          classroomId,
          userId,
        },
      },
      include: {
        classroom: {
          select: {
            id: true,
            name: true,
            section: true,
            department: true,
            batch: true,
            deletedAt: true,
            createdById: true,
            broadcastPermission: true,
            allowedPosterIds: true,
            deniedPosterIds: true,
          },
        },
      },
    });

    if (!member) {
      throw new Error("Access denied: Not a member of this classroom");
    }

    const deniedList = member.classroom.deniedPosterIds || [];
    if (deniedList.includes(`removed:${userId}`)) {
      const err = new Error("You have been removed from this classroom");
      (err as any).status = 403;
      throw err;
    }

    const isCrOrAdmin = member.role === "admin" || member.classroom.createdById === userId;
    const perm = member.classroom.broadcastPermission || "admins";
    const allowedList = member.classroom.allowedPosterIds || [];

    let canPost = false;
    if (isCrOrAdmin) {
      canPost = true;
    } else if (perm === "everyone") {
      canPost = true;
    } else if (perm === "only_selected") {
      canPost = allowedList.includes(userId);
    } else if (perm === "everyone_except") {
      canPost = !deniedList.includes(userId);
    } else {
      canPost = false;
    }

    const announcementsRaw = await prisma.announcement.findMany({
      where: { classroomId },
      include: {
        createdBy: {
          select: { name: true },
        },
      },
      orderBy: [
        { createdAt: 'desc' },
      ],
      take: 60,
    });

    // Urgent broadcasts remain pinned at top for 24 hours, then return to chronological order
    const URGENT_PIN_DURATION_MS = 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const announcements = announcementsRaw
      .map((ann) => {
        const createdMs = new Date(ann.createdAt).getTime();
        const isActivePin = Boolean(ann.isPinned) && (nowMs - createdMs < URGENT_PIN_DURATION_MS);
        return {
          ...ann,
          content: ann.body,
          importance: ann.isPinned ? "high" : "low",
          isActivePin,
          pinExpiresAt: ann.isPinned ? new Date(createdMs + URGENT_PIN_DURATION_MS).toISOString() : null,
          attachmentUrls: ann.attachmentUrls || [],
        };
      })
      .sort((a, b) => {
        if (a.isActivePin !== b.isActivePin) return a.isActivePin ? -1 : 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

    const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
    const startOfToday = new Date(
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) - 5.5 * 3600 * 1000
    );
    const removedIds = deniedList
      .filter((id) => typeof id === "string" && id.startsWith("removed:"))
      .map((id) => id.slice("removed:".length));

    const [assignments, totalMembers] = await Promise.all([
      prisma.assignment.findMany({
        where: {
          classroomId,
          isShared: true,
          deadline: { gte: startOfToday },
        },
        orderBy: { deadline: 'asc' },
        take: 20,
      }),
      prisma.classroomMember.count({
        where: {
          classroomId,
          ...(removedIds.length > 0 ? { userId: { notIn: removedIds } } : {}),
        },
      }),
    ]);

    const polls = await ClassroomPollService.listPollsForClassroom(
      userId,
      classroomId,
      isCrOrAdmin,
      totalMembers
    );

    return {
      role: isCrOrAdmin ? "admin" : member.role,
      classroom: member.classroom,
      canPost,
      broadcastPermission: perm,
      allowedPosterIds: allowedList,
      deniedPosterIds: deniedList.filter((id) => !id.startsWith("removed:")),
      isDeleted: Boolean(member.classroom.deletedAt),
      isRemoved: deniedList.includes(`removed:${userId}`),
      totalMembers,
      announcements,
      polls,
      assignments,
    };
  }

  /**
   * Retrieves all enrolled peers/members of a classroom with their profile details.
   */
  static async getClassroomMembers(userId: string, classroomId: string) {
    const isEnrolled = await prisma.classroomMember.findUnique({
      where: {
        classroomId_userId: {
          classroomId,
          userId,
        },
      },
    });

    if (!isEnrolled) {
      const err = new Error("Access denied: You must be enrolled in this classroom to view members");
      (err as any).status = 403;
      throw err;
    }

    const classroomMeta = await prisma.classroom.findUnique({
      where: { id: classroomId },
      select: { deniedPosterIds: true },
    });
    const removedSet = new Set(
      (classroomMeta?.deniedPosterIds || [])
        .filter((x) => x.startsWith("removed:"))
        .map((x) => x.slice("removed:".length)),
    );
    if (removedSet.has(userId)) {
      const err = new Error("Access denied: You were removed from this classroom");
      (err as any).status = 403;
      throw err;
    }

    const rawMembers = await prisma.classroomMember.findMany({
      where: { classroomId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
            rollNumber: true,
            department: true,
            batch: true,
          },
        },
      },
      orderBy: [
        { role: 'asc' }, // 'admin' comes before 'member'
        { joinedAt: 'asc' },
      ],
    });
    const members = rawMembers.filter((m) => !removedSet.has(m.userId));

    return {
      classroomId,
      totalCount: members.length,
      members: members.map((m) => ({
        id: m.id,
        userId: m.userId,
        role: m.role,
        joinedAt: m.joinedAt,
        name: m.user.name,
        email: m.user.email,
        avatarUrl: m.user.avatarUrl,
        rollNumber: m.user.rollNumber,
        department: m.user.department,
        batch: m.user.batch,
      })),
    };
  }

  /**
   * Updates broadcasting permissions for a classroom (CR/Admin only).
   * Supports: "admins" | "everyone" | "only_selected" | "everyone_except"
   */
  static async updateBroadcastPermissions(
    userId: string,
    classroomId: string,
    data: {
      broadcastPermission: "admins" | "everyone" | "only_selected" | "everyone_except";
      allowedPosterIds?: string[];
      deniedPosterIds?: string[];
    }
  ) {
    const existingClassroom = await prisma.classroom.findUnique({
      where: { id: classroomId },
      select: {
        id: true,
        name: true,
        section: true,
        createdById: true,
        broadcastPermission: true,
        allowedPosterIds: true,
        deniedPosterIds: true,
      },
    });

    if (!existingClassroom) {
      throw new Error("Classroom not found");
    }

    const member = await prisma.classroomMember.findUnique({
      where: {
        classroomId_userId: {
          classroomId,
          userId,
        },
      },
    });

    if (!member || (member.role !== "admin" && existingClassroom.createdById !== userId)) {
      const err = new Error("Only classroom admins can adjust broadcast permissions");
      (err as any).status = 403;
      throw err;
    }

    const validModes = ["admins", "everyone", "only_selected", "everyone_except"];
    const mode = (validModes.includes(data.broadcastPermission) ? data.broadcastPermission : "admins") as
      | "admins"
      | "everyone"
      | "only_selected"
      | "everyone_except";

    // Restrict allowedPosterIds / deniedPosterIds strictly to enrolled classroom members
    // to prevent persisting arbitrary user IDs or spamming push notifications to non-members.
    const removedMemberIdSet = new Set(
      (existingClassroom.deniedPosterIds || [])
        .filter((id) => typeof id === "string" && id.startsWith("removed:"))
        .map((id) => id.slice("removed:".length))
    );
    const enrolledMembers = await prisma.classroomMember.findMany({
      where: {
        classroomId,
        ...(removedMemberIdSet.size > 0 ? { userId: { notIn: Array.from(removedMemberIdSet) } } : {}),
      },
      select: { userId: true, role: true },
    });
    const enrolledMemberIds = new Set(enrolledMembers.map((m) => m.userId));
    const nonAdminMemberIds = enrolledMembers
      .filter((m) => m.role !== "admin" && m.userId !== existingClassroom.createdById)
      .map((m) => m.userId);

    const sanitizedAllowed = Array.from(
      new Set(
        (Array.isArray(data.allowedPosterIds) ? data.allowedPosterIds : []).filter(
          (id): id is string => typeof id === "string" && enrolledMemberIds.has(id)
        )
      )
    );
    const preservedRemovedMarkers = (existingClassroom.deniedPosterIds || []).filter(
      (id) => typeof id === "string" && id.startsWith("removed:"),
    );
    const sanitizedDenied = Array.from(
      new Set([
        ...preservedRemovedMarkers,
        ...(Array.isArray(data.deniedPosterIds) ? data.deniedPosterIds : []).filter(
          (id): id is string => typeof id === "string" && enrolledMemberIds.has(id)
        ),
      ])
    );

    const updated = await prisma.classroom.update({
      where: { id: classroomId },
      data: {
        broadcastPermission: mode,
        allowedPosterIds: sanitizedAllowed,
        deniedPosterIds: sanitizedDenied,
      },
      select: {
        id: true,
        name: true,
        section: true,
        broadcastPermission: true,
        allowedPosterIds: true,
        deniedPosterIds: true,
      },
    });

    const className = updated.section ? `${updated.name} (Sec ${updated.section})` : updated.name;
    const oldMode = (existingClassroom.broadcastPermission || "admins") as
      | "admins"
      | "everyone"
      | "only_selected"
      | "everyone_except";
    const oldAllowedSet = new Set(existingClassroom.allowedPosterIds || []);
    const newAllowedSet = new Set(updated.allowedPosterIds || []);
    const oldDeniedSet = new Set(existingClassroom.deniedPosterIds || []);
    const newDeniedSet = new Set(updated.deniedPosterIds || []);

    const canMemberPost = (
      targetId: string,
      permMode: string,
      allowedSet: Set<string>,
      deniedSet: Set<string>
    ): boolean => {
      if (permMode === "everyone") return true;
      if (permMode === "only_selected") return allowedSet.has(targetId);
      if (permMode === "everyone_except") return !deniedSet.has(targetId);
      return false;
    };

    // Track enrolled non-admin members whose effective posting capability actually changed
    const targetedUsersGranted = new Set<string>();
    const targetedUsersRestricted = new Set<string>();

    if (mode === "only_selected" || mode === "everyone_except") {
      for (const memberId of nonAdminMemberIds) {
        if (memberId === userId) continue;
        const wasAllowed = canMemberPost(memberId, oldMode, oldAllowedSet, oldDeniedSet);
        const isNowAllowed = canMemberPost(memberId, mode, newAllowedSet, newDeniedSet);
        if (!wasAllowed && isNowAllowed) {
          targetedUsersGranted.add(memberId);
        } else if (wasAllowed && !isNowAllowed) {
          targetedUsersRestricted.add(memberId);
        }
      }
    }

    // 1. Send personalized 1-on-1 push to students granted permission
    for (const targetId of targetedUsersGranted) {
      if (targetId === userId) continue;
      PushNotificationService.sendToUser(
        targetId,
        `🎉 Broadcast Access Granted: ${className}`,
        `You have been granted permission to post section announcements by the CR.`,
        {
          type: "classroom_access_updated",
          classroomId,
          route: `/classrooms/${classroomId}`,
          url: `/classrooms/${classroomId}`,
          granted: "true",
        }
      ).catch((err) => console.error(`[ClassroomPermissions] Error sending grant push to ${targetId}:`, err));
    }

    // 2. Send personalized 1-on-1 push to students whose permission was revoked
    for (const targetId of targetedUsersRestricted) {
      if (targetId === userId) continue;
      PushNotificationService.sendToUser(
        targetId,
        `🔒 Broadcast Access Restricted: ${className}`,
        `Your posting access in ${className} was restricted by the Class Representative.`,
        {
          type: "classroom_access_updated",
          classroomId,
          route: `/classrooms/${classroomId}`,
          url: `/classrooms/${classroomId}`,
          granted: "false",
        }
      ).catch((err) => console.error(`[ClassroomPermissions] Error sending revoke push to ${targetId}:`, err));
    }

    // 3. Send general update push to the classroom members so all peers' screens auto-refresh
    PushNotificationService.sendToClassroomMembers(
      classroomId,
      userId,
      "Broadcast Permissions Updated",
      mode === "everyone" 
        ? `Posting in ${className} is now open to all classmates.`
        : mode === "admins"
        ? `Posting in ${className} is now restricted to Class Representatives.`
        : `Posting permissions in ${className} have been updated.`,
      {
        type: "classroom_access_updated",
        classroomId,
        route: `/classrooms/${classroomId}`,
        url: `/classrooms/${classroomId}`,
      }
    ).catch((err) => {
      console.error("[ClassroomPermissions] FCM push dispatch error:", err);
    });

    return updated;
  }

  /**
   * Creates an announcement for a classroom (CR/Admin or authorized member).
   */
  static async createAnnouncement(userId: string, classroomId: string, data: {
    title: string;
    content: string;
    importance?: "low" | "medium" | "high";
    attachmentUrls?: string[];
  }) {
    const member = await prisma.classroomMember.findUnique({
      where: {
        classroomId_userId: {
          classroomId,
          userId,
        },
      },
      include: {
        classroom: true,
      },
    });

    if (!member) {
      const err = new Error("Access denied: You are not enrolled in this classroom");
      (err as any).status = 403;
      throw err;
    }

    if (member.classroom.deletedAt) {
      const err = new Error("Cannot post announcements in a disbanded classroom");
      (err as any).status = 400;
      throw err;
    }

    const deniedList = member.classroom.deniedPosterIds || [];
    if (deniedList.includes(`removed:${userId}`)) {
      const err = new Error("You have been removed from this classroom");
      (err as any).status = 403;
      throw err;
    }

    const isCrOrAdmin = member.role === "admin" || member.classroom.createdById === userId;
    const perm = member.classroom.broadcastPermission || "admins";
    const allowedList = member.classroom.allowedPosterIds || [];

    let canPost = false;
    if (isCrOrAdmin) {
      canPost = true;
    } else if (perm === "everyone") {
      canPost = true;
    } else if (perm === "only_selected") {
      canPost = allowedList.includes(userId);
    } else if (perm === "everyone_except") {
      canPost = !deniedList.includes(userId);
    } else {
      canPost = false;
    }

    if (!canPost) {
      const err = new Error("Only authorized members can post announcements in this classroom");
      (err as any).status = 403;
      throw err;
    }

    const isHigh = data.importance === "high";
    const MAX_DATA_URI_LENGTH = 6 * 1024 * 1024;
    const validatedAttachments: string[] = [];
    if (Array.isArray(data.attachmentUrls)) {
      for (const rawAtt of data.attachmentUrls.slice(0, 6)) {
        if (typeof rawAtt !== "string") continue;
        const trimmed = rawAtt.trim();
        if (!trimmed) continue;

        const isValidUrlOrDataUri = (val: string) =>
          /^https:\/\/\S{1,2040}$/i.test(val) ||
          (val.length <= MAX_DATA_URI_LENGTH &&
            /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(val));

        if (trimmed.startsWith("{")) {
          try {
            const parsed = JSON.parse(trimmed);
            const urlVal = typeof parsed?.url === "string" ? parsed.url.trim() : "";
            if (!urlVal || !isValidUrlOrDataUri(urlVal)) {
              const err = new Error("Unsupported or oversized attachment. Only HTTPS links and PDF/PNG/JPEG/WEBP files (under 4MB) are allowed.");
              (err as any).status = 400;
              throw err;
            }
            validatedAttachments.push(
              JSON.stringify({
                name: typeof parsed.name === "string" ? parsed.name.slice(0, 180) : "Attachment",
                type: typeof parsed.type === "string" ? parsed.type.slice(0, 80) : "application/octet-stream",
                size: typeof parsed.size === "number" && Number.isFinite(parsed.size) ? Math.max(0, Math.round(parsed.size)) : 0,
                url: urlVal,
              })
            );
            continue;
          } catch (e: any) {
            if (e?.status === 400) throw e;
          }
        }

        if (isValidUrlOrDataUri(trimmed)) {
          validatedAttachments.push(trimmed);
        } else {
          const err = new Error("Unsupported or oversized attachment. Only HTTPS links and PDF/PNG/JPEG/WEBP files (under 4MB) are allowed.");
          (err as any).status = 400;
          throw err;
        }
      }
    }

    const announcement = await prisma.announcement.create({
      data: {
        classroomId,
        title: data.title,
        body: data.content,
        category: "academic",
        isPinned: isHigh,
        createdById: userId,
        attachmentUrls: validatedAttachments,
      },
      include: {
        createdBy: {
          select: { name: true },
        },
        classroom: {
          select: { name: true, section: true },
        },
      },
    });

    // Send high-priority FCM notification asynchronously to all enrolled members
    const importancePrefix = data.importance === "high" ? "🚨 Urgent Notice: " : data.importance === "medium" ? "📢 Notice: " : "";
    const classroomTag = announcement.classroom?.section 
      ? `${announcement.classroom.name} (Sec ${announcement.classroom.section})` 
      : announcement.classroom?.name || "Classroom";
    const pushTitle = `${importancePrefix}${classroomTag}`;
    const pushBody = `${data.title} — ${data.content}`.slice(0, 150);

    PushNotificationService.sendToClassroomMembers(
      classroomId,
      userId,
      pushTitle,
      pushBody,
      {
        type: "classroom_announcement",
        classroomId,
        announcementId: announcement.id,
        id: announcement.id,
        title: String(data.title || "").slice(0, 140),
        content: String(data.content || "").slice(0, 400),
        body: String(data.content || "").slice(0, 400),
        authorName: String((announcement.createdBy as any)?.name || "Classroom Admin").slice(0, 80),
        importance: data.importance || "low",
        isPinned: String(Boolean(announcement.isPinned)),
        createdAt: announcement.createdAt ? new Date(announcement.createdAt).toISOString() : new Date().toISOString(),
        route: `/classrooms/${classroomId}`,
        url: `/classrooms/${classroomId}`,
      }
    ).catch((err) => {
      console.error("[ClassroomAnnouncement] FCM push dispatch error:", err);
    });

    return {
      ...announcement,
      content: announcement.body,
      importance: data.importance || (announcement.isPinned ? "high" : "low"),
    };
  }

  /**
   * Disbands/deletes a classroom (CR/Admin only).
   * Notifies all enrolled peers via FCM push and marks the classroom as disbanded.
   */
  static async deleteClassroom(userId: string, classroomId: string) {
    const classroom = await prisma.classroom.findUnique({
      where: { id: classroomId },
      include: {
        members: {
          include: {
            user: {
              select: { id: true, name: true },
            },
          },
        },
        createdBy: {
          select: { id: true, name: true },
        },
      },
    });

    if (!classroom) {
      throw new Error("Classroom not found");
    }

    const currentMember = classroom.members.find((m) => m.userId === userId);
    if (classroom.createdById !== userId && (!currentMember || currentMember.role !== "admin")) {
      const err = new Error("Only classroom admins can delete or disband this classroom");
      (err as any).status = 403;
      throw err;
    }

    // 1. Immediately wipe all announcements for this classroom so no orphan data lingers in the DB
    await prisma.announcement.deleteMany({
      where: { classroomId },
    }).catch((err) => console.error("[DeleteClassroom] Error clearing announcements:", err));

    // 2. Notify all enrolled peers via high-priority FCM
    const peers = classroom.members.filter((m) => m.userId !== userId);
    if (peers.length > 0) {
      const adminName = classroom.createdBy?.name || "Class Representative";
      const tag = classroom.section ? `${classroom.name} (Sec ${classroom.section})` : classroom.name;
      const pushTitle = `⚠️ Classroom Disbanded: ${tag}`;
      const pushBody = `${adminName} has disbanded this section hub. Please remove it from your dashboard.`;

      PushNotificationService.sendToClassroomMembers(
        classroomId,
        userId,
        pushTitle,
        pushBody,
        {
          type: "classroom_deleted",
          classroomId,
          classroomName: classroom.name,
          route: "/classrooms",
          url: "/classrooms",
        }
      ).catch((err) => {
        console.error("[DeleteClassroom] FCM notification dispatch error:", err);
      });

      // Set deletedAt timestamp to mark as disbanded on enrolled peers' dashboards
      await prisma.classroom.update({
        where: { id: classroomId },
        data: { deletedAt: new Date() },
      });

      // Remove the admin's own membership so it's instantly cleared from their dashboard
      await prisma.classroomMember.deleteMany({
        where: {
          classroomId,
          userId,
        },
      });

      return {
        success: true,
        message: "Classroom disbanded, announcements purged, and enrolled peers notified",
      };
    } else {
      // No enrolled peers: detach linked assignments & notes cleanly before deleting classroom
      await Promise.all([
        prisma.assignment.updateMany({ where: { classroomId }, data: { classroomId: null } }).catch(() => {}),
        prisma.note.updateMany({ where: { classroomId }, data: { classroomId: null } }).catch(() => {}),
      ]);
      await prisma.classroom.delete({
        where: { id: classroomId },
      }).catch((err) => console.error("[DeleteClassroom] Error deleting classroom row:", err));

      return {
        success: true,
        message: "Classroom and announcements permanently erased from database",
      };
    }
  }

  /**
   * Removes a member from a classroom (CR/Admin only), sends FCM push notification,
   * and marks the member as removed so their dashboard shows a greyed-out card to delete.
   */
  static async removeMember(adminUserId: string, classroomId: string, targetUserId: string) {
    const classroom = await prisma.classroom.findUnique({
      where: { id: classroomId },
      include: {
        createdBy: { select: { name: true } },
        members: { where: { userId: { in: [adminUserId, targetUserId] } } },
      },
    });
    if (!classroom) {
      const err = new Error("Classroom not found");
      (err as any).status = 404;
      throw err;
    }
    const adminMembership = classroom.members.find((m) => m.userId === adminUserId);
    const isAdmin = classroom.createdById === adminUserId || adminMembership?.role === "admin";
    if (!isAdmin) {
      const err = new Error("Only the Classroom CR/Admin can remove members");
      (err as any).status = 403;
      throw err;
    }
    if (targetUserId === adminUserId || targetUserId === classroom.createdById) {
      const err = new Error("Cannot remove the Classroom CR/Admin");
      (err as any).status = 400;
      throw err;
    }
    const targetMembership = classroom.members.find((m) => m.userId === targetUserId);
    if (!targetMembership) {
      return { success: true, message: "Member already removed" };
    }

    const marker = `removed:${targetUserId}`;
    const existingDenied = classroom.deniedPosterIds || [];
    if (!existingDenied.includes(marker)) {
      await prisma.classroom.update({
        where: { id: classroomId },
        data: {
          deniedPosterIds: [...existingDenied, marker],
        },
      });
    }

    const adminName = classroom.createdBy?.name || "Class Representative";
    const tag = classroom.section ? `${classroom.name} (Sec ${classroom.section})` : classroom.name;
    PushNotificationService.sendToUser(
      targetUserId,
      `🚫 Removed from ${tag}`,
      `${adminName} removed you from this classroom. Open ClassroomHub to remove it from your dashboard.`,
      {
        type: "classroom_removed",
        classroomId,
        classroomName: classroom.name,
        route: "/classrooms",
        url: "/classrooms",
      },
    ).catch((err) => {
      console.error("[RemoveMember] FCM push dispatch error:", err);
    });

    return {
      success: true,
      removedUserId: targetUserId,
      message: "Member removed and notified via FCM",
    };
  }

  /**
   * Leaves or removes a classroom from the user's dashboard (peers cleanup).
   */
  static async leaveClassroom(userId: string, classroomId: string) {
    const classroom = await prisma.classroom.findUnique({
      where: { id: classroomId },
      select: { id: true, deletedAt: true, deniedPosterIds: true, createdById: true },
    });

    if (classroom && !classroom.deletedAt) {
      const removedIds = (classroom.deniedPosterIds || [])
        .filter((x) => typeof x === "string" && x.startsWith("removed:"))
        .map((x) => x.slice("removed:".length));
      const activeMembers = await prisma.classroomMember.findMany({
        where: {
          classroomId,
          ...(removedIds.length > 0 ? { userId: { notIn: removedIds } } : {}),
        },
        select: { userId: true, role: true },
      });
      const currentMember = activeMembers.find((m) => m.userId === userId);
      const otherMembersExist = activeMembers.some((m) => m.userId !== userId);
      if (otherMembersExist) {
        if (classroom.createdById === userId) {
          const err = new Error("As the classroom creator, disband/delete the classroom instead of leaving while peers are still enrolled.");
          (err as any).status = 400;
          throw err;
        }
        if (currentMember?.role === "admin") {
          const otherAdminExists = activeMembers.some(
            (m) => m.userId !== userId && (m.role === "admin" || m.userId === classroom.createdById)
          );
          if (!otherAdminExists) {
            const err = new Error("You are the last admin. Appoint another CR/admin before leaving.");
            (err as any).status = 400;
            throw err;
          }
        }
      }
    }

    await prisma.classroomMember.deleteMany({
      where: {
        classroomId,
        userId,
      },
    });

    // Clear any removed:<userId> marker so user can re-join cleanly later if invited
    const marker = `removed:${userId}`;
    if (classroom?.deniedPosterIds?.includes(marker)) {
      await prisma.classroom
        .update({
          where: { id: classroomId },
          data: {
            deniedPosterIds: classroom.deniedPosterIds.filter((id) => id !== marker),
          },
        })
        .catch(() => {});
    }

    // If classroom was already marked deleted and all members have cleaned up, purge it
    const remaining = await prisma.classroomMember.count({
      where: { classroomId },
    });

    if (classroom?.deletedAt && remaining === 0) {
      await Promise.all([
        prisma.assignment.updateMany({ where: { classroomId }, data: { classroomId: null } }).catch(() => {}),
        prisma.note.updateMany({ where: { classroomId }, data: { classroomId: null } }).catch(() => {}),
      ]);
      await prisma.classroom.delete({ where: { id: classroomId } }).catch(() => {});
    }

    return {
      success: true,
      message: "Classroom removed from your dashboard",
    };
  }

  /**
   * Updates classroom metadata (e.g. renaming classroom during semester transition).
   */
  static async updateClassroom(
    userId: string,
    classroomId: string,
    data: {
      name?: string;
      section?: string;
      department?: string;
      batch?: string;
    }
  ) {
    const existing = await prisma.classroom.findUnique({
      where: { id: classroomId },
      select: {
        id: true,
        name: true,
        createdById: true,
        deletedAt: true,
      },
    });

    if (!existing || existing.deletedAt) {
      throw new Error("Classroom not found");
    }

    const member = await prisma.classroomMember.findUnique({
      where: {
        classroomId_userId: {
          classroomId,
          userId,
        },
      },
    });

    if (!member || (member.role !== "admin" && existing.createdById !== userId)) {
      const err = new Error("Only classroom admins can rename or update classroom details");
      (err as any).status = 403;
      throw err;
    }

    const updatePayload: Record<string, string | null> = {};
    if (typeof data.name === "string" && data.name.trim()) {
      updatePayload.name = data.name.trim();
    }
    if (typeof data.section === "string") {
      updatePayload.section = data.section.trim() || null;
    }
    if (typeof data.department === "string") {
      updatePayload.department = data.department.trim() || null;
    }
    if (typeof data.batch === "string") {
      updatePayload.batch = data.batch.trim() || null;
    }

    return prisma.classroom.update({
      where: { id: classroomId },
      data: updatePayload,
    });
  }
}

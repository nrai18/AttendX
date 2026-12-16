import { Response } from "express";
import { ClassroomService } from "../services/classroom.service";
import { ClassroomPollService } from "../services/classroom_poll.service";
import { AuthenticatedRequest } from "../middleware/authenticate";

export class ClassroomController {
  static async createClassroom(req: AuthenticatedRequest, res: Response) {
    try {
      const { name, section, department, batch, semesterId } = req.body;
      if (!name) {
        return res.status(400).json({ message: "Classroom name is required" });
      }

      const classroom = await ClassroomService.createClassroom(req.user!.userId, {
        name,
        section,
        department,
        batch,
        semesterId,
      });

      res.status(201).json(classroom);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  static async joinClassroom(req: AuthenticatedRequest, res: Response) {
    try {
      const { joinCode } = req.body;
      if (typeof joinCode !== "string" || !joinCode.trim()) {
        return res.status(400).json({ message: "Valid join code is required" });
      }

      const member = await ClassroomService.joinClassroom(req.user!.userId, joinCode);
      res.status(200).json(member);
    } catch (error: any) {
      if (
        error?.status === 400 ||
        error?.message?.includes("Invalid join code") ||
        error?.message?.includes("already a member")
      ) {
        return res.status(400).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to join classroom" });
    }
  }

  static async getUserClassrooms(req: AuthenticatedRequest, res: Response) {
    try {
      const classrooms = await ClassroomService.getUserClassrooms(req.user!.userId);
      res.json(classrooms);
    } catch (error: any) {
      res.status(500).json({ message: "Failed to fetch classrooms" });
    }
  }

  static async getClassroomFeed(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const feed = await ClassroomService.getClassroomFeed(req.user!.userId, String(id));
      res.json(feed);
    } catch (error: any) {
      if (
        error?.status === 403 ||
        error?.message?.includes("Access denied") ||
        error?.message?.includes("removed")
      ) {
        return res.status(403).json({ message: error.message });
      }
      res.status(error?.status || 500).json({ message: error?.message || "Failed to fetch classroom feed" });
    }
  }

  static async getClassroomMembers(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const members = await ClassroomService.getClassroomMembers(req.user!.userId, String(id));
      res.json(members);
    } catch (error: any) {
      console.error("[ClassroomController] getClassroomMembers error:", error);
      if (error.status === 403 || error.message.includes("Access denied")) {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to fetch classroom members" });
    }
  }

  static async updateClassroom(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { name, section, department, batch } = req.body;
      if (name !== undefined && (typeof name !== "string" || !name.trim())) {
        return res.status(400).json({ message: "Classroom name cannot be empty" });
      }
      const updated = await ClassroomService.updateClassroom(req.user!.userId, String(id), {
        name,
        section,
        department,
        batch,
      });
      res.json(updated);
    } catch (error: any) {
      console.error("[ClassroomController] updateClassroom error:", error);
      if (error.status === 403 || error.message.includes("Only classroom admins")) {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: error.message || "Failed to update classroom" });
    }
  }

  static async updateBroadcastPermissions(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { broadcastPermission, allowedPosterIds, deniedPosterIds } = req.body;
      const updated = await ClassroomService.updateBroadcastPermissions(req.user!.userId, String(id), {
        broadcastPermission,
        allowedPosterIds,
        deniedPosterIds,
      });
      res.json(updated);
    } catch (error: any) {
      console.error("[ClassroomController] updateBroadcastPermissions error:", error);
      if (error.status === 403 || error.message.includes("Only classroom admins")) {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: "Failed to update broadcast permissions" });
    }
  }

  static async createAnnouncement(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const { title, content, importance, attachmentUrls } = req.body;
      if (!title || !content) {
        return res.status(400).json({ message: "Title and content are required" });
      }

      // Safeguard database storage: enforce strict limits on attachments
      const safeAttachments: string[] = [];
      if (Array.isArray(attachmentUrls)) {
        if (attachmentUrls.length > 2) {
          return res.status(400).json({ message: "Maximum 2 document attachments allowed per announcement" });
        }
        for (const item of attachmentUrls) {
          if (typeof item === "string") {
            // Strict length cap: 2.5MB base64 ceiling to protect Neon Postgres storage limits
            if (item.length > 2.5 * 1024 * 1024) {
              return res.status(400).json({ message: "Attachment exceeds 1.5MB size limit to preserve database capacity" });
            }
            safeAttachments.push(item);
          }
        }
      }

      const announcement = await ClassroomService.createAnnouncement(req.user!.userId, String(id), {
        title,
        content,
        importance,
        attachmentUrls: safeAttachments,
      });

      res.status(201).json(announcement);
    } catch (error: any) {
      console.error("[ClassroomController] createAnnouncement error:", error);
      if (error?.status === 400) {
        return res.status(400).json({ message: error.message || "Invalid announcement payload" });
      }
      if (error?.status === 403 || error?.message?.includes("Only") || error?.message?.includes("restricted")) {
        return res.status(403).json({ message: error.message || "Posting restricted in this section" });
      }
      res.status(error?.status || 500).json({ message: error?.message || "Failed to create announcement" });
    }
  }

  static async deleteClassroom(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const result = await ClassroomService.deleteClassroom(req.user!.userId, String(id));
      res.json(result);
    } catch (error: any) {
      console.error("[ClassroomController] deleteClassroom error:", error);
      if (error.status === 403 || error.message.includes("Only classroom admins")) {
        return res.status(403).json({ message: error.message });
      }
      res.status(500).json({ message: error.message || "Failed to delete classroom" });
    }
  }

  static async leaveClassroom(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const result = await ClassroomService.leaveClassroom(req.user!.userId, String(id));
      res.json(result);
    } catch (error: any) {
      console.error("[ClassroomController] leaveClassroom error:", error);
      res.status(error.status || 500).json({ message: error.message || "Failed to leave classroom" });
    }
  }

  static async removeMember(req: AuthenticatedRequest, res: Response) {
    try {
      const { id, memberId } = req.params;
      const result = await ClassroomService.removeMember(
        req.user!.userId,
        String(id),
        String(memberId),
      );
      res.json(result);
    } catch (error: any) {
      console.error("[ClassroomController] removeMember error:", error);
      res.status(error.status || 500).json({ message: error.message || "Failed to remove member" });
    }
  }

  static async createPoll(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const poll = await ClassroomPollService.createPoll(
        req.user!.userId,
        String(id),
        req.body || {}
      );
      res.status(201).json(poll);
    } catch (error: any) {
      const status = error.status || 500;
      res.status(status).json({ message: error.message || "Failed to create poll" });
    }
  }

  static async castPollVote(req: AuthenticatedRequest, res: Response) {
    try {
      const { id, pollId } = req.params;
      const optionIds = Array.isArray(req.body?.optionIds)
        ? req.body.optionIds
        : typeof req.body?.optionId === "string"
          ? [req.body.optionId]
          : [];
      const poll = await ClassroomPollService.castVote(
        req.user!.userId,
        String(id),
        String(pollId),
        optionIds
      );
      res.json(poll);
    } catch (error: any) {
      const status = error.status || 500;
      res.status(status).json({ message: error.message || "Failed to submit vote" });
    }
  }

  static async stopPoll(req: AuthenticatedRequest, res: Response) {
    try {
      const { id, pollId } = req.params;
      const poll = await ClassroomPollService.stopPoll(
        req.user!.userId,
        String(id),
        String(pollId)
      );
      res.json(poll);
    } catch (error: any) {
      const status = error.status || 500;
      res.status(status).json({ message: error.message || "Failed to stop poll" });
    }
  }

  static async getPollVotes(req: AuthenticatedRequest, res: Response) {
    try {
      const { id, pollId } = req.params;
      const details = await ClassroomPollService.getPollVotes(
        req.user!.userId,
        String(id),
        String(pollId)
      );
      res.json(details);
    } catch (error: any) {
      const status = error.status || 500;
      res.status(status).json({ message: error.message || "Failed to fetch poll stats" });
    }
  }

  static async deletePoll(req: AuthenticatedRequest, res: Response) {
    try {
      const { id, pollId } = req.params;
      const result = await ClassroomPollService.deletePoll(
        req.user!.userId,
        String(id),
        String(pollId)
      );
      res.json(result);
    } catch (error: any) {
      const status = error.status || 500;
      res.status(status).json({ message: error.message || "Failed to delete poll" });
    }
  }
}

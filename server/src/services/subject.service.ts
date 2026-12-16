import { prisma } from "../lib/prisma";
import { CacheService } from "./cache.service";

export class SubjectService {
  static async listSubjects(userId: string, semesterId?: string) {
    let targetSemesterId = semesterId;
    
    if (!targetSemesterId) {
      const activeSemester = await CacheService.getOrSet(
        userId,
        "semesters:active",
        () =>
          prisma.semester.findFirst({
            where: { userId, isActive: true }
          })
      );
      if (activeSemester) {
        targetSemesterId = activeSemester.id;
      }
    }

    if (targetSemesterId) {
      return prisma.subject.findMany({
        where: {
          userId,
          semesterId: targetSemesterId,
        },
        include: {
          semester: true,
          timetableSlots: true,
          _count: { select: { attendance: true } },
        },
        orderBy: { name: "asc" },
      });
    }

    return prisma.subject.findMany({
      where: {
        userId,
        ...(targetSemesterId && { semesterId: targetSemesterId }),
      },
      include: {
        timetableSlots: true,
        _count: { select: { attendance: true } },
      },
      orderBy: { name: "asc" },
    });
  }

  static async createSubject(userId: string, data: any) {
    let semesterId = data.semesterId;

    if (semesterId) {
      const ownsSemester = await prisma.semester.findFirst({
        where: { id: semesterId, userId }
      });
      if (!ownsSemester) throw new Error("Forbidden: Semester does not belong to user");
    } else {
      let activeSemester = await prisma.semester.findFirst({
        where: { userId, isActive: true }
      });
      
      if (!activeSemester) {
        throw new Error("No active semester found. Please create and activate a semester first.");
      }
      semesterId = activeSemester.id;
    }

    const newSubject = await prisma.subject.create({
      data: {
        userId,
        semesterId,
        name: data.name,
        code: data.code,
        credits: data.credits !== undefined && data.credits !== null && data.credits !== "" ? Number(data.credits) : undefined,
        faculty: data.faculty,
        colorHex: data.colorHex || "#8b5cf6",
        targetAttendance: data.targetAttendance !== undefined && data.targetAttendance !== null && data.targetAttendance !== "" ? Number(data.targetAttendance) : undefined,
      },
    });
    CacheService.del(userId, "onboarding:status").catch(() => {});
    return newSubject;
  }

  static async updateSubject(userId: string, subjectId: string, data: any) {
    const subject = await prisma.subject.findFirst({
      where: { id: subjectId, userId },
    });

    if (!subject) {
      throw new Error("Subject not found");
    }

    const updateData: any = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.code !== undefined) updateData.code = data.code;
    if (data.faculty !== undefined) updateData.faculty = data.faculty;
    if (data.colorHex !== undefined) updateData.colorHex = data.colorHex;
    if (data.credits !== undefined) updateData.credits = data.credits !== null && data.credits !== "" ? Number(data.credits) : null;
    if (data.targetAttendance !== undefined) updateData.targetAttendance = data.targetAttendance !== null && data.targetAttendance !== "" ? Number(data.targetAttendance) : null;

    return prisma.subject.update({
      where: { id: subject.id },
      data: updateData,
    });
  }

  static async deleteSubject(userId: string, subjectId: string) {
    const subject = await prisma.subject.findFirst({
      where: { id: subjectId, userId },
    });

    if (!subject) {
      // Ghost subject: Already deleted from subjects table. Clean up any dangling references.
      await prisma.attendance.deleteMany({ where: { subjectId, userId } }).catch(() => null);
      await prisma.timetableSlot.deleteMany({ where: { subjectId, semester: { userId } } }).catch(() => null);
      await prisma.timetableOverride.deleteMany({ where: { subjectId, semester: { userId } } }).catch(() => null);
      return { success: true, message: "Ghost subject cleaned up successfully", ghost: true };
    }

    // Clean up non-cascading references atomically before deleting subject
    const deleted = await prisma.$transaction(async (tx) => {
      const [subjectSlots, subjectOverrides] = await Promise.all([
        tx.timetableSlot.findMany({
          where: { subjectId: subject.id },
          select: { id: true },
        }),
        tx.timetableOverride.findMany({
          where: { subjectId: subject.id },
          select: { id: true },
        }),
      ]);
      const slotIds = subjectSlots.map((s) => s.id);
      const overrideIds = subjectOverrides.map((o) => o.id);

      await tx.attendance.deleteMany({ where: { subjectId: subject.id, userId } });
      await tx.assignment.updateMany({ where: { subjectId: subject.id }, data: { subjectId: null } });
      await tx.note.updateMany({ where: { subjectId: subject.id }, data: { subjectId: null } });
      await tx.export.deleteMany({ where: { subjectId: subject.id } });

      if (slotIds.length > 0) {
        await tx.attendance.deleteMany({ where: { timetableSlotId: { in: slotIds }, userId } });
        await tx.timetableOverride.deleteMany({ where: { originalSlotId: { in: slotIds } } });
        await tx.timetableSlot.deleteMany({ where: { id: { in: slotIds } } });
      }

      if (overrideIds.length > 0) {
        await tx.attendance.deleteMany({ where: { overrideId: { in: overrideIds }, userId } });
        await tx.timetableOverride.deleteMany({ where: { id: { in: overrideIds } } });
      }

      return tx.subject.delete({
        where: { id: subject.id },
      });
    });
    CacheService.del(userId, "onboarding:status").catch(() => {});
    return deleted;
  }

  static async mergeSubjects(userId: string, merges: { targetId: string, sourceId: string }[]) {
    const results: Array<{ targetId: string; sourceId: string; merged: boolean }> = [];
    const remappedIds = new Map<string, string>();
    const resolveRedirectedId = (id: string) => {
      let cur = id;
      const visited = new Set<string>();
      while (remappedIds.has(cur) && !visited.has(cur)) {
        visited.add(cur);
        cur = remappedIds.get(cur)!;
      }
      return cur;
    };

    // Execute all merges inside a single outer transaction so partial batches never corrupt state
    await prisma.$transaction(async (tx) => {
      for (const merge of merges) {
        const targetId = resolveRedirectedId(merge.targetId);
        const sourceId = resolveRedirectedId(merge.sourceId);

        if (!targetId || !sourceId || sourceId === targetId) continue;

        try {
          // Verify both exist and belong to the user
          const sourceSub = await tx.subject.findFirst({ where: { id: sourceId, userId } });
          const targetSub = await tx.subject.findFirst({ where: { id: targetId, userId } });
          
          if (!sourceSub || !targetSub) {
            throw new Error(`Subject not found for merge: ${sourceId} -> ${targetId}`);
          }
          if (sourceSub.semesterId && targetSub.semesterId && sourceSub.semesterId !== targetSub.semesterId) {
            throw new Error(`Cannot merge subjects across different semesters: ${sourceId} -> ${targetId}`);
          }

          if (targetSub.targetAttendance == null && sourceSub.targetAttendance != null) {
            await tx.subject.update({
              where: { id: targetId },
              data: { targetAttendance: sourceSub.targetAttendance },
            });
          }
          
          // 1. Process Timetable Slots & Slot Deduplication
          const sourceSlots = await tx.timetableSlot.findMany({ where: { subjectId: sourceId } });
          const targetSlots = await tx.timetableSlot.findMany({ where: { subjectId: targetId } });
          
          const normTime = (t?: string) => (t || "").trim().padStart(5, "0");
          const slotMapping = new Map<string, string>(); // sourceSlotId -> targetSlotId

          for (const sSlot of sourceSlots) {
            // Find duplicate slot in target (same day, start/end time, slotType, and active status)
            const matchingTargetSlot = targetSlots.find(tSlot => 
              tSlot.dayOfWeek === sSlot.dayOfWeek &&
              normTime(tSlot.startTime) === normTime(sSlot.startTime) &&
              normTime(tSlot.endTime) === normTime(sSlot.endTime) &&
              (tSlot.slotType || "lecture").toLowerCase() === (sSlot.slotType || "lecture").toLowerCase() &&
              ((tSlot.validUntil === null && sSlot.validUntil === null) ||
               (tSlot.validUntil !== null && sSlot.validUntil !== null))
            );

            if (matchingTargetSlot) {
              // Re-point references from duplicate slot to matching target slot, deduplicating same-day slot collisions first
              slotMapping.set(sSlot.id, matchingTargetSlot.id);
              await tx.timetableOverride.updateMany({
                where: { originalSlotId: sSlot.id },
                data: { originalSlotId: matchingTargetSlot.id }
              });
              const sSlotLogs = await tx.attendance.findMany({ where: { timetableSlotId: sSlot.id } });
              const existingMatchingSlotLogs = await tx.attendance.findMany({
                where: { subjectId: sourceId, timetableSlotId: matchingTargetSlot.id }
              });
              const existingDaySet = new Set(
                existingMatchingSlotLogs.map((l) => `${l.userId}|${new Date(l.date).toISOString().slice(0, 10)}`)
              );
              for (const sLog of sSlotLogs) {
                const k = `${sLog.userId}|${new Date(sLog.date).toISOString().slice(0, 10)}`;
                if (existingDaySet.has(k)) {
                  await tx.attendance.delete({ where: { id: sLog.id } });
                } else {
                  await tx.attendance.update({
                    where: { id: sLog.id },
                    data: { timetableSlotId: matchingTargetSlot.id },
                  });
                  existingDaySet.add(k);
                }
              }
              await tx.timetableSlot.delete({ where: { id: sSlot.id } });
            } else {
              // Unique slot that target didn't have: transfer ownership to target subject
              await tx.timetableSlot.update({
                where: { id: sSlot.id },
                data: { subjectId: targetId }
              });
            }
          }

          // 2. Move Attendance Logs & Resolve Collisions
          const sourceLogs = await tx.attendance.findMany({ where: { subjectId: sourceId } });
          const targetLogs = await tx.attendance.findMany({ where: { subjectId: targetId } });
          
          const dateKeyOf = (d: Date | string) => {
            const dt = new Date(d);
            const ist = new Date(dt.getTime() + 5.5 * 3600 * 1000);
            return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`;
          };

          for (const log of sourceLogs) {
            const mappedSlotId = log.timetableSlotId ? (slotMapping.get(log.timetableSlotId) || log.timetableSlotId) : null;
            const logDateKey = dateKeyOf(log.date);

            // Handle collision against unique constraint `[userId, subjectId, date, timetableSlotId]`
            // while preserving distinct extra-class override logs on the same day.
            const collision = targetLogs.find(t =>
              dateKeyOf(t.date) === logDateKey &&
              (t.timetableSlotId || null) === mappedSlotId &&
              (mappedSlotId !== null || (t.overrideId || null) === (log.overrideId || null))
            );
            
            if (collision) {
              const isLogAttended = ["present", "absent", "medical", "od"].includes(log.status);
              const isColAttended = ["present", "absent", "medical", "od"].includes(collision.status);

              if (isLogAttended && !isColAttended) {
                // Real attendance overrides cancelled/off placeholder
                await tx.attendance.update({
                  where: { id: collision.id },
                  data: { status: log.status, remarks: log.remarks || collision.remarks }
                });
                collision.status = log.status;
              } else if (log.remarks && !collision.remarks) {
                await tx.attendance.update({
                  where: { id: collision.id },
                  data: { remarks: log.remarks }
                });
              }
              // Delete source log to avoid @@unique collision
              await tx.attendance.delete({ where: { id: log.id } });
            } else {
              await tx.attendance.update({
                where: { id: log.id },
                data: { 
                  subjectId: targetId,
                  timetableSlotId: mappedSlotId
                }
              });
              // Register into targetLogs so subsequent sourceLogs check against it
              targetLogs.push({ ...log, subjectId: targetId, timetableSlotId: mappedSlotId });
            }
          }
          
          // 3. Transfer all other relational data to targetId
          await tx.timetableOverride.updateMany({
            where: { subjectId: sourceId },
            data: { subjectId: targetId }
          });
          
          await tx.assignment.updateMany({
            where: { subjectId: sourceId },
            data: { subjectId: targetId }
          });
          
          await tx.note.updateMany({
            where: { subjectId: sourceId },
            data: { subjectId: targetId }
          });
          
          await tx.export.updateMany({
            where: { subjectId: sourceId },
            data: { subjectId: targetId }
          });
          
          // 4. Delete the duplicate source subject cleanly
          await tx.subject.delete({ where: { id: sourceId } });

          remappedIds.set(sourceId, targetId);
          results.push({ targetId, sourceId, merged: true });
        } catch (error: any) {
          console.error(`Failed to merge ${sourceId} into ${targetId}:`, error);
          throw error; // Roll back the entire outer transaction
        }
      }
    });

    return results;
  }
}

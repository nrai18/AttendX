import cron from 'node-cron';
import { BirthdayService } from './birthday.service';
import { prisma } from '../lib/prisma';
import { PushNotificationService } from './push_notification.service';
import { SemesterService } from './semester.service';
import { redisClient } from '../lib/redis';

export class CronService {
  static init() {
    // Run every day at 8:00 AM IST
    cron.schedule('0 8 * * *', async () => {
      console.log('[Cron] Running daily birthday check...');
      try {
        const result = await BirthdayService.ensureBirthdaySentForAll();
        console.log(`[Cron] Birthday check complete. Sent ${result.sentCount} greeting(s):`, result.recipients);
      } catch (error) {
        console.error('[Cron] Error running birthday check:', error);
      }
    }, {
      timezone: 'Asia/Kolkata'
    });

    // Weekly/Monthly report crons intentionally omitted until real batch dispatcher is enabled (avoids waking serverless DB with no-op queries)

    // Schedule Daily Semester End Check (9:00 AM IST)
    cron.schedule('0 9 * * *', async () => {
      console.log('[Cron] Checking for completed semesters...');
      try {
        const nowIstIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const todayIstMidnightUtc = new Date(`${nowIstIso}T00:00:00.000Z`);
        const activeSemesters = await prisma.semester.findMany({
          where: {
            isActive: true,
            endDate: { lt: todayIstMidnightUtc }
          }
        });

        for (const sem of activeSemesters) {
          if (redisClient.status === 'ready') {
            try {
              const acquired = await redisClient.set(`semester_end_notified:${sem.id}`, '1', 'EX', 90 * 24 * 60 * 60, 'NX');
              if (!acquired) continue;
            } catch {}
          }

          const semNumMatch = sem.name.match(/semester\s*(\d+)/i);
          let nextSemName = "your next semester";
          if (semNumMatch) {
            const nextNum = parseInt(semNumMatch[1], 10) + 1;
            const yr = Math.ceil(nextNum / 2);
            const suffix = yr === 1 ? "1st" : yr === 2 ? "2nd" : yr === 3 ? "3rd" : `${yr}th`;
            nextSemName = `Semester ${nextNum} (${suffix} Year)`;
          }

          await PushNotificationService.sendToUser(
            sem.userId,
            "🎓 Semester Completed!",
            `Congratulations! ${sem.name} has concluded. Tap to reset app data & start ${nextSemName}!`,
            {
              type: "semester_transition",
              semesterId: sem.id,
              url: "/today?promptSemesterTransition=true",
              route: "/today?promptSemesterTransition=true"
            }
          );
        }

        // Next-Semester Commencement Call-Back Notification (9:00 AM IST on suggestedNextStartDate)
        const pendingTransitionSemesters = await prisma.semester.findMany({
          where: { isActive: true },
          select: { id: true, userId: true, name: true },
        });
        for (const sem of pendingTransitionSemesters) {
          try {
            const trStatus = await SemesterService.getTransitionStatus(sem.userId);
            if (
              trStatus?.hasActiveSemester &&
              trStatus.nextSemester?.suggestedStartDate === nowIstIso &&
              (trStatus.transitionStage === "all_done" || trStatus.shouldPromptTransition)
            ) {
              if (redisClient.status === 'ready') {
                const acquired = await redisClient
                  .set(`semester_commence_notified:${sem.id}:${nowIstIso}`, '1', 'EX', 7 * 24 * 60 * 60, 'NX')
                  .catch(() => null);
                if (!acquired) continue;
              }
              const nextName = trStatus.nextSemester?.name || "Next Semester";
              await PushNotificationService.sendToUser(
                sem.userId,
                `🚀 ${nextName} Starts Today!`,
                `Welcome back! Classes commence today — tap to transition from ${sem.name} cleanly.`,
                {
                  type: "semester_transition",
                  semesterId: sem.id,
                  url: "/today?promptSemesterTransition=true",
                  route: "/today?promptSemesterTransition=true",
                }
              );
            }
          } catch {}
        }
      } catch (e) {
        console.error('[Cron] Error running semester completion check:', e);
      }
    }, { timezone: 'Asia/Kolkata' });

    // NOTE: Expired peer sync share transfers are cleaned up lazily on-demand in TransferController (retrieve/send)
    // to allow Neon Postgres to auto-suspend when inactive rather than waking the database every 15 minutes.

    console.log('[CronService] Initialized scheduled jobs (Timezone: IST).');
  }
}

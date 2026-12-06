import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { capacitorStorage } from './capacitorStorage';
import type { FrequencyData } from '../components/ui/frequency-selector';

const onClearListeners: Array<() => void> = [];
export const registerCacheClearListener = (cb: () => void) => {
  onClearListeners.push(cb);
};

export interface CacheState {
  today: Record<string, any>; // key: dateStr
  calendar: Record<string, any>; // key: monthStr
  timetable: any;
  archived_timetables?: any;
  semester: any;
  subjects: any;
  subjects_overview?: any;
  subject_logs: Record<string, any>; // key: subjectId or 'all'
  all_logs?: any;
  insights: any;
  classrooms: any[] | null;
  classroom_feeds: Record<string, any>; // key: classroomId -> feed
  cacheClassrooms: (classrooms: any[]) => void;
  cacheClassroomFeed: (classroomId: string, feed: any) => void;
  appendClassroomAnnouncement: (classroomId: string, announcement: any) => void;
  reminderFrequency: FrequencyData;
  frequencyMemory: Record<string, string | undefined>;
  setReminderFrequency: (data: FrequencyData) => void;
  mutationVersion: number;
  setCache: (key: string, data: any) => void;
  invalidateForMutation: (url?: string, method?: string, responseData?: any) => void;
  clearCache: (preservePreferences?: boolean) => void;
  [key: string]: any;
}

export const useCacheStore = create<CacheState>()(
  persist(
    (set, get) => ({
      today: {},
      calendar: {},
      timetable: null,
      archived_timetables: null,
      semester: null,
      subjects: null,
      subjects_overview: null,
      subject_logs: {},
      all_logs: null,
      insights: null,
      classrooms: null,
      classroom_feeds: {},
      cacheClassrooms: (classrooms: any[]) => set({ classrooms }),
      cacheClassroomFeed: (classroomId: string, feed: any) =>
        set((state) => ({
          classroom_feeds: {
            ...state.classroom_feeds,
            [classroomId]: feed,
          },
        })),
      appendClassroomAnnouncement: (classroomId: string, announcement: any) =>
        set((state) => {
          const currentFeed = state.classroom_feeds?.[classroomId] || {
            role: 'member',
            announcements: [],
          };
          const announcements = Array.isArray(currentFeed.announcements) ? [...currentFeed.announcements] : [];
          const incomingId = String(announcement.id || announcement.announcementId || `ann-${Date.now()}`);
          const exists = announcements.some(
            (a: any) => String(a.id || a.announcementId || '') === incomingId
          );
          if (!exists) {
            announcements.unshift({
              id: incomingId,
              title: announcement.title || '',
              content: announcement.content || announcement.body || '',
              body: announcement.body || announcement.content || '',
              importance: announcement.importance || 'low',
              isPinned: Boolean(announcement.isPinned && announcement.isPinned !== 'false'),
              attachmentUrls: Array.isArray(announcement.attachmentUrls) ? announcement.attachmentUrls : [],
              createdAt: announcement.createdAt || new Date().toISOString(),
              createdBy: announcement.createdBy || { name: announcement.authorName || 'Classroom Admin' },
              author: announcement.author || { name: announcement.authorName || 'Classroom Admin' },
            });
          }
          return {
            classroom_feeds: {
              ...state.classroom_feeds,
              [classroomId]: {
                ...currentFeed,
                announcements,
              },
            },
          };
        }),
      reminderFrequency: { type: 'Daily' },
      frequencyMemory: { Weekly: 'Sun', Monthly: '1' },
      setReminderFrequency: (data: FrequencyData) =>
        set((state) => ({
          reminderFrequency: data,
          frequencyMemory: data.subValue
            ? { ...state.frequencyMemory, [data.type]: data.subValue }
            : state.frequencyMemory,
        })),
      mutationVersion: 0,
      setCache: (key, data) =>
        set((state) => ({
          ...state,
          [key]: data,
          mutationVersion:
            data && ['all_logs', 'subject_logs', 'today', 'calendar'].includes(key)
              ? (state.mutationVersion || 0) + 1
              : state.mutationVersion,
        })),
      invalidateForMutation: (url, method, responseData) => {
        const m = (method || '').toLowerCase();
        if (!['post', 'put', 'patch', 'delete'].includes(m) || !url) return;

        // Ignore non-academic, telemetry, or read-only AI/preview requests
        if (
          url.includes('/auth/') ||
          url.includes('/ai/tts') ||
          url.includes('/system/') ||
          url.includes('/feedback') ||
          url.includes('/documents') ||
          url.includes('/users/onboarding-status') ||
          url.includes('/users/fcm-token') ||
          url.includes('/users/push-token') ||
          url.includes('/transfer/') ||
          url.includes('/semesters/notify-transition') ||
          url.includes('/semesters/wrap') ||
          url.includes('/events/import-rag/cache')
        ) {
          return;
        }

        if (
          (url.includes('/timetable/ocr-import') ||
            url.includes('/events/ocr-import') ||
            url.includes('/events/upload-calendar') ||
            url.includes('/events/import-rag')) &&
          !url.includes('/save')
        ) {
          return;
        }

        if (url.includes('/ai/chat')) {
          if (!responseData?.actions || responseData.actions.length === 0) {
            return;
          }
          set((state) => ({
            today: {},
            calendar: {},
            timetable: null,
            archived_timetables: null,
            subjects: null,
            subjects_overview: null,
            subject_logs: {},
            all_logs: null,
            insights: null,
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        // --- OFFLINE SHIELD ---
        // When device is offline, never wipe persistent cache entities (subjects, timetable, semester, etc.)
        // Preserve them so offline navigation and edits retain full UI context.
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          set((state) => ({
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        if (url.includes('/users/reset-data')) {
          get().clearCache(false);
          return;
        }

        if (
          url.includes('/users/reset-entire') ||
          url.includes('/users/reset-all') ||
          url.includes('/users/reset-account') ||
          url.includes('/semesters') ||
          url.includes('/data/import')
        ) {
          get().clearCache(true);
          return;
        }

        if (url.includes('/users/reset-')) {
          set((state) => ({
            today: {},
            calendar: {},
            subjects: null,
            subjects_overview: null,
            subject_logs: {},
            all_logs: null,
            insights: null,
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        if (url.includes('/attendance/')) {
          set((state) => ({
            today: {},
            calendar: {},
            subject_logs: {},
            all_logs: null,
            subjects: null,
            subjects_overview: null,
            insights: null,
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        if (url.includes('/subjects')) {
          set((state) => ({
            subjects: null,
            subjects_overview: null,
            subject_logs: {},
            all_logs: null,
            today: {},
            calendar: {},
            insights: null,
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        if (url.includes('/timetable/')) {
          set((state) => ({
            timetable: null,
            archived_timetables: null,
            today: {},
            calendar: {},
            subjects: null,
            subjects_overview: null,
            subject_logs: {},
            all_logs: null,
            insights: null,
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        if (url.includes('/classrooms')) {
          const isFeedOnlyMutation =
            url.includes('/polls') ||
            url.includes('/announcements');
          set((state) => ({
            ...(isFeedOnlyMutation ? {} : { classrooms: null }),
            classroom_feeds: {},
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        if (url.includes('/events') || url.includes('/calendar-rag/save')) {
          set((state) => ({
            today: {},
            calendar: {},
            subject_logs: {},
            all_logs: null,
            insights: null,
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }

        if (url.includes('/users/me')) {
          set((state) => ({
            today: {},
            calendar: {},
            subjects: null,
            subjects_overview: null,
            subject_logs: {},
            all_logs: null,
            insights: null,
            mutationVersion: (state.mutationVersion || 0) + 1,
          }));
          return;
        }
      },
      clearCache: (preservePreferences = false) => {
        set((state) => ({
          today: {},
          calendar: {},
          timetable: null,
          archived_timetables: null,
          semester: null,
          subjects: null,
          subjects_overview: null,
          subject_logs: {},
          all_logs: null,
          insights: null,
          classrooms: null,
          classroom_feeds: {},
          reminderFrequency: preservePreferences
            ? state.reminderFrequency
            : { type: 'Daily' },
          frequencyMemory: preservePreferences
            ? state.frequencyMemory
            : { Weekly: 'Sun', Monthly: '1' },
          mutationVersion: (state.mutationVersion || 0) + 1,
        }));
        if (!preservePreferences && typeof window !== 'undefined' && window.localStorage) {
          try {
            Object.keys(window.localStorage).forEach((k) => {
              if (k.startsWith('attendx_wrap_v') || k.startsWith('attendx_wrap_cache_')) {
                window.localStorage.removeItem(k);
              }
            });
          } catch {}
        }
        onClearListeners.forEach((cb) => {
          try {
            cb();
          } catch (e) {}
        });
      },
    }),
    {
      name: 'attendx-global-cache',
      storage: createJSONStorage(() => capacitorStorage),
    }
  )
);

import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { Plus, Trash2, Loader2, CalendarPlus, Upload, Image as ImageIcon, X, Download, FileSpreadsheet, Edit3, ArrowLeft, CheckSquare, Square, CheckCircle2, Zap, Archive, ScanLine, Table2, Clock, BookOpen, FlaskConical, MapPin, Users, Layers, ShieldCheck, Sparkles } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { PageSkeleton } from "../../components/common/PageSkeleton";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { RunActionButton } from "../../components/ui/run-action-button";
import { SaveToggle } from "../../components/ui/save-toggle";
import { TimetableWizardModal } from "./TimetableWizardModal";
import { CreateSemesterModal } from "../../components/semester/CreateSemesterModal";
import { SortableSlot } from "./SortableSlot";
import { DeleteSlotModal } from "./DeleteSlotModal";
import { ClearTimetableModal } from "./ClearTimetableModal";
import { ArchiveTimetableModal } from "./ArchiveTimetableModal";
import { SubjectReconciliationModal } from "../../components/subjects/SubjectReconciliationModal";
import { SubjectModal } from "../../components/subjects/SubjectModal";
import { Wand2, Calendar } from "lucide-react";
import { DndContext, closestCenter, DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { normalizeTimeString } from "../../utils/timeUtils";
import { downloadBlob } from "../../lib/download";
import { useAttendanceStore } from "../../stores/attendanceStore";
import { useBackHandlerStore } from "../../stores/backHandlerStore";
import { useCacheStore } from "../../stores/cacheStore";
import { useScrollLock } from "../../hooks/useScrollLock";
import { hapticLight, hapticMedium, hapticHeavy, hapticSelection, hapticSuccess } from "../../utils/haptics";
import { SoundFX } from "../../utils/soundEffects";
import { triggerDynamicHUD } from "../../components/ui/dynamic-island-hud";
import { confirmDeleteToast } from "../../components/ui/confirm-delete-toast";

const getLocalIsoDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface Subject {
  id: string;
  name: string;
  code?: string;
  colorHex?: string;
  faculty?: string;
}

interface TimetableSlot {
  id: string;
  subjectId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room?: string;
  group?: string;
  slotType: string;
  subject: Subject;
}

interface Semester {
  id: string;
  name: string;
  isActive: boolean;
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];



export const TimetablePage = () => {
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    })
  );

  const cachedData = useCacheStore((state) => state.timetable);
  const setCache = useCacheStore((state) => state.setCache);

  const [slots, setSlots] = useState<TimetableSlot[]>(cachedData?.slots || []);
  const [subjects, setSubjects] = useState<Subject[]>(() =>
    cachedData?.subjects?.length ? cachedData.subjects : (useAttendanceStore.getState().subjects as any) || []
  );
  const [activeSemester, setActiveSemester] = useState<Semester | null>(() => {
    if (cachedData?.activeSemester) return cachedData.activeSemester;
    const semCache = useCacheStore.getState().semester?.activeSemester;
    if (semCache) return semCache;
    const attState = useAttendanceStore.getState();
    if (attState.hasActiveSemester && attState.activeSemesterId) {
      return { id: attState.activeSemesterId, name: "Active Semester", isActive: true };
    }
    return null;
  });
  const [isLoading, setIsLoading] = useState(() => !cachedData && !useAttendanceStore.getState().hasActiveSemester);
  const [activeTab, setActiveTab] = useState<number>(new Date().getDay() === 0 ? 6 : new Date().getDay() - 1);


  // Selection & Delete Modal State
  
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [isDesktop, setIsDesktop] = React.useState(window.innerWidth >= 1024);
  React.useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 1024);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  const [selectedSlotIds, setSelectedSlotIds] = useState<string[]>([]);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [slotsPendingDelete, setSlotsPendingDelete] = useState<TimetableSlot[]>([]);

  // Attendance stats for header badge
  const { overallPercentage, targetPercentage, fetchStats } = useAttendanceStore();

  // Form State
  const [isAdding, setIsAdding] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [dayOfWeek, setDayOfWeek] = useState(activeTab);
  const [subjectId, setSubjectId] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("09:50");
  const [room, setRoom] = useState("");
  const [slotType, setSlotType] = useState("lecture");
  const [isSubjectModalOpen, setIsSubjectModalOpen] = useState(false);

  const computeSlotEndTime = (startStr: string, typeStr: string): string => {
    const m = startStr.trim().match(/^(\d{1,2}):(\d{1,2})/);
    if (!m) return endTime;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (isNaN(h) || isNaN(min)) return endTime;
    const addMins = /practical|lab/i.test(typeStr) ? 100 : 50;
    const total = (h * 60 + min + addMins) % (24 * 60);
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  };

  // Extra Class Form State
  const [isAddingExtra, setIsAddingExtra] = useState(false);
  const [extraDate, setExtraDate] = useState(getLocalIsoDate());
  const [extraSubjectId, setExtraSubjectId] = useState("");

  // OCR Upload State
  const [isUploading, setIsUploading] = useState(false);
  const [ocrStepIdx, setOcrStepIdx] = useState(0);
  const [ocrElapsedTenths, setOcrElapsedTenths] = useState(0);
  const [isOcrModalOpen, setIsOcrModalOpen] = useState(false);
  useScrollLock(isOcrModalOpen);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [customGuidelines, setCustomGuidelines] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const jsonImportRef = useRef<HTMLInputElement>(null);

  const TIMETABLE_OCR_STEPS = [
    { id: 1, label: "Uploading Timetable", detail: "Streaming file buffer to AI vision engine...", icon: Upload },
    { id: 2, label: "Enhancing Contrast", detail: "De-skewing table borders & sharpening text...", icon: ImageIcon },
    { id: 3, label: "Scanning Grid Geometry", detail: "Detecting row/column intersections...", icon: ScanLine },
    { id: 4, label: "Detecting Day Headers", detail: "Mapping Monday–Saturday schedule rows...", icon: Table2 },
    { id: 5, label: "Parsing Time Columns", detail: "Normalizing period start & end timestamps...", icon: Clock },
    { id: 6, label: "Reading Subject Codes", detail: "Extracting course codes & titles via OCR...", icon: BookOpen },
    { id: 7, label: "Resolving Lab Blocks", detail: "Detecting multi-period merged practical slots...", icon: FlaskConical },
    { id: 8, label: "Extracting Room Numbers", detail: "Locating lecture halls & lab venues...", icon: MapPin },
    { id: 9, label: "Mapping Faculty Initials", detail: "Associating instructors with class slots...", icon: Users },
    { id: 10, label: "Separating Branch Batches", detail: "Grouping sections, branches & lab subgroups...", icon: Layers },
    { id: 11, label: "Matching Subjects", detail: "Reconciling with your active semester subjects...", icon: Sparkles },
    { id: 12, label: "Checking Slot Overlaps", detail: "Validating contiguous period boundaries...", icon: ShieldCheck },
    { id: 13, label: "Building Weekly Matrix", detail: "Structuring interactive timetable payload...", icon: FileSpreadsheet },
    { id: 14, label: "Preparing Setup Wizard", detail: "Finalizing branch & group selection screen...", icon: CheckCircle2 },
  ];

  useEffect(() => {
    if (!isUploading) {
      setOcrStepIdx(0);
      setOcrElapsedTenths(0);
      return;
    }
    const startMs = Date.now();
    // Calibrated stage progression: each of the 14 stages is displayed for 3.0s.
    // Driven purely by elapsed wall-clock time to eliminate React StrictMode timer-branching bugs.
    const stepDurationMs = 3000;
    const timerInterval = setInterval(() => {
      const elapsed = Date.now() - startMs;
      setOcrElapsedTenths(Math.floor(elapsed / 100));
      const computedStep = Math.min(
        TIMETABLE_OCR_STEPS.length - 1,
        Math.floor(elapsed / stepDurationMs)
      );
      setOcrStepIdx(computedStep);
    }, 100);

    return () => {
      clearInterval(timerInterval);
    };
  }, [isUploading]);

  // Wizard & Semester State
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardPayload, setWizardPayload] = useState<any>(null);
  const [uploadStartDate, setUploadStartDate] = useState<string>(getLocalIsoDate());
  const [isCreateSemesterOpen, setIsCreateSemesterOpen] = useState(false);

  // Clear All Timetable Modal State & Toast
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [isReconciliationOpen, setIsReconciliationOpen] = useState(false);
  const [flutterDeletingSlotIds, setFlutterDeletingSlotIds] = useState<string[]>([]);
  const [dyingSlots, setDyingSlots] = useState<TimetableSlot[]>([]);
  const [isClearingDomino, setIsClearingDomino] = useState(false);
  const [isRainDropping, setIsRainDropping] = useState(false);
  const [justDroppedSlotId, setJustDroppedSlotId] = useState<string | null>(null);
  const location = useLocation();

  // ── Mobile Day-by-Day Animation Tour ─────────────────────────────────────
  // On mobile only one day is visible at a time, so full-timetable clear / import
  // animations flip through each day tab, scroll it into view, and play that day's
  // slots before moving on — so the user actually sees every slot fall / rain in.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const slotsRef = useRef<TimetableSlot[]>([]);
  slotsRef.current = slots;
  const sleepMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const isMobileViewport = () => typeof window !== "undefined" && window.innerWidth < 1024;
  const MOBILE_DOMINO_OFFSET = 2; // extra stagger slots so tab flip + scroll settle before first tile falls
  const MOBILE_RAIN_OFFSET = 6;

  const focusMobileDay = (day: number) => {
    setActiveTab(day);
    requestAnimationFrame(() => {
      const strip = document.getElementById("timetable-mobile-day-tabs");
      const tab = document.getElementById(`timetable-day-tab-${day}`);
      if (strip && tab) {
        const left = tab.offsetLeft - strip.clientWidth / 2 + tab.clientWidth / 2;
        strip.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
        strip.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  };

  const getDaysWithSlots = (list: TimetableSlot[]) =>
    DAYS.map((_, d) => d).filter((d) => list.some((s) => s.dayOfWeek === d));

  const runMobileDominoTour = async (list: TimetableSlot[]) => {
    const days = getDaysWithSlots(list);
    for (let k = 0; k < days.length; k++) {
      if (!isMountedRef.current) return;
      const d = days[k];
      const n = list.filter((s) => s.dayOfWeek === d).length;
      focusMobileDay(d);
      setIsClearingDomino(true);
      const isLast = k === days.length - 1;
      setTimeout(() => SoundFX.playDominoCascadeSound(n, isLast), MOBILE_DOMINO_OFFSET * 142);
      await sleepMs(Math.round((0.15 + (n - 1 + MOBILE_DOMINO_OFFSET) * 0.142 + 1.1) * 1000) + 120);
    }
  };

  const estimateMobileDominoTourMs = (list: TimetableSlot[]) =>
    getDaysWithSlots(list).reduce((acc, d) => {
      const n = list.filter((s) => s.dayOfWeek === d).length;
      return acc + Math.round((0.15 + (n - 1 + MOBILE_DOMINO_OFFSET) * 0.142 + 1.1) * 1000) + 120;
    }, 0);

  // Plays the raindrop entrance for freshly imported/generated slots, then shows the HUD.
  const playRainEntrance = async (hudLabel: string, slotList?: TimetableSlot[]) => {
    if (!isMobileViewport()) {
      const count = (slotList || slotsRef.current).length;
      setIsRainDropping(true);
      SoundFX.playRainDropCascadeSound(count, false);
      const rainDurationMs = Math.min(count * 40 + 750, 2200);
      setTimeout(() => triggerDynamicHUD({ type: "sparkle", label: hudLabel }), rainDurationMs);
      setTimeout(() => setIsRainDropping(false), rainDurationMs + 400);
      return;
    }

    await sleepMs(60); // let freshly set slots commit before reading them
    const list = slotList && slotList.length > 0 ? slotList : slotsRef.current;
    const days = getDaysWithSlots(list);
    setIsRainDropping(true);
    for (const d of days) {
      if (!isMountedRef.current) return;
      const n = list.filter((s) => s.dayOfWeek === d).length;
      focusMobileDay(d);
      SoundFX.playRainDropCascadeSound(n, true);
      const lastDelay = Math.min((2 * (n - 1) + MOBILE_RAIN_OFFSET) * 0.04, 1.15);
      await sleepMs(Math.round((lastDelay + 0.65) * 1000) + 300);
    }
    if (!isMountedRef.current) return;
    setIsRainDropping(false);
    const todayIdx = new Date().getDay() === 0 ? 6 : new Date().getDay() - 1;
    focusMobileDay(todayIdx);
    triggerDynamicHUD({ type: "sparkle", label: hudLabel });
  };

  useEffect(() => {
    if (location.hash === "#add-class") {
      if (subjects.length === 0) {
        setIsSubjectModalOpen(true);
      } else {
        setIsAdding(true);
      }
    } else if (location.hash === "#timetable-wizard") {
      setIsWizardOpen(true);
    }
  }, [location.hash, subjects.length]);
  const [newSubjectIds, setNewSubjectIds] = useState<string[]>([]);
  const [existingSubjectIds, setExistingSubjectIds] = useState<string[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    const unregister = useBackHandlerStore.getState().register(() => {
      if (isDeleteModalOpen) { setIsDeleteModalOpen(false); return true; }
      if (isClearModalOpen) { setIsClearModalOpen(false); return true; }
      if (isArchiveModalOpen) { setIsArchiveModalOpen(false); return true; }
      if (isReconciliationOpen) { setIsReconciliationOpen(false); return true; }
      if (isWizardOpen) { setIsWizardOpen(false); return true; }
      if (isCreateSemesterOpen) { setIsCreateSemesterOpen(false); return true; }
      if (isSubjectModalOpen) { setIsSubjectModalOpen(false); return true; }
      if (isOcrModalOpen) { setIsOcrModalOpen(false); return true; }
      if (editingSlotId !== null) { setEditingSlotId(null); return true; }
      if (isAdding) { setIsAdding(false); return true; }
      if (isAddingExtra) { setIsAddingExtra(false); return true; }
      if (isSelectMode) { setIsSelectMode(false); setSelectedSlotIds([]); return true; }
      return false;
    });
    return () => unregister();
  }, [isDeleteModalOpen, isClearModalOpen, isArchiveModalOpen, isReconciliationOpen, isWizardOpen, isCreateSemesterOpen, isSubjectModalOpen, isOcrModalOpen, editingSlotId, isAdding, isAddingExtra, isSelectMode]);

  const fetchData = async () => {
    try {
      if (!cachedData && slots.length === 0 && !activeSemester) setIsLoading(true);

      // Fast-path: When offline, hydrate immediately from cache without stalling on network requests
      if (!navigator.onLine) {
        const cache = useCacheStore.getState().timetable;
        if (cache?.activeSemester) {
          setActiveSemester(cache.activeSemester);
          setSubjects(cache.subjects || []);
          if (cache.slots && cache.slots.length > 0) {
            setSlots(cache.slots);
          }
          setIsLoading(false);
          return cache.slots || [];
        }
      }

      const knownSemId =
        activeSemester?.id ||
        cachedData?.activeSemester?.id ||
        useAttendanceStore.getState().activeSemesterId ||
        useCacheStore.getState().semester?.activeSemester?.id ||
        null;

      // Fire requests with Promise.allSettled for fault tolerance
      const [semResult, subjResult, parallelSlotsResult] = await Promise.allSettled([
        api.get("/semesters/active"),
        api.get("/subjects"),
        knownSemId ? api.get(`/timetable/${knownSemId}`) : Promise.resolve(null),
      ]);

      const semRes = semResult.status === "fulfilled" ? semResult.value : null;
      const subjRes = subjResult.status === "fulfilled" ? subjResult.value : null;
      const parallelSlotsRes = parallelSlotsResult.status === "fulfilled" ? parallelSlotsResult.value : null;

      const semester = semRes?.data;
      
      if (!semester) {
        // If active semester fetch failed, check cache
        const cache = useCacheStore.getState().timetable;
        if (cache?.activeSemester) {
          setActiveSemester(cache.activeSemester);
          setSubjects(cache.subjects || []);
          if (cache.slots && cache.slots.length > 0) setSlots(cache.slots);
        }
        setIsLoading(false);
        return;
      }
      
      setActiveSemester(semester);

      const slotsRes =
        parallelSlotsRes && knownSemId === semester.id
          ? parallelSlotsRes
          : await api.get(`/timetable/${semester.id}`).catch(() => null);
      
      const rawSubjects = Array.isArray(subjRes?.data) ? subjRes.data : (subjRes?.data?.subjects || []);
      const activeSubjects = rawSubjects.filter((s: any) => s.semesterId === semester.id);
      
      setSubjects(activeSubjects);

      const hasSlotsResponse = Array.isArray(slotsRes?.data);
      const rawSlotsList = hasSlotsResponse ? slotsRes.data : [];
      const normalizedSlots = rawSlotsList.map((slot: any) => ({
        ...slot,
        startTime: normalizeTimeString(slot.startTime, "09:00"),
        endTime: normalizeTimeString(slot.endTime, "10:00")
      }));

      // Preserve existing local slots only when the slots endpoint did not return an array
      setSlots((prev) => (hasSlotsResponse ? normalizedSlots : prev));
      
      const cachedSlots = hasSlotsResponse ? normalizedSlots : (useCacheStore.getState().timetable?.slots || []);
      setCache('timetable', {
        activeSemester: semester,
        subjects: activeSubjects,
        slots: cachedSlots
      });
      
      fetchStats();
      return normalizedSlots;
    } catch (error) {
      console.error("Failed to fetch timetable data:", error);
      const cache = useCacheStore.getState().timetable;
      if (cache && cache.activeSemester) {
        setActiveSemester(cache.activeSemester);
        setSubjects(cache.subjects || []);
        setSlots(cache.slots || []);
      } else {
        const attendanceState = useAttendanceStore.getState();
        if (attendanceState.hasActiveSemester && attendanceState.activeSemesterId) {
          // We at least know there is an active semester from the global store
          setActiveSemester({ id: attendanceState.activeSemesterId, name: "Active Semester", startDate: new Date().toISOString(), endDate: new Date().toISOString() } as any);
          setSubjects(attendanceState.subjects as any);
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Clear selection when changing day tab
  useEffect(() => {
    setSelectedSlotIds([]);
  }, [activeTab]);

  useEffect(() => {
    const handleUpdate = () => {
      fetchData();
    };
    window.addEventListener("attendance-updated", handleUpdate);
    return () => window.removeEventListener("attendance-updated", handleUpdate);
  }, []);

  const resetForm = () => {
    setSubjectId("");
    setStartTime("09:00");
    setEndTime("09:50");
    setRoom("");
    setSlotType("lecture");
    setEditingSlotId(null);
    setIsAdding(false);
  };

  const handleEditSlot = async (slot: TimetableSlot) => {
    setSubjectId(slot.subjectId);
    setStartTime(normalizeTimeString(slot.startTime, "09:00"));
    setEndTime(normalizeTimeString(slot.endTime, "10:00"));
    setRoom(slot.room || "");
    setSlotType(slot.slotType);
    setDayOfWeek(slot.dayOfWeek);
    setEditingSlotId(slot.id);
    setIsAdding(true);
    
    // Scroll to the top where the edit form is rendered
    window.scrollTo({ top: 0, behavior: "smooth" });
    
    // Trigger medium haptic feedback on edit
    hapticMedium();
  };

  const handleAddSlot = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!subjectId || !activeSemester) {
      toast.error("Please select a subject and ensure you have an active semester.");
      return;
    }
    try {
      let targetSlotId = editingSlotId;
      const payload = {
        semesterId: activeSemester.id,
        subjectId,
        dayOfWeek,
        startTime: normalizeTimeString(startTime, "09:00"),
        endTime: normalizeTimeString(endTime, "10:00"),
        room,
        slotType
      };

      if (editingSlotId) {
        const existingSlot = slots.find((s) => s.id === editingSlotId);
        if (
          existingSlot &&
          existingSlot.subjectId === payload.subjectId &&
          existingSlot.dayOfWeek === payload.dayOfWeek &&
          normalizeTimeString(existingSlot.startTime, "09:00") === payload.startTime &&
          normalizeTimeString(existingSlot.endTime, "10:00") === payload.endTime &&
          (existingSlot.room || "") === (payload.room || "") &&
          existingSlot.slotType.toLowerCase() === payload.slotType.toLowerCase()
        ) {
          resetForm();
          return;
        }
        await api.patch(`/timetable/slots/${editingSlotId}`, payload);
        targetSlotId = editingSlotId;
        // Optimistically update local slots & cache for robust offline resilience
        const nextEditedSlots = slots.map((s) =>
          s.id === editingSlotId
            ? { ...s, ...payload, subject: subjects.find((sub) => sub.id === payload.subjectId) || s.subject }
            : s,
        );
        setSlots(nextEditedSlots);
        const curTT = useCacheStore.getState().timetable || {
          activeSemester,
          subjects,
          slots: [],
        };
        useCacheStore.getState().setCache("timetable", {
          ...curTT,
          activeSemester: curTT.activeSemester || activeSemester,
          subjects: curTT.subjects || subjects,
          slots: nextEditedSlots,
        });
      } else {
        const res = await api.post("/timetable/slots", payload);
        const isQueued = Boolean(res.data?._queued);
        targetSlotId = (!isQueued && res.data?.id) || res.data?.tempId || `temp_slot_${Date.now()}`;
        if (payload.dayOfWeek !== activeTab) {
          setActiveTab(payload.dayOfWeek);
        }
        const serverData = res.data && !isQueued ? res.data : {};
        const createdSlot: TimetableSlot = {
          id: targetSlotId,
          subjectId: payload.subjectId,
          dayOfWeek: payload.dayOfWeek,
          startTime: payload.startTime,
          endTime: payload.endTime,
          room: payload.room || "",
          slotType: payload.slotType as any,
          subject: subjects.find(s => s.id === payload.subjectId) || ({ id: payload.subjectId, name: "Class" } as any),
          ...serverData,
        };
        const nextCreatedSlots = [...slots, createdSlot];
        setSlots(nextCreatedSlots);
        const curTT = useCacheStore.getState().timetable || {
          activeSemester,
          subjects,
          slots: [],
        };
        useCacheStore.getState().setCache("timetable", {
          ...curTT,
          activeSemester: curTT.activeSemester || activeSemester,
          subjects: curTT.subjects || subjects,
          slots: nextCreatedSlots,
        });
      }
      
      resetForm();
      if (typeof navigator !== "undefined" && navigator.onLine) {
        await fetchData();
      }
      window.dispatchEvent(new Event("timetable-updated"));
      window.dispatchEvent(new Event("attendance-updated"));

      hapticSuccess();
      SoundFX.playSnapPopSound();
      triggerDynamicHUD({ type: "sparkle", label: editingSlotId ? "Slot Updated" : "Slot Added to Schedule" });

      if (targetSlotId) {
        setTimeout(() => {
          const el = document.getElementById(`slot-card-${targetSlotId}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        }, 120);
      }
    } catch (error) {
      console.error("Failed to save slot:", error);
      toast.error("Failed to save class slot");
    }
  };

  const handleExportTimetable = async () => {
    if (!activeSemester) return;
    try {
      const res = await api.get(`/timetable/export/${activeSemester.id}`);
      const jsonStr = JSON.stringify(res.data, null, 2);
      await downloadBlob(new Blob([jsonStr], { type: "application/json" }), `schedule_${activeSemester.name.replace(/\s+/g, "_")}.json`);
    } catch (error) {
      console.error("Export timetable failed:", error);
      toast.error("Failed to export timetable.");
    }
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeSemester || !e.target.files?.[0]) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("Internet connection required to import timetable JSON.");
      e.target.value = "";
      return;
    }
    const file = e.target.files[0];
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const payload = JSON.parse(event.target?.result as string);
        confirmDeleteToast({
          title: "Import Timetable",
          description: "Importing this timetable will replace scheduled classes in your active semester. Attendance records are safely preserved.",
          confirmLabel: "Import Timetable",
          cancelLabel: "Cancel",
          onConfirm: async () => {
            if (typeof navigator !== "undefined" && !navigator.onLine) {
              toast.error("Internet connection required to import timetable JSON.");
              return;
            }
            try {
              await api.post(`/timetable/import/${activeSemester.id}`, payload);
              await fetchData();
              window.dispatchEvent(new Event("timetable-updated"));
              window.dispatchEvent(new Event("attendance-updated"));
              playRainEntrance("Timetable Imported!");
            } catch (err: any) {
              console.error("Failed to import JSON:", err);
              toast.error("Failed to import timetable: Invalid file format.");
            }
          }
        });
      } catch (err: any) {
        console.error("Failed to parse JSON:", err);
        toast.error("Invalid file format.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    const activeSlotId = active.id as string;
    
    // Tactile magnetic snap feedback & acoustic drop settling physics
    setJustDroppedSlotId(activeSlotId);
    SoundFX.playSlotDropSound();
    hapticMedium();
    setTimeout(() => {
      setJustDroppedSlotId((curr) => (curr === activeSlotId ? null : curr));
    }, 600);
    
    if (over && active.id !== over.id) {
      const overSlotId = over.id as string;

      // Optimistically swap the times in local state preserving exact durations
      const activeSlot = slots.find(s => s.id === activeSlotId);
      const overSlot = slots.find(s => s.id === overSlotId);
      
      if (activeSlot && overSlot) {
        hapticMedium();

        const parseMins = (t: string) => {
          const [h, m] = t.split(':').map(Number);
          return h * 60 + m;
        };
        const formatMins = (m: number) => {
          const wrapped = ((m % 1440) + 1440) % 1440;
          const h = Math.floor(wrapped / 60);
          const min = wrapped % 60;
          return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
        };

        const startA = parseMins(activeSlot.startTime);
        const endA = parseMins(activeSlot.endTime);
        const durA = endA > startA ? endA - startA : 50;

        const startB = parseMins(overSlot.startTime);
        const endB = parseMins(overSlot.endTime);
        const durB = endB > startB ? endB - startB : 50;

        const sameDay = activeSlot.dayOfWeek === overSlot.dayOfWeek;
        const isAdjacentAB = sameDay && endA === startB;
        const isAdjacentBA = sameDay && endB === startA;

        let newStartA = startB, newEndA = startB + durA;
        let newStartB = startA, newEndB = startA + durB;

        if (isAdjacentAB) {
          newStartB = startA;
          newEndB = startA + durB;
          newStartA = newEndB;
          newEndA = newEndB + durA;
        } else if (isAdjacentBA) {
          newStartA = startB;
          newEndA = startB + durA;
          newStartB = newEndA;
          newEndB = newEndA + durB;
        }

        const swappedSlots = slots.map(s => {
          if (s.id === activeSlotId) return { ...s, dayOfWeek: overSlot.dayOfWeek, startTime: formatMins(newStartA), endTime: formatMins(newEndA) };
          if (s.id === overSlotId) return { ...s, dayOfWeek: activeSlot.dayOfWeek, startTime: formatMins(newStartB), endTime: formatMins(newEndB) };
          return s;
        }).sort((a, b) => {
          if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
          return a.startTime.localeCompare(b.startTime);
        });
        setSlots(swappedSlots);
        const curTtSwap = useCacheStore.getState().timetable;
        if (curTtSwap) {
          useCacheStore.getState().setCache("timetable", {
            ...curTtSwap,
            slots: swappedSlots,
          });
        }

        try {
          const swapRes = await api.post("/timetable/slots/swap", {
            slotAId: activeSlotId,
            slotBId: overSlotId
          });
          if (!swapRes?.data?._queued && typeof navigator !== "undefined" && navigator.onLine) {
            fetchData();
          }
          window.dispatchEvent(new Event("timetable-updated"));
          window.dispatchEvent(new Event("attendance-updated"));
        } catch (error) {
          console.error("Failed to swap slots:", error);
          fetchData(); // Revert on failure
        }
      }
    }
  };

  const handleToggleSelectSlot = (slotId: string) => {
    setSelectedSlotIds((prev) =>
      prev.includes(slotId) ? prev.filter((id) => id !== slotId) : [...prev, slotId]
    );
  };

  const currentDaySlots = slots.filter((s) => s.dayOfWeek === activeTab);

  const handleSelectAllCurrentDay = () => {
    const currentDayIds = currentDaySlots.map((s) => s.id);
    if (selectedSlotIds.length === currentDayIds.length) {
      setSelectedSlotIds([]);
    } else {
      setSelectedSlotIds(currentDayIds);
    }
  };

  // Open delete dialog for a single slot
  const handleInitiateDeleteSingle = (slot: TimetableSlot) => {
    SoundFX.warmUp();
    hapticHeavy();
    setSlotsPendingDelete([slot]);
    setIsDeleteModalOpen(true);
  };

  // Open delete dialog for multiple selected slots
  const handleInitiateDeleteSelected = () => {
    const selectedSlots = slots.filter((s) => selectedSlotIds.includes(s.id));
    if (selectedSlots.length === 0) return;
    SoundFX.warmUp();
    hapticHeavy();
    setSlotsPendingDelete(selectedSlots);
    setIsDeleteModalOpen(true);
  };

  const handleMergeSlots = async () => {
    const selectedSlots = slots.filter((s) => selectedSlotIds.includes(s.id));
    if (selectedSlots.length !== 2) {
      toast.error("Please select exactly 2 slots to merge.");
      return;
    }
    const [s1, s2] = selectedSlots;
    if (s1.subjectId !== s2.subjectId || s1.dayOfWeek !== s2.dayOfWeek) {
      toast.error("Slots must be of the same subject on the same day.");
      return;
    }
    
    // Sort by start time
    const sorted = [s1, s2].sort((a, b) => a.startTime.localeCompare(b.startTime));
    const [first, second] = sorted;

    const normEnd1 = normalizeTimeString(first.endTime, "00:00");
    const normStart2 = normalizeTimeString(second.startTime, "00:00");

    const [h1, m1] = normEnd1.split(":").map(Number);
    const [h2, m2] = normStart2.split(":").map(Number);
    const endMinutes1 = h1 * 60 + m1;
    const startMinutes2 = h2 * 60 + m2;
    const gapMinutes = startMinutes2 - endMinutes1;

    // Consecutive Time Guard: Slots must be adjacent (0 to 15 min break) to prevent accidental multi-hour blocks
    if (gapMinutes < 0) {
      toast.error("Cannot merge: Selected slots overlap with each other.");
      return;
    }
    if (gapMinutes > 15) {
      const gapHoursStr = gapMinutes >= 60 ? `${Math.floor(gapMinutes / 60)}h ${gapMinutes % 60}m` : `${gapMinutes}m`;
      toast.error(`Cannot merge non-adjacent slots: There is a ${gapHoursStr} gap between ${normEnd1} and ${normStart2}.`);
      return;
    }
    
    try {
      const res = await api.post("/timetable/slots/merge", {
        primarySlotId: first.id,
        secondarySlotId: second.id,
      });
      const isQueued = Boolean(res?.data?._queued);
      const serverMerged = !isQueued && res?.data?.id ? res.data : null;
      const mergedSlots = slots
        .filter((s) => s.id !== second.id)
        .map((s) =>
          s.id === first.id
            ? {
                ...s,
                endTime: second.endTime,
                ...(serverMerged
                  ? {
                      startTime: normalizeTimeString(serverMerged.startTime, s.startTime),
                      endTime: normalizeTimeString(serverMerged.endTime, second.endTime),
                      slotType: serverMerged.slotType || s.slotType,
                      room: serverMerged.room ?? s.room,
                    }
                  : {}),
              }
            : s
        );
      setSlots(mergedSlots);
      const curTtMerge = useCacheStore.getState().timetable;
      if (curTtMerge) {
        useCacheStore.getState().setCache("timetable", {
          ...curTtMerge,
          slots: mergedSlots,
        });
      }
      hapticSuccess();
      toast.success(isQueued ? "Class slots merged (offline)" : "Class slots merged successfully");
      setSelectedSlotIds([]);
      setIsSelectMode(false);
      if (!isQueued && typeof navigator !== "undefined" && navigator.onLine) {
        await fetchData();
      }
      window.dispatchEvent(new Event("timetable-updated"));
      window.dispatchEvent(new Event("attendance-updated"));
    } catch (error: any) {
      toast.error(error?.response?.data?.error || error?.response?.data?.message || "Failed to merge slots.");
    }
  };

  // Execute deletion with chosen scope and preservation option
  const handleConfirmDelete = async ({
    scope,
    preserveHistory,
  }: {
    scope: "this_day_only" | "all_occurrences";
    preserveHistory: boolean;
  }) => {
    if (!activeSemester || slotsPendingDelete.length === 0) return;

    const slotIds = slotsPendingDelete.map((s) => s.id);
    const distinctSubjectIds = Array.from(new Set(slotsPendingDelete.map((s) => s.subjectId)));

    // When deleting all occurrences of a subject, flutter all matching slots across current view
    const dyingTargetSlots =
      scope === "all_occurrences"
        ? slots.filter((s) => distinctSubjectIds.includes(s.subjectId))
        : slots.filter((s) => slotIds.includes(s.id));
    const targetFlutterIds = dyingTargetSlots.map((s) => s.id);

    // 1. Trigger 4.0s Origami Paper Crumble Deletion choreography on dying snapshot
    setFlutterDeletingSlotIds(targetFlutterIds);
    setDyingSlots((prev) => {
      const existingIds = new Set(prev.map((d) => d.id));
      return [...prev, ...dyingTargetSlots.filter((s) => !existingIds.has(s.id))];
    });
    setSelectedSlotIds([]);
    setIsSelectMode(false);
    hapticHeavy();
    SoundFX.playPaperCrumpleSound();
    triggerDynamicHUD({
      type: "origami",
      label: "Origami Paper Crumble",
      subtitle:
        slotsPendingDelete.length > 1
          ? `${slotsPendingDelete.length} slots crumbled & compressed`
          : `${slotsPendingDelete[0]?.subject?.name || "Lecture"} crumbled & compressed`,
      durationMs: 4500,
    });

    setTimeout(() => {
      setDyingSlots((prev) => prev.filter((s) => !targetFlutterIds.includes(s.id)));
      setFlutterDeletingSlotIds((prev) => prev.filter((id) => !targetFlutterIds.includes(id)));
    }, 4000);

    // 2. Immediately filter deleted slots from React state & cacheStore at 0ms
    const prevSlotsSnapshot = [...slots];
    const nextSlots = slots.filter((s) =>
      scope === "this_day_only"
        ? !slotIds.includes(s.id)
        : !distinctSubjectIds.includes(s.subjectId),
    );
    setSlots(nextSlots);

    const currentCache = useCacheStore.getState().timetable;
    if (currentCache?.slots) {
      useCacheStore.getState().setCache("timetable", {
        ...currentCache,
        slots: nextSlots,
      });
    }

    const tempSlots = targetFlutterIds.filter((id) => id.startsWith("temp"));
    if (tempSlots.length > 0) {
      import("../../stores/offlineStore")
        .then(({ useOfflineStore }) => {
          useOfflineStore.setState((state) => ({
            queue: state.queue.filter(
              (req) =>
                !(
                  req.url.includes("/timetable/slots") &&
                  tempSlots.some(
                    (tId) =>
                      req.tempId === tId ||
                      req.url.includes(tId) ||
                      JSON.stringify(req.data || {}).includes(tId),
                  )
                ),
            ),
          }));
        })
        .catch(() => {});
    }

    try {
      let isQueued = false;
      if (scope === "this_day_only") {
        const realSlots = slotIds.filter((id) => !id.startsWith("temp"));
        if (realSlots.length === 1) {
          const delRes = await api.delete(`/timetable/slots/${realSlots[0]}?preserveHistory=${preserveHistory}`);
          isQueued = Boolean(delRes?.data?._queued);
        } else if (realSlots.length > 1) {
          const batchRes = await api.post("/timetable/slots/delete-batch", {
            slotIds: realSlots,
            preserveHistory,
          });
          isQueued = Boolean(batchRes?.data?._queued);
        }
      } else {
        const results = await Promise.all(
          distinctSubjectIds.map((subjId) =>
            api.delete(
              `/timetable/semester/${activeSemester.id}/subject/${subjId}/slots?preserveHistory=${preserveHistory}`,
            ),
          ),
        );
        isQueued = results.some((r) => Boolean(r?.data?._queued));
      }

      useCacheStore.getState().setCache("today", null);
      useCacheStore.getState().setCache("insights", null);
      if (!isQueued && typeof navigator !== "undefined" && navigator.onLine) {
        fetchData();
      }
      window.dispatchEvent(new Event("timetable-updated"));
      window.dispatchEvent(new Event("attendance-updated"));
    } catch (error: any) {
      if (error?.response?.status === 404) {
        useCacheStore.getState().setCache("today", null);
        useCacheStore.getState().setCache("insights", null);
        window.dispatchEvent(new Event("timetable-updated"));
        window.dispatchEvent(new Event("attendance-updated"));
        return;
      }
      console.error("Failed to delete slot(s):", error);
      toast.error("Failed to delete the selected lecture(s). Please try again.");
      setSlots(prevSlotsSnapshot);
      if (currentCache) {
        useCacheStore.getState().setCache("timetable", currentCache);
      }
      fetchData();
    }
  };

  const handleSafeDeleteTimetable = () => {
    SoundFX.warmUp();
    setIsClearModalOpen(true);
  };

  const handleConfirmClearAll = async () => {
    try {
      const targetSemId = activeSemester?.id || "active";
      const slotsSnapshot = [...slotsRef.current];
      const mobileTour = isMobileViewport() && slotsSnapshot.length > 0;
      const mobileDaysCount = getDaysWithSlots(slotsSnapshot).length;
      setIsClearModalOpen(false);
      setSelectedSlotIds([]);
      setIsSelectMode(false);
      hapticHeavy();
      triggerDynamicHUD({
        type: "origami",
        label: "Cascading Schedule Clear",
        subtitle: mobileTour
          ? `Day-by-day domino wave • ${mobileDaysCount} day${mobileDaysCount === 1 ? "" : "s"} cleared`
          : "24-domino wave • All timetable slots disintegrated",
        durationMs: mobileTour ? Math.min(Math.max(estimateMobileDominoTourMs(slotsSnapshot), 4800), 15000) : 4800,
      });

      if (mobileTour) {
        // Flip through each day tab, scroll it into view and topple that day's slots
        await runMobileDominoTour(slotsSnapshot);
        if (!isMountedRef.current) return;
      } else {
        setIsClearingDomino(true);
        SoundFX.playDominoCascadeSound();

        // Smoothly scroll down to slots container so user gets full screen of cascading slots
        setTimeout(() => {
          const slotsContainer =
            document.getElementById("timetable-mobile-slots-container") ||
            document.querySelector(".space-y-3");
          if (slotsContainer) {
            slotsContainer.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 30);

        // Run 4.5s Domino Cascade Wave before removing slots
        await sleepMs(4500);
      }

      setSlots([]);
      setSelectedSlotIds([]);
      setIsSelectMode(false);
      setIsClearingDomino(false);
      const currentCache = useCacheStore.getState().timetable;
      if (currentCache) {
        useCacheStore.getState().setCache("timetable", {
          ...currentCache,
          slots: [],
        });
      }
      useCacheStore.getState().setCache("today", null);
      useAttendanceStore.getState().invalidateInFlightStats();

      try {
        await api.delete(`/timetable/semester/${targetSemId}/safe`);
        useCacheStore.getState().setCache(`archived_timetables_${targetSemId}`, null);
        useCacheStore.getState().setCache("archived_timetables", null);
        await fetchData();
        window.dispatchEvent(new Event("attendance-updated"));
        window.dispatchEvent(new Event("timetable-updated"));
        setToastMessage("Timetable schedule cleared and archived successfully!");
        setTimeout(() => setToastMessage(null), 4000);
      } catch (error: any) {
        if (error?.response?.status === 404) {
          useCacheStore.getState().setCache(`archived_timetables_${targetSemId}`, null);
          useCacheStore.getState().setCache("archived_timetables", null);
          window.dispatchEvent(new Event("attendance-updated"));
          window.dispatchEvent(new Event("timetable-updated"));
          return;
        }
        console.error("Failed to clear timetable:", error);
        toast.error("Failed to clear timetable. Please try again.");
        fetchData();
      }
    } catch (error) {
      console.error("Failed to initiate clear timetable:", error);
      toast.error("Failed to clear timetable. Please try again.");
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedImage(file);
      if (file.type.includes("pdf") || file.name.endsWith(".pdf")) {
        setImagePreview("pdf_file");
      } else {
        const reader = new FileReader();
        reader.onloadend = () => {
          setImagePreview(reader.result as string);
        };
        reader.readAsDataURL(file);
      }
    }
  };

  const handleOcrUpload = async (signal?: AbortSignal) => {
    if (!selectedImage || !activeSemester) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("Internet connection required for AI OCR timetable extraction.");
      return;
    }
    
    setIsUploading(true);
    const formData = new FormData();
    formData.append("file", selectedImage);
    formData.append("semesterId", activeSemester.id);
    if (customGuidelines.trim()) {
      formData.append("customGuidelines", customGuidelines.trim().slice(0, 800));
    }
    
    try {
      const res = await api.post("/timetable/ocr-import", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 120000,
        signal,
      });
      
      if (res.data.status === "needs_setup") {
        setWizardPayload(res.data);
        setIsOcrModalOpen(false);
        setIsWizardOpen(true);
      } else {
        setIsOcrModalOpen(false);
        let normalizedSlots: any[] = [];
        if (res.data?.slots && Array.isArray(res.data.slots)) {
          normalizedSlots = res.data.slots.map((slot: any) => ({
            ...slot,
            startTime: normalizeTimeString(slot.startTime, "09:00"),
            endTime: normalizeTimeString(slot.endTime, "10:00")
          }));
          setSlots(normalizedSlots);
        }

        try {
          const [semRes, subjRes] = await Promise.all([
            api.get("/semesters/active"),
            api.get("/subjects"),
          ]);
          if (semRes.data) setActiveSemester(semRes.data);
          const rawSubjects = Array.isArray(subjRes.data) ? subjRes.data : (subjRes.data?.subjects || []);
          const activeSubjects = rawSubjects.filter((s: any) => s.semesterId === (semRes.data?.id || activeSemester.id));
          setSubjects(activeSubjects);
        } catch (e) {
          console.error("Failed to refresh subjects:", e);
        }

        window.dispatchEvent(new Event("attendance-updated"));
        playRainEntrance("Timetable Imported Successfully!", normalizedSlots);
      }
    } catch (error: any) {
      if (error?.name === "CanceledError" || error?.code === "ERR_CANCELED") {
        return;
      }
      console.error("OCR Import failed:", error);
      toast.error(error?.response?.data?.error || "Failed to import timetable. Please try again.");
    } finally {
      setIsUploading(false);
      setSelectedImage(null);
      setImagePreview(null);
    }
  };

  const handleGenerateTimetable = async (selections: any) => {
    if (!activeSemester || !wizardPayload) return;
    const previousSlots = slots;
    
    // 1. Instantly dismiss wizard modal for zero-latency tactile feedback
    setIsWizardOpen(false);

    // 2. Prepare optimistic preview slots with resolved subject metadata so raindrop cascade launches at 0ms
    const previewList = selections.filteredSlots || selections.rawSlots || wizardPayload.rawSlots || [];
    const optimisticSlots: any[] = previewList.map((slot: any, idx: number) => {
      const cleanCode = String(slot.code || "").replace(/\s*\([LPT]\)/gi, "").trim();
      const matchedSub =
        subjects.find((s) => s.id === slot.subjectId) ||
        subjects.find((s) => (s.code || "").replace(/\s*\([LPT]\)/gi, "").trim().toUpperCase() === cleanCode.toUpperCase());
      return {
        ...slot,
        id: slot.id || `temp-slot-${idx}-${Date.now()}`,
        subjectId: slot.subjectId || matchedSub?.id || "",
        subject:
          slot.subject ||
          matchedSub || {
            id: "",
            name: slot.name || cleanCode || "Course",
            code: cleanCode,
            colorHex: "#6366f1",
          },
        startTime: normalizeTimeString(slot.startTime, "09:00"),
        endTime: normalizeTimeString(slot.endTime, "10:00"),
      };
    });
    setSlots(optimisticSlots);
    SoundFX.warmUp();
    playRainEntrance("Timetable Generated & Saved!", optimisticSlots);

    try {
      const slotsToSave = selections.rawSlots || wizardPayload.rawSlots || [];
      const res = await api.post("/timetable/save-wizard", {
        semesterId: activeSemester.id,
        selections,
        rawSlots: slotsToSave,
        startDate: uploadStartDate
      });
      setWizardPayload(null);
      
      const isWizardQueued = Boolean(res.data?._queued);
      let finalWizardSlots = optimisticSlots;
      // Update with exact server-persisted slot IDs
      if (!isWizardQueued && res.data?.slots && Array.isArray(res.data.slots)) {
        const persistedSlots = res.data.slots.map((slot: any) => ({
          ...slot,
          startTime: normalizeTimeString(slot.startTime, "09:00"),
          endTime: normalizeTimeString(slot.endTime, "10:00")
        }));
        finalWizardSlots = persistedSlots;
        setSlots(persistedSlots);
      }

      const curTtWizard = useCacheStore.getState().timetable || {
        activeSemester,
        subjects,
        slots: [],
      };
      useCacheStore.getState().setCache("timetable", {
        ...curTtWizard,
        activeSemester: curTtWizard.activeSemester || activeSemester,
        subjects: curTtWizard.subjects || subjects,
        slots: finalWizardSlots,
      });

      if (
        !isWizardQueued &&
        Array.isArray(res.data?.existingSubjectIds) &&
        res.data.existingSubjectIds.length > 0 &&
        Array.isArray(res.data?.newSubjectIds) &&
        res.data.newSubjectIds.length > 0
      ) {
        setNewSubjectIds(res.data.newSubjectIds);
        setExistingSubjectIds(res.data.existingSubjectIds);
        setIsReconciliationOpen(true);
      }

      // Refresh subjects, cache, and dispatch events asynchronously
      (async () => {
        if (!isWizardQueued && typeof navigator !== "undefined" && navigator.onLine) {
          try {
            const [semRes, subjRes] = await Promise.all([
              api.get("/semesters/active"),
              api.get("/subjects"),
            ]);
            if (semRes.data) setActiveSemester(semRes.data);
            const rawSubjects = Array.isArray(subjRes.data) ? subjRes.data : (subjRes.data?.subjects || []);
            const activeSubjects = rawSubjects.filter((s: any) => s.semesterId === (semRes.data?.id || activeSemester.id));
            setSubjects(activeSubjects);
            useCacheStore.getState().setCache("timetable", {
              activeSemester: semRes.data || activeSemester,
              subjects: activeSubjects,
              slots: finalWizardSlots,
            });
          } catch (e) {
            console.error("Failed to refresh subjects:", e);
          }
          useCacheStore.getState().setCache("today", {});
          useCacheStore.getState().setCache("insights", null);
        }

        window.dispatchEvent(new Event("timetable-updated"));
        window.dispatchEvent(new Event("attendance-updated"));
      })();
    } catch (error) {
      console.error("Failed to generate timetable:", error);
      setSlots(previousSlots);
      toast.error("Failed to persist timetable changes to server.");
    }
  };

  // Combine live slots with any slots currently playing their 4.0s origami crumble exit animation
  const displaySlots = React.useMemo(() => {
    const activeIds = new Set(slots.map((s) => s.id));
    return [...slots, ...dyingSlots.filter((ds) => !activeIds.has(ds.id))].sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      return (a.startTime || "").localeCompare(b.startTime || "");
    });
  }, [slots, dyingSlots]);

  if (isLoading) {
    return <PageSkeleton type="list" />;
  }
  
  if (!activeSemester) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4 my-12">
        <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-2">
          <CalendarPlus className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-foreground">No Active Semester</h2>
        <p className="text-sm text-muted-foreground max-w-md">
          Please create and activate a semester first to start managing your subjects, timetable, and attendance.
        </p>
        <button
          onClick={() => setIsCreateSemesterOpen(true)}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-xl text-sm font-bold shadow-lg shadow-indigo-600/30 transition-all mt-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Create Active Semester</span>
        </button>

        <CreateSemesterModal
          isOpen={isCreateSemesterOpen}
          onClose={() => setIsCreateSemesterOpen(false)}
          onSuccess={(newSem) => {
            if (newSem) setActiveSemester(newSem);
            fetchData();
          }}
        />
      </div>
    );
  }

  const slotsByDay = DAYS.map((_, index) => displaySlots.filter(s => s.dayOfWeek === index));
  const displayDaySlots = displaySlots.filter((s) => s.dayOfWeek === activeTab);

  return (
    <div className="theme-aether p-4 md:p-8 space-y-6 w-full mx-auto pb-24 md:pb-8 min-h-screen">

      
            {/* Top Header Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center pb-8 border-b border-[rgba(255,255,255,0.1)] mb-8 gap-6">
        <div className="flex items-center gap-4">
          <h1 className="text-4xl font-medium tracking-tight uppercase" style={{ color: "var(--aether-text)" }}>
            TIMETABLE
          </h1>
        </div>
        
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              if (isSelectMode) setSelectedSlotIds([]);
              setIsSelectMode(!isSelectMode);
            }}
            title={isSelectMode ? "Cancel selection" : "Select multiple lectures to delete or manage"}
            className="flex items-center gap-1.5 bg-muted hover:bg-muted/80 text-foreground border border-border px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            {isSelectMode ? <X className="w-3.5 h-3.5 text-muted-foreground" /> : <Edit3 className="w-3.5 h-3.5 text-muted-foreground" />}
            <span>{isSelectMode ? "Cancel" : "Edit / Select"}</span>
          </button>
          
          {isSelectMode && selectedSlotIds.length > 0 && (
            <>
              <button 
                onClick={handleInitiateDeleteSelected}
                className="flex items-center gap-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete ({selectedSlotIds.length})</span>
              </button>
              
              {selectedSlotIds.length === 2 && (
                <button 
                  onClick={handleMergeSlots}
                  className="flex items-center gap-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400 border border-blue-200 dark:border-blue-500/30 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Merge Slots</span>
                </button>
              )}
            </>
          )}
          
          {!isSelectMode && (
            <>
              <button
                onClick={() => setIsArchiveModalOpen(true)}
                title="View Archived Timetables"
                className="flex items-center gap-1.5 bg-secondary/30 hover:bg-secondary/50 text-secondary-foreground border border-border px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5 opacity-70" />
                <span className="hidden sm:inline">Archived</span>
              </button>

              <button
                onClick={() => setIsReconciliationOpen(true)}
                title="Manually map duplicate subjects"
                className="flex items-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/30 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Merge</span>
              </button>

              <button
                onClick={() => {
                  SoundFX.warmUp();
                  setIsClearModalOpen(true);
                }}
                title="Clear Timetable Schedule"
                className="flex items-center gap-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear All</span>
              </button>
              
              <button
                onClick={() => setIsOcrModalOpen(true)}
                className="preserve-dark flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white px-3.5 py-2 rounded-xl text-xs font-semibold shadow-md transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>OCR Import</span>
              </button>
              
              <button
                onClick={() => {
                  if (subjects.length === 0) {
                    hapticMedium();
                    toast.info("Add a subject first before creating timetable slots.");
                    setIsSubjectModalOpen(true);
                    return;
                  }
                  resetForm();
                  setIsAdding(true);
                  setDayOfWeek(activeTab);
                  setTimeout(() => document.getElementById('add-slot-form')?.scrollIntoView({ behavior: 'smooth' }), 100);
                }}
                className="flex items-center gap-2 bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 rounded-xl text-xs font-bold shadow-md transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Slot</span>
              </button>
            </>
          )}
        </div>
      </div>
      
      <div className="flex justify-between items-center mb-8 aether-mono text-xs font-semibold" style={{ color: "var(--aether-text-muted)" }}>
        <span>{activeSemester?.name || "No Active Semester"}</span>
      </div>

{/* OCR Modal */}
      {isOcrModalOpen && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[115] flex items-center justify-center px-3 sm:px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-card border border-border/80 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] flex flex-col">
            <div className="p-4 sm:p-5 border-b border-border/60 flex justify-between items-center shrink-0">
              <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-blue-500" />
                <span>Upload Timetable (PDF / Image)</span>
              </h2>
              <motion.button
                type="button"
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.78, rotate: 90 }}
                disabled={isUploading}
                onClick={() => { hapticLight(); setIsOcrModalOpen(false); setSelectedImage(null); setImagePreview(null); }}
                className="w-9 h-9 rounded-xl flex items-center justify-center bg-muted/40 hover:bg-rose-500/15 border border-border/60 hover:border-rose-500/35 text-muted-foreground hover:text-rose-500 shadow-sm transition-colors disabled:opacity-50 cursor-pointer group"
                aria-label="Close"
              >
                <X className="w-4 h-4 transition-transform duration-200 group-hover:rotate-90" />
              </motion.button>
            </div>
            
            <div className="p-4 sm:p-6 space-y-5 flex-1 min-h-0 overflow-y-auto">
              <div className="text-xs sm:text-sm text-muted-foreground text-center">
                Upload your timetable PDF or Image file. We will extract all branch and semester schedules automatically!
              </div>
              
              
                <div className="space-y-2">
                  <label className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-primary" />
                    Effective Start Date
                  </label>
                  <p className="text-xs text-muted-foreground">Select the exact date this new timetable becomes active. Your existing timetable will be archived to end the day before.</p>
                  <input
                    type="date"
                    disabled={isUploading}
                    value={uploadStartDate}
                    onChange={(e) => setUploadStartDate(e.target.value)}
                    className="flex h-11 w-full rounded-xl border border-input bg-background/50 px-3 py-2 text-sm ring-offset-background transition-all hover:bg-background shadow-sm disabled:opacity-50 [color-scheme:light] dark:[color-scheme:dark]"
                  />
                </div>
                
                <div 
                  onClick={() => !isUploading && fileInputRef.current?.click()}
                className={`relative overflow-hidden border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                  isUploading ? 'pointer-events-none border-primary/50 bg-primary/5' : 'cursor-pointer'
                } ${
                  imagePreview ? 'border-blue-500/50 bg-blue-500/5' : 'border-border hover:border-primary/50 hover:bg-muted/50'
                }`}
              >
                {isUploading && (
                  <motion.div
                    className="absolute left-0 right-0 h-1 bg-gradient-to-r from-transparent via-blue-500 to-transparent opacity-90 pointer-events-none z-10"
                    initial={{ top: "0%" }}
                    animate={{ top: ["0%", "96%", "0%"] }}
                    transition={{ duration: 2.0, repeat: Infinity, ease: "easeInOut" }}
                  />
                )}
                <input 
                  type="file" 
                  accept="image/png,image/jpeg,image/webp,.pdf,application/pdf" 
                  className="hidden" 
                  ref={fileInputRef}
                  onChange={handleImageSelect}
                />
                
                {imagePreview === "pdf_file" ? (
                  <div className="space-y-3 flex flex-col items-center">
                    <div className={`w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-500 flex items-center justify-center font-bold text-xs uppercase tracking-wider ${isUploading ? 'animate-pulse' : ''}`}>
                      PDF
                    </div>
                    <div className="text-sm font-bold text-foreground truncate max-w-[220px]">
                      {selectedImage?.name}
                    </div>
                    <p className="text-xs font-medium text-blue-500">
                      {isUploading ? "Scanning timetable PDF layout..." : "Click to select a different PDF or Image"}
                    </p>
                  </div>
                ) : imagePreview ? (
                  <div className="space-y-3">
                    <img src={imagePreview} alt="Preview" className="max-h-40 mx-auto rounded-lg object-contain" />
                    <p className="text-xs font-medium text-blue-500">
                      {isUploading ? "Scanning timetable grid cells..." : "Click to change file"}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 flex flex-col items-center">
                    <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
                      <Upload className="w-6 h-6 text-muted-foreground" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">Click to browse timetable file</p>
                      <p className="text-xs text-muted-foreground mt-1">PDF, PNG, JPG, JPEG up to 15MB</p>
                    </div>
                  </div>
                )}
              </div>

              {/* Adaptive College Guidelines / Format Hints */}
              <div className="space-y-2 rounded-2xl border border-border/70 bg-muted/25 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                    College Guidelines & Format Hints (Optional)
                  </label>
                  <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                    {customGuidelines.length}/800
                  </span>
                </div>
                <textarea
                  rows={2}
                  maxLength={800}
                  disabled={isUploading}
                  value={customGuidelines}
                  onChange={(e) => setCustomGuidelines(e.target.value)}
                  placeholder="Optional: Note updated period durations, new elective codes, section rules for higher sems, or lab batch labels..."
                  className="w-full rounded-xl border border-input bg-background/70 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-none disabled:opacity-50"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    "55-min periods / new bell schedule",
                    "Higher semester has Sections A & B",
                    "Read full course titles from legend",
                  ].map((hint) => (
                    <button
                      key={hint}
                      type="button"
                      disabled={isUploading}
                      onClick={() =>
                        setCustomGuidelines((prev) =>
                          prev.includes(hint) ? prev : prev ? `${prev}; ${hint}` : hint
                        )
                      }
                      className="text-[10px] font-semibold px-2 py-1 rounded-lg bg-background border border-border hover:border-blue-500/40 text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
                    >
                      + {hint}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Multi-Stage AI Timetable Extraction Telemetry Panel */}
              <AnimatePresence>
                {isUploading && (
                  <motion.div
                    initial={{ opacity: 0, height: 0, y: -6 }}
                    animate={{ opacity: 1, height: "auto", y: 0 }}
                    exit={{ opacity: 0, height: 0, y: -6 }}
                    className="rounded-2xl border border-blue-500/30 bg-blue-500/5 p-4 space-y-3 overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Loader2 className="w-4 h-4 text-blue-500 animate-spin shrink-0" />
                        <span className="text-xs font-bold uppercase tracking-wider text-blue-500 truncate">
                          Stage {ocrStepIdx + 1} of {TIMETABLE_OCR_STEPS.length}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-background/90 border border-border text-xs font-mono font-bold text-foreground tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                        <span>{(ocrElapsedTenths / 10).toFixed(1)}s</span>
                      </div>
                    </div>

                    <AnimatePresence mode="wait">
                      <motion.div
                        key={ocrStepIdx}
                        initial={{ opacity: 0, x: 8 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -8 }}
                        transition={{ duration: 0.2 }}
                        className="space-y-0.5"
                      >
                        <div className="text-sm font-bold text-foreground flex items-center gap-2">
                          {React.createElement(TIMETABLE_OCR_STEPS[ocrStepIdx]?.icon || Zap, {
                            className: "w-4 h-4 text-blue-500 shrink-0",
                          })}
                          <span>{TIMETABLE_OCR_STEPS[ocrStepIdx]?.label}</span>
                        </div>
                        <p className="text-xs text-muted-foreground pl-6">
                          {TIMETABLE_OCR_STEPS[ocrStepIdx]?.detail}
                        </p>
                      </motion.div>
                    </AnimatePresence>

                    {/* Step Progress Dots */}
                    <div className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-1 pt-1">
                      {TIMETABLE_OCR_STEPS.map((s, idx) => (
                        <div
                          key={s.id}
                          className={`h-1.5 rounded-full transition-all duration-300 ${
                            idx < ocrStepIdx
                              ? "bg-emerald-500"
                              : idx === ocrStepIdx
                                ? "bg-blue-500 animate-pulse"
                                : "bg-border"
                          }`}
                        />
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              
              <div className="w-full flex justify-center">
                <RunActionButton 
                  fullWidth
                  action={handleOcrUpload}
                  onCancel={() => { setIsUploading(false); setSelectedImage(null); setImagePreview(null); }}
                  disabled={!selectedImage || isUploading}
                  isRunning={isUploading}
                  idleLabel="Extract Schedule"
                  doneLabel="Wizard Ready"
                  idleIcon={<Upload className="h-5 w-5 fill-current text-primary-foreground opacity-90" />}
                  steps={TIMETABLE_OCR_STEPS}
                  stepIntervalMs={3000}
                  activeStepIndex={ocrStepIdx}
                  elapsedTenths={ocrElapsedTenths}
                />
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Timetable Setup Wizard Modal */}
      <TimetableWizardModal 
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        onGenerate={handleGenerateTimetable}
        setupPayload={wizardPayload}
      />

      {/* Create Subject Modal */}
      <SubjectModal
        isOpen={isSubjectModalOpen}
        onClose={() => setIsSubjectModalOpen(false)}
        onSuccess={async () => {
          setIsSubjectModalOpen(false);
          await fetchData();
          setIsAdding(true);
          setDayOfWeek(activeTab);
        }}
      />

      {/* Delete Slot Confirmation Modal */}
      <DeleteSlotModal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          setIsDeleteModalOpen(false);
          setSlotsPendingDelete([]);
        }}
        slotsToDelete={slotsPendingDelete}
        dayName={slotsPendingDelete.length > 0 ? DAYS[slotsPendingDelete[0].dayOfWeek] : DAYS[activeTab]}
        onConfirmDelete={handleConfirmDelete}
      />

      {/* Archive Modal */}
        <ArchiveTimetableModal
          isOpen={isArchiveModalOpen}
          onClose={() => setIsArchiveModalOpen(false)}
          semesterId={activeSemester?.id || "active"}
        />

        {/* Clear All Timetable Slots Modal */}
      <ClearTimetableModal
        isOpen={isClearModalOpen}
        onClose={() => setIsClearModalOpen(false)}
        onConfirm={handleConfirmClearAll}
        semesterName={activeSemester?.name || "Active Semester"}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="preserve-dark fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:bottom-6 right-4 sm:right-6 z-[110] bg-emerald-600 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs font-bold animate-in fade-in slide-in-from-bottom-4 duration-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-200" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Forms (Add Slot) */}
      {isAdding && (
        <form id="add-slot-form" onSubmit={handleAddSlot} className="bg-card border border-border rounded-2xl p-6 space-y-5 shadow-xl animate-in slide-in-from-top-4 duration-300">
          <h2 className="text-lg font-bold text-foreground border-b border-border pb-4">{editingSlotId ? "Edit Timetable Slot" : "Add Timetable Slot"}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Day</label>
              <select
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
                className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
              >
                {DAYS.map((day, idx) => <option key={day} value={idx} className="bg-white text-black dark:bg-[#0a0a0a] dark:text-white">{day}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Subject</label>
                <button
                  type="button"
                  onClick={() => setIsSubjectModalOpen(true)}
                  className="text-xs font-bold text-primary hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>New Subject</span>
                </button>
              </div>
              <select
                required
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
              >
                <option value="" className="bg-white text-black dark:bg-[#0a0a0a] dark:text-white">
                  {subjects.length === 0 ? "No subjects found — tap + New Subject" : "Select..."}
                </option>
                {subjects.map(sub => <option key={sub.id} value={sub.id} className="bg-white text-black dark:bg-[#0a0a0a] dark:text-white">{sub.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Room (Optional)</label>
              <input
                type="text"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                
                className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Start Time</label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => {
                  const nextStart = e.target.value;
                  setStartTime(nextStart);
                  if (nextStart) {
                    setEndTime(computeSlotEndTime(nextStart, slotType));
                  }
                }}
                className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">End Time</label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Type</label>
              <select
                value={slotType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setSlotType(nextType);
                  setEndTime(computeSlotEndTime(startTime, nextType));
                }}
                className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
              >
                <option value="lecture" className="bg-white text-black dark:bg-[#0a0a0a] dark:text-white">Lecture</option>
                <option value="tutorial" className="bg-white text-black dark:bg-[#0a0a0a] dark:text-white">Tutorial</option>
                <option value="practical" className="bg-white text-black dark:bg-[#0a0a0a] dark:text-white">Practical</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-border">
            <button type="button" onClick={resetForm} className="px-5 py-2 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-muted transition-colors">Cancel</button>
            <SaveToggle
              onClick={() => handleAddSlot()}
              idleText={editingSlotId ? "Save Changes" : "Save Slot"}
              savedText="Saved!"
              size="sm"
            />
          </div>
        </form>
      )}

      {/* Desktop Weekly Grid View (hidden on mobile) */}
      <div className="hidden lg:block bg-card border border-border rounded-3xl overflow-hidden shadow-xl">
        <div className="grid grid-cols-7 border-b border-border bg-transparent">
          {DAYS.map((day, idx) => (
            <div key={day} className="pt-6 pb-2 border-r border-border last:border-0 relative flex flex-col items-end pr-4">
              <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider aether-mono relative z-10">
                {day}
              </span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 min-h-[500px]">
          {slotsByDay.map((daySlots, idx) => (
            <div key={idx} className="border-r border-border last:border-0 p-3 space-y-3 bg-transparent">
              {daySlots.length === 0 ? (
                <div className="h-full flex items-center justify-center">
                  <span className="text-xs font-semibold" style={{ color: "var(--aether-text-muted)" }}>No Classes</span>
                </div>
              ) : (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                  <SortableContext items={daySlots.map(s => s.id)} strategy={verticalListSortingStrategy}>
                    {daySlots.map((slot, slotIdx) => (
                      <SortableSlot 
                        key={slot.id} 
                        slot={slot} 
                        isDesktop 
                        isSelectMode={isSelectMode}
                        isSelected={selectedSlotIds.includes(slot.id)}
                        onToggleSelect={handleToggleSelectSlot}
                        onEdit={handleEditSlot} 
                        onDelete={handleInitiateDeleteSingle}
                        isFluttering={flutterDeletingSlotIds.includes(slot.id)}
                        isDominoFalling={isClearingDomino}
                        dominoIndex={idx * 5 + slotIdx}
                        isRainDropping={isRainDropping}
                        rainIndex={idx * 6 + slotIdx}
                        isJustDropped={justDroppedSlotId === slot.id}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Mobile Daily View (hidden on desktop) */}
      <div className="block lg:hidden space-y-4">
        {/* Day Tabs */}
        <div id="timetable-mobile-day-tabs" className="flex overflow-x-auto hide-scrollbar gap-2 pb-2 -mx-4 px-4 border-b border-border/40 mb-4">
          {DAYS.map((day, idx) => (
            <button
              key={day}
              id={`timetable-day-tab-${idx}`}
              onClick={() => {
                hapticSelection();
                setActiveTab(idx);
              }}
              className={`whitespace-nowrap px-4 py-2 text-xs font-bold transition-all rounded-xl cursor-pointer ${
                activeTab === idx 
                  ? "bg-primary text-primary-foreground shadow-md shadow-primary/20" 
                  : "bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              {day}
            </button>
          ))}
        </div>

        {/* Slots List for Selected Day */}
        <div id="timetable-mobile-slots-container" className="space-y-3 scroll-mt-20">
          {displayDaySlots.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 bg-card border border-border rounded-3xl shadow-sm">
              <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-3">
                <CalendarPlus className="w-6 h-6 text-muted-foreground/50" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">Free Day!</p>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={displayDaySlots.map(s => s.id)} strategy={verticalListSortingStrategy}>
                {displayDaySlots.map((slot, slotIdx) => (
                  <SortableSlot 
                    key={slot.id} 
                    slot={slot} 
                    isSelectMode={isSelectMode}
                    isSelected={selectedSlotIds.includes(slot.id)}
                    onToggleSelect={handleToggleSelectSlot}
                    onEdit={handleEditSlot} 
                    onDelete={handleInitiateDeleteSingle}
                    isFluttering={flutterDeletingSlotIds.includes(slot.id)}
                    isDominoFalling={isClearingDomino}
                    dominoIndex={MOBILE_DOMINO_OFFSET + slotIdx}
                    isRainDropping={isRainDropping}
                    rainIndex={MOBILE_RAIN_OFFSET + slotIdx * 2}
                    isJustDropped={justDroppedSlotId === slot.id}
                  />
                ))}
              </SortableContext>
            </DndContext>
          )}
        </div>
      </div>

      {activeSemester && (
        <SubjectReconciliationModal
          isOpen={isReconciliationOpen}
          onClose={() => setIsReconciliationOpen(false)}
          semesterId={activeSemester.id}
          newSubjectIds={newSubjectIds}
          existingSubjectIds={existingSubjectIds}
          onComplete={() => {
            setIsReconciliationOpen(false);
            fetchData();
          }}
        />
      )}
    </div>
  );
};

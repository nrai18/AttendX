import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { Loader2, Link2, X, ChevronRight, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { useScrollLock } from "../../hooks/useScrollLock";
import { useCacheStore } from "../../stores/cacheStore";
import { useAttendanceStore } from "../../stores/attendanceStore";

interface Subject {
  id: string;
  name: string;
  code?: string;
}

interface ReconciliationProps {
  isOpen: boolean;
  onClose: () => void;
  semesterId: string;
  newSubjectIds?: string[];
  existingSubjectIds?: string[];
  onComplete: () => void;
}

export const SubjectReconciliationModal: React.FC<ReconciliationProps> = ({
  isOpen,
  onClose,
  semesterId,
  newSubjectIds,
  existingSubjectIds,
  onComplete,
}) => {
  useScrollLock(isOpen);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mappings, setMappings] = useState<Record<string, string | null>>({});

  useEffect(() => {
    if (isOpen) {
      fetchSubjects();
    }
  }, [isOpen, semesterId]);

  const fetchSubjects = async () => {
    setIsLoading(true);
    const cacheSubs = useCacheStore.getState().subjects;
    const offlineFallback =
      cacheSubs?.subjects?.length > 0
        ? cacheSubs.subjects
        : cacheSubs?.stats?.length > 0
          ? cacheSubs.stats
          : useAttendanceStore.getState().subjects || [];
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSubjects(offlineFallback as Subject[]);
      autoMap(offlineFallback as Subject[]);
      setIsLoading(false);
      return;
    }
    try {
      const res = await api.get(`/subjects?semesterId=${semesterId}`);
      const data = Array.isArray(res.data) ? res.data : offlineFallback;
      setSubjects(data as Subject[]);
      autoMap(data as Subject[]);
    } catch (err) {
      console.error("Failed to load subjects", err);
      if (offlineFallback.length > 0) {
        setSubjects(offlineFallback as Subject[]);
        autoMap(offlineFallback as Subject[]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const getFullSubjectName = (sub: Subject) => `${sub.name} ${sub.code ? `(${sub.code})` : ""}`.trim();

  // Filter the subjects using newSubjectIds or codes in parentheses, with fallback to all subjects
  const targetSubjects = useMemo(() => {
    if (newSubjectIds && newSubjectIds.length > 0) {
      const filtered = subjects.filter(s => newSubjectIds.includes(s.id));
      if (filtered.length > 0) return filtered;
    }
    const withCode = subjects.filter(s => /\([A-Z0-9_]+\)/.test(getFullSubjectName(s)));
    if (withCode.length > 0) return withCode;
    // Fallback: If no subjects have codes in parentheses, all subjects are eligible targets
    return subjects;
  }, [subjects, newSubjectIds]);

  const duplicateOptions = useMemo(() => {
    if (existingSubjectIds && existingSubjectIds.length > 0) {
      const filtered = subjects.filter(s => existingSubjectIds.includes(s.id));
      if (filtered.length > 0) return filtered;
    }
    const withoutCode = subjects.filter(s => !/\([A-Z0-9_]+\)/.test(getFullSubjectName(s)));
    if (withoutCode.length > 0) return withoutCode;
    return subjects;
  }, [subjects, existingSubjectIds]);

  const autoMap = (loadedSubjects: Subject[]) => {
    const getFullName = (sub: Subject) => `${sub.name} ${sub.code ? `(${sub.code})` : ""}`.trim();
    let targets = newSubjectIds && newSubjectIds.length > 0
      ? loadedSubjects.filter(s => newSubjectIds.includes(s.id))
      : loadedSubjects.filter(s => /\([A-Z0-9_]+\)/.test(getFullName(s)));
    if (targets.length === 0) targets = loadedSubjects;

    let duplicates = existingSubjectIds && existingSubjectIds.length > 0
      ? loadedSubjects.filter(s => existingSubjectIds.includes(s.id))
      : loadedSubjects.filter(s => !/\([A-Z0-9_]+\)/.test(getFullName(s)));
    if (duplicates.length === 0) duplicates = loadedSubjects;
    
    const initialMappings: Record<string, string | null> = {};

    targets.forEach(targetSub => {
      const targetName = targetSub.name.toLowerCase();
      const targetCode = (targetSub.code || "").toLowerCase();
      
      let bestMatch: string | null = null;
      let highestScore = 0;

      duplicates
        .filter((dupSub) => dupSub.id !== targetSub.id)
        .forEach((dupSub) => {
        const sourceName = dupSub.name.toLowerCase();
        const sourceCode = (dupSub.code || "").toLowerCase();

        if (targetCode && targetCode === sourceCode) {
          bestMatch = dupSub.id;
          highestScore = 100;
          return;
        }

        if (targetName === sourceName) {
          bestMatch = dupSub.id;
          highestScore = 90;
          return;
        }

        const getAcronym = (name: string) => name.split(/\s+/).filter(w => !["and", "of", "the", "for", "in", "a"].includes(w)).map(w => w[0]).join("");
        const acronym = getAcronym(targetName);
        if (acronym.length > 1 && (acronym === sourceName || acronym === sourceCode)) {
          if (highestScore < 80) {
            bestMatch = dupSub.id;
            highestScore = 80;
          }
        }
        
        const sourceAcronym = getAcronym(sourceName);
        if (sourceAcronym.length > 1 && (sourceAcronym === targetCode || sourceAcronym === targetName)) {
          if (highestScore < 80) {
            bestMatch = dupSub.id;
            highestScore = 80;
          }
        }

        if (targetName.includes(sourceName) || sourceName.includes(targetName)) {
           if (highestScore < 50) {
             bestMatch = dupSub.id;
             highestScore = 50;
           }
        }
      });

      initialMappings[targetSub.id] = bestMatch;
    });

    setMappings(initialMappings);
  };

  const handleMerge = async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("Internet connection required to merge subjects.");
      return;
    }

    const mergesToApply = Object.entries(mappings)
      .filter(([, sourceId]) => sourceId !== null && sourceId !== "none")
      .map(([targetId, sourceId]) => ({
        targetId,
        sourceId: sourceId as string,
      }));

    const sourceIds = mergesToApply.map((m) => m.sourceId);
    if (new Set(sourceIds).size !== sourceIds.length) {
      toast.error("Each duplicate subject can only be merged into one target.");
      return;
    }
    const targetIds = new Set(mergesToApply.map((m) => m.targetId));
    if (sourceIds.some((sid) => targetIds.has(sid))) {
      toast.error("Cannot merge a subject that is also selected as a target.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (mergesToApply.length > 0) {
        await api.post("/subjects/merge", { merges: mergesToApply });
        const cache = useCacheStore.getState();
        const mergedSourceSet = new Set(sourceIds);
        if (cache.subjects) {
          cache.setCache("subjects", {
            ...cache.subjects,
            subjects: (cache.subjects.subjects || []).filter((s: any) => !mergedSourceSet.has(s.id)),
            stats: (cache.subjects.stats || []).filter((s: any) => !mergedSourceSet.has(s.id)),
          });
        }
        cache.setCache("subject_logs", {});
        cache.setCache("all_logs", null);
        cache.setCache("calendar", {});
        cache.setCache("timetable", null);
        useAttendanceStore.getState().invalidateInFlightStats();
        await useAttendanceStore.getState().fetchStats(true);
        window.dispatchEvent(new Event("attendance-updated"));
        window.dispatchEvent(new Event("timetable-updated"));
      }

      onComplete();
    } catch (error: any) {
      console.error("Failed to merge subjects", error);
      toast.error(error?.response?.data?.error || error?.response?.data?.message || "Merge failed.");
    } finally {
      setIsSubmitting(false);
    }
  };

  
  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[115] flex items-center justify-center px-3 sm:px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-card w-full max-w-2xl rounded-2xl shadow-2xl border border-border flex flex-col max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] animate-in zoom-in-95 duration-200 overflow-hidden">
        
        <div className="p-5 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Wand2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-semibold text-foreground">Reconcile Subjects</h2>
              <p className="text-xs text-muted-foreground">Map your old duplicate subjects to the new timetable subjects.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-muted rounded-full text-muted-foreground transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 min-h-0 overflow-y-auto flex-1 space-y-6">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
          ) : (
            <>
              <div className="bg-primary/5 border border-primary/20 rounded-2xl p-4 text-sm text-foreground/80 leading-relaxed shadow-sm">
                <strong>Why am I seeing this?</strong> Select the duplicates you want to merge. The subject on the LEFT will be kept. The subject selected on the RIGHT will be merged into it and deleted.
              </div>

              <div className="space-y-4">
                {targetSubjects.map(targetSub => (
                  <div key={targetSub.id} className="bg-card border border-border/60 hover:border-border rounded-2xl p-4 transition-colors flex flex-col md:flex-row gap-4 items-start md:items-center justify-between shadow-sm">
                    <div className="flex-1">
                      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">Keep This Subject</div>
                      <div className="font-semibold text-foreground">{targetSub.name}</div>
                      {targetSub.code && <div className="text-xs text-muted-foreground">{targetSub.code}</div>}
                    </div>

                    <div className="hidden md:flex items-center justify-center text-muted-foreground px-2">
                      <Link2 className="w-5 h-5" />
                    </div>

                    <div className="flex-1 w-full md:w-auto">
                      <div className="text-xs font-semibold text-primary uppercase tracking-wider mb-1">Merge Duplicate Into It</div>
                      <select
                        className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-sm text-foreground focus:ring-2 focus:ring-primary focus:outline-none"
                        value={mappings[targetSub.id] || "none"}
                        onChange={(e) => setMappings(m => ({ ...m, [targetSub.id]: e.target.value === "none" ? null : e.target.value }))}
                      >
                        <option value="none">None (Keep separate)</option>
                        {duplicateOptions
                          .filter(dupSub => dupSub.id !== targetSub.id)
                          .map(dupSub => {
                            return (
                              <option key={dupSub.id} value={dupSub.id}>
                                {getFullSubjectName(dupSub)}
                              </option>
                            );
                          })}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="p-5 border-t border-border flex justify-end gap-3 bg-muted/50 rounded-b-2xl">
          <button
            onClick={onClose}
            className="px-4 py-2 font-medium text-foreground hover:bg-muted rounded-xl transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleMerge}
            disabled={isSubmitting || isLoading}
            className="px-6 py-2 font-medium bg-primary text-primary-foreground hover:opacity-90 rounded-xl shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Merging...
              </>
            ) : (
              <>
                Complete Reconciliation
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

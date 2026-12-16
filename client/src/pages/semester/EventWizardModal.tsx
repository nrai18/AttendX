import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Loader2, CalendarRange, CheckCircle2, X } from "lucide-react";
import { api } from "../../lib/api";
import { SaveToggle } from "../../components/ui/save-toggle";
import { useScrollLock } from "../../hooks/useScrollLock";
import { useCacheStore } from "../../stores/cacheStore";

interface EventItem {
  title: string;
  category: string;
  startDate: string;
  endDate: string;
  isHoliday: boolean;
}

interface EventGroup {
  targetSemester: string;
  events: EventItem[];
}

interface Semester {
  id: string;
  name: string;
}

interface WizardProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (events: any[], semesterId: string) => Promise<void>;
  eventsPayload: EventGroup[] | null;
}

export const EventWizardModal: React.FC<WizardProps> = ({ isOpen, onClose, onSave, eventsPayload }) => {
  useScrollLock(isOpen);
  const [isSaving, setIsSaving] = useState(false);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [selectedSemester, setSelectedSemester] = useState<string>("");
  const [selectedGroupIndex, setSelectedGroupIndex] = useState(0);
  const [selectedEvents, setSelectedEvents] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (isOpen) {
      const cachedAll = useCacheStore.getState().semester?.allSemesters || [];
      const cachedActive = useCacheStore.getState().semester?.activeSemester;
      const applyFallbackSemesters = () => {
        const list =
          Array.isArray(cachedAll) && cachedAll.length > 0
            ? cachedAll
            : cachedActive?.id
              ? [cachedActive]
              : [];
        setSemesters(list);
        const active = list.find((s: any) => s.isActive) || cachedActive || list[0];
        if (active?.id) setSelectedSemester(active.id);
      };

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        applyFallbackSemesters();
      } else {
        api
          .get("/semesters")
          .then((res) => {
            const data = Array.isArray(res.data) ? res.data : [];
            setSemesters(data);
            const active = data.find((s: any) => s.isActive);
            if (active) setSelectedSemester(active.id);
            else if (data.length > 0) setSelectedSemester(data[0].id);
          })
          .catch(() => {
            applyFallbackSemesters();
          });
      }
      
      // Select all events of the first group by default
      if (eventsPayload && eventsPayload.length > 0) {
        setSelectedGroupIndex(0);
        setSelectedEvents(new Set(eventsPayload[0].events.map((_, i) => i)));
      }
    }
  }, [isOpen, eventsPayload]);

  useEffect(() => {
    if (eventsPayload && eventsPayload[selectedGroupIndex]) {
      setSelectedEvents(new Set(eventsPayload[selectedGroupIndex].events.map((_, i) => i)));
    }
  }, [selectedGroupIndex, eventsPayload]);

  if (!isOpen || !eventsPayload || eventsPayload.length === 0) return null;

  const currentGroup = eventsPayload[selectedGroupIndex];
  const currentEvents = currentGroup.events;

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const filteredEvents = currentEvents
        .filter((_, i) => selectedEvents.has(i))
        .map(e => ({
          title: e.title,
          date: e.startDate,
          endDate: e.endDate,
          eventType: e.category.toLowerCase(),
          isHoliday: e.isHoliday
        }));
      await onSave(filteredEvents, selectedSemester);
    } finally {
      setIsSaving(false);
    }
  };

  const toggleEvent = (index: number) => {
    const evt = currentEvents[index];
    const isHoliday = evt.isHoliday || evt.category?.toUpperCase() === "HOLIDAY" || evt.category?.toUpperCase() === "RESTRICTED_HOLIDAY";
    if (isHoliday) return; // Cannot toggle holiday events

    const next = new Set(selectedEvents);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setSelectedEvents(next);
  };

  const toggleAll = () => {
    if (selectedEvents.size === currentEvents.length) {
      // Deselect all (except holidays)
      const holidays = currentEvents.reduce((acc, evt, idx) => {
        if (evt.isHoliday || evt.category.toUpperCase() === "HOLIDAY") acc.add(idx);
        return acc;
      }, new Set<number>());
      setSelectedEvents(holidays);
    } else {
      // Select all
      setSelectedEvents(new Set(currentEvents.map((_, i) => i)));
    }
  };

  const getTypeColor = (evt: any) => {
    const type = (evt.category || "").toUpperCase();
    if (type === "FEST" && evt.title) {
      const hash = evt.title.split('').reduce((acc: number, char: string) => acc + char.charCodeAt(0), 0);
      const colors = [
        "bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-400 border-fuchsia-500/30",
        "bg-pink-500/15 text-pink-700 dark:text-pink-400 border-pink-500/30",
        "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30",
        "bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border-cyan-500/30",
        "bg-teal-500/15 text-teal-700 dark:text-teal-400 border-teal-500/30",
        "bg-violet-500/15 text-violet-700 dark:text-violet-400 border-violet-500/30",
        "bg-fuchsia-600/15 text-fuchsia-700 dark:text-fuchsia-500 border-fuchsia-600/30",
        "bg-purple-600/15 text-purple-700 dark:text-purple-400 border-purple-500/30"
      ];
      return colors[hash % colors.length];
    }
    
    // Attempt to guess midsem vs endsem from title like the backend does
    const titleLower = (evt.title || "").toLowerCase();
    if (type === "EXAM") {
      if (titleLower.includes("mid")) return "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30";
      if (titleLower.includes("end") || titleLower.includes("theory")) return "bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30";
      if (titleLower.includes("cycle") || titleLower.includes("ct")) return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30";
      return "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30";
    }

    switch(type) {
      case "LAB_EXAM": return "bg-yellow-500/15 text-yellow-700 dark:text-yellow-400 border-yellow-500/30";
      case "HOLIDAY": return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30";
      case "VACATION": return "bg-lime-500/15 text-lime-700 dark:text-lime-400 border-lime-500/30";
      case "COMMENCEMENT": return "bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30";
      default: return "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30";
    }
  };

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    if (!dateStr || isNaN(d.getTime())) return String(dateStr || "TBA");
    return d.toLocaleDateString("en-US", { day: "numeric", month: "short" });
  };

  if (!isOpen || !eventsPayload || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[115] flex items-center justify-center px-3 sm:px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={() => !isSaving && onClose()}
      />
      
      {/* Modal Content */}
      <div className="relative w-full max-w-xl bg-card text-foreground border border-border rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))]">
        
        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500" />
        
        <div className="p-4 sm:p-6 md:p-8 flex-shrink-0">
          <div className="flex justify-between items-start mb-4 sm:mb-6">
            <div className="min-w-0 flex-1 pr-2">
              <div className="flex items-center gap-3 mb-1.5">
                <div className="p-2 sm:p-2.5 bg-indigo-500/20 text-indigo-500 rounded-xl shrink-0">
                  <CalendarRange className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-foreground truncate">Review Semester Plan</h2>
              </div>
              <p className="text-muted-foreground text-xs sm:text-sm pl-0 sm:pl-11">
                Select a semester and confirm the events to import.
              </p>
            </div>
            <button onClick={onClose} disabled={isSaving} className="p-2 text-foreground bg-muted/80 hover:bg-muted border border-border rounded-full transition-colors cursor-pointer shadow-sm shrink-0">
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>

          <div className="pl-0 sm:pl-11 flex flex-col gap-3 sm:gap-4 mb-2">
             <div>
               <label className="block text-xs sm:text-sm font-medium text-foreground mb-1.5">Parsed Target Semester</label>
               <div className="flex flex-wrap gap-2">
                 {eventsPayload.map((g, i) => (
                   <button
                     key={i}
                     onClick={() => setSelectedGroupIndex(i)}
                     className={`flex-1 min-w-[90px] py-2 px-3 text-xs sm:text-sm font-medium rounded-xl border transition-all cursor-pointer ${
                       selectedGroupIndex === i 
                         ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm preserve-dark' 
                         : 'bg-muted/50 border-border text-foreground hover:bg-muted'
                     }`}
                   >
                     {g.targetSemester}
                   </button>
                 ))}
               </div>
             </div>
             
             <div>
               <label className="block text-xs sm:text-sm font-medium text-foreground mb-1.5">Map to System Semester</label>
               <div className="flex flex-wrap gap-2">
                 {semesters.map(s => (
                   <button
                     key={s.id}
                     onClick={() => setSelectedSemester(s.id)}
                     className={`flex-1 min-w-[90px] py-2 px-3 text-xs sm:text-sm font-medium rounded-xl border transition-all cursor-pointer ${
                       selectedSemester === s.id 
                         ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm preserve-dark' 
                         : 'bg-muted/50 border-border text-foreground hover:bg-muted'
                     }`}
                   >
                     {s.name}
                   </button>
                 ))}
               </div>
             </div>
          </div>
        </div>
        
        <div className="p-4 sm:p-6 md:p-8 pt-0 flex-1 min-h-0 overflow-y-auto">
          <div className="flex justify-between items-center mb-3 sm:mb-4 pr-1">
            <span className="text-xs sm:text-sm font-medium text-muted-foreground">
              {selectedEvents.size} of {currentEvents.length} events selected
            </span>
            <button 
              onClick={toggleAll}
              className="text-xs sm:text-sm font-medium text-primary hover:opacity-80 transition-colors cursor-pointer"
            >
              {selectedEvents.size === currentEvents.length ? "Deselect All" : "Select All"}
            </button>
          </div>
          <div className="space-y-2.5 sm:space-y-3">
            {currentEvents.map((evt, idx) => {
              const isHoliday = evt.isHoliday || evt.category.toUpperCase() === "HOLIDAY";
              return (
              <div 
                key={idx} 
                onClick={() => toggleEvent(idx)}
                className={`flex items-center gap-3 sm:gap-4 p-3 sm:p-4 rounded-xl border transition-all cursor-pointer ${
                  selectedEvents.has(idx) ? 'border-indigo-500/50 bg-indigo-500/10' : 'border-border/60 bg-muted/20 opacity-60'
                } ${isHoliday ? '!opacity-100 cursor-default' : ''}`}
              >
                <div className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                  selectedEvents.has(idx) ? 'bg-indigo-600 border-indigo-600 text-white preserve-dark' : 'border-border'
                } ${isHoliday ? 'bg-indigo-600/70 border-indigo-600/70 cursor-not-allowed' : ''}`}>
                  {selectedEvents.has(idx) && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-foreground mb-0.5 truncate">{evt.title}</h4>
                  <p className="text-[11px] sm:text-xs text-muted-foreground truncate">
                    {formatDate(evt.startDate)}
                    {evt.endDate !== evt.startDate && ` - ${formatDate(evt.endDate)}`}
                  </p>
                </div>
                <span className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 sm:py-1 rounded-md border shrink-0 ${getTypeColor(evt)}`}>
                  {evt.category}
                </span>
              </div>
            )})}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 sm:p-6 border-t border-border bg-muted/40 flex items-center justify-end gap-2.5 sm:gap-3 flex-shrink-0">
          <button 
            onClick={onClose}
            disabled={isSaving}
            className="flex-1 sm:flex-none px-4 sm:px-6 py-2.5 rounded-xl font-medium text-xs sm:text-sm text-foreground hover:bg-muted transition-colors cursor-pointer text-center"
          >
            Cancel
          </button>
          <SaveToggle
            onClick={handleSave}
            idleText={`Import ${selectedEvents.size} Events`}
            savedText="Imported!"
            size="sm"
          />
        </div>
      </div>
    </div>,
    document.body
  );
};

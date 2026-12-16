import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { HolidayIconRenderer } from "./HolidayIconRenderer";
import { Button } from "../ui/button";
import { useScrollLock } from "../../hooks/useScrollLock";
import { useBackHandlerStore } from "../../stores/backHandlerStore";

interface HolidayGreetingOverlayProps {
  isOpen: boolean;
  holidayName: string;
  holidaySubtitle?: string;
  holidayAssetSrc?: string;
  hasClasses: boolean;
  onMarkOff: () => void;
  onClose: () => void;
}

export const HolidayGreetingOverlay: React.FC<HolidayGreetingOverlayProps> = ({
  isOpen, holidayName, holidaySubtitle, holidayAssetSrc, hasClasses, onMarkOff, onClose
}) => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [mounted, setMounted] = useState(false);
  const completedRef = React.useRef(false);
  useScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const unregister = useBackHandlerStore.getState().register(() => {
      onClose();
      return true;
    });
    return () => unregister();
  }, [isOpen, onClose]);

  const autoCloseTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setShowPrompt(false);
      completedRef.current = false;
      
      if (!holidayAssetSrc) {
        const timer = setTimeout(() => {
          if (hasClasses) {
            setShowPrompt(true);
          } else {
            autoCloseTimerRef.current = setTimeout(onClose, 2000);
          }
        }, 2000);
        return () => {
          clearTimeout(timer);
          if (autoCloseTimerRef.current) {
            clearTimeout(autoCloseTimerRef.current);
            autoCloseTimerRef.current = null;
          }
        };
      }
    }
    return () => {
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
        autoCloseTimerRef.current = null;
      }
    };
  }, [isOpen, holidayAssetSrc, hasClasses, onClose]);

  const handleAnimationComplete = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    if (hasClasses) {
      setShowPrompt(true);
    } else {
      autoCloseTimerRef.current = setTimeout(onClose, 2000);
    }
  };

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          className="fixed inset-0 z-[10055] flex flex-col items-center p-4 bg-white/45 dark:bg-black/75 backdrop-blur-md cursor-pointer overflow-y-auto"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div 
            onClick={(e) => e.stopPropagation()} 
            initial={{ scale: 0.8, y: 20 }}
            animate={{ scale: 1, y: 0 }}
            className="my-auto flex flex-col items-center justify-center text-center max-w-md w-full"
          >
            {holidayAssetSrc && (
              <div className="w-full max-w-[250px] h-48 md:h-64 mb-8 flex items-center justify-center relative">
                <HolidayIconRenderer 
                  src={holidayAssetSrc} 
                  className="max-w-full max-h-full object-contain drop-shadow-2xl" 
                  onAnimationComplete={handleAnimationComplete}
                />
              </div>
            )}
            
            <motion.h2 
              className="text-4xl font-extrabold text-slate-900 dark:text-white drop-shadow-sm dark:drop-shadow-[0_0_15px_rgba(255,255,255,0.3)] mb-4"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 }}
            >
              {holidayName}
            </motion.h2>
            {holidaySubtitle && (
              <motion.p
                className="text-base md:text-lg font-medium text-slate-600 dark:text-white/85 drop-shadow-sm mb-4 max-w-sm"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.45 }}
              >
                {holidaySubtitle}
              </motion.p>
            )}

            <AnimatePresence>
              {showPrompt && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  className="mt-8 space-y-6 w-full overflow-hidden"
                >
                  <p className="text-lg text-slate-700 dark:text-white/80 font-medium">
                    Do you want to mark all your classes off for today?
                  </p>
                  <div className="flex flex-col gap-3">
                    <Button 
                      size="lg" 
                      className="preserve-dark w-full text-lg rounded-xl h-14 font-semibold shadow-md dark:shadow-[0_0_20px_rgba(255,255,255,0.1)] bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-white/90 border border-slate-700/20 dark:border-transparent transition-all cursor-pointer"
                      onClick={() => {
                        onMarkOff();
                        onClose();
                      }}
                    >
                      Yes, mark full day off
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="lg" 
                      className="w-full text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 dark:text-white/60 dark:hover:text-white dark:hover:bg-white/10 h-12 rounded-xl transition-colors cursor-pointer"
                      onClick={onClose}
                    >
                      No, I'll do it manually
                    </Button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

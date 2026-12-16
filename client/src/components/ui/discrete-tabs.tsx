"use client";

import { useState, useEffect, type FC, type ReactNode } from "react";
import { motion, AnimatePresence } from "motion/react";
import { hapticSelection } from "../../utils/haptics";

 interface TabItem {
  id: string;
  icon: ReactNode;
  label: string;
  activeColor: string;
}

 interface DiscreteTabsProps {
  tabs: TabItem[];
  onTabChange?: (tabId: string) => void;
  defaultTab?: string;
}

export const DiscreteTabs: FC<DiscreteTabsProps> = ({ tabs, onTabChange, defaultTab }) => {
  const [activeTab, setActiveTab] = useState<string>(defaultTab || tabs[0]?.id);
  const [shine, setShine] = useState<boolean>(false);

  useEffect(() => {
    if (defaultTab && defaultTab !== activeTab) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab]);

  const handleTabClick = (tabId: string) => {
    hapticSelection();
    setActiveTab(tabId);
    if (onTabChange) onTabChange(tabId);
  };

  useEffect(() => {
    const timer = setTimeout(() => setShine(true), 600);
    return () => {
      clearTimeout(timer);
      setShine(false);
    };
  }, [activeTab]);

  return (
    <div className="flex items-center justify-start sm:justify-center gap-2 py-6 overflow-x-auto w-full max-w-full px-2 sm:px-0" style={{ scrollbarWidth: 'none' }}>
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            onClick={() => handleTabClick(tab.id)}
            className="relative focus:outline-none"
          >
            <motion.div
              layout="position"
              transition={{ type: "spring", stiffness: 440, damping: 32, mass: 0.55 }}
              className={`relative flex h-16 ${isActive ? "w-auto pr-3" : "w-full"} items-center justify-center`}
            >
              {isActive && (
                <motion.div
                  layoutId="activeBg"
                  className="absolute inset-0 rounded-full bg-card border border-border shadow-md"
                  transition={{ type: "spring", stiffness: 460, damping: 34, mass: 0.55 }}
                />
              )}
              <div className="relative z-10 flex items-center gap-1 pr-3 cursor-pointer">
                <motion.div
                  animate={{ scale: isActive ? 1.06 : 1 }}
                  transition={{ duration: 0.14 }}
                  className={`flex h-14 w-14 items-center justify-center rounded-full transition-colors ${
                    isActive ? tab.activeColor : "bg-muted/40 text-muted-foreground hover:bg-muted/80 hover:text-foreground"
                  }`}
                >
                  {tab.icon}
                </motion.div>
                <motion.span
                  animate={{ width: isActive ? "auto" : 0, opacity: isActive ? 1 : 0 }}
                  transition={{ duration: 0.14, ease: "easeOut" }}
                  className={`relative overflow-hidden whitespace-nowrap text-xl font-semibold ${
                    isActive ? tab.activeColor : "text-foreground"
                  }`}
                >
                  {tab.label}
                  <AnimatePresence>
                    {isActive && shine && (
                      <motion.span
                        initial={{ left: "-120%" }}
                        animate={{ left: "120%" }}
                        className="absolute top-0 bottom-0 w-16 bg-gradient-to-r from-transparent via-white/60 to-transparent"
                      />
                    )}
                  </AnimatePresence>
                </motion.span>
              </div>
            </motion.div>
          </button>
        );
      })}
    </div>
  );
};

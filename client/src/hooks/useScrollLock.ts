import { useEffect, useRef } from "react";

let lockCount = 0;
let originalBodyOverflow = "";
let originalHtmlOverflow = "";
let originalBodyOverscroll = "";
let originalHtmlOverscroll = "";

export const useScrollLock = (isLocked: boolean) => {
  const scrollPosRef = useRef(0);

  useEffect(() => {
    if (!isLocked) return;

    // Record the current scroll position before locking
    const currentY = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    if (currentY > 0) {
      scrollPosRef.current = currentY;
    }

    lockCount++;
    if (lockCount === 1) {
      originalBodyOverflow = document.body.style.overflow;
      originalHtmlOverflow = document.documentElement.style.overflow;
      originalBodyOverscroll = document.body.style.overscrollBehavior;
      originalHtmlOverscroll = document.documentElement.style.overscrollBehavior;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
      document.body.style.overscrollBehavior = "none";
      document.documentElement.style.overscrollBehavior = "none";
    }

    return () => {
      lockCount = Math.max(0, lockCount - 1);
      if (lockCount === 0) {
        document.body.style.overflow = originalBodyOverflow || "";
        document.documentElement.style.overflow = originalHtmlOverflow || "";
        document.body.style.overscrollBehavior = originalBodyOverscroll || "";
        document.documentElement.style.overscrollBehavior = originalHtmlOverscroll || "";
      }

      // Re-apply preserved scroll position cleanly if browser shifted it
      const targetY = scrollPosRef.current;
      if (targetY > 0 && Math.abs((window.scrollY || 0) - targetY) > 2) {
        window.scrollTo({ top: targetY, behavior: "instant" });
      }
    };
  }, [isLocked]);
};

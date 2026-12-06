import React, { useMemo } from "react";
// @ts-ignore
import qrcode from "qrcode-generator";
import { ATTENDX_MARK_ICON } from "./attendxMark";

interface AppDownloadBannerProps {
  downloadUrl: string;
  version?: string;
  onWebClick?: () => void;
}

export const AppDownloadBanner: React.FC<AppDownloadBannerProps> = ({
  downloadUrl,
  version = "v4.6.0",
  onWebClick,
}) => {
  // Generate crisp vector path for the QR code
  const qrPath = useMemo(() => {
    try {
      const qr = qrcode(0, "M");
      qr.addData(downloadUrl || "https://attendx.tech");
      qr.make();
      const count = qr.getModuleCount();
      const qrSize = 148;
      const modSize = qrSize / count;
      let d = "";
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            const x = Number((c * modSize).toFixed(2));
            const y = Number((r * modSize).toFixed(2));
            const w = Number((modSize + 0.05).toFixed(2));
            const h = Number((modSize + 0.05).toFixed(2));
            d += `M${x},${y}h${w}v${h}h-${w}z `;
          }
        }
      }
      return d;
    } catch (e) {
      console.error("Failed to generate QR vector path:", e);
      return "";
    }
  }, [downloadUrl]);

  return (
    <div className="preserve-dark relative w-full rounded-2xl overflow-hidden bg-[#07110c] border border-emerald-500/20 select-none text-white">
      {/* Subtle architectural hairline grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.16]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(128,237,153,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(128,237,153,0.16) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />
      <div
        className="pointer-events-none absolute -left-20 -top-20 w-72 h-72 rounded-full opacity-25 blur-3xl"
        style={{ background: "radial-gradient(circle, #22c55e 0%, transparent 70%)" }}
      />

      <div className="relative z-10 p-4 sm:p-6 flex flex-col sm:flex-row items-center justify-between gap-5 sm:gap-6">
        {/* LEFT: PC + ANDROID HARDWARE PREVIEW */}
        <div className="relative flex items-end justify-center shrink-0 w-full sm:w-[255px] h-[185px] sm:h-[225px]">
          {/* Desktop / PC Companion Card (shown on PC & tablet, subtle behind phone on mobile) */}
          <div className="absolute right-1 sm:right-0 top-2 w-[176px] sm:w-[194px] rounded-xl bg-[#0d1c14] border border-emerald-400/20 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-2.5 py-1.5 bg-[#09140e] border-b border-white/10">
              <div className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-400/80" />
                <span className="w-2 h-2 rounded-full bg-amber-300/80" />
                <span className="w-2 h-2 rounded-full bg-[#80ED99]/90" />
              </div>
              <span className="text-[8px] font-mono text-emerald-200/70 tracking-wider">
                attendx.tech
              </span>
            </div>
            <div className="p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[9px] font-mono font-bold text-emerald-300">
                  SEMESTER PULSE
                </span>
                <span className="text-[9px] font-mono text-white/75">87.1%</span>
              </div>
              {/* Mini 7x3 attendance grid */}
              <div className="grid grid-cols-7 gap-1">
                {[
                  "g", "g", "y", "g", "g", "y", "y",
                  "g", "p", "g", "g", "g", "y", "y",
                  "g", "g", "g", "r", "g", "y", "y",
                ].map((c, idx) => (
                  <span
                    key={idx}
                    className={`h-2 rounded-[2px] ${
                      c === "g"
                        ? "bg-[#6ee755]"
                        : c === "p"
                        ? "bg-[#c084fc]"
                        : c === "r"
                        ? "bg-[#fb7185]"
                        : "bg-[#fbbf24]/85"
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-white/10 text-[8.5px] font-mono text-white/65">
                <span>PC Web Sync</span>
                <span className="text-[#80ED99]">LIVE</span>
              </div>
            </div>
          </div>

          {/* Android Phone Frame (Punch-hole camera, crisp emerald UI) */}
          <div className="relative z-10 -translate-x-12 sm:-translate-x-10 w-[124px] sm:w-[132px] rounded-[22px] bg-[#141a16] p-[4px] border border-white/15 shadow-[0_18px_40px_rgba(0,0,0,0.7)]">
            <div className="rounded-[18px] bg-[#060b08] overflow-hidden border border-white/5">
              {/* Android status bar + punch-hole */}
              <div className="relative flex items-center justify-between px-2.5 pt-2 pb-1 text-[7px] font-mono text-white/70">
                <span>9:41</span>
                <span className="w-2 h-2 rounded-full bg-black border border-neutral-700" />
                <span className="text-[#80ED99]">5G</span>
              </div>

              <div className="px-2.5 pb-2.5 pt-1 space-y-2">
                <div className="flex items-center gap-1.5">
                  <img
                    src={ATTENDX_MARK_ICON}
                    alt="AttendX"
                    className="w-4 h-4 object-contain"
                  />
                  <span className="text-[11px] font-black tracking-tight text-white">
                    Attend<span className="text-[#80ED99]">X</span>
                  </span>
                </div>

                <div className="rounded-lg bg-[#0d1912] border border-emerald-500/20 p-2 space-y-1">
                  <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-[#80ED99] text-[7px] font-mono font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#80ED99]" />
                    SAFE • 86%
                  </div>
                  <div className="text-[10.5px] font-black leading-tight text-white">
                    3 Classes to Bunk
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full w-[86%] rounded-full bg-[#80ED99]" />
                  </div>
                </div>

                <div className="rounded-md bg-white/[0.04] px-2 py-1 flex items-center justify-between text-[7.5px] font-mono">
                  <span className="text-white/70">CS301 • 10:00</span>
                  <span className="text-[#80ED99] font-bold">PRESENT</span>
                </div>
              </div>

              {/* Android gesture pill */}
              <div className="flex justify-center pb-1.5">
                <span className="w-10 h-0.5 rounded-full bg-white/30" />
              </div>
            </div>
          </div>
        </div>

        {/* CENTER: CLEAR VALUE PROP FOR ANDROID & PC */}
        <div className="flex-1 text-center sm:text-left space-y-2.5 min-w-0">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-[#80ED99] text-[10px] font-mono font-bold tracking-wider uppercase">
            <span>Native Android APK</span>
            <span className="text-white/35">•</span>
            <span>{version}</span>
          </div>

          <h4 className="text-xl sm:text-2xl font-black tracking-tight text-white leading-tight">
            Built for Android &amp; synced with PC.
          </h4>

          <p className="text-xs sm:text-[13px] text-emerald-100/70 leading-relaxed max-w-md mx-auto sm:mx-0">
            Offline-first attendance marking, automatic class DND, home-screen widgets, and instant sync across your phone and desktop browser.
          </p>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-0.5">
            <span className="px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-mono font-semibold text-white/85">
              Android 11+ Direct APK
            </span>
            {onWebClick ? (
              <button
                type="button"
                onClick={onWebClick}
                className="px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 text-[10px] font-mono font-semibold text-[#80ED99] transition-colors cursor-pointer"
              >
                Continue on PC Web →
              </button>
            ) : (
              <span className="px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/10 text-[10px] font-mono font-semibold text-white/85">
                PC Web Companion
              </span>
            )}
          </div>
        </div>

        {/* RIGHT: CRISP SCANNABLE QR CODE */}
        <div className="shrink-0 flex flex-col items-center gap-1.5 rounded-2xl bg-white p-3 shadow-xl border border-emerald-500/20">
          <svg
            width="112"
            height="112"
            viewBox="0 0 148 148"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="Scan to download AttendX APK"
            className="block"
          >
            <rect width="148" height="148" fill="#ffffff" />
            {qrPath && <path d={qrPath} fill="#07110c" />}
          </svg>
          <span className="text-[9.5px] font-mono font-extrabold tracking-widest uppercase text-[#07110c]">
            Scan on Android
          </span>
        </div>
      </div>
    </div>
  );
};

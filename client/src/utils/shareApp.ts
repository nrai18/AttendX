import { toast } from "sonner";
import { useConfigStore } from "../stores/configStore";
import { DEFAULT_APK_DOWNLOAD_URL, sanitizeDownloadUrl } from "./url";

/**
 * Shares the official AttendX APK download message and link identically across
 * App Tour, Settings, and AI Copilot (Capacitor Share, Web Share, or Clipboard).
 */
export async function shareAttendXApp(preferredUrl?: string | null): Promise<void> {
  let rawLink =
    preferredUrl ||
    useConfigStore.getState().appDownloadLink ||
    import.meta.env.VITE_APP_DOWNLOAD_LINK ||
    null;

  if (!rawLink) {
    try {
      await useConfigStore.getState().fetchConfig();
      rawLink = useConfigStore.getState().appDownloadLink;
    } catch {
      // Fall back to DEFAULT_APK_DOWNLOAD_URL below
    }
  }

  const finalLink = sanitizeDownloadUrl(rawLink, DEFAULT_APK_DOWNLOAD_URL);
  const shareText = `Download AttendX to manage your academic attendance easily!\n\n${finalLink}`;

  try {
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import("@capacitor/share");
      await Share.share({
        title: "Smart Attendance Manager",
        text: shareText,
        dialogTitle: "Share AttendX",
      });
      return;
    }

    if (navigator.share) {
      await navigator.share({
        title: "Smart Attendance Manager",
        text: shareText,
      });
      return;
    }

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareText);
      toast.success("App link copied to clipboard!");
    }
  } catch (err: any) {
    if (err?.name === "AbortError" || /abort|cancel/i.test(err?.message || "")) {
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        toast.success("App link copied to clipboard!");
      }
    } catch (copyErr) {
      console.warn("Share failed", copyErr);
    }
  }
}

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { toast } from 'sonner';

export const downloadBlob = async (blob: Blob, filename: string): Promise<void> => {
  if (Capacitor.isNativePlatform()) {
    return new Promise<void>((resolve, reject) => {
      try {
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = async () => {
          try {
            const base64data = (reader.result as string).split(',')[1];
            const result = await Filesystem.writeFile({
              path: filename,
              data: base64data,
              directory: Directory.Cache,
              recursive: true,
            });
            
            try {
              await Share.share({
                title: filename,
                url: result.uri,
                dialogTitle: 'Save or Share File'
              });
              resolve();
            } catch (shareErr: any) {
              const msg = String(shareErr?.message || shareErr || "").toLowerCase();
              if (
                msg.includes("cancel") || 
                msg.includes("dismiss") || 
                msg.includes("abort") ||
                shareErr?.name === "AbortError"
              ) {
                // User dismissed the share dialog; the file was already safely generated & saved to cache
                resolve();
              } else {
                console.warn("Share sheet note:", shareErr);
                // Even if sharing activity was aborted, the file was written to device storage
                resolve();
              }
            }
          } catch (innerErr) {
            console.error("Inner write err:", innerErr);
            toast.error("Failed to save file to cache.");
            reject(innerErr);
          }
        };
        reader.onerror = (err) => {
          console.error("FileReader error:", err);
          toast.error("Failed to process file.");
          reject(err);
        };
      } catch (e) {
        console.error(e);
        toast.error('Failed to save file to device');
        reject(e);
      }
    });
  } else {
    try {
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.parentNode?.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error(e);
      toast.error('Failed to download file');
    }
  }
};

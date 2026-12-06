import path from "path";

export type ValidatedDocumentFile = {
  mimeType: "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
  ext: ".pdf" | ".png" | ".jpg" | ".webp";
};

const SAFE_DOWNLOAD_MIME_SET = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "application/zip",
]);

/**
 * Inspects file magic bytes to validate uploaded documents (PDF, PNG, JPEG, WEBP)
 * instead of trusting client-supplied filenames or Content-Type headers.
 */
export function detectValidatedDocument(buffer?: Buffer | null): ValidatedDocumentFile | null {
  if (!buffer || buffer.length < 4) return null;

  // PDF: %PDF-
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return { mimeType: "application/pdf", ext: ".pdf" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: ".png" };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: ".jpg" };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: ".webp" };
  }

  return null;
}

/**
 * Verifies ZIP magic header (PK\x03\x04 or empty archive PK\x05\x06).
 */
export function isZipMagicBuffer(buffer?: Buffer | null): boolean {
  if (!buffer || buffer.length < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06))
  );
}

/**
 * Resolves a stored /uploads/... path strictly inside `<cwd>/uploads` to block path traversal.
 */
export function resolveSafeUploadPath(fileUrl?: string | null): string | null {
  if (!fileUrl || typeof fileUrl !== "string") return null;
  const uploadRoot = path.resolve(process.cwd(), "uploads");
  const normalizedRel = fileUrl.replace(/^[\\/]+/, "");
  const fileName = normalizedRel.startsWith("uploads/") || normalizedRel.startsWith("uploads\\")
    ? normalizedRel.slice("uploads/".length)
    : normalizedRel;
  if (!fileName || fileName.includes("\0")) return null;
  const resolved = path.resolve(uploadRoot, fileName);
  const relative = path.relative(uploadRoot, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return resolved;
}

/**
 * Allowlists downloadable MIME types so stored XSS or header injection cannot happen.
 */
export function sanitizeDownloadMimeType(mimeType?: string | null): string {
  const clean = String(mimeType || "").split(";")[0].replace(/[\r\n]/g, "").trim().toLowerCase();
  if (SAFE_DOWNLOAD_MIME_SET.has(clean)) {
    return clean === "image/jpg" ? "image/jpeg" : clean;
  }
  return "application/octet-stream";
}

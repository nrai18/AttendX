import { prisma } from '../lib/prisma';
import { CacheService } from './cache.service';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { detectValidatedDocument, isZipMagicBuffer, resolveSafeUploadPath } from '../utils/fileValidation';

export class DocumentService {
  static async storeDocument(
    userId: string,
    buffer: Buffer,
    originalName: string,
    mimeType: string,
    type: string
  ) {
    const validated = type === 'BACKUP' && isZipMagicBuffer(buffer) ? { ext: '.zip', mimeType: 'application/zip' as const } : detectValidatedDocument(buffer); if (!validated) { throw new Error('Invalid or unsupported document format.'); } const ext = validated.ext; const resolvedMime = validated.mimeType;
    const fileName = `${crypto.randomUUID()}${ext}`;
    const uploadDir = path.join(process.cwd(), 'uploads');
    
    try {
      await fs.mkdir(uploadDir, { recursive: true });
    } catch (e) {}

    const filePath = path.join(uploadDir, fileName);
    await fs.writeFile(filePath, buffer);

    const fileUrl = `/uploads/${fileName}`;

    const doc = await prisma.storedDocument.create({
      data: {
        userId,
        name: originalName,
        type,
        fileUrl,
        mimeType: resolvedMime,
        size: buffer.length,
        fileData: new Uint8Array(buffer)
      }
    });

    // Enforce rolling limit of 5 documents per type
    const allDocs = await prisma.storedDocument.findMany({
      where: { userId, type },
      orderBy: { createdAt: 'desc' }, select: { id: true, fileUrl: true }
    });

    if (allDocs.length > 5) {
      const toDelete = allDocs.slice(5);
      for (const oldDoc of toDelete) {
        try {
          const oldFilePath = resolveSafeUploadPath(oldDoc.fileUrl);
          if (oldFilePath) await fs.unlink(oldFilePath);
          // duplicate unsafe unlink removed
        } catch (e) {
          console.error("Failed to delete old document file:", e);
        }
        await prisma.storedDocument.delete({ where: { id: oldDoc.id } });
      }
    }

    await CacheService.del(userId, 'documents:list').catch(() => {});
    return doc;
  }
}

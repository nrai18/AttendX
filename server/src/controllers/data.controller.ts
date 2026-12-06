import { Response } from "express";
import { AuthenticatedRequest } from "../middleware/authenticate";
import { DataService } from "../services/data.service";
import { DocumentService } from "../services/document.service";
import { CacheService } from "../services/cache.service";
import { prisma } from "../lib/prisma";

export class DataController {
  static async exportData(req: AuthenticatedRequest, res: Response) {
    try {
      const zipBuffer = await DataService.exportData(req.user!.userId);

      const dateStr = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split("T")[0];
      const filename = `AttendX_Semester_Export_${dateStr}.zip`;

      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename}"`
      );
      res.setHeader("Content-Type", "application/zip");
      res.send(zipBuffer);

      // Store in StoredDocuments asynchronously so user download begins instantaneously
      DocumentService.storeDocument(
        req.user!.userId,
        zipBuffer,
        filename,
        "application/zip",
        "BACKUP"
      ).catch((e) => console.error("Failed to store backup document", e));
    } catch (error: any) {
      console.error("Export Error:", error);
      const isClientError = error.message?.includes("No active semester");
      res
        .status(isClientError ? 400 : 500)
        .json({ error: error.message || "Failed to export data" });
    }
  }

  static async importData(req: AuthenticatedRequest, res: Response) {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No zip file uploaded" });
      }

      const { isZipMagicBuffer } = require("../utils/fileValidation");
      if (!isZipMagicBuffer(req.file.buffer)) {
        return res.status(400).json({ error: "Invalid ZIP format: expected a valid .zip backup archive." });
      }

      await DataService.importData(req.user!.userId, req.file.buffer);
      await CacheService.invalidateUser(req.user!.userId);

      try {
        await DocumentService.storeDocument(
          req.user!.userId,
          req.file.buffer,
          req.file.originalname,
          "application/zip",
          "BACKUP"
        );
      } catch (e) {
        console.error("Failed to store imported backup document", e);
      }

      res.json({ success: true, message: "Data imported successfully" });
    } catch (error: any) {
      console.error("Import Error:", error);
      const errMsg = String(error?.message || "").toLowerCase();
      const isClientError =
        errMsg.includes("no active semester") ||
        errMsg.includes("invalid zip") ||
        errMsg.includes("adm-zip") ||
        errMsg.includes("end header") ||
        errMsg.includes("invalid filename") ||
        errMsg.includes("unsupported") ||
        errMsg.includes("corrupt");
      res
        .status(isClientError ? 400 : 500)
        .json({ error: error.message || "Failed to import data" });
    }
  }
}


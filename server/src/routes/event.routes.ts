import { Router } from "express";
import multer from "multer";
import { EventController } from "../controllers/event.controller";
import { CalendarRagController } from "../controllers/calendar_rag.controller";
import { authenticate } from "../middleware/authenticate";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 }, // 15MB limit
  fileFilter: (_req, file, cb) => {
    const allowed = new Set([
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/jpg",
      "image/webp",
    ]);
    const mime = (file.mimetype || "").toLowerCase();
    const extOk = /\.(pdf|png|jpe?g|webp)$/i.test(file.originalname || "");
    if (allowed.has(mime) || (mime === "application/octet-stream" && extOk)) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported file type. Only PDF, PNG, JPEG, or WEBP files are allowed."));
    }
  }
});

const handleCalendarUpload = (req: any, res: any, next: any) => {
  upload.single("file")(req, res, (err: any) => {
    if (err) {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({ error: err.message || "Invalid calendar file upload." });
    }
    next();
  });
};

router.use(authenticate);

router.get("/", EventController.getEvents);
router.post("/", EventController.createEvent);
router.post("/ocr-import", handleCalendarUpload, EventController.ocrImport);
router.get("/import-rag/cache", CalendarRagController.getCache);
router.delete("/import-rag/cache", CalendarRagController.clearCache);
router.post("/import-rag", handleCalendarUpload, CalendarRagController.parseDocument);
router.post("/import-rag/save", CalendarRagController.saveEvents);
router.post("/save-wizard", EventController.saveWizard);
router.get("/templates/holidays", EventController.getTemplateHolidays);
router.get("/templates/academic-calendar", EventController.getTemplateAcademicCalendar);
router.post("/templates/sync", EventController.syncTemplates);
router.get("/today-status", EventController.getTodayStatus);
router.post("/clear", EventController.clearAllEvents);
router.delete("/all", EventController.clearAllEvents);
router.delete("/:id", EventController.deleteEvent);
router.delete("/", EventController.clearAllEvents);

export default router;

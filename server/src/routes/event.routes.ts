import { Router } from "express";
import multer from "multer";
import { EventController } from "../controllers/event.controller";
import { CalendarRagController } from "../controllers/calendar_rag.controller";
import { authenticate } from "../middleware/authenticate";

const router = Router();
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (_req, file, cb) => {
    const allowed = new Set([
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/jpg",
      "image/webp",
    ]);
    if (allowed.has((file.mimetype || "").toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported file type. Only PDF, PNG, JPEG, or WEBP files are allowed."));
    }
  }
});

router.use(authenticate);

router.get("/", EventController.getEvents);
router.post("/", EventController.createEvent);
router.post("/ocr-import", upload.single("file"), EventController.ocrImport);
router.get("/import-rag/cache", CalendarRagController.getCache);
router.delete("/import-rag/cache", CalendarRagController.clearCache);
router.post("/import-rag", upload.single("file"), CalendarRagController.parseDocument);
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

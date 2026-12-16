import { Router } from "express";
import { TimetableController } from "../controllers/timetable.controller";
import { authenticate } from "../middleware/authenticate";
import multer from "multer";

const router = Router();
const ALLOWED_OCR_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 }, // 15MB limit matching client UI
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || "").toLowerCase();
    const extOk = /\.(jpe?g|png|webp|pdf)$/i.test(file.originalname || "");
    if (ALLOWED_OCR_MIME.has(mime) || (mime === "application/octet-stream" && extOk)) {
      return cb(null, true);
    }
    return cb(new Error("Unsupported file type. Upload a PNG, JPEG, WEBP image or PDF."));
  },
});

const handleTimetableOcrUpload = (req: any, res: any, next: any) => {
  upload.fields([
    { name: "file", maxCount: 1 },
    { name: "image", maxCount: 1 },
  ])(req, res, (err: any) => {
    if (err) {
      const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({ error: err.message || "Invalid file upload." });
    }
    const filesMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
    const normalized = [...(filesMap.file || []), ...(filesMap.image || [])].slice(0, 1);
    req.files = normalized;
    if (!req.file && normalized[0]) req.file = normalized[0];
    next();
  });
};

router.use(authenticate);

router.get("/:semesterId", TimetableController.getTimetable);
router.get("/semester/:semesterId/archived", TimetableController.getArchivedTimetables);
router.delete("/semester/:semesterId/archived/:versionId", TimetableController.deleteArchivedVersion);
router.delete("/semester/:semesterId/archived", TimetableController.deleteAllArchivedVersions);
router.post("/slots", TimetableController.createSlot);
router.patch("/slots/:id", TimetableController.updateSlot);
router.put("/slots/:id", TimetableController.updateSlot);
router.post("/slots/swap", TimetableController.swapSlots);
router.post("/slots/merge", TimetableController.mergeSlots);
router.post("/days/swap", TimetableController.swapDays);
router.post("/days/shift", TimetableController.shiftDay);
router.delete("/slots/:id", TimetableController.deleteSlot);
router.post("/slots/delete-batch", TimetableController.deleteSlotsBatch);
router.delete("/semester/:semesterId/subject/:subjectId/slots", TimetableController.deleteSubjectSlots);
router.post("/extra-class", TimetableController.addExtraClass);
router.delete("/extra-class/:id", TimetableController.deleteExtraClass);
router.post("/ocr-import", handleTimetableOcrUpload, TimetableController.ocrImport);
router.post("/save-wizard", TimetableController.saveWizard);
router.get("/export/:semesterId", TimetableController.exportTimetable);
router.post("/import/:semesterId", TimetableController.importTimetable);
router.delete("/semester/:semesterId/safe", TimetableController.safeDeleteTimetable);
router.delete("/clear", TimetableController.safeDeleteTimetable);
router.delete("/safe", TimetableController.safeDeleteTimetable);
router.delete("/", TimetableController.safeDeleteTimetable);

export default router;

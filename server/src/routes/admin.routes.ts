import { Router } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { AdminController } from "../controllers/admin.controller";
import { BannerController } from "../controllers/banner.controller";
import { authenticate } from "../middleware/authenticate";
import {
  requireRootAdminIdentity,
  requireVerifiedAdminMode,
} from "../middleware/authorizeAdmin";

const router = Router();
const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const adminOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many Admin security verification requests. Try again later." },
});

// Root Admin Mode OTP elevation & mode toggle (rai18naman@gmail.com only)
router.get("/auth/status", authenticate, requireRootAdminIdentity, AdminController.getAdminAuthStatus);
router.post("/auth/request-otp", authenticate, requireRootAdminIdentity, adminOtpLimiter, AdminController.requestAdminOtp);
router.post("/auth/verify-otp", authenticate, requireRootAdminIdentity, adminOtpLimiter, AdminController.verifyAdminOtp);
router.post("/auth/exit", authenticate, requireRootAdminIdentity, AdminController.exitAdminMode);

// Strict Verified Admin Mode RBAC: requires BOTH Root Admin DB identity AND OTP-verified X-Admin-Token
router.use(authenticate, requireVerifiedAdminMode);

router.get("/stats", AdminController.getAppStats);
router.get("/users", AdminController.listUsersForAdmin);
router.post("/users/demo-termination-emails", AdminController.sendDemoTerminationEmails);
router.delete("/users/:id", AdminController.deleteUserByAdmin);

router.get("/feedbacks", AdminController.getFeedbackLogs);
router.get("/feedbacks/:id/logs", AdminController.downloadDecryptedLog);
router.post("/broadcast/preview", AdminController.previewBroadcast);
router.post("/broadcast", AdminController.broadcastNotification);

// Academic Calendars & Holiday Lists (2026, 2027, 2028 Even/Odd) Management
router.get("/templates", AdminController.listAcademicTemplates);
router.get("/templates/holidays/:year", AdminController.getHolidayTemplate);
router.put("/templates/holidays/:year", AdminController.updateHolidayTemplate);
router.get("/templates/calendars/:year/:semesterType", AdminController.getAcademicCalendarTemplate);
router.put("/templates/calendars/:year/:semesterType", AdminController.updateAcademicCalendarTemplate);
router.post("/templates/propagate", AdminController.propagateAcademicTemplates);

// App Pop-up Banners
router.get("/banners", BannerController.listAllBanners);
router.post("/banners", BannerController.createBanner);
router.patch("/banners/:id", BannerController.updateBanner);
router.delete("/banners/:id", BannerController.deleteBanner);

// Admin Media Vault (Google Drive import + device upload)
router.get("/media", AdminController.listAdminMedia);
router.post("/media/google-drive", AdminController.importGoogleDriveMedia);
router.post("/media/upload", mediaUpload.single("file"), AdminController.uploadAdminMedia);
router.delete("/media/:id", AdminController.deleteAdminMedia);

export default router;

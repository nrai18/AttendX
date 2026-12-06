import { Router } from "express";
import { SystemController } from "../controllers/system.controller";
import { BannerController } from "../controllers/banner.controller";
import { AdminController } from "../controllers/admin.controller";
import { authenticate, cronAuth } from "../middleware/authenticate";

const router = Router();

router.get("/config", SystemController.getConfig);
router.get("/update", SystemController.getUpdateManifest);
router.get("/banners/active", authenticate, BannerController.getActiveBanners);
router.post("/banners/:id/dismiss", authenticate, BannerController.dismissBanner);
router.get("/media/:id", AdminController.servePublicAdminMedia);
router.get("/download-update", SystemController.downloadUpdate);
router.get("/cron/birthdays", cronAuth, SystemController.triggerBirthdayCron);
router.post("/cron/birthdays", cronAuth, SystemController.triggerBirthdayCron);

export default router;

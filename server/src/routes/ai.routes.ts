import { Router } from "express";
import { AiController } from "../controllers/ai.controller";
import { VoiceController } from "../controllers/voice.controller";
import { authenticate } from "../middleware/authenticate";
import multer from "multer";
import os from "os";

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/wav",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/ogg",
  "audio/aac",
]);

const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const baseMime = (file.mimetype || "").split(";")[0].trim().toLowerCase();
    if (ALLOWED_AUDIO_MIMES.has(baseMime) || baseMime.startsWith("audio/")) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported audio format"));
    }
  },
});
const router = Router();

router.post("/chat", authenticate, AiController.chat);
router.post("/tts", authenticate, VoiceController.synthesize);
router.get("/tts", authenticate, VoiceController.synthesize);
router.post("/stt", authenticate, upload.single("audio"), VoiceController.transcribe);

export default router;


process.env.TZ = "Asia/Kolkata"; // Fix timing and date-rollover issues
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import "express-async-errors";
import rateLimit from "express-rate-limit";
import path from "path";
import { idempotencyMiddleware } from "./middlewares/idempotency.middleware";
import { versionGateMiddleware } from "./middlewares/versionGate.middleware";

import authRoutes from "./routes/auth.routes";
import userRoutes from "./routes/user.routes";
import semesterRoutes from "./routes/semester.routes";
import subjectRoutes from "./routes/subject.routes";
import timetableRoutes from "./routes/timetable.routes";
import attendanceRoutes from "./routes/attendance.routes";
import classroomRoutes from "./routes/classroom.routes";
import eventRoutes from "./routes/event.routes";
import dataRoutes from "./routes/data.routes";
import documentRoutes from "./routes/document.routes";
import transferRoutes from "./routes/transfer.routes";
import supportRoutes from "./routes/support.routes";
import systemRoutes from "./routes/system.routes";
import assignmentRoutes from "./routes/assignment.routes";
import aiRoutes from "./routes/ai.routes";
import adminRoutes from "./routes/admin.routes";
import { CURRICULUM_META } from "./utils/subjectDictionary";
import { sanitizePathForLog, scrubSensitiveText } from "./utils/logSanitizer";

import passport from "./config/passport";
import { sanitizeErrorsMiddleware } from "./middleware/sanitizeErrors";
import { MemoryMonitor } from "./utils/memoryMonitor";
import { FailureLogRecorder } from "./utils/failureLogRecorder";

const app = express();
app.set("trust proxy", 1); // Trust Render's reverse proxy for correct https redirects

// Security & Utility Middleware
app.use(passport.initialize());
app.use(helmet({ contentSecurityPolicy: false }));

// Aggressively scrub all database queries and raw stack traces before they are sent to the client
app.use(sanitizeErrorsMiddleware);

app.use(
  cors({
    origin: true,
    credentials: true,
    exposedHeaders: ["X-TTS-Provider", "X-Idempotency-Replayed"],
  })
);
app.use(MemoryMonitor.middleware());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(cookieParser());
if (process.env.NODE_ENV !== "production") {
  app.use(
    morgan("dev", {
      skip: (req) =>
        req.url.startsWith("/api/auth") ||
        req.url.startsWith("/api/admin/auth") ||
        req.url.includes("password"),
    })
  );
}

// Rate Limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === "/health" || req.originalUrl === "/api/health",
});
app.use("/api", limiter);

// Prevent aggressive browser caching of JSON responses
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  next();
});
app.use("/api", idempotencyMiddleware);
app.use("/api", versionGateMiddleware);

// Registered Routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/user", userRoutes);
app.use("/api/semesters", semesterRoutes);
app.use("/api/subjects", subjectRoutes);
app.use("/api/timetable", timetableRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/classrooms", classroomRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/data", dataRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/transfer", transferRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/system", systemRoutes);
app.use("/api/assignments", assignmentRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/admin", adminRoutes);

// Direct APK download redirect for email & deep links
app.get(["/download", "/api/download"], (_req, res) => {
  const { sanitizeDownloadUrl } = require("./utils/url");
  const apkUrl = sanitizeDownloadUrl(process.env.APP_DOWNLOAD_LINK);
  res.redirect(302, apkUrl);
});

// Public: curriculum metadata - branches & semesters derived from actual curriculum
// No auth required; used by the timetable import wizard on the client
app.get("/api/curriculum/meta", (_req, res) => {
  res.status(200).json(CURRICULUM_META);
});

// Health check endpoint (pure process/memory check; zero DB queries so Render/uptime pings keep Node warm without waking Neon Postgres)
app.get("/api/health", (_req, res) => {
  const mem = MemoryMonitor.getSnapshot();
  res.status(200).json({
    status: "ok",
    message: "AttendX API is running",
    timestamp: new Date().toISOString(),
    memory: {
      rssMB: mem.rssMB,
      heapUsedMB: mem.heapUsedMB,
      heapTotalMB: mem.heapTotalMB,
      heapLimitMB: mem.heapLimitMB,
      uptimeSeconds: mem.uptimeSeconds,
      activeRequests: mem.activeRequests,
    },
  });
});

// Error Handling Middleware for API
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  FailureLogRecorder.recordError(err, req);

  const safeUrl = sanitizePathForLog(req.url);
  if (process.env.NODE_ENV !== "production") {
    console.error(`[Global Error] ${req.method} ${safeUrl}`, scrubSensitiveText(err?.message || String(err)));
  } else {
    console.error(`[Error] ${req.method} ${safeUrl} failed.`);
  }

  // If this was a direct browser document navigation (address bar, link click, or top-level redirect)
  const isDocumentNavigation = req.headers["sec-fetch-dest"] === "document" || 
    (req.headers.accept && req.headers.accept.includes("text/html") && !req.xhr);

  if (isDocumentNavigation) {
    const frontendUrl = process.env.FRONTEND_URL || (process.env.NODE_ENV === "production" ? "https://attendx.tech" : "http://localhost:5173");
    return res.redirect(`${frontendUrl}/404?error=${encodeURIComponent(err?.message || "Internal Server Error")}`);
  }

  if (req.path.startsWith("/api")) {
    return res.status(err.status || 500).json({
      message: "Internal Server Error",
      error: process.env.NODE_ENV === "development" ? "Error details hidden for security." : undefined
    });
  }
  next(err);
});

export async function startServer() {
  console.log("startServer() invoked...");
  const PORT = process.env.PORT || 3000;

  if (process.env.NODE_ENV !== "production") {
    console.log("Skipping Vite middleware in dev since we run a separate client dev server.");
  } else {
    // tsup bundles to server/dist/server.js so:
    //   __dirname = /opt/render/project/src/server/dist
    //   ../../    = /opt/render/project/src
    //   ../../client/dist = /opt/render/project/src/client/dist
    const distPath = path.resolve(__dirname, "../../client/dist");
    app.use(express.static(distPath));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api")) return next();
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  console.log("Calling app.listen...");
  const server = app.listen(Number(PORT), "0.0.0.0", () => {
    console.log(`Server ready at: http://0.0.0.0:${PORT}`);
  });
  server.timeout = 300000; // 5 minutes
  return server;
}

export default app;

# Model Invariants & Google GenAI API Integration Rules (2026)

Whenever writing backend or frontend code referencing Gemini Developer API models:
- **NEVER** use `gemini-1.5-flash`, `gemini-1.5-pro`, or `gemini-2.0-flash`. They are fully deprecated. `gemini-3.5-flash-lite` and `gemini-3.6-flash` ARE ALLOWED as fallback options.
- **Default Recommended Model**: Always use **`gemini-3.8-flash`** for standard text, multimodal, and layout-aware HTML/timetable extraction parsing.
- **Fast / High-Throughput Alternative**: Use **`gemini-3.7-flash`** for low-latency tasks.
- **Deep Reasoning / Coding Tasks**: Use **`gemini-3.1-pro`** or **`gemini-3.8-flash`** if complex reasoning is needed.

## Android Build Workflow
- **APK Output Location**: Whenever you successfully compile or build the Android APK, you MUST automatically copy the resulting  app-debug.apk to C:\Users\Raina\OneDrive\Desktop\AttendX.apk. Do not make the user manually retrieve it from the build folders.

## App Versioning & Native-Only Release Workflow (No OTA Updates)
- **Native APK Only Policy:** AttendX distributes updates **exclusively via Native Android APK Releases** (`GitHubUpdater`, `NativeUpdateSheet`, & `ApkUpdaterPlugin`). **NEVER** bundle, trigger, or publish Capgo OTA web updates (`server/src/uploads/update.zip` or `node zip_dist.cjs`).
- **Dynamic Versioning Permitted:** Version increments (e.g. `v4.3.1`, `v4.4.0`, etc.) are fully supported across `package.json`, `client/package.json`, `server/package.json`, `client/android/app/build.gradle` (`versionCode` & `versionName`), `client/src/App.tsx`, and `server/src/controllers/system.controller.ts` for the Native APK Updater & Version Watcher.
- **Changelog Tracking:** Document all new features, visual polish, bug fixes, and architectural adjustments under the corresponding version entry in `server/src/controllers/system.controller.ts` and in GitHub Release notes (including the APK `SHA256` hash in the GitHub Release body).
- **Release Packaging:** Whenever packaging a release:
  1. Increment/sync the app version across `package.json`, `client/package.json`, `server/package.json` (required by `versionWatcher.ts` for automated FCM release broadcasts), `client/android/app/build.gradle` (`versionCode` + `versionName`), `client/src/App.tsx`, and `latestVersion` in `server/src/controllers/system.controller.ts`.
  2. Run `npm run build` in the `client` directory.
  3. Sync Capacitor with `npx cap copy android`.
  4. Compile the native APK (`.\gradlew.bat assembleDebug` / release) and copy the resulting APK to `C:\Users\Raina\OneDrive\Desktop\AttendX.apk`.
  5. Publish exclusively via a GitHub Release with `AttendX.apk` attached and its `SHA256` checksum included.

## Anti-Slop Design Invariants
Never generate UI that uses the following AI default tropes:
1. No purple/cyan gradients, decorative glassmorphism, or neon-on-dark.
2. No "Side-Tab" cards (thick border on one side of a rounded card), nested cards, or ghost shadows (hairline border + wide shadow).
3. No tiny uppercase letter-spaced eyebrows above oversized italic serif hero headlines.
4. No "Inter everywhere" — ensure distinct type hierarchies and do not use gradient text.
5. No marketing buzzwords (supercharge, empower, next-generation). Use literal verbs.

## Isolated Page-Level Theming (Strict Architecture Rule)
When designing, updating, or overhauling the UI of a specific page:
1. **NO GLOBAL CSS CHANGES**: Never alter global theme variables in `index.css` to overhaul the app's look unless explicitly commanded to do so globally. 
2. **ISOLATE CSS TO THE PAGE**: Custom CSS properties, CSS variables, and animated elements (like volumetric backgrounds or 3D rays) MUST be restricted solely to the target page and its nested modals/components.
3. **SYNC APP SHELL ELEMENTS DYNAMICALLY**: If the target page requires the Sidebar, TopBar, or BottomNav to match its custom theme (like the Burgundy theme on the Reports page or the Neon Green theme on the Settings page), achieve this dynamically. 
   - Use `useLocation()` in layout components (like `AppShell.tsx`) to conditionally inject tailwind overrides, or use a scoped CSS wrapper class (e.g., `.theme-nova-green`) that inherently restyles children elements.
   - Do NOT permanently re-theme the Sidebar or Navbar for the entire app just because you are redesigning one page.

## Anti-Regression & Safety Rules
1. **Never use `git restore` or `git checkout` on uncommitted files.** Because we do not commit until explicit permission is given, using git commands to undo mistakes will destroy all recent working changes. If you make a mistake with a script, fix it manually or read the file again. Before running risky multi-line string replacements, create a temporary backup of the file first (e.g., `cp file.tsx file.tsx.bak`).
2. **Do not modify top-level layout wrappers (AppShell, Body, HTML) unless absolutely necessary.** Adding utility classes like `overflow-x-hidden` or `overflow-hidden` to top-level wrappers causes cascading layout breaks (specifically breaking `position: sticky` for sidebars/navbars). Always apply constraints locally to the `<main>` or inner content containers.
3. **Respect parallel logic.** When patching conditional class strings (like `className={isSemester ? "..." : "..."}`), you must carefully read the entire string to ensure you are appending to it rather than accidentally overwriting existing logic (like `isSettings` or `isReports`).
4. **No sweeping, blind replacements.** Never use full-file writes or generic script-based mass replacements (`replace()` in Python) unless you fully understand the consequences. Always use targeted, surgical edits (like `replace_file_content` with exact lines) to modify only the code that needs changing.
5. **Respect existing CSS architecture.** Do not overwrite custom layouts or carefully crafted design languages (e.g., Neo-Brutalism thick borders, specific shadows, rounded corners) with generic classes just to achieve a specific effect (like glassmorphism). Apply new styles surgically without stripping existing structural or thematic classes.
6. **Double-check side effects.** Before applying a fix (especially z-index or positioning like `relative`, `absolute`, or `fixed`), ensure you are not creating a new stacking context that traps fullscreen overlays, or breaking sticky navigation elements like the TopBar.

## Hard-Learned Invariants (Do Not Repeat)
1. **Absolute Git Consent:** NEVER trigger automatic `git commit` or `git push` operations without explicit user permission. The `no commit no push` rule is absolute, even if a deployment is actively failing and you are trying to deploy a hotfix.
2. **Do Not Blindly Delete Files:** Never delete files in the root or `server/` directory assuming they are arbitrary or temporary debug scripts without explicitly validating their contents. (e.g. Prisma 7.9.1 strictly requires `prisma.config.ts` for `db push` migrations; deleting it crashes the CI/CD pipeline).
3. **ESM vs CommonJS Node Audits:** When introducing modern, ESM-only SDKs (like `@google/genai`) into a legacy CommonJS Node/Express backend, you MUST audit `tsconfig.json` (`moduleResolution: node`) and test `require()` compilation immediately. Failing to do so will cause `ERR_REQUIRE_ESM` runtime crashes.
4. **No HTML5 Hardware Assumptions on Mobile:** Never assume standard HTML5 web APIs (like `window.SpeechRecognition`) will work natively inside Capacitor Android WebViews. WebViews block microphone access and lack native TTS bindings by default. Always default to native Capacitor hardware plugins (`@capacitor-community/speech-recognition`) and request explicit permissions.
5. **No +1/-1 Micro Commits:** Commits should be significant, cohesive blocks of work. Do not litter the git history with tiny `+1 -1` single-line fix commits. Squash them into the relevant feature or chore commits.
6. **Native Tools over Python Scripts:** Never write ad-hoc Python/Node scripts to modify files unless absolutely necessary. Rely strictly on the `replace_file_content` tool for surgical edits to prevent disruptive full-file git diffs caused by carriage return/line ending mismatches.

7. **Strict Fix Retention (No Regressions):** Once a bug is resolved or a feature successfully added, you MUST meticulously ensure that subsequent commands or git operations (like `git reset`, `git revert`, `git checkout`, or branch switches) do not accidentally wipe out those fixes. Never blindly revert or reset the working directory without first verifying that doing so won't delete unrelated work. If a fix is lost during a git rollback, you MUST immediately cherry-pick or manually restore the exact files containing those fixes before proceeding.

## Intelligent Changelog & Release Notes (Nothing OS Style)
1. **Running Documentation:** Do not wait until a release deployment to write the changelog. Maintain a highly descriptive, running log of all implemented features, UX improvements, and bug fixes in `dev_log.md` as you work.
2. **Categorization:** Group changelog entries logically into headers such as **New Features**, **Visual Enhancements**, **Architecture & Performance**, and **General Improvements and Bug Fixes.
3. **Emoji Logic:** Every bullet point MUST start with a single, highly relevant emoji that dictates the nature of the change (e.g., 🤖 for ML tools, 🎙️ for voice plugins, 🎨 for theming, 📶 for offline handling, ⚡ for performance/timeouts). DO NOT spam unrelated emojis.
4. **Descriptive Depth:** Write clean, descriptive, and user-facing benefits (e.g., 'Introduced Native Voice Mode with Capacitor plugins, offering seamless hands-free interaction without overlapping audio.'). Avoid empty marketing buzzwords.

8. **ABSOLUTE UI & FIX PRESERVATION:** Never break the UI or remove fixes that have already been implemented! If you (or your subagents) are modifying a component to update logic, you MUST rigorously preserve every existing gradient, animation, conditional render, and custom styling. You are strictly forbidden from reverting or wiping out previous architectural or visual fixes just because they were missing in an older context.
9. **PERMANENT ANIMATION & SOUND LOCK (DO NOT MODIFY):** The animations and Web Audio synthesizers for:
   - **Subject Addition & Deletion** (4-shard crystal card fracture, 3D butterfly flapping metamorphosis, PowerPoint S-curve flight path, and crystal snap/chime audio)
   - **Event Creation & Deletion** in Semester Overview / Calendar (paper-aeroplane glider, delete confirmation toasts, and associated audio choreography)
   - **Document Shredder Deletion** in Settings (12-strip vertical ribbon paper physics, vibrating industrial chassis, counter-rotating blade teeth, crimson warning laser, drifting confetti chads, and zero-latency electric shredder audio synthesizer)
   - **Linked Devices Revocation & Session Whoosh** in Settings / Security (3D perspective aerodynamic whoosh flight trajectory `@keyframes sessionWhooshTrajectory` and zero-latency aerodynamic wind sweep audio synthesizer `SoundFX.playWhooshSound`)
   are **LOCKED and FINAL**. Do not modify, re-tune, replace, or alter these visual animations or sound synthesizers under any circumstances.

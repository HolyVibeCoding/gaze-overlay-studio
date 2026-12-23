# Gaze Overlay Studio `v1.8.0`

A tactical, minimalist, zero-build web application for dual-eye gaze analysis, live telemetry visualization, **real 468-vertex Three.js WebGL 3D Face & Eye Models**, interactive **landmark-anchored point & line annotations**, **Gaze Heatmap**, **PNG Snapshot & 3D `.obj` mesh export**, live **Debug Console**, **PWA offline support**, and cross-platform **in-browser video recording (Chrome/Android & Safari/iOS)**. Designed from pure static ES modules with a lightweight Node.js/Express server (`server.js`) that provides unified version/cache-busting and SPA/PWA headers.

Repository: [HolyVibeCoding/gaze-overlay-studio](https://github.com/HolyVibeCoding/gaze-overlay-studio)  
Website: [Click](https://holyvibecoding.github.io/gaze-overlay-studio/)

> **Disclaimer:** Gaze Overlay Studio produces **simulated or heuristic overlays** for editing, breakdown, and situational review. It is **not** a calibrated eye-tracker or forensic instrument.

## Key Features (`v1.8.0`)

- **Modular Zero-Build ES Architecture**
  - Clean separation of responsibilities in `js/`: `app.js` (orchestrator & render loop), `ui.js` (DOM bindings, drawers, tabs, toasts, i18n updates), `annotations.js` (landmark anchoring, 3D raycast measurements, undo/redo, JSON serialization), `recording.js` (camera/canvas recording, PNG Snapshot, 3D `.obj` export), `storage.js` (`localStorage` persistence & migrations), `models3d.js`, `tracker.js`, `overlay.js`, `telemetry.js`, `exporter.js`, `debugConsole.js`, `pwa.js`, `config.js`, and `i18n.js`.
  - **Unified Versioning & Cache-Busting**: `package.json` is the single source of truth. `server.js` automatically injects `window.__APP_VERSION__`, `?v=<version>` query strings on `styles.css`/`js/app.js`, serves `/version.json`, and stamps `sw.js` caches — no manual `?v=` edits inside source files.
- **Real 3D Face Mesh & Eye Model (`js/models3d.js`)**
  - Local vendored **Three.js** (`js/vendor/`, zero CDN dependency) building a WebGL mesh from **all 468 real MediaPipe 3D landmarks** with canonical triangulation (~896 triangles) and live UV video texture.
  - **Frame-gated texture updates**: video/camera textures only re-upload to the GPU when the frame actually changes (`rawFrameTime` / `cameraFrameSeq`).
  - Render modes: **TEXTURE / CLAY / WIRE / POINTS**.
  - **Expand / Fullscreen** toggle for the 3D panel (convenient on phones, tablets, and desktops).
  - Automatic **Canvas 2D software fallback** if WebGL is unavailable or `webglcontextlost` occurs.
  - **Interactive 3D Raycasting**: click directly on the 3D face mesh to place points and measure real 3D distances (`cm`) and angles.
  - Mouse & touch **Orbit**, **drag**, **wheel zoom**, and **two-finger pinch zoom** with seamless pinch-to-drag handoff.
- **Landmark-Anchored Annotations & Gaze Heatmap**
  - Custom `P1..Pn` points anchor to the nearest of 468 MediaPipe landmarks so annotations move smoothly with head motion.
  - Persistent in `localStorage` and included in combined **JSON export/import** alongside keyframes.
  - Dedicated **Gaze Heatmap** overlay toggle with quick clear control.
- **Adaptive Tracking Precision & Telemetry**
  - Dual-eye MediaPipe `FaceLandmarker` (GPU/WebGL preferred, CPU/WASM fallback) with offline **Optical-Flow + Pupil** fallback (template preserved during blinks/occlusion).
  - Harmless TFLite `INFO:` delegate stderr messages are routed to `console.info` so real warnings/errors remain clear.
  - **Adaptive detection frequency** dynamically scales detection intervals inside `low` / `balanced` / `high` preset bounds with live `Adapt Hz` readout in Diagnostics.
  - Selectable smoothing filters (**One-Euro**, **Kalman**, **EMA**), **Micro-Tremor** suppression, **Head-Drift** recentering, radial **Deadzone**, H/V Gain, and 1-tap / 5-point calibration.
- **Cross-Platform MediaRecorder & Exports**
  - Codec negotiation for **Chrome/Android** (`webm/vp9`, `vp8`) and **Safari/iOS** (`video/mp4` H.264/avc1 with `1000ms` timeslice and `requestData()` fallback).
  - Selectable camera resolution (**720p / 1080p**), facing mode (**front / rear**), and capture mode (**Clean Camera / With Overlay / With 3D PiP**).
  - One-click **PNG Snapshot** export and Wavefront **3D `.obj` mesh** export (including live 468 vertices, UVs, and smooth normals).
- **PWA, Mobile Safe-Area & Full `UK / RU / EN` Localization**
  - Installable Progressive Web App (`manifest.json`, `sw.js`, `icons/`) with update notification banner, offline indicator, and `safe-area-inset-*` handling for notched phones and tablets.
  - Responsive layouts verified across mobile (`390×844`), tablet portrait (`800×1200`), tablet landscape (`1200×800`), and desktop (`1440×900+`).
  - Complete **330-key** dictionary parity across **Ukrainian (`UK`)**, **Russian (`RU`)**, and **English (`EN`)** with layout-independent physical keyboard shortcuts.

## Running Locally

```bash
npm install
npm start
```

Opens on `http://localhost:3000` with dynamic version injection, `/version.json`, Service Worker cache stamping, and proper MIME types for ES modules and local Three.js vendor files.

## Keyboard Shortcuts

All letter shortcuts use physical key codes (`e.code`), so they work identically on **EN**, **UK**, and **RU** keyboard layouts, and ignore `Ctrl` / `Meta` / `Alt` combinations.

| Key | Action |
|---|---|
| `Space` | Play / Pause |
| `←` / `→` | Step previous / next frame |
| `E` | Tap target: **Eye** |
| `T` | Tap target: **Target** |
| `D` | Toggle **Settings** drawer |
| `Esc` | Close modal, exit 3D fullscreen, or close drawer |

## Verification & Release Build

```bash
npm run build   # Syntax check across server.js and all js/*.js modules
npm run lint    # Same syntax validation suite
```

## Android APK (Live Auto-Updating Shell + GitHub Actions)

Install the APK **once** — it loads the latest version directly from **GitHub Pages** (`https://holyvibecoding.github.io/gaze-overlay-studio/`) inside Capacitor 7's WebView while keeping all native Kotlin features active:
- Every web/JS/UI update pushed to `main` appears automatically in the installed APK (and via **Check Updates / Clear Cache & Reload**, which now also clears Android WebView's disk cache via `clearWebCache()`).
- Includes `offline.html` fallback with **Retry Online** and **Open Built-in Offline Copy** if launched without internet.
- `.github/workflows/build-android-apk.yml` only rebuilds the `.apk` automatically when **native Android files** change (`android-native/**`, `capacitor.config.json`, `scripts/configure-android.mjs`, `scripts/prepare-android.mjs`, or the workflow file) — or manually via **Actions → Build Android APK → Run workflow**.

## Android System-Wide Kotlin (`v1.7.0`)

Inside the Android APK, native Kotlin files in `android-native/` enable floating the crosshair and dispatching nod-to-click taps over **every** Android app:
- **`GazeAccessibilityService.kt`**: draws a floating 48dp crosshair via `TYPE_ACCESSIBILITY_OVERLAY` (non-focusable, non-touchable) and dispatches real OS-level taps via `GestureDescription` (`45ms` stroke). Does not inspect or log content of other apps (`canRetrieveWindowContent="false"`).
- **`GazeSystemOverlayPlugin.kt`**: Capacitor 7 plugin (`GazeSystemOverlay`) exposing `getStatus`, `requestOverlayPermission`, `openAccessibilitySettings`, `setReticlePosition`, `hideReticle`, and `clickAt`.
- **`js/nativeBridge.js`**: automatic bridge connecting the web UI to `GazeSystemOverlay` when running inside the APK.
- **After installing the APK**: open **Settings → Accessibility → Gaze Overlay Studio** (and grant Overlay permission if prompted on older Android versions), then enable **Draw & click over all Android apps** inside the app's Tracking drawer.

## Changelog

### `v1.8.0`
- **Live Auto-Updating Android APK (`capacitor.config.json`, `offline.html`, `android-native/GazeSystemOverlayPlugin.kt`, `js/nativeBridge.js`, `js/pwa.js`, `.github/workflows/build-android-apk.yml`)**:
  - Pointed Capacitor 7 `server.url` directly to live GitHub Pages (`https://holyvibecoding.github.io/gaze-overlay-studio/`) with `allowNavigation`, `cleartext: false`, and `errorPath: "offline.html"`, so pushing web updates updates the **already-installed APK automatically** with no reinstall required (keeping the native Kotlin `GazeSystemOverlay` plugin fully active!).
  - Added tactical `offline.html` fallback staged via `scripts/prepare-android.mjs` (**Retry Online** + **Open Built-in Offline Copy**).
  - Added native `clearWebCache()` (`webView.clearCache(true)`) inside `GazeSystemOverlayPlugin.kt`, exposed via `js/nativeBridge.js`, and invoked by `js/pwa.js` during **Update** / **Clear Cache & Reload** so Android WebView disk cache never blocks updates.
  - Updated `.github/workflows/build-android-apk.yml` so GitHub Actions **stops rebuilding the APK on every web push** — it rebuilds only when native Android files change or when run manually.
  - Fixed unwanted first-visit reload on `controllerchange` in `js/pwa.js`.

### `v1.7.1`
- **Vertical Gaze Auto-Centering & Triple-Blink Click (`js/dwellCursor.js`, `index.html`, `js/ui.js`, `js/app.js`, `js/i18n.js`)**:
  - **Fixed top-edge pinning**: `GazeDwellCursor` now reads unclamped `rawDX` / `rawDY` directly from `tracker.js` (eliminating double-gain saturation) and auto-calibrates your personal neutral center (`rawDX`, `rawDY`, `yaw`, `pitch`) over the first 8 valid frames so anatomical iris offset and phone angle never pin the reticle at the top. Added a **Recenter Gaze** button (`#btnRecenterGaze`) for 1-tap re-zeroing.
  - **Triple-Blink Click (replaces head-nod click)**: blink **3 times in a row** (`1/3`, `2/3`, `CLICK ✓`) within `950ms` between blinks to click. Uses adaptive `EAR` baseline hysteresis and **Pre-Blink Position Lock** (~`180ms` before the 1st blink) so blinking never shifts your aim off the target (works both inside the web app and via native Kotlin `GazeSystemOverlay` on Android).

### `v1.7.0`
- **Major Feature Release — Native Kotlin System-Wide Control for Android APK (`android-native/`, `js/nativeBridge.js`, `scripts/configure-android.mjs`)**:
  - Added `GazeAccessibilityService.kt`, `GazeSystemOverlayPlugin.kt`, and `gaze_accessibility_service.xml` to draw a floating crosshair over all Android apps and dispatch real OS-level taps via `GestureDescription`.
  - Updated `scripts/configure-android.mjs` to automatically inject overlay/foreground-service permissions, register `GazeAccessibilityService` in `AndroidManifest.xml`, copy Kotlin & XML sources, add `gaze_accessibility_description` to `strings.xml`, configure Kotlin `2.0.21` in Gradle (matching Java target version), and register `GazeSystemOverlayPlugin` in `MainActivity.java` before `super.onCreate()`.
  - Added `js/nativeBridge.js`, **System-Wide Control (Android APK)** controls in the Tracking drawer (`#sysOverlayStatusVal`, `#chkSystemWideMode`, `#btnSysOverlayPerm`, `#btnSysAccessibility`), live reticle `onMove` forwarding + unconditional `onNodClick` coordinates in `js/dwellCursor.js`, offline caching in `sw.js`, and matching `EN / UK / RU` translations.

### `v1.6.3`
- **Pure Free Gaze Reticle & Pre-Nod Lock Click (`js/dwellCursor.js`, `styles.css`, `index.html`, `js/app.js`, `js/i18n.js`)**:
  - Removed the vector line/beam (`#gazeDwellRay`), removed all magnetic button snapping and sticky hover outlines, and removed the 1s dwell auto-click timer and UI slider.
  - Ultra-low-latency direct reticle tracking (`alpha` 0.72–0.96 with `1.4px` sub-pixel jitter guard) for zero trailing lag.
  - **Pre-Nod Position Lock**: tracks a rolling `200ms` pre-nod anchor; as soon as a downward nod begins (`>= 1.9°`), the reticle locks in place (amber ring) and clicks that exact spot when the nod crosses `4.4°` — never jumping downward off the target!

### `v1.6.2`
- **Real 5 FPS Tracking Bottleneck Fix (`js/tracker.js`, `js/dwellCursor.js`, `js/app.js`, `js/config.js`)**:
  - Removed `willReadFrequently: true` from the MediaPipe GPU `analysisCanvas` (which was forcing Chrome/Android software readback stalls on every frame) and moved `getImageData` to a separate lazy CPU canvas used only by offline Optical Flow fallback.
  - Added GPU direct fast-path passing video/canvas straight into `detectForVideo()` when `delegateUsed` includes `GPU` (skipping redundant frame copies).
  - Shared the single loaded MediaPipe `FaceLandmarker` instance between the main tracker and `GazeDwellCursor` (`attachSharedLandmarker`) so two WebGL models never fight on the main thread.
  - Replaced `setTimeout` detection scheduling with a `requestAnimationFrame`-aligned loop, throttled 3D side-panel WebGL renders (`face3d` / `eye3d`) to 30 Hz during playback, and tuned `analysisRes` to `160 / 192 / 256`.

### `v1.6.1`
- **GitHub Pages Cache-Busting & Auto-Activating Service Worker**:
  - Added `?v=1.6.1` query strings to `manifest.json`, `styles.css`, and `js/app.js` in `index.html` so static GitHub Pages (`cache-control: max-age=600`) immediately bypasses stale browser HTTP caches.
  - Enabled `self.skipWaiting()` in `sw.js` `install` so new Service Workers take over automatically instead of leaving installed PWAs stuck on old versions.

### `v1.6.0`
- **Major Feature Release — 60 FPS Tracking, Free Gaze Cursor with Head-Nod Click & Full-Screen Broadcast**:
  - **60 FPS Tracking (`js/config.js`, `js/app.js`, `js/dwellCursor.js`)**: eliminated duplicate MediaPipe detector contention when the front camera is active (`getExternalTracking`), lowered analysis resolutions and tightened loop cadence to `12–16ms` (~60 Hz target), and softened adaptive spike throttling.
  - **Full Downward Reach & Free Cursor (`js/dwellCursor.js`)**: fixed inverted pitch sign (`-pitch * 0.018` matching `tracker.js` where downward pitch is negative) and removed magnetic button snapping so the reticle moves freely all the way down to the bottom edge of the screen.
  - **Head-Nod Click Gesture**: nodding your head downward (`pitch` drop `>= 5.2°` below rolling baseline) triggers a click on the exact element beneath the crosshair (ring shows live nod progress, `NOD ✓` flash, `650ms` cooldown, `Esc` exits cleanly).
  - **Full-Screen Broadcast (`getDisplayMedia`)**: added **Screen / Весь екран** buttons on the Start Screen and topbar (`btnShareScreen`, `btnStartShareScreen`, `#screenShareEl`) to stream your entire screen live inside the studio with the gaze reticle working on top.

### `v1.5.4`
- **Reliable Clear Cache & Apply Update Fix (`js/pwa.js`, `sw.js`, `js/app.js`)**:
  - **Clear Cache & Reload**: now messages every active/waiting/controller Service Worker with `CLEAR_CACHE` (timeout-guarded), deletes all `caches` entries directly, unregisters **all** Service Worker registrations (`getRegistrations()`), and reloads with a fresh cache-busting `?_bust=` navigation (`location.replace`).
  - **Apply Update**: no longer hangs if `SKIP_WAITING` / `controllerchange` fails or if `waitingWorker` is redundant — adds a `1200ms` safety fallback that wipes stale caches/workers and performs a fresh reload.
  - **Check Updates & GitHub Pages**: now compares live `./version.json?_=` against `APP_CONFIG.version` even without `window.__APP_VERSION__` or when `swReg` is not yet registered, and surfaces the update banner whenever the server is ahead.
  - **Service Worker (`sw.js`)**: removed `./version.json` from precache, bypassed SW cache for `/version.json`, and fetches navigations with `{ cache: 'no-store' }`.
  - **UI polish (`js/app.js`)**: disables update/clear-cache buttons while running to prevent double clicks and strips temporary `?_bust=` from the URL on boot.

### `v1.5.3`
- **PWA Home-Screen Icon Fallbacks & Faster Update Detection**:
  - Added explicit PNG `<link rel="icon">` (`192x192`, `512x512`), `shortcut icon`, and `sizes="180x180"` `apple-touch-icon` references with relative `./` paths in `index.html`.
  - Updated `js/pwa.js` to register the Service Worker with `updateViaCache: 'none'`, automatically check for updates on launch, `online`, and `visibilitychange`, and verify `./version.json` with `cache: 'no-store'`.
  - Updated `server.js` to read `package.json` dynamically per request via `getAppVersion()` so `/version.json`, `/sw.js`, and `/` never serve a stale startup version.

### `v1.5.2`
- **Always-On Precision Reticle & Full-Reach Gaze Line**:
  - Extended the gaze vector line in `js/overlay.js` straight to the reticle edge (`endGap: 2px`, `startGap: 4px`) instead of stopping `15px` short.
  - Added a full-viewport SVG gaze beam (`#gazeDwellRay`) in `js/dwellCursor.js` connecting the eye origin straight to the crosshair reticle across the entire app.
  - Split **passive reticle + full line** (always visible during tracking with zero unwanted clicks) from **button-gated auto-click** (activates live front-camera clicking only when pressing **Gaze / Очі**, exits cleanly on `Esc`).

### `v1.5.1`
- **Live Front-Camera Gaze Dwell Cursor Fix**:
  - Decoupled `GazeDwellCursor` (`js/dwellCursor.js`) from the loaded video clip so it tracks **your real-time eyes** using an independent front-camera stream (`facingMode: 'user'`, mirrored X) and its own `AutoGazeTracker` + `requestAnimationFrame` loop.
  - Now works across **every screen of the app** (Start Screen, empty state, playback, drawers, modals), even when paused or when no video is loaded.
  - Reuses the app's live front-camera preview if already active (avoiding single-camera lock on Android) and cleanly stops camera tracks when disabled or pressing `Esc`.
  - Added `toastDwellCamErr` and updated `EN / UK / RU` hints (330 keys total).

### `v1.5.0`
- **Major Feature Release — Gaze Analytics & Hands-Free Control**:
  - **Scanpath / Trail (`js/analytics.js`, `js/overlay.js`)**: smooth fading gaze trail (`2.6s` rolling window) with automatic numbered fixation nodes (`1 → 2 → 3`), dashed saccade links, and quick **Trail** toggle.
  - **AOI Zones & Attention (`AoiManager`)**: draw rectangular Areas of Interest directly on the video via the **AOI** toolbar tool; live dwell `%`, glance count (`hits`), and seconds inside each zone (rendered on canvas & in the Tracking drawer), persisted in `localStorage`, and included in JSON export/import.
  - **Blink Rate & PERCLOS Fatigue Monitor (`FatigueMonitor`)**: live `blinks/min`, rolling 30s `PERCLOS %`, average fixation duration (`ms`), and `TIRED` / `DROWSY` alert pill when eyes stay closed too long.
  - **CSV Telemetry Export (`TelemetryCsvLogger`)**: records per-frame telemetry (`time_sec`, gaze `x/y/dx/dy`, `yaw/pitch/roll`, `ear`, `blink`, `fixation_state`, `aoi_label`, `blinks_per_min`, `perclos_pct`) and exports Excel-friendly UTF-8 BOM `.csv` files.
  - **Gaze Dwell Cursor (`js/dwellCursor.js`)**: hands-free reticle cursor mapped from smoothed gaze + head pose with magnetic button snapping, circular SVG dwell ring (`0.6s – 2.0s`), blink reset, click cooldown, and instant `Esc` exit.
  - **Service Worker**: caches `js/analytics.js` and `js/dwellCursor.js` for full offline PWA support.

### `v1.4.4`
- **Automated Android APK Build Pipeline (Capacitor 7 + GitHub Actions)**:
  - Added `capacitor.config.json` (`io.github.holyvibecoding.gazestudio`, HTTPS WebView scheme, `#050d14` background).
  - Added `scripts/prepare-android.mjs` to stage the clean static web app into `www/` with version stamping.
  - Added `scripts/configure-android.mjs` to inject camera/microphone permissions, sync Gradle `versionName`/`versionCode` from `package.json`, and apply launcher icons across mipmap densities.
  - Added `.github/workflows/build-android-apk.yml` (Node 20, Java 21, Capacitor 7) to build and upload `gaze-overlay-studio-v<version>-debug.apk` on push, tag, or manual dispatch.
  - Added `.gitignore` and `prepare:android` / `configure:android` npm scripts.

### `v1.4.3`
- **Cross-Platform Installable App (PWA)**:
  - Added an **Install App** button directly on the Start Screen (`btnInstallAppStart`), alongside the topbar and Settings drawer buttons, visible on every device until installed.
  - Triggers native 1-click installation whenever the browser supports `beforeinstallprompt`, and automatically opens an updated **cross-platform install guide modal** covering **Android (Chrome / Edge / Samsung)**, **iPhone / iPad (Safari)**, and **Desktop (Windows / macOS / Linux)** when native prompt is unavailable.
  - Added relative `manifest.json` launcher **app shortcuts** (`Record Camera`, `Demo Clip`, `Open Studio`) with `?mode=` launch handling in `js/app.js`.
  - Expanded `UK / RU / EN` localization parity to **296 keys**.

### `v1.4.2`
- **60 FPS Performance & Smooth Interpolation Fix**:
  - Removed the main-thread-blocking detection override inside `renderLoop` (which forced back-to-back MediaPipe calls and dropped FPS to ~5 on mid-range/CPU devices).
  - Decoupled adaptive detection strictly to `adaptiveIntervalMs` (skipping duplicate camera/video frames) and unlocked `minIntervalMs: 16ms` (true **60 Hz** on fast GPU delegates).
  - Optimized `PERF_PRESETS` analysis resolution (`224 / 256 / 288`) to match MediaPipe's native `256×256` input — cutting resize/upload overhead by ~55%.
  - Added zero-GC **60 FPS exponential display interpolation** inside `renderLoop` so gaze lines, reticles, eyelids, and face contours glide smoothly at 60 FPS between detections.
  - Replaced expensive CPU `ctx.shadowBlur` calls in `js/overlay.js` with fast translucent outer glow strokes.

### `v1.4.1`
- **Frame-Locked Sync & Zero-Lag Gaze Response**:
  - Fixed false-positive blink freeze during downward gaze (`isBlink` lowered from EAR `< 0.19` to `< 0.145`, brief `<= 3`-frame hold only for deep blinks `< 0.13`).
  - Re-tuned One-Euro filter `beta`/`minCutoff` for normalized iris deltas so gaze vectors stay rock-steady on fixation yet snap smoothly with zero lag during fast saccades.
  - Reduced micro-tremor threshold (`0.0045`) and cap (`0.42`) so intentional eye motion never stalls and then jumps.
  - Balanced vertical `irisOffset` sensitivity (`eyeW * 0.48`) and lowered vector visibility threshold (`1.5px`) so downward glances never disappear.
  - Added synchronous frame-locked detection right before drawing each new camera/video frame inside `renderLoop` and sped up 468-landmark smoothing ramp.

### `v1.4.0`
- **QA & Responsive Polish**:
  - Improved mobile (`390×844`) topbar and transport-bar wrapping with `safe-area-inset-*` padding and compact narrow-screen button sizing to avoid horizontal overflow.
  - Tuned tablet (`800×1200` / `1200×800`) and desktop (`1440×900+`) telemetry dock and 3D canvas heights.
  - Fixed **pinch-to-drag handoff** and added sub-pixel pinch guard (`> 1px`) in `attachOrbitControls2D` (`js/models3d.js`).
  - Guarded `setPointerCapture` on timeline scrubbing and canvas drag/tap handlers to prevent synthetic/touch `DOMException` errors.
  - Converted `E` / `T` / `D` keyboard shortcuts to physical `e.code` with modifier guards so shortcuts work on **UK / RU / EN** keyboard layouts.
  - Verified full 288-key i18n parity (0 missing, 0 empty, 0 placeholder mismatches) across `EN`, `UK`, and `RU`, plus 202/202 DOM IDs and zero ES module import/export mismatches across 16 JS files.
- **Release**: Bumped version to `1.4.0` (single source of truth in `package.json`), updated `README.md`, and packaged `gaze-overlay-studio-v1.4.0.tar.gz`.

### `v1.3.1`
- Split `js/app.js` into modular ES files: `ui.js`, `annotations.js`, `recording.js`, and `storage.js`.
- Added frame-gated 3D texture uploads (`rawFrameTime` / `cameraFrameSeq`) and `invalidateTexture()`.
- Added adaptive detection frequency (`low` / `balanced` / `high`) with `Adapt Hz` diagnostics readout.
- Added unified server-driven versioning & cache-busting (`package.json` → `server.js` → `index.html`, `sw.js`, `/version.json`).
- Added **PNG Snapshot** and **3D `.obj` mesh** exports (including quick `OBJ` button in the 3D Face header).

### `v1.3.0`
- Upgraded to local Three.js 468-vertex 3D Face mesh with canonical triangulation, UV video texture, `TEXTURE / CLAY / WIRE / POINTS` modes, Canvas 2D fallback, and Fullscreen toggle.
- Added landmark-anchored `P1..Pn` annotations, 3D raycasting measurements, `localStorage` + JSON export/import, and Gaze Heatmap layer.
- Added MediaRecorder WebM/MP4 codec negotiation, 720p/1080p resolution, front/rear camera toggle, Clean/Overlay/3D capture modes, safe-area support, and full PWA manifest/Service Worker.
- Routed harmless MediaPipe TFLite `INFO:` logs to `console.info`.

### `v1.2.0`
- Added expanded accent presets + custom HEX/RGB picker, per-element colors, overlay layer toggles, One-Euro/Kalman/EMA filters, 5-point calibration, EAR/blink telemetry, and Debug Console.

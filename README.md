# Gaze Overlay Studio `v2.0.0`

A clean, fast, zero-build web & WebView application for real-time dual-eye gaze and motion tracking, live telemetry, **468-vertex Three.js WebGL 3D Face & Eye Models**, interactive **landmark-anchored annotations**, **Gaze Heatmap**, **Scanpath / AOI / PERCLOS fatigue monitor**, **CSV / PNG / 3D `.obj` export**, and **in-browser video recording**.

Repository: [HolyVibeCoding/gaze-overlay-studio](https://github.com/HolyVibeCoding/gaze-overlay-studio)  
Website: [Click](https://holyvibecoding.github.io/gaze-overlay-studio/)

> **Disclaimer:** Gaze Overlay Studio produces **simulated or heuristic overlays** for tracking preview, editing, breakdown, and situational review. It is **not** a medical or forensic eye-tracker.

## Key Features (`v2.0.0`)

- **Clean WebView-First Architecture (Zero Build)**
  - Pure static ES modules in `js/`: `app.js`, `ui.js`, `tracker.js`, `overlay.js`, `models3d.js`, `telemetry.js`, `analytics.js`, `annotations.js`, `recording.js`, `exporter.js`, `storage.js`, `debugConsole.js`, `pwa.js`, `nativeBridge.js`, `config.js`, and `i18n.js`.
  - Runs live from GitHub Pages inside the **Capacitor 7 Android WebView** shell with minimal `GazeSystemOverlayPlugin.kt` (`clearWebCache()` only) so pushed updates appear automatically.
  - **Unified Versioning**: `package.json` is the single source of truth; `server.js`, `scripts/prepare-android.mjs`, `/version.json`, and `sw.js` stamp versions automatically.
- **Optimized Motion & Gaze Tracking (`js/tracker.js`, `js/app.js`)**
  - Dual-eye MediaPipe `FaceLandmarker` (GPU/WebGL preferred, CPU/WASM fallback) with offline SAD optical-flow fallback (lazily allocated only when needed).
  - Adaptive detection cadence scaling smoothly inside `low` / `balanced` / `high` preset bounds with live `Adapt Hz` diagnostics.
  - Cleanly pauses `requestAnimationFrame` render and detection loops when hidden (0% background CPU/battery) and skips empty AOI array allocations every frame.
  - Selectable One-Euro / Kalman / EMA smoothing, micro-tremor suppression, drift compensation, radial deadzone, H/V gain, and 1-tap / 5-point calibration.
- **3D Face & Eye Models, Analytics & Exports**
  - Local vendored **Three.js** (`js/vendor/`, zero CDN dependency) with 468-vertex UV-textured face mesh, `TEXTURE / CLAY / WIRE / POINTS` modes, Canvas 2D fallback, and 3D `.obj` export.
  - Scanpath trail, AOI zones, blink rate / PERCLOS fatigue monitor, CSV telemetry logger, landmark-anchored `P1..Pn` annotations, and Gaze Heatmap.
  - Full **UK / RU / EN** localization parity with layout-independent keyboard shortcuts (`Space`, `←`/`→`, `E`, `T`, `D`, `Esc`).

## Running Locally

```bash
npm install
npm start
```

Opens on `http://localhost:3000`.

## Verification

```bash
npm run build   # Syntax check across server.js and all js/*.js modules
npm run lint    # Same syntax validation suite
```

## Android APK (Minimal Capacitor 7 WebView Shell)

The APK loads `https://holyvibecoding.github.io/gaze-overlay-studio/` inside Capacitor 7 WebView:
- Web/JS/UI updates pushed to `main` update the **already-installed APK automatically** (no rebuild needed).
- `android-native/GazeSystemOverlayPlugin.kt` keeps only `clearWebCache()` so **Clear Cache & Reload** flushes Android WebView's disk cache.
- No Accessibility Service, no `SYSTEM_ALERT_WINDOW`, and no camera Foreground Service permissions.
- `.github/workflows/build-android-apk.yml` rebuilds the APK only when native Android files change or when run manually via **Actions → Build Android APK → Run workflow**.

## Changelog

### `v2.0.0`
- **Complete Cleanup — Removed System Overlay & Eye-Control Reticle**:
  - Removed the entire system-wide Android overlay stack (`GazeOverlayRenderer.kt`, `GazeForegroundService.kt`, `GazeAccessibilityService.kt`, `gaze_accessibility_service.xml`, extra permissions, and `MainActivity.java` timer patch).
  - Removed the entire free-moving eye-control reticle (`js/dwellCursor.js`, `#btnDwellQuick`, the **Gaze Reticle** panel, `.gaze-dwell-*` / `.gaze-cal-*` styles, and all dead `dwell*` / `sysWide*` / `pwaInstall*` keys across `EN / UK / RU`).
  - Slimmed `GazeSystemOverlayPlugin.kt` and `js/nativeBridge.js` down to `clearWebCache()` only.
  - Removed `dwellCursor`-only hooks from `js/tracker.js` and made `grayBuf` lazily allocated only for offline optical-flow fallback.
- **WebView Performance Optimizations**:
  - Cleanly pauses both `renderLoop` and `scheduleDetectionLoop` in `js/app.js` when `document.hidden` is true (and not recording), resuming on `visibilitychange`.
  - Avoids per-frame `aoiManager.getStats()` allocations when no AOI zones are defined.

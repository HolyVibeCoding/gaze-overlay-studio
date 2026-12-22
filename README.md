# Gaze Overlay Studio `v1.3.0`

A tactical, minimalist, zero-build web application for dual-eye gaze analysis, live telemetry visualization, **realistic image-textured 3D Face & Eye Models**, interactive **face point & line annotations**, live **Debug Console**, and one-tap **in-browser video recording (Camera & Canvas)**. Designed purely from static files for **GitHub Pages**, desktop browsers, phones, and Android tablets (Samsung Galaxy Tab A9 / A9+), with an optional local Python server (`server.py`).

Repository: [HolyVibeCoding/gaze-overlay-studio](https://github.com/HolyVibeCoding/gaze-overlay-studio)

> **Disclaimer:** Gaze Overlay Studio produces **simulated or heuristic overlays** for editing, breakdown, and situational review. It is **not** a calibrated eye-tracker or forensic instrument.

## Key Features (`v1.3.0`)

- **Expanded Customization & Accent Colors**
  - 8 tactical presets (**Cyan**, **Ice Blue**, **Police Blue**, **Emerald**, **Amber Alert**, **Violet**, **Ruby**, **Critical Red**) plus a **custom HEX / RGB color picker**.
  - Independent controls for **Line Thickness**, **Point Size**, **Overlay Opacity**, **Vector Glow**, and **Reticle Scale**.
  - Separate per-element color pickers for **Left Eye**, **Right Eye**, **Landmarks**, and **Gaze Vector**.
  - Full `localStorage` persistence (`settings:v4` with automatic migration from v1–v3) and one-click **Reset Settings to Defaults**.
- **Higher Tracking Precision & Telemetry**
  - Dual-eye MediaPipe `FaceLandmarker` (GPU/WebGL preferred, CPU/WASM fallback) with offline **Optical-Flow + Pupil** fallback (template preserved during blinks/occlusion).
  - Selectable smoothing filters: **One-Euro (Adaptive)**, **Kalman (Adaptive)**, and **EMA**.
  - **Micro-Tremor** suppression, **Head-Drift** recentering compensation, soft radial **Deadzone**, and independent **H / V Gain**.
  - Both **1-tap Center Calibration** and **5-Point Calibration** with persistent offsets & axis scaling.
  - Live telemetry badges for **Confidence**, **Fixation Stability / State** (`FIXATED`, `SACCADE`, `BLINK`), **FPS**, and **Latency (ms)**.
- **Overlay Layer Toggles**
  - Independently toggle **Face Contour / Mesh**, **Anchor Landmarks**, **Eyelid & Pupil Contours**, **Interpupillary Axis**, **Gaze Direction Vector**, **Reticles**, and **Angle/Distance Badge**.
- **Separate Interactive 3D Models (Zero-Dependency)**
  - **3D Face Pose** wireframe head rotating by live **yaw / pitch / roll** with eye markers and gaze vector ray.
  - **3D Eye Model** sphere with iris/pupil motion, gaze ray, subtle pupil dilation, and live **EAR / blink** eyelid response.
  - Both support mouse/touch **orbit**, **zoom** (wheel/pinch), and **Reset View** — pure Canvas 2D software projection so GitHub Pages and mobile WebViews never fail.
- **Live Calculation & Debug Console**
  - Collapsible real-time log showing XYZ coordinates, yaw/pitch/roll angles, EAR/eye openness, blink/fixation state, deltas, confidence, stability, latency, and errors.
  - Includes **Pause / Resume**, **Clear**, **Copy**, **Export JSON**, and **Export TXT**.
- **Instant Record → Auto-Load Workflow**
  - Record via `MediaRecorder` from **Canvas + Overlays** or **Live Camera (Front)** with codec selection matching audio presence and safe camera-track cleanup on errors.
  - **Auto-load recorded clip** (ON by default) immediately loads finished captures into the tracking timeline alongside a clean Save/Download modal.
- **Full `UK / RU / EN` Localization** — Live switcher backed by a centralized dictionary with exact key parity across all three languages.

## GitHub Pages Deployment

1. Push this repository to [HolyVibeCoding/gaze-overlay-studio](https://github.com/HolyVibeCoding/gaze-overlay-studio).
2. Under **Settings → Pages**, deploy from your default branch root (`/`).
3. No build step required (`.nojekyll` is included).

## Local Hosting (Termux / Desktop)

```bash
python3 server.py 8080
```

Includes proper MIME types, LAN URL readout, and HTTP Range (`206 Partial Content`) support for smooth MP4/WebM seeking.

> **Offline Note:** Manual mode, Keyframes mode, playback, telemetry dock, 3D Face/Eye models, Debug Console, Optical-Flow + Pupil fallback, and MediaRecorder work 100% offline. MediaPipe WASM/model assets load on demand when online.

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `Space` | Play / Pause |
| `←` / `→` | Step previous / next frame |
| `E` / `T` | Tap target: **Eye** / **Target** |
| `D` | Toggle **Settings** drawer |
| `Esc` | Close modal or drawer |

## Changelog

### `v1.3.0`
- **Realistic Image-Textured 3D Face & Eye Models (`js/models3d.js`)**:
  - **3D Face Pose** now projects the **real video frame face crop** onto a sculpted UV-mapped 3D relief mesh (forehead, brow, recessed eye sockets, protruding nose bridge/tip, cheeks, lips, chin) with Lambertian depth shading, optional wireframe **Mesh** toggle, live yaw/pitch/roll rotation, gaze ray, and projected custom user points & lines.
  - **3D Eye Model** now maps the **real tracked eye crop** onto the curved 3D eyeball sphere with shaded sclera, subtle micro-veins, limbal ring, dilating pupil, dual glossy corneal catchlights, blinking curved eyelids driven by `EAR`, and 3D gaze vector ray.
- **Custom Face Points & Measurement Lines (`js/overlay.js`, `js/app.js`)**:
  - Added **Point** (`Точка`) and **Line** (`Лінія`) tools right in the transport bar with drag-to-move, snap-to-point line connections, pixel length & angle badges, **Undo** (`↩`), and **Clear** (`✕`).
  - Annotations render on the main video overlay, burn into exported videos, and project onto the 3D Face model.
- **Prominent In-Browser Video Recording**:
  - Added one-tap **Record Camera** (`Запис з камери`) buttons directly on the Start Screen and Empty Stage card.
  - Kept the **Record / Запис** text label visible in the topbar on all tablet/mobile screen sizes.
  - Enabled full-stage live front-camera preview during webcam recording with pulsing `REC` timer, instant auto-load into the tracker, and Save/Download modal.
- **Cache-Busting & Tablet Fixes**:
  - Added `?v=1.3.0` cache-busting query strings to `styles.css`, `js/app.js`, and all ES module imports plus `no-cache` meta tags to prevent GitHub Pages stale-cache UI bugs on Android Chrome / Samsung Tab A9.
  - Fixed undefined `--border` CSS variable and improved tablet responsive wrapping for topbar, telemetry headers, and touch controls.

### `v1.2.0`
- Fixed camera track leak when `MediaRecorder` fails to start; matched video-only vs audio codecs in `exporter.js`.
- Prevented `OpticalFlowEyeTracker` from overwriting the eye template during blinks/occlusion.
- Fixed stale reticles across seeks, premature `needsFrameSync = false` before `readyState >= 2`, missing `hasLeft || hasRight` guard, chart scrub `padR` mismatch, unused `COLOR_H`, and `localStorage` thrashing on slider drags.
- Added expanded accent presets + custom HEX/RGB picker, per-element colors, line thickness/point size/opacity controls, and overlay layer toggles.
- Added One-Euro / Kalman / EMA filter selector, micro-tremor & head-drift compensation, 5-point calibration, EAR/blink & fixation stability telemetry.
- Added zero-dependency interactive **3D Face Pose** and **3D Eye Model** panels (`js/models3d.js`).
- Added collapsible live **Debug Console** (`js/debugConsole.js`) with Pause/Resume, Clear, Copy, JSON/TXT export.
- Updated all repository links to `https://github.com/HolyVibeCoding/gaze-overlay-studio` (`target="_blank" rel="noopener noreferrer"`).

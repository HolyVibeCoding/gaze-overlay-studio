// Gaze Reticle + Full-Reach Vector Line + Free Live Gaze Cursor with Head-Nod Click (v1.6.0).
// - Reticle & full vector line are ALWAYS visible during tracking (passive mode, zero unwanted clicks).
// - Live front-camera Gaze Cursor activates ONLY when clicking the Gaze button (exits cleanly on Esc):
//   * Free movement across the full screen (no magnetic snapping to buttons).
//   * Corrected pitch sign (-pitch matches tracker.js estimateHeadPose where down = negative),
//     so looking down travels smoothly all the way to the bottom edge of the screen.
//   * Reuses main camera tracking when already live (avoids dual MediaPipe 5 FPS slowdown).
//   * Downward head-nod gesture clicks the exact element beneath the crosshair.

import { AutoGazeTracker } from './tracker.js';

const CLICKABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'select:not([disabled])',
  'input:not([disabled])',
  'label.file-btn',
  'label.ctrl-switch',
  '[role="tab"]',
  '[role="button"]',
].join(',');

const RING_CIRCUMFERENCE = 2 * Math.PI * 20;
const NOD_DROP_THRESHOLD_DEG = 5.2;
const NOD_RESET_THRESHOLD_DEG = 2.6;

export class GazeDwellCursor {
  constructor({
    onStateChange = () => {},
    onError = () => {},
    onNodClick = () => {},
    getExternalVideo = () => null,
    getExternalTracking = () => null,
    mirrorX = true,
  } = {}) {
    this.onStateChange = onStateChange;
    this.onError = onError;
    this.onNodClick = onNodClick;
    this.getExternalVideo = getExternalVideo;
    this.getExternalTracking = getExternalTracking;
    this.mirrorX = mirrorX;

    this.enabled = false;
    this.starting = false;
    this.passiveVisible = false;
    this.dwellMs = 1000;
    this.cooldownMs = 650;

    this.originX = window.innerWidth * 0.5;
    this.originY = window.innerHeight * 0.5;
    this.x = window.innerWidth * 0.5;
    this.y = window.innerHeight * 0.5;
    this.targetX = this.x;
    this.targetY = this.y;

    this.hoverEl = null;
    this.cooldownUntilMs = 0;
    this.flashUntilMs = 0;
    this.nodLabelUntilMs = 0;

    // Head-nod gesture state (pitch decreases when nodding down in tracker.js estimateHeadPose)
    this.baselinePitch = null;
    this.nodArmed = true;
    this.nodProgress = 0;

    // Independent live front-camera tracking state (used only when main front camera isn't active)
    this.stream = null;
    this.ownsStream = false;
    this.videoEl = null;
    this.tracker = new AutoGazeTracker();
    this.lastTracking = null;
    this.lastDetectTs = 0;
    this.rafId = 0;
    this.lastFrameTs = 0;
    this.statusText = '';

    this.rayEl = this._createRayDOM();
    this.rayHaloLine = this.rayEl.querySelector('.gaze-ray-halo');
    this.rayMainLine = this.rayEl.querySelector('.gaze-ray-main');
    this.rayOriginDot = this.rayEl.querySelector('.gaze-ray-origin');

    this.el = this._createCursorDOM();
    this.ringEl = this.el.querySelector('.gaze-dwell-ring');
    this.labelEl = this.el.querySelector('.gaze-dwell-label');
  }

  _createRayDOM() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'gazeDwellRay';
    svg.setAttribute('class', 'gaze-dwell-ray');
    svg.setAttribute('aria-hidden', 'true');
    svg.hidden = true;
    svg.innerHTML = `
      <defs>
        <linearGradient id="gazeRayGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.95" />
          <stop offset="65%" stop-color="#e6f6fa" stop-opacity="0.92" />
          <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.98" />
        </linearGradient>
      </defs>
      <line class="gaze-ray-halo" x1="0" y1="0" x2="0" y2="0" stroke="rgba(5,13,20,0.58)" stroke-width="4" stroke-linecap="round" />
      <line class="gaze-ray-main" x1="0" y1="0" x2="0" y2="0" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" />
      <circle class="gaze-ray-origin" cx="0" cy="0" r="3.5" fill="var(--accent)" stroke="#e6f6fa" stroke-width="1.2" />
    `;
    document.body.appendChild(svg);
    return svg;
  }

  _createCursorDOM() {
    const root = document.createElement('div');
    root.id = 'gazeDwellCursor';
    root.className = 'gaze-dwell-cursor';
    root.setAttribute('aria-hidden', 'true');
    root.hidden = true;
    root.innerHTML = `
      <svg viewBox="0 0 48 48" fill="none">
        <circle cx="24" cy="24" r="20" stroke="rgba(5,13,20,0.78)" stroke-width="4.5" />
        <circle cx="24" cy="24" r="20" stroke="rgba(148,200,224,0.34)" stroke-width="1.8" />
        <circle class="gaze-dwell-ring" cx="24" cy="24" r="20"
          stroke="var(--accent)" stroke-width="2.8"
          stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}"
          stroke-dashoffset="${RING_CIRCUMFERENCE.toFixed(2)}"
          transform="rotate(-90 24 24)" />
        <path d="M24 10v7M24 31v7M10 24h7M31 24h7" stroke="#e6f6fa" stroke-width="1.6" />
        <circle cx="24" cy="24" r="2.4" fill="var(--accent)" />
      </svg>
      <span class="gaze-dwell-label" hidden></span>
    `;
    document.body.appendChild(root);
    return root;
  }

  _ensureVideoEl() {
    if (this.videoEl) return this.videoEl;
    const v = document.createElement('video');
    v.autoplay = true;
    v.muted = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:-10px;top:-10px;';
    document.body.appendChild(v);
    this.videoEl = v;
    return v;
  }

  _updateRay(ox, oy, tx, ty, visible) {
    if (!this.rayEl) return;
    if (!visible) {
      this.rayEl.hidden = true;
      return;
    }
    this.rayEl.hidden = false;
    const dist = Math.hypot(tx - ox, ty - oy);
    const hideLine = dist < 2;
    this.rayHaloLine.setAttribute('x1', ox.toFixed(1));
    this.rayHaloLine.setAttribute('y1', oy.toFixed(1));
    this.rayHaloLine.setAttribute('x2', hideLine ? ox.toFixed(1) : tx.toFixed(1));
    this.rayHaloLine.setAttribute('y2', hideLine ? oy.toFixed(1) : ty.toFixed(1));
    this.rayMainLine.setAttribute('x1', ox.toFixed(1));
    this.rayMainLine.setAttribute('y1', oy.toFixed(1));
    this.rayMainLine.setAttribute('x2', hideLine ? ox.toFixed(1) : tx.toFixed(1));
    this.rayMainLine.setAttribute('y2', hideLine ? oy.toFixed(1) : ty.toFixed(1));
    this.rayOriginDot.setAttribute('cx', ox.toFixed(1));
    this.rayOriginDot.setAttribute('cy', oy.toFixed(1));
  }

  // Always-on passive reticle + full vector line following active video/demo/camera tracking
  updatePassive(eyePt, targetPt, show = true) {
    if (this.enabled) return;
    if (!show || !targetPt || !Number.isFinite(targetPt.x) || !Number.isFinite(targetPt.y)) {
      this.passiveVisible = false;
      this.el.hidden = true;
      this._updateRay(0, 0, 0, 0, false);
      return;
    }

    this.passiveVisible = true;
    this.el.hidden = false;
    this.el.classList.add('is-passive');
    this.el.classList.remove('is-flash');
    this._clearHover();

    const ox = eyePt && Number.isFinite(eyePt.x) ? eyePt.x : targetPt.x;
    const oy = eyePt && Number.isFinite(eyePt.y) ? eyePt.y : targetPt.y;
    this.originX = ox;
    this.originY = oy;
    this.x = targetPt.x;
    this.y = targetPt.y;

    this.el.style.transform = `translate3d(${Math.round(this.x)}px, ${Math.round(this.y)}px, 0)`;
    this._updateRay(ox, oy, this.x, this.y, Boolean(eyePt));
  }

  hidePassive() {
    if (this.enabled) return;
    this.passiveVisible = false;
    this.el.hidden = true;
    this._updateRay(0, 0, 0, 0, false);
  }

  setDwellMs(ms) {
    const v = Number(ms);
    if (Number.isFinite(v)) {
      this.dwellMs = Math.max(400, Math.min(3000, Math.round(v)));
    }
  }

  isEnabled() {
    return this.enabled;
  }

  async enable() {
    if (this.enabled || this.starting) return true;
    this.starting = true;
    this.enabled = true;
    this.statusText = 'CAM…';
    this.lastTracking = null;
    this.baselinePitch = null;
    this.nodArmed = true;
    this.nodProgress = 0;
    this.originX = window.innerWidth * 0.5;
    this.originY = window.innerHeight * 0.5;
    this.x = this.originX;
    this.y = this.originY;
    this.el.classList.remove('is-passive');
    this.el.hidden = false;
    this.cooldownUntilMs = performance.now() + 700;
    this._clearHover();
    if (this.labelEl) {
      this.labelEl.textContent = this.statusText;
      this.labelEl.hidden = false;
    }
    this.onStateChange(true);
    this._startLoop();

    try {
      const extVideo = this.getExternalVideo();
      if (extVideo && extVideo.readyState >= 2) {
        this.ownsStream = false;
        this.stream = null;
        this.statusText = '';
        this.starting = false;
        return true;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('CAMERA_UNAVAILABLE');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 60, min: 30 },
        },
        audio: false,
      });
      if (!this.enabled) {
        stream.getTracks().forEach((t) => t.stop());
        this.starting = false;
        return false;
      }
      const v = this._ensureVideoEl();
      v.srcObject = stream;
      await v.play().catch(() => {});
      this.stream = stream;
      this.ownsStream = true;

      this.statusText = 'LIVE';
      this.tracker.reset();
      await this.tracker.ensureLoaded(() => {});
      if (!this.enabled) {
        this.starting = false;
        return false;
      }
      this.statusText = '';
      this.starting = false;
      return true;
    } catch (err) {
      this.starting = false;
      this.disable();
      this.onError(err?.message || String(err));
      return false;
    }
  }

  disable() {
    const wasOn = this.enabled || this.starting;
    this.enabled = false;
    this.starting = false;
    this.statusText = '';
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.ownsStream && this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
    }
    this.stream = null;
    this.ownsStream = false;
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    this.lastTracking = null;
    this.baselinePitch = null;
    this.nodArmed = true;
    this.nodProgress = 0;
    this.el.classList.add('is-passive');
    this.el.hidden = true;
    this._updateRay(0, 0, 0, 0, false);
    this._clearHover();
    if (wasOn) this.onStateChange(false);
  }

  async toggle() {
    if (this.enabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  _startLoop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.lastFrameTs = performance.now();
    const tick = (nowMs) => {
      if (!this.enabled) {
        this.rafId = 0;
        return;
      }
      const dtSec = Math.min(0.1, Math.max(0.004, (nowMs - this.lastFrameTs) / 1000));
      this.lastFrameTs = nowMs;

      // Reuse main front-camera tracking whenever active so we never run two competing MediaPipe detectors
      const extTracking = this.getExternalTracking();
      if (extTracking) {
        this.lastTracking = extTracking;
      } else if (nowMs - this.lastDetectTs >= 14 && !this.tracker.isDetecting) {
        const ext = this.getExternalVideo();
        const source = ext && ext.readyState >= 2 ? ext : this.videoEl;
        if (source && source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0) {
          this.lastDetectTs = nowMs;
          const res = this.tracker.detect(source, source.videoWidth, source.videoHeight, {
            analysisRes: 192,
          });
          if (res) {
            this.lastTracking = res;
          }
        }
      }

      this._updateCursor(nowMs, dtSec);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _clearHover() {
    if (this.hoverEl) {
      this.hoverEl.classList.remove('gaze-dwell-hover');
      this.hoverEl = null;
    }
    if (this.ringEl) {
      this.ringEl.style.strokeDashoffset = RING_CIRCUMFERENCE.toFixed(2);
    }
    if (this.labelEl && !this.statusText && performance.now() >= this.nodLabelUntilMs) {
      this.labelEl.hidden = true;
    }
  }

  _findDirectTarget(px, py) {
    const direct = document.elementFromPoint(px, py);
    if (!direct || direct === this.el || this.el.contains(direct)) return null;
    const match = direct.closest?.(CLICKABLE_SELECTOR);
    if (!match || match === this.el || this.el.contains(match)) return null;
    if (match.hidden || match.disabled) return null;
    const style = getComputedStyle(match);
    if (style.visibility === 'hidden' || style.pointerEvents === 'none' || Number(style.opacity) === 0) return null;
    return match;
  }

  _updateCursor(nowMs, dtSec) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!vw || !vh) return;

    const tracking = this.lastTracking;
    let nx = 0.5;
    let ny = 0.5;
    let ox = vw * 0.5;
    let oy = vh * 0.5;

    const hasPitch = tracking && Number.isFinite(tracking.pose?.pitch);
    const pitch = hasPitch ? tracking.pose.pitch : 0;
    const yaw = tracking && Number.isFinite(tracking.pose?.yaw) ? tracking.pose.yaw : 0;

    if (tracking) {
      const dir = this.mirrorX ? -1 : 1;

      // Full-reach projection: combine iris offset AND head pose with CORRECT pitch sign
      // (in tracker.js estimateHeadPose, looking/nodding DOWN produces NEGATIVE pitch).
      const dyVal = Number.isFinite(tracking.dy) ? tracking.dy : 0;
      const dxVal = Number.isFinite(tracking.dx) ? tracking.dx : 0;

      nx = 0.5 + dir * (dxVal * 2.5 + yaw * 0.015);
      ny = 0.5 + dyVal * 3.0 - pitch * 0.018;

      if (tracking.eye && Number.isFinite(tracking.eye.x) && Number.isFinite(tracking.eye.y)) {
        ox = (this.mirrorX ? 1 - tracking.eye.x : tracking.eye.x) * vw;
        oy = tracking.eye.y * vh;
      }
    }

    nx = Math.max(0.015, Math.min(0.985, nx));
    ny = Math.max(0.015, Math.min(0.985, ny));

    // Free eye-following cursor — NO magnetic snapping to buttons!
    this.targetX = nx * vw;
    this.targetY = ny * vh;

    const alpha = Math.min(1, 1 - Math.exp(-22 * Math.max(0.004, Math.min(0.1, dtSec))));
    this.x += (this.targetX - this.x) * alpha;
    this.y += (this.targetY - this.y) * alpha;
    this.originX += (ox - this.originX) * alpha;
    this.originY += (oy - this.originY) * alpha;

    this.el.style.transform = `translate3d(${Math.round(this.x)}px, ${Math.round(this.y)}px, 0)`;
    this.el.classList.toggle('is-flash', nowMs < this.flashUntilMs);
    this._updateRay(this.originX, this.originY, this.x, this.y, Boolean(tracking));

    if (this.statusText && this.labelEl) {
      this.labelEl.textContent = this.statusText;
      this.labelEl.hidden = false;
      return;
    }

    // Subtle visual outline only when directly over a clickable element (still free movement)
    const directEl = tracking ? this._findDirectTarget(this.x, this.y) : null;
    if (directEl !== this.hoverEl) {
      if (this.hoverEl) this.hoverEl.classList.remove('gaze-dwell-hover');
      this.hoverEl = directEl;
      if (this.hoverEl) this.hoverEl.classList.add('gaze-dwell-hover');
    }

    // Head-nod gesture click: downward nod lowers pitch sharply below slow rolling baseline
    const isBlink = Boolean(tracking?.isBlink);
    if (hasPitch && !isBlink) {
      if (this.baselinePitch === null) {
        this.baselinePitch = pitch;
      } else {
        const drop = this.baselinePitch - pitch;
        if (drop < NOD_RESET_THRESHOLD_DEG) {
          this.nodArmed = true;
          this.baselinePitch += (pitch - this.baselinePitch) * Math.min(1, dtSec * 1.4);
        }
        this.nodProgress = Math.max(0, Math.min(1, drop / NOD_DROP_THRESHOLD_DEG));

        if (this.nodArmed && drop >= NOD_DROP_THRESHOLD_DEG && nowMs >= this.cooldownUntilMs) {
          this.nodArmed = false;
          this.cooldownUntilMs = nowMs + this.cooldownMs;
          this.flashUntilMs = nowMs + 260;
          this.nodLabelUntilMs = nowMs + 420;
          if (this.labelEl) {
            this.labelEl.textContent = 'NOD ✓';
            this.labelEl.hidden = false;
          }
          const targetEl = this._findDirectTarget(this.x, this.y);
          if (targetEl) {
            try {
              targetEl.click();
              this.onNodClick(targetEl);
            } catch {
              // ignore detached element errors
            }
          }
        }
      }
    } else {
      this.nodProgress = 0;
    }

    if (this.ringEl) {
      const offset = RING_CIRCUMFERENCE * (1 - this.nodProgress);
      this.ringEl.style.strokeDashoffset = offset.toFixed(2);
    }

    if (this.labelEl && nowMs >= this.nodLabelUntilMs) {
      const labelText = this.hoverEl
        ? (this.hoverEl.getAttribute('aria-label') || this.hoverEl.textContent || '').trim().slice(0, 22)
        : '';
      if (labelText) {
        this.labelEl.textContent = labelText;
        this.labelEl.hidden = false;
      } else {
        this.labelEl.hidden = true;
      }
    }
  }
}

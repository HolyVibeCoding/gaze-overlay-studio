// Precision Free-Moving Gaze Reticle with Pre-Nod Lock Click (v1.6.3).
// - PURE crosshair reticle only (no vector line/beam).
// - ZERO magnetic button snapping and ZERO hover sticking.
// - ZERO dwell auto-click timer (no accidental 1s clicks).
// - Ultra-low-latency direct tracking with tiny sub-pixel jitter guard.
// - Smart Pre-Nod Lock: as soon as you start nodding down, the reticle FREEZES at
//   the spot you were looking ~220ms earlier so nodding clicks THAT exact point
//   instead of jumping downward off your target!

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
const NOD_LOCK_THRESHOLD_DEG = 1.9;
const NOD_CLICK_THRESHOLD_DEG = 4.4;
const NOD_RELEASE_THRESHOLD_DEG = 1.6;
const HISTORY_WINDOW_MS = 320;
const PRE_NOD_LOOKBACK_MS = 200;

export class GazeDwellCursor {
  constructor({
    onStateChange = () => {},
    onError = () => {},
    onNodClick = () => {},
    getExternalVideo = () => null,
    getExternalTracking = () => null,
    getSharedLandmarker = () => null,
    mirrorX = true,
  } = {}) {
    this.onStateChange = onStateChange;
    this.onError = onError;
    this.onNodClick = onNodClick;
    this.getExternalVideo = getExternalVideo;
    this.getExternalTracking = getExternalTracking;
    this.getSharedLandmarker = getSharedLandmarker;
    this.mirrorX = mirrorX;

    this.enabled = false;
    this.starting = false;
    this.passiveVisible = false;
    this.cooldownMs = 600;

    this.x = window.innerWidth * 0.5;
    this.y = window.innerHeight * 0.5;

    this.cooldownUntilMs = 0;
    this.flashUntilMs = 0;
    this.nodLabelUntilMs = 0;

    // Pre-nod lock gesture state (pitch decreases when nodding DOWN in tracker.js)
    this.baselinePitch = null;
    this.nodArmed = true;
    this.nodLocked = false;
    this.lockedX = this.x;
    this.lockedY = this.y;
    this.nodProgress = 0;
    this.poseHistory = []; // rolling { t, x, y, pitch }

    // Single camera/tracking source
    this.stream = null;
    this.ownsStream = false;
    this.videoEl = null;
    this.tracker = new AutoGazeTracker();
    this.lastTracking = null;
    this.lastDetectTs = 0;
    this.rafId = 0;
    this.lastFrameTs = 0;
    this.statusText = '';

    // Remove any legacy ray element if somehow present
    const legacyRay = document.getElementById('gazeDwellRay');
    if (legacyRay) legacyRay.remove();

    this.el = this._createCursorDOM();
    this.ringEl = this.el.querySelector('.gaze-dwell-ring');
    this.labelEl = this.el.querySelector('.gaze-dwell-label');
  }

  _createCursorDOM() {
    const root = document.createElement('div');
    root.id = 'gazeDwellCursor';
    root.className = 'gaze-dwell-cursor';
    root.setAttribute('aria-hidden', 'true');
    root.hidden = true;
    root.innerHTML = `
      <svg viewBox="0 0 48 48" fill="none">
        <circle cx="24" cy="24" r="20" stroke="rgba(5,13,20,0.82)" stroke-width="4" />
        <circle cx="24" cy="24" r="20" stroke="rgba(148,200,224,0.38)" stroke-width="1.5" />
        <circle class="gaze-dwell-ring" cx="24" cy="24" r="20"
          stroke="var(--accent)" stroke-width="2.8"
          stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}"
          stroke-dashoffset="${RING_CIRCUMFERENCE.toFixed(2)}"
          transform="rotate(-90 24 24)" />
        <path d="M24 8v9M24 31v9M8 24h9M31 24h9" stroke="#e6f6fa" stroke-width="1.7" />
        <circle cx="24" cy="24" r="2.2" fill="var(--accent)" />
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

  // Passive reticle ONLY (no vector beam, no clicking, zero snapping)
  updatePassive(_eyePt, targetPt, show = true) {
    if (this.enabled) return;
    if (!show || !targetPt || !Number.isFinite(targetPt.x) || !Number.isFinite(targetPt.y)) {
      this.passiveVisible = false;
      this.el.hidden = true;
      return;
    }

    this.passiveVisible = true;
    this.el.hidden = false;
    this.el.classList.add('is-passive');
    this.el.classList.remove('is-flash');
    this.x = targetPt.x;
    this.y = targetPt.y;
    this.el.style.transform = `translate3d(${this.x.toFixed(1)}px, ${this.y.toFixed(1)}px, 0)`;
    if (this.ringEl) {
      this.ringEl.style.strokeDashoffset = RING_CIRCUMFERENCE.toFixed(2);
    }
    if (this.labelEl) this.labelEl.hidden = true;
  }

  hidePassive() {
    if (this.enabled) return;
    this.passiveVisible = false;
    this.el.hidden = true;
  }

  setDwellMs() {
    // Dwell auto-click removed in v1.6.3 (kept as no-op for compatibility)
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
    this.nodLocked = false;
    this.nodProgress = 0;
    this.poseHistory = [];
    this.x = window.innerWidth * 0.5;
    this.y = window.innerHeight * 0.5;
    this.lockedX = this.x;
    this.lockedY = this.y;
    this.el.classList.remove('is-passive');
    this.el.hidden = false;
    this.cooldownUntilMs = performance.now() + 500;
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
      const shared = this.getSharedLandmarker();
      if (shared?.landmarker) {
        this.tracker.attachSharedLandmarker(shared.landmarker, shared.delegateUsed || 'GPU (Shared)');
      } else {
        await this.tracker.ensureLoaded(() => {});
      }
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
    this.nodLocked = false;
    this.nodProgress = 0;
    this.poseHistory = [];
    this.el.classList.add('is-passive');
    this.el.hidden = true;
    if (this.ringEl) {
      this.ringEl.style.strokeDashoffset = RING_CIRCUMFERENCE.toFixed(2);
    }
    if (this.labelEl) this.labelEl.hidden = true;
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

      const extTracking = this.getExternalTracking();
      if (extTracking) {
        this.lastTracking = extTracking;
      } else if (nowMs - this.lastDetectTs >= 12 && !this.tracker.isDetecting) {
        const ext = this.getExternalVideo();
        const source = ext && ext.readyState >= 2 ? ext : this.videoEl;
        if (source && source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0) {
          this.lastDetectTs = nowMs;
          const res = this.tracker.detect(source, source.videoWidth, source.videoHeight, {
            analysisRes: 160,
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

  _findDirectTarget(px, py) {
    const direct = document.elementFromPoint(px, py);
    if (!direct || direct === this.el || this.el.contains(direct)) return null;
    return direct.closest?.(CLICKABLE_SELECTOR) || direct;
  }

  _getPreNodAnchor(nowMs) {
    const targetTs = nowMs - PRE_NOD_LOOKBACK_MS;
    for (let i = this.poseHistory.length - 1; i >= 0; i--) {
      if (this.poseHistory[i].t <= targetTs) {
        return this.poseHistory[i];
      }
    }
    return this.poseHistory[0] || { x: this.x, y: this.y };
  }

  _updateCursor(nowMs, dtSec) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!vw || !vh) return;

    const tracking = this.lastTracking;
    const hasPitch = tracking && Number.isFinite(tracking.pose?.pitch);
    const pitch = hasPitch ? tracking.pose.pitch : 0;
    const yaw = tracking && Number.isFinite(tracking.pose?.yaw) ? tracking.pose.yaw : 0;

    let rawPx = this.x;
    let rawPy = this.y;

    if (tracking) {
      const dir = this.mirrorX ? -1 : 1;
      const dxVal = Number.isFinite(tracking.dx) ? tracking.dx : 0;
      const dyVal = Number.isFinite(tracking.dy) ? tracking.dy : 0;

      // High-precision full-viewport mapping (-pitch: looking/nodding down = negative in tracker.js)
      const nx = Math.max(0.01, Math.min(0.99, 0.5 + dir * (dxVal * 2.55 + yaw * 0.016)));
      const ny = Math.max(0.01, Math.min(0.99, 0.5 + dyVal * 3.05 - pitch * 0.019));
      rawPx = nx * vw;
      rawPy = ny * vh;
    }

    // Track pre-nod history only while head is steady (not during a nod)
    if (tracking && !this.nodLocked) {
      this.poseHistory.push({ t: nowMs, x: rawPx, y: rawPy, pitch });
      while (this.poseHistory.length > 0 && nowMs - this.poseHistory[0].t > HISTORY_WINDOW_MS) {
        this.poseHistory.shift();
      }
    }

    // Head-nod gesture with Pre-Nod Position Lock:
    // Freezing crosshair at ~200ms earlier prevents the nod itself from dragging the aim downward!
    const isBlink = Boolean(tracking?.isBlink);
    if (hasPitch && !isBlink) {
      if (this.baselinePitch === null) {
        this.baselinePitch = pitch;
      } else {
        const drop = this.baselinePitch - pitch;

        if (!this.nodLocked) {
          if (drop >= NOD_LOCK_THRESHOLD_DEG) {
            const anchor = this._getPreNodAnchor(nowMs);
            this.nodLocked = true;
            this.lockedX = anchor.x;
            this.lockedY = anchor.y;
          } else {
            // Track slow natural posture changes cleanly
            this.baselinePitch += (pitch - this.baselinePitch) * Math.min(1, dtSec * 1.15);
          }
        } else if (drop < NOD_RELEASE_THRESHOLD_DEG) {
          this.nodLocked = false;
          this.nodArmed = true;
          this.baselinePitch += (pitch - this.baselinePitch) * Math.min(1, dtSec * 2.0);
        }

        this.nodProgress = Math.max(0, Math.min(1, drop / NOD_CLICK_THRESHOLD_DEG));

        if (this.nodArmed && this.nodLocked && drop >= NOD_CLICK_THRESHOLD_DEG && nowMs >= this.cooldownUntilMs) {
          this.nodArmed = false;
          this.cooldownUntilMs = nowMs + this.cooldownMs;
          this.flashUntilMs = nowMs + 260;
          this.nodLabelUntilMs = nowMs + 420;
          if (this.labelEl) {
            this.labelEl.textContent = 'NOD ✓';
            this.labelEl.hidden = false;
          }
          try {
            navigator.vibrate?.(18);
          } catch {
            // ignore vibration API errors
          }
          const targetEl = this._findDirectTarget(this.lockedX, this.lockedY);
          if (targetEl && typeof targetEl.click === 'function') {
            try {
              targetEl.click();
              this.onNodClick(targetEl);
            } catch {
              // ignore detached element errors
            }
          }
        }
      }
    } else if (!hasPitch) {
      this.nodLocked = false;
      this.nodProgress = 0;
    }

    // Move cursor with ultra-low latency when free; hold ROCK-STEADY at locked point while nodding!
    if (this.nodLocked) {
      this.x = this.lockedX;
      this.y = this.lockedY;
    } else if (tracking) {
      const dist = Math.hypot(rawPx - this.x, rawPy - this.y);
      if (dist > 1.4) {
        // Crisp direct response (zero sluggish trailing lag)
        const alpha = dist > 18 ? 0.96 : 0.72;
        this.x += (rawPx - this.x) * alpha;
        this.y += (rawPy - this.y) * alpha;
      }
    }

    this.el.style.transform = `translate3d(${this.x.toFixed(1)}px, ${this.y.toFixed(1)}px, 0)`;
    this.el.classList.toggle('is-flash', nowMs < this.flashUntilMs);
    this.el.classList.toggle('is-locked', this.nodLocked);

    if (this.ringEl) {
      const offset = RING_CIRCUMFERENCE * (1 - this.nodProgress);
      this.ringEl.style.strokeDashoffset = offset.toFixed(2);
    }

    if (this.statusText && this.labelEl) {
      this.labelEl.textContent = this.statusText;
      this.labelEl.hidden = false;
    } else if (this.labelEl && nowMs >= this.nodLabelUntilMs) {
      this.labelEl.hidden = true;
    }
  }
}

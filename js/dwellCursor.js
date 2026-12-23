// Precision Free-Moving Gaze Reticle with Auto-Center Calibration & Triple-Blink Click (v1.7.1).
// - Auto-zeros personal neutral baseline (rawDX, rawDY, yaw, pitch) on enable so
//   anatomical iris offset and phone tilt NEVER pin the reticle to the top edge.
// - Uses unclamped rawDX/rawDY (no double-gain saturation) + relative -pitch for full top-to-bottom reach.
// - PURE crosshair reticle only (no vector beam, no button snapping, no dwell timer).
// - Triple-Blink Click: blink 3 times in a row to click the exact Pre-Blink locked spot.
//   Freezes crosshair at ~180ms before the 1st blink so blinking never shifts your aim!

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
const CAL_SAMPLES_TARGET = 8;
const HISTORY_WINDOW_MS = 380;
const PRE_BLINK_LOOKBACK_MS = 180;
const MAX_BLINK_DURATION_MS = 650;
const TRIPLE_BLINK_WINDOW_MS = 950;
const REQUIRED_BLINKS = 3;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function getRawGaze(tracking) {
  const rx = Number.isFinite(tracking?.rawDX)
    ? tracking.rawDX
    : (Number.isFinite(tracking?.dx) ? tracking.dx / 2.2 : 0);
  const ry = Number.isFinite(tracking?.rawDY)
    ? tracking.rawDY
    : (Number.isFinite(tracking?.dy) ? tracking.dy / 2.2 : 0);
  const yaw = Number.isFinite(tracking?.pose?.yaw) ? tracking.pose.yaw : 0;
  const pitch = Number.isFinite(tracking?.pose?.pitch) ? tracking.pose.pitch : 0;
  return { rx, ry, yaw, pitch };
}

export class GazeDwellCursor {
  constructor({
    onStateChange = () => {},
    onError = () => {},
    onNodClick = () => {},
    onBlinkClick = null,
    onMove = () => {},
    getExternalVideo = () => null,
    getExternalTracking = () => null,
    getSharedLandmarker = () => null,
    mirrorX = true,
  } = {}) {
    this.onStateChange = onStateChange;
    this.onError = onError;
    this.onBlinkClick = onBlinkClick || onNodClick;
    this.onMove = onMove;
    this.getExternalVideo = getExternalVideo;
    this.getExternalTracking = getExternalTracking;
    this.getSharedLandmarker = getSharedLandmarker;
    this.mirrorX = mirrorX;
    this.lastMoveEmitMs = 0;

    this.enabled = false;
    this.starting = false;
    this.passiveVisible = false;
    this.cooldownMs = 700;

    this.x = window.innerWidth * 0.5;
    this.y = window.innerHeight * 0.5;

    this.cooldownUntilMs = 0;
    this.flashUntilMs = 0;
    this.actionLabelUntilMs = 0;
    this.actionLabelText = '';

    // Auto-center personal baseline (cancels iris anatomical offset & phone pitch bias)
    this.baseline = null;
    this.calSamples = [];
    this.lastCalRef = null;

    // Triple-blink gesture state with Pre-Blink Position Lock
    this.baseEar = null;
    this.eyeClosed = false;
    this.blinkCloseTs = 0;
    this.blinkCount = 0;
    this.lastBlinkOpenTs = 0;
    this.blinkLocked = false;
    this.lockedX = this.x;
    this.lockedY = this.y;
    this.blinkProgress = 0;
    this.poseHistory = []; // rolling { t, x, y }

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

  _resetGestureState() {
    this.eyeClosed = false;
    this.blinkCloseTs = 0;
    this.blinkCount = 0;
    this.lastBlinkOpenTs = 0;
    this.blinkLocked = false;
    this.blinkProgress = 0;
    this.poseHistory = [];
  }

  recenter() {
    this.baseline = null;
    this.calSamples = [];
    this.lastCalRef = null;
    this._resetGestureState();
    this.x = window.innerWidth * 0.5;
    this.y = window.innerHeight * 0.5;
    this.lockedX = this.x;
    this.lockedY = this.y;
    if (this.enabled) {
      this.statusText = 'CAL…';
      if (this.labelEl) {
        this.labelEl.textContent = this.statusText;
        this.labelEl.hidden = false;
      }
    }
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
    this.el.classList.remove('is-flash', 'is-locked');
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
    // Dwell auto-click removed (triple-blink click in v1.7.1)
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
    this.baseline = null;
    this.calSamples = [];
    this.lastCalRef = null;
    this.baseEar = null;
    this._resetGestureState();
    this.actionLabelText = '';
    this.actionLabelUntilMs = 0;
    this.x = window.innerWidth * 0.5;
    this.y = window.innerHeight * 0.5;
    this.lockedX = this.x;
    this.lockedY = this.y;
    this.el.classList.remove('is-passive');
    this.el.hidden = false;
    this.cooldownUntilMs = performance.now() + 450;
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
        this.statusText = 'CAL…';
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

      this.statusText = 'CAL…';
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
      this.statusText = this.baseline ? '' : 'CAL…';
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
    this.baseline = null;
    this.calSamples = [];
    this.lastCalRef = null;
    this.baseEar = null;
    this._resetGestureState();
    this.actionLabelText = '';
    this.actionLabelUntilMs = 0;
    this.el.classList.add('is-passive');
    this.el.classList.remove('is-locked', 'is-flash');
    this.el.hidden = true;
    if (this.ringEl) {
      this.ringEl.style.strokeDashoffset = RING_CIRCUMFERENCE.toFixed(2);
    }
    if (this.labelEl) this.labelEl.hidden = true;
    try {
      this.onMove({ nx: 0.5, ny: 0.5, visible: false });
    } catch {
      // ignore bridge errors
    }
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

  _getPreBlinkAnchor(nowMs) {
    const targetTs = nowMs - PRE_BLINK_LOOKBACK_MS;
    for (let i = this.poseHistory.length - 1; i >= 0; i--) {
      if (this.poseHistory[i].t <= targetTs) {
        return this.poseHistory[i];
      }
    }
    return this.poseHistory[0] || { x: this.x, y: this.y };
  }

  _triggerClickAt(nowMs, vw, vh) {
    this.cooldownUntilMs = nowMs + this.cooldownMs;
    this.flashUntilMs = nowMs + 280;
    this.actionLabelText = 'CLICK ✓';
    this.actionLabelUntilMs = nowMs + 480;
    try {
      navigator.vibrate?.(22);
    } catch {
      // ignore vibration API errors
    }
    const lockedNx = clamp(this.lockedX / vw, 0.01, 0.99);
    const lockedNy = clamp(this.lockedY / vh, 0.01, 0.99);
    const targetEl = this._findDirectTarget(this.lockedX, this.lockedY);
    if (targetEl && typeof targetEl.click === 'function') {
      try {
        targetEl.click();
      } catch {
        // ignore detached element errors
      }
    }
    try {
      this.onBlinkClick(targetEl || null, { nx: lockedNx, ny: lockedNy });
    } catch {
      // ignore callback errors
    }
  }

  _updateCursor(nowMs, dtSec) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!vw || !vh) return;

    const tracking = this.lastTracking;
    const hasEar = tracking && Number.isFinite(tracking.ear) && tracking.ear > 0;
    const ear = hasEar ? tracking.ear : 0;
    const isMpBlink = Boolean(tracking?.isBlink);

    // 1. Auto-center personal baseline on enable / recenter (eliminates top-edge pinning!)
    if (tracking && !this.baseline) {
      this.statusText = 'CAL…';
      if (!isMpBlink && tracking !== this.lastCalRef) {
        this.lastCalRef = tracking;
        const g = getRawGaze(tracking);
        this.calSamples.push(g);
        if (hasEar && ear >= 0.17) {
          this.baseEar = this.baseEar === null ? ear : (this.baseEar * 0.7 + ear * 0.3);
        }
        if (this.calSamples.length >= CAL_SAMPLES_TARGET) {
          const n = this.calSamples.length;
          let sRx = 0, sRy = 0, sYaw = 0, sPitch = 0;
          for (const s of this.calSamples) {
            sRx += s.rx;
            sRy += s.ry;
            sYaw += s.yaw;
            sPitch += s.pitch;
          }
          this.baseline = {
            rx: sRx / n,
            ry: sRy / n,
            yaw: sYaw / n,
            pitch: sPitch / n,
          };
          this.statusText = '';
        }
      }
    }

    // 2. Compute relative screen coordinates around personal neutral center (0.5, 0.5)
    let rawPx = this.x;
    let rawPy = this.y;

    if (tracking && this.baseline) {
      const dir = this.mirrorX ? -1 : 1;
      const g = getRawGaze(tracking);
      const dRx = g.rx - this.baseline.rx;
      const dRy = g.ry - this.baseline.ry;
      const dYaw = g.yaw - this.baseline.yaw;
      const dPitch = g.pitch - this.baseline.pitch;

      // Full-screen reach from top edge (0.01) to bottom edge (0.99):
      // - irisOffset: dy > 0 = DOWN, dy < 0 = UP
      // - estimateHeadPose: pitch decreases when looking/tilting DOWN -> (-dPitch) > 0 = DOWN
      const nx = clamp(0.5 + dir * (dRx * 3.1 + dYaw * 0.021), 0.01, 0.99);
      const ny = clamp(0.5 + dRy * 3.8 - dPitch * 0.026, 0.01, 0.99);
      rawPx = nx * vw;
      rawPy = ny * vh;
    }

    // 3. Track pre-blink history while eyes are open and not mid-sequence
    if (tracking && this.baseline && !this.eyeClosed && !this.blinkLocked) {
      this.poseHistory.push({ t: nowMs, x: rawPx, y: rawPy });
      while (this.poseHistory.length > 0 && nowMs - this.poseHistory[0].t > HISTORY_WINDOW_MS) {
        this.poseHistory.shift();
      }
    }

    // 4. Triple-blink click detector with Pre-Blink Position Lock
    if (this.baseline && (hasEar || isMpBlink)) {
      if (hasEar && this.baseEar === null && ear >= 0.17) {
        this.baseEar = ear;
      }
      const refEar = this.baseEar ?? 0.28;
      const closeThresh = Math.max(0.12, Math.min(0.21, refEar * 0.65));
      const openThresh = Math.max(0.15, Math.min(0.25, refEar * 0.79));

      const isClosedNow = isMpBlink || (hasEar && ear <= closeThresh);
      const isOpenNow = !isMpBlink && hasEar && ear >= openThresh;

      if (!this.eyeClosed && isClosedNow) {
        this.eyeClosed = true;
        this.blinkCloseTs = nowMs;
        if (!this.blinkLocked) {
          const anchor = this._getPreBlinkAnchor(nowMs);
          this.blinkLocked = true;
          this.lockedX = anchor.x;
          this.lockedY = anchor.y;
        }
      } else if (this.eyeClosed && isOpenNow) {
        const closedMs = nowMs - this.blinkCloseTs;
        this.eyeClosed = false;

        if (closedMs >= 16 && closedMs <= MAX_BLINK_DURATION_MS && nowMs >= this.cooldownUntilMs) {
          if (this.blinkCount > 0 && nowMs - this.lastBlinkOpenTs > TRIPLE_BLINK_WINDOW_MS) {
            this.blinkCount = 0;
          }
          this.blinkCount += 1;
          this.lastBlinkOpenTs = nowMs;
          this.blinkProgress = Math.min(1, this.blinkCount / REQUIRED_BLINKS);

          if (this.blinkCount >= REQUIRED_BLINKS) {
            this._triggerClickAt(nowMs, vw, vh);
            this.blinkCount = 0;
            this.blinkLocked = false;
            this.blinkProgress = 1;
          } else {
            this.actionLabelText = `${this.blinkCount}/${REQUIRED_BLINKS}`;
            this.actionLabelUntilMs = nowMs + TRIPLE_BLINK_WINDOW_MS;
          }
        } else if (closedMs > MAX_BLINK_DURATION_MS) {
          // Long squeeze / looking away cancels pending sequence cleanly
          this.blinkCount = 0;
          this.blinkLocked = false;
          this.blinkProgress = 0;
        }
      } else if (!this.eyeClosed && isOpenNow) {
        // Slowly adapt open-eye EAR baseline only when clearly open
        if (hasEar && ear >= refEar * 0.82 && ear <= 0.48) {
          this.baseEar = refEar + (ear - refEar) * Math.min(1, dtSec * 0.4);
        }
        // Reset pending sequence if gap between blinks expires
        if (this.blinkCount > 0 && nowMs - this.lastBlinkOpenTs > TRIPLE_BLINK_WINDOW_MS) {
          this.blinkCount = 0;
          this.blinkLocked = false;
          this.blinkProgress = 0;
          this.actionLabelText = '';
          this.actionLabelUntilMs = 0;
        } else if (this.blinkCount === 0 && this.blinkLocked) {
          this.blinkLocked = false;
          this.blinkProgress = 0;
        } else if (this.blinkCount === 0 && nowMs >= this.flashUntilMs) {
          this.blinkProgress = 0;
        }
      }
    }

    // 5. Move crosshair freely with ultra-low latency; lock rock-steady during blinks
    if (this.blinkLocked) {
      this.x = this.lockedX;
      this.y = this.lockedY;
    } else if (tracking && this.baseline) {
      const dist = Math.hypot(rawPx - this.x, rawPy - this.y);
      if (dist > 1.4) {
        const alpha = dist > 18 ? 0.96 : 0.72;
        this.x += (rawPx - this.x) * alpha;
        this.y += (rawPy - this.y) * alpha;
      }
    }

    if (nowMs - this.lastMoveEmitMs >= 16) {
      this.lastMoveEmitMs = nowMs;
      const emitNx = clamp(this.x / vw, 0.01, 0.99);
      const emitNy = clamp(this.y / vh, 0.01, 0.99);
      try {
        this.onMove({ nx: emitNx, ny: emitNy, visible: true });
      } catch {
        // ignore callback errors
      }
    }

    this.el.style.transform = `translate3d(${this.x.toFixed(1)}px, ${this.y.toFixed(1)}px, 0)`;
    this.el.classList.toggle('is-flash', nowMs < this.flashUntilMs);
    this.el.classList.toggle('is-locked', this.blinkLocked);

    if (this.ringEl) {
      const offset = RING_CIRCUMFERENCE * (1 - this.blinkProgress);
      this.ringEl.style.strokeDashoffset = offset.toFixed(2);
    }

    if (this.labelEl) {
      if (this.statusText) {
        this.labelEl.textContent = this.statusText;
        this.labelEl.hidden = false;
      } else if (this.actionLabelText && nowMs < this.actionLabelUntilMs) {
        this.labelEl.textContent = this.actionLabelText;
        this.labelEl.hidden = false;
      } else {
        this.labelEl.hidden = true;
      }
    }
  }
}

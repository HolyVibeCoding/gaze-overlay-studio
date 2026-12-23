// Gaze Reticle + Full-Reach Vector Line + Optional Button-Gated Dwell Auto-Click (v1.5.2).
// - Reticle & full vector line are ALWAYS active whenever gaze data is visible
//   (passive on video/demo/camera with zero unwanted clicking or camera popups).
// - Hands-free auto-click (live front camera + magnetic snap + dwell ring click)
//   activates ONLY when the user clicks the Gaze button (and exits cleanly on Esc).

import { AutoGazeTracker } from './tracker.js';

const INTERACTIVE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'select:not([disabled])',
  'label.file-btn',
  'label.ctrl-switch',
  '[role="tab"]',
  '[role="button"]',
].join(',');

const RING_CIRCUMFERENCE = 2 * Math.PI * 20;

export class GazeDwellCursor {
  constructor({
    onStateChange = () => {},
    onError = () => {},
    getExternalVideo = () => null,
    mirrorX = true,
  } = {}) {
    this.onStateChange = onStateChange;
    this.onError = onError;
    this.getExternalVideo = getExternalVideo;
    this.mirrorX = mirrorX;

    this.enabled = false; // true ONLY when button-gated auto-click is active
    this.starting = false;
    this.passiveVisible = false;
    this.dwellMs = 1000;
    this.cooldownMs = 800;
    this.snapRadius = 58;

    this.originX = window.innerWidth * 0.5;
    this.originY = window.innerHeight * 0.5;
    this.x = window.innerWidth * 0.5;
    this.y = window.innerHeight * 0.5;
    this.targetX = this.x;
    this.targetY = this.y;

    this.hoverEl = null;
    this.hoverStartMs = 0;
    this.cooldownUntilMs = 0;
    this.flashUntilMs = 0;

    // Independent live front-camera tracking state (auto-click mode only)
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

  // Always-on passive reticle + line following active video/demo/camera tracking (no auto-click!)
  updatePassive(eyePt, targetPt, show = true) {
    if (this.enabled) return; // live front-camera auto-click owns the reticle when toggled ON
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
      } else {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('CAMERA_UNAVAILABLE');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 320 },
            height: { ideal: 240 },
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
      }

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

      if (nowMs - this.lastDetectTs >= 36 && !this.tracker.isDetecting) {
        const ext = this.getExternalVideo();
        const source = ext && ext.readyState >= 2 ? ext : this.videoEl;
        if (source && source.readyState >= 2 && source.videoWidth > 0 && source.videoHeight > 0) {
          this.lastDetectTs = nowMs;
          const res = this.tracker.detect(source, source.videoWidth, source.videoHeight, {
            analysisRes: 224,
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
    this.hoverStartMs = 0;
    if (this.ringEl) {
      this.ringEl.style.strokeDashoffset = RING_CIRCUMFERENCE.toFixed(2);
    }
    if (this.labelEl && !this.statusText) {
      this.labelEl.hidden = true;
    }
  }

  _findSnappedTarget(px, py) {
    const direct = document.elementFromPoint(px, py);
    const directMatch = direct?.closest?.(INTERACTIVE_SELECTOR);
    if (directMatch && this._isUsableTarget(directMatch)) {
      return { el: directMatch, cx: px, cy: py, snapped: false };
    }

    const candidates = document.querySelectorAll(INTERACTIVE_SELECTOR);
    let bestEl = null;
    let bestDist = this.snapRadius;
    let bestCx = px;
    let bestCy = py;

    for (let i = 0; i < candidates.length; i++) {
      const node = candidates[i];
      if (!this._isUsableTarget(node)) continue;
      const r = node.getBoundingClientRect();
      if (r.width < 12 || r.height < 12) continue;

      const clampedX = Math.max(r.left, Math.min(r.right, px));
      const clampedY = Math.max(r.top, Math.min(r.bottom, py));
      const d = Math.hypot(px - clampedX, py - clampedY);
      if (d < bestDist) {
        bestDist = d;
        bestEl = node;
        bestCx = r.left + r.width * 0.5;
        bestCy = r.top + r.height * 0.5;
      }
    }

    if (bestEl) {
      return { el: bestEl, cx: bestCx, cy: bestCy, snapped: true };
    }
    return null;
  }

  _isUsableTarget(node) {
    if (!node || node === this.el || this.el.contains(node)) return false;
    if (node.hidden || node.disabled) return false;
    if (node.offsetParent === null && getComputedStyle(node).position !== 'fixed') return false;
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || style.pointerEvents === 'none' || Number(style.opacity) === 0) return false;
    return true;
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

    if (tracking && Number.isFinite(tracking.dx) && Number.isFinite(tracking.dy)) {
      const dir = this.mirrorX ? -1 : 1;
      const yaw = Number.isFinite(tracking.pose?.yaw) ? tracking.pose.yaw : 0;
      const pitch = Number.isFinite(tracking.pose?.pitch) ? tracking.pose.pitch : 0;
      nx = 0.5 + dir * (tracking.dx * 2.1 + yaw * 0.014);
      ny = 0.5 + tracking.dy * 2.4 + pitch * 0.014;
      if (tracking.eye && Number.isFinite(tracking.eye.x) && Number.isFinite(tracking.eye.y)) {
        ox = (this.mirrorX ? 1 - tracking.eye.x : tracking.eye.x) * vw;
        oy = tracking.eye.y * vh;
      }
    }

    nx = Math.max(0.02, Math.min(0.98, nx));
    ny = Math.max(0.02, Math.min(0.98, ny));

    const rawPx = nx * vw;
    const rawPy = ny * vh;

    const hit = this._findSnappedTarget(rawPx, rawPy);
    this.targetX = hit?.snapped ? rawPx * 0.30 + hit.cx * 0.70 : rawPx;
    this.targetY = hit?.snapped ? rawPy * 0.30 + hit.cy * 0.70 : rawPy;

    const alpha = Math.min(1, 1 - Math.exp(-11 * Math.max(0.004, Math.min(0.1, dtSec))));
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

    const isBlink = Boolean(tracking?.isBlink);
    if (!tracking || !hit || isBlink || nowMs < this.cooldownUntilMs) {
      this._clearHover();
      return;
    }

    if (hit.el !== this.hoverEl) {
      if (this.hoverEl) this.hoverEl.classList.remove('gaze-dwell-hover');
      this.hoverEl = hit.el;
      this.hoverEl.classList.add('gaze-dwell-hover');
      this.hoverStartMs = nowMs;

      const labelText = (hit.el.getAttribute('aria-label') || hit.el.textContent || '').trim().slice(0, 22);
      if (this.labelEl && labelText) {
        this.labelEl.textContent = labelText;
        this.labelEl.hidden = false;
      } else if (this.labelEl) {
        this.labelEl.hidden = true;
      }
    }

    const progress = Math.min(1, Math.max(0, (nowMs - this.hoverStartMs) / this.dwellMs));
    if (this.ringEl) {
      const offset = RING_CIRCUMFERENCE * (1 - progress);
      this.ringEl.style.strokeDashoffset = offset.toFixed(2);
    }

    if (progress >= 1) {
      const clickedEl = this.hoverEl;
      this.cooldownUntilMs = nowMs + this.cooldownMs;
      this.flashUntilMs = nowMs + 240;
      this._clearHover();
      try {
        clickedEl.click();
      } catch {
        // ignore click dispatch errors on detached elements
      }
    }
  }
}

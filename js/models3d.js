// Zero-dependency realistic image-textured 3D widgets for GitHub Pages & mobile compatibility.
// 1. Face3DRenderer — UV-mapped 3D relief face mesh textured directly from the live video frame,
//    with Lambertian depth shading, wireframe toggle, head pose (yaw/pitch/roll), gaze ray,
//    and projected custom face annotation points & lines.
// 2. Eye3DRenderer  — realistic 3D eyeball sphere textured directly from the live eye crop,
//    with shaded sclera, limbal ring, curved iris/pupil projection, specular catchlight,
//    skin-toned blinking eyelids (EAR-driven), and 3D gaze vector ray.
// Both support mouse/touch orbit drag, pinch zoom, wheel zoom, and Reset View.

function degToRad(d) {
  return (d * Math.PI) / 180;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function rotatePoint(p, rx, ry, rz) {
  let x = p[0];
  let y = p[1];
  let z = p[2];

  if (rz !== 0) {
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    const nx = x * cz - y * sz;
    const ny = x * sz + y * cz;
    x = nx;
    y = ny;
  }
  if (rx !== 0) {
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const ny = y * cx - z * sx;
    const nz = y * sx + z * cx;
    y = ny;
    z = nz;
  }
  if (ry !== 0) {
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const nx = x * cy + z * sy;
    const nz = -x * sy + z * cy;
    x = nx;
    z = nz;
  }
  return [x, y, z];
}

function projectPoint(p, cw, ch, scale, fov = 3.6) {
  const z = p[2] + fov;
  const s = (scale * fov) / Math.max(0.5, z);
  return {
    x: cw * 0.5 + p[0] * s,
    y: ch * 0.5 + p[1] * s,
    z: p[2],
    s,
  };
}

function attachOrbitControls(canvas, state, onChange) {
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const pointers = new Map();
  let lastPinchDist = 0;

  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    if (pointers.size === 1) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    } else if (pointers.size === 2) {
      dragging = false;
      const pts = [...pointers.values()];
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist > 0) {
        state.zoom = clamp(state.zoom * (dist / lastPinchDist), 0.65, 2.3);
        onChange?.();
      }
      lastPinchDist = dist;
      return;
    }

    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    state.orbitY = clamp(state.orbitY + dx * 0.012, -1.5, 1.5);
    state.orbitX = clamp(state.orbitX + dy * 0.012, -1.0, 1.0);
    onChange?.();
  });

  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) lastPinchDist = 0;
    if (pointers.size === 0) dragging = false;
    try { canvas.releasePointerCapture(e.pointerId); } catch {}
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.09 : 0.92;
      state.zoom = clamp(state.zoom * factor, 0.65, 2.3);
      onChange?.();
    },
    { passive: false }
  );
}

function syncCanvasDPR(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return dpr;
}

function hexAlpha(hex, a) {
  let clean = (hex || '#22d3ee').replace('#', '');
  if (clean.length === 3) clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  if (clean.length !== 6) return `rgba(34,211,238,${a})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// Software UV-mapped affine triangle draw onto Canvas 2D
function drawTexturedTriangle(ctx, img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
  const denom = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (Math.abs(denom) < 0.001) return;

  // Slightly expand destination vertices from centroid to eliminate hairline seams
  const cx = (dx0 + dx1 + dx2) / 3;
  const cy = (dy0 + dy1 + dy2) / 3;
  const pad = 0.65;
  const expand = (x, y) => {
    const vx = x - cx;
    const vy = y - cy;
    const len = Math.hypot(vx, vy);
    if (len < 0.001) return [x, y];
    return [x + (vx / len) * pad, y + (vy / len) * pad];
  };
  const [ex0, ey0] = expand(dx0, dy0);
  const [ex1, ey1] = expand(dx1, dy1);
  const [ex2, ey2] = expand(dx2, dy2);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(ex0, ey0);
  ctx.lineTo(ex1, ey1);
  ctx.lineTo(ex2, ey2);
  ctx.closePath();
  ctx.clip();

  const m11 = ((dx1 - dx0) * (sy2 - sy0) - (dx2 - dx0) * (sy1 - sy0)) / denom;
  const m12 = ((dy1 - dy0) * (sy2 - sy0) - (dy2 - dy0) * (sy1 - sy0)) / denom;
  const m21 = ((sx1 - sx0) * (dx2 - dx0) - (sx2 - sx0) * (dx1 - dx0)) / denom;
  const m22 = ((sx1 - sx0) * (dy2 - dy0) - (sx2 - sx0) * (dy1 - dy0)) / denom;
  const tx = dx0 - m11 * sx0 - m21 * sy0;
  const ty = dy0 - m12 * sx0 - m22 * sy0;

  ctx.transform(m11, m12, m21, m22, tx, ty);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

// Compute realistic anatomical face relief depth for normalized face coords (u, v in [-1, 1])
function faceReliefZ(u, v) {
  const r2 = u * u * 0.92 + v * v * 0.76;
  if (r2 >= 1.15) return -0.18;

  // Base ellipsoidal skull curvature
  let z = Math.sqrt(Math.max(0.02, 1.0 - Math.min(0.98, r2 * 0.85))) * 0.72;

  // Forehead convexity
  z += Math.exp(-((v + 0.52) ** 2) / 0.14) * Math.exp(-(u * u) / 0.55) * 0.08;

  // Brow ridge
  z += Math.exp(-((v + 0.25) ** 2) / 0.028) * Math.exp(-(u * u) / 0.42) * 0.09;

  // Recessed eye sockets (left and right)
  const eyeSocketL = Math.exp(-(((u + 0.31) ** 2) / 0.048 + ((v + 0.11) ** 2) / 0.024));
  const eyeSocketR = Math.exp(-(((u - 0.31) ** 2) / 0.048 + ((v + 0.11) ** 2) / 0.024));
  z -= (eyeSocketL + eyeSocketR) * 0.11;

  // Nose bridge & protruding tip
  const noseBridge = Math.exp(-(u * u) / 0.024) * Math.exp(-((v - 0.02) ** 2) / 0.11);
  const noseTip = Math.exp(-(u * u) / 0.028) * Math.exp(-((v - 0.20) ** 2) / 0.030);
  z += noseBridge * 0.20 + noseTip * 0.16;

  // Cheekbones
  const cheekL = Math.exp(-(((u + 0.44) ** 2) / 0.09 + ((v - 0.16) ** 2) / 0.08));
  const cheekR = Math.exp(-(((u - 0.44) ** 2) / 0.09 + ((v - 0.16) ** 2) / 0.08));
  z += (cheekL + cheekR) * 0.08;

  // Lips slight protrusion
  z += Math.exp(-(u * u) / 0.09) * Math.exp(-((v - 0.47) ** 2) / 0.018) * 0.075;

  // Chin prominence
  z += Math.exp(-(u * u) / 0.07) * Math.exp(-((v - 0.74) ** 2) / 0.032) * 0.07;

  return z;
}

// Compute face crop rect in source pixels from tracking data
function computeFaceCropRect(srcW, srcH, tracking) {
  let cx = srcW * 0.5;
  let cy = srcH * 0.44;
  let size = Math.min(srcW, srcH) * 0.54;

  if (tracking?.faceContour && tracking.faceContour.length >= 6) {
    let minX = 1, maxX = 0, minY = 1, maxY = 0;
    for (const p of tracking.faceContour) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const bw = (maxX - minX) * srcW;
    const bh = (maxY - minY) * srcH;
    if (bw > 24 && bh > 24) {
      cx = ((minX + maxX) * 0.5) * srcW;
      cy = ((minY + maxY) * 0.5) * srcH;
      size = Math.max(bw, bh) * 1.18;
    }
  } else if (tracking?.leftEye && tracking?.rightEye) {
    const lx = tracking.leftEye.x * srcW;
    const ly = tracking.leftEye.y * srcH;
    const rx = tracking.rightEye.x * srcW;
    const ry = tracking.rightEye.y * srcH;
    const ipd = Math.hypot(rx - lx, ry - ly);
    if (ipd > 10) {
      cx = (lx + rx) * 0.5;
      cy = (ly + ry) * 0.5 + ipd * 0.28;
      size = ipd * 3.1;
    }
  } else if (tracking?.eye) {
    cx = tracking.eye.x * srcW;
    cy = tracking.eye.y * srcH + Math.min(srcW, srcH) * 0.06;
    size = Math.min(srcW, srcH) * 0.48;
  }

  size = clamp(size, 64, Math.min(srcW, srcH));
  const sx = clamp(cx - size * 0.5, 0, Math.max(0, srcW - size));
  const sy = clamp(cy - size * 0.5, 0, Math.max(0, srcH - size));
  return { sx, sy, sw: size, sh: size };
}

// ---------- Realistic Image-Textured 3D Face Pose Renderer ----------
export class Face3DRenderer {
  constructor(canvas, readoutEl = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.readoutEl = readoutEl;
    this.view = { orbitX: 0.06, orbitY: -0.20, zoom: 1.05 };
    this.accentHex = '#22d3ee';
    this.leftEyeHex = '#22d3ee';
    this.rightEyeHex = '#38bdf8';
    this.vectorHex = '#22d3ee';
    this.showWireframe = false;
    this.smoothYaw = 0;
    this.smoothPitch = 0;
    this.smoothRoll = 0;
    this.lastPose = { yaw: 0, pitch: 0, roll: 0 };
    this.lastGaze = { dx: 0, dy: 0 };
    this.lastTracking = null;
    this.lastAnnotations = null;
    this.lastCropRect = null;
    this.lastSrcSize = { w: 0, h: 0 };
    this.hasTexture = false;

    // Offscreen square face texture buffer for fast affine triangle mapping
    this.texCanvas = document.createElement('canvas');
    this.texCanvas.width = 160;
    this.texCanvas.height = 160;
    this.texCtx = this.texCanvas.getContext('2d');

    // Build 3D relief grid mesh (10x12 quads = 240 smooth triangles, oval-clipped)
    this.cols = 10;
    this.rows = 12;
    this.vertices = [];
    this.tris = [];
    const tw = this.texCanvas.width;
    const th = this.texCanvas.height;

    for (let r = 0; r <= this.rows; r++) {
      const vNorm = r / this.rows; // 0..1
      const v = vNorm * 2 - 1; // -1..1
      for (let c = 0; c <= this.cols; c++) {
        const uNorm = c / this.cols; // 0..1
        const u = uNorm * 2 - 1; // -1..1
        const x = u * 0.74;
        const y = v * 0.92;
        const z = faceReliefZ(u, v);
        this.vertices.push({
          x,
          y,
          z,
          u: uNorm * tw,
          v: vNorm * th,
          un: uNorm,
          vn: vNorm,
          inOval: (u * u) / 0.96 + (v * v) / 1.06 <= 1.12,
        });
      }
    }

    const stride = this.cols + 1;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i00 = r * stride + c;
        const i10 = i00 + 1;
        const i01 = (r + 1) * stride + c;
        const i11 = i01 + 1;
        const v00 = this.vertices[i00];
        const v10 = this.vertices[i10];
        const v01 = this.vertices[i01];
        const v11 = this.vertices[i11];
        if (v00.inOval || v10.inOval || v01.inOval || v11.inOval) {
          this.tris.push([i00, i10, i11]);
          this.tris.push([i00, i11, i01]);
        }
      }
    }

    // Back-side subtle skull shell wireframe for depth when rotated sharply
    this.backRings = [];
    for (let i = 1; i <= 5; i++) {
      const phi = (i / 6) * Math.PI;
      const ring = [];
      for (let j = 0; j <= 18; j++) {
        const th2 = (j / 18) * Math.PI * 2;
        ring.push([
          Math.sin(phi) * Math.cos(th2) * 0.70,
          Math.cos(phi) * 0.90,
          Math.sin(phi) * Math.sin(th2) * 0.62 - 0.12,
        ]);
      }
      this.backRings.push(ring);
    }

    this.leftEyePt = [-0.26, -0.14, 0.66];
    this.rightEyePt = [0.26, -0.14, 0.66];
    this.noseTip = [0, 0.16, 0.96];

    attachOrbitControls(canvas, this.view, () =>
      this.render(this.lastPose, this.lastGaze, null, 0, 0, this.lastTracking, this.lastAnnotations)
    );
  }

  setColors({ accent, leftEye, rightEye, vector }) {
    if (accent) this.accentHex = accent;
    if (leftEye) this.leftEyeHex = leftEye;
    if (rightEye) this.rightEyeHex = rightEye;
    if (vector) this.vectorHex = vector;
  }

  setWireframe(enabled) {
    this.showWireframe = Boolean(enabled);
    this.render(this.lastPose, this.lastGaze, null, 0, 0, this.lastTracking, this.lastAnnotations);
  }

  resetView() {
    this.view.orbitX = 0.06;
    this.view.orbitY = -0.20;
    this.view.zoom = 1.05;
    this.render(this.lastPose, this.lastGaze, null, 0, 0, this.lastTracking, this.lastAnnotations);
  }

  _updateTexture(sourceCanvas, srcW, srcH, tracking) {
    if (!sourceCanvas || srcW < 16 || srcH < 16) return;
    try {
      const rect = computeFaceCropRect(srcW, srcH, tracking);
      this.lastCropRect = rect;
      this.lastSrcSize = { w: srcW, h: srcH };
      this.texCtx.drawImage(
        sourceCanvas,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        0,
        0,
        this.texCanvas.width,
        this.texCanvas.height
      );
      this.hasTexture = true;
    } catch {
      this.hasTexture = false;
    }
  }

  render(pose = null, gaze = null, sourceCanvas = null, srcW = 0, srcH = 0, tracking = null, annotations = null) {
    const dpr = syncCanvasDPR(this.canvas);
    if (!dpr) return;

    const p = pose || this.lastPose;
    const g = gaze || this.lastGaze;
    this.lastPose = p;
    this.lastGaze = g;
    if (tracking !== null) this.lastTracking = tracking;
    if (annotations !== null) this.lastAnnotations = annotations;

    if (sourceCanvas && srcW > 0 && srcH > 0) {
      this._updateTexture(sourceCanvas, srcW, srcH, this.lastTracking);
    }

    this.smoothYaw += ((p.yaw || 0) - this.smoothYaw) * 0.25;
    this.smoothPitch += ((p.pitch || 0) - this.smoothPitch) * 0.25;
    this.smoothRoll += ((p.roll || 0) - this.smoothRoll) * 0.25;

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    // Deep studio vignette background
    const bg = ctx.createRadialGradient(cw * 0.5, ch * 0.45, Math.min(cw, ch) * 0.08, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.65);
    bg.addColorStop(0, '#0c1c2c');
    bg.addColorStop(1, '#040a10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const scale = Math.min(cw, ch) * 0.36 * this.view.zoom;
    const headRx = degToRad(this.smoothPitch);
    const headRy = degToRad(this.smoothYaw);
    const headRz = degToRad(this.smoothRoll);

    const transform3d = (pt) => {
      const local = rotatePoint(pt, headRx, headRy, headRz);
      return rotatePoint(local, this.view.orbitX, this.view.orbitY, 0);
    };
    const project3d = (pt) => projectPoint(transform3d(pt), cw, ch, scale);

    // Subtle orbit reference ring
    ctx.strokeStyle = 'rgba(130, 165, 184, 0.14)';
    ctx.lineWidth = Math.max(0.8, dpr * 0.75);
    ctx.beginPath();
    ctx.arc(cw * 0.5, ch * 0.5, Math.min(cw, ch) * 0.43, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle back skull wireframe
    ctx.lineWidth = Math.max(0.65, 0.75 * dpr);
    ctx.strokeStyle = hexAlpha(this.accentHex, this.hasTexture ? 0.13 : 0.24);
    for (const ring of this.backRings) {
      ctx.beginPath();
      for (let i = 0; i < ring.length; i++) {
        const pr = project3d(ring[i]);
        if (i === 0) ctx.moveTo(pr.x, pr.y);
        else ctx.lineTo(pr.x, pr.y);
      }
      ctx.stroke();
    }

    // Transform all relief mesh vertices
    const transformed = this.vertices.map((v) => {
      const w3 = transform3d([v.x, v.y, v.z]);
      const p2 = projectPoint(w3, cw, ch, scale);
      return { wx: w3[0], wy: w3[1], wz: w3[2], x: p2.x, y: p2.y, u: v.u, v: v.v };
    });

    // Painter's algorithm sort triangles back-to-front
    const light = [0.28, -0.35, 0.90];
    const lightLen = Math.hypot(light[0], light[1], light[2]);
    const lx = light[0] / lightLen;
    const ly = light[1] / lightLen;
    const lz = light[2] / lightLen;

    const sortedTris = [];
    for (const [ia, ib, ic] of this.tris) {
      const a = transformed[ia];
      const b = transformed[ib];
      const c = transformed[ic];
      const avgZ = (a.wz + b.wz + c.wz) / 3;

      // Compute face normal for backface culling & Lambertian shading
      const ux = b.wx - a.wx, uy = b.wy - a.wy, uz = b.wz - a.wz;
      const vx = c.wx - a.wx, vy = c.wy - a.wy, vz = c.wz - a.wz;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const ndotl = clamp((nx * lx + ny * ly + nz * lz) / nLen, -1, 1);

      sortedTris.push({ a, b, c, avgZ, ndotl });
    }
    sortedTris.sort((t1, t2) => t1.avgZ - t2.avgZ);

    for (const tri of sortedTris) {
      const { a, b, c, ndotl } = tri;
      if (this.hasTexture) {
        drawTexturedTriangle(
          ctx,
          this.texCanvas,
          a.u, a.v, b.u, b.v, c.u, c.v,
          a.x, a.y, b.x, b.y, c.x, c.y
        );
        // Subtle 3D shading overlay for sculpted depth
        const shade = clamp((0.72 - ndotl) * 0.42, 0, 0.48);
        if (shade > 0.02) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.closePath();
          ctx.fillStyle = `rgba(3, 10, 18, ${shade.toFixed(3)})`;
          ctx.fill();
        }
      } else {
        // Fallback sculpted shaded mesh when no image is loaded yet
        const bVal = Math.round(clamp(48 + ndotl * 64, 18, 125));
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.closePath();
        ctx.fillStyle = `rgb(${Math.round(bVal * 0.55)}, ${Math.round(bVal * 0.78)}, ${Math.round(bVal * 1.05)})`;
        ctx.fill();
      }

      if (this.showWireframe || !this.hasTexture) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(c.x, c.y);
        ctx.closePath();
        ctx.strokeStyle = hexAlpha(this.accentHex, this.hasTexture ? 0.22 : 0.16);
        ctx.lineWidth = Math.max(0.5, 0.55 * dpr);
        ctx.stroke();
      }
    }

    // Project custom user face annotation points & lines onto the 3D relief surface
    if (this.lastAnnotations && this.lastAnnotations.visible !== false && this.lastCropRect && this.lastSrcSize.w > 0) {
      const { points = [], lines = [] } = this.lastAnnotations;
      const rect = this.lastCropRect;
      const sw = this.lastSrcSize.w;
      const sh = this.lastSrcSize.h;
      const ptMap = new Map();

      for (const pt of points) {
        const uNorm = (pt.x * sw - rect.sx) / rect.sw;
        const vNorm = (pt.y * sh - rect.sy) / rect.sh;
        const u = clamp(uNorm * 2 - 1, -1.25, 1.25);
        const v = clamp(vNorm * 2 - 1, -1.25, 1.25);
        const z = faceReliefZ(u, v) + 0.05;
        const proj = project3d([u * 0.74, v * 0.92, z]);
        ptMap.set(pt.id, proj);
      }

      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = Math.max(1.1, 1.4 * dpr);
      for (const ln of lines) {
        const pa = ptMap.get(ln.a);
        const pb = ptMap.get(ln.b);
        if (!pa || !pb) continue;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
      }

      for (const proj of ptMap.values()) {
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, Math.max(2.2, 2.8 * dpr), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#050d14';
        ctx.lineWidth = Math.max(0.8, dpr * 0.9);
        ctx.stroke();
      }
    }

    // Subtle eye reticles & live 3D gaze ray
    const le = project3d(this.leftEyePt);
    const re = project3d(this.rightEyePt);
    const mid = [0, -0.14, 0.72];
    const gx = clamp((g.dx || 0) * 1.45, -0.95, 0.95);
    const gy = clamp((g.dy || 0) * 1.45, -0.75, 0.75);
    const pMid = project3d(mid);
    const pTip = project3d([mid[0] + gx, mid[1] + gy, mid[2] + 1.1]);

    const eyeDotR = Math.max(2.0, 2.6 * dpr);
    ctx.fillStyle = hexAlpha(this.leftEyeHex, 0.85);
    ctx.beginPath();
    ctx.arc(le.x, le.y, eyeDotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = hexAlpha(this.rightEyeHex, 0.85);
    ctx.beginPath();
    ctx.arc(re.x, re.y, eyeDotR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = hexAlpha(this.vectorHex, 0.92);
    ctx.lineWidth = Math.max(1.3, 1.8 * dpr);
    ctx.beginPath();
    ctx.moveTo(pMid.x, pMid.y);
    ctx.lineTo(pTip.x, pTip.y);
    ctx.stroke();

    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(pTip.x, pTip.y, Math.max(2.2, 2.9 * dpr), 0, Math.PI * 2);
    ctx.fill();

    if (this.readoutEl) {
      const tag = this.hasTexture ? 'TEX' : '3D';
      this.readoutEl.textContent = `${tag} · Y ${this.smoothYaw.toFixed(1)}° · P ${this.smoothPitch.toFixed(1)}° · R ${this.smoothRoll.toFixed(1)}°`;
    }
  }
}

// ---------- Realistic Image-Textured 3D Eye Model Renderer ----------
export class Eye3DRenderer {
  constructor(canvas, readoutEl = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.readoutEl = readoutEl;
    this.view = { orbitX: 0.08, orbitY: -0.18, zoom: 1.05 };
    this.accentHex = '#22d3ee';
    this.vectorHex = '#22d3ee';
    this.smoothGX = 0;
    this.smoothGY = 0;
    this.smoothOpen = 1;
    this.lastGaze = { dx: 0, dy: 0 };
    this.lastEar = 0.3;
    this.lastBlink = false;
    this.hasTexture = false;

    // Offscreen eye crop texture buffer
    this.eyeTex = document.createElement('canvas');
    this.eyeTex.width = 128;
    this.eyeTex.height = 128;
    this.eyeTexCtx = this.eyeTex.getContext('2d');

    attachOrbitControls(canvas, this.view, () =>
      this.render(this.lastGaze, this.lastEar, this.lastBlink)
    );
  }

  setColors({ accent, vector }) {
    if (accent) this.accentHex = accent;
    if (vector) this.vectorHex = vector;
  }

  resetView() {
    this.view.orbitX = 0.08;
    this.view.orbitY = -0.18;
    this.view.zoom = 1.05;
    this.render(this.lastGaze, this.lastEar, this.lastBlink);
  }

  _updateEyeTexture(sourceCanvas, srcW, srcH, tracking) {
    if (!sourceCanvas || srcW < 16 || srcH < 16 || !tracking) return;
    const anchor = tracking.leftEye || tracking.eye || tracking.rightEye;
    if (!anchor) return;
    try {
      let patchSize = Math.min(srcW, srcH) * 0.14;
      if (tracking.leftEye && tracking.rightEye) {
        const ipd = Math.hypot(
          (tracking.rightEye.x - tracking.leftEye.x) * srcW,
          (tracking.rightEye.y - tracking.leftEye.y) * srcH
        );
        if (ipd > 10) patchSize = ipd * 0.56;
      }
      patchSize = clamp(patchSize, 24, Math.min(srcW, srcH) * 0.45);
      const sx = clamp(anchor.x * srcW - patchSize * 0.5, 0, Math.max(0, srcW - patchSize));
      const sy = clamp(anchor.y * srcH - patchSize * 0.5, 0, Math.max(0, srcH - patchSize));

      this.eyeTexCtx.drawImage(
        sourceCanvas,
        sx,
        sy,
        patchSize,
        patchSize,
        0,
        0,
        this.eyeTex.width,
        this.eyeTex.height
      );
      this.hasTexture = true;
    } catch {
      this.hasTexture = false;
    }
  }

  render(gaze = null, ear = 0.3, isBlink = false, sourceCanvas = null, srcW = 0, srcH = 0, tracking = null) {
    const dpr = syncCanvasDPR(this.canvas);
    if (!dpr) return;

    const g = gaze || this.lastGaze;
    this.lastGaze = g;
    this.lastEar = Number.isFinite(ear) ? ear : 0.3;
    this.lastBlink = Boolean(isBlink);

    if (sourceCanvas && srcW > 0 && srcH > 0 && tracking) {
      this._updateEyeTexture(sourceCanvas, srcW, srcH, tracking);
    }

    const targetGX = clamp((g.dx || 0) * 1.9, -0.78, 0.78);
    const targetGY = clamp((g.dy || 0) * 1.9, -0.62, 0.62);
    const targetOpen = this.lastBlink ? 0.08 : clamp((this.lastEar - 0.14) / 0.22, 0.15, 1.0);

    this.smoothGX += (targetGX - this.smoothGX) * 0.28;
    this.smoothGY += (targetGY - this.smoothGY) * 0.28;
    this.smoothOpen += (targetOpen - this.smoothOpen) * 0.32;

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const bg = ctx.createRadialGradient(cw * 0.5, ch * 0.45, Math.min(cw, ch) * 0.06, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.65);
    bg.addColorStop(0, '#0c1c2c');
    bg.addColorStop(1, '#040a10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const scale = Math.min(cw, ch) * 0.36 * this.view.zoom;
    const eyeRx = this.smoothGY * 0.72;
    const eyeRy = this.smoothGX * 0.85;

    const projectEye = (pt) => {
      const local = rotatePoint(pt, eyeRx, eyeRy, 0);
      const orbited = rotatePoint(local, this.view.orbitX, this.view.orbitY, 0);
      return projectPoint(orbited, cw, ch, scale, 3.8);
    };
    const projectOrbit = (pt) => {
      const orbited = rotatePoint(pt, this.view.orbitX, this.view.orbitY, 0);
      return projectPoint(orbited, cw, ch, scale, 3.8);
    };

    // Realistic shaded eyeball sclera sphere
    const center = projectOrbit([0, 0, 0]);
    const sphereR = scale * 0.96;

    const scleraGrad = ctx.createRadialGradient(
      center.x - sphereR * 0.28,
      center.y - sphereR * 0.28,
      sphereR * 0.08,
      center.x,
      center.y,
      sphereR
    );
    scleraGrad.addColorStop(0, '#f4f7fb');
    scleraGrad.addColorStop(0.55, '#cbd5e1');
    scleraGrad.addColorStop(0.84, '#64748b');
    scleraGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = scleraGrad;
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle anatomical scleral micro-veins around the outer rim
    ctx.save();
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(185, 72, 72, 0.16)';
    ctx.lineWidth = Math.max(0.6, 0.7 * dpr);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const sx = center.x + Math.cos(a) * sphereR * 1.02;
      const sy = center.y + Math.sin(a) * sphereR * 1.02;
      const mx = center.x + Math.cos(a + 0.12) * sphereR * 0.78;
      const my = center.y + Math.sin(a + 0.12) * sphereR * 0.78;
      const ex = center.x + Math.cos(a - 0.06) * sphereR * 0.56;
      const ey = center.y + Math.sin(a - 0.06) * sphereR * 0.56;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
    }

    // Subtle latitude/longitude grid for 3D tracking feedback
    ctx.strokeStyle = hexAlpha(this.accentHex, 0.14);
    ctx.lineWidth = Math.max(0.6, 0.7 * dpr);
    for (let j = 0; j < 6; j++) {
      const th = (j / 6) * Math.PI * 2;
      ctx.beginPath();
      for (let i = 0; i <= 18; i++) {
        const phi = (i / 18) * Math.PI;
        const p = projectEye([
          Math.sin(phi) * Math.cos(th) * 0.95,
          Math.cos(phi) * 0.95,
          Math.sin(phi) * Math.sin(th) * 0.95,
        ]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    // Iris dome projected onto the front pole (+Z)
    const irisCenter = projectEye([0, 0, 0.92]);
    const irisPath = (radius, zDepth) => {
      ctx.beginPath();
      const segs = 32;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const p = projectEye([Math.cos(a) * radius, Math.sin(a) * radius, zDepth]);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
    };

    if (irisCenter.z > -0.22) {
      // Dark outer limbal ring base
      irisPath(0.46, 0.84);
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      // Clip inside iris and map the REAL video eye texture crop
      ctx.save();
      irisPath(0.43, 0.86);
      ctx.clip();

      if (this.hasTexture) {
        // Compute projected iris axis endpoints to warp the live eye texture with perspective
        const pRight = projectEye([0.43, 0, 0.86]);
        const pDown = projectEye([0, 0.43, 0.86]);
        const ux = pRight.x - irisCenter.x;
        const uy = pRight.y - irisCenter.y;
        const vx = pDown.x - irisCenter.x;
        const vy = pDown.y - irisCenter.y;
        ctx.save();
        ctx.transform(ux / 34, uy / 34, vx / 34, vy / 34, irisCenter.x, irisCenter.y);
        ctx.drawImage(this.eyeTex, -64, -64, 128, 128);
        ctx.restore();

        // Subtle curved corneal glass tint & accent ring
        const corneaTint = ctx.createRadialGradient(
          irisCenter.x - sphereR * 0.08,
          irisCenter.y - sphereR * 0.08,
          sphereR * 0.05,
          irisCenter.x,
          irisCenter.y,
          sphereR * 0.46
        );
        corneaTint.addColorStop(0, 'rgba(255,255,255,0.12)');
        corneaTint.addColorStop(0.75, hexAlpha(this.accentHex, 0.12));
        corneaTint.addColorStop(1, 'rgba(5,13,20,0.48)');
        ctx.fillStyle = corneaTint;
        ctx.fillRect(center.x - sphereR, center.y - sphereR, sphereR * 2, sphereR * 2);
      } else {
        // Realistic procedural iris fallback when no frame is loaded yet
        const irisGrad = ctx.createRadialGradient(
          irisCenter.x,
          irisCenter.y,
          sphereR * 0.08,
          irisCenter.x,
          irisCenter.y,
          sphereR * 0.44
        );
        irisGrad.addColorStop(0, '#0f172a');
        irisGrad.addColorStop(0.45, hexAlpha(this.accentHex, 0.92));
        irisGrad.addColorStop(0.85, hexAlpha(this.accentHex, 0.45));
        irisGrad.addColorStop(1, '#091520');
        ctx.fillStyle = irisGrad;
        ctx.fillRect(center.x - sphereR, center.y - sphereR, sphereR * 2, sphereR * 2);
      }

      // Dilating pupil core
      const pupilR = clamp(0.18 + (1 - this.smoothOpen) * 0.05, 0.13, 0.24);
      irisPath(pupilR, 0.92);
      ctx.fillStyle = this.hasTexture ? 'rgba(4, 8, 14, 0.82)' : '#04080e';
      ctx.fill();
      ctx.restore();

      // Subtle glowing limbal border
      irisPath(0.43, 0.86);
      ctx.strokeStyle = hexAlpha(this.accentHex, 0.72);
      ctx.lineWidth = Math.max(1.0, 1.3 * dpr);
      ctx.stroke();

      // Dual glossy corneal catchlights
      const spec1 = projectEye([-0.14, -0.14, 0.96]);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(spec1.x, spec1.y, Math.max(2.0, 2.7 * dpr), 0, Math.PI * 2);
      ctx.fill();

      const spec2 = projectEye([0.11, 0.12, 0.95]);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.beginPath();
      ctx.arc(spec2.x, spec2.y, Math.max(1.0, 1.4 * dpr), 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft sphere vignette shadow for depth
    const rimShade = ctx.createRadialGradient(
      center.x - sphereR * 0.18,
      center.y - sphereR * 0.18,
      sphereR * 0.62,
      center.x,
      center.y,
      sphereR
    );
    rimShade.addColorStop(0, 'rgba(0,0,0,0)');
    rimShade.addColorStop(1, 'rgba(2,8,14,0.62)');
    ctx.fillStyle = rimShade;
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR, 0, Math.PI * 2);
    ctx.fill();

    // Curved upper & lower eyelids responding to EAR / blink
    const lidAmount = 1 - this.smoothOpen;
    if (lidAmount > 0.03) {
      const upperY = center.y - sphereR + lidAmount * sphereR * 1.15;
      const lowerY = center.y + sphereR - lidAmount * sphereR * 0.85;
      const lidGrad = ctx.createLinearGradient(0, center.y - sphereR, 0, center.y + sphereR);
      lidGrad.addColorStop(0, '#1e2c3a');
      lidGrad.addColorStop(1, '#0b1622');
      ctx.fillStyle = lidGrad;

      // Upper eyelid curve
      ctx.beginPath();
      ctx.moveTo(center.x - sphereR - 6, center.y - sphereR - 6);
      ctx.lineTo(center.x + sphereR + 6, center.y - sphereR - 6);
      ctx.lineTo(center.x + sphereR + 6, upperY);
      ctx.quadraticCurveTo(center.x, upperY + sphereR * 0.22 * (1 - lidAmount), center.x - sphereR - 6, upperY);
      ctx.closePath();
      ctx.fill();

      // Lower eyelid curve
      ctx.beginPath();
      ctx.moveTo(center.x - sphereR - 6, center.y + sphereR + 6);
      ctx.lineTo(center.x + sphereR + 6, center.y + sphereR + 6);
      ctx.lineTo(center.x + sphereR + 6, lowerY);
      ctx.quadraticCurveTo(center.x, lowerY - sphereR * 0.14 * (1 - lidAmount), center.x - sphereR - 6, lowerY);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Gaze direction ray protruding from pupil center
    const rayStart = projectEye([0, 0, 0.94]);
    const rayEnd = projectEye([0, 0, 1.92]);
    ctx.strokeStyle = this.vectorHex;
    ctx.lineWidth = Math.max(1.5, 2.0 * dpr);
    ctx.beginPath();
    ctx.moveTo(rayStart.x, rayStart.y);
    ctx.lineTo(rayEnd.x, rayEnd.y);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(rayEnd.x, rayEnd.y, Math.max(2.5, 3.1 * dpr), 0, Math.PI * 2);
    ctx.fill();

    // Outer orbital ring
    ctx.strokeStyle = hexAlpha(this.accentHex, 0.55);
    ctx.lineWidth = Math.max(1.0, 1.2 * dpr);
    ctx.beginPath();
    ctx.arc(center.x, center.y, sphereR + 1.5 * dpr, 0, Math.PI * 2);
    ctx.stroke();

    if (this.readoutEl) {
      const tag = this.hasTexture ? 'TEX' : '3D';
      const degH = (this.smoothGX * 32).toFixed(1);
      const degV = (this.smoothGY * 26).toFixed(1);
      this.readoutEl.textContent = `${tag} · H ${degH}° · V ${degV}° · EAR ${this.lastEar.toFixed(2)}`;
    }
  }
}

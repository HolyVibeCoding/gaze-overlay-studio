// MediaRecorder API wrapper supporting BOTH composite canvas export AND
// live webcam / front-camera capture with safe track cleanup, error handling,
// audio track fallback, and mobile-safe Blob URL revocation.

export class CanvasRecorder {
  constructor() {
    this.recorder = null;
    this.canvasStream = null;
    this.audioStream = null;
    this.externalStream = null;
    this.combinedStream = null;
    this.chunks = [];
    this.isRecording = false;
    this.hasAudio = false;
    this.mode = 'composite'; // 'composite' | 'camera'
    this.startedAt = 0;
    this.mimeType = CanvasRecorder.detectMimeType(true);
  }

  static isSupported() {
    return typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined';
  }

  static isCanvasSupported() {
    return (
      CanvasRecorder.isSupported() &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  static isCameraSupported() {
    return (
      CanvasRecorder.isSupported() &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
    );
  }

  static detectMimeType(includeAudio = true) {
    if (!CanvasRecorder.isSupported()) return '';
    const candidates = includeAudio
      ? [
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp9',
          'video/webm;codecs=vp8',
          'video/webm',
          'video/mp4',
        ]
      : [
          'video/webm;codecs=vp9',
          'video/webm;codecs=vp8',
          'video/webm',
          'video/mp4',
        ];
    for (const mime of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) return mime;
      } catch {
        // continue
      }
    }
    return '';
  }

  _stopTracks() {
    for (const s of [this.canvasStream, this.audioStream, this.externalStream, this.combinedStream]) {
      if (!s) continue;
      try {
        for (const track of s.getTracks()) {
          track.stop();
        }
      } catch {
        // ignore track stop errors
      }
    }
    this.canvasStream = null;
    this.audioStream = null;
    this.externalStream = null;
    this.combinedStream = null;
    this.hasAudio = false;
  }

  _beginRecorder(stream, onError) {
    const activeMime = CanvasRecorder.detectMimeType(this.hasAudio);
    this.mimeType = activeMime;
    const opts = activeMime
      ? { mimeType: activeMime, videoBitsPerSecond: 4_000_000 }
      : {};

    this.chunks = [];
    try {
      this.recorder = new MediaRecorder(stream, opts);
    } catch {
      try {
        this.recorder = new MediaRecorder(stream);
        this.mimeType = this.recorder.mimeType || '';
      } catch (fallbackErr) {
        this.chunks = [];
        this.isRecording = false;
        this.recorder = null;
        this._stopTracks();
        throw fallbackErr;
      }
    }

    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };

    this.recorder.onerror = (event) => {
      const err = event?.error || new Error('MediaRecorder encountered an encoding error.');
      this.chunks = [];
      this.isRecording = false;
      this.recorder = null;
      this._stopTracks();
      onError?.(err);
    };

    try {
      this.recorder.start(250);
    } catch (startErr) {
      this.chunks = [];
      this.isRecording = false;
      this.recorder = null;
      this._stopTracks();
      throw startErr;
    }
    this.isRecording = true;
    this.startedAt = performance.now();
  }

  start(canvas, fps = 30, options = {}) {
    if (!CanvasRecorder.isCanvasSupported()) {
      throw new Error('Canvas MediaRecorder capture is not supported in this browser.');
    }
    if (this.isRecording) return;

    const { audioEl = null, onError = null } = options;
    this.mode = 'composite';
    this.canvasStream = canvas.captureStream(fps);
    const tracks = [...this.canvasStream.getVideoTracks()];
    this.hasAudio = false;

    if (audioEl && !audioEl.muted) {
      try {
        const cap =
          typeof audioEl.captureStream === 'function'
            ? audioEl.captureStream()
            : typeof audioEl.mozCaptureStream === 'function'
              ? audioEl.mozCaptureStream()
              : null;
        if (cap) {
          const audioTracks = cap.getAudioTracks();
          if (audioTracks.length > 0) {
            this.audioStream = cap;
            tracks.push(audioTracks[0]);
            this.hasAudio = true;
          }
        }
      } catch {
        // Fallback silently to video-only recording
      }
    }

    this.combinedStream = new MediaStream(tracks);
    this._beginRecorder(this.combinedStream, onError);
  }

  startStream(stream, options = {}) {
    if (!CanvasRecorder.isSupported()) {
      throw new Error('MediaRecorder API is not supported in this browser.');
    }
    if (this.isRecording) return;
    if (!stream) {
      throw new Error('No camera media stream available.');
    }

    const { onError = null } = options;
    this.mode = 'camera';
    this.externalStream = stream;
    this.hasAudio = stream.getAudioTracks().length > 0;
    this._beginRecorder(stream, onError);
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.isRecording || !this.recorder) {
        this._stopTracks();
        resolve(null);
        return;
      }

      const rec = this.recorder;
      const mime = rec.mimeType || this.mimeType || 'video/webm';
      const hadAudio = this.hasAudio;
      const mode = this.mode;

      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: mime });
        this.chunks = [];
        this.isRecording = false;
        this.recorder = null;
        this._stopTracks();
        resolve({ blob, mime, hasAudio: hadAudio, mode });
      };

      try {
        rec.stop();
      } catch {
        this.chunks = [];
        this.isRecording = false;
        this.recorder = null;
        this._stopTracks();
        resolve(null);
      }
    });
  }

  elapsedMs() {
    if (!this.isRecording) return 0;
    return performance.now() - this.startedAt;
  }
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 30_000);
}

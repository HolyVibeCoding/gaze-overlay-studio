import {
  APP_CONFIG,
  ACCENT_PRESETS,
  PERF_PRESETS,
  DEFAULT_SETTINGS,
  getAccentPreset,
  hexToRgb,
  normalizeHex,
} from './config.js?v=1.3.0';
import { KeyframeStore } from './keyframes.js?v=1.3.0';
import { drawGazeOverlay } from './overlay.js?v=1.3.0';
import { AutoGazeTracker } from './tracker.js?v=1.3.0';
import { EyeDetailRenderer, MovementChartRenderer } from './telemetry.js?v=1.3.0';
import { Face3DRenderer, Eye3DRenderer } from './models3d.js?v=1.3.0';
import { DebugConsole } from './debugConsole.js?v=1.3.0';
import { CanvasRecorder, triggerDownload } from './exporter.js?v=1.3.0';
import { DemoScenePlayer, seedDemoKeyframes, DEMO_WIDTH, DEMO_HEIGHT } from './demo.js?v=1.3.0';
import { createTranslator } from './i18n.js?v=1.3.0';

const FRAME_STEP = 1 / APP_CONFIG.defaultFps;
const VALID_TABS = new Set(['tracking', 'performance', 'export', 'general']);
const VALID_MODES = new Set(['auto', 'manual', 'keyframes']);
const VALID_EYE_VIEWS = new Set(['both', 'left', 'right']);
const VALID_INTERP = new Set(['smooth', 'linear', 'step']);
const VALID_REC_SOURCES = new Set(['composite', 'camera']);
const VALID_FILTERS = new Set(['one-euro', 'kalman', 'ema']);

const CAL_POINTS = [
  { x: 0.5, y: 0.5 },
  { x: 0.16, y: 0.2 },
  { x: 0.84, y: 0.2 },
  { x: 0.16, y: 0.8 },
  { x: 0.84, y: 0.8 },
];

let settingsCache = null;

function loadSettings() {
  if (settingsCache) return { ...settingsCache };
  try {
    let raw = localStorage.getItem(APP_CONFIG.storageKey);
    if (!raw && Array.isArray(APP_CONFIG.legacyStorageKeys)) {
      for (const k of APP_CONFIG.legacyStorageKeys) {
        raw = localStorage.getItem(k);
        if (raw) break;
      }
    }
    if (!raw) {
      settingsCache = { ...DEFAULT_SETTINGS };
      return { ...settingsCache };
    }
    const parsed = JSON.parse(raw);
    settingsCache = parsed && typeof parsed === 'object'
      ? { ...DEFAULT_SETTINGS, ...parsed }
      : { ...DEFAULT_SETTINGS };
    return { ...settingsCache };
  } catch {
    settingsCache = { ...DEFAULT_SETTINGS };
    return { ...settingsCache };
  }
}

function saveSettings(partial) {
  try {
    if (!settingsCache) loadSettings();
    settingsCache = { ...settingsCache, ...partial };
    localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(settingsCache));
  } catch {
    // ignore quota / private browsing errors
  }
}

function clearSettings() {
  settingsCache = { ...DEFAULT_SETTINGS };
  try {
    localStorage.removeItem(APP_CONFIG.storageKey);
    if (Array.isArray(APP_CONFIG.legacyStorageKeys)) {
      for (const k of APP_CONFIG.legacyStorageKeys) localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

const initialSettings = loadSettings();
const i18n = createTranslator(initialSettings.lang);
const { t } = i18n;

// DOM references
const el = {
  startScreen: document.getElementById('startScreen'),
  startDropZone: document.getElementById('startDropZone'),
  btnStartApp: document.getElementById('btnStartApp'),
  btnStartDemo: document.getElementById('btnStartDemo'),
  btnBrandHome: document.getElementById('btnBrandHome'),

  video: document.getElementById('videoEl'),
  cameraPreview: document.getElementById('cameraPreviewEl'),
  overlayCanvas: document.getElementById('overlayCanvas'),
  stageContainer: document.getElementById('stageContainer'),
  emptyState: document.getElementById('emptyState'),
  stageHud: document.getElementById('stageHud'),
  hudTapPill: document.getElementById('hudTapPill'),
  hudTrackingPill: document.getElementById('hudTrackingPill'),
  recBadge: document.getElementById('recBadge'),
  recTimer: document.getElementById('recTimer'),
  toast: document.getElementById('toast'),

  statusPill: document.getElementById('statusPill'),
  statusText: document.getElementById('statusText'),
  statusFps: document.getElementById('statusFps'),
  statusErrFlag: document.getElementById('statusErrFlag'),

  fileInput: document.getElementById('videoFileInput'),
  btnLoadDemo: document.getElementById('btnLoadDemo'),
  btnLoadDemoDrawer: document.getElementById('btnLoadDemoDrawer'),
  btnLangToggle: document.getElementById('btnLangToggle'),
  btnRecord: document.getElementById('btnRecord'),
  recordLabel: document.getElementById('recordLabel'),
  btnRecordDrawer: document.getElementById('btnRecordDrawer'),
  recordDrawerLabel: document.getElementById('recordDrawerLabel'),
  btnDrawerToggle: document.getElementById('btnDrawerToggle'),
  btnDrawerClose: document.getElementById('btnDrawerClose'),
  controlDrawer: document.getElementById('controlDrawer'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),

  btnPrevFrame: document.getElementById('btnPrevFrame'),
  btnPlayPause: document.getElementById('btnPlayPause'),
  btnNextFrame: document.getElementById('btnNextFrame'),
  iconPlay: document.getElementById('iconPlay'),
  iconPause: document.getElementById('iconPause'),
  currentTimeLabel: document.getElementById('currentTimeLabel'),
  durationLabel: document.getElementById('durationLabel'),
  timelineTrack: document.getElementById('timelineTrack'),
  timelineProgress: document.getElementById('timelineProgress'),
  timelinePlayhead: document.getElementById('timelinePlayhead'),
  keyframeMarkers: document.getElementById('keyframeMarkers'),
  btnTapEye: document.getElementById('btnTapEye'),
  btnTapTarget: document.getElementById('btnTapTarget'),
  btnTapPoint: document.getElementById('btnTapPoint'),
  btnTapLine: document.getElementById('btnTapLine'),
  btnAnnotUndo: document.getElementById('btnAnnotUndo'),
  btnAnnotClear: document.getElementById('btnAnnotClear'),
  btnStartRecordCam: document.getElementById('btnStartRecordCam'),
  btnEmptyRecordCam: document.getElementById('btnEmptyRecordCam'),
  btnFace3dWire: document.getElementById('btnFace3dWire'),
  speedSelect: document.getElementById('speedSelect'),

  eyeDetailCanvas: document.getElementById('eyeDetailCanvas'),
  eyeCoordOverlay: document.getElementById('eyeCoordOverlay'),
  eyeEngineTag: document.getElementById('eyeEngineTag'),
  btnEyeBoth: document.getElementById('btnEyeBoth'),
  btnEyeLeft: document.getElementById('btnEyeLeft'),
  btnEyeRight: document.getElementById('btnEyeRight'),
  btnDrawerEyeBoth: document.getElementById('btnDrawerEyeBoth'),
  btnDrawerEyeLeft: document.getElementById('btnDrawerEyeLeft'),
  btnDrawerEyeRight: document.getElementById('btnDrawerEyeRight'),
  zoomRange: document.getElementById('zoomRange'),
  zoomReadout: document.getElementById('zoomReadout'),
  movementChartCanvas: document.getElementById('movementChartCanvas'),
  valH: document.getElementById('valH'),
  valV: document.getElementById('valV'),
  valStateTag: document.getElementById('valStateTag'),
  valConfTag: document.getElementById('valConfTag'),
  valStabTag: document.getElementById('valStabTag'),
  valLatTag: document.getElementById('valLatTag'),
  chartScaleTag: document.getElementById('chartScaleTag'),

  btnToggle3d: document.getElementById('btnToggle3d'),
  models3dBody: document.getElementById('models3dBody'),
  face3dCanvas: document.getElementById('face3dCanvas'),
  face3dReadout: document.getElementById('face3dReadout'),
  btnResetFace3d: document.getElementById('btnResetFace3d'),
  eye3dCanvas: document.getElementById('eye3dCanvas'),
  eye3dReadout: document.getElementById('eye3dReadout'),
  btnResetEye3d: document.getElementById('btnResetEye3d'),

  btnToggleConsole: document.getElementById('btnToggleConsole'),
  consoleBody: document.getElementById('consoleBody'),
  debugConsoleList: document.getElementById('debugConsoleList'),
  btnConsolePause: document.getElementById('btnConsolePause'),
  btnConsoleClear: document.getElementById('btnConsoleClear'),
  btnConsoleCopy: document.getElementById('btnConsoleCopy'),
  btnConsoleJson: document.getElementById('btnConsoleJson'),
  btnConsoleTxt: document.getElementById('btnConsoleTxt'),

  btnDrawerAuto: document.getElementById('btnDrawerAuto'),
  btnDrawerManual: document.getElementById('btnDrawerManual'),
  btnDrawerKeyframes: document.getElementById('btnDrawerKeyframes'),
  autoStatusText: document.getElementById('autoStatusText'),
  autoOptions: document.getElementById('autoOptions'),
  perfModeSelect: document.getElementById('perfModeSelect'),
  chkSkipPaused: document.getElementById('chkSkipPaused'),
  chkShowFps: document.getElementById('chkShowFps'),
  filterTypeSelect: document.getElementById('filterTypeSelect'),
  gainXRange: document.getElementById('gainXRange'),
  gainXReadout: document.getElementById('gainXReadout'),
  gainYRange: document.getElementById('gainYRange'),
  gainYReadout: document.getElementById('gainYReadout'),
  deadzoneRange: document.getElementById('deadzoneRange'),
  deadzoneReadout: document.getElementById('deadzoneReadout'),
  smoothRange: document.getElementById('smoothRange'),
  smoothReadout: document.getElementById('smoothReadout'),
  tremorRange: document.getElementById('tremorRange'),
  tremorReadout: document.getElementById('tremorReadout'),
  driftRange: document.getElementById('driftRange'),
  driftReadout: document.getElementById('driftReadout'),
  chkInvertY: document.getElementById('chkInvertY'),
  btnCalibrateCenter: document.getElementById('btnCalibrateCenter'),
  btnCalibrate5pt: document.getElementById('btnCalibrate5pt'),
  btnReseedCenter: document.getElementById('btnReseedCenter'),
  btnClearCalibration: document.getElementById('btnClearCalibration'),
  btnRetryWasm: document.getElementById('btnRetryWasm'),
  btnClearTargetOverride: document.getElementById('btnClearTargetOverride'),

  diagState: document.getElementById('diagState'),
  diagEngine: document.getElementById('diagEngine'),
  diagDelegate: document.getElementById('diagDelegate'),
  diagWasm: document.getElementById('diagWasm'),
  diagLatency: document.getElementById('diagLatency'),
  diagConf: document.getElementById('diagConf'),
  diagStab: document.getElementById('diagStab'),
  diagErrorBox: document.getElementById('diagErrorBox'),
  diagErrorText: document.getElementById('diagErrorText'),

  chkShowVector: document.getElementById('chkShowVector'),
  chkShowLabel: document.getElementById('chkShowLabel'),
  chkShowReticles: document.getElementById('chkShowReticles'),
  chkShowIpAxis: document.getElementById('chkShowIpAxis'),
  chkShowEyelids: document.getElementById('chkShowEyelids'),
  chkShowLandmarks: document.getElementById('chkShowLandmarks'),
  chkShowFaceMesh: document.getElementById('chkShowFaceMesh'),
  lineThicknessRange: document.getElementById('lineThicknessRange'),
  lineThicknessReadout: document.getElementById('lineThicknessReadout'),
  pointSizeRange: document.getElementById('pointSizeRange'),
  pointSizeReadout: document.getElementById('pointSizeReadout'),
  overlayOpacityRange: document.getElementById('overlayOpacityRange'),
  overlayOpacityReadout: document.getElementById('overlayOpacityReadout'),
  colLeftEye: document.getElementById('colLeftEye'),
  colRightEye: document.getElementById('colRightEye'),
  colLandmarks: document.getElementById('colLandmarks'),
  colVector: document.getElementById('colVector'),
  recSourceSelect: document.getElementById('recSourceSelect'),
  chkAutoLoadRec: document.getElementById('chkAutoLoadRec'),
  chkBurnTelemetry: document.getElementById('chkBurnTelemetry'),
  chkCaptureAudio: document.getElementById('chkCaptureAudio'),
  glowRange: document.getElementById('glowRange'),
  reticleScaleRange: document.getElementById('reticleScaleRange'),

  kfEyeCount: document.getElementById('kfEyeCount'),
  kfTargetCount: document.getElementById('kfTargetCount'),
  btnAddKeyframe: document.getElementById('btnAddKeyframe'),
  btnDeleteKeyframe: document.getElementById('btnDeleteKeyframe'),
  btnClearKeyframes: document.getElementById('btnClearKeyframes'),
  btnExportJson: document.getElementById('btnExportJson'),
  importJsonInput: document.getElementById('importJsonInput'),
  interpSelect: document.getElementById('interpSelect'),

  metaSource: document.getElementById('metaSource'),
  metaRes: document.getElementById('metaRes'),
  metaFps: document.getElementById('metaFps'),
  metaTrackFps: document.getElementById('metaTrackFps'),
  metaRec: document.getElementById('metaRec'),
  metaAudio: document.getElementById('metaAudio'),

  accentPicker: document.getElementById('accentPicker'),
  customAccentColor: document.getElementById('customAccentColor'),
  customAccentHex: document.getElementById('customAccentHex'),
  customAccentRgb: document.getElementById('customAccentRgb'),
  btnResetSettings: document.getElementById('btnResetSettings'),
  githubRepoLink: document.getElementById('githubRepoLink'),

  calModal: document.getElementById('calModal'),
  calStepLabel: document.getElementById('calStepLabel'),
  calTargetDot: document.getElementById('calTargetDot'),
  btnCalCapture: document.getElementById('btnCalCapture'),
  btnCalCancel: document.getElementById('btnCalCancel'),

  recPreviewModal: document.getElementById('recPreviewModal'),
  recPreviewVideo: document.getElementById('recPreviewVideo'),
  recMetaText: document.getElementById('recMetaText'),
  btnDownloadRecording: document.getElementById('btnDownloadRecording'),
  btnCloseRecModal: document.getElementById('btnCloseRecModal'),
  btnDismissRecModal: document.getElementById('btnDismissRecModal'),
};

const overlayCtx = el.overlayCanvas.getContext('2d');
const keyframes = new KeyframeStore();
const tracker = new AutoGazeTracker();
const recorder = new CanvasRecorder();
const demoPlayer = new DemoScenePlayer();

const eyeDetail = new EyeDetailRenderer(el.eyeDetailCanvas, el.eyeCoordOverlay, el.eyeEngineTag);
const chart = new MovementChartRenderer(
  el.movementChartCanvas,
  el.valH,
  el.valV,
  el.chartScaleTag,
  (u) => {
    if (!state.hasMedia) return;
    seekTo(u * getDuration());
  }
);

const face3d = new Face3DRenderer(el.face3dCanvas, el.face3dReadout);
const eye3d = new Eye3DRenderer(el.eye3dCanvas, el.eye3dReadout);
const debugConsole = new DebugConsole(el.debugConsoleList);

// App state
const state = {
  hasMedia: false,
  sourceType: 'none', // 'none' | 'video' | 'demo'
  sourceName: 'None',
  videoUrl: null,
  trackingMode: 'auto',
  perfMode: 'balanced',
  eyeView: 'both',
  tapTarget: 'eye',
  activeTab: 'tracking',
  accentColor: 'cyan',
  customAccentHex: '#22d3ee',
  accentHex: '#22d3ee',
  skipPausedRedraw: true,
  showFps: true,
  captureAudio: false,
  autoLoadRecording: true,
  recordSource: 'composite',
  consoleOpen: false,
  models3dOpen: true,
  calStep: -1,
  calSamples: [],
  isCameraRecording: false,
  manualEye: { x: 0.45, y: 0.42 },
  manualTarget: { x: 0.62, y: 0.46 },
  autoTargetOverride: null,
  annotations: { visible: true, points: [], lines: [], nextId: 1 },
  pendingLinePointId: null,
  draggingAnnotPointId: null,
  annotHistory: [],
  isPointerDown: false,
  isTimelineScrubbing: false,
  lastTracking: null,
  lastTimeRendered: -1,
  lastDetectTime: -1,
  rawFrameTime: -1,
  needsFrameSync: false,
  forceRender: true,
  lastDragSeedTs: 0,
  detectTimer: null,
  fpsFrames: 0,
  fpsLastTs: performance.now(),
  trackFrames: 0,
  trackFpsLastTs: performance.now(),
  lastTrackFpsStr: '—',
  toastTimer: null,
  recordedBlob: null,
  recordedUrl: null,
  recordedFilename: 'gaze-overlay.webm',
};

const rawFrameCanvas = document.createElement('canvas');
const rawFrameCtx = rawFrameCanvas.getContext('2d');

const recordCanvas = document.createElement('canvas');
const recordCtx = recordCanvas.getContext('2d');

function buildAccentPicker() {
  if (!el.accentPicker) return;
  el.accentPicker.innerHTML = '';
  for (const preset of ACCENT_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'accent-swatch';
    btn.setAttribute('data-accent', preset.id);
    btn.setAttribute('title', t(preset.labelKey));
    btn.setAttribute('aria-label', t(preset.labelKey));
    btn.style.setProperty('--swatch-color', preset.hex);
    btn.addEventListener('click', () => {
      applyAccentColor(preset.id, true);
      showToast(t('toastAccentChanged', { label: t(preset.labelKey) }));
    });
    el.accentPicker.appendChild(btn);
  }
}

function applyAccentColor(id, persist = false, customHex = null) {
  const nextHex = customHex ? normalizeHex(customHex, state.customAccentHex) : state.customAccentHex;
  state.customAccentHex = nextHex;
  const preset = getAccentPreset(id, nextHex);
  state.accentColor = preset.id;
  state.accentHex = preset.hex;

  const root = document.documentElement.style;
  root.setProperty('--accent', preset.hex);
  root.setProperty('--accent-strong', preset.strong);
  root.setProperty('--accent-dim', preset.dim);
  root.setProperty('--accent-border', preset.border);
  root.setProperty('--accent-glow', preset.glow);

  eyeDetail.setAccentColor(preset.hex);
  chart.setAccentColor(preset.hex);
  face3d.setColors({
    accent: preset.hex,
    leftEye: el.colLeftEye?.value,
    rightEye: el.colRightEye?.value,
    vector: el.colVector?.value,
  });
  eye3d.setColors({ accent: preset.hex, vector: el.colVector?.value });

  if (el.customAccentColor) el.customAccentColor.value = preset.hex;
  if (el.customAccentHex) el.customAccentHex.value = preset.hex;
  if (el.customAccentRgb) {
    const { r, g, b } = hexToRgb(preset.hex);
    el.customAccentRgb.textContent = `${r},${g},${b}`;
  }

  document.querySelectorAll('.accent-swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-accent') === preset.id);
  });

  if (persist) saveSettings({ accentColor: preset.id, customAccentHex: state.customAccentHex });
  state.forceRender = true;
}

function setModels3dOpen(open, persist = true) {
  state.models3dOpen = Boolean(open);
  if (el.models3dBody) el.models3dBody.hidden = !state.models3dOpen;
  if (el.btnToggle3d) {
    el.btnToggle3d.setAttribute('aria-expanded', String(state.models3dOpen));
    const caret = el.btnToggle3d.querySelector('.aux-caret');
    if (caret) caret.textContent = state.models3dOpen ? '▾' : '▸';
  }
  if (persist) saveSettings({ models3dOpen: state.models3dOpen });
  state.forceRender = true;
}

function setConsoleOpen(open, persist = true) {
  state.consoleOpen = Boolean(open);
  if (el.consoleBody) el.consoleBody.hidden = !state.consoleOpen;
  if (el.btnToggleConsole) {
    el.btnToggleConsole.setAttribute('aria-expanded', String(state.consoleOpen));
    const caret = el.btnToggleConsole.querySelector('.aux-caret');
    if (caret) caret.textContent = state.consoleOpen ? '▾' : '▸';
  }
  if (persist) saveSettings({ consoleOpen: state.consoleOpen });
}

function applySettingsToUI(settings) {
  state.perfMode = PERF_PRESETS[settings.perfMode] ? settings.perfMode : DEFAULT_SETTINGS.perfMode;
  state.trackingMode = VALID_MODES.has(settings.trackingMode) ? settings.trackingMode : DEFAULT_SETTINGS.trackingMode;
  state.eyeView = VALID_EYE_VIEWS.has(settings.eyeView) ? settings.eyeView : DEFAULT_SETTINGS.eyeView;
  state.skipPausedRedraw = Boolean(settings.skipPausedRedraw);
  state.showFps = Boolean(settings.showFps);
  state.captureAudio = Boolean(settings.captureAudio);
  state.autoLoadRecording = Boolean(settings.autoLoadRecording);
  state.recordSource = VALID_REC_SOURCES.has(settings.recordSource) ? settings.recordSource : DEFAULT_SETTINGS.recordSource;
  state.activeTab = VALID_TABS.has(settings.activeTab) ? settings.activeTab : DEFAULT_SETTINGS.activeTab;

  el.colLeftEye.value = normalizeHex(settings.colorLeftEye, DEFAULT_SETTINGS.colorLeftEye);
  el.colRightEye.value = normalizeHex(settings.colorRightEye, DEFAULT_SETTINGS.colorRightEye);
  el.colLandmarks.value = normalizeHex(settings.colorLandmarks, DEFAULT_SETTINGS.colorLandmarks);
  el.colVector.value = normalizeHex(settings.colorVector, DEFAULT_SETTINGS.colorVector);

  applyAccentColor(
    settings.accentColor || DEFAULT_SETTINGS.accentColor,
    false,
    settings.customAccentHex || DEFAULT_SETTINGS.customAccentHex
  );

  el.perfModeSelect.value = state.perfMode;
  el.chkSkipPaused.checked = state.skipPausedRedraw;
  el.chkShowFps.checked = state.showFps;
  el.statusPill.hidden = !state.showFps;

  const filterType = VALID_FILTERS.has(settings.filterType) ? settings.filterType : DEFAULT_SETTINGS.filterType;
  el.filterTypeSelect.value = filterType;
  tracker.setFilterType(filterType);

  const legacyGain = Number.isFinite(Number(settings.gain)) ? Number(settings.gain) : DEFAULT_SETTINGS.gainX;
  const gainX = Number.isFinite(Number(settings.gainX)) ? Number(settings.gainX) : legacyGain;
  const gainY = Number.isFinite(Number(settings.gainY)) ? Number(settings.gainY) : legacyGain;
  const deadzone = Number.isFinite(Number(settings.deadzone)) ? Number(settings.deadzone) : DEFAULT_SETTINGS.deadzone;
  const smooth = Number.isFinite(Number(settings.smoothing)) ? Number(settings.smoothing) : DEFAULT_SETTINGS.smoothing;
  const tremor = Number.isFinite(Number(settings.tremorComp)) ? Number(settings.tremorComp) : DEFAULT_SETTINGS.tremorComp;
  const drift = Number.isFinite(Number(settings.driftComp)) ? Number(settings.driftComp) : DEFAULT_SETTINGS.driftComp;
  const invertY = Boolean(settings.invertY);

  el.gainXRange.value = String(gainX);
  el.gainYRange.value = String(gainY);
  el.deadzoneRange.value = String(deadzone);
  el.smoothRange.value = String(smooth);
  el.tremorRange.value = String(tremor);
  el.driftRange.value = String(drift);
  el.chkInvertY.checked = invertY;

  tracker.setGainX(gainX);
  tracker.setGainY(gainY);
  tracker.setDeadzone(deadzone);
  tracker.setSmoothing(smooth);
  tracker.setTremorComp(tremor);
  tracker.setDriftComp(drift);
  tracker.setInvertY(invertY);
  tracker.setCalibration(
    settings.calOffsetDX || 0,
    settings.calOffsetDY || 0,
    settings.calScaleX || 1,
    settings.calScaleY || 1
  );

  el.gainXReadout.textContent = `${gainX.toFixed(1)}×`;
  el.gainYReadout.textContent = `${gainY.toFixed(1)}×`;
  el.deadzoneReadout.textContent = deadzone.toFixed(3);
  el.smoothReadout.textContent = smooth.toFixed(2);
  el.tremorReadout.textContent = tremor.toFixed(2);
  el.driftReadout.textContent = drift.toFixed(2);

  el.chkShowVector.checked = Boolean(settings.showVector);
  el.chkShowLabel.checked = Boolean(settings.showLabel);
  el.chkShowReticles.checked = Boolean(settings.showReticles);
  el.chkShowIpAxis.checked = settings.showIpAxis !== false;
  el.chkShowEyelids.checked = settings.showEyelids !== false;
  el.chkShowLandmarks.checked = Boolean(settings.showLandmarks);
  el.chkShowFaceMesh.checked = Boolean(settings.showFaceMesh);

  const lineThickness = Number.isFinite(Number(settings.lineThickness)) ? Number(settings.lineThickness) : DEFAULT_SETTINGS.lineThickness;
  const pointSize = Number.isFinite(Number(settings.pointSize)) ? Number(settings.pointSize) : DEFAULT_SETTINGS.pointSize;
  const overlayOpacity = Number.isFinite(Number(settings.overlayOpacity)) ? Number(settings.overlayOpacity) : DEFAULT_SETTINGS.overlayOpacity;

  el.lineThicknessRange.value = String(lineThickness);
  el.pointSizeRange.value = String(pointSize);
  el.overlayOpacityRange.value = String(overlayOpacity);
  el.lineThicknessReadout.textContent = lineThickness.toFixed(1);
  el.pointSizeReadout.textContent = pointSize.toFixed(1);
  el.overlayOpacityReadout.textContent = `${Math.round(overlayOpacity * 100)}%`;

  el.recSourceSelect.value = state.recordSource;
  el.chkAutoLoadRec.checked = state.autoLoadRecording;
  el.chkBurnTelemetry.checked = Boolean(settings.burnTelemetry);
  el.chkCaptureAudio.checked = state.captureAudio;
  el.video.muted = !state.captureAudio;

  const glow = Number.isFinite(Number(settings.glow)) ? Number(settings.glow) : DEFAULT_SETTINGS.glow;
  const reticleScale = Number.isFinite(Number(settings.reticleScale)) ? Number(settings.reticleScale) : DEFAULT_SETTINGS.reticleScale;
  const eyeZoom = Number.isFinite(Number(settings.eyeZoom)) ? Number(settings.eyeZoom) : DEFAULT_SETTINGS.eyeZoom;

  el.glowRange.value = String(glow);
  el.reticleScaleRange.value = String(reticleScale);
  el.zoomRange.value = String(eyeZoom);
  eyeDetail.setZoom(eyeZoom);
  el.zoomReadout.textContent = `${eyeZoom.toFixed(2).replace(/\.00$/, '.0')}×`;

  const interp = VALID_INTERP.has(settings.interpolation) ? settings.interpolation : DEFAULT_SETTINGS.interpolation;
  keyframes.interpolation = interp;
  el.interpSelect.value = interp;

  setModels3dOpen(settings.models3dOpen !== false, false);
  setConsoleOpen(Boolean(settings.consoleOpen), false);
  setEyeView(state.eyeView, false);
  setActiveTab(state.activeTab, false);
  updateAudioMeta();
  updateModeUI();
}

function init() {
  document.querySelectorAll('[data-app-version]').forEach((node) => {
    node.textContent = `v${APP_CONFIG.version}`;
  });
  if (el.githubRepoLink) {
    el.githubRepoLink.href = APP_CONFIG.repoUrl;
  }

  buildAccentPicker();
  applySettingsToUI(initialSettings);

  el.metaRec.textContent = CanvasRecorder.isSupported()
    ? (recorder.mimeType ? recorder.mimeType.split(';')[0] : 'Supported')
    : 'Unsupported';

  applyTranslations();
  bindEvents();
  updateKeyframeUI();
  updateStatusPill('manual', t('statusIdle'), '—');

  requestAnimationFrame(renderLoop);
  scheduleDetectionLoop();
}

function applyTranslations() {
  const lang = i18n.getLang();
  el.btnLangToggle.textContent = lang.toUpperCase();

  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-lang') === lang);
  });

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (key) node.textContent = t(key);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((node) => {
    const key = node.getAttribute('data-i18n-title');
    if (key) node.setAttribute('title', t(key));
  });

  // Update accent swatch tooltips
  for (const preset of ACCENT_PRESETS) {
    const btn = document.querySelector(`.accent-swatch[data-accent="${preset.id}"]`);
    if (btn) {
      btn.setAttribute('title', t(preset.labelKey));
      btn.setAttribute('aria-label', t(preset.labelKey));
    }
  }

  eyeDetail.setNoLockText(t('noEyeLock'));
  chart.setPlaceholderText(t('chartPlaceholder'));
  el.recordLabel.textContent = recorder.isRecording ? t('stop') : t('record');
  el.recordDrawerLabel.textContent = recorder.isRecording ? t('stopRecording') : t('startRecording');

  updateAudioMeta();
  updateModeUI();
  updateDiagnosticsUI();
  state.forceRender = true;
}

function setLanguage(lang) {
  const next = i18n.setLang(lang);
  saveSettings({ lang: next });
  applyTranslations();
}

function cycleLanguage() {
  const langs = APP_CONFIG.supportedLangs;
  const idx = langs.indexOf(i18n.getLang());
  setLanguage(langs[(idx + 1) % langs.length]);
}

function setStartScreenVisible(visible) {
  el.startScreen.hidden = !visible;
}

function setActiveTab(tab, persist = true) {
  const next = VALID_TABS.has(tab) ? tab : 'tracking';
  state.activeTab = next;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-tab') === next;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.hidden = panel.getAttribute('data-panel') !== next;
  });
  if (persist) saveSettings({ activeTab: next });
}

function updateAudioMeta() {
  if (el.metaAudio) {
    el.metaAudio.textContent = state.captureAudio ? t('audioOn') : t('audioOff');
  }
}

function showToast(msg, ms = 3000) {
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, ms);
}

function getDuration() {
  if (state.sourceType === 'demo') return demoPlayer.duration;
  if (state.sourceType === 'video') return Number.isFinite(el.video.duration) ? el.video.duration : 0;
  return 0;
}

function getCurrentTime() {
  if (state.sourceType === 'demo') return demoPlayer.currentTime;
  if (state.sourceType === 'video') return el.video.currentTime || 0;
  return 0;
}

function isPaused() {
  if (state.sourceType === 'demo') return demoPlayer.paused;
  return el.video.paused;
}

function getSourceDims() {
  if (state.sourceType === 'demo') return { w: DEMO_WIDTH, h: DEMO_HEIGHT };
  if (state.sourceType === 'video') return { w: el.video.videoWidth || 0, h: el.video.videoHeight || 0 };
  return { w: 0, h: 0 };
}

function seekTo(timeSec) {
  const dur = getDuration();
  if (dur <= 0) return;
  const clamped = Math.min(dur, Math.max(0, timeSec));
  if (state.sourceType === 'demo') {
    demoPlayer.currentTime = clamped;
  } else if (state.sourceType === 'video') {
    el.video.currentTime = clamped;
    state.needsFrameSync = true;
  }
  tracker.resetForSeek();
  eyeDetail.reset();
  state.lastDetectTime = -1;
  state.forceRender = true;
  syncTimelineUI(clamped, dur);
  chart.markDirty();
}

function togglePlayPause() {
  if (!state.hasMedia) return;
  if (state.sourceType === 'demo') {
    if (demoPlayer.paused) demoPlayer.play();
    else demoPlayer.pause();
  } else {
    if (el.video.paused) el.video.play().catch((err) => showToast(`Playback blocked: ${err.message}`));
    else el.video.pause();
  }
  state.forceRender = true;
  updatePlayButtonIcon();
}

function stepFrame(dir) {
  if (!state.hasMedia) return;
  if (!isPaused()) {
    if (state.sourceType === 'demo') demoPlayer.pause();
    else el.video.pause();
    updatePlayButtonIcon();
  }
  seekTo(getCurrentTime() + dir * FRAME_STEP);
}

function updatePlayButtonIcon() {
  const paused = isPaused();
  el.iconPlay.hidden = !paused;
  el.iconPause.hidden = paused;
}

function refreshPausedOverlay() {
  if (state.trackingMode === 'auto') {
    const reprojected = tracker.reprojectLast();
    if (reprojected) {
      state.lastTracking = state.autoTargetOverride
        ? {
            ...reprojected,
            target: state.autoTargetOverride,
            dx: state.autoTargetOverride.x - reprojected.eye.x,
            dy: state.autoTargetOverride.y - reprojected.eye.y,
          }
        : reprojected;
    }
  }
  state.forceRender = true;
  chart.markDirty();
}

async function initAutoTracker(forceRetry = false) {
  if (forceRetry && tracker.mpStatus === 'unavailable') {
    tracker.mpStatus = 'idle';
    tracker.lastError = '';
  }
  updateDiagnosticsUI();
  await tracker.ensureLoaded((status, msg) => {
    el.autoStatusText.textContent = msg;
    updateDiagnosticsUI();
    if (status === 'fallback') {
      showToast(t('toastWasmFallback'), 3600);
    }
  });
  updateDiagnosticsUI();
}

function loadVideoBlob(blobOrFile, displayName, autoToast = null) {
  if (!blobOrFile) return;
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = null;
  }

  demoPlayer.pause();
  const url = URL.createObjectURL(blobOrFile);
  state.videoUrl = url;
  state.sourceType = 'video';
  state.sourceName = displayName || 'Recorded Clip';
  state.hasMedia = true;
  state.lastTimeRendered = -1;
  state.lastDetectTime = -1;
  state.rawFrameTime = -1;
  state.needsFrameSync = true;
  state.forceRender = true;
  state.lastTracking = null;
  state.autoTargetOverride = null;
  state.manualEye = { x: 0.45, y: 0.42 };
  state.manualTarget = { x: 0.62, y: 0.46 };

  tracker.reset();
  tracker.seedEye(state.manualEye.x, state.manualEye.y);
  eyeDetail.reset();
  keyframes.clear();
  chart.clear();

  el.video.muted = !state.captureAudio;
  el.video.src = url;
  el.video.playbackRate = Number(el.speedSelect.value) || 1;
  el.video.load();

  setStartScreenVisible(false);
  el.emptyState.hidden = true;
  el.stageHud.hidden = false;
  el.metaSource.textContent = state.sourceName;
  el.btnClearTargetOverride.hidden = true;

  if (state.trackingMode === 'auto') {
    initAutoTracker();
  }
  showToast(autoToast || t('toastLoadedFile', { name: state.sourceName }));
}

function loadLocalVideo(file) {
  loadVideoBlob(file, file?.name || 'Local Video');
}

function loadDemoClip() {
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = null;
  }
  el.video.pause();
  el.video.removeAttribute('src');

  state.sourceType = 'demo';
  state.sourceName = 'Synthetic Demo Clip';
  state.hasMedia = true;
  state.lastTimeRendered = -1;
  state.lastDetectTime = -1;
  state.rawFrameTime = -1;
  state.needsFrameSync = false;
  state.forceRender = true;
  state.lastTracking = null;
  state.autoTargetOverride = null;
  demoPlayer.currentTime = 0;
  demoPlayer.playbackRate = Number(el.speedSelect.value) || 1;
  demoPlayer.play();

  tracker.reset();
  tracker.seedEye(0.365, 0.425);
  state.manualEye = { x: 0.365, y: 0.425 };
  state.manualTarget = { x: 0.72, y: 0.34 };
  eyeDetail.reset();

  seedDemoKeyframes(keyframes);
  chart.clear();
  if (state.trackingMode === 'keyframes') {
    chart.rebuildFromKeyframes(keyframes, demoPlayer.duration);
  }

  setStartScreenVisible(false);
  el.emptyState.hidden = true;
  el.stageHud.hidden = false;
  el.metaSource.textContent = state.sourceName;
  el.metaRes.textContent = `${DEMO_WIDTH}×${DEMO_HEIGHT}`;
  el.durationLabel.textContent = formatTime(demoPlayer.duration);
  el.btnClearTargetOverride.hidden = true;

  updateKeyframeUI();
  updatePlayButtonIcon();

  if (state.trackingMode === 'auto') {
    initAutoTracker();
    showToast(t('toastDemoAuto'));
  } else {
    showToast(t('toastDemoLoaded'));
  }
}

function setTrackingMode(mode) {
  const prev = state.trackingMode;
  state.trackingMode = VALID_MODES.has(mode) ? mode : 'auto';
  saveSettings({ trackingMode: state.trackingMode });
  state.lastDetectTime = -1;
  state.lastTracking = null;
  state.forceRender = true;

  if (state.trackingMode === 'auto') {
    if (prev !== 'auto') chart.clear();
    if (state.hasMedia) initAutoTracker();
  } else if (state.trackingMode === 'keyframes') {
    chart.rebuildFromKeyframes(keyframes, getDuration());
  } else {
    if (prev === 'keyframes') chart.clear();
  }
  updateModeUI();
  updateDiagnosticsUI();
  chart.markDirty();
}

function updateModeUI() {
  const m = state.trackingMode;
  el.btnDrawerAuto.classList.toggle('active', m === 'auto');
  el.btnDrawerManual.classList.toggle('active', m === 'manual');
  el.btnDrawerKeyframes.classList.toggle('active', m === 'keyframes');

  el.autoOptions.hidden = m !== 'auto';
  el.btnClearTargetOverride.hidden = !(m === 'auto' && state.autoTargetOverride);

  if (m === 'auto') {
    el.autoStatusText.textContent =
      tracker.mpStatus === 'ready'
        ? t('autoDescReady', { delegate: tracker.delegateUsed })
        : t('autoDescIdle');
  } else if (m === 'keyframes') {
    el.autoStatusText.textContent = t('keyframeDesc');
  } else {
    el.autoStatusText.textContent = t('manualDesc');
  }

  el.hudTrackingPill.textContent =
    m === 'auto' ? t('modeAuto') : m === 'keyframes' ? t('modeKeyframes') : t('modeManual');
  const targetWord = state.tapTarget === 'eye' ? t('eye') : t('target');
  el.hudTapPill.textContent =
    m === 'auto'
      ? `${t('tapReSeed')}: ${targetWord}`
      : `${t('tapLabel')}: ${targetWord}`;
}

function setEyeView(mode, persist = true) {
  const next = VALID_EYE_VIEWS.has(mode) ? mode : 'both';
  state.eyeView = next;
  eyeDetail.setEyeView(next);
  el.btnEyeBoth.classList.toggle('active', next === 'both');
  el.btnEyeLeft.classList.toggle('active', next === 'left');
  el.btnEyeRight.classList.toggle('active', next === 'right');
  el.btnDrawerEyeBoth.classList.toggle('active', next === 'both');
  el.btnDrawerEyeLeft.classList.toggle('active', next === 'left');
  el.btnDrawerEyeRight.classList.toggle('active', next === 'right');
  if (persist) saveSettings({ eyeView: next });
  state.forceRender = true;
}

function updateStatusPill(cssKind, text, engineText) {
  el.statusPill.className = `status-pill status-${cssKind}`;
  el.statusText.textContent = text;
  el.diagState.textContent = text;
  if (engineText !== undefined) el.diagEngine.textContent = engineText;
  el.statusErrFlag.hidden = !tracker.lastError;
}

function updateDiagnosticsUI() {
  const wasmLabels = {
    idle: t('wasmNotLoaded'),
    loading: t('wasmLoading'),
    ready: t('wasmReady'),
    unavailable: t('wasmFailed'),
  };
  el.diagWasm.textContent = wasmLabels[tracker.mpStatus] || tracker.mpStatus;
  el.diagDelegate.textContent = tracker.delegateUsed || '—';

  if (tracker.lastError) {
    el.diagErrorBox.hidden = false;
    el.diagErrorText.textContent = tracker.lastError;
    el.statusErrFlag.hidden = false;
  } else {
    el.diagErrorBox.hidden = true;
    el.statusErrFlag.hidden = true;
  }

  if (recorder.isRecording) {
    updateStatusPill('rec', t('statusRecording'));
    return;
  }

  if (state.trackingMode === 'auto') {
    if (tracker.mpStatus === 'loading') {
      updateStatusPill('loading', t('statusLoading'), 'Initializing');
    } else if (tracker.activeEngine === 'mediapipe') {
      updateStatusPill('active', t('statusActive'), 'MediaPipe Dual-Eye');
    } else if (tracker.activeEngine === 'optical-flow') {
      updateStatusPill('fallback', t('statusFallback'), 'Optical Flow + Pupil');
    } else {
      updateStatusPill('fallback', t('statusStandby'), 'Optical Flow Ready');
    }
  } else if (state.trackingMode === 'keyframes') {
    updateStatusPill('manual', t('statusKeyframes'), 'Interpolated KF');
  } else {
    updateStatusPill('manual', t('statusManual'), 'Direct Tap');
  }
}

function updateAnnotButtons() {
  const hasAny = state.annotations.points.length > 0 || state.annotations.lines.length > 0;
  if (el.btnAnnotUndo) el.btnAnnotUndo.hidden = !hasAny;
  if (el.btnAnnotClear) el.btnAnnotClear.hidden = !hasAny;
}

function findNearestAnnotPoint(x, y, maxDist = 0.036) {
  let best = null;
  let bestD = maxDist;
  for (const pt of state.annotations.points) {
    const d = Math.hypot(pt.x - x, pt.y - y);
    if (d < bestD) {
      bestD = d;
      best = pt;
    }
  }
  return best;
}

function pushAnnotUndo() {
  state.annotHistory.push(JSON.stringify({
    points: state.annotations.points,
    lines: state.annotations.lines,
    nextId: state.annotations.nextId,
  }));
  if (state.annotHistory.length > 40) state.annotHistory.shift();
}

function setTapTarget(target) {
  const valid = new Set(['eye', 'target', 'point', 'line']);
  state.tapTarget = valid.has(target) ? target : 'eye';
  if (state.tapTarget !== 'line') state.pendingLinePointId = null;
  el.btnTapEye.classList.toggle('active', state.tapTarget === 'eye');
  el.btnTapTarget.classList.toggle('active', state.tapTarget === 'target');
  if (el.btnTapPoint) el.btnTapPoint.classList.toggle('active', state.tapTarget === 'point');
  if (el.btnTapLine) el.btnTapLine.classList.toggle('active', state.tapTarget === 'line');
  updateModeUI();
  state.forceRender = true;
}

function updateKeyframeUI() {
  el.kfEyeCount.textContent = String(keyframes.eye.length);
  el.kfTargetCount.textContent = String(keyframes.target.length);

  const dur = getDuration();
  el.keyframeMarkers.innerHTML = '';
  if (dur <= 0) return;

  const frag = document.createDocumentFragment();
  for (const kf of keyframes.eye) {
    const m = document.createElement('span');
    m.className = 'kf-diamond kf-eye';
    m.style.left = `${(kf.t / dur) * 100}%`;
    frag.appendChild(m);
  }
  for (const kf of keyframes.target) {
    const m = document.createElement('span');
    m.className = 'kf-diamond kf-target';
    m.style.left = `${(kf.t / dur) * 100}%`;
    frag.appendChild(m);
  }
  el.keyframeMarkers.appendChild(frag);
}

function syncTimelineUI(tSec, dur) {
  el.currentTimeLabel.textContent = formatTime(tSec);
  if (dur > 0) {
    el.durationLabel.textContent = formatTime(dur);
    const pct = Math.min(100, Math.max(0, (tSec / dur) * 100));
    el.timelineProgress.style.width = `${pct}%`;
    el.timelinePlayhead.style.left = `${pct}%`;
    el.timelineTrack.setAttribute('aria-valuenow', String(Math.round(pct)));
  }
}

function mapPointerToCanvasNorm(e) {
  const rect = el.overlayCanvas.getBoundingClientRect();
  const cw = el.overlayCanvas.width;
  const ch = el.overlayCanvas.height;
  if (!rect.width || !rect.height || !cw || !ch) return null;

  const canvasAspect = cw / ch;
  const rectAspect = rect.width / rect.height;
  let drawW, drawH, offsetX, offsetY;

  if (canvasAspect > rectAspect) {
    drawW = rect.width;
    drawH = rect.width / canvasAspect;
    offsetX = 0;
    offsetY = (rect.height - drawH) / 2;
  } else {
    drawH = rect.height;
    drawW = rect.height * canvasAspect;
    offsetX = (rect.width - drawW) / 2;
    offsetY = 0;
  }

  const nx = (e.clientX - rect.left - offsetX) / drawW;
  const ny = (e.clientY - rect.top - offsetY) / drawH;
  if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
  return { x: nx, y: ny };
}

function handleCanvasTap(e, isDrag = false) {
  if (!state.hasMedia || state.isCameraRecording) return;
  const pt = mapPointerToCanvasNorm(e);
  if (!pt) return;
  const nowTs = performance.now();
  const curTime = getCurrentTime();

  // Custom face annotation POINT mode (tap to add, drag existing point to move)
  if (state.tapTarget === 'point') {
    if (!isDrag) {
      const hit = findNearestAnnotPoint(pt.x, pt.y);
      if (hit) {
        pushAnnotUndo();
        state.draggingAnnotPointId = hit.id;
      } else {
        pushAnnotUndo();
        const id = state.annotations.nextId++;
        state.annotations.points.push({ id, x: pt.x, y: pt.y, label: `P${id}` });
        state.draggingAnnotPointId = id;
        updateAnnotButtons();
        showToast(t('toastPointAdded', { n: id }));
      }
      state.forceRender = true;
    } else if (state.draggingAnnotPointId !== null) {
      const p = state.annotations.points.find((item) => item.id === state.draggingAnnotPointId);
      if (p) {
        p.x = pt.x;
        p.y = pt.y;
        state.forceRender = true;
      }
    }
    return;
  }

  // Custom face annotation LINE mode (tap two points to connect; snaps to existing points)
  if (state.tapTarget === 'line') {
    if (isDrag) return;
    let targetPt = findNearestAnnotPoint(pt.x, pt.y);
    if (!targetPt) {
      pushAnnotUndo();
      const id = state.annotations.nextId++;
      targetPt = { id, x: pt.x, y: pt.y, label: `P${id}` };
      state.annotations.points.push(targetPt);
    }
    if (state.pendingLinePointId === null) {
      state.pendingLinePointId = targetPt.id;
      showToast(t('toastLineSelectEnd', { p: targetPt.label }));
    } else if (state.pendingLinePointId !== targetPt.id) {
      const a = state.pendingLinePointId;
      const b = targetPt.id;
      const exists = state.annotations.lines.some((ln) => (ln.a === a && ln.b === b) || (ln.a === b && ln.b === a));
      if (!exists) {
        pushAnnotUndo();
        state.annotations.lines.push({ a, b });
        showToast(t('toastLineAdded'));
      }
      state.pendingLinePointId = null;
    } else {
      state.pendingLinePointId = null;
    }
    updateAnnotButtons();
    state.forceRender = true;
    return;
  }

  if (state.trackingMode === 'auto') {
    if (state.tapTarget === 'eye') {
      if (isDrag && nowTs - state.lastDragSeedTs < 65) return;
      state.lastDragSeedTs = nowTs;
      state.manualEye = { ...pt };
      tracker.seedEye(pt.x, pt.y);
      eyeDetail.reset();
      state.lastDetectTime = -1;
      state.forceRender = true;
      if (!isDrag) showToast(t('toastReSeeded'));
    } else {
      state.autoTargetOverride = { ...pt };
      state.manualTarget = { ...pt };
      el.btnClearTargetOverride.hidden = false;
      if (state.lastTracking?.eye) {
        const dx = pt.x - state.lastTracking.eye.x;
        const dy = pt.y - state.lastTracking.eye.y;
        state.lastTracking = { ...state.lastTracking, target: { ...pt }, dx, dy };
        chart.recordSample(curTime, dx, dy);
      }
      state.forceRender = true;
      if (!isDrag) showToast(t('toastTargetOverride'));
    }
    chart.markDirty();
    return;
  }

  if (state.trackingMode === 'manual') {
    if (state.tapTarget === 'eye') state.manualEye = { ...pt };
    else state.manualTarget = { ...pt };
    chart.recordSample(curTime, state.manualTarget.x - state.manualEye.x, state.manualTarget.y - state.manualEye.y);
    state.forceRender = true;
    return;
  }

  keyframes.set(state.tapTarget, curTime, pt.x, pt.y);
  chart.rebuildFromKeyframes(keyframes, getDuration());
  updateKeyframeUI();
  state.forceRender = true;
}

function setDrawerOpen(open, tab = null) {
  if (tab) setActiveTab(tab);
  el.controlDrawer.hidden = !open;
  el.btnDrawerToggle.setAttribute('aria-expanded', String(open));
  const isCompact = window.innerWidth <= 1024;
  el.drawerBackdrop.hidden = !(open && isCompact);
}

function renderCompositeRecordFrame() {
  const vw = el.overlayCanvas.width;
  const vh = el.overlayCanvas.height;
  if (!vw || !vh) return;

  const includeDock = el.chkBurnTelemetry.checked;
  const dockH = includeDock ? Math.round(vh * 0.27) : 0;
  const totalW = vw;
  const totalH = vh + dockH;

  if (recordCanvas.width !== totalW || recordCanvas.height !== totalH) {
    recordCanvas.width = totalW;
    recordCanvas.height = totalH;
  }

  recordCtx.fillStyle = '#050d14';
  recordCtx.fillRect(0, 0, totalW, totalH);
  recordCtx.drawImage(el.overlayCanvas, 0, 0, vw, vh);

  if (!includeDock) return;

  const dockY = vh;
  recordCtx.fillStyle = '#081521';
  recordCtx.fillRect(0, dockY, totalW, dockH);
  recordCtx.strokeStyle = 'rgba(148,200,224,0.2)';
  recordCtx.lineWidth = 1;
  recordCtx.beginPath();
  recordCtx.moveTo(0, dockY + 0.5);
  recordCtx.lineTo(totalW, dockY + 0.5);
  recordCtx.stroke();

  const pad = Math.round(totalH * 0.014);
  const headerH = Math.round(dockH * 0.19);
  const innerH = dockH - pad * 2 - headerH;
  const leftW = Math.round(totalW * 0.30);
  const rightX = pad + leftW + pad;
  const rightW = totalW - rightX - pad;

  recordCtx.fillStyle = '#0b1c2c';
  recordCtx.fillRect(pad, dockY + pad, leftW, headerH);
  recordCtx.fillStyle = state.accentHex;
  recordCtx.font = `700 ${Math.max(10, Math.round(headerH * 0.45))}px "JetBrains Mono", monospace`;
  recordCtx.textBaseline = 'middle';
  recordCtx.fillText(t('eyeDetail').toUpperCase(), pad + 8, dockY + pad + headerH * 0.5);
  if (el.eyeDetailCanvas.width > 0 && el.eyeDetailCanvas.height > 0) {
    recordCtx.drawImage(el.eyeDetailCanvas, pad, dockY + pad + headerH, leftW, innerH);
  }

  recordCtx.fillStyle = '#0b1c2c';
  recordCtx.fillRect(rightX, dockY + pad, rightW, headerH);
  recordCtx.fillStyle = state.accentHex;
  recordCtx.fillText(t('eyeMovement').toUpperCase(), rightX + 8, dockY + pad + headerH * 0.5);
  if (el.movementChartCanvas.width > 0 && el.movementChartCanvas.height > 0) {
    recordCtx.drawImage(el.movementChartCanvas, rightX, dockY + pad + headerH, rightW, innerH);
  }
}

function setRecordingUI(active) {
  el.btnRecord.classList.toggle('recording', active);
  el.btnRecordDrawer.classList.toggle('recording', active);
  el.recordLabel.textContent = active ? t('stop') : t('record');
  el.recordDrawerLabel.textContent = active ? t('stopRecording') : t('startRecording');
  el.recBadge.hidden = !active;
  updateDiagnosticsUI();
}

function closeRecPreviewModal() {
  el.recPreviewModal.hidden = true;
  el.recPreviewVideo.pause();
}

function cleanupCameraPreview() {
  state.isCameraRecording = false;
  el.cameraPreview.classList.remove('camera-active');
  el.cameraPreview.hidden = true;
  const stream = el.cameraPreview.srcObject;
  if (stream && typeof stream.getTracks === 'function') {
    for (const track of stream.getTracks()) {
      try { track.stop(); } catch {}
    }
  }
  el.cameraPreview.srcObject = null;
}

function updateCalDot() {
  const pt = CAL_POINTS[state.calStep] || CAL_POINTS[0];
  el.calStepLabel.textContent = `${state.calStep + 1} / ${CAL_POINTS.length}`;
  el.calTargetDot.style.left = `${pt.x * 100}%`;
  el.calTargetDot.style.top = `${pt.y * 100}%`;
}

function startMultiPointCalibration() {
  if (!state.hasMedia || state.trackingMode !== 'auto') {
    showToast(t('toastCalibrateNoSample'));
    return;
  }
  state.calStep = 0;
  state.calSamples = [];
  updateCalDot();
  el.calModal.hidden = false;
  showToast(t('toastCalStep', { n: 1 }));
}

function closeCalibrationModal() {
  state.calStep = -1;
  state.calSamples = [];
  el.calModal.hidden = true;
}

function captureCalibrationPoint() {
  if (state.calStep < 0) return;
  if (!tracker.hasRawSample) {
    showToast(t('toastCalibrateNoSample'));
    return;
  }
  const pt = CAL_POINTS[state.calStep];
  state.calSamples.push({
    targetX: pt.x,
    targetY: pt.y,
    rawDX: tracker.lastRawDX,
    rawDY: tracker.lastRawDY,
  });
  state.calStep++;
  if (state.calStep >= CAL_POINTS.length) {
    const res = tracker.applyMultiPointCalibration(state.calSamples);
    closeCalibrationModal();
    if (res) {
      saveSettings({
        calOffsetDX: res.dx,
        calOffsetDY: res.dy,
        calScaleX: res.scaleX,
        calScaleY: res.scaleY,
      });
      debugConsole.logEvent('info', `5-point calibration saved: dx=${res.dx.toFixed(4)} dy=${res.dy.toFixed(4)} sx=${res.scaleX.toFixed(2)} sy=${res.scaleY.toFixed(2)}`);
      showToast(t('toastCalDone'));
      refreshPausedOverlay();
    }
    return;
  }
  updateCalDot();
  showToast(t('toastCalStep', { n: state.calStep + 1 }));
}

async function toggleRecording() {
  if (!CanvasRecorder.isSupported()) {
    showToast(t('toastRecUnsupported'), 4000);
    return;
  }

  // STOP active recording
  if (recorder.isRecording) {
    const result = await recorder.stop();
    cleanupCameraPreview();
    setRecordingUI(false);

    if (result && result.blob.size > 0) {
      if (state.recordedUrl) URL.revokeObjectURL(state.recordedUrl);
      const ext = result.mime.includes('mp4') ? 'mp4' : 'webm';
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      state.recordedBlob = result.blob;
      state.recordedFilename = `gaze-capture-${ts}.${ext}`;
      state.recordedUrl = URL.createObjectURL(result.blob);

      // Instant Auto-Ingest into tracking workspace when enabled
      if (state.autoLoadRecording) {
        loadVideoBlob(result.blob, state.recordedFilename, t('toastRecAutoLoaded'));
      }

      // Single clean Save/Download modal preview
      el.recPreviewVideo.src = state.recordedUrl;
      const mb = (result.blob.size / (1024 * 1024)).toFixed(2);
      el.recMetaText.textContent = `${state.recordedFilename} · ${mb} MB · ${result.mime.split(';')[0]}${result.hasAudio ? ' · Audio' : ''}`;
      el.recPreviewModal.hidden = false;
    } else {
      showToast(t('toastRecEmpty'));
    }
    return;
  }

  // START Live Camera recording
  if (state.recordSource === 'camera') {
    if (!CanvasRecorder.isCameraSupported()) {
      showToast(t('toastCameraUnsupported'), 4000);
      return;
    }
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: state.captureAudio,
        });
      } catch (audioErr) {
        if (!state.captureAudio) throw audioErr;
        // Graceful fallback to video-only camera capture if mic is denied
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      }

      el.cameraPreview.srcObject = stream;
      el.cameraPreview.hidden = false;
      el.cameraPreview.classList.add('camera-active');
      await el.cameraPreview.play().catch(() => {});
      setStartScreenVisible(false);
      el.emptyState.hidden = true;
      el.stageHud.hidden = false;
      state.isCameraRecording = true;

      recorder.startStream(stream, {
        onError: (err) => {
          cleanupCameraPreview();
          setRecordingUI(false);
          showToast(t('toastRecError', { err: err?.message || String(err) }), 4500);
        },
      });
      setRecordingUI(true);
      showToast(recorder.hasAudio ? t('toastRecStartedAudio') : t('toastRecStarted'));
    } catch (err) {
      cleanupCameraPreview();
      setRecordingUI(false);
      showToast(t('toastCameraError', { err: err?.message || String(err) }), 4500);
    }
    return;
  }

  // START Composite Canvas recording
  if (!state.hasMedia) {
    showToast(t('toastRecNoMedia'));
    return;
  }

  try {
    state.forceRender = true;
    renderCompositeRecordFrame();
    el.video.muted = !state.captureAudio;
    recorder.start(recordCanvas, APP_CONFIG.defaultFps, {
      audioEl: state.sourceType === 'video' && state.captureAudio ? el.video : null,
      onError: (err) => {
        setRecordingUI(false);
        showToast(t('toastRecError', { err: err?.message || String(err) }), 4500);
      },
    });
    setRecordingUI(true);
    if (isPaused()) togglePlayPause();
    showToast(recorder.hasAudio ? t('toastRecStartedAudio') : t('toastRecStarted'));
  } catch (err) {
    setRecordingUI(false);
    showToast(t('toastRecError', { err: err.message }), 4000);
  }
}

function resetAllSettings() {
  clearSettings();
  i18n.setLang(DEFAULT_SETTINGS.lang);
  applySettingsToUI(DEFAULT_SETTINGS);
  tracker.clearCalibration();
  applyTranslations();
  state.forceRender = true;
  chart.markDirty();
  showToast(t('toastSettingsReset'));
}

function bindEvents() {
  el.btnStartApp.addEventListener('click', () => setStartScreenVisible(false));
  el.btnStartDemo.addEventListener('click', loadDemoClip);
  el.btnBrandHome.addEventListener('click', () => setStartScreenVisible(true));

  // Drag & drop on start screen card
  if (el.startDropZone) {
    el.startDropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.startDropZone.classList.add('drag-over');
    });
    el.startDropZone.addEventListener('dragleave', () => {
      el.startDropZone.classList.remove('drag-over');
    });
    el.startDropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      el.startDropZone.classList.remove('drag-over');
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type.startsWith('video/')) loadLocalVideo(file);
    });
  }

  // Drawer tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.getAttribute('data-tab')));
  });

  // Language buttons
  el.btnLangToggle.addEventListener('click', cycleLanguage);
  document.querySelectorAll('[data-lang]').forEach((btn) => {
    btn.addEventListener('click', () => setLanguage(btn.getAttribute('data-lang')));
  });

  // File input & stage drag-and-drop
  el.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) loadLocalVideo(file);
    e.target.value = '';
  });

  el.stageContainer.addEventListener('dragover', (e) => e.preventDefault());
  el.stageContainer.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('video/')) loadLocalVideo(file);
  });

  el.btnLoadDemo.addEventListener('click', loadDemoClip);
  el.btnLoadDemoDrawer.addEventListener('click', () => {
    loadDemoClip();
    if (window.innerWidth <= 1024) setDrawerOpen(false);
  });

  el.statusPill.addEventListener('click', () => setDrawerOpen(true, 'performance'));

  // Video lifecycle
  el.video.addEventListener('loadedmetadata', () => {
    const { w, h } = getSourceDims();
    el.metaRes.textContent = w && h ? `${w}×${h}` : '—';
    el.durationLabel.textContent = formatTime(getDuration());
    if (keyframes.eye.length === 0) keyframes.set('eye', 0, state.manualEye.x, state.manualEye.y);
    if (keyframes.target.length === 0) keyframes.set('target', 0, state.manualTarget.x, state.manualTarget.y);
    updateKeyframeUI();
    updatePlayButtonIcon();
    state.lastTimeRendered = -1;
    state.lastDetectTime = -1;
    state.needsFrameSync = true;
    state.forceRender = true;
    chart.markDirty();
  });
  el.video.addEventListener('seeked', () => {
    state.needsFrameSync = true;
    state.forceRender = true;
    chart.markDirty();
  });
  el.video.addEventListener('play', () => {
    updatePlayButtonIcon();
    state.forceRender = true;
  });
  el.video.addEventListener('pause', updatePlayButtonIcon);
  el.video.addEventListener('ended', updatePlayButtonIcon);

  // Mode buttons
  el.btnDrawerAuto.addEventListener('click', () => setTrackingMode('auto'));
  el.btnDrawerManual.addEventListener('click', () => setTrackingMode('manual'));
  el.btnDrawerKeyframes.addEventListener('click', () => setTrackingMode('keyframes'));
  el.btnRetryWasm.addEventListener('click', () => initAutoTracker(true));

  // Performance controls
  el.perfModeSelect.addEventListener('change', () => {
    state.perfMode = el.perfModeSelect.value;
    saveSettings({ perfMode: state.perfMode });
    const preset = PERF_PRESETS[state.perfMode];
    showToast(t('toastPerfMode', { label: preset ? t(preset.labelKey) : state.perfMode }));
  });
  el.chkSkipPaused.addEventListener('change', () => {
    state.skipPausedRedraw = Boolean(el.chkSkipPaused.checked);
    saveSettings({ skipPausedRedraw: state.skipPausedRedraw });
    state.forceRender = true;
  });
  el.chkShowFps.addEventListener('change', () => {
    state.showFps = Boolean(el.chkShowFps.checked);
    el.statusPill.hidden = !state.showFps;
    saveSettings({ showFps: state.showFps });
  });

  // Precision tuning controls (independent H/V gain, deadzone, Kalman smoothing)
  el.gainXRange.addEventListener('input', () => {
    const gx = Number(el.gainXRange.value);
    tracker.setGainX(gx);
    el.gainXReadout.textContent = `${gx.toFixed(1)}×`;
    saveSettings({ gainX: gx });
    refreshPausedOverlay();
  });
  el.gainYRange.addEventListener('input', () => {
    const gy = Number(el.gainYRange.value);
    tracker.setGainY(gy);
    el.gainYReadout.textContent = `${gy.toFixed(1)}×`;
    saveSettings({ gainY: gy });
    refreshPausedOverlay();
  });
  el.deadzoneRange.addEventListener('input', () => {
    const dz = Number(el.deadzoneRange.value);
    tracker.setDeadzone(dz);
    el.deadzoneReadout.textContent = dz.toFixed(3);
    saveSettings({ deadzone: dz });
    refreshPausedOverlay();
  });
  el.smoothRange.addEventListener('input', () => {
    const s = Number(el.smoothRange.value);
    tracker.setSmoothing(s);
    el.smoothReadout.textContent = s.toFixed(2);
    saveSettings({ smoothing: s });
    refreshPausedOverlay();
  });
  el.chkInvertY.addEventListener('change', () => {
    const inverted = Boolean(el.chkInvertY.checked);
    tracker.setInvertY(inverted);
    saveSettings({ invertY: inverted });
    showToast(t('toastInvertY', { state: inverted ? 'ON' : 'OFF' }));
    refreshPausedOverlay();
  });
  el.filterTypeSelect.addEventListener('change', () => {
    const f = VALID_FILTERS.has(el.filterTypeSelect.value) ? el.filterTypeSelect.value : DEFAULT_SETTINGS.filterType;
    tracker.setFilterType(f);
    saveSettings({ filterType: f });
    debugConsole.logEvent('info', `Filter changed to ${f}`);
    refreshPausedOverlay();
  });
  el.tremorRange.addEventListener('input', () => {
    const v = Number(el.tremorRange.value);
    tracker.setTremorComp(v);
    el.tremorReadout.textContent = v.toFixed(2);
    saveSettings({ tremorComp: v });
    refreshPausedOverlay();
  });
  el.driftRange.addEventListener('input', () => {
    const v = Number(el.driftRange.value);
    tracker.setDriftComp(v);
    el.driftReadout.textContent = v.toFixed(2);
    saveSettings({ driftComp: v });
    refreshPausedOverlay();
  });
  el.btnCalibrateCenter.addEventListener('click', () => {
    const res = tracker.calibrateCenter();
    if (!res) {
      showToast(t('toastCalibrateNoSample'));
      return;
    }
    saveSettings({ calOffsetDX: res.dx, calOffsetDY: res.dy, calScaleX: 1, calScaleY: 1 });
    debugConsole.logEvent('info', `Center calibrated: dx=${res.dx.toFixed(4)} dy=${res.dy.toFixed(4)}`);
    showToast(t('toastCalibrated'));
    refreshPausedOverlay();
  });
  el.btnCalibrate5pt.addEventListener('click', startMultiPointCalibration);
  el.btnCalCapture.addEventListener('click', captureCalibrationPoint);
  el.btnCalCancel.addEventListener('click', closeCalibrationModal);
  el.btnClearCalibration.addEventListener('click', () => {
    tracker.clearCalibration();
    saveSettings({ calOffsetDX: 0, calOffsetDY: 0, calScaleX: 1, calScaleY: 1 });
    debugConsole.logEvent('info', 'Calibration cleared.');
    showToast(t('toastCalCleared'));
    refreshPausedOverlay();
  });
  el.btnReseedCenter.addEventListener('click', () => {
    state.manualEye = { x: 0.5, y: 0.45 };
    tracker.seedEye(0.5, 0.45);
    eyeDetail.reset();
    state.lastDetectTime = -1;
    state.forceRender = true;
    showToast(t('toastReseededCenter'));
  });
  el.btnClearTargetOverride.addEventListener('click', () => {
    state.autoTargetOverride = null;
    el.btnClearTargetOverride.hidden = true;
    refreshPausedOverlay();
    showToast(t('toastTargetCleared'));
  });

  // Custom accent color picker (HEX / RGB)
  el.customAccentColor.addEventListener('input', () => {
    applyAccentColor('custom', true, el.customAccentColor.value);
  });
  el.customAccentHex.addEventListener('change', () => {
    const norm = normalizeHex(el.customAccentHex.value, state.customAccentHex);
    applyAccentColor('custom', true, norm);
  });

  // 3D models panel & reset view
  el.btnToggle3d.addEventListener('click', () => setModels3dOpen(!state.models3dOpen));
  el.btnResetFace3d.addEventListener('click', () => face3d.resetView());
  el.btnResetEye3d.addEventListener('click', () => eye3d.resetView());
  if (el.btnFace3dWire) {
    el.btnFace3dWire.addEventListener('click', () => {
      const next = !face3d.showWireframe;
      face3d.setWireframe(next);
      el.btnFace3dWire.classList.toggle('active', next);
    });
  }

  // Debug console controls
  el.btnToggleConsole.addEventListener('click', () => setConsoleOpen(!state.consoleOpen));
  el.btnConsolePause.addEventListener('click', () => {
    const next = !debugConsole.isPaused();
    debugConsole.setPaused(next);
    el.btnConsolePause.textContent = next ? t('consoleResume') : t('consolePause');
  });
  el.btnConsoleClear.addEventListener('click', () => debugConsole.clear());
  el.btnConsoleCopy.addEventListener('click', async () => {
    const ok = await debugConsole.copy();
    if (ok) showToast(t('toastLogsCopied'));
  });
  el.btnConsoleJson.addEventListener('click', () => {
    debugConsole.exportJSON();
    showToast(t('toastLogsExported'));
  });
  el.btnConsoleTxt.addEventListener('click', () => {
    debugConsole.exportTXT();
    showToast(t('toastLogsExported'));
  });

  // Eye detail Both / L / R toggles
  el.btnEyeBoth.addEventListener('click', () => setEyeView('both'));
  el.btnEyeLeft.addEventListener('click', () => setEyeView('left'));
  el.btnEyeRight.addEventListener('click', () => setEyeView('right'));
  el.btnDrawerEyeBoth.addEventListener('click', () => setEyeView('both'));
  el.btnDrawerEyeLeft.addEventListener('click', () => setEyeView('left'));
  el.btnDrawerEyeRight.addEventListener('click', () => setEyeView('right'));

  // Overlay & export settings
  const persistOverlay = () => {
    const lt = Number(el.lineThicknessRange.value);
    const ps = Number(el.pointSizeRange.value);
    const op = Number(el.overlayOpacityRange.value);
    el.lineThicknessReadout.textContent = lt.toFixed(1);
    el.pointSizeReadout.textContent = ps.toFixed(1);
    el.overlayOpacityReadout.textContent = `${Math.round(op * 100)}%`;

    face3d.setColors({
      accent: state.accentHex,
      leftEye: el.colLeftEye.value,
      rightEye: el.colRightEye.value,
      vector: el.colVector.value,
    });
    eye3d.setColors({ accent: state.accentHex, vector: el.colVector.value });

    saveSettings({
      showVector: el.chkShowVector.checked,
      showLabel: el.chkShowLabel.checked,
      showReticles: el.chkShowReticles.checked,
      showIpAxis: el.chkShowIpAxis.checked,
      showEyelids: el.chkShowEyelids.checked,
      showLandmarks: el.chkShowLandmarks.checked,
      showFaceMesh: el.chkShowFaceMesh.checked,
      lineThickness: lt,
      pointSize: ps,
      overlayOpacity: op,
      colorLeftEye: el.colLeftEye.value,
      colorRightEye: el.colRightEye.value,
      colorLandmarks: el.colLandmarks.value,
      colorVector: el.colVector.value,
      burnTelemetry: el.chkBurnTelemetry.checked,
      glow: Number(el.glowRange.value),
      reticleScale: Number(el.reticleScaleRange.value),
    });
    state.forceRender = true;
  };
  for (const ctrl of [
    el.chkShowVector,
    el.chkShowLabel,
    el.chkShowReticles,
    el.chkShowIpAxis,
    el.chkShowEyelids,
    el.chkShowLandmarks,
    el.chkShowFaceMesh,
    el.lineThicknessRange,
    el.pointSizeRange,
    el.overlayOpacityRange,
    el.colLeftEye,
    el.colRightEye,
    el.colLandmarks,
    el.colVector,
    el.chkBurnTelemetry,
    el.glowRange,
    el.reticleScaleRange,
  ]) {
    ctrl.addEventListener('input', persistOverlay);
    ctrl.addEventListener('change', persistOverlay);
  }

  el.recSourceSelect.addEventListener('change', () => {
    state.recordSource = VALID_REC_SOURCES.has(el.recSourceSelect.value) ? el.recSourceSelect.value : 'composite';
    saveSettings({ recordSource: state.recordSource });
  });
  el.chkAutoLoadRec.addEventListener('change', () => {
    state.autoLoadRecording = Boolean(el.chkAutoLoadRec.checked);
    saveSettings({ autoLoadRecording: state.autoLoadRecording });
  });
  el.chkCaptureAudio.addEventListener('change', () => {
    state.captureAudio = Boolean(el.chkCaptureAudio.checked);
    el.video.muted = !state.captureAudio;
    saveSettings({ captureAudio: state.captureAudio });
    updateAudioMeta();
  });

  el.btnResetSettings.addEventListener('click', resetAllSettings);

  // Drawer toggle
  el.btnDrawerToggle.addEventListener('click', () => setDrawerOpen(el.controlDrawer.hidden));
  el.btnDrawerClose.addEventListener('click', () => setDrawerOpen(false));
  el.drawerBackdrop.addEventListener('click', () => setDrawerOpen(false));

  // Transport
  el.btnPlayPause.addEventListener('click', togglePlayPause);
  el.btnPrevFrame.addEventListener('click', () => stepFrame(-1));
  el.btnNextFrame.addEventListener('click', () => stepFrame(1));
  el.speedSelect.addEventListener('change', () => {
    const rate = Number(el.speedSelect.value) || 1;
    el.video.playbackRate = rate;
    demoPlayer.playbackRate = rate;
  });

  el.btnTapEye.addEventListener('click', () => setTapTarget('eye'));
  el.btnTapTarget.addEventListener('click', () => setTapTarget('target'));
  if (el.btnTapPoint) el.btnTapPoint.addEventListener('click', () => setTapTarget('point'));
  if (el.btnTapLine) el.btnTapLine.addEventListener('click', () => setTapTarget('line'));
  if (el.btnAnnotUndo) {
    el.btnAnnotUndo.addEventListener('click', () => {
      const prev = state.annotHistory.pop();
      if (!prev) return;
      try {
        const snap = JSON.parse(prev);
        state.annotations.points = snap.points || [];
        state.annotations.lines = snap.lines || [];
        state.annotations.nextId = snap.nextId || 1;
        state.pendingLinePointId = null;
        updateAnnotButtons();
        state.forceRender = true;
      } catch {}
    });
  }
  if (el.btnAnnotClear) {
    el.btnAnnotClear.addEventListener('click', () => {
      if (state.annotations.points.length === 0 && state.annotations.lines.length === 0) return;
      pushAnnotUndo();
      state.annotations.points = [];
      state.annotations.lines = [];
      state.annotations.nextId = 1;
      state.pendingLinePointId = null;
      updateAnnotButtons();
      state.forceRender = true;
      showToast(t('toastAnnotsCleared'));
    });
  }

  // Timeline scrubbing
  const scrubTimeline = (e) => {
    const rect = el.timelineTrack.getBoundingClientRect();
    if (rect.width <= 0) return;
    const u = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    seekTo(u * getDuration());
  };
  el.timelineTrack.addEventListener('pointerdown', (e) => {
    if (!state.hasMedia) return;
    state.isTimelineScrubbing = true;
    el.timelineTrack.setPointerCapture(e.pointerId);
    scrubTimeline(e);
  });
  el.timelineTrack.addEventListener('pointermove', (e) => {
    if (!state.isTimelineScrubbing) return;
    scrubTimeline(e);
  });
  const endTimelineScrub = (e) => {
    if (!state.isTimelineScrubbing) return;
    state.isTimelineScrubbing = false;
    try { el.timelineTrack.releasePointerCapture(e.pointerId); } catch {}
  };
  el.timelineTrack.addEventListener('pointerup', endTimelineScrub);
  el.timelineTrack.addEventListener('pointercancel', endTimelineScrub);

  // Canvas tap/drag
  el.overlayCanvas.addEventListener('pointerdown', (e) => {
    if (!state.hasMedia) return;
    state.isPointerDown = true;
    el.overlayCanvas.setPointerCapture(e.pointerId);
    handleCanvasTap(e, false);
  });
  el.overlayCanvas.addEventListener('pointermove', (e) => {
    if (!state.isPointerDown) return;
    handleCanvasTap(e, true);
  });
  const endCanvasPointer = (e) => {
    if (!state.isPointerDown) return;
    state.isPointerDown = false;
    state.draggingAnnotPointId = null;
    try { el.overlayCanvas.releasePointerCapture(e.pointerId); } catch {}
  };
  el.overlayCanvas.addEventListener('pointerup', endCanvasPointer);
  el.overlayCanvas.addEventListener('pointercancel', endCanvasPointer);

  // Eye zoom slider
  el.zoomRange.addEventListener('input', () => {
    const z = Number(el.zoomRange.value);
    eyeDetail.setZoom(z);
    el.zoomReadout.textContent = `${z.toFixed(2).replace(/\.00$/, '.0')}×`;
    saveSettings({ eyeZoom: z });
    state.forceRender = true;
  });

  // Keyframe actions
  el.btnAddKeyframe.addEventListener('click', () => {
    if (!state.hasMedia) return;
    const curTime = getCurrentTime();
    const eyePt = state.lastTracking?.eye || state.manualEye;
    const targetPt = state.lastTracking?.target || state.manualTarget;
    if (eyePt) keyframes.set('eye', curTime, eyePt.x, eyePt.y);
    if (targetPt) keyframes.set('target', curTime, targetPt.x, targetPt.y);
    if (state.trackingMode === 'keyframes') chart.rebuildFromKeyframes(keyframes, getDuration());
    updateKeyframeUI();
    state.forceRender = true;
    showToast(t('toastPinned', { time: curTime.toFixed(2) }));
  });
  el.btnDeleteKeyframe.addEventListener('click', () => {
    const res = keyframes.deleteNearest(getCurrentTime());
    if (res.removed > 0) {
      if (state.trackingMode === 'keyframes') chart.rebuildFromKeyframes(keyframes, getDuration());
      updateKeyframeUI();
      state.forceRender = true;
      showToast(t('toastDeletedKf', { track: res.track === 'eye' ? t('eye') : t('target'), time: res.t.toFixed(2) }));
    } else {
      showToast(t('toastNoKf'));
    }
  });
  el.btnClearKeyframes.addEventListener('click', () => {
    keyframes.clear();
    if (state.trackingMode === 'keyframes') chart.clear();
    updateKeyframeUI();
    state.forceRender = true;
    showToast(t('toastClearedKfs'));
  });
  el.btnExportJson.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(keyframes.toJSON(), null, 2)], { type: 'application/json' });
    triggerDownload(blob, 'gaze-keyframes.json');
    showToast(t('toastExportedJson'));
  });
  el.importJsonInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const counts = keyframes.fromJSON(parsed);
      el.interpSelect.value = keyframes.interpolation;
      saveSettings({ interpolation: keyframes.interpolation });
      if (state.trackingMode === 'keyframes') {
        chart.rebuildFromKeyframes(keyframes, getDuration());
      }
      updateKeyframeUI();
      state.forceRender = true;
      showToast(t('toastImportedJson', { eye: counts.eye, target: counts.target }));
    } catch (err) {
      showToast(t('toastImportFailed', { err: err?.message || String(err) }), 4000);
    }
  });
  el.interpSelect.addEventListener('change', () => {
    keyframes.interpolation = el.interpSelect.value;
    saveSettings({ interpolation: keyframes.interpolation });
    if (state.trackingMode === 'keyframes') chart.rebuildFromKeyframes(keyframes, getDuration());
    state.forceRender = true;
  });

  // Record buttons & preview modal
  el.btnRecord.addEventListener('click', toggleRecording);
  el.btnRecordDrawer.addEventListener('click', toggleRecording);
  const startCameraRec = () => {
    state.recordSource = 'camera';
    if (el.recSourceSelect) el.recSourceSelect.value = 'camera';
    saveSettings({ recordSource: 'camera' });
    if (!recorder.isRecording) toggleRecording();
  };
  if (el.btnStartRecordCam) el.btnStartRecordCam.addEventListener('click', startCameraRec);
  if (el.btnEmptyRecordCam) el.btnEmptyRecordCam.addEventListener('click', startCameraRec);
  el.btnDownloadRecording.addEventListener('click', () => {
    if (state.recordedBlob) {
      triggerDownload(state.recordedBlob, state.recordedFilename);
      const mb = (state.recordedBlob.size / (1024 * 1024)).toFixed(2);
      showToast(t('toastSaved', { name: state.recordedFilename, mb }));
    }
  });
  el.btnCloseRecModal.addEventListener('click', closeRecPreviewModal);
  el.btnDismissRecModal.addEventListener('click', closeRecPreviewModal);

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (!el.recPreviewModal.hidden) { closeRecPreviewModal(); return; }
      if (!el.controlDrawer.hidden) { setDrawerOpen(false); return; }
    }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    if (!el.startScreen.hidden) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlayPause(); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
    else if (e.key === 'e' || e.key === 'E') setTapTarget('eye');
    else if (e.key === 't' || e.key === 'T') setTapTarget('target');
    else if (e.key === 'd' || e.key === 'D') setDrawerOpen(el.controlDrawer.hidden);
  });

  window.addEventListener('resize', () => {
    chart.markDirty();
    state.forceRender = true;
    if (window.innerWidth > 1024) el.drawerBackdrop.hidden = true;
    else if (!el.controlDrawer.hidden) el.drawerBackdrop.hidden = false;
  });
}

// Separate throttled detection loop
function scheduleDetectionLoop() {
  const preset = PERF_PRESETS[state.perfMode] || PERF_PRESETS.balanced;
  state.detectTimer = setTimeout(() => {
    runDetectionStep(preset);
    scheduleDetectionLoop();
  }, preset.intervalMs);
}

function runDetectionStep(preset) {
  if (state.isCameraRecording) return;
  if (!state.hasMedia || state.trackingMode !== 'auto') return;
  if (tracker.isDetecting) return;
  if (state.needsFrameSync || state.rawFrameTime < 0) return;

  const w = rawFrameCanvas.width;
  const h = rawFrameCanvas.height;
  if (!w || !h) return;

  const frameTime = state.rawFrameTime;
  const paused = isPaused();
  if (paused && Math.abs(frameTime - state.lastDetectTime) < 0.002 && state.lastDetectTime >= 0) {
    return;
  }

  const res = tracker.detect(rawFrameCanvas, w, h, {
    analysisRes: preset.analysisRes,
    seedEye: state.manualEye,
  });

  if (res) {
    state.trackFrames++;
    const now = performance.now();
    if (now - state.trackFpsLastTs >= 700) {
      const tfps = (state.trackFrames * 1000) / (now - state.trackFpsLastTs);
      state.lastTrackFpsStr = `${tfps.toFixed(0)} fps`;
      el.metaTrackFps.textContent = state.lastTrackFpsStr;
      el.statusFps.textContent = state.hasMedia ? state.lastTrackFpsStr : '— fps';
      state.trackFrames = 0;
      state.trackFpsLastTs = now;
    }

    const effective = state.autoTargetOverride
      ? {
          ...res,
          target: state.autoTargetOverride,
          dx: state.autoTargetOverride.x - res.eye.x,
          dy: state.autoTargetOverride.y - res.eye.y,
        }
      : res;

    state.lastTracking = effective;
    state.lastDetectTime = frameTime;
    state.forceRender = true;

    if (!recorder.isRecording) {
      if (res.engine === 'mediapipe' && el.diagEngine.textContent !== 'MediaPipe Dual-Eye') {
        updateStatusPill('active', t('statusActive'), 'MediaPipe Dual-Eye');
      } else if (res.engine === 'optical-flow' && el.diagEngine.textContent !== 'Optical Flow + Pupil') {
        updateStatusPill('fallback', t('statusFallback'), 'Optical Flow + Pupil');
      }
    }

    chart.recordSample(frameTime, effective.dx, effective.dy);

    const confPct = `${Math.round((effective.confidence ?? 0) * 100)}%`;
    const stabPct = `${Math.round((effective.fixationStability ?? 0) * 100)}%`;
    const latStr = `${(effective.latencyMs ?? 0).toFixed(1)} ms`;
    const fState = effective.isBlink ? 'blink' : effective.fixationState || 'idle';
    const fLabel =
      fState === 'blink'
        ? t('stateBlink')
        : fState === 'fixated'
          ? t('stateFixated')
          : fState === 'saccade'
            ? t('stateSaccade')
            : t('stateIdle');

    if (el.valConfTag) el.valConfTag.textContent = `C ${confPct}`;
    if (el.valStabTag) el.valStabTag.textContent = `S ${stabPct}`;
    if (el.valLatTag) el.valLatTag.textContent = latStr;
    if (el.valStateTag) {
      el.valStateTag.textContent = fLabel;
      el.valStateTag.className = `mono-state state-${fState}`;
    }
    if (el.diagConf) el.diagConf.textContent = confPct;
    if (el.diagStab) el.diagStab.textContent = `${fLabel} (${stabPct})`;
    if (el.diagLatency) el.diagLatency.textContent = latStr;

    debugConsole.logFrame(effective, { time: frameTime, mode: state.trackingMode });
  }
}

// Display-rate render loop
function renderLoop() {
  const now = performance.now();
  state.fpsFrames++;
  if (now - state.fpsLastTs >= 700) {
    const fps = (state.fpsFrames * 1000) / (now - state.fpsLastTs);
    const fpsStr = `${fps.toFixed(0)} fps`;
    el.metaFps.textContent = state.hasMedia || state.isCameraRecording ? fpsStr : '—';
    if (state.trackingMode !== 'auto') {
      el.statusFps.textContent = state.hasMedia || state.isCameraRecording ? fpsStr : '— fps';
    }
    state.fpsFrames = 0;
    state.fpsLastTs = now;
  }

  if (recorder.isRecording) {
    const elapsedSec = Math.floor(recorder.elapsedMs() / 1000);
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const ss = String(elapsedSec % 60).padStart(2, '0');
    el.recTimer.textContent = `REC ${mm}:${ss}`;
  }

  // Live front-camera preview directly onto canvas while recording camera
  if (state.isCameraRecording && el.cameraPreview.videoWidth > 0 && el.cameraPreview.videoHeight > 0) {
    const cw = el.cameraPreview.videoWidth;
    const ch = el.cameraPreview.videoHeight;
    if (el.overlayCanvas.width !== cw || el.overlayCanvas.height !== ch) {
      el.overlayCanvas.width = cw;
      el.overlayCanvas.height = ch;
    }
    overlayCtx.drawImage(el.cameraPreview, 0, 0, cw, ch);
    drawGazeOverlay(
      overlayCtx,
      cw,
      ch,
      { eye: null, leftEye: null, rightEye: null, target: null, landmarks: null, sourceMode: 'camera' },
      { showVector: false, showLabel: false, showReticles: false, accentHex: state.accentHex }
    );
    requestAnimationFrame(renderLoop);
    return;
  }

  if (state.hasMedia) {
    const { w, h } = getSourceDims();
    if (w > 0 && h > 0) {
      const paused = isPaused();
      const curTime = getCurrentTime();
      const dur = getDuration();
      const frameChanged = Math.abs(curTime - state.lastTimeRendered) > 0.002;
      const shouldRedraw =
        !state.skipPausedRedraw ||
        !paused ||
        frameChanged ||
        state.needsFrameSync ||
        state.forceRender ||
        recorder.isRecording;

      if (shouldRedraw) {
        if (el.overlayCanvas.width !== w || el.overlayCanvas.height !== h) {
          el.overlayCanvas.width = w;
          el.overlayCanvas.height = h;
        }
        if (rawFrameCanvas.width !== w || rawFrameCanvas.height !== h) {
          rawFrameCanvas.width = w;
          rawFrameCanvas.height = h;
        }

        if (state.sourceType === 'video' && el.video.readyState < 2) {
          requestAnimationFrame(renderLoop);
          return;
        }

        const sourceEl = state.sourceType === 'demo' ? demoPlayer.tick() : el.video;
        rawFrameCtx.drawImage(sourceEl, 0, 0, w, h);
        state.rawFrameTime = curTime;
        state.needsFrameSync = false;
        state.forceRender = false;
        syncTimelineUI(curTime, dur);

        let tracking = state.lastTracking;
        let engineBadge = '—';

        if (state.trackingMode === 'auto') {
          if (tracking?.engine === 'mediapipe') engineBadge = 'MP';
          else if (tracking?.engine === 'optical-flow') engineBadge = 'OF';
          else engineBadge = '—';
        } else if (state.trackingMode === 'keyframes') {
          const eye = keyframes.sample('eye', curTime);
          const target = keyframes.sample('target', curTime);
          tracking = {
            eye,
            leftEye: null,
            rightEye: null,
            target,
            landmarks: null,
            dx: eye && target ? target.x - eye.x : null,
            dy: eye && target ? target.y - eye.y : null,
            pose: eye && target ? { yaw: (target.x - eye.x) * 35, pitch: (target.y - eye.y) * 28, roll: 0 } : null,
          };
          engineBadge = 'KF';
        } else {
          tracking = {
            eye: state.manualEye,
            leftEye: null,
            rightEye: null,
            target: state.manualTarget,
            landmarks: null,
            dx: state.manualTarget.x - state.manualEye.x,
            dy: state.manualTarget.y - state.manualEye.y,
            pose: { yaw: (state.manualTarget.x - state.manualEye.x) * 35, pitch: (state.manualTarget.y - state.manualEye.y) * 28, roll: 0 },
          };
          engineBadge = 'MAN';
          if (frameChanged) chart.recordSample(curTime, tracking.dx, tracking.dy);
        }

        state.lastTracking = tracking;
        state.lastTimeRendered = curTime;

        overlayCtx.clearRect(0, 0, w, h);
        overlayCtx.drawImage(rawFrameCanvas, 0, 0, w, h);

        const shouldDrawOverlay = !recorder.isRecording || el.chkBurnTelemetry.checked;
        if (shouldDrawOverlay && tracking) {
          drawGazeOverlay(
            overlayCtx,
            w,
            h,
            {
              eye: tracking.eye,
              leftEye: tracking.leftEye,
              rightEye: tracking.rightEye,
              target: tracking.target,
              landmarks: tracking.landmarks,
              faceContour: tracking.faceContour,
              leftEyelid: tracking.leftEyelid,
              rightEyelid: tracking.rightEyelid,
              sourceMode: state.trackingMode,
            },
            {
              showVector: el.chkShowVector.checked,
              showLabel: el.chkShowLabel.checked,
              showReticles: el.chkShowReticles.checked,
              showIpAxis: el.chkShowIpAxis.checked,
              showEyelids: el.chkShowEyelids.checked,
              showLandmarks: el.chkShowLandmarks.checked,
              showFaceMesh: el.chkShowFaceMesh.checked,
              lineThickness: Number(el.lineThicknessRange.value),
              pointSize: Number(el.pointSizeRange.value),
              overlayOpacity: Number(el.overlayOpacityRange.value),
              colorLeftEye: el.colLeftEye.value,
              colorRightEye: el.colRightEye.value,
              colorLandmarks: el.colLandmarks.value,
              colorVector: el.colVector.value,
              glow: state.perfMode === 'low' ? 0 : Number(el.glowRange.value),
              reticleScale: Number(el.reticleScaleRange.value),
              isBurnIn: recorder.isRecording && el.chkBurnTelemetry.checked,
              accentHex: state.accentHex,
              annotations: state.annotations,
              pendingLinePointId: state.pendingLinePointId,
            }
          );
        }

        eyeDetail.render(rawFrameCanvas, w, h, tracking, engineBadge);
        chart.render(curTime, dur, tracking?.dx ?? null, tracking?.dy ?? null, !paused && state.perfMode === 'high');

        if (state.models3dOpen) {
          face3d.render(
            tracking?.pose || { yaw: 0, pitch: 0, roll: 0 },
            { dx: tracking?.dx || 0, dy: tracking?.dy || 0 },
            rawFrameCanvas,
            w,
            h,
            tracking,
            state.annotations
          );
          eye3d.render(
            { dx: tracking?.dx || 0, dy: tracking?.dy || 0 },
            tracking?.ear ?? 0.3,
            Boolean(tracking?.isBlink),
            rawFrameCanvas,
            w,
            h,
            tracking
          );
        }

        if (recorder.isRecording && recorder.mode === 'composite') {
          renderCompositeRecordFrame();
        }
      }
    }
  } else if (state.forceRender) {
    state.forceRender = false;
    eyeDetail.render(null, 0, 0, null, '—');
    chart.render(0, 0, null, null, true);
    if (state.models3dOpen) {
      face3d.render({ yaw: 0, pitch: 0, roll: 0 }, { dx: 0, dy: 0 });
      eye3d.render({ dx: 0, dy: 0 }, 0.3, false);
    }
  }

  requestAnimationFrame(renderLoop);
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec - Math.floor(sec)) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

init();

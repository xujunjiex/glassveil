// Wallpaper Engine 独立入口：stage-config.json → 场景/灯光/PMREM → 可选 VRM 角色 → 玻璃雨滴后处理。
import * as THREE from 'three';
import { createStageManager } from './stage-loader.js';
import { createRainGlassPipeline } from './rain-glass.js';
import { createWallpaperFeiyu, buildRainAudio } from './wallpaper-feiyu.js';

const DEFAULTS = {
  stage: {
    modelUrl: null,
    position: [0, 0, -0.8],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    autoGround: true,
    castShadow: true,
    receiveShadow: true,
    envMapUrl: null,
    envIntensity: 0.65,
    backgroundColor: '#0d1620',
    fogColor: '#0e1924',
    fogDensity: 0.06,
  },
  lighting: {
    ambientColor: '#9ab8d4',
    ambientIntensity: 0.55,
    hemiSky: '#6ea8c8',
    hemiGround: '#241d26',
    hemiIntensity: 0.55,
    keyColor: '#ffe6cc',
    keyIntensity: 1.65,
    keyPos: [-1.2, 1.8, 1.5],
    rimWarmColor: '#ff9e58',
    rimWarmIntensity: 0.85,
    rimWarmPos: [1.3, 1.1, -0.6],
    rimCoolColor: '#58c4e8',
    rimCoolIntensity: 0.75,
    rimCoolPos: [-1.4, 1.2, -0.5],
  },
  camera: { fov: 28, viewH: 0.68, viewY: 0.65, parallaxX: 0.035, parallaxY: 0.02 },
  glass: {
    rainIntensity: 0.65,
    rainSpeed: 1.0,
    refractStrength: 0.045,
    baseFog: 0.55,
    breathMistStrength: 0.55,
    dofStart: 0.55,
    dofEnd: 2.6,
    dofStrength: 0.35,
  },
  audio: { enabled: false, volume: 0.45 },
  character: { modelUrl: null, credit: '' },
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const toNum = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const toBool = (v) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return /^(true|1|on|yes)$/i.test(v.trim());
  return false;
};
const deepClone = (o) => JSON.parse(JSON.stringify(o));
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function mergeDeep(base, extra) {
  const out = deepClone(base);
  if (!isPlainObject(extra)) return out;
  for (const key of Object.keys(extra)) {
    const ev = extra[key];
    if (isPlainObject(ev) && isPlainObject(out[key])) out[key] = mergeDeep(out[key], ev);
    else if (ev !== undefined) out[key] = isPlainObject(ev) || Array.isArray(ev) ? deepClone(ev) : ev;
  }
  return out;
}

const params = new URLSearchParams(location.search);
const uiEnabled = params.get('ui') === '1' || params.get('ui') === 'true';
const stageOverride = (params.get('stage') || '').trim();
const characterOverride = (params.get('character') || '').trim();

const canvas = document.getElementById('wp-canvas');
const creditEl = document.getElementById('credit');
const errEl = document.getElementById('err');
const uiEl = document.getElementById('ui');

const wp = {
  ready: false,
  feiyu: null,
  stage: null,
  rainGlass: null,
  config: null,
  setPaused: (isPaused = true) => setPaused(isPaused),
};
window.__wp = wp;

const view = {
  parallaxScale: 1,
  showCredit: true,
  fpsCap: 60,
};
let baseStageModelUrl = null;
let pristineConfig = null;
let pristineView = null;
let pendingProps = null;
let userPaused = false;
let initialized = false;
let rafId = 0;
let resizeRafId = 0;
let clockLast = 0;
let simLast = 0;
let fpsAccum = 0;

let renderer = null;
let scene = null;
let camera = null;
let root = null;
let stage = null;
let rainGlass = null;
let feiyu = null;

let audioCtx = null;
let audioMaster = null;
let audioNodes = null;

const parallaxPointer = { x: 0, y: 0 };
const parallaxCur = { x: 0, y: 0 };
const camState = { aspect: 1, fov: 28, viewH: 0.68, viewY: 0.65, distance: 1.36 };
const PALM_TOUCH_RADIUS = 0.075;
const STROKE_RADIUS = 0.055;
const strokePointer = { down: false, id: null, u0: 0.5, v0: 0.5, u1: 0.5, v1: 0.5 };

let uiBuilt = false;
let uiRefs = new Map();
let uiStatusEl = null;
let resizeBound = false;

function showFatal(message) {
  if (errEl) {
    errEl.textContent = message;
    errEl.hidden = false;
  }
  console.error('[wallpaper] ' + message);
}

function setUiStatus(msg) {
  if (!uiStatusEl) return;
  if (!msg) { uiStatusEl.hidden = true; uiStatusEl.textContent = ''; return; }
  uiStatusEl.hidden = false;
  uiStatusEl.textContent = msg;
}

// ── 音频（懒加载；任何浏览器手势都会补一次 resume） ────────────────────────
function ensureAudio() {
  if (audioCtx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try {
    audioCtx = new AC();
    audioMaster = audioCtx.createGain();
    audioMaster.gain.value = 0;
    audioMaster.connect(audioCtx.destination);
    audioNodes = {};
    buildRainAudio(audioCtx, audioMaster, audioNodes);
    return true;
  } catch (e) {
    console.warn('[wallpaper] 音频初始化失败：', e);
    try { if (audioCtx) audioCtx.close(); } catch (_) { /* noop */ }
    audioCtx = null;
    audioMaster = null;
    audioNodes = null;
    return false;
  }
}

function applyAudioState() {
  const cfg = wp.config && wp.config.audio;
  if (!cfg) return;
  const enabled = !!cfg.enabled;
  const vol = clamp(toNum(cfg.volume, 0.45), 0, 1);
  if (!enabled) {
    if (audioCtx) {
      try {
        const now = audioCtx.currentTime;
        audioMaster.gain.cancelScheduledValues(now);
        audioMaster.gain.setTargetAtTime(0, now, 0.08);
        audioCtx.suspend().catch(() => {});
      } catch (_) { /* noop */ }
    }
    return;
  }
  ensureAudio();
  if (!audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    audioMaster.gain.cancelScheduledValues(now);
    audioMaster.gain.setTargetAtTime(vol, now, 0.18);
    if (!userPaused && !document.hidden) audioCtx.resume().catch(() => {});
  } catch (_) { /* noop */ }
}

function resumeAudioOnGesture() {
  if (audioCtx && wp.config && wp.config.audio && wp.config.audio.enabled && !userPaused && !document.hidden) {
    audioCtx.resume().catch(() => {});
  }
}

// ── 相机 / 渲染尺寸 ────────────────────────────────────────────────────────
function resize() {
  if (!renderer || !camera || !wp.config) return;
  const cw = Math.max(1, window.innerWidth || 1);
  const ch = Math.max(1, window.innerHeight || 1);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const maxPixels = 3840 * 2160;
  if (cw * ch * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (cw * ch));
  dpr = Math.max(0.5, dpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(cw, ch, false);

  const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
  if (rainGlass) rainGlass.resize(buf.x, buf.y);

  const cc = wp.config.camera || DEFAULTS.camera;
  const aspect = cw / ch;
  const fov = clamp(toNum(cc.fov, 28), 5, 100);
  const baseH = Math.max(0.05, toNum(cc.viewH, 0.68));
  const viewY = toNum(cc.viewY, 0.65);
  // 极窄竖屏时略微拉远，避免角色肩膀被裁掉；常规 16:9 / 21:9 完全使用 viewH。
  const viewH = aspect < 0.55 ? baseH * Math.min(0.55 / Math.max(aspect, 0.25), 1.2) : baseH;
  const distance = viewH / (2 * Math.tan(fov * Math.PI / 360));

  camState.aspect = aspect;
  camState.fov = fov;
  camState.viewH = viewH;
  camState.viewY = viewY;
  camState.distance = distance;

  camera.aspect = aspect;
  camera.fov = fov;
  camera.near = 0.1;
  camera.far = 40;
  camera.updateProjectionMatrix();
  camera.position.set(parallaxCur.x, viewY + parallaxCur.y, distance);
  camera.lookAt(0, viewY, 0);
  camera.updateMatrixWorld(true);
}

function updateParallax(dt) {
  const cc = (wp.config && wp.config.camera) || DEFAULTS.camera;
  const tx = -parallaxPointer.x * toNum(cc.parallaxX, 0.035) * view.parallaxScale;
  const ty = -parallaxPointer.y * toNum(cc.parallaxY, 0.020) * view.parallaxScale;
  const k = 1 - Math.exp(-Math.max(0, dt) * 3.8);
  parallaxCur.x += (tx - parallaxCur.x) * k;
  parallaxCur.y += (ty - parallaxCur.y) * k;
  if (!camera) return;
  camera.position.set(parallaxCur.x, camState.viewY + parallaxCur.y, camState.distance);
  camera.lookAt(0, camState.viewY, 0);
  camera.updateMatrixWorld(true);
}

function onParallaxPointerMove(e) {
  const w = Math.max(1, window.innerWidth || 1);
  const h = Math.max(1, window.innerHeight || 1);
  parallaxPointer.x = clamp((e.clientX / w) * 2 - 1, -1, 1);
  parallaxPointer.y = clamp(1 - (e.clientY / h) * 2, -1, 1);
}
function resetParallaxPointer() { parallaxPointer.x = 0; parallaxPointer.y = 0; }
function onGlobalPointerUp(e) { if (e && e.pointerType === 'touch') resetParallaxPointer(); }

// ── 玻璃擦雾指针轨迹（屏幕 UV：u 左→右，v 底→顶） ──────────────────────────
function canvasUvFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  return {
    x: clamp((e.clientX - rect.left) / w, 0, 1),
    y: clamp(1 - (e.clientY - rect.top) / h, 0, 1),
  };
}
function onStrokePointerDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  if (e.isPrimary === false || strokePointer.down) return;
  const uv = canvasUvFromEvent(e);
  strokePointer.down = true;
  strokePointer.id = e.pointerId;
  strokePointer.u0 = uv.x; strokePointer.u1 = uv.x;
  strokePointer.v0 = uv.y; strokePointer.v1 = uv.y;
  try { if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
}
function onStrokePointerMove(e) {
  if (!strokePointer.down) return;
  if (strokePointer.id !== null && e.pointerId !== undefined && e.pointerId !== strokePointer.id) return;
  const uv = canvasUvFromEvent(e);
  strokePointer.u1 = uv.x;
  strokePointer.v1 = uv.y;
}
function endStrokePointer(e) {
  if (e && strokePointer.id !== null && e.pointerId !== undefined && e.pointerId !== strokePointer.id) return;
  strokePointer.down = false;
  strokePointer.id = null;
}
function resetStrokePointer(clearCoords = false) {
  strokePointer.down = false;
  strokePointer.id = null;
  if (clearCoords) {
    strokePointer.u0 = 0.5; strokePointer.v0 = 0.5;
    strokePointer.u1 = 0.5; strokePointer.v1 = 0.5;
  }
}

// ── 配置应用 / 热更新 ─────────────────────────────────────────────────────
function applyPropsToConfig(props) {
  const cfg = wp.config;
  if (!cfg || !props) return;
  const read = (...keys) => {
    for (const key of keys) {
      const p = props[key];
      if (p && Object.prototype.hasOwnProperty.call(p, 'value')) return p.value;
    }
    return undefined;
  };
  let v;
  v = read('rain_density', 'rainDensity', 'raindensity', 'rainintensity');
  if (v !== undefined) {
    const n = toNum(v, cfg.glass.rainIntensity);
    cfg.glass.rainIntensity = clamp(n > 1 ? n / 100 : n, 0, 1);
  }
  v = read('rain_speed', 'rainSpeed', 'rainspeed');
  if (v !== undefined) {
    const n = toNum(v, cfg.glass.rainSpeed);
    cfg.glass.rainSpeed = clamp(n > 2 ? n / 100 : n, 0, 2);
  }
  v = read('dof_strength', 'dofStrength', 'dofstrength');
  if (v !== undefined) {
    const n = toNum(v, cfg.glass.dofStrength);
    cfg.glass.dofStrength = clamp(n > 1 ? n / 100 : n, 0, 1);
  }
  v = read('base_fog', 'baseFog', 'basefog', 'fogamount');
  if (v !== undefined) {
    const n = toNum(v, cfg.glass.baseFog);
    cfg.glass.baseFog = clamp(n > 1 ? n / 100 : n, 0, 1);
  }
  v = read('breath_mist', 'breathMist', 'breathmist');
  if (v !== undefined) {
    const n = toNum(v, cfg.glass.breathMistStrength);
    cfg.glass.breathMistStrength = clamp(n > 1 ? n / 100 : n, 0, 1);
  }
  v = read('parallax');
  if (v !== undefined) {
    const n = toNum(v, view.parallaxScale);
    view.parallaxScale = clamp(n > 2 ? n / 100 : n, 0, 2);
  }
  v = read('audio_enabled', 'audioEnabled', 'audioenabled');
  if (v !== undefined) cfg.audio.enabled = toBool(v);
  v = read('audio_volume', 'audioVolume', 'audiovolume');
  if (v !== undefined) {
    const n = toNum(v, cfg.audio.volume);
    cfg.audio.volume = clamp(n > 1 ? n / 100 : n, 0, 1);
  }
  v = read('show_credit', 'showCredit', 'showcredit');
  if (v !== undefined) view.showCredit = toBool(v);
  v = read('fps_limit', 'fpsLimit', 'fpslimit');
  if (v !== undefined) {
    const n = Math.round(toNum(v, view.fpsCap));
    view.fpsCap = n <= 0 ? 0 : Math.max(1, n);
  }
  v = read('custom_model', 'customModel', 'custommodel', 'stagemodel');
  if (v !== undefined) {
    const path = String(v == null ? '' : v).trim();
    cfg.stage.modelUrl = path || baseStageModelUrl || null;
  }
}

let characterCredit = '';

function applyCredit() {
  if (!creditEl) return;
  const show = view.showCredit && !!characterCredit;
  creditEl.hidden = !show;
  creditEl.textContent = show ? characterCredit : '';
}

function refreshRuntime() {
  const cfg = wp.config;
  if (!cfg) return;
  if (rainGlass) rainGlass.setParams(cfg.glass);
  applyCredit();
  applyAudioState();
  fpsAccum = 0;
}

function handleUserProperties(props) {
  if (!props) return;
  if (!wp.config) {
    pendingProps = Object.assign(pendingProps || {}, props);
    return;
  }
  const beforeModel = wp.config.stage.modelUrl;
  applyPropsToConfig(props);
  refreshRuntime();
  syncUi();
  if (wp.config.stage.modelUrl !== beforeModel) reloadStage();
}

async function reloadStage() {
  if (!wp.stage || !wp.config) return false;
  setUiStatus('正在加载场景…');
  try {
    const result = await wp.stage.loadStage(wp.config.stage);
    if (result) {
      const s = wp.stage.getDebugState();
      const name = s.hasExternalModel ? (s.modelUrl || '').split('/').pop() : '占位弧幕';
      setUiStatus(`场景已加载：${name} · ${s.meshCount} mesh / ${s.triangleCount} triangles`);
      return true;
    }
    return false;
  } catch (err) {
    console.warn('[wallpaper] 场景加载失败，已回退到占位弧幕：', err);
    setUiStatus('场景加载失败，已保留占位弧幕（详情见控制台）。');
    return false;
  }
}

// ── 极简 UI（仅 ?ui=1） ───────────────────────────────────────────────────
function makeUiRow(parent, labelText, htmlFor) {
  const row = document.createElement('div');
  row.className = 'ui-row';
  const label = document.createElement('label');
  label.htmlFor = htmlFor;
  const span = document.createElement('span');
  span.textContent = labelText;
  label.appendChild(span);
  row.appendChild(label);
  parent.appendChild(row);
  return { row, label };
}

function setupUi() {
  if (!uiEnabled || uiBuilt || !uiEl) return;
  if (!wp.config) return;
  uiBuilt = true;
  const host = document.getElementById('ui-controls');
  if (!host) return;
  uiEl.hidden = false;

  const addRange = (key, labelText, min, max, step, getter, setter, fmt) => {
    const id = 'ui-' + key;
    const { row, label } = makeUiRow(host, labelText, id);
    const out = document.createElement('output');
    out.id = id + '-out';
    label.appendChild(out);
    const input = document.createElement('input');
    input.id = id; input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step);
    input.addEventListener('input', () => {
      const val = clamp(toNum(input.value, min), min, max);
      setter(val);
      out.textContent = fmt ? fmt(val) : String(val);
      refreshRuntime();
    });
    row.appendChild(input);
    uiRefs.set(key, { type: 'range', input, out, getter, fmt });
  };
  const addCheck = (key, labelText, getter, setter) => {
    const id = 'ui-' + key;
    const row = document.createElement('div'); row.className = 'ui-row';
    const label = document.createElement('label'); label.htmlFor = id;
    const input = document.createElement('input'); input.id = id; input.type = 'checkbox';
    input.addEventListener('change', () => { setter(!!input.checked); refreshRuntime(); });
    const span = document.createElement('span'); span.textContent = labelText;
    label.append(input, span); row.appendChild(label); host.appendChild(row);
    uiRefs.set(key, { type: 'check', input, getter });
  };
  const addSelect = (key, labelText, options, getter, setter) => {
    const id = 'ui-' + key;
    const { row } = makeUiRow(host, labelText, id);
    const select = document.createElement('select'); select.id = id;
    for (const o of options) {
      const opt = document.createElement('option'); opt.value = String(o.value); opt.textContent = o.label; select.appendChild(opt);
    }
    select.addEventListener('change', () => { setter(select.value); refreshRuntime(); });
    row.appendChild(select);
    uiRefs.set(key, { type: 'select', input: select, getter });
  };
  const addText = (key, labelText) => {
    const id = 'ui-' + key;
    const { row } = makeUiRow(host, labelText, id);
    const input = document.createElement('input'); input.id = id; input.type = 'text';
    input.placeholder = './assets/stage/your-scene.glb';
    input.spellcheck = false;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyCustomModelFromUi(); });
    row.appendChild(input);
    uiRefs.set(key, { type: 'text', input });
  };

  addRange('rainDensity', '雨滴密度', 0, 1, 0.01, () => wp.config.glass.rainIntensity, (v) => { wp.config.glass.rainIntensity = v; }, (v) => v.toFixed(2));
  addRange('rainSpeed', '雨滴速度', 0, 2, 0.05, () => wp.config.glass.rainSpeed, (v) => { wp.config.glass.rainSpeed = v; }, (v) => v.toFixed(2));
  addRange('dofStrength', '背景景深虚化', 0, 1, 0.01, () => wp.config.glass.dofStrength, (v) => { wp.config.glass.dofStrength = v; }, (v) => v.toFixed(2));
  addRange('baseFog', '玻璃薄雾', 0, 1, 0.01, () => wp.config.glass.baseFog, (v) => { wp.config.glass.baseFog = v; }, (v) => v.toFixed(2));
  addRange('breathMist', '呼气哈气雾量', 0, 1, 0.01, () => wp.config.glass.breathMistStrength, (v) => { wp.config.glass.breathMistStrength = v; }, (v) => v.toFixed(2));
  addRange('parallax', '视差强度', 0, 2, 0.05, () => view.parallaxScale, (v) => { view.parallaxScale = v; }, (v) => v.toFixed(2));
  addRange('audioVolume', '雨声音量', 0, 1, 0.01, () => wp.config.audio.volume, (v) => { wp.config.audio.volume = v; }, (v) => v.toFixed(2));
  addCheck('audioEnabled', '雨声开关', () => wp.config.audio.enabled, (v) => { wp.config.audio.enabled = v; });
  addCheck('showCredit', '显示模型署名', () => view.showCredit, (v) => { view.showCredit = v; });
  addSelect('fpsLimit', 'FPS 上限', [
    { label: '30 FPS', value: '30' }, { label: '60 FPS', value: '60' },
    { label: '120 FPS', value: '120' }, { label: '不限制', value: '0' },
  ], () => String(view.fpsCap), (v) => {
    const n = Math.round(toNum(v, 60));
    view.fpsCap = n <= 0 ? 0 : clamp(n, 15, 240);
  });
  addText('customModel', '自定义 .glb 场景路径');

  const actions = document.createElement('div');
  actions.className = 'ui-actions';
  const clearFogBtn = document.createElement('button');
  clearFogBtn.type = 'button';
  clearFogBtn.className = 'ui-btn';
  clearFogBtn.textContent = '清空雾气';
  clearFogBtn.addEventListener('click', () => {
    if (wp.rainGlass && wp.rainGlass.clearFog) wp.rainGlass.clearFog();
    setUiStatus('雾气已清空。');
  });
  const resetRainBtn = document.createElement('button');
  resetRainBtn.type = 'button';
  resetRainBtn.className = 'ui-btn';
  resetRainBtn.textContent = '重置雨滴';
  resetRainBtn.addEventListener('click', () => {
    if (wp.rainGlass && wp.rainGlass.resetRain) wp.rainGlass.resetRain();
    setUiStatus('雨滴已重置。');
  });
  actions.appendChild(clearFogBtn);
  actions.appendChild(resetRainBtn);
  host.appendChild(actions);

  uiStatusEl = document.createElement('div');
  uiStatusEl.id = 'ui-status'; uiStatusEl.className = 'ui-note'; uiStatusEl.hidden = true;
  host.appendChild(uiStatusEl);

  const closeBtn = document.getElementById('ui-close');
  if (closeBtn) closeBtn.addEventListener('click', () => { uiEl.hidden = true; });
  const applyBtn = document.getElementById('ui-apply-stage');
  if (applyBtn) applyBtn.addEventListener('click', () => applyCustomModelFromUi());
  const resetBtn = document.getElementById('ui-reset');
  if (resetBtn) resetBtn.addEventListener('click', resetUiParameters);
  syncUi(true);
}

function syncUi(force = false) {
  if (!uiBuilt || !wp.config) return;
  for (const [key, ref] of uiRefs) {
    if (ref.type === 'text') {
      const custom = wp.config.stage.modelUrl && wp.config.stage.modelUrl !== baseStageModelUrl ? wp.config.stage.modelUrl : '';
      if (force || document.activeElement !== ref.input) ref.input.value = custom || '';
      continue;
    }
    if (ref.type === 'check') { ref.input.checked = !!ref.getter(); continue; }
    const value = ref.getter();
    if (ref.type === 'range') {
      ref.input.value = String(value);
      if (ref.out) ref.out.textContent = ref.fmt ? ref.fmt(value) : String(value);
    } else if (ref.type === 'select') {
      ref.input.value = String(value);
    }
  }
}

function applyCustomModelFromUi() {
  const ref = uiRefs.get('customModel');
  if (!ref) return;
  const raw = ref.input.value.trim();
  const next = raw || baseStageModelUrl || null;
  if (wp.config.stage.modelUrl === next) {
    setUiStatus('场景路径没有变化。');
    return;
  }
  wp.config.stage.modelUrl = next;
  reloadStage();
}

function resetUiParameters() {
  if (!wp.config || !pristineConfig) return;
  const beforeModel = wp.config.stage.modelUrl;
  wp.config = deepClone(pristineConfig);
  if (pristineView) {
    view.parallaxScale = pristineView.parallaxScale;
    view.showCredit = pristineView.showCredit;
    view.fpsCap = pristineView.fpsCap;
  }
  refreshRuntime();
  syncUi(true);
  if (wp.config.stage.modelUrl !== beforeModel) reloadStage();
  setUiStatus('已恢复页面初始参数。');
}

// ── 渲染循环 ──────────────────────────────────────────────────────────────
function step(dt) {
  updateParallax(dt);
  if (wp.feiyu) wp.feiyu.update(dt);
  if (wp.rainGlass) {
    if (wp.feiyu && wp.feiyu.getBreathMist) {
      const m = wp.feiyu.getBreathMist();
      wp.rainGlass.setBreathMist(m.x, m.y, m.strength);
    }
    if (wp.feiyu && wp.feiyu.getPalmScreenPos) {
      const p = wp.feiyu.getPalmScreenPos();
      wp.rainGlass.setPalmContact(p.x, p.y, p.strength, PALM_TOUCH_RADIUS);
    }
    wp.rainGlass.setStroke(
      strokePointer.u0, strokePointer.v0,
      strokePointer.u1, strokePointer.v1,
      strokePointer.down, STROKE_RADIUS,
    );
    strokePointer.u0 = strokePointer.u1;
    strokePointer.v0 = strokePointer.v1;
    wp.rainGlass.render(scene, camera, dt);
  }
}

function frame(now) {
  rafId = 0;
  if (!initialized || userPaused || document.hidden) return;
  rafId = requestAnimationFrame(frame);
  if (!clockLast) { clockLast = now; simLast = now; return; }
  const deltaMs = Math.max(0, now - clockLast);
  clockLast = now;
  fpsAccum += deltaMs;
  const interval = view.fpsCap > 0 ? 1000 / view.fpsCap : 0;
  if (interval > 0 && fpsAccum < interval - 0.25) return;
  if (interval > 0) fpsAccum = Math.min(fpsAccum - interval, interval);
  else fpsAccum = 0;
  const dt = Math.min(0.25, Math.max(0, (now - simLast) / 1000) || 1 / 60);
  simLast = now;
  step(dt);
}

function scheduleResize() {
  if (resizeRafId) return;
  resizeRafId = requestAnimationFrame(() => {
    resizeRafId = 0;
    resize();
  });
}

function clearInteractiveInput() {
  resetStrokePointer(true);
  resetParallaxPointer();
  if (wp.feiyu && wp.feiyu.cancelInput) wp.feiyu.cancelInput();
}

function syncRunning() {
  if (!initialized) return;
  const active = !userPaused && !document.hidden;
  if (active) {
    if (!rafId) {
      clockLast = 0; simLast = 0; fpsAccum = 0;
      rafId = requestAnimationFrame(frame);
    }
    if (audioCtx && wp.config && wp.config.audio.enabled) audioCtx.resume().catch(() => {});
    else if (audioCtx) audioCtx.suspend().catch(() => {});
  } else {
    clearInteractiveInput();
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (audioCtx) audioCtx.suspend().catch(() => {});
  }
}

function setPaused(isPaused = true) {
  userPaused = !!isPaused;
  if (userPaused) clearInteractiveInput();
  syncRunning();
}

function onVisibilityChange() {
  if (document.hidden) clearInteractiveInput();
  syncRunning();
}

function disposeAll() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  if (resizeRafId) { cancelAnimationFrame(resizeRafId); resizeRafId = 0; }
  if (rainGlass && rainGlass.dispose) { try { rainGlass.dispose(); } catch (_) { /* noop */ } }
  if (feiyu && feiyu.dispose) { try { feiyu.dispose(); } catch (_) { /* noop */ } }
  if (stage && stage.dispose) { try { stage.dispose(); } catch (_) { /* noop */ } }
  if (audioCtx && audioCtx.close) { try { audioCtx.close().catch(() => {}); } catch (_) { /* noop */ } }
  if (renderer && renderer.dispose) { try { renderer.dispose(); } catch (_) { /* noop */ } }
}

// Wallpaper Engine 属性监听（含用户属性、全局 FPS 设置与暂停）。
window.wallpaperPropertyListener = {
  applyUserProperties(props) { handleUserProperties(props); },
  applyGeneralProperties(props) {
    if (props && props.fps !== undefined) {
      const n = Math.round(toNum(props.fps, view.fpsCap));
      view.fpsCap = n <= 0 ? 0 : Math.max(1, n);
      fpsAccum = 0;
      syncUi();
    }
  },
  setPaused(isPaused) { setPaused(!!isPaused); },
};

// ── 启动 ──────────────────────────────────────────────────────────────────
async function boot() {
  if (!canvas) { showFatal('找不到画布元素 #wp-canvas'); return; }

  let loaded = {};
  try {
    const res = await fetch('./stage-config.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    loaded = await res.json();
  } catch (err) {
    console.warn('[wallpaper] stage-config.json 读取失败，使用内置默认配置：', err);
    loaded = {};
  }
  wp.config = mergeDeep(DEFAULTS, loaded);
  baseStageModelUrl = stageOverride || wp.config.stage.modelUrl || null;
  wp.config.stage.modelUrl = baseStageModelUrl;
  const characterCfg = wp.config.character || (wp.config.character = { modelUrl: null, credit: '' });
  const characterUrl = characterOverride || characterCfg.modelUrl || null;
  characterCfg.modelUrl = characterUrl;

  if (pendingProps) {
    const queued = pendingProps;
    pendingProps = null;
    applyPropsToConfig(queued);
  }
  pristineConfig = deepClone(wp.config);
  pristineView = { parallaxScale: view.parallaxScale, showCredit: view.showCredit, fpsCap: view.fpsCap };

  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: false, alpha: false, depth: true, stencil: false,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    showFatal('WebGL2 初始化失败：' + (err && err.message ? err.message : err));
    return;
  }
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 1);
  renderer.autoClear = true;

  scene = new THREE.Scene();
  root = new THREE.Group();
  root.name = 'WallpaperCharacterRoot';
  scene.add(root);

  camera = new THREE.PerspectiveCamera(toNum(wp.config.camera.fov, 28), 1, 0.1, 40);
  camera.position.set(0, toNum(wp.config.camera.viewY, 0.65), 1.36);
  camera.lookAt(0, toNum(wp.config.camera.viewY, 0.65), 0);
  camera.updateMatrixWorld(true);

  window.addEventListener('pointermove', onParallaxPointerMove, { passive: true });
  window.addEventListener('pointerup', onGlobalPointerUp, { passive: true });
  window.addEventListener('pointercancel', resetParallaxPointer, { passive: true });
  window.addEventListener('blur', resetParallaxPointer);
  document.addEventListener('mouseleave', resetParallaxPointer);
  canvas.addEventListener('pointerdown', onStrokePointerDown, { passive: true });
  window.addEventListener('pointermove', onStrokePointerMove, { passive: true });
  window.addEventListener('pointerup', endStrokePointer, { passive: true });
  window.addEventListener('pointercancel', endStrokePointer, { passive: true });
  window.addEventListener('blur', resetStrokePointer);
  canvas.addEventListener('lostpointercapture', endStrokePointer);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pointerdown', resumeAudioOnGesture, { passive: true });
  window.addEventListener('keydown', resumeAudioOnGesture);

  stage = createStageManager({ THREE, scene, renderer });
  wp.stage = stage;
  stage.applyLighting(wp.config.lighting);

  rainGlass = createRainGlassPipeline({ THREE, renderer, cam: camera });
  wp.rainGlass = rainGlass;
  rainGlass.setParams(wp.config.glass);

  if (!resizeBound) {
    window.addEventListener('resize', scheduleResize, { passive: true });
    window.addEventListener('pagehide', disposeAll);
    resizeBound = true;
  }

  setupUi();
  resize();
  refreshRuntime();

  const stagePromise = stage.loadStage(wp.config.stage).then((res) => {
    if (uiEnabled) {
      const s = stage.getDebugState();
      const name = s.hasExternalModel ? (s.modelUrl || '').split('/').pop() : '占位弧幕';
      if (!uiStatusEl || uiStatusEl.hidden) setUiStatus(`场景就绪：${name}`);
    }
    return res;
  }).catch((err) => {
    console.warn('[wallpaper] 舞台加载失败，已保留占位弧幕：', err);
    setUiStatus('舞台加载失败，已保留占位弧幕（详情见控制台）。');
    return null;
  });

  const feiyuPromise = characterUrl
    ? createWallpaperFeiyu({
        THREE, scene, root, cam: camera, renderer, modelUrl: characterUrl,
        onProgress: (p) => { if (uiEnabled) setUiStatus(`角色加载中 ${Math.round(p * 100)}%`); },
      }).catch((err) => {
        console.warn('[wallpaper] 角色模型加载失败（不影响玻璃壁纸）：', err);
        return null;
      })
    : Promise.resolve(null);

  const [, loadedFeiyu] = await Promise.all([stagePromise, feiyuPromise, rainGlass.ready]);
  if (loadedFeiyu) {
    feiyu = loadedFeiyu;
    wp.feiyu = loadedFeiyu;
    characterCredit = String(characterCfg.credit || '').trim();
    if (!characterCredit) console.warn('[wallpaper] character.credit 为空；如角色模型许可要求署名，请在 stage-config.json 中填写。');
  } else if (characterUrl) {
    setUiStatus('角色模型加载失败；已继续运行玻璃壁纸（详情见控制台）。');
  }

  resize();
  refreshRuntime();
  syncUi(true);

  // 首帧同步渲染，ready 之后才交给 rAF；Wallpaper Engine 捕获首帧即完整画面。
  step(1 / 60);
  initialized = true;
  wp.ready = !!(stage && rainGlass);
  if (uiEnabled) setUiStatus(wp.ready ? '就绪 · 拖入 .glb / .gltf 可换景' : '');
  console.info('[wallpaper] ready', wp.ready, 'stage', stage.getDebugState(), 'glass', rainGlass.getInfo(), 'feiyu', wp.feiyu ? wp.feiyu.getDebugState() : null);
  syncRunning();
}

boot().catch((err) => {
  showFatal('壁纸初始化失败：' + (err && err.message ? err.message : err));
});

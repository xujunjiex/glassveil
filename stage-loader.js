// 声明式舞台加载器：PBR .glb/.gltf 插拔 + 统一灯光 + PMREM 环境 + 桌面拖拽预览。
// 无外部场景时显示本项目自写的雨夜淋浴间背景；它只是玻璃后方的自发光绘景。
// 支持 Draco 压缩的 glTF（KHR_draco_mesh_compression），解码器随仓库分发。
import { GLTFLoader } from './vendor/vrm-runtime.min.js';
import { DRACOLoader } from './vendor/DRACOLoader.js';

const STAGE_DEFAULTS = {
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
};

const LIGHT_DEFAULTS = {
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
};

const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const arr3 = (v, fallback) => (Array.isArray(v) && v.length >= 3 ? [num(v[0], fallback[0]), num(v[1], fallback[1]), num(v[2], fallback[2])] : fallback.slice());
const str = (v, fallback) => (typeof v === 'string' && v.length ? v : fallback);

function normalizeStageCfg(cfg = {}) {
  return {
    modelUrl: typeof cfg.modelUrl === 'string' && cfg.modelUrl.trim() ? cfg.modelUrl.trim() : null,
    position: arr3(cfg.position, STAGE_DEFAULTS.position),
    rotation: arr3(cfg.rotation, STAGE_DEFAULTS.rotation),
    scale: arr3(cfg.scale, STAGE_DEFAULTS.scale),
    autoGround: cfg.autoGround !== false,
    castShadow: cfg.castShadow !== false,
    receiveShadow: cfg.receiveShadow !== false,
    envMapUrl: typeof cfg.envMapUrl === 'string' && cfg.envMapUrl.trim() ? cfg.envMapUrl.trim() : null,
    envIntensity: Math.max(0, num(cfg.envIntensity, STAGE_DEFAULTS.envIntensity)),
    backgroundColor: str(cfg.backgroundColor, STAGE_DEFAULTS.backgroundColor),
    fogColor: str(cfg.fogColor, STAGE_DEFAULTS.fogColor),
    fogDensity: Math.max(0, num(cfg.fogDensity, STAGE_DEFAULTS.fogDensity)),
  };
}

function normalizeLightingCfg(cfg = {}) {
  return {
    ambientColor: str(cfg.ambientColor, LIGHT_DEFAULTS.ambientColor),
    ambientIntensity: Math.max(0, num(cfg.ambientIntensity, LIGHT_DEFAULTS.ambientIntensity)),
    hemiSky: str(cfg.hemiSky, LIGHT_DEFAULTS.hemiSky),
    hemiGround: str(cfg.hemiGround, LIGHT_DEFAULTS.hemiGround),
    hemiIntensity: Math.max(0, num(cfg.hemiIntensity, LIGHT_DEFAULTS.hemiIntensity)),
    keyColor: str(cfg.keyColor, LIGHT_DEFAULTS.keyColor),
    keyIntensity: Math.max(0, num(cfg.keyIntensity, LIGHT_DEFAULTS.keyIntensity)),
    keyPos: arr3(cfg.keyPos, LIGHT_DEFAULTS.keyPos),
    rimWarmColor: str(cfg.rimWarmColor, LIGHT_DEFAULTS.rimWarmColor),
    rimWarmIntensity: Math.max(0, num(cfg.rimWarmIntensity, LIGHT_DEFAULTS.rimWarmIntensity)),
    rimWarmPos: arr3(cfg.rimWarmPos, LIGHT_DEFAULTS.rimWarmPos),
    rimCoolColor: str(cfg.rimCoolColor, LIGHT_DEFAULTS.rimCoolColor),
    rimCoolIntensity: Math.max(0, num(cfg.rimCoolIntensity, LIGHT_DEFAULTS.rimCoolIntensity)),
    rimCoolPos: arr3(cfg.rimCoolPos, LIGHT_DEFAULTS.rimCoolPos),
  };
}

function disposeObject3D(root, skipSet) {
  if (!root) return;
  const textures = new Set();
  const materials = new Set();
  const geometries = new Set();
  const skeletons = new Set();
  root.traverse((o) => {
    if (o.geometry) geometries.add(o.geometry);
    if (o.isSkinnedMesh && o.skeleton) skeletons.add(o.skeleton);
    if (o.isInstancedMesh && typeof o.dispose === 'function') { try { o.dispose(); } catch (_) { /* noop */ } }
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) {
      if (!m) continue;
      materials.add(m);
      for (const k of Object.keys(m)) {
        const v = m[k];
        if (v && v.isTexture) textures.add(v);
        else if (Array.isArray(v)) for (const it of v) if (it && it.isTexture) textures.add(it);
        else if (k === 'uniforms' && v && typeof v === 'object') {
          for (const u of Object.values(v)) if (u && u.value && u.value.isTexture) textures.add(u.value);
        }
      }
    }
  });
  for (const s of skeletons) {
    try { if (typeof s.dispose === 'function') s.dispose(); else if (s.boneTexture) s.boneTexture.dispose(); } catch (_) { /* noop */ }
  }
  for (const t of textures) if (!skipSet || !skipSet.has(t)) { try { t.dispose(); } catch (_) { /* noop */ } }
  for (const m of materials) { try { m.dispose(); } catch (_) { /* noop */ } }
  for (const g of geometries) { try { g.dispose(); } catch (_) { /* noop */ } }
}

function disposeEnvironmentScene(envScene) {
  const cache = new Set();
  envScene.traverse((o) => {
    if (o.geometry && !cache.has(o.geometry)) { cache.add(o.geometry); o.geometry.dispose(); }
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) if (m && !cache.has(m)) { cache.add(m); m.dispose(); }
  });
}

export function createStageManager({ THREE, scene, renderer }) {
  if (!THREE || !scene || !renderer) throw new Error('createStageManager: 缺少 THREE / scene / renderer');

  const pmrem = new THREE.PMREMGenerator(renderer);
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./vendor/draco/');
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  const textureLoader = new THREE.TextureLoader();
  const stageRoot = new THREE.Group();
  stageRoot.name = 'StageRoot';
  const lightRoot = new THREE.Group();
  lightRoot.name = 'StageLighting';
  scene.add(stageRoot);
  scene.add(lightRoot);

  let backdrop = null;
  let activeModel = null;
  let currentStageCfg = null;
  let currentModelUrl = null;
  let meshCount = 0;
  let triangleCount = 0;
  let loadSeq = 0;
  let disposed = false;
  let dragRegistered = false;

  // ── 灯光 ──────────────────────────────────────────────────────────────────
  const ambientLight = new THREE.AmbientLight(LIGHT_DEFAULTS.ambientColor, LIGHT_DEFAULTS.ambientIntensity);
  const hemiLight = new THREE.HemisphereLight(LIGHT_DEFAULTS.hemiSky, LIGHT_DEFAULTS.hemiGround, LIGHT_DEFAULTS.hemiIntensity);
  const keyLight = new THREE.DirectionalLight(LIGHT_DEFAULTS.keyColor, LIGHT_DEFAULTS.keyIntensity);
  const keyTarget = new THREE.Object3D();
  keyTarget.position.set(0, 0.65, -0.15);
  keyLight.target = keyTarget;
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -1.2;
  keyLight.shadow.camera.right = 1.2;
  keyLight.shadow.camera.top = 1.2;
  keyLight.shadow.camera.bottom = -1.2;
  keyLight.shadow.camera.near = 0.08;
  keyLight.shadow.camera.far = 8.0;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  keyLight.shadow.camera.updateProjectionMatrix();

  const warmDir = new THREE.DirectionalLight(LIGHT_DEFAULTS.rimWarmColor, 0.5);
  const warmTarget = new THREE.Object3D();
  warmTarget.position.set(0, 0.65, -0.12);
  warmDir.target = warmTarget;
  const warmPoint = new THREE.PointLight(LIGHT_DEFAULTS.rimWarmColor, 0.8, 0, 2);
  const coolDir = new THREE.DirectionalLight(LIGHT_DEFAULTS.rimCoolColor, 0.5);
  const coolTarget = new THREE.Object3D();
  coolTarget.position.set(0, 0.65, -0.12);
  coolDir.target = coolTarget;
  const coolPoint = new THREE.PointLight(LIGHT_DEFAULTS.rimCoolColor, 0.8, 0, 2);

  lightRoot.add(
    ambientLight, hemiLight, keyLight, keyTarget,
    warmDir, warmTarget, warmPoint, coolDir, coolTarget, coolPoint,
  );

  function applyLighting(lightingCfg = {}) {
    const c = normalizeLightingCfg(lightingCfg || {});
    ambientLight.color.set(c.ambientColor);
    ambientLight.intensity = c.ambientIntensity;
    hemiLight.color.set(c.hemiSky);
    hemiLight.groundColor.set(c.hemiGround);
    hemiLight.intensity = c.hemiIntensity;
    keyLight.color.set(c.keyColor);
    keyLight.intensity = c.keyIntensity;
    keyLight.position.fromArray(c.keyPos);
    keyTarget.updateMatrixWorld();
    keyLight.shadow.needsUpdate = true;

    warmDir.color.set(c.rimWarmColor);
    warmDir.intensity = c.rimWarmIntensity * 0.62;
    warmDir.position.fromArray(c.rimWarmPos);
    warmTarget.updateMatrixWorld();
    warmPoint.color.set(c.rimWarmColor);
    warmPoint.intensity = c.rimWarmIntensity * 0.95;
    warmPoint.position.fromArray(c.rimWarmPos);

    coolDir.color.set(c.rimCoolColor);
    coolDir.intensity = c.rimCoolIntensity * 0.62;
    coolDir.position.fromArray(c.rimCoolPos);
    coolTarget.updateMatrixWorld();
    coolPoint.color.set(c.rimCoolColor);
    coolPoint.intensity = c.rimCoolIntensity * 0.95;
    coolPoint.position.fromArray(c.rimCoolPos);
  }
  applyLighting();

  // ── PMREM 环境 ────────────────────────────────────────────────────────────
  let envRT = null;
  let envKey = null;
  let proceduralRT = null;

  function addEnvPanel(envScene, { w, h, pos, lookAt, rgb, opacity = 1 }) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]),
      side: THREE.DoubleSide,
      toneMapped: false,
      transparent: opacity < 1,
      opacity,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
  }

  function getProceduralEnv() {
    if (proceduralRT) return proceduralRT;
    const envScene = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(22, 32, 20),
      new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.009, 0.016, 0.032), side: THREE.BackSide, toneMapped: false, depthWrite: false }),
    );
    envScene.add(sky);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.012, 0.016, 0.024), toneMapped: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.7;
    envScene.add(floor);

    // 左侧冷青窗口：大面柔光 + 两条更亮的高光条
    addEnvPanel(envScene, { w: 3.8, h: 5.2, pos: [-6.4, 1.6, -1.6], lookAt: [0, 1.0, 0], rgb: [0.20, 0.80, 1.35] });
    addEnvPanel(envScene, { w: 0.55, h: 4.4, pos: [-8.3, 1.4, 0.4], lookAt: [0, 1.0, 0], rgb: [0.70, 1.90, 2.80] });
    addEnvPanel(envScene, { w: 0.42, h: 3.0, pos: [-5.8, 3.6, 1.2], lookAt: [0, 1.0, 0], rgb: [0.36, 1.15, 1.75] });
    // 右侧暖橙灯面：主面 + 柔和溢光
    addEnvPanel(envScene, { w: 2.8, h: 3.4, pos: [6.6, 1.0, -0.9], lookAt: [0, 1.0, 0], rgb: [2.30, 0.88, 0.30] });
    addEnvPanel(envScene, { w: 1.1, h: 2.2, pos: [5.1, 0.5, 1.4], lookAt: [0, 1.0, 0], rgb: [1.50, 0.55, 0.18] });
    // 顶部与后方的低亮补光，避免金属只反射两块硬板
    addEnvPanel(envScene, { w: 6.0, h: 1.3, pos: [0, 7.0, -2.0], lookAt: [0, 1.0, 0], rgb: [0.10, 0.16, 0.24] });
    addEnvPanel(envScene, { w: 2.0, h: 1.8, pos: [0.6, 1.1, -9.0], lookAt: [0, 1.0, 0], rgb: [0.08, 0.22, 0.32] });

    const prevTarget = renderer.getRenderTarget();
    proceduralRT = pmrem.fromScene(envScene, 0.055, 0.1, 80, { size: 256 });
    renderer.setRenderTarget(prevTarget);
    disposeEnvironmentScene(envScene);
    return proceduralRT;
  }

  async function applyEnvironment(url, intensity, seq) {
    scene.environmentIntensity = intensity;
    const key = url || '__procedural__';
    if (envKey !== key || !envRT) {
      let nextRT = null;
      let resolvedKey = url || '__procedural__';
      if (!url) {
        nextRT = getProceduralEnv();
      } else {
        let tex = null;
        try {
          tex = await textureLoader.loadAsync(url);
          if (seq !== loadSeq) { tex.dispose(); return; }
          tex.mapping = THREE.EquirectangularReflectionMapping;
          tex.colorSpace = THREE.SRGBColorSpace;
          const prevTarget = renderer.getRenderTarget();
          nextRT = pmrem.fromEquirectangular(tex);
          renderer.setRenderTarget(prevTarget);
        } catch (err) {
          console.warn('[stage-loader] 全景环境贴图加载失败，回退到程序化环境：', url, err && err.message ? err.message : err);
          nextRT = getProceduralRT();
          resolvedKey = '__procedural__';
        } finally {
          if (tex) tex.dispose();
        }
      }
      if (seq !== loadSeq) {
        if (nextRT && nextRT !== proceduralRT) nextRT.dispose();
        return;
      }
      if (envRT && envRT !== proceduralRT && envRT !== nextRT) envRT.dispose();
      envKey = resolvedKey;
      envRT = nextRT;
      scene.environment = envRT.texture;
    }
    scene.environmentIntensity = intensity;
  }

  function getProceduralRT() { return getProceduralEnv(); }

  // ── 雨夜淋浴间背景 ────────────────────────────────────────────────────────
  // 自写的程序化绘景：釉面砖、左窗、淋浴杆 / 花洒、右侧置物槽与暖灯。
  // 它是「玻璃后面有什么」的可读细节来源；没有引入参考项目的 shader 或贴图。
  function addBackdrop() {
    if (backdrop) return;
    const geo = new THREE.PlaneGeometry(9, 7);
    const mat = new THREE.ShaderMaterial({
      depthWrite: false,
      fog: false,
      toneMapped: false,
      vertexShader: /* glsl */`
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec3 vWorld;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
                     mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float sdBox(vec2 p, vec2 b, float r) {
          vec2 d = abs(p) - b + r;
          return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
        }
        float sdSeg(vec2 p, vec2 a, vec2 b) {
          vec2 pa = p - a;
          vec2 ba = b - a;
          float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
          return length(pa - ba * h);
        }
        float glow(vec2 p, vec2 c, vec2 r) {
          vec2 d = (p - c) / r;
          return exp(-dot(d, d));
        }
        vec3 chrome(vec2 p, float h, float warmAmt) {
          vec3 base = mix(vec3(0.045, 0.075, 0.085), vec3(0.42, 0.56, 0.57), h);
          return base + vec3(0.58, 0.34, 0.15) * warmAmt * (0.25 + 0.75 * h);
        }

        void main() {
          vec2 p = vWorld.xy;

          // 叠铺釉面砖。中等亮度 + 少量变化，让玻璃被擦开时有内容可读。
          vec2 tileSize = vec2(0.132, 0.264);
          vec2 q = p / tileSize;
          vec2 id = floor(q);
          vec2 f = fract(q);
          vec2 edge = min(f, 1.0 - f) * tileSize;
          float grout = smoothstep(0.0022, 0.0075, min(edge.x, edge.y));
          float rnd = hash21(id + vec2(17.0, 4.0));
          vec3 tile = mix(vec3(0.034, 0.073, 0.082), vec3(0.073, 0.132, 0.146), rnd);
          tile *= 0.88 + 0.24 * vnoise(p * 1.6 + 3.7);
          vec3 col = mix(tile, vec3(0.011, 0.018, 0.020), grout * 0.72);

          // 釉面：砖边高光和缓慢的湿痕，避免整面墙变成均匀噪点。
          float bevel = smoothstep(0.020, 0.003, min(edge.x, edge.y));
          col += tile * bevel * (0.14 + 0.08 * f.y);
          float streak = vnoise(vec2(p.x * 38.0, p.y * 3.2 + id.y * 2.7));
          col += vec3(0.014, 0.028, 0.030) * smoothstep(0.78, 0.99, streak) * smoothstep(0.12, 0.55, p.y);

          // 整体的冷色环境与上下明暗。
          col *= 0.62 + 0.58 * smoothstep(-0.05, 1.30, p.y);
          col += vec3(0.020, 0.065, 0.082) * glow(p, vec2(-0.78, 0.92), vec2(0.55, 0.62));

          // 右侧暖灯在墙面上的漫反射。
          vec2 lampPos = vec2(0.86, 0.92);
          float lampGlow = glow(p, lampPos, vec2(0.44, 0.54));
          col += vec3(0.56, 0.27, 0.10) * lampGlow * 0.58;
          col += vec3(0.30, 0.12, 0.045) * glow(p, lampPos, vec2(0.18, 0.22)) * 0.35;

          // 左侧雨窗：冷色玻璃、竖框、横档和几道雨线。
          float win = smoothstep(-0.985, -0.945, p.x) * (1.0 - smoothstep(-0.735, -0.695, p.x))
                    * smoothstep(0.42, 0.47, p.y) * (1.0 - smoothstep(1.17, 1.22, p.y));
          vec3 sky = mix(vec3(0.020, 0.058, 0.085), vec3(0.070, 0.170, 0.225), smoothstep(0.45, 1.20, p.y));
          float rain = 0.0;
          for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float u = p.x * (31.0 + 11.0 * fi) + p.y * (5.0 + 2.0 * fi) + fi * 9.0;
            float s = fract(u * 0.19 + fi * 0.31);
            rain += smoothstep(0.88, 1.0, s) * (0.35 + 0.25 * fi);
          }
          sky += vec3(0.30, 0.48, 0.55) * rain * 0.12;
          float mullion = max(
            smoothstep(0.010, 0.003, abs(p.x + 0.858)),
            smoothstep(0.013, 0.004, abs(p.y - 0.86)) + smoothstep(0.013, 0.004, abs(p.y - 1.08))
          );
          col = mix(col, sky, win * (1.0 - 0.90 * clamp(mullion, 0.0, 1.0)));
          col = mix(col, vec3(0.012, 0.018, 0.021), win * clamp(mullion, 0.0, 1.0) * 0.90);
          float winOuter = smoothstep(-1.030, -1.000, p.x) * (1.0 - smoothstep(-0.680, -0.650, p.x))
                         * smoothstep(0.395, 0.425, p.y) * (1.0 - smoothstep(1.205, 1.235, p.y));
          float winFrame = winOuter * max(
            max(smoothstep(0.024, 0.010, abs(p.x + 1.000)), smoothstep(0.024, 0.010, abs(p.x + 0.680))),
            max(smoothstep(0.024, 0.010, abs(p.y - 1.220)), smoothstep(0.024, 0.010, abs(p.y - 0.410)))
          );
          col = mix(col, vec3(0.008, 0.012, 0.014), clamp(winFrame, 0.0, 1.0) * 0.88);

          // 淋浴立杆与顶喷。位置避开画面正中的角色剪影。
          float railX = p.x + 0.475;
          float railD = sdSeg(p, vec2(-0.475, 0.30), vec2(-0.475, 1.10));
          float railMask = smoothstep(0.0105, 0.0075, railD);
          float railH = smoothstep(-0.45, 0.55, railX / 0.0105);
          col = mix(col, chrome(p, clamp(railH, 0.0, 1.0), 0.38), railMask);
          float headD = length(p - vec2(-0.475, 1.115));
          col = mix(col, chrome(p, smoothstep(0.042, 0.016, headD), 0.34), smoothstep(0.045, 0.040, headD));
          col = mix(col, vec3(0.16, 0.22, 0.23), smoothstep(0.010, 0.006, abs(headD - 0.031)) * 0.85);
          // 右侧置物槽：内侧暗面、暖光、三只瓶子。
          vec2 sp = p - vec2(0.555, 0.755);
          float niche = sdBox(sp, vec2(0.185, 0.145), 0.024);
          float nicheMask = smoothstep(0.006, -0.004, niche);
          vec3 nicheCol = vec3(0.018, 0.032, 0.036) + vec3(0.16, 0.075, 0.030) * (0.30 + 0.70 * smoothstep(0.12, -0.10, sp.y));
          col = mix(col, nicheCol, nicheMask);
          col = mix(col, vec3(0.14, 0.21, 0.22), smoothstep(0.004, -0.002, abs(niche - 0.004)) * 0.55);
          for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float bh = 0.095 + 0.025 * fi;
            vec2 bc = vec2(-0.108 + 0.101 * fi, -0.092 + bh * 0.5);
            float body = sdBox(sp - bc, vec2(0.027, bh * 0.5), 0.014);
            float cap = sdBox(sp - vec2(bc.x, bc.y + bh * 0.5 + 0.012), vec2(0.012, 0.014), 0.005);
            vec3 bottleCol = i == 0 ? vec3(0.33, 0.28, 0.21) : (i == 1 ? vec3(0.10, 0.22, 0.24) : vec3(0.27, 0.13, 0.18));
            bottleCol *= 0.72 + 0.38 * smoothstep(-0.027, 0.027, sp.x - bc.x);
            bottleCol += vec3(0.16, 0.11, 0.05) * smoothstep(-0.01, 0.12, sp.y);
            col = mix(col, bottleCol, smoothstep(0.006, -0.003, body));
            col = mix(col, vec3(0.12, 0.15, 0.15), smoothstep(0.004, -0.002, cap));
          }
          // 槽沿投下的一条亮边。
          col += vec3(0.20, 0.24, 0.22) * smoothstep(0.006, 0.001, abs(niche - 0.012)) * 0.18;

          // 右墙竖向壁灯本体。
          float sconce = sdBox(p - lampPos, vec2(0.026, 0.115), 0.024);
          float sconceMask = smoothstep(0.010, 0.004, sconce);
          col = mix(col, vec3(0.84, 0.53, 0.24), sconceMask);
          col += vec3(0.65, 0.34, 0.12) * glow(p, lampPos, vec2(0.10, 0.18)) * 0.55;
          col += vec3(0.40, 0.20, 0.07) * glow(p, lampPos, vec2(0.32, 0.40)) * 0.20;

          // 下方深色踢脚与地面边缘。
          float skirt = smoothstep(0.150, 0.125, p.y);
          col = mix(col, vec3(0.010, 0.018, 0.021), skirt * 0.85);
          col += vec3(0.010, 0.020, 0.022) * smoothstep(0.144, 0.136, abs(p.y - 0.142)) * 0.7;

          // 左右轻微压暗，保持角色仍然是画面中最亮的结构。
          col *= 1.0 - 0.16 * smoothstep(0.62, 1.25, abs(p.x));
          gl_FragColor = vec4(max(col, 0.0), 1.0);
        }
      `,
    });
    backdrop = new THREE.Mesh(geo, mat);
    backdrop.name = 'ProceduralShowerBackdrop';
    backdrop.position.set(0, 0.65, -1.25);
    backdrop.frustumCulled = false;
    backdrop.renderOrder = -100;
    backdrop.userData.purpose = 'Detailed self-authored night-shower backdrop behind the glass';
    scene.add(backdrop);
  }

  // ── 舞台释放 / 加载 ───────────────────────────────────────────────────────
  function disposeStage() {
    loadSeq++;
    for (const child of [...stageRoot.children]) {
      stageRoot.remove(child);
      disposeObject3D(child);
    }
    stageRoot.position.set(0, 0, 0);
    stageRoot.rotation.set(0, 0, 0);
    stageRoot.scale.set(1, 1, 1);
    stageRoot.updateMatrixWorld(true);
    if (backdrop) {
      scene.remove(backdrop);
      disposeObject3D(backdrop);
      backdrop = null;
    }
    activeModel = null;
    currentModelUrl = null;
    meshCount = 0;
    triangleCount = 0;
  }

  function countGeometry(model) {
    let meshes = 0, tris = 0;
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      const g = o.geometry;
      const per = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      tris += Math.max(0, Math.floor(per)) * (o.isInstancedMesh ? Math.max(1, o.count || 1) : 1);
    });
    return { meshes, tris };
  }

  async function loadModel(url, loadOptions = {}) {
    let loader = gltfLoader;
    const fileMap = loadOptions && loadOptions.fileMap;
    if (fileMap && fileMap.size) {
      const manager = new THREE.LoadingManager();
      manager.setURLModifier((uri) => {
        if (!uri) return uri;
        let clean = String(uri);
        try { clean = decodeURIComponent(clean); } catch (_) { /* keep raw */ }
        clean = clean.split(/[?#]/)[0].replace(/\\/g, '/');
        const lower = clean.toLowerCase();
        const base = lower.split('/').pop();
        if (fileMap.has(lower)) return fileMap.get(lower);
        if (fileMap.has(base)) return fileMap.get(base);
        return uri;
      });
      loader = new GLTFLoader(manager);
      loader.setDRACOLoader(dracoLoader);
    }
    const gltf = await loader.loadAsync(url);
    const model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
    if (!model) throw new Error('GLB/GLTF 中没有任何 scene');
    return model;
  }

  function applyModelSettings(model, cfg) {
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !!cfg.castShadow;
      o.receiveShadow = !!cfg.receiveShadow;
      if (o.isSkinnedMesh) o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) {
        if (!m) continue;
        if ('envMapIntensity' in m) m.envMapIntensity = cfg.envIntensity;
        else if (m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) m.envMapIntensity = cfg.envIntensity;
      }
    });
  }

  async function loadStage(stageCfg = {}, loadOptions = {}) {
    if (disposed) throw new Error('stage manager 已释放');
    const cfg = normalizeStageCfg({ ...(currentStageCfg || STAGE_DEFAULTS), ...stageCfg });
    disposeStage();
    const seq = loadSeq; // disposeStage 已递增值

    scene.background = new THREE.Color(cfg.backgroundColor);
    scene.fog = cfg.fogDensity > 0 ? new THREE.FogExp2(cfg.fogColor, cfg.fogDensity) : null;

    await applyEnvironment(cfg.envMapUrl, cfg.envIntensity, seq);
    if (seq !== loadSeq) return null;

    if (!cfg.modelUrl) {
      addBackdrop();
      currentStageCfg = cfg;
      currentModelUrl = null;
      activeModel = null;
      meshCount = 0;
      triangleCount = 0;
      return getDebugState();
    }

    let model = null;
    try {
      model = await loadModel(cfg.modelUrl, loadOptions);
    } catch (err) {
      if (seq === loadSeq) {
        addBackdrop();
        currentStageCfg = cfg;
        currentModelUrl = null;
        activeModel = null;
        meshCount = 0;
        triangleCount = 0;
      }
      throw err;
    }
    if (seq !== loadSeq) {
      disposeObject3D(model);
      return null;
    }

    stageRoot.add(model);
    stageRoot.position.fromArray(cfg.position);
    stageRoot.rotation.set(cfg.rotation[0], cfg.rotation[1], cfg.rotation[2]);
    stageRoot.scale.fromArray(cfg.scale);
    stageRoot.updateMatrixWorld(true);
    applyModelSettings(model, cfg);

    if (cfg.autoGround) {
      const box = new THREE.Box3().setFromObject(stageRoot);
      if (!box.isEmpty()) {
        stageRoot.position.y -= box.min.y;
        stageRoot.updateMatrixWorld(true);
      }
    }

    activeModel = model;
    currentStageCfg = cfg;
    currentModelUrl = cfg.modelUrl;
    const stats = countGeometry(model);
    meshCount = stats.meshes;
    triangleCount = stats.tris;
    applyModelSettings(model, cfg);
    return getDebugState();
  }

  function getDebugState() {
    return {
      hasExternalModel: !!activeModel,
      modelUrl: currentModelUrl,
      meshCount,
      triangleCount,
    };
  }

  // ── 桌面拖拽 .glb/.gltf 实时预览 ──────────────────────────────────────────
  function hasFiles(e) {
    const dt = e && e.dataTransfer;
    if (!dt) return false;
    if (dt.types) for (const t of dt.types) if (t === 'Files') return true;
    return !!(dt.files && dt.files.length);
  }

  function revokeUrls(urls) {
    for (const u of urls) { try { URL.revokeObjectURL(u); } catch (_) { /* noop */ } }
  }

  async function previewDroppedFiles(files) {
    const all = Array.from(files || []);
    if (!all.length) return false;
    const rootFile = all.find((f) => /\.(glb|gltf)$/i.test(f.name || ''));
    if (!rootFile) {
      console.info('[stage-loader] 仅支持拖拽 .glb / .gltf 场景文件');
      return false;
    }
    const urls = new Set();
    const fileMap = new Map();
    for (const file of all) {
      const u = URL.createObjectURL(file);
      urls.add(u);
      const name = String(file.name || '').toLowerCase();
      if (name) fileMap.set(name, u);
      if (file.webkitRelativePath) {
        const rel = String(file.webkitRelativePath).replace(/\\/g, '/').toLowerCase();
        fileMap.set(rel, u);
        fileMap.set(rel.split('/').pop(), u);
      }
    }
    const rootUrl = fileMap.get(String(rootFile.name).toLowerCase());
    const base = currentStageCfg || STAGE_DEFAULTS;
    const previewCfg = {
      ...base,
      modelUrl: rootUrl,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      autoGround: true,
    };
    try {
      const loaded = await loadStage(previewCfg, { fileMap });
      if (!loaded || loaded.modelUrl !== rootUrl) return false;
      // 载入时已贴地；测量当前世界包围盒，给出建议的等比缩放 / 居中参数并即时预览。
      stageRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(stageRoot);
      if (box.isEmpty()) return false;
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const targetHeight = 1.2;
      const k = size.y > 1e-5 ? Math.max(0.0001, Math.min(10000, targetHeight / size.y)) : 1;
      const round = (v) => Math.round(v * 10000) / 10000;

      stageRoot.position.set(-center.x * k, 0, -center.z * k);
      stageRoot.rotation.set(0, 0, 0);
      stageRoot.scale.set(k, k, k);
      stageRoot.updateMatrixWorld(true);
      const groundBox = new THREE.Box3().setFromObject(stageRoot);
      if (!groundBox.isEmpty()) stageRoot.position.y -= groundBox.min.y;
      stageRoot.updateMatrixWorld(true);

      const suggestion = {
        ...base,
        modelUrl: './assets/stage/' + rootFile.name,
        position: [round(-center.x * k), 0, round(-center.z * k)],
        rotation: [0, 0, 0],
        scale: [round(k), round(k), round(k)],
        autoGround: true,
      };
      currentStageCfg = { ...previewCfg, position: suggestion.position, rotation: suggestion.rotation, scale: suggestion.scale, autoGround: true };
      currentModelUrl = rootUrl;
      console.info('[stage-loader] 已载入拖拽预览：' + rootFile.name + '（尺寸 ' + round(size.x) + ' × ' + round(size.y) + ' × ' + round(size.z) + '）');
      console.info('[stage-loader] 建议 stage-config.json 参数（把文件复制到 ./assets/stage/ 后即可长期使用）：\n' + JSON.stringify({ stage: suggestion }, null, 2));
      return true;
    } catch (err) {
      console.error('[stage-loader] 拖拽预览失败：', err);
      return false;
    } finally {
      revokeUrls(urls);
    }
  }

  function onDragOver(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; } catch (_) { /* noop */ }
  }

  function onDrop(e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length) previewDroppedFiles(files);
  }

  function registerDragAndDrop() {
    if (dragRegistered || disposed || typeof window === 'undefined') return;
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    dragRegistered = true;
  }
  registerDragAndDrop();

  function setDragEnabled(enabled) {
    if (enabled) registerDragAndDrop();
    else if (dragRegistered && typeof window !== 'undefined') {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      dragRegistered = false;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeStage();
    setDragEnabled(false);
    if (envRT && envRT !== proceduralRT) envRT.dispose();
    if (proceduralRT) proceduralRT.dispose();
    envRT = null;
    proceduralRT = null;
    envKey = null;
    pmrem.dispose();
    if (dracoLoader && typeof dracoLoader.dispose === 'function') { try { dracoLoader.dispose(); } catch (_) { /* noop */ } }
    if (keyLight.shadow && keyLight.shadow.map) { try { keyLight.shadow.map.dispose(); } catch (_) { /* noop */ } }
    scene.remove(lightRoot);
    if (scene.environment && scene.environment.isTexture) scene.environment = null;
    scene.environmentIntensity = 1;
    scene.remove(stageRoot);
    scene.background = null;
    scene.fog = null;
  }

  return {
    loadStage,
    disposeStage,
    applyLighting,
    applyEnvironment: (cfg = {}) => applyEnvironment(
      typeof cfg.envMapUrl === 'string' && cfg.envMapUrl.trim() ? cfg.envMapUrl.trim() : null,
      Math.max(0, num(cfg.envIntensity, STAGE_DEFAULTS.envIntensity)),
      loadSeq,
    ),
    getDebugState,
    previewDroppedFiles,
    setDragEnabled,
    dispose,
    stageRoot,
    lightRoot,
    lights: { ambientLight, hemiLight, keyLight, warmDir, warmPoint, coolDir, coolPoint },
    getConfig: () => (currentStageCfg ? JSON.parse(JSON.stringify(currentStageCfg)) : null),
  };
}

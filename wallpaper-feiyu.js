// 壁纸级 VRM 角色：直接使用官方 @pixiv/three-vrm MToonMaterial（不替换 shader）。
// 交互表情池恢复原 Feiyu 的 neutral / blink / happy / Taffy smiles / relaxed / dislike / daze / think；
// surprise / surprised（震惊 / 星星眼相关）与 ❤️（爱心眼）保持显式 API，不由擦玻璃自动触发。
// modelUrl 由 stage-config.json 的 character.modelUrl 传入；不写死任何模型路径。
import { GLTFLoader, VRMLoaderPlugin, VRMUtils } from './vendor/vrm-runtime.min.js';
import { CONTACT } from './glass-settings.js';
import {
  INTERACTIVE_EXPRESSION_POOL,
  WIPE_EXPRESSION_SEQUENCE,
  WIPE_EXPRESSION_INTERVAL,
  wipeExpressionAt,
  guardArmTarget,
  armReachAssistTarget,
} from './character-policy.js';

const ACTIVE_POOL = INTERACTIVE_EXPRESSION_POOL;
const NO_SHADOW_MATERIALS = new Set(['expression', 'I love big fat fish']);
const NO_EMISSIVE_MATERIALS = new Set(['clothing', 'expression']);
const REPEAT_MATERIALS = new Set(['I love big fat fish']);
const TEXTURE_KEYS = [
  'map', 'normalMap', 'emissiveMap', 'shadeMultiplyTexture', 'rimMultiplyTexture',
  'outlineWidthMultiplyTexture', 'uvAnimationMaskTexture', 'matcapTexture',
  'aoMap', 'alphaMap', 'roughnessMap', 'metalnessMap',
];

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const sat = (x) => clamp(x, 0, 1);
const smooth01 = (t) => { const x = sat(t); return x * x * (3 - 2 * x); };
const smoothstep = (a, b, x) => smooth01((x - a) / (b - a));
const approach = (v, target, maxStep) => v + clamp(target - v, -maxStep, maxStep);

export async function createWallpaperFeiyu({ THREE, scene, root, cam, renderer, modelUrl, onProgress } = {}) {
  if (!THREE || !scene || !root || !cam || !renderer) throw new Error('createWallpaperFeiyu: 缺少 THREE / scene / root / cam / renderer');
  const sourceUrl = typeof modelUrl === 'string' ? modelUrl.trim() : '';
  if (!sourceUrl) throw new Error('createWallpaperFeiyu: 缺少 modelUrl');

  // ── 加载 VRM ──────────────────────────────────────────────────────────────
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(sourceUrl, (ev) => {
    if (typeof onProgress === 'function') {
      try { onProgress(ev && ev.total ? clamp(ev.loaded / ev.total, 0, 1) : 0); } catch (_) { /* noop */ }
    }
  });
  const vrm = gltf.userData && gltf.userData.vrm;
  if (!vrm || !vrm.scene) throw new Error('VRM 加载失败：找不到 vrm 数据');
  const raw = (gltf.parser && gltf.parser.json) || {};

  root.add(vrm.scene);
  root.updateMatrixWorld(true);
  vrm.scene.updateMatrixWorld(true);

  // ── 官方 MToonMaterial 细节校验/修正 ──────────────────────────────────────
  const baseMatName = (name) => String(name || '').replace(/\s*\(Outline\)\s*$/i, '').trim();
  const maxAniso = Math.min(4, Math.max(1, (renderer.capabilities && renderer.capabilities.getMaxAnisotropy && renderer.capabilities.getMaxAnisotropy()) || 4));
  const materials = new Set();
  let meshCount = 0;
  let mtoonMaterialCount = 0;

  vrm.scene.traverse((o) => {
    o.frustumCulled = false;
    if (!o.isMesh) return;
    meshCount++;
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    const noShadow = mats.some((m) => m && NO_SHADOW_MATERIALS.has(baseMatName(m.name)));
    o.castShadow = !noShadow;
    o.receiveShadow = true;
    if (o.isSkinnedMesh) o.frustumCulled = false;
    for (const m of mats) if (m && !materials.has(m)) materials.add(m);
  });

  for (const m of materials) {
    const base = baseMatName(m.name);
    if (m.isMToonMaterial) mtoonMaterialCount++;
    m.toneMapped = false;
    if (NO_EMISSIVE_MATERIALS.has(base) && 'emissiveIntensity' in m) {
      m.emissiveIntensity = 0;
      if (m.uniforms && m.uniforms.emissiveIntensity) m.uniforms.emissiveIntensity.value = 0;
    }
    for (const key of TEXTURE_KEYS) {
      const tex = m[key];
      if (!tex || !tex.isTexture) continue;
      let dirty = false;
      if (tex.anisotropy !== maxAniso) { tex.anisotropy = maxAniso; dirty = true; }
      if (REPEAT_MATERIALS.has(base) && (tex.wrapS !== THREE.RepeatWrapping || tex.wrapT !== THREE.RepeatWrapping)) {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        dirty = true;
      }
      if (dirty) tex.needsUpdate = true;
    }
  }

  // ── 真实几何接触遮罩 ──────────────────────────────────────────────────────
  // 用同一套可见蒙皮几何写一张 world-Z 遮罩：手、手指、前臂等贴到玻璃附近时
  // 会按照真实轮廓擦雾，不再用屏幕空间掌心圆近似。
  const contactUniforms = {
    uContactNear: { value: CONTACT.nearZ },
    uContactFar: { value: CONTACT.farZ },
  };
  const contactMaterial = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: contactUniforms,
    vertexShader: /* glsl */`
      #include <common>
      #include <morphtarget_pars_vertex>
      #include <skinning_pars_vertex>
      varying float vContactZ;
      void main() {
        #include <begin_vertex>
        #include <morphtarget_vertex>
        #include <skinbase_vertex>
        #include <skinning_vertex>
        vec4 worldPos = modelMatrix * vec4(transformed, 1.0);
        vContactZ = worldPos.z;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uContactNear;
      uniform float uContactFar;
      varying float vContactZ;
      layout(location = 0) out vec4 fragColor;
      void main() {
        float c = smoothstep(uContactNear, uContactFar, vContactZ);
        fragColor = vec4(c, 0.0, 0.0, 1.0);
      }
    `,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
  const _contactPrevClear = new THREE.Color();
  let contactWarned = false;

  function renderContactMask(target, camera, renderer) {
    if (!renderer || !target || !camera) return;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevOverride = scene.overrideMaterial;
    const prevBackground = scene.background;
    const prevClearColor = renderer.getClearColor(_contactPrevClear);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevShadowAuto = renderer.shadowMap ? renderer.shadowMap.autoUpdate : null;
    const hidden = [];
    try {
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 1);
      renderer.autoClear = false;
      renderer.clear(true, true, true);
      if (!root.visible) return;
      for (const child of scene.children) {
        if (child !== root && child.visible) {
          child.visible = false;
          hidden.push(child);
        }
      }
      scene.background = null;
      scene.overrideMaterial = contactMaterial;
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false;
      renderer.render(scene, camera);
    } catch (err) {
      if (!contactWarned) {
        contactWarned = true;
        console.warn('[wallpaper-feiyu] 接触遮罩渲染失败：', err);
      }
    } finally {
      for (const child of hidden) child.visible = true;
      scene.background = prevBackground;
      scene.overrideMaterial = prevOverride;
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      renderer.autoClear = prevAutoClear;
      renderer.setRenderTarget(prevTarget);
    }
  }

  // ── 骨架与归一化姿势工具 ──────────────────────────────────────────────────
  const humanoid = vrm.humanoid;
  const getNorm = (name) => humanoid.getNormalizedBoneNode(name);
  const normBones = {};
  for (const n of [
    'hips', 'spine', 'chest', 'neck', 'head',
    'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
    'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
    'leftEye', 'rightEye', 'leftMiddleProximal', 'leftIndexProximal', 'leftLittleProximal',
    'rightMiddleProximal', 'rightIndexProximal', 'rightLittleProximal',
  ]) normBones[n] = getNorm(n);

  const allNorm = [];
  for (const name of Object.keys(humanoid.normalizedRestPose || {})) {
    const b = getNorm(name);
    if (b) allNorm.push({ b, pos: b.position.clone(), quat: b.quaternion.clone() });
  }
  const resetNormalized = () => {
    for (const x of allNorm) { x.b.position.copy(x.pos); x.b.quaternion.copy(x.quat); }
  };

  const restWorld = (b) => (b ? b.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3());
  const upperL = restWorld(normBones.leftUpperArm), lowerL = restWorld(normBones.leftLowerArm), handL = restWorld(normBones.leftHand);
  const upperR = restWorld(normBones.rightUpperArm), lowerR = restWorld(normBones.rightLowerArm), handR = restWorld(normBones.rightHand);
  let armL1 = upperL.distanceTo(lowerL), armL2 = lowerL.distanceTo(handL);
  let armR1 = upperR.distanceTo(lowerR), armR2 = lowerR.distanceTo(handR);
  if (!(armL1 > 0.02)) armL1 = 0.0977;
  if (!(armL2 > 0.02)) armL2 = 0.0966;
  if (!(armR1 > 0.02)) armR1 = 0.0977;
  if (!(armR2 > 0.02)) armR2 = 0.0966;

  // ── SpringBone：31 条 Spring 防穿玻璃 ───────────────────────────────────
  const springMgr = vrm.springBoneManager || null;
  const springAll = [];
  if (springMgr) for (const j of (springMgr.joints || [])) springAll.push(j);
  const springGroups = (raw.extensions && raw.extensions.VRMC_springBone && raw.extensions.VRMC_springBone.springs && raw.extensions.VRMC_springBone.springs.length) || 0;
  const springRest = new Map();
  const springByDepth = [];
  const jointByBone = new Map(springAll.map((j) => [j.bone, j]));
  for (const j of springAll) {
    springRest.set(j.bone, j.bone.position.clone());
    let d = 0, p = j.bone.parent;
    while (p) { if (jointByBone.has(p)) d++; p = p.parent; }
    (springByDepth[d] || (springByDepth[d] = [])).push(j);
  }
  const restoreSprings = () => {
    for (const j of springAll) {
      const p = springRest.get(j.bone);
      if (p) j.bone.position.copy(p);
    }
  };
  const SPRING_LIMIT_Z = -0.015;
  const clampSprings = () => {
    if (!springAll.length) return;
    const wp = new THREE.Vector3();
    const tail = new THREE.Vector3();
    const target = new THREE.Vector3();
    for (let d = 0; d < springByDepth.length; d++) {
      const list = springByDepth[d];
      if (!list) continue;
      let changed = false;
      for (const j of list) {
        const b = j.bone;
        const parent = b.parent;
        if (!parent) continue;
        b.getWorldPosition(wp);
        if (j.child) j.child.getWorldPosition(tail);
        else tail.copy(j.initialLocalChildPosition).applyMatrix4(b.matrixWorld);
        const over = Math.max(wp.z, tail.z) - SPRING_LIMIT_Z;
        if (over > 0.0001) {
          target.copy(wp);
          target.z -= over;
          parent.worldToLocal(target);
          b.position.copy(target);
          b.updateMatrix();
          changed = true;
        }
      }
      if (changed) vrm.scene.updateMatrixWorld(true);
    }
    vrm.scene.updateMatrixWorld(true);
  };

  // ── 头发 vs 肩/袖补充碰撞体 ───────────────────────────────────────────────
  // 原模型的 7 个碰撞体只覆盖头、胸、手和腿；左右低头时侧发会穿过袖子与肩部。
  // 复用现有球体碰撞体/形状类，为头发 Spring 增加左/右肩、上臂、前臂共 6 个球。
  const hairArmColliders = [];
  let hairArmColliderGroup = null;
  try {
    if (springMgr && springAll.length) {
      let sample = null;
      for (const c of (springMgr.colliders || [])) {
        if (c && c.shape && c.shape.type === 'sphere' && c.constructor && c.shape.constructor) { sample = c; break; }
      }
      if (sample) {
        const hairBones = new Set();
        vrm.scene.traverse((o) => {
          if (!o.isMesh) return;
          const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
          if (!mats.some((m) => /hair/i.test(m?.name || ''))) return;
          const si = o.geometry?.attributes?.skinIndex;
          const sw = o.geometry?.attributes?.skinWeight;
          if (!si || !sw || !o.skeleton) return;
          for (let i = 0; i < si.count; i++) {
            let bi = 0, bw = -1;
            for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = k; } }
            if (bw <= 0.001) continue;
            const bone = o.skeleton.bones?.[si.getComponent(i, bi)];
            if (bone) hairBones.add(bone);
          }
        });
        const ColliderCtor = sample.constructor;
        const ShapeCtor = sample.shape.constructor;
        const addSphere = (boneName, radius) => {
          const bone = vrm.humanoid.getRawBoneNode(boneName);
          if (!bone) return;
          const shape = new ShapeCtor({ radius, offset: new THREE.Vector3(0, 0, 0) });
          const collider = new ColliderCtor(shape);
          bone.add(collider);
          collider.updateWorldMatrix(true, false);
          hairArmColliders.push(collider);
        };
        addSphere('leftShoulder', 0.075);
        addSphere('rightShoulder', 0.075);
        addSphere('leftUpperArm', 0.075);
        addSphere('rightUpperArm', 0.075);
        addSphere('leftLowerArm', 0.065);
        addSphere('rightLowerArm', 0.065);
        if (hairArmColliders.length) {
          hairArmColliderGroup = { name: 'glassveil_hair_arms', colliders: hairArmColliders };
          for (const j of springAll) {
            if (hairBones.has(j.bone)) j.colliderGroups.push(hairArmColliderGroup);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[wallpaper-feiyu] 头发肩臂补充碰撞体创建失败，沿用原有碰撞：', err);
  }
  const updateHairArmColliders = () => {
    for (let i = 0; i < hairArmColliders.length; i++) hairArmColliders[i].updateWorldMatrix(true, false);
  };

  // ── 视线目标（官方 lookAt 驱动眼球） ─────────────────────────────────────
  const gaze = new THREE.Object3D();
  gaze.name = 'WallpaperGazeTarget';
  scene.add(gaze);
  if (vrm.lookAt) {
    vrm.lookAt.autoUpdate = true;
    vrm.lookAt.target = gaze;
  }

  // ── 指针 / 悬停 / 按住 ───────────────────────────────────────────────────
  const dom = renderer.domElement || null;
  const HOLD_DELAY = 0.50;
  const IDLE_Z = -0.34;
  const HAND_Z = -0.230;
  const PRESS_Z = -0.178;
  const LEAN_IN = 1.0;
  const LEAN_OUT = 1.25;
  // 身体只做“手臂够不到时的最小补位”，故意比手臂慢很多，避免鼠标一拖身体就滑过去。
  const FOLLOW_SPEED = 0.15;
  const HAND_SPEED = 0.85;
  const SLOW_SPEED = 0.26;
  const FAST_SPEED = 0.68;
  const MIN_CLEAR_X = 0.135;
  const BLINK_CLOSE = 0.06;
  const BLINK_TOTAL = 0.15;
  const pointer = {
    x: 0.5, y: 0.5, nx: 0, ny: 0, hover: false, down: false, id: null,
    sx: undefined, sy: undefined, speed: 0, fresh: false,
  };
  const _glassRect = { x: -0.45, y: 0.31, w: 0.90, h: 0.68 };

  const pointerNdc = new THREE.Vector2();
  const pointerDir = new THREE.Vector3();
  const pointerWorld = new THREE.Vector3(0, 0.65, 0);
  const computePointerWorld = () => {
    pointerNdc.set(pointer.nx, pointer.ny);
    pointerWorld.set(pointerNdc.x, pointerNdc.y, 0.5).unproject(cam);
    pointerDir.copy(pointerWorld).sub(cam.position).normalize();
    if (Math.abs(pointerDir.z) > 1e-5) {
      const tHit = -cam.position.z / pointerDir.z;
      if (tHit > 0 && Number.isFinite(tHit)) pointerWorld.copy(cam.position).addScaledVector(pointerDir, tHit);
      else pointerWorld.set(0, 0.65, 0);
    } else {
      pointerWorld.set(0, 0.65, 0);
    }
    pointerWorld.z = 0;
    return pointerWorld;
  };
  const updatePointer = (e) => {
    if (!dom) return;
    const rect = dom.getBoundingClientRect();
    const cw = Math.max(1, rect.width);
    const ch = Math.max(1, rect.height);
    pointer.x = clamp((e.clientX - rect.left) / cw, 0, 1);
    pointer.y = clamp((e.clientY - rect.top) / ch, 0, 1);
    pointer.nx = pointer.x * 2 - 1;
    pointer.ny = 1 - pointer.y * 2;
  };
  const onPointerMove = (e) => {
    if (pointer.down && pointer.id !== null && e.pointerId !== pointer.id) return;
    updatePointer(e);
    if (e.pointerType !== 'touch' || pointer.down) pointer.hover = true;
  };
  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (pointer.down) return;
    updatePointer(e);
    pointer.hover = true;
    pointer.down = true;
    pointer.fresh = true;
    pointer.id = e.pointerId;
    if (dom.setPointerCapture) { try { dom.setPointerCapture(e.pointerId); } catch (_) { /* noop */ } }
  };
  const endPointer = (e) => {
    if (e && pointer.id !== null && e.pointerId !== undefined && e.pointerId !== pointer.id) return;
    if (e && e.pointerType === 'touch') pointer.hover = false;
    pointer.down = false;
    pointer.id = null;
  };
  const onPointerLeave = () => {
    if (!pointer.down) pointer.hover = false;
  };
  const onWindowBlur = () => {
    pointer.down = false;
    pointer.hover = false;
    pointer.id = null;
  };
  const onContextMenu = (e) => e.preventDefault();

  if (dom) {
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointerup', endPointer);
    dom.addEventListener('pointercancel', endPointer);
    dom.addEventListener('lostpointercapture', endPointer);
    dom.addEventListener('pointerleave', onPointerLeave);
    dom.addEventListener('contextmenu', onContextMenu);
  }
  if (typeof window !== 'undefined') window.addEventListener('blur', onWindowBlur);

  // ── 手臂 IK（自然垂臂微弯；按下时就近短臂贴脸颊外侧玻璃） ───────────────
  const AX = new THREE.Vector3(1, 0, 0);
  const AY = new THREE.Vector3(0, 1, 0);
  const AZ = new THREE.Vector3(0, 0, 1);
  const _qA = new THREE.Quaternion();
  const _qB = new THREE.Quaternion();
  const _qC = new THREE.Quaternion();
  const _qD = new THREE.Quaternion();
  const _qE = new THREE.Quaternion();
  const _qF = new THREE.Quaternion();
  const _qG = new THREE.Quaternion();
  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();
  const _vC = new THREE.Vector3();
  const _vD = new THREE.Vector3();
  const _vE = new THREE.Vector3();
  const IDENTITY_QUAT = new THREE.Quaternion();
  const _qIdleTilt = new THREE.Quaternion();
  // 手腕相对前臂的拧转会让袖口顶点一边跟手、一边跟前臂，拧多了就切进手掌。
  // 把掌心朝向所需的“拧转”分一部分给前臂（手的世界朝向保持不变），
  // 前臂和袖口一起转，手腕只负责弯，袖口不再扭成一团。
  const WRIST_TWIST_SHARE = 1.0;
  // 待机时手腕向兜口内扣一点（绕身体前后轴），让手指退进袋口而肘/上臂仍留在躯干外侧。
  const IDLE_HAND_TILT = 0.30;
  const _mA = new THREE.Matrix4();
  const _mB = new THREE.Matrix4();

  const localRot = (b, axis, ang) => {
    if (b && Math.abs(ang) > 1e-6) b.quaternion.multiply(_qA.setFromAxisAngle(axis, ang));
  };
  const rotWorldQ = (b, q) => {
    if (!b || !b.parent) return;
    b.parent.getWorldQuaternion(_qB);
    _qC.copy(_qB).invert().multiply(q).multiply(_qB);
    b.quaternion.premultiply(_qC);
    b.updateWorldMatrix(false, true);
  };
  const aimWorld = (b, from, to) => {
    if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
    _qA.setFromUnitVectors(_vA.copy(from).normalize(), _vB.copy(to).normalize());
    rotWorldQ(b, _qA);
  };

  const handFrame = (side, sign, out) => {
    const pre = side === 'l' ? 'left' : 'right';
    const hand = normBones[pre + 'Hand'];
    const mid = normBones[pre + 'MiddleProximal'];
    const idx = normBones[pre + 'IndexProximal'];
    const lit = normBones[pre + 'LittleProximal'];
    if (!hand || !mid || !idx || !lit) return false;
    hand.getWorldPosition(_vA);
    mid.getWorldPosition(_vB); _vB.sub(_vA);
    if (_vB.lengthSq() < 1e-10) return false;
    _vB.normalize();
    idx.getWorldPosition(_vC); lit.getWorldPosition(_vD); _vC.sub(_vD);
    _vC.addScaledVector(_vB, -_vC.dot(_vB));
    if (_vC.lengthSq() < 1e-10) _vC.crossVectors(sign > 0 ? _vB : AX, sign > 0 ? AX : _vB);
    _vC.normalize();
    const f = _vB.clone();
    const a = _vC.clone();
    const n = sign > 0 ? new THREE.Vector3().crossVectors(f, a) : new THREE.Vector3().crossVectors(a, f);
    out.makeBasis(f, a, n);
    return true;
  };
  const frameTargetL = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1));
  const frameTargetR = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1));

  function poseArm(side, armAmount, rect) {
    const sign = side === 'l' ? 1 : -1;
    const pre = side === 'l' ? 'left' : 'right';
    const upper = normBones[pre + 'UpperArm'];
    const lower = normBones[pre + 'LowerArm'];
    const hand = normBones[pre + 'Hand'];
    if (!upper || !lower || !hand) return;
    const l1 = side === 'l' ? armL1 : armR1;
    const l2 = side === 'l' ? armL2 : armR2;
    const amt = smooth01(armAmount);
    if (amt < 0.999) {
      _qIdleTilt.setFromAxisAngle(AZ, -sign * IDLE_HAND_TILT * (1 - amt));
      rotWorldQ(hand, _qIdleTilt);
    }
    const S0 = upper.getWorldPosition(new THREE.Vector3());

    // 垂臂微弯：手落在肩下方偏前，手肘由 pole 向量自然外弯。
    // 未抬手时手仍落在原来的兜口位置，靠下面的小角度手腕内扣把手指藏进袋口，
    // 不再把手和上臂整体往躯干里收，避免袖子附进身体。
    const idle = new THREE.Vector3(S0.x + sign * 0.028, S0.y - 0.158, S0.z + 0.038);
    // 跟随鼠标追随手掌位置；脸部 / 头顶区域留出 MIN_CLEAR_X，并把目标限制在
    // 短臂能在玻璃平面实际够到的高度，避免鼠标在顶部时手臂被拉到脸正中。
    const maxReach = (l1 + l2) * 0.985;
    const guarded = guardArmTarget({
      targetX: st.hand[side].x,
      targetY: st.hand[side].y - 0.028,
      bodyX: st.bx,
      sideSign: sign,
      shoulderX: S0.x,
      shoulderY: S0.y,
      shoulderZ: S0.z,
      maxReach,
      armAmount: amt,
      glassZ: -0.015,
      minClearX: MIN_CLEAR_X,
    });
    const active = new THREE.Vector3(
      clamp(guarded.x, rect.x + 0.05, rect.x + rect.w - 0.05),
      clamp(guarded.y, rect.y + 0.05, rect.y + rect.h - 0.045),
      -0.015,
    );
    // 手臂先伸：只有当前手部目标超出可达圆时，才给身体一个最小的横向补位目标。
    // 手臂能够到目标（或目标高到横向补位也没用）时，把 assistX 钉在当前身体位置，
    // 身体立刻停止，不会被鼠标拖着走。慢速推进在 update() 里做。
    if (pointer.down && st.side === side && st.dislikeT <= 0 && amt > 0.97) {
      const maxAbsX = Math.max(0, Math.min(0.34, rect.w * 0.5 - 0.20));
      const assist = armReachAssistTarget({
        bodyX: st.bx,
        targetX: active.x,
        targetY: active.y,
        rawTargetY: st.hand[side].y - 0.028,
        shoulderX: S0.x,
        shoulderY: S0.y,
        shoulderZ: S0.z,
        glassZ: -0.015,
        maxReach,
        maxAbsX,
      });
      st.assistX = assist.assist ? assist.x : st.bx;
    }

    const target = idle.clone().lerp(active, amt);

    const delta = target.clone().sub(S0);
    const len = delta.length();
    if (len > maxReach) target.copy(S0).addScaledVector(delta, maxReach / len);
    const dist = Math.max(0.02, Math.min(len, maxReach));
    const dir = target.clone().sub(S0).normalize();
    const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _vA.set(sign * (0.78 + 0.10 * amt), -0.82, -0.18 + 0.12 * amt).normalize();
    _vA.addScaledVector(dir, -_vA.dot(dir));
    if (_vA.lengthSq() < 1e-6) { _vA.set(sign, 0.0, 0.0).addScaledVector(dir, -_vA.dot(dir)); }
    _vA.normalize();
    const elbow = new THREE.Vector3().copy(S0).addScaledVector(dir, l1 * cosA).addScaledVector(_vA, l1 * sinA);

    const curUpper = lower.getWorldPosition(new THREE.Vector3()).sub(S0);
    aimWorld(upper, curUpper, new THREE.Vector3().subVectors(elbow, S0));
    const E = lower.getWorldPosition(new THREE.Vector3());
    const curLower = hand.getWorldPosition(new THREE.Vector3()).sub(E);
    aimWorld(lower, curLower, new THREE.Vector3().subVectors(target, E));

    // 掌心朝 +Z、手指朝 +Y；抬臂过程中平滑转入，不瞬切。
    if (amt > 0.001) {
      const frameCur = new THREE.Matrix4();
      if (handFrame(side, sign, frameCur)) {
        const md = (sign > 0 ? frameTargetL : frameTargetR).clone();
        _mB.copy(frameCur).transpose();
        md.multiply(_mB);
        _qA.setFromRotationMatrix(md);
        const blend = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), _qA, amt);
        rotWorldQ(hand, blend);
        if (WRIST_TWIST_SHARE > 0) {
          hand.getWorldQuaternion(_qD);
          lower.getWorldQuaternion(_qE);
          _vE.set(0, 1, 0).applyQuaternion(_qE);
          const twistDot = blend.x * _vE.x + blend.y * _vE.y + blend.z * _vE.z;
          _qF.set(_vE.x * twistDot, _vE.y * twistDot, _vE.z * twistDot, blend.w);
          if (_qF.lengthSq() > 1e-8) {
            _qF.normalize();
            _qG.copy(IDENTITY_QUAT).slerp(_qF, WRIST_TWIST_SHARE);
            rotWorldQ(lower, _qG);
            hand.getWorldQuaternion(_qG);
            _qG.invert().premultiply(_qD);
            rotWorldQ(hand, _qG);
          }
        }
      }
    }
  }

  // ── 表情管理 ─────────────────────────────────────────────────────────────
  const expressionManager = vrm.expressionManager || null;
  const exprMap = expressionManager
    ? (expressionManager.expressionMap || expressionManager._expressionMap || {})
    : {};
  const ALL_EXPRESSIONS = Object.keys(exprMap);
  const ALL_SET = new Set(ALL_EXPRESSIONS);
  const RESERVED_POOL = ALL_EXPRESSIONS.filter((n) => !ACTIVE_POOL.includes(n));
  const hasExpr = (name) => !!(expressionManager && expressionManager.getExpression && expressionManager.getExpression(name));
  const overrides = new Map(); // name -> { weight, hold, fadeIn, fadeOut, phase, elapsed, current, outFrom }

  function playExpression(name, opts = {}) {
    if (!hasExpr(name)) {
      console.warn(`[wallpaper-feiyu] 未知表情「${name}」，可用：${ALL_EXPRESSIONS.join(', ')}`);
      return false;
    }
    const o = opts || {};
    // Binary / blink-blocking expressions use a crisp default fade so half-lidded
    // and double-eyebrow transitional frames do not linger.
    const def = expressionManager && expressionManager.getExpression ? expressionManager.getExpression(name) : exprMap[name];
    const crisp = !!(def && (def.isBinary || def.overrideBlink === 'block'));
    const defaultIn = crisp ? 0.10 : 0.25;
    const defaultOut = crisp ? 0.14 : 0.4;
    const weight = clamp(Number.isFinite(Number(o.weight)) ? Number(o.weight) : 1.0, 0, 1);
    const hold = Math.max(0, Number.isFinite(Number(o.hold)) ? Number(o.hold) : 2.0);
    const fadeIn = Math.max(0, Number.isFinite(Number(o.fadeIn)) ? Number(o.fadeIn) : defaultIn);
    const fadeOut = Math.max(0, Number.isFinite(Number(o.fadeOut)) ? Number(o.fadeOut) : defaultOut);
    const prev = overrides.get(name);
    const startW = prev ? (prev.current || 0) : 0;
    const entry = {
      weight, hold, fadeIn, fadeOut,
      phase: fadeIn > 0.0001 ? 'in' : 'hold',
      elapsed: 0,
      current: fadeIn > 0.0001 ? startW : weight,
      startW,
      outFrom: 0,
    };
    overrides.set(name, entry);
    return true;
  }

  function clearExpression() {
    let count = 0;
    for (const ov of overrides.values()) {
      if (ov.phase === 'out') continue;
      ov.phase = 'out';
      ov.elapsed = 0;
      ov.outFrom = ov.current || 0;
      count++;
    }
    return count;
  }

  function listExpressions() {
    return {
      activePool: ACTIVE_POOL.slice(),
      reservedPool: RESERVED_POOL.slice(),
      all: ALL_EXPRESSIONS.slice(),
    };
  }

  function stepOverrides(dt) {
    for (const [name, ov] of overrides) {
      ov.elapsed += dt;
      if (ov.phase === 'in') {
        const g = smooth01(ov.elapsed / Math.max(ov.fadeIn, 1e-4));
        ov.current = mix(ov.startW, ov.weight, g);
        if (ov.elapsed >= ov.fadeIn) { ov.phase = 'hold'; ov.elapsed = 0; ov.current = ov.weight; }
      } else if (ov.phase === 'hold') {
        ov.current = ov.weight;
        if (ov.elapsed >= ov.hold) { ov.phase = 'out'; ov.elapsed = 0; ov.outFrom = ov.current; }
      } else {
        const g = smooth01(ov.elapsed / Math.max(ov.fadeOut, 1e-4));
        ov.current = ov.outFrom * (1 - g);
        if (ov.elapsed >= ov.fadeOut) overrides.delete(name);
      }
    }
  }

  // ── 状态 ─────────────────────────────────────────────────────────────────
  const st = {
    t: 0,
    breathT: Math.random() * TAU,
    ready: false,
    state: 'idle',
    activeExpr: 'neutral',
    bx: 0,
    assistX: 0,
    bz: IDLE_Z,
    leanRaw: 0,
    lean: 0,
    side: 'l',
    hold: 0,
    nearT: 0,
    wipeExprT: 0,
    dislikeT: 0,
    dislikeAmt: 0,
    dislikeSide: 1,
    pokes: [],
    idleExpr: null,
    idleExprT: 0,
    idlePaused: false,
    nextIdle: 6 + Math.random() * 5,
    arm: { l: 0, r: 0 },
    hand: { l: new THREE.Vector2(0, 0.65), r: new THREE.Vector2(0, 0.65) },
    ptrSpeed: 0,
    downPrev: false,
    yaw: 0,
    pitch: 0,
    gazeCur: new THREE.Vector3().copy(cam.position),
    blinkWait: 2.8 + Math.random() * 3.2,
    blinkT: -1,
    blinkW: 0,
    exprWeights: {},
    breathMist: 0,
    mouthUv: new THREE.Vector2(0.5, 0.5),
    palmWorld: new THREE.Vector3(0, 0.55, -0.1),
    palmUv: new THREE.Vector2(0.5, 0.5),
    palmStrength: 0,
  };
  const _finalWeights = {};
  const _prevAppliedWeights = {};
  for (const n of ALL_EXPRESSIONS) {
    st.exprWeights[n] = 0;
    _finalWeights[n] = 0;
    _prevAppliedWeights[n] = -1;
  }

  const _headPos = new THREE.Vector3();
  const _headQ = new THREE.Quaternion();
  const _mouthWorld = new THREE.Vector3();
  const _eyeL = new THREE.Vector3();
  const _eyeR = new THREE.Vector3();
  const _eyeMid = new THREE.Vector3();
  const _headW = new THREE.Vector3();
  const _gazeTarget = new THREE.Vector3();
  const _camTarget = new THREE.Vector3();
  const _palmA = new THREE.Vector3();
  const _palmB = new THREE.Vector3();

  const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * dt));

  function applyExpressions(dt, autoExpr = 'neutral') {
    stepOverrides(dt);
    if (!expressionManager) return;

    // 自然眨眼：间隔 2.8 ~ 6.0 秒；合眼迅速利落，整个眨眼约 0.15s。
    if (st.blinkT >= 0) {
      st.blinkT += dt;
      st.blinkW = st.blinkT < BLINK_CLOSE
        ? smooth01(st.blinkT / BLINK_CLOSE)
        : 1 - smooth01((st.blinkT - BLINK_CLOSE) / (BLINK_TOTAL - BLINK_CLOSE));
      if (st.blinkT >= BLINK_TOTAL) {
        st.blinkT = -1;
        st.blinkW = 0;
        st.blinkWait = 2.8 + Math.random() * 3.2;
      }
    } else {
      st.blinkWait -= dt;
      st.blinkW = 0;
      if (st.blinkWait <= 0) st.blinkT = 0;
    }

    // 离散整权切换（1.0 或 0.0），避免 happy/dislike 半权重混合出现半闭眼或双眉重影；
    // 自动轮换只使用 ACTIVE_POOL；surprise / surprised（震惊 / 星星眼相关）、❤️（爱心眼）等
    // 模型环境表达式留在 RESERVED_POOL，仅可通过 overrides 显式写入。
    let reservedApplied = 0;
    for (const [name, ov] of overrides) if (!ACTIVE_POOL.includes(name)) reservedApplied += ov.current || 0;
    const blinkScale = 1 - 0.30 * clamp(reservedApplied, 0, 1);

    for (let i = 0; i < ALL_EXPRESSIONS.length; i++) _finalWeights[ALL_EXPRESSIONS[i]] = 0;
    let resolvedExpr = ALL_SET.has(autoExpr) ? autoExpr : (ALL_SET.has('neutral') ? 'neutral' : ALL_EXPRESSIONS[0]);
    if (overrides.size > 0) {
      let maxOv = 0;
      for (const [name, ov] of overrides) {
        if (!ALL_SET.has(name)) continue;
        const w = clamp(ov.current || 0, 0, 1);
        _finalWeights[name] = w;
        if (w > maxOv) {
          maxOv = w;
          resolvedExpr = name;
        }
      }
      if (ALL_SET.has('neutral') && maxOv < 0.5) _finalWeights.neutral = 1.0;
    } else if (resolvedExpr) {
      _finalWeights[resolvedExpr] = 1.0;
    }
    if (ALL_SET.has('blink')) _finalWeights.blink = clamp(st.blinkW * blinkScale, 0, 1);
    st.activeExpr = resolvedExpr || 'neutral';

    for (let i = 0; i < ALL_EXPRESSIONS.length; i++) {
      const n = ALL_EXPRESSIONS[i];
      const w = _finalWeights[n] || 0;
      st.exprWeights[n] = w;
      if (_prevAppliedWeights[n] !== w) {
        _prevAppliedWeights[n] = w;
        expressionManager.setValue(n, w);
      }
    }
  }

  function triggerDislike(side) {
    st.dislikeT = 2.2;
    st.dislikeSide = side || 1;
    st.idleExpr = null;
    st.idleExprT = 0;
    st.pokes.length = 0;
  }

  function update(dt) {
    dt = Math.max(0, Math.min(Number.isFinite(Number(dt)) ? Number(dt) : 0.016, 0.25));
    st.t += dt;
    st.breathT += dt * mix(1.45, 1.75, st.lean);
    cam.updateMatrixWorld(true);

    st.dislikeT = Math.max(0, st.dislikeT - dt);

    // 当前镜头对应的 z=0 玻璃可视世界矩形 + 指针玻璃世界坐标
    const camZ = Math.max(0.1, cam.position.z);
    const vh = 2 * camZ * Math.tan((cam.fov || 28) * Math.PI / 360);
    const vw = vh * (cam.aspect || 1);
    _glassRect.x = cam.position.x - vw * 0.5;
    _glassRect.y = cam.position.y - vh * 0.5;
    _glassRect.w = vw;
    _glassRect.h = vh;
    computePointerWorld();

    // 世界空间平滑指针速度（m/s），与原版 feiyu.js L269-276 对齐。
    if (pointer.fresh || pointer.sx === undefined) {
      pointer.sx = pointerWorld.x;
      pointer.sy = pointerWorld.y;
    }
    const ox = pointer.sx;
    const oy = pointer.sy;
    const sk = 1 - Math.exp(-dt * 6);
    pointer.sx = mix(ox, pointerWorld.x, sk);
    pointer.sy = mix(oy, pointerWorld.y, sk);
    const sp = Math.hypot(pointer.sx - ox, pointer.sy - oy) / Math.max(dt, 1e-4);
    pointer.speed = mix(pointer.speed, pointer.fresh ? 0 : sp, 1 - Math.exp(-dt * 12));
    pointer.fresh = false;
    st.ptrSpeed = pointer.speed;

    const downRising = pointer.down && !st.downPrev;
    if (downRising) {
      st.side = (pointerWorld.x - st.bx) < 0 ? 'r' : 'l';
      st.hand[st.side].set(pointerWorld.x, pointerWorld.y);
      st.assistX = st.bx;
      st.wipeExprT = 0;
      pointer.speed = 0;
      st.ptrSpeed = 0;
      // 连续戳头 3 次（4 秒窗口内）触发 dislike 嫌弃撇头（不触发 surprise 震惊）。
      if (pointerWorld.y > 0.64) {
        st.pokes = st.pokes.filter((t0) => st.t - t0 <= 4.0);
        st.pokes.push(st.t);
        if (st.pokes.length >= 3) {
          triggerDislike((pointerWorld.x - st.bx) >= 0 ? 1 : -1);
        }
      }
    }
    if (pointer.down && !downRising) {
      const off = pointerWorld.x - st.bx;
      const sideByPointer = off < -0.085 ? 'r' : off > 0.085 ? 'l' : st.side;
      if (sideByPointer !== st.side) {
        st.side = sideByPointer;
        st.hand[st.side].set(pointerWorld.x, pointerWorld.y);
      }
    }

    // 停留与靠近：慢速按住超过 HOLD_DELAY(0.50s) 再前倾到 PRESS_Z；dislike 期间退回并拒近。
    if (pointer.down && st.dislikeT <= 0) {
      if (pointer.speed < SLOW_SPEED) st.hold = Math.min(999, st.hold + dt);
      else if (pointer.speed > FAST_SPEED) st.hold = Math.max(0, st.hold - dt * 2.2);
    } else {
      st.hold = Math.max(0, st.hold - dt * 1.5);
    }
    const leanT = pointer.down && st.hold > HOLD_DELAY && st.dislikeT <= 0 ? 1 : 0;
    st.leanRaw = approach(st.leanRaw, leanT, dt / (leanT > st.leanRaw ? LEAN_IN : LEAN_OUT));
    st.lean = smooth01(st.leanRaw);

    // 近距离停留计时保留作调试信息；擦玻璃表情改由 wipeExprT 的互动轮换驱动。
    const near = pointer.down && leanT > 0 && st.dislikeT <= 0;
    if (near) st.nearT += dt;
    else st.nearT = Math.max(0, st.nearT - dt * 2.2);

    // 擦玻璃表情时钟：按下即开始计时，松开归零；轮换只由 character-policy 决定。
    if (pointer.down) st.wipeExprT = Math.min(999, st.wipeExprT + dt);
    else st.wipeExprT = 0;

    // 待机 6–11 秒随机切 daze / think 2–3 秒；交互时暂停并归零。
    const busyIdle = pointer.down || st.lean > 0.06 || st.dislikeT > 0;
    if (busyIdle) {
      if (!st.idlePaused) {
        st.idlePaused = true;
        st.idleExpr = null;
        st.idleExprT = 0;
        st.nextIdle = 6 + Math.random() * 5;
      }
    } else {
      st.idlePaused = false;
      if (st.idleExpr) {
        st.idleExprT -= dt;
        if (st.idleExprT <= 0) {
          st.idleExpr = null;
          st.nextIdle = 6 + Math.random() * 5;
        }
      } else {
        st.nextIdle -= dt;
        if (st.nextIdle <= 0) {
          st.idleExpr = Math.random() < 0.5 ? 'daze' : 'think';
          st.idleExprT = 2 + Math.random();
        }
      }
    }

    st.dislikeAmt = mix(st.dislikeAmt, st.dislikeT > 0 ? 1 : 0, 1 - Math.exp(-dt * (st.dislikeT > 0 ? 12 : 5)));

    // 手掌追随鼠标世界坐标（HAND_SPEED = 0.85 m/s）；按下立刻伸手，dislike 期间收手。
    for (const s of ['l', 'r']) {
      const h = st.hand[s];
      const dx = pointerWorld.x - h.x;
      const dy = pointerWorld.y - h.y;
      const dl = Math.hypot(dx, dy);
      const step = HAND_SPEED * dt;
      if (dl > 1e-6) {
        const f = Math.min(1, step / dl);
        h.x += dx * f;
        h.y += dy * f;
      }
    }
    const armTarget = pointer.down && st.dislikeT <= 0 ? 1 : 0;
    for (const s of ['l', 'r']) {
      const tgt = st.side === s ? armTarget : 0;
      const rate = tgt > st.arm[s] ? 9.5 : 7.5;
      st.arm[s] = mix(st.arm[s], tgt, 1 - Math.exp(-dt * rate));
    }
    const handAmt = Math.max(st.arm.l, st.arm.r);

    // 身体不再跟着鼠标跑：assistX 只在手臂够不到目标时由 poseArm 慢慢推进。
    // 按下时先冻结在原地，松开或进入 dislike 才慢慢回中。
    if (!pointer.down || st.dislikeT > 0) st.assistX = 0;
    st.bx = approach(st.bx, st.assistX, FOLLOW_SPEED * dt);

    // 两段式 Z：idleZ (-0.34) → handZ (-0.230, 伸手即前移) → pressZ (-0.178, 长按贴窗)。
    // 后移约 1 cm，给贴窗的手和胸前工牌留出间隙，避免手掌切进工牌；
    // 取能清开工牌的最小位移，避免把手臂逼得更贴近胸口。
    const reachBoost = 0.026 * handAmt * (1 - st.lean);
    const zT = mix(mix(IDLE_Z, HAND_Z, handAmt), PRESS_Z, st.lean) + reachBoost;
    st.bz = mix(st.bz, zT, 1 - Math.exp(-dt * 7));
    st.state = st.dislikeT > 0
      ? 'dislike'
      : pointer.down
        ? (st.lean > 0.5 ? 'press' : st.hold > 0.05 ? 'hold' : 'reach')
        : (pointer.hover ? 'hover' : 'idle');

    // 擦玻璃 / 按压时只轮换 happy → Taffy smiles → relaxed；
    // think / daze / dislike 留给待机和戳头，不参与擦窗；手动覆盖仍优先。
    let autoExpr = 'neutral';
    if (st.dislikeT > 0) autoExpr = 'dislike';
    else if (pointer.down) autoExpr = wipeExpressionAt(st.wipeExprT);
    else if (st.idleExpr) autoExpr = st.idleExpr;

    // 视线目标：悬停/按住看指尖，否则看镜头（加极轻微呼吸漂移，避免呆滞）。
    const tracking = pointer.hover || pointer.down;
    if (tracking) {
      _gazeTarget.copy(pointerWorld);
    } else {
      _gazeTarget.copy(cam.position);
      _gazeTarget.x += Math.sin(st.t * 0.31) * 0.012;
      _gazeTarget.y += Math.cos(st.t * 0.27) * 0.007;
    }
    st.gazeCur.lerp(_gazeTarget, 1 - Math.exp(-dt * 9));
    gaze.position.copy(st.gazeCur);
    gaze.updateMatrixWorld(true);

    // ── 身体姿态 ───────────────────────────────────────────────────────────
    resetNormalized();
    const breath = Math.sin(st.breathT);
    const sway = Math.sin(st.t * 0.62) * 0.0045 + Math.sin(st.t * 1.03 + 1.7) * 0.0018;
    const roll = 0.007 * Math.sin(st.t * 0.53) * (1 - 0.45 * st.lean) + 0.015 * st.dislikeAmt * st.dislikeSide;
    vrm.scene.position.set(
      st.bx + sway * (1 - 0.45 * st.lean) - st.dislikeAmt * st.dislikeSide * 0.012,
      breath * 0.0018,
      st.bz - 0.010 * st.dislikeAmt,
    );
    vrm.scene.rotation.set(0.008 + 0.020 * st.lean, 0, roll);
    vrm.scene.updateMatrixWorld(true);

    const hips = normBones.hips, spine = normBones.spine, chest = normBones.chest, neck = normBones.neck, head = normBones.head;
    const sideSign = st.dislikeSide;
    localRot(hips, AZ, 0.010 * Math.sin(st.t * 0.47) * (1 - 0.5 * st.lean));
    localRot(spine, AX, 0.012 + 0.010 * breath + 0.018 * st.lean);
    localRot(spine, AZ, -0.028 * st.dislikeAmt * sideSign + 0.008 * Math.sin(st.t * 0.43));
    localRot(chest, AX, 0.008 * breath + 0.014 * st.lean);
    localRot(chest, AZ, 0.006 * Math.sin(st.t * 0.39));
    vrm.scene.updateMatrixWorld(true);

    // 头部：幅度柔和克制的注视跟随（dislike 期间俏皮撇头避让）。
    if (head) head.getWorldPosition(_headW);
    else _headW.set(st.bx, 0.64, st.bz);
    const tz = tracking ? Math.max(0.24, pointerWorld.z - _headW.z) : Math.max(0.24, cam.position.z - _headW.z);
    const yawTarget = clamp(Math.atan2((tracking ? pointerWorld.x : cam.position.x) - _headW.x, tz) * 0.44, -0.34, 0.34)
      - 0.52 * st.dislikeAmt * sideSign;
    const pitchTarget = clamp(-Math.atan2((tracking ? pointerWorld.y : cam.position.y) - (_headW.y + 0.035), tz) * 0.32, -0.20, 0.20);
    st.yaw = damp(st.yaw, yawTarget, 3.4, dt);
    st.pitch = damp(st.pitch, pitchTarget, 3.2, dt);
    if (neck) {
      localRot(neck, AY, st.yaw * 0.34);
      localRot(neck, AX, st.pitch * 0.34 + 0.008 + 0.010 * st.lean);
      localRot(neck, AZ, -0.06 * st.dislikeAmt * sideSign);
    }
    if (head) {
      localRot(head, AY, st.yaw * 0.66);
      localRot(head, AX, st.pitch * 0.66 + 0.010 + 0.012 * st.lean);
      localRot(head, AZ, -0.20 * st.dislikeAmt * sideSign - st.yaw * 0.06 + 0.007 * Math.sin(st.t * 0.37));
    }
    vrm.scene.updateMatrixWorld(true);

    // ── 短臂随手 IK（伸手即跟随鼠标，未抬起时自然下垂） ───────────────────
    poseArm('l', st.arm.l, _glassRect);
    poseArm('r', st.arm.r, _glassRect);
    vrm.scene.updateMatrixWorld(true);

    // ── 表情 → 眨眼/呼气雾 → SpringBone 防穿玻璃 → 官方 update ─────────────
    applyExpressions(dt, autoExpr);
    restoreSprings();
    vrm.scene.updateMatrixWorld(true);
    updateHairArmColliders();
    vrm.update(dt);
    vrm.scene.updateMatrixWorld(true);
    clampSprings();
    vrm.scene.updateMatrixWorld(true);

    // ── 掌心世界坐标 → 屏幕 UV + 贴掌强度（随手腕追踪鼠标并同步擦雾） ─────
    const sidePre = st.side === 'l' ? 'left' : 'right';
    const handBone = normBones[sidePre + 'Hand'];
    if (handBone) handBone.getWorldPosition(st.palmWorld);
    const pMid = normBones[sidePre + 'MiddleProximal'];
    const pIdx = normBones[sidePre + 'IndexProximal'];
    const pLit = normBones[sidePre + 'LittleProximal'];
    let palmCount = 0;
    _palmA.set(0, 0, 0);
    for (const b of [pMid, pIdx, pLit]) {
      if (!b) continue;
      b.getWorldPosition(_palmB);
      _palmA.add(_palmB);
      palmCount++;
    }
    if (palmCount > 0) {
      _palmA.multiplyScalar(1 / palmCount);
      st.palmWorld.lerp(_palmA, 0.65);
    }
    _camTarget.copy(st.palmWorld).project(cam);
    st.palmUv.set(clamp(_camTarget.x * 0.5 + 0.5, 0, 1), clamp(_camTarget.y * 0.5 + 0.5, 0, 1));
    st.palmStrength = clamp(smoothstep(0.35, 0.85, handAmt), 0, 1);

    // ── 口部位置 → 画面 UV + 近距离周期性柔和呼气 ──────────────────────────
    const rawHead = (humanoid.getRawBoneNode && humanoid.getRawBoneNode('head')) || null;
    if (rawHead) {
      rawHead.getWorldPosition(_headPos);
      rawHead.getWorldQuaternion(_headQ);
    } else {
      _headPos.set(st.bx, 0.62, st.bz);
      _headQ.identity();
    }
    _mouthWorld.set(0, 0.040, 0.060).applyQuaternion(_headQ).add(_headPos);
    _camTarget.copy(_mouthWorld).project(cam);
    st.mouthUv.set(clamp(_camTarget.x * 0.5 + 0.5, 0.02, 0.98), clamp(_camTarget.y * 0.5 + 0.5, 0.02, 0.98));
    const cycle = (st.t % 4.2) / 4.2;
    const wave = Math.sin(cycle * TAU);
    const pulse = wave > 0 ? Math.pow(wave, 1.7) : 0;
    const nearGlass = smoothstep(0.27, 0.12, -_mouthWorld.z);
    // 只有口部真的靠近玻璃时才注入雾气；靠近后保留一丝稳定呼吸雾底并叠加 4.2s 呼气峰。
    st.breathMist = nearGlass * (0.16 + 0.84 * pulse) * (0.88 + 0.12 * (0.5 + 0.5 * breath));
    st.downPrev = pointer.down;
    return st;
  }

  function getDebugState() {
    return {
      ready: st.ready,
      state: st.state,
      activeExpr: st.activeExpr,
      side: st.side,
      arm: { l: st.arm.l, r: st.arm.r },
      handAmt: Math.max(st.arm.l, st.arm.r),
      bx: st.bx,
      assistX: st.assistX,
      bz: st.bz,
      lean: st.lean,
      hold: st.hold,
      nearT: st.nearT,
      wipeExprT: st.wipeExprT,
      dislikeT: st.dislikeT,
      ptrSpeed: st.ptrSpeed,
      palmUv: { x: st.palmUv.x, y: st.palmUv.y },
      palmStrength: st.palmStrength,
      breathMist: st.breathMist,
      exprWeights: { ...st.exprWeights },
      springCount: springGroups || springAll.length,
      springJoints: springAll.length,
      hairArmColliders: hairArmColliders.length,
      idleHandTilt: IDLE_HAND_TILT,
      contactNearZ: CONTACT.nearZ,
      contactFarZ: CONTACT.farZ,
    };
  }

  function getBreathMist() {
    return { x: st.mouthUv.x, y: st.mouthUv.y, strength: st.breathMist };
  }

  function getPalmScreenPos() {
    return { x: st.palmUv.x, y: st.palmUv.y, strength: st.palmStrength };
  }

  function cancelInput() {
    pointer.down = false;
    pointer.hover = false;
    pointer.id = null;
    pointer.fresh = false;
    pointer.speed = 0;
    st.downPrev = false;
    st.hold = 0;
    st.assistX = 0;
    st.nearT = 0;
    st.wipeExprT = 0;
    st.dislikeT = 0;
    st.pokes.length = 0;
    st.idleExpr = null;
    st.idleExprT = 0;
    st.ptrSpeed = 0;
  }

  function dispose() {
    cancelInput();
    if (hairArmColliderGroup) {
      for (const j of springAll) {
        if (j.colliderGroups?.includes(hairArmColliderGroup)) {
          j.colliderGroups = j.colliderGroups.filter((g) => g !== hairArmColliderGroup);
        }
      }
      for (const c of hairArmColliders) { try { c.parent?.remove(c); } catch (_) { /* noop */ } }
    }
    if (dom) {
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointerup', endPointer);
      dom.removeEventListener('pointercancel', endPointer);
      dom.removeEventListener('lostpointercapture', endPointer);
      dom.removeEventListener('pointerleave', onPointerLeave);
      dom.removeEventListener('contextmenu', onContextMenu);
    }
    if (typeof window !== 'undefined') window.removeEventListener('blur', onWindowBlur);
    scene.remove(gaze);
    if (vrm.lookAt) vrm.lookAt.target = null;
    if (vrm.scene.parent === root) root.remove(vrm.scene);
    if (VRMUtils && typeof VRMUtils.deepDispose === 'function') {
      try { VRMUtils.deepDispose(vrm.scene); } catch (_) { /* noop */ }
    }
    try { contactMaterial.dispose(); } catch (_) { /* noop */ }
    overrides.clear();
  }

  // 初始化首帧姿势：直接进入自然垂臂、非 T-pose 状态。
  update(1 / 60);
  st.ready = true;
  update(1 / 60);

  return {
    vrm,
    scene: vrm.scene,
    root: vrm.scene,
    modelUrl: sourceUrl,
    update,
    cancelInput,
    dispose,
    renderContactMask,
    getDebugState,
    getBreathMist,
    getPalmScreenPos,
    get breathMistUv() { return st.mouthUv; },
    get breathMistStrength() { return st.breathMist; },
    playExpression,
    clearExpression,
    listExpressions,
    meta: vrm.meta || null,
    materials: materials.size,
    mtoonMaterialCount,
    meshes: meshCount,
    restPose: humanoid.normalizedRestPose || null,
    springCount: springGroups || springAll.length,
    springJoints: springAll.length,
    constants: Object.freeze({
      HOLD_DELAY, IDLE_Z, HAND_Z, PRESS_Z, MIN_CLEAR_X, HAND_SPEED, FOLLOW_SPEED,
      ACTIVE_POOL: ACTIVE_POOL.slice(),
      WIPE_EXPRESSION_SEQUENCE: WIPE_EXPRESSION_SEQUENCE.slice(),
      WIPE_EXPRESSION_INTERVAL,
    }),
  };
}

// 雨夜白噪音：连续雨幕 + 低频闷响 + 稀疏雨滴颗粒；不依赖外部音频文件。
export function buildRainAudio(C, dest, h = {}) {
  const out = h.out = C.createGain();
  out.gain.value = 0;
  out.gain.linearRampToValueAtTime(1.0, C.currentTime + 1.3);
  out.connect(dest);

  const sr = C.sampleRate, n = Math.max(1, Math.floor(sr * 4));
  const fade = Math.min(1200, n >> 4);
  const buf = C.createBuffer(2, n, sr);
  const rawBuf = new Float32Array(n + fade);
  for (let ch = 0; ch < 2; ch++) {
    let lp = 0, hum = 0;
    for (let i = 0; i < n + fade; i++) {
      const w = Math.random() * 2 - 1;
      lp = lp * 0.86 + w * 0.14;
      hum = hum * 0.995 + w * 0.005;
      rawBuf[i] = w * 0.20 + lp * 0.30 + hum * 0.70;
    }
    for (let k = 0; k < 34; k++) {
      const at = Math.floor(Math.random() * (n + fade - Math.floor(sr * 0.12)));
      const dur = Math.floor(sr * (0.012 + Math.random() * 0.060));
      const f0 = 520 + Math.random() * 2600, amp = 0.025 + Math.random() * 0.085, dec = 34 + Math.random() * 28;
      for (let i = 0; i < dur; i++) {
        const t = i / sr;
        rawBuf[at + i] += Math.sin(Math.PI * 2 * f0 * (1 + 1.6 * t) * t) * Math.exp(-t * dec) * amp * Math.sin(Math.PI * i / dur);
      }
    }
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = rawBuf[i];
    for (let i = 0; i < fade; i++) {
      const a = Math.sin((i / fade) * Math.PI * 0.5), b = Math.cos((i / fade) * Math.PI * 0.5);
      d[i] = rawBuf[i] * a + rawBuf[n + i] * b;
    }
  }
  const src = C.createBufferSource();
  src.buffer = buf; src.loop = true;
  const hp = C.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 130; hp.Q.value = 0.5;
  const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6400; lp.Q.value = 0.4;
  const low = C.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 170; low.gain.value = 3.5;
  src.connect(hp).connect(low).connect(lp).connect(out);
  const lfo = C.createOscillator(); lfo.frequency.value = 0.13;
  const lg = C.createGain(); lg.gain.value = 700;
  lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
  const lfo2 = C.createOscillator(); lfo2.frequency.value = 0.07;
  const lg2 = C.createGain(); lg2.gain.value = 0.07;
  lfo2.connect(lg2); lg2.connect(out.gain); lfo2.start();
  src.start();
  h.lp = lp; h.src = src; h.lfo = lfo;
  return out;
}

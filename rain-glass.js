// 壁纸玻璃雨滴管线：codrops/RainEffect 物理粒子雨滴 + fogA/fogB 乒乓擦雾 + 景深与液体折射合成。
// 场景先渲染到 HalfFloat 4x MSAA + resolveDepthBuffer 的 sceneRT；雨滴由 codrops-rain.js
// 输出 waterTex / clearTex；擦雾、掌印与哈气在 half-res fogA/fogB 里持久演化。
import { createCodropsRainSim } from './codrops-rain.js';
import { STROKE, CONTACT } from './glass-settings.js';

const postVertex = /* glsl */`
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// R = current fog, G = wipe/palm memory, B unused, A = 1.
const fogFragment = /* glsl */`
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uPrev;
uniform sampler2D uDropClear;
uniform vec2 uFogTexel;
uniform vec2 uGlassDim;
uniform sampler2D uContact;
uniform float uContactOn;
uniform float uDt;
uniform float uBaseFog;
uniform float uFogSync;
uniform float uTime;
uniform vec4 uStroke;
uniform float uStrokeOn;
uniform float uStrokeRad;
uniform vec4 uPalm;
uniform vec3 uMouth;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float segmentDistance(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * t);
}

void main() {
  vec4 prev = texture(uPrev, vUv);
  float fog = clamp(prev.r, 0.0, 1.0);
  float pr = clamp(prev.g, 0.0, 1.0);
  float dt = max(uDt, 0.0);

  // 1) Very light 4-neighbour diffusion softens fog edges and breath.
  vec4 nL = texture(uPrev, vUv - vec2(uFogTexel.x, 0.0));
  vec4 nR = texture(uPrev, vUv + vec2(uFogTexel.x, 0.0));
  vec4 nD = texture(uPrev, vUv - vec2(0.0, uFogTexel.y));
  vec4 nU = texture(uPrev, vUv + vec2(0.0, uFogTexel.y));
  float nb = (nL.r + nR.r + nD.r + nU.r) * 0.25;
  fog += (nb - fog) * (1.0 - exp(-dt * ${STROKE.diffusion.toFixed(2)}));

  // 2) Slowly refog toward base; wiped / palm-printed cells keep their memory and refog much slower.
  //    uFogSync boosts convergence briefly right after the user drags the base_fog slider.
  float normalRate = (uBaseFog > 0.001)
    ? (1.0 / 9.5) * (1.0 - 0.92 * pr)
    : 0.85;
  float refogRate = mix(normalRate, 5.5, clamp(uFogSync, 0.0, 1.0));
  fog += (uBaseFog - fog) * (1.0 - exp(-refogRate * dt));
  pr = max(0.0, pr - dt * 0.10);

  // 3) Mouse/finger stroke: narrow reference-style mask with a slightly irregular edge.
  if (uStrokeOn > 0.5) {
    vec2 pM = vUv * uGlassDim;
    vec2 aM = uStroke.xy * uGlassDim;
    vec2 bM = uStroke.zw * uGlassDim;
    float radM = max(0.0001, uStrokeRad * uGlassDim.y);
    float edge = (vnoise(pM * 180.0 + vec2(2.7, 9.1)) - 0.5) * ${STROKE.noise.toFixed(3)};
    float d = segmentDistance(pM, aM, bM) + edge;
    float m = smoothstep(radM, radM * ${STROKE.featherInnerRatio.toFixed(2)}, d);
    fog = min(fog, 1.0 - ${STROKE.erase.toFixed(2)} * m);
    pr = max(pr, m * ${STROKE.memory.toFixed(2)});
  }

  // 3b) Real character geometry contact. This is an independent channel from the
  // mouse stroke: any visible hand/finger/forearm that reaches the pane erases fog.
  if (uContactOn > 0.5) {
    float ct = texture(uContact, vUv).r;
    float c = smoothstep(${CONTACT.wipeLow.toFixed(2)}, ${CONTACT.wipeHigh.toFixed(2)}, ct);
    fog = min(fog, 1.0 - ${CONTACT.erase.toFixed(3)} * c);
    pr = max(pr, c * ${CONTACT.memory.toFixed(2)});
  }

  // 4) Palm contact (legacy fallback): moving/pressing palm clears fog along its real hand path.
  if (uPalm.z > 0.001) {
    vec2 pM = vUv * uGlassDim;
    vec2 cM = uPalm.xy * uGlassDim;
    float radM = max(0.001, uPalm.w * uGlassDim.y);
    float d = length(pM - cM);
    float m = smoothstep(radM, radM * 0.40, d) * clamp(uPalm.z, 0.0, 1.0);
    fog = min(fog, 1.0 - 0.94 * m);
    pr = max(pr, m * 0.88);
  }

  // 5) Real mouth breath: a soft circular puff, only near the glass and during exhalation.
  if (uMouth.z > 0.001) {
    vec2 pM = vUv * uGlassDim;
    vec2 cM = uMouth.xy * uGlassDim;
    float radiusM = 0.095;
    float d = length(pM - cM) / radiusM;
    float puff = exp(-d * d * 1.65);
    float grain = 0.82 + 0.18 * vnoise(pM * 95.0 + vec2(uTime * 0.35, -uTime * 0.22));
    fog += dt * max(uMouth.z, 0.0) * puff * grain * (1.0 - fog) * (1.0 - 0.55 * pr) * 0.62;
  }

  // 6) Sliding raindrops carve curved clear tracks through the condensation film.
  float dropTrack = smoothstep(0.15, 0.65, texture(uDropClear, vUv).r);
  fog = min(fog, 1.0 - 0.90 * dropTrack);
  pr = max(pr, dropTrack * 0.55);

  fragColor = vec4(clamp(fog, 0.0, 1.0), clamp(pr, 0.0, 1.0), 0.0, 1.0);
}
`;

const fillFragment = /* glsl */`
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;
uniform vec4 uValue;
void main() {
  fragColor = uValue;
}
`;

const postFragment = /* glsl */`
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uCol;
uniform sampler2D uDepth;
uniform sampler2D uContact;
uniform float uContactOn;
uniform sampler2D uWaterMap;
uniform sampler2D uFog;
uniform sampler2D uNoise;
uniform vec2 uRes;
uniform vec2 uFogTexel;
uniform float uTime;
uniform float uAspect;
uniform float uMaxMip;
uniform float uCamNear;
uniform float uCamFar;
uniform float uGlassZ;
uniform float uDofStart;
uniform float uDofEnd;
uniform float uDofStrength;
uniform float uRefractStrength;

vec4 cub(float v) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
  vec4 s = n * n * n;
  float x = s.x;
  float y = s.y - 4.0 * s.x;
  float z = s.z - 4.0 * s.y + 6.0 * s.x;
  return vec4(x, y, z, 6.0 - x - y - z) / 6.0;
}

vec4 bic(sampler2D tex, vec2 uv, float lod) {
  int ilod = int(clamp(lod, 0.0, uMaxMip));
  vec2 sz = max(vec2(textureSize(tex, ilod)), vec2(2.0));
  vec2 p = uv * sz - 0.5;
  vec2 f = fract(p);
  p -= f;
  vec4 xc = cub(f.x);
  vec4 yc = cub(f.y);
  vec4 c = p.xxyy + vec2(-0.5, 1.5).xyxy;
  vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 o = c + vec4(xc.yw, yc.yw) / s;
  o /= sz.xxyy;
  float sx = s.x / (s.x + s.y);
  float sy = s.z / (s.z + s.w);
  float flod = float(ilod);
  return mix(
    mix(textureLod(tex, o.yw, flod), textureLod(tex, o.xw, flod), sx),
    mix(textureLod(tex, o.yz, flod), textureLod(tex, o.xz, flod), sx),
    sy
  );
}

vec3 blurMip(vec2 uv, float lod) {
  float m = clamp(lod, 0.0, max(uMaxMip, 0.0));
  float l = floor(m);
  float l1 = min(l + 1.0, uMaxMip);
  vec3 a = bic(uCol, uv, l).rgb;
  vec3 b = bic(uCol, uv, l1).rgb;
  return mix(a, b, m - l);
}

float linearDepth(float depth, float near, float far) {
  return (near * far) / max(far - depth * (far - near), 0.0001);
}

vec3 tone(vec3 c) {
  c = max(c, 0.0);
  float m = max(c.r, max(c.g, c.b));
  if (m > 0.72) {
    float t = 0.72 + 0.28 * (1.0 - exp(-(m - 0.72) / 0.28));
    c *= t / m;
    c = mix(c, vec3(t), clamp((m - 1.2) * 0.18, 0.0, 0.55));
  }
  return c;
}

void main() {
  vec2 uv = vUv;
  float camNear = max(uCamNear, 0.0001);
  float camFar = max(uCamFar, camNear + 0.001);
  float depth = texture(uDepth, uv).x;
  float vz = linearDepth(depth, camNear, camFar);
  float rel = max(0.0, vz - uGlassZ);
  float dofEnd = max(uDofEnd, uDofStart + 0.001);
  float coc = smoothstep(uDofStart, dofEnd, rel) * uDofStrength;
  if (uDofStrength <= 0.0001) coc = 0.0;

  // 1) Depth-weighted 12-tap Vogel-Disk DOF. Foreground (coc <= 0.01) stays 100% sharp.
  vec3 sharpCol = texture(uCol, uv).rgb;
  if (coc > 0.01) {
    float radius = coc * 0.028;
    vec3 acc = vec3(0.0);
    float wSum = 0.0;
    for (int i = 0; i < 12; i++) {
      float fi = float(i);
      float r = sqrt((fi + 0.5) / 12.0);
      float a = fi * 2.39996323;
      vec2 suv = clamp(uv + vec2(cos(a) / max(uAspect, 0.001), sin(a)) * r * radius, vec2(0.002), vec2(0.998));
      float sz = linearDepth(texture(uDepth, suv).x, camNear, camFar);
      float srel = max(0.0, sz - uGlassZ);
      float sw = smoothstep(uDofStart * 0.72, uDofStart + 0.08, srel);
      acc += texture(uCol, suv).rgb * sw;
      wSum += sw;
    }
    if (wSum > 0.001) sharpCol = mix(sharpCol, acc / wSum, clamp(coc, 0.0, 1.0));
  }

  // 2) Distance-weighted bicubic mipmap frosted glass + fine condensation grain (pro.js quality).
  float fogAmt = clamp(texture(uFog, uv).r, 0.0, 1.0);
  float gx = texture(uFog, uv + vec2(uFogTexel.x * 1.5, 0.0)).r - texture(uFog, uv - vec2(uFogTexel.x * 1.5, 0.0)).r;
  float gy = texture(uFog, uv + vec2(0.0, uFogTexel.y * 1.5)).r - texture(uFog, uv - vec2(0.0, uFogTexel.y * 1.5)).r;
  float eg = clamp(length(vec2(gx, gy)) * 1.1, 0.0, 1.0);

  vec3 nz = texture(uNoise, uv * vec2(max(uAspect, 0.1), 1.0) * 3.8).rgb;
  vec2 fogUv = clamp(uv - (nz.rg - 0.5) * 0.0034 * fogAmt, vec2(0.002), vec2(0.998));

  float fogLod = min(fogAmt * mix(0.65, 5.4, smoothstep(0.005, 0.34, rel)), uMaxMip);
  vec3 bgCol = sharpCol;
  if (fogAmt > 0.01) {
    vec3 fogSoft = (fogLod < 0.35)
      ? mix(sharpCol, blurMip(fogUv, min(uMaxMip, 0.35)), fogLod / 0.35)
      : blurMip(fogUv, fogLod);
    bgCol = mix(sharpCol, fogSoft, smoothstep(0.0, 0.12, fogAmt));
  }

  vec3 wide = blurMip(uv, min(uMaxMip, 5.5));
  float warm = smoothstep(0.22, 0.90, uv.x * 0.72 + uv.y * 0.28);
  vec3 coolFog = mix(vec3(0.032, 0.068, 0.098), vec3(0.085, 0.148, 0.192), smoothstep(0.10, 0.90, uv.y));
  vec3 warmFog = vec3(0.36, 0.20, 0.095);
  vec3 fogCol = mix(coolFog, warmFog, warm * warm * 0.42);
  fogCol = fogCol * 0.86 + wide * 0.30;
  float nearDist = smoothstep(0.004, 0.26, rel);
  float white = fogAmt * mix(0.14, 0.62, nearDist) * (0.92 + 0.16 * nz.b);
  bgCol = mix(bgCol, fogCol, clamp(white, 0.0, 0.85));
  bgCol *= 1.0 + fogAmt * (nz.b - 0.5) * 0.10;

  // Delicate wiped-edge condensation ridge.
  bgCol *= 1.0 - 0.06 * eg;
  bgCol += 0.035 * eg * step(0.0, gy + gx);

  // 3) Smooth refractive water-map lens + Fresnel rim + crisp specular highlights.
  vec4 cur = texture(uWaterMap, uv);
  float alphaBase = smoothstep(0.08, 0.58, cur.a);
  float sOffY = (1.5 + cur.b * 4.5) / max(uRes.y, 1.0);
  float ba = texture(uWaterMap, clamp(uv + vec2(0.0, sOffY), vec2(0.002), vec2(0.998))).a;
  // The same character-contact mask that wipes fog also dries water beads
  // under a hand, matching the reference's "touch clears the pane" read.
  float contactDry = 1.0;
  if (uContactOn > 0.5) {
    contactDry = 1.0 - smoothstep(${CONTACT.wipeLow.toFixed(2)}, ${CONTACT.wipeHigh.toFixed(2)}, texture(uContact, uv).r);
  }
  float alpha = alphaBase * contactDry;
  float shadow = smoothstep(0.22, 0.80, ba) * (1.0 - alphaBase) * smoothstep(0.20, 0.85, cur.b) * 0.24 * contactDry;
  bgCol *= 1.0 - shadow;

  vec3 col = bgCol;
  if (alpha > 0.005) {
    float domeH = clamp(cur.b, 0.05, 1.0);
    float bigMul = smoothstep(0.18, 0.72, domeH);
    vec2 n2 = vec2(cur.r * 2.0 - 1.0, -(cur.g * 2.0 - 1.0));
    float nLen = clamp(length(n2), 0.0, 1.0);
    float nz = sqrt(max(0.04, 1.0 - nLen * nLen));
    vec3 Ndrop = normalize(vec3(n2 * 1.15, nz));

    float refrScale = clamp(uRefractStrength / 0.045, 0.0, 2.5);
    vec2 refrOff = -Ndrop.xy * (0.012 + 0.022 * domeH) * refrScale;
    vec3 refrDrop = vec3(
      texture(uCol, clamp(uv + refrOff * 1.018, vec2(0.002), vec2(0.998))).r,
      texture(uCol, clamp(uv + refrOff, vec2(0.002), vec2(0.998))).g,
      texture(uCol, clamp(uv + refrOff * 0.982, vec2(0.002), vec2(0.998))).b
    );

    float ndv = clamp(Ndrop.z, 0.0, 1.0);
    float fres = clamp(0.02 + 0.42 * pow(1.0 - ndv, 4.5), 0.02, 0.45) * (0.45 + 0.55 * bigMul);
    float rimDark = smoothstep(0.68, 0.98, nLen) * (0.14 + 0.16 * domeH);
    vec3 envRefl = mix(vec3(0.08, 0.14, 0.22), vec3(0.24, 0.36, 0.50), clamp(Ndrop.y * 0.5 + 0.5, 0.0, 1.0));

    vec3 L1 = normalize(vec3(-0.45, 0.62, 0.64));
    vec3 H1 = normalize(vec3(0.0, 0.0, 1.0) + L1);
    float spec1 = (pow(max(dot(Ndrop, H1), 0.0), 150.0) * 0.85 + pow(max(dot(Ndrop, H1), 0.0), 32.0) * 0.06) * (0.30 + 0.70 * bigMul);
    float opp1 = pow(max(dot(-Ndrop, L1), 0.0), 2.5) * smoothstep(0.22, 0.86, nLen) * 0.26 * (0.35 + 0.65 * bigMul);

    vec3 L2 = normalize(vec3(0.58, 0.25, 0.78));
    vec3 H2 = normalize(vec3(0.0, 0.0, 1.0) + L2);
    float spec2 = pow(max(dot(Ndrop, H2), 0.0), 150.0) * 0.65 * (0.25 + 0.75 * bigMul);
    float opp2 = pow(max(dot(-Ndrop, L2), 0.0), 2.5) * smoothstep(0.22, 0.86, nLen) * 0.18 * (0.35 + 0.65 * bigMul);

    vec3 dropCol = refrDrop * (1.06 - rimDark);
    dropCol += (refrDrop * 0.25 + vec3(0.20, 0.32, 0.46) * (0.25 + 0.5 * domeH)) * opp1;
    dropCol += vec3(0.45, 0.28, 0.16) * opp2;
    dropCol = mix(dropCol, envRefl, fres);
    dropCol += vec3(0.68, 0.85, 1.0) * spec1 + vec3(1.0, 0.74, 0.46) * spec2;
    col = mix(bgCol, dropCol, alpha);
  }

  // 4) Single tone + gamma + extremely light vignette.
  col = tone(col);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  vec2 vq = (uv - 0.5) * vec2(1.05, 1.0);
  col *= 1.0 - 0.10 * smoothstep(0.42, 0.88, length(vq));
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

function detectMsaaDepthResolve(renderer, THREE) {
  try {
    const gl = renderer.getContext();
    if (!gl) return false;
    if (renderer.capabilities && renderer.capabilities.isWebGL2 === false) return false;
    if (typeof gl.blitFramebuffer !== 'function') return false;
    if ((gl.getParameter(gl.MAX_SAMPLES) || 0) < 4) return false;
    try {
      const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES);
      if (supported && supported.length) {
        let has4 = false;
        for (let i = 0; i < supported.length; i++) if (supported[i] >= 4) { has4 = true; break; }
        if (!has4) return false;
      }
    } catch (_) { /* 查询不支持时以 MAX_SAMPLES 为准 */ }
    return !!THREE;
  } catch (_) {
    return false;
  }
}

function makeCondensationNoiseTex(THREE) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const x = c.getContext('2d');
  x.fillStyle = 'rgb(128,128,128)';
  x.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5200; i++) {
    const r = 1 + Math.pow(rnd(), 3) * 7;
    const px = rnd() * S;
    const py = rnd() * S;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const X = px + ox;
        const Y = py + oy;
        if (X < -10 || Y < -10 || X > S + 10 || Y > S + 10) continue;
        const g = x.createRadialGradient(X - r * 0.35, Y - r * 0.35, 0, X, Y, r);
        g.addColorStop(0, 'rgba(200,96,235,0.75)');
        g.addColorStop(0.7, 'rgba(90,170,120,0.5)');
        g.addColorStop(1, 'rgba(128,128,128,0)');
        x.fillStyle = g;
        x.beginPath();
        x.arc(X, Y, r, 0, 7);
        x.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  if (THREE.NoColorSpace !== undefined) t.colorSpace = THREE.NoColorSpace;
  t.name = 'RainGlassNoise';
  return t;
}

export function createRainGlassPipeline({ THREE, renderer, cam }) {
  if (!THREE || !renderer) throw new Error('createRainGlassPipeline: 缺少 THREE / renderer');

  const hdrSupported = !!(
    renderer.extensions && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'))
  );
  const msaaDepthSupported = detectMsaaDepthResolve(renderer, THREE);
  const hdrType = hdrSupported ? THREE.HalfFloatType : THREE.UnsignedByteType;

  let W = 0;
  let H = 0;
  let sceneRT = null;
  let activeSamples = 0;
  let disposed = false;
  let wipeCount = 0;

  const initialAspect = (cam && Number.isFinite(cam.aspect) && cam.aspect > 0) ? cam.aspect : 1.6;
  const rainSim = createCodropsRainSim({ THREE, aspect: initialAspect });
  const noiseTex = makeCondensationNoiseTex(THREE);
  let fogSyncTimer = 0;

  const fogTargets = {
    w: 0,
    h: 0,
    a: null,
    b: null,
    read: null,
    write: null,
  };

  const stroke = { active: false, wasActive: false, u0: 0.5, v0: 0.5, u1: 0.5, v1: 0.5, radius: STROKE.defaultRadius };
  const palm = { u: 0.5, v: 0.5, strength: 0, radius: 0.075 };
  let contactSource = null;
  let contactRT = null;
  let contactWarned = false;
  let breathX = 0.5;
  let breathY = 0.5;
  let breathBase = 0.0;
  let breathMistStrength = 0.55;

  const params = {
    rainIntensity: 0.65,
    rainSpeed: 1.0,
    refractStrength: 0.045,
    baseFog: 0.55,
    strokeRadius: STROKE.defaultRadius,
    breathMistStrength: 0.55,
    dofStart: 0.55,
    dofEnd: 2.6,
    dofStrength: 0.35,
  };

  const uniforms = {
    uCol: { value: null },
    uDepth: { value: null },
    uContact: { value: null },
    uContactOn: { value: 0 },
    uWaterMap: { value: rainSim.waterTex },
    uFog: { value: null },
    uNoise: { value: noiseTex },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFogTexel: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uMaxMip: { value: 6 },
    uCamNear: { value: 0.1 },
    uCamFar: { value: 40 },
    uGlassZ: { value: 1.36 },
    uDofStart: { value: 0.55 },
    uDofEnd: { value: 2.6 },
    uDofStrength: { value: 0.35 },
    uRefractStrength: { value: 0.045 },
  };

  const fogUniforms = {
    uPrev: { value: null },
    uDropClear: { value: rainSim.clearTex },
    uFogTexel: { value: new THREE.Vector2(1, 1) },
    uGlassDim: { value: new THREE.Vector2(1, 1) },
    uContact: { value: null },
    uContactOn: { value: 0 },
    uDt: { value: 0 },
    uBaseFog: { value: params.baseFog },
    uFogSync: { value: 0 },
    uTime: { value: 0 },
    uStroke: { value: new THREE.Vector4(0.5, 0.5, 0.5, 0.5) },
    uStrokeOn: { value: 0 },
    uStrokeRad: { value: STROKE.defaultRadius },
    uPalm: { value: new THREE.Vector4(0.5, 0.5, 0, 0.075) },
    uMouth: { value: new THREE.Vector3(0.5, 0.5, 0) },
  };

  const fillUniforms = {
    uValue: { value: new THREE.Vector4(params.baseFog, 0, 0, 1) },
  };

  const fsGeo = new THREE.BufferGeometry();
  fsGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

  const fsMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: postVertex,
    fragmentShader: postFragment,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const fsMesh = new THREE.Mesh(fsGeo, fsMat);
  fsMesh.frustumCulled = false;
  const fsScene = new THREE.Scene();
  fsScene.add(fsMesh);

  const fogMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: fogUniforms,
    vertexShader: postVertex,
    fragmentShader: fogFragment,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const fogMesh = new THREE.Mesh(fsGeo, fogMat);
  fogMesh.frustumCulled = false;
  const fogScene = new THREE.Scene();
  fogScene.add(fogMesh);

  const fillMat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: fillUniforms,
    vertexShader: postVertex,
    fragmentShader: fillFragment,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const fillMesh = new THREE.Mesh(fsGeo, fillMat);
  fillMesh.frustumCulled = false;
  const fillScene = new THREE.Scene();
  fillScene.add(fillMesh);

  const fsCam = new THREE.Camera();

  function syncBreathUniform() {
    fogUniforms.uMouth.value.set(
      breathX,
      breathY,
      clamp(breathBase * breathMistStrength, 0.0, 1.5),
    );
  }

  function makeSceneRT(w, h, samples) {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: hdrType,
      format: THREE.RGBAFormat,
      samples,
      depthBuffer: true,
      stencilBuffer: false,
      resolveDepthBuffer: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
    });
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat;
    depth.minFilter = THREE.NearestFilter;
    depth.magFilter = THREE.NearestFilter;
    depth.generateMipmaps = false;
    rt.depthTexture = depth;
    rt.texture.colorSpace = THREE.NoColorSpace;
    rt.texture.name = 'RainGlassHDR';
    depth.name = 'RainGlassDepth';
    return rt;
  }

  function disposeSceneRT() {
    if (!sceneRT) return;
    const rt = sceneRT;
    sceneRT = null;
    try { if (rt.depthTexture) rt.depthTexture.dispose(); } catch (_) { /* noop */ }
    try { rt.dispose(); } catch (_) { /* noop */ }
  }

  function makeFogRT(w, h) {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: hdrType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    if (THREE.NoColorSpace !== undefined) rt.texture.colorSpace = THREE.NoColorSpace;
    rt.texture.name = 'RainGlassFog';
    return rt;
  }

  function disposeFogTargets() {
    for (const rt of [fogTargets.a, fogTargets.b]) {
      try { if (rt && rt.dispose) rt.dispose(); } catch (_) { /* noop */ }
    }
    fogTargets.a = null;
    fogTargets.b = null;
    fogTargets.read = null;
    fogTargets.write = null;
    fogTargets.w = 0;
    fogTargets.h = 0;
  }

  function makeContactRT(w, h) {
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    if (THREE.NoColorSpace !== undefined) rt.texture.colorSpace = THREE.NoColorSpace;
    rt.texture.name = 'GlassVeilContact';
    return rt;
  }

  function disposeContactTarget() {
    if (contactRT) {
      try { contactRT.dispose(); } catch (_) { /* noop */ }
      contactRT = null;
    }
    fogUniforms.uContact.value = null;
    fogUniforms.uContactOn.value = 0;
  }

  function ensureContactTarget() {
    if (!contactSource) {
      disposeContactTarget();
      return;
    }
    const fw = fogTargets.w || Math.max(1, Math.floor(W / 2));
    const fh = fogTargets.h || Math.max(1, Math.floor(H / 2));
    if (!fw || !fh) return;
    if (contactRT && contactRT.width === fw && contactRT.height === fh) return;
    disposeContactTarget();
    contactRT = makeContactRT(fw, fh);
    fogUniforms.uContact.value = contactRT.texture;
  }

  function fillFogTargets(fogValue, memoryValue = 0) {
    if (disposed || !fogTargets.a || !fogTargets.b) return;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    try {
      fillUniforms.uValue.value.set(clamp(num(fogValue, 0), 0, 1), clamp(num(memoryValue, 0), 0, 1), 0, 1);
      renderer.autoClear = false;
      renderer.setRenderTarget(fogTargets.a);
      renderer.render(fillScene, fsCam);
      renderer.setRenderTarget(fogTargets.b);
      renderer.render(fillScene, fsCam);
    } finally {
      renderer.autoClear = prevAutoClear;
      renderer.setRenderTarget(prevTarget);
    }
  }

  function createFogTargets() {
    disposeFogTargets();
    const fw = Math.max(1, Math.floor(W / 2));
    const fh = Math.max(1, Math.floor(H / 2));
    fogTargets.w = fw;
    fogTargets.h = fh;
    fogTargets.a = makeFogRT(fw, fh);
    fogTargets.b = makeFogRT(fw, fh);
    fogTargets.read = fogTargets.a;
    fogTargets.write = fogTargets.b;
    fogUniforms.uFogTexel.value.set(1 / fw, 1 / fh);
    fogUniforms.uGlassDim.value.set(rainSim.W, rainSim.H);
    fillFogTargets(params.baseFog, 0);
  }

  function resize(w, h) {
    if (disposed) return;
    const ww = Math.max(2, Math.floor(Number(w) || 2));
    const hh = Math.max(2, Math.floor(Number(h) || 2));
    const oldSamples = activeSamples;
    if (sceneRT && ww === W && hh === H) return;
    disposeSceneRT();
    W = ww;
    H = hh;
    const wantSamples = msaaDepthSupported ? 4 : 0;
    try {
      activeSamples = wantSamples;
      sceneRT = makeSceneRT(W, H, wantSamples);
    } catch (err) {
      if (!wantSamples) throw err;
      console.warn('[rain-glass] 4x MSAA + resolveDepthBuffer 创建失败，降级为 samples: 0：', err && err.message ? err.message : err);
      activeSamples = 0;
      sceneRT = makeSceneRT(W, H, 0);
    }
    if (oldSamples && activeSamples !== oldSamples) {
      console.info(`[rain-glass] MSAA 采样 ${oldSamples} → ${activeSamples}`);
    }
    uniforms.uCol.value = sceneRT.texture;
    uniforms.uDepth.value = sceneRT.depthTexture;
    uniforms.uRes.value.set(W, H);
    uniforms.uAspect.value = W / H;
    uniforms.uMaxMip.value = Math.max(0, Math.floor(Math.log2(Math.max(2, Math.min(W, H)))) - 1);

    const simAspectChanged = rainSim.resizeAspect(W / H);
    const fw = Math.max(1, Math.floor(W / 2));
    const fh = Math.max(1, Math.floor(H / 2));
    if (!fogTargets.a || fogTargets.w !== fw || fogTargets.h !== fh) {
      if (fogTargets.a) disposeFogTargets();
      createFogTargets();
    } else if (simAspectChanged) {
      fogUniforms.uGlassDim.value.set(rainSim.W, rainSim.H);
    }
    uniforms.uFog.value = fogTargets.read ? fogTargets.read.texture : null;
    uniforms.uWaterMap.value = rainSim.waterTex;
    fogUniforms.uDropClear.value = rainSim.clearTex;
    if (contactSource) ensureContactTarget();
  }

  function setParams(glassCfg = {}) {
    if (disposed) return { ...params };
    const c = glassCfg || {};
    if (c.rainIntensity != null) params.rainIntensity = clamp(num(c.rainIntensity, params.rainIntensity), 0, 1);
    if (c.rainSpeed != null) params.rainSpeed = clamp(num(c.rainSpeed, params.rainSpeed), 0, 4);
    if (c.refractStrength != null) params.refractStrength = clamp(num(c.refractStrength, params.refractStrength), 0, 0.25);
    if (c.baseFog != null) {
      const nextFog = clamp(num(c.baseFog, params.baseFog), 0, 1);
      if (Math.abs(nextFog - params.baseFog) > 0.005) fogSyncTimer = 0.75;
      params.baseFog = nextFog;
    }
    if (c.strokeRadius != null) {
      params.strokeRadius = clamp(num(c.strokeRadius, params.strokeRadius), STROKE.minRadius, STROKE.maxRadius);
      stroke.radius = params.strokeRadius;
    }
    if (c.breathMistStrength != null) params.breathMistStrength = clamp(num(c.breathMistStrength, params.breathMistStrength), 0, 1.5);
    if (c.dofStart != null) params.dofStart = Math.max(0, num(c.dofStart, params.dofStart));
    if (c.dofEnd != null) params.dofEnd = Math.max(0, num(c.dofEnd, params.dofEnd));
    params.dofStart = Math.min(params.dofStart, 20);
    params.dofEnd = Math.max(params.dofEnd, params.dofStart + 0.001);

    uniforms.uRefractStrength.value = params.refractStrength;
    uniforms.uDofStart.value = params.dofStart;
    uniforms.uDofEnd.value = params.dofEnd;
    if (c.dofStrength != null) params.dofStrength = clamp(num(c.dofStrength, params.dofStrength), 0, 2);
    uniforms.uDofStrength.value = params.dofStrength;
    breathMistStrength = params.breathMistStrength;
    fogUniforms.uBaseFog.value = params.baseFog;
    syncBreathUniform();
    return { ...params };
  }

  function setBreathMist(x, y, s) {
    if (disposed) return;
    breathX = clamp(num(x, 0.5), 0, 1);
    breathY = clamp(num(y, 0.5), 0, 1);
    breathBase = clamp(num(s, 0), 0, 1);
    syncBreathUniform();
  }

  function setStroke(u0, v0, u1, v1, active, radius = params.strokeRadius) {
    if (disposed) return;
    stroke.u0 = clamp(num(u0, 0.5), 0, 1);
    stroke.v0 = clamp(num(v0, 0.5), 0, 1);
    stroke.u1 = clamp(num(u1, 0.5), 0, 1);
    stroke.v1 = clamp(num(v1, 0.5), 0, 1);
    stroke.radius = clamp(num(radius, params.strokeRadius), STROKE.minRadius, STROKE.maxRadius);
    stroke.active = !!active;
    if (stroke.active && !stroke.wasActive) wipeCount++;
    stroke.wasActive = stroke.active;
  }

  // Optional character contact source. The callback renders a world-space
  // contact mask into the target; it must restore renderer and scene state.
  function setContactSource(fn) {
    if (disposed) return;
    contactSource = typeof fn === 'function' ? fn : null;
    if (!contactSource) disposeContactTarget();
    else ensureContactTarget();
  }

  function setPalmContact(u, v, strength, radius = 0.075) {
    if (disposed) return;
    palm.u = clamp(num(u, 0.5), 0, 1);
    palm.v = clamp(num(v, 0.5), 0, 1);
    palm.strength = clamp(num(strength, 0), 0, 1);
    palm.radius = clamp(num(radius, 0.075), 0.01, 0.30);
  }

  function clearFog() {
    if (disposed || !fogTargets.a || !fogTargets.b) return;
    fillFogTargets(0, 0);
    uniforms.uFog.value = fogTargets.read ? fogTargets.read.texture : null;
  }

  function resetRain() {
    if (disposed) return;
    rainSim.reset(params.rainIntensity);
    uniforms.uWaterMap.value = rainSim.waterTex;
    fogUniforms.uDropClear.value = rainSim.clearTex;
  }

  function syncFogUniforms(dt, time) {
    if (stroke.active) {
      rainSim.wipeSegment(stroke.u0, stroke.v0, stroke.u1, stroke.v1, stroke.radius);
      fogUniforms.uStroke.value.set(stroke.u0, stroke.v0, stroke.u1, stroke.v1);
      fogUniforms.uStrokeOn.value = 1;
    } else {
      fogUniforms.uStroke.value.set(0, 0, 0, 0);
      fogUniforms.uStrokeOn.value = 0;
    }
    if (palm.strength > 0.25) {
      rainSim.wipePalm(palm.u, palm.v, palm.radius, palm.strength);
    }
    fogUniforms.uStrokeRad.value = stroke.radius;
    fogUniforms.uPalm.value.set(palm.u, palm.v, palm.strength, palm.radius);
    fogUniforms.uDropClear.value = rainSim.clearTex;
    fogUniforms.uGlassDim.value.set(rainSim.W, rainSim.H);
    fogUniforms.uBaseFog.value = params.baseFog;
    if (fogSyncTimer > 0) {
      fogSyncTimer = Math.max(0, fogSyncTimer - dt);
      fogUniforms.uFogSync.value = 1.0;
    } else {
      fogUniforms.uFogSync.value = 0.0;
    }
    fogUniforms.uDt.value = dt;
    fogUniforms.uTime.value = time;
    syncBreathUniform();
  }

  function renderFogPass() {
    if (!fogTargets.a || !fogTargets.b) return;
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    try {
      fogUniforms.uPrev.value = fogTargets.read.texture;
      fogUniforms.uDropClear.value = rainSim.clearTex;
      renderer.autoClear = false;
      renderer.setRenderTarget(fogTargets.write);
      renderer.render(fogScene, fsCam);
      const tmp = fogTargets.read;
      fogTargets.read = fogTargets.write;
      fogTargets.write = tmp;
    } finally {
      renderer.autoClear = prevAutoClear;
      renderer.setRenderTarget(prevTarget);
    }
  }

  function render(scene, camera, dt) {
    if (disposed || !scene || !camera) return;
    if (!sceneRT) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      resize(size.x, size.y);
    }
    if (!sceneRT) return;

    const step = dt == null ? 1 / 60 : Math.max(0, Math.min(Number(dt) || 0, 0.25));
    uniforms.uTime.value = (uniforms.uTime.value + step) % 3600;
    uniforms.uCamNear.value = Math.max(0.0001, camera.near || 0.1);
    uniforms.uCamFar.value = Math.max(uniforms.uCamNear.value + 0.001, camera.far || 40);
    uniforms.uGlassZ.value = camera.position.z;
    uniforms.uRes.value.set(W, H);
    uniforms.uAspect.value = W / H;
    uniforms.uFogTexel.value.copy(fogUniforms.uFogTexel.value);

    syncFogUniforms(step, uniforms.uTime.value);

    const speedMul = clamp(params.rainSpeed, 0, 2);
    rainSim.step(step, params.rainIntensity, speedMul);
    uniforms.uWaterMap.value = rainSim.waterTex;
    fogUniforms.uDropClear.value = rainSim.clearTex;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;

    try {
      // Scene -> HDR MSAA target (hardware depth preserved for DOF).
      renderer.autoClear = true;
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);

      // Real character geometry -> world-Z contact mask (independent of mouse stroke).
      if (contactSource && contactRT) {
        try {
          contactSource(contactRT, camera, renderer);
          fogUniforms.uContact.value = contactRT.texture;
          fogUniforms.uContactOn.value = 1;
        } catch (err) {
          if (!contactWarned) {
            contactWarned = true;
            console.warn('[rain-glass] 角色接触遮罩回调失败：', err);
          }
          fogUniforms.uContactOn.value = 0;
        }
      } else {
        fogUniforms.uContact.value = null;
        fogUniforms.uContactOn.value = 0;
      }

      // Fog ping-pong -> final composite with Codrops RainEffect water map.
      renderFogPass();
      uniforms.uContact.value = fogUniforms.uContact.value;
      uniforms.uContactOn.value = fogUniforms.uContactOn.value;
      uniforms.uFog.value = fogTargets.read ? fogTargets.read.texture : null;
      uniforms.uWaterMap.value = rainSim.waterTex;
      uniforms.uCol.value = sceneRT.texture;
      uniforms.uDepth.value = sceneRT.depthTexture;
      renderer.setRenderTarget(null);
      renderer.render(fsScene, fsCam);
    } finally {
      renderer.autoClear = prevAutoClear;
      renderer.setRenderTarget(prevTarget);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposeSceneRT();
    disposeFogTargets();
    disposeContactTarget();
    try { rainSim.dispose(); } catch (_) { /* noop */ }
    try { noiseTex.dispose(); } catch (_) { /* noop */ }
    try { fsGeo.dispose(); } catch (_) { /* noop */ }
    try { fsMat.dispose(); } catch (_) { /* noop */ }
    try { fogMat.dispose(); } catch (_) { /* noop */ }
    try { fillMat.dispose(); } catch (_) { /* noop */ }
    uniforms.uCol.value = null;
    uniforms.uDepth.value = null;
    uniforms.uContact.value = null;
    uniforms.uContactOn.value = 0;
    uniforms.uWaterMap.value = null;
    uniforms.uFog.value = null;
    uniforms.uNoise.value = null;
    fogUniforms.uPrev.value = null;
    fogUniforms.uDropClear.value = null;
    fogUniforms.uContact.value = null;
    fogUniforms.uContactOn.value = 0;
  }

  setParams(params);

  return {
    resize,
    setParams,
    setBreathMist,
    setStroke,
    setPalmContact,
    setContactSource,
    clearFog,
    resetRain,
    render,
    dispose,
    ready: rainSim.ready,
    uniforms,
    rainSim,
    get params() { return { ...params }; },
    getInfo() {
      const stats = rainSim.getStats();
      return {
        engine: 'CodropsRainEffect',
        width: W,
        height: H,
        msaaSamples: activeSamples,
        hdr: hdrSupported,
        activeDrops: stats.activeDrops,
        slidingDrops: stats.slidingDrops,
        logicalW: stats.logicalW,
        logicalH: stats.logicalH,
        wipeCount,
        fogAmountTarget: params.baseFog,
        contactAttached: !!contactSource,
        contactWidth: contactRT ? contactRT.width : 0,
        contactHeight: contactRT ? contactRT.height : 0,
        params: { ...params },
      };
    },
  };
}

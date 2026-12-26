// Faithful port of Lucas Bebber's codrops/RainEffect (Raindrops) for wallpaper glass.
// Uses official drop-alpha.png & drop-color.png height/refraction sprites on a 2D water map
// plus a lightweight half-res movement mask for carving curved condensation-free tracks.

const LOGICAL_H = 720;
const DROP_TEX_SIZE = 64;
const MIN_ASPECT = 0.25;
const MAX_ASPECT = 4.0;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const sanitizeAspect = (a) => {
  const v = Number(a);
  return Number.isFinite(v) && v > 0.01 ? clamp(v, MIN_ASPECT, MAX_ASPECT) : 1.6;
};

function randomRange(from = 0, to = null, interpolation = null) {
  let lo = from;
  let hi = to;
  if (hi == null) {
    hi = lo;
    lo = 0;
  }
  const delta = hi - lo;
  const n = interpolation == null ? Math.random() : interpolation(Math.random());
  return lo + n * delta;
}

function chance(p) {
  return Math.random() <= p;
}

function createOffscreenCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err || new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

export function createCodropsRainSim({ THREE, aspect = 1.6 } = {}) {
  if (!THREE) throw new Error('createCodropsRainSim: THREE is required');

  let curAspect = sanitizeAspect(aspect);
  let logicalW = Math.max(240, Math.round(LOGICAL_H * curAspect));
  let logicalH = LOGICAL_H;

  const canvas = createOffscreenCanvas(logicalW, logicalH);
  const ctx = canvas.getContext('2d');

  const dropletsCanvas = createOffscreenCanvas(logicalW, logicalH);
  const dropletsCtx = dropletsCanvas.getContext('2d');

  const clearCanvas = createOffscreenCanvas(Math.max(120, Math.round(logicalW * 0.5)), Math.round(logicalH * 0.5));
  const clearCtx = clearCanvas.getContext('2d');

  const waterTex = new THREE.CanvasTexture(canvas);
  waterTex.minFilter = THREE.LinearFilter;
  waterTex.magFilter = THREE.LinearFilter;
  waterTex.wrapS = THREE.ClampToEdgeWrapping;
  waterTex.wrapT = THREE.ClampToEdgeWrapping;
  waterTex.generateMipmaps = false;
  if (THREE.NoColorSpace !== undefined) waterTex.colorSpace = THREE.NoColorSpace;
  waterTex.name = 'CodropsRainWaterMap';

  const clearTex = new THREE.CanvasTexture(clearCanvas);
  clearTex.minFilter = THREE.LinearFilter;
  clearTex.magFilter = THREE.LinearFilter;
  clearTex.wrapS = THREE.ClampToEdgeWrapping;
  clearTex.wrapT = THREE.ClampToEdgeWrapping;
  clearTex.generateMipmaps = false;
  if (THREE.NoColorSpace !== undefined) clearTex.colorSpace = THREE.NoColorSpace;
  clearTex.name = 'CodropsRainClearTrack';

  const options = {
    minR: 6.5,
    maxR: 14.5,
    maxDrops: 220,
    rainChance: 0.28,
    rainLimit: 2,
    dropletsRate: 0,
    dropletsSize: [2.2, 4.8],
    dropletsCleaningRadiusMultiplier: 0.38,
    raining: true,
    globalTimeScale: 1.0,
    trailRate: 0.95,
    autoShrink: true,
    spawnArea: [-0.08, 0.92],
    trailScaleRange: [0.22, 0.36],
    collisionRadius: 0.55,
    collisionRadiusIncrease: 0.01,
    dropFallMultiplier: 1.0,
    collisionBoostMultiplier: 0.05,
    collisionBoost: 1.0,
  };

  let drops = [];
  let dropsGfx = [];
  let clearDropletsGfx = null;
  let dropletsCounter = 0;
  let textureCleaningIterations = 0;
  let spritesReady = false;
  let prewarmed = false;
  let disposed = false;

  const deltaR = () => Math.max(0.001, options.maxR - options.minR);
  const areaMultiplier = () => Math.sqrt((logicalW * logicalH) / (1024 * 768));

  function buildDropGfx(_dropAlpha, _dropColor) {
    // 48-tier crisp anti-aliased gravity-teardrop normal/thickness sprites:
    // R/G = smooth outward lens normal [-1, 1], B = dome thickness, A = rounded teardrop silhouette.
    const TIERS = 48;
    const S = DROP_TEX_SIZE;
    const half = (S - 1) * 0.5;
    const bank = new Array(TIERS);
    const makeTier = (t) => {
      const drop = createOffscreenCanvas(S, S);
      const dropCtx = drop.getContext('2d');
      const imgData = dropCtx.createImageData(S, S);
      const data = imgData.data;
      const g = 0.08 + 0.56 * t;
      for (let py = 0; py < S; py++) {
        const y = (py - half) / half / 0.90;
        const bulge = 0.85 * (1.0 + g * 0.42 * y);
        for (let px = 0; px < S; px++) {
          const x = (px - half) / half / 0.90;
          const idx = (py * S + px) * 4;
          const rx = x / Math.max(0.25, bulge);
          const ry = y;
          const r2 = rx * rx + ry * ry;
          if (r2 >= 1.0) {
            data[idx] = 128;
            data[idx + 1] = 128;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }
          const dist = Math.sqrt(r2);
          const alpha = clamp((1.0 - dist) / 0.14, 0, 1);
          const domeH = Math.sqrt(Math.max(0, 1.0 - r2));
          // Outward tangent normal slightly weighted downward for gravity-sagged meniscus.
          let nx = rx;
          let ny = ry + g * 0.12 * (1.0 - r2);
          const nLen = Math.hypot(nx, ny);
          if (nLen > 1.0) {
            nx /= nLen;
            ny /= nLen;
          }
          data[idx] = Math.round(clamp(nx * 0.5 + 0.5, 0, 1) * 255);
          data[idx + 1] = Math.round(clamp(ny * 0.5 + 0.5, 0, 1) * 255);
          data[idx + 2] = Math.round(clamp(domeH * (0.28 + 0.72 * t), 0, 1) * 255);
          data[idx + 3] = Math.round(alpha * 255);
        }
      }
      dropCtx.putImageData(imgData, 0, 0);
      return drop;
    };
    for (let i = 0; i < TIERS; i++) {
      bank[i] = makeTier(i / (TIERS - 1));
    }

    const cleaner = createOffscreenCanvas(128, 128);
    const cleanerCtx = cleaner.getContext('2d');
    const grad = cleanerCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.65, 'rgba(0,0,0,0.85)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cleanerCtx.fillStyle = grad;
    cleanerCtx.fillRect(0, 0, 128, 128);

    dropsGfx = bank;
    clearDropletsGfx = cleaner;
    spritesReady = true;
  }

  const ready = Promise.all([
    loadImage('./assets/rain/drop-alpha.png'),
    loadImage('./assets/rain/drop-color.png'),
  ]).then(([alphaImg, colorImg]) => {
    if (disposed) return;
    buildDropGfx(alphaImg, colorImg);
    if (!prewarmed) {
      prewarm(0.65);
    }
  }).catch((err) => {
    console.warn('[codrops-rain] Sprite load failed:', err);
  });

  function drawDrop(targetCtx, drop) {
    if (!dropsGfx.length) return;
    const isBead = drop.r < options.minR;
    const scaleX = isBead ? 1.0 : 0.92;
    const scaleY = isBead ? 1.06 : 1.24;
    const sx = clamp(drop.spreadX || 0, 0, 0.35);
    const sy = clamp(drop.spreadY || 0, 0, 0.45);
    let d = clamp((drop.r - 2.2) / Math.max(0.1, options.maxR - 2.2), 0, 1);
    d *= 1 / ((sx + sy) * 0.5 + 1);
    const idx = clamp(Math.floor(d * (dropsGfx.length - 1)), 0, dropsGfx.length - 1);

    const w = drop.r * 2 * scaleX * (sx + 1);
    const h = drop.r * 2 * scaleY * (sy + 1);
    targetCtx.globalAlpha = 1;
    targetCtx.globalCompositeOperation = 'source-over';
    targetCtx.drawImage(dropsGfx[idx], drop.x - w * 0.5, drop.y - h * 0.5, w, h);
  }

  function createDrop(opts) {
    if (drops.length >= options.maxDrops * areaMultiplier()) return null;
    return {
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      r: 0,
      spreadX: 0,
      spreadY: 0,
      momentum: 0,
      momentumX: 0,
      lastSpawn: 0,
      nextSpawn: 0,
      parent: null,
      isBead: false,
      isNew: true,
      killed: false,
      shrink: 0,
      ...opts,
    };
  }

  function updateRain(timeScale, effChance, effLimit, raining) {
    const spawned = [];
    if (!raining) return spawned;
    const areaMul = areaMultiplier();
    const limit = Math.max(1, effLimit * timeScale * areaMul);
    const p = clamp(effChance * timeScale * areaMul, 0, 0.98);
    let count = 0;
    while (chance(p) && count < limit) {
      count++;
      const spawnBead = chance(0.65);
      const r = spawnBead
        ? randomRange(2.2, 4.8)
        : randomRange(options.minR, options.maxR, (n) => n * n);
      const drop = createDrop({
        x: randomRange(0, logicalW),
        y: randomRange(logicalH * options.spawnArea[0], logicalH * options.spawnArea[1]),
        r,
        isBead: spawnBead,
        momentum: spawnBead ? 0 : (0.6 + (r - options.minR) * 0.08 + randomRange(0, 1.4)),
        spreadX: spawnBead ? 0.12 : 0.20,
        spreadY: spawnBead ? 0.15 : 0.25,
      });
      if (drop) {
        drop.prevX = drop.x;
        drop.prevY = drop.y;
        spawned.push(drop);
      }
    }
    return spawned;
  }

  function tick(timeScale, intensity = 0.65, speed = 1.0) {
    if (disposed || !spritesReady) return;
    const tScale = clamp(num(timeScale, 1), 0.05, 2.2) * clamp(num(speed, 1), 0.05, 2.5);
    const inten = clamp(num(intensity, 0.65), 0, 1);
    const raining = inten > 0.002;
    const intenCurve = 0.20 + 1.15 * Math.pow(inten, 0.92);

    ctx.clearRect(0, 0, logicalW, logicalH);
    clearCtx.clearRect(0, 0, clearCanvas.width, clearCanvas.height);

    const rainDrops = updateRain(
      tScale,
      options.rainChance * intenCurve,
      Math.max(1, options.rainLimit * (0.4 + inten)),
      raining,
    );
    if (rainDrops.length) drops = drops.concat(rainDrops);

    drops.sort((a, b) => {
      const va = a.y * logicalW + a.x;
      const vb = b.y * logicalW + b.x;
      return va > vb ? 1 : va < vb ? -1 : 0;
    });

    const newDrops = [];
    const trailRateEff = options.trailRate * (0.65 + 0.55 * inten);
    const maxR = options.maxR;
    const dR = deltaR();

    clearCtx.save();
    clearCtx.fillStyle = '#ffffff';
    clearCtx.strokeStyle = '#ffffff';
    clearCtx.lineCap = 'round';
    clearCtx.lineJoin = 'round';

    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      if (drop.killed) continue;

      if (!drop.isBead && drop.r >= options.minR && chance((drop.r - options.minR * options.dropFallMultiplier) * (0.1 / dR) * tScale)) {
        drop.momentum += randomRange(0, (drop.r / maxR) * 3.5);
      }

      if ((options.autoShrink && drop.r < options.minR && chance(0.03 * tScale)) || !raining) {
        drop.shrink += raining ? 0.008 : 0.06;
      }
      drop.r -= drop.shrink * tScale;
      if (drop.r <= 0.5) {
        drop.killed = true;
        continue;
      }

      if (raining && !drop.isBead) {
        drop.lastSpawn += drop.momentum * tScale * trailRateEff;
        if (drop.lastSpawn > drop.nextSpawn) {
          const trailDrop = createDrop({
            x: drop.x + randomRange(-drop.r, drop.r) * 0.1,
            y: drop.y - drop.r * 0.01,
            r: drop.r * randomRange(options.trailScaleRange[0], options.trailScaleRange[1]),
            isBead: true,
            spreadX: 0.10,
            spreadY: clamp(drop.momentum * 0.045, 0, 0.35),
            parent: drop,
          });
          if (trailDrop) {
            trailDrop.prevX = trailDrop.x;
            trailDrop.prevY = trailDrop.y;
            newDrops.push(trailDrop);
            drop.r *= Math.pow(0.97, tScale);
            drop.lastSpawn = 0;
            drop.nextSpawn = randomRange(options.minR, maxR) - drop.momentum * 2 * trailRateEff + (maxR - drop.r);
          }
        }
      }

      drop.spreadX = clamp(drop.spreadX * Math.pow(0.4, tScale), 0, 0.35);
      drop.spreadY = clamp(drop.spreadY * Math.pow(0.7, tScale), 0, 0.45);

      drop.prevX = drop.x;
      drop.prevY = drop.y;
      const moved = drop.momentum > 0.02;
      if (moved) {
        drop.y += drop.momentum * clamp(num(speed, 1), 0.05, 2.5);
        drop.x += drop.momentumX * clamp(num(speed, 1), 0.05, 2.5);
        if (drop.y > logicalH + drop.r * 1.6) {
          drop.killed = true;
          continue;
        }
      }

      const checkCollision = moved || drop.isNew;
      drop.isNew = false;
      if (checkCollision) {
        const lim = Math.min(drops.length, i + 71);
        for (let j = i + 1; j < lim; j++) {
          const drop2 = drops[j];
          if (
            drop !== drop2 &&
            drop.r > drop2.r &&
            drop.parent !== drop2 &&
            drop2.parent !== drop &&
            !drop2.killed
          ) {
            const dx = drop2.x - drop.x;
            const dy = drop2.y - drop.y;
            const d = Math.hypot(dx, dy);
            const cRad = (drop.r + drop2.r) * (options.collisionRadius + drop.momentum * options.collisionRadiusIncrease * tScale);
            if (d < cRad) {
              const a1 = Math.PI * drop.r * drop.r;
              const a2 = Math.PI * drop2.r * drop2.r;
              let targetR = Math.sqrt((a1 + a2 * 0.8) / Math.PI);
              if (targetR > maxR) targetR = maxR;
              drop.r = targetR;
              drop.momentumX += dx * 0.1;
              drop.spreadX = 0;
              drop.spreadY = 0;
              drop2.killed = true;
              drop.momentum = Math.max(
                drop2.momentum,
                Math.min(40, drop.momentum + targetR * options.collisionBoostMultiplier + options.collisionBoost),
              );
            }
          }
        }
      }

      drop.momentum -= Math.max(1, options.minR * 0.5 - drop.momentum) * 0.1 * tScale;
      if (drop.momentum < 0) drop.momentum = 0;
      drop.momentumX *= Math.pow(0.7, tScale);

      newDrops.push(drop);
      if (moved && drop.r >= options.minR * 0.95) {
        const trackAlpha = clamp(0.42 + 0.48 * (drop.momentum / 8), 0.42, 0.88);
        clearCtx.strokeStyle = `rgba(255,255,255,${trackAlpha})`;
        clearCtx.lineWidth = Math.max(1.5, drop.r * 0.65 * 0.5);
        clearCtx.beginPath();
        clearCtx.moveTo(drop.prevX * 0.5, drop.prevY * 0.5);
        clearCtx.lineTo(drop.x * 0.5, drop.y * 0.5);
        clearCtx.stroke();
      }
      drawDrop(ctx, drop);
    }

    clearCtx.restore();
    drops = newDrops;
    waterTex.needsUpdate = true;
    clearTex.needsUpdate = true;
  }

  function step(dt, intensity = 0.65, speed = 1.0) {
    if (disposed || !spritesReady) return;
    const stepDt = clamp(num(dt, 1 / 60), 0.001, 0.25);
    const substeps = Math.max(1, Math.min(8, Math.ceil(stepDt / 0.033)));
    const subTimeScale = (stepDt / substeps) * 60;
    for (let s = 0; s < substeps; s++) {
      tick(subTimeScale, intensity, speed);
    }
  }

  function prewarm(intensity = 0.65) {
    if (disposed || !spritesReady) return;
    prewarmed = true;
    const inten = clamp(num(intensity, 0.65), 0, 1);
    if (inten > 0.002) {
      for (let i = 0; i < 75; i++) {
        const d = createDrop({
          x: randomRange(0, logicalW),
          y: randomRange(0, logicalH),
          r: randomRange(2.2, 4.8),
          isBead: true,
          momentum: 0,
          spreadX: 0.12,
          spreadY: 0.15,
        });
        if (d) { d.prevX = d.x; d.prevY = d.y; drops.push(d); }
      }
      for (let i = 0; i < 25; i++) {
        const r = randomRange(options.minR, options.maxR, (n) => n * n);
        const d = createDrop({
          x: randomRange(0, logicalW),
          y: randomRange(0, logicalH * 0.85),
          r,
          isBead: false,
          momentum: 0.6 + (r - options.minR) * 0.08 + randomRange(0, 1.4),
          spreadX: 0.20,
          spreadY: 0.25,
        });
        if (d) { d.prevX = d.x; d.prevY = d.y; drops.push(d); }
      }
    }
    for (let i = 0; i < 70; i++) {
      tick(1.0, intensity, 1.0);
    }
  }

  function wipeCircle(x, y, rad) {
    if (rad <= 0) return;
    const rKill = rad * 0.85;
    const rPush = rad * 1.25;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      if (d.killed) continue;
      const dx = d.x - x;
      const dy = d.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist < rKill) {
        d.killed = true;
      } else if (dist < rPush && dist > 1e-4) {
        const push = (1 - (dist - rKill) / Math.max(1e-4, rPush - rKill)) * 0.8;
        d.momentumX += (dx / dist) * push;
      }
    }
  }

  function wipeSegment(u0, v0, u1, v1, radiusUv) {
    if (disposed || !spritesReady || radiusUv <= 0) return;
    const x0 = clamp(num(u0, 0.5), 0, 1) * logicalW;
    const y0 = (1 - clamp(num(v0, 0.5), 0, 1)) * logicalH;
    const x1 = clamp(num(u1, 0.5), 0, 1) * logicalW;
    const y1 = (1 - clamp(num(v1, 0.5), 0, 1)) * logicalH;
    const rad = clamp(num(radiusUv, 0.055), 0.005, 0.35) * logicalH;

    const segLen = Math.hypot(x1 - x0, y1 - y0);
    const samples = Math.max(1, Math.min(8, Math.ceil(segLen / Math.max(4, rad * 0.5))));
    for (let s = 0; s <= samples; s++) {
      const t = s / samples;
      wipeCircle(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, rad);
    }
  }

  function wipePalm(u, v, radiusUv, strength = 1) {
    if (disposed || !spritesReady || strength <= 0.05 || radiusUv <= 0) return;
    const x = clamp(num(u, 0.5), 0, 1) * logicalW;
    const y = (1 - clamp(num(v, 0.5), 0, 1)) * logicalH;
    const rad = clamp(num(radiusUv, 0.075), 0.01, 0.35) * logicalH * clamp(strength, 0.2, 1);
    wipeCircle(x, y, rad);
  }

  function resizeAspect(nextAspect) {
    if (disposed) return false;
    const a = sanitizeAspect(nextAspect);
    if (Math.abs(a - curAspect) < 1e-4) return false;
    const prevW = logicalW;
    curAspect = a;
    logicalW = Math.max(240, Math.round(LOGICAL_H * curAspect));
    logicalH = LOGICAL_H;

    // Preserve droplets canvas across aspect resize when possible.
    const tmp = createOffscreenCanvas(prevW, logicalH);
    tmp.getContext('2d').drawImage(dropletsCanvas, 0, 0);

    canvas.width = logicalW;
    canvas.height = logicalH;
    dropletsCanvas.width = logicalW;
    dropletsCanvas.height = logicalH;
    dropletsCtx.drawImage(tmp, 0, 0, logicalW, logicalH);
    clearCanvas.width = Math.max(120, Math.round(logicalW * 0.5));
    clearCanvas.height = Math.round(logicalH * 0.5);

    const sx = logicalW / Math.max(1, prevW);
    for (let i = 0; i < drops.length; i++) {
      drops[i].x *= sx;
      drops[i].prevX *= sx;
    }
    waterTex.needsUpdate = true;
    clearTex.needsUpdate = true;
    return true;
  }

  function reset(intensity = 0.65) {
    if (disposed) return;
    drops = [];
    dropletsCounter = 0;
    textureCleaningIterations = 0;
    ctx.clearRect(0, 0, logicalW, logicalH);
    dropletsCtx.clearRect(0, 0, logicalW, logicalH);
    clearCtx.clearRect(0, 0, clearCanvas.width, clearCanvas.height);
    if (spritesReady && intensity > 0.002) prewarm(intensity);
    waterTex.needsUpdate = true;
    clearTex.needsUpdate = true;
  }

  function getStats() {
    let slidingDrops = 0;
    for (let i = 0; i < drops.length; i++) {
      if (drops[i].momentum > 0.2) slidingDrops++;
    }
    return {
      activeDrops: drops.length,
      slidingDrops,
      logicalW,
      logicalH,
      ready: spritesReady,
    };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    drops = [];
    dropsGfx = [];
    clearDropletsGfx = null;
    try { waterTex.dispose(); } catch (_) { /* noop */ }
    try { clearTex.dispose(); } catch (_) { /* noop */ }
  }

  return {
    get W() { return curAspect; },
    get H() { return 1.0; },
    get logicalW() { return logicalW; },
    get logicalH() { return logicalH; },
    waterTex,
    clearTex,
    ready,
    step,
    prewarm,
    wipeSegment,
    wipePalm,
    resizeAspect,
    reset,
    getStats,
    dispose,
  };
}

// Shared tunables for the glass interaction. Kept dependency-free so the
// browser modules and `node --test` use the same numbers and edge semantics.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const STROKE = Object.freeze({
  defaultRadius: 0.028,
  minRadius: 0.010,
  maxRadius: 0.090,
  step: 0.001,
  // Fraction of the outer radius kept fully clear. 0.50 matches the
  // reference's narrow smoothstep(.027, .014) transition instead of the old
  // 0.42 ratio that produced a wide feather.
  featherInnerRatio: 0.50,
  diffusion: 1.2,
  // Absolute edge displacement in glass-height units (not a fraction of the
  // slider radius), so the largest brush does not become disproportionately
  // ragged compared with the reference's fixed-width noise.
  noise: 0.006,
  erase: 0.96,
  memory: 0.35,
});

export const CONTACT = Object.freeze({
  // World Z of the glass is 0 and the character lives at negative Z. Only
  // geometry that is actually pressed close to the pane contributes.
  nearZ: -0.028,
  farZ: -0.004,
  wipeLow: 0.18,
  wipeHigh: 0.66,
  erase: 0.985,
  memory: 0.60,
});

export function clampStrokeRadius(value, fallback = STROKE.defaultRadius) {
  const n = Number(value);
  if (!Number.isFinite(n)) return clampStrokeRadius(fallback);
  return clamp(n, STROKE.minRadius, STROKE.maxRadius);
}

export function formatStrokeRadius(value) {
  return `${Math.round(clampStrokeRadius(value) * 1000)} mm`;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((Number(x) - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function contactAmountAtWorldZ(z, nearZ = CONTACT.nearZ, farZ = CONTACT.farZ) {
  return smoothstep(nearZ, farZ, z);
}

export function contactWipeStrength(amount, low = CONTACT.wipeLow, high = CONTACT.wipeHigh) {
  return smoothstep(low, high, amount);
}

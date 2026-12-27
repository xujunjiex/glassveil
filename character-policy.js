// 角色互动策略的纯函数：表情轮换与短臂贴玻璃的安全目标。
// 放在无依赖模块里，方便浏览器和 `node --test` 共用同一套规则。

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((Number(x) - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

// 原 Feiyu 互动表情集合。surprise / surprised（震惊 / 星星眼相关）与 ❤️（爱心眼）保持手动/显式 API，
// 其它交互表情全部恢复到日常池里（relaxed 之前被误放进 reservedPool）。
export const INTERACTIVE_EXPRESSION_POOL = Object.freeze([
  'neutral', 'blink', 'happy', 'Taffy smiles', 'relaxed', 'dislike', 'daze', 'think',
]);

// 擦玻璃/按住时轮换的可视表情；不包含 surprise / surprised / ❤️，也不包含口型和视线形变。
export const WIPE_EXPRESSION_SEQUENCE = Object.freeze([
  'happy', 'Taffy smiles', 'relaxed', 'think', 'daze', 'dislike',
]);

export const WIPE_EXPRESSION_INTERVAL = 1.35;

export function wipeExpressionAt(elapsed, sequence = WIPE_EXPRESSION_SEQUENCE, interval = WIPE_EXPRESSION_INTERVAL) {
  const t = Number(elapsed);
  const safeT = Number.isFinite(t) && t > 0 ? t : 0;
  const len = sequence.length || 1;
  const i = Math.floor(safeT / Math.max(1e-6, Number(interval) || WIPE_EXPRESSION_INTERVAL)) % len;
  return sequence[i];
}

// 把鼠标目标约束成一只“短手够得着、且不扎进脸/头发”的贴玻璃目标：
//  - 手掌目标进入脸部高度后，左右各留 minClearX；该判断延伸到头顶以上，
//    避免手在头顶正中央时从头发里穿出来。
//  - 如果目标太高，短臂只能沿斜线伸向脸中央（旧版穿模根因），这里按玻璃平面 z
//    计算最高可达高度并截断，手宁可停在脸侧的可达高度，也不伸进头发。
export function guardArmTarget({
  targetX = 0,
  targetY = 0,
  bodyX = 0,
  sideSign = 1,
  shoulderX = 0,
  shoulderY = 0,
  shoulderZ = 0,
  maxReach = 0.19,
  armAmount = 1,
  glassZ = -0.015,
  minClearX = 0.135,
  baseClearX = 0.02,
  margin = 0.006,
  minRise = 0.02,
} = {}) {
  const sign = Number(sideSign) < 0 ? -1 : 1;
  const amt = clamp(Number(armAmount) || 0, 0, 1);
  const shield = smoothstep(0.46, 0.56, Number(targetY) + 0.035);
  const clearX = baseClearX + (minClearX - baseClearX) * shield * smoothstep(0.05, 0.65, amt);

  let x = Number(targetX) || 0;
  const relX = (x - bodyX) * sign;
  if (relX < clearX) x = bodyX + sign * clearX;

  let y = Number(targetY) || 0;
  const reach = Math.max(0, Number(maxReach) || 0);
  const dx = x - shoulderX;
  const dz = glassZ - shoulderZ;
  const budget = reach * reach - dx * dx - dz * dz;
  if (budget > 0) {
    const reachY = shoulderY + Math.max(minRise, Math.sqrt(budget) - margin);
    if (y > reachY) y = reachY;
  }

  return { x, y, shield, clearX };
}

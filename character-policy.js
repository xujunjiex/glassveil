// 角色互动策略的纯函数：表情轮换与短臂贴玻璃的安全目标。
// 放在无依赖模块里，方便浏览器和 `node --test` 共用同一套规则。

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((Number(x) - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

// 原 Feiyu 互动表情集合。surprise / surprised（震惊 / 星星眼相关）与 ❤️（爱心眼）保持手动/显式 API；
// think / daze / dislike 仍用于待机与戳头，但不参与擦玻璃轮换（见 WIPE_EXPRESSION_SEQUENCE）。
export const INTERACTIVE_EXPRESSION_POOL = Object.freeze([
  'neutral', 'blink', 'happy', 'Taffy smiles', 'relaxed', 'dislike', 'daze', 'think',
]);

// 擦玻璃 / 按住时只轮换三种轻松表情，避免思考、发呆、嫌弃打断擦窗；
// 也不包含 surprise / surprised / ❤️，以及口型和视线形变。
export const WIPE_EXPRESSION_SEQUENCE = Object.freeze([
  'happy', 'Taffy smiles', 'relaxed',
]);

export const WIPE_EXPRESSION_INTERVAL = 1.35;

export function wipeExpressionAt(elapsed, sequence = WIPE_EXPRESSION_SEQUENCE, interval = WIPE_EXPRESSION_INTERVAL) {
  const t = Number(elapsed);
  const safeT = Number.isFinite(t) && t > 0 ? t : 0;
  const len = sequence.length || 1;
  const i = Math.floor(safeT / Math.max(1e-6, Number(interval) || WIPE_EXPRESSION_INTERVAL)) % len;
  return sequence[i];
}

// 脸部高度 / 头顶上方需要让开的横向空隙；armAmount 让抬手过程中的空隙渐入。
export function armFaceClearance({
  targetY = 0,
  armAmount = 1,
  minClearX = 0.135,
  baseClearX = 0.02,
} = {}) {
  const shield = smoothstep(0.46, 0.56, Number(targetY) + 0.035);
  const amt = clamp(Number(armAmount) || 0, 0, 1);
  return {
    shield,
    clearX: baseClearX + (minClearX - baseClearX) * shield * smoothstep(0.05, 0.65, amt),
  };
}

// 把鼠标目标约束成一只“短手够得着、且不扎进脸/头发”的贴玻璃目标：
//  - 手掌目标进入脸部高度后，左右各留 minClearX；该判断延伸到头顶以上，
//    避免手在头顶正中央时从头发里穿出来。
//  - 按玻璃平面 z 和手臂真实长度计算最高可达高度；即使身体暂时还没靠近、
//    budget <= 0，也让可达高度保持在地板（而不是让旧目标突然弹到高处再掉下来）。
//    这样身体从站立到贴窗的过程里手掌高度是连续变化的，不会上下瞬移。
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
  const { shield, clearX } = armFaceClearance({ targetY, armAmount, minClearX, baseClearX });

  let x = Number(targetX) || 0;
  const relX = (x - bodyX) * sign;
  if (relX < clearX) x = bodyX + sign * clearX;

  let y = Number(targetY) || 0;
  const reach = Math.max(0, Number(maxReach) || 0);
  const dx = x - shoulderX;
  const dz = glassZ - shoulderZ;
  const budget = reach * reach - dx * dx - dz * dz;
  const reachY = shoulderY + Math.max(minRise, Math.sqrt(Math.max(0, budget)) - margin);
  if (y > reachY) y = reachY;

  return { x, y, shield, clearX };
}

// 手臂先够，身体只做“最小横向补位”：
//  - 当前手部目标已在手臂可达圆内：assist=false，身体目标保持原位（不跟着鼠标跑）。
//  - 只有横向超出可达圆时，才给一个刚好把目标拉回圆内的身体 X 目标。
//  - 目标高度已经超过手臂能到的最高点时，横向移动身体也无法够到，
//    返回 blocked='vertical'，不驱动身体（避免顶部无效拖动）。
// bodyX 是当前身体世界 X；返回的 x 是建议身体目标。
export function armReachAssistTarget({
  bodyX = 0,
  targetX = 0,
  targetY = 0,
  rawTargetY = targetY,
  shoulderX = 0,
  shoulderY = 0,
  shoulderZ = 0,
  glassZ = -0.015,
  maxReach = 0.19,
  maxAbsX = 0.34,
  margin = 0.002,
  deadband = 0.02,
} = {}) {
  const dz = glassZ - shoulderZ;
  const span2 = maxReach * maxReach - dz * dz;
  if (span2 <= 0) return { x: bodyX, assist: false, reachable: false, blocked: 'depth' };

  const maxY = shoulderY + Math.sqrt(span2);
  if (Number(rawTargetY) > maxY + margin) {
    return { x: bodyX, assist: false, reachable: false, blocked: 'vertical' };
  }

  const dy = targetY - shoulderY;
  const h2 = span2 - dy * dy;
  if (h2 <= 0) return { x: bodyX, assist: false, reachable: false, blocked: 'vertical' };
  const hMax = Math.max(0, Math.sqrt(h2) - margin);
  const dx = targetX - shoulderX;
  // 留一点“手臂伸展余量”：只差一两厘米就不值得让身体滑过去。
  if (Math.abs(dx) <= hMax + deadband) {
    return { x: bodyX, assist: false, reachable: true, blocked: null };
  }

  const shift = Math.sign(dx) * (Math.abs(dx) - hMax);
  const x = clamp(bodyX + shift, -maxAbsX, maxAbsX);
  return { x, assist: Math.abs(x - bodyX) > 1e-9, reachable: false, blocked: null };
}

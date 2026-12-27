import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERACTIVE_EXPRESSION_POOL,
  WIPE_EXPRESSION_SEQUENCE,
  WIPE_EXPRESSION_INTERVAL,
  wipeExpressionAt,
  guardArmTarget,
} from '../character-policy.js';
import * as policy from '../character-policy.js';

test('the interactive pool restores relaxed but keeps surprise and heart manual-only', () => {
  assert.ok(INTERACTIVE_EXPRESSION_POOL.includes('relaxed'));
  assert.ok(!INTERACTIVE_EXPRESSION_POOL.includes('surprise'));
  assert.ok(!INTERACTIVE_EXPRESSION_POOL.includes('❤️'));
  for (const name of ['neutral', 'blink', 'happy', 'Taffy smiles', 'dislike', 'daze', 'think']) {
    assert.ok(INTERACTIVE_EXPRESSION_POOL.includes(name), name + ' should remain available');
  }
});

test('wiping uses only happy, Taffy smiles, and relaxed', () => {
  assert.deepEqual(WIPE_EXPRESSION_SEQUENCE, ['happy', 'Taffy smiles', 'relaxed']);
  for (const name of ['think', 'daze', 'dislike', 'surprise', 'surprised', '❤️']) {
    assert.ok(!WIPE_EXPRESSION_SEQUENCE.includes(name), name + ' must not be in the wipe rotation');
  }
  // Idle/poke expressions stay available outside wiping.
  for (const name of ['think', 'daze', 'dislike']) {
    assert.ok(INTERACTIVE_EXPRESSION_POOL.includes(name), name + ' should remain an idle/poke expression');
  }
  const seen = new Set();
  for (let t = 0; t < WIPE_EXPRESSION_INTERVAL * WIPE_EXPRESSION_SEQUENCE.length; t += 0.1) {
    seen.add(wipeExpressionAt(t));
  }
  assert.deepEqual([...seen].sort(), [...WIPE_EXPRESSION_SEQUENCE].sort());
});

test('wipe expression timing starts at happy and advances through the sequence', () => {
  assert.equal(wipeExpressionAt(0), 'happy');
  assert.equal(wipeExpressionAt(0.5), 'happy');
  assert.equal(wipeExpressionAt(WIPE_EXPRESSION_INTERVAL), 'Taffy smiles');
  assert.equal(wipeExpressionAt(WIPE_EXPRESSION_INTERVAL * 2 + 0.01), 'relaxed');
  assert.equal(wipeExpressionAt(WIPE_EXPRESSION_INTERVAL * 3), 'happy');
  assert.equal(wipeExpressionAt(-4), 'happy');
  assert.equal(wipeExpressionAt('not-a-number'), 'happy');
});

test('top-of-glass target is pushed to the side and capped at a reachable glass height', () => {
  const arm = {
    targetX: 0.02, targetY: 0.89,
    bodyX: 0, sideSign: 1,
    shoulderX: 0.079, shoulderY: 0.56, shoulderZ: -0.172,
    maxReach: 0.191, armAmount: 1, glassZ: -0.015,
  };
  const out = guardArmTarget(arm);
  assert.ok(out.x >= 0.135, 'top-center hand must stay off the face');
  assert.ok(out.y < 0.70, 'top-center aim must be capped to a reachable height');
  const dx = out.x - arm.shoulderX;
  const dy = out.y - arm.shoulderY;
  const dz = arm.glassZ - arm.shoulderZ;
  assert.ok(Math.sqrt(dx * dx + dy * dy + dz * dz) <= arm.maxReach + 1e-9, 'guarded target should remain reachable');
  assert.ok(out.shield > 0.99, 'the face guard must still be active above the face band');
});

test('the arm guard is mirrored for the other hand', () => {
  const arm = {
    targetX: -0.02, targetY: 0.89,
    bodyX: 0, sideSign: -1,
    shoulderX: -0.079, shoulderY: 0.56, shoulderZ: -0.172,
    maxReach: 0.191, armAmount: 1, glassZ: -0.015,
  };
  const out = guardArmTarget(arm);
  assert.ok(out.x <= -0.135);
  assert.ok(out.y < 0.70);
});

test('low reachable targets are not pulled up or down by the guard', () => {
  const out = guardArmTarget({
    targetX: 0.16, targetY: 0.58,
    bodyX: 0, sideSign: 1,
    shoulderX: 0.079, shoulderY: 0.56, shoulderZ: -0.172,
    maxReach: 0.191, armAmount: 1, glassZ: -0.015,
  });
  assert.ok(Math.abs(out.x - 0.16) < 1e-9);
  assert.ok(Math.abs(out.y - 0.58) < 1e-9);
});

test('the arm ceiling is active even while the body is still far from the glass', () => {
  const out = guardArmTarget({
    targetX: 0.135, targetY: 0.89,
    bodyX: 0, sideSign: 1,
    shoulderX: 0.079, shoulderY: 0.56, shoulderZ: -0.328,
    maxReach: 0.191, armAmount: 1, glassZ: -0.015,
  });
  assert.ok(out.y <= 0.58 + 1e-9, 'unreachable body must not release the top target');
});

test('the top target rises continuously as the body approaches the glass', () => {
  let prev = null;
  let maxStep = 0;
  for (let i = 0; i <= 240; i++) {
    const shoulderZ = -0.34 + (i / 240) * 0.17;
    const out = guardArmTarget({
      targetX: 0.135, targetY: 0.89,
      bodyX: 0, sideSign: 1,
      shoulderX: 0.079, shoulderY: 0.56, shoulderZ,
      maxReach: 0.191, armAmount: 1, glassZ: -0.015,
    });
    if (prev !== null) maxStep = Math.max(maxStep, Math.abs(out.y - prev));
    prev = out.y;
  }
  assert.ok(maxStep < 0.01, `y target jumps by ${maxStep.toFixed(3)} m between close body positions`);
});

test('the followed body range moves with the pointer but leaves room for the face', () => {
  const reach = policy.bodyReachTargetX;
  assert.equal(typeof reach, 'function', 'bodyReachTargetX must exist');
  assert.ok(Math.abs(reach({ pointerX: -0.30, clearanceX: 0.135, engage: 1, halfWidth: 0.5425 }) + 0.165) < 1e-6);
  assert.ok(Math.abs(reach({ pointerX: 0.05, clearanceX: 0.135, engage: 1, halfWidth: 0.5425 })) < 1e-6);
  const far = reach({ pointerX: -0.54, clearanceX: 0.135, engage: 1, halfWidth: 0.5425 });
  assert.ok(far >= -0.3425 - 1e-6 && far <= 0.3425 + 1e-6);
});

test('body height follows the pointer only within the visible safe range', () => {
  const followY = policy.bodyReachTargetY;
  assert.equal(typeof followY, 'function', 'bodyReachTargetY must exist');
  const high = followY({ pointerY: 0.90, centerY: 0.65, engage: 1, gain: 0.30 });
  const low = followY({ pointerY: 0.30, centerY: 0.65, engage: 1, gain: 0.30 });
  assert.ok(high > 0.01 && high <= 0.022 + 1e-9, 'top pointer should lift the body a little but never crop the head');
  assert.ok(low < -0.01 && low >= -0.055 - 1e-9, 'low pointer should lower the body a little');
  assert.equal(followY({ pointerY: 0.90, centerY: 0.65, engage: 0 }), 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERACTIVE_EXPRESSION_POOL,
  WIPE_EXPRESSION_SEQUENCE,
  WIPE_EXPRESSION_INTERVAL,
  wipeExpressionAt,
  guardArmTarget,
} from '../character-policy.js';

test('the interactive pool restores relaxed but keeps surprise and heart manual-only', () => {
  assert.ok(INTERACTIVE_EXPRESSION_POOL.includes('relaxed'));
  assert.ok(!INTERACTIVE_EXPRESSION_POOL.includes('surprise'));
  assert.ok(!INTERACTIVE_EXPRESSION_POOL.includes('❤️'));
  for (const name of ['neutral', 'blink', 'happy', 'Taffy smiles', 'dislike', 'daze', 'think']) {
    assert.ok(INTERACTIVE_EXPRESSION_POOL.includes(name), name + ' should remain available');
  }
});

test('wiping visits every restored interactive expression and never surprise or heart', () => {
  assert.deepEqual(WIPE_EXPRESSION_SEQUENCE, ['happy', 'Taffy smiles', 'relaxed', 'think', 'daze', 'dislike']);
  assert.ok(!WIPE_EXPRESSION_SEQUENCE.includes('surprise'));
  assert.ok(!WIPE_EXPRESSION_SEQUENCE.includes('surprised'));
  assert.ok(!WIPE_EXPRESSION_SEQUENCE.includes('❤️'));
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
  assert.equal(wipeExpressionAt(WIPE_EXPRESSION_INTERVAL * 6), 'happy');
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

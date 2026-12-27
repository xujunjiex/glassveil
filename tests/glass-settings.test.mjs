import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STROKE,
  CONTACT,
  clampStrokeRadius,
  formatStrokeRadius,
  contactAmountAtWorldZ,
  contactWipeStrength,
} from '../glass-settings.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('mouse stroke radius is clamped to the UI range', () => {
  assert.equal(clampStrokeRadius(0.0001), STROKE.minRadius);
  assert.equal(clampStrokeRadius(9), STROKE.maxRadius);
  assert.equal(clampStrokeRadius('0.041'), 0.041);
  assert.equal(clampStrokeRadius('not-a-number'), STROKE.defaultRadius);
  assert.equal(clampStrokeRadius(undefined), STROKE.defaultRadius);
});

test('mouse stroke radius is formatted as millimetres', () => {
  assert.equal(formatStrokeRadius(STROKE.defaultRadius), '28 mm');
  assert.equal(formatStrokeRadius(0.05), '50 mm');
  assert.equal(formatStrokeRadius(0.0124), '12 mm');
});

test('stroke settings keep the narrower reference-style edge', () => {
  assert.ok(STROKE.defaultRadius <= 0.03, 'default should be close to the original 0.029 radius');
  assert.ok(STROKE.minRadius < STROKE.defaultRadius);
  assert.ok(STROKE.maxRadius > STROKE.defaultRadius * 2);
  assert.ok(STROKE.featherInnerRatio >= 0.45, 'inner feather ratio should be tighter than 0.42');
  assert.ok(STROKE.diffusion <= 2, 'fog diffusion should be much slower than 4.5/s');
  assert.ok(STROKE.memory <= 0.5, 'mouse wipe should not leave as long a print memory as skin contact');
});

test('contact mask is driven by visible geometry near the glass plane', () => {
  assert.equal(contactAmountAtWorldZ(CONTACT.nearZ - 0.2), 0);
  assert.equal(contactAmountAtWorldZ(CONTACT.nearZ), 0);
  assert.ok(Math.abs(contactAmountAtWorldZ((CONTACT.nearZ + CONTACT.farZ) / 2) - 0.5) < 1e-6);
  assert.equal(contactAmountAtWorldZ(CONTACT.farZ), 1);
  assert.equal(contactAmountAtWorldZ(0.5), 1);
});

test('contact wipe strength ramps to a full erase before the mask saturates', () => {
  assert.equal(contactWipeStrength(0), 0);
  assert.equal(contactWipeStrength(CONTACT.wipeHigh), 1);
  assert.equal(contactWipeStrength(1), 1);
  assert.ok(contactWipeStrength(CONTACT.wipeLow) < 0.01);
  assert.ok(contactWipeStrength((CONTACT.wipeLow + CONTACT.wipeHigh) / 2) > 0.4);
  assert.ok(contactWipeStrength(CONTACT.wipeHigh) > contactWipeStrength(CONTACT.wipeLow + 0.05));
});

test('the shipped config exposes the new mouse stroke slider value', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'stage-config.json'), 'utf8'));
  assert.equal(cfg.glass.strokeRadius, STROKE.defaultRadius);
  assert.ok(cfg.glass.strokeRadius >= STROKE.minRadius && cfg.glass.strokeRadius <= STROKE.maxRadius);
});

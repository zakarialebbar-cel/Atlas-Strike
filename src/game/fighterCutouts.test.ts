import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeChromaGreenKey,
  computeCutoutPoseTransform,
  detectSpriteFrameColumns,
  FIGHTER_CUTOUT_SPECS,
  hasFighterCutout,
} from './fighterCutouts.ts';

test('all 10 fighters map to their exact uploaded 6-frame WebP sprite sheets', () => {
  const expectedIds = [
    'zahra',
    'riyad',
    'malak',
    'zineb',
    'simo',
    'hamada',
    'rania',
    'zakaria',
    'mehdi',
    'badr',
  ];
  for (const id of expectedIds) {
    assert.equal(hasFighterCutout(id), true, `missing sheet for ${id}`);
    assert.equal(FIGHTER_CUTOUT_SPECS[id].frames, 6);
    assert.match(FIGHTER_CUTOUT_SPECS[id].url, /^\/assets\/aistudio\/.+\.webp$/);
  }
  // DrZack and Jaouhara keep their dedicated multi-action sprite sheets
  assert.equal(hasFighterCutout('drzack'), false);
  assert.equal(hasFighterCutout('jaouhara'), false);
});

test('computeChromaGreenKey keys pure green transparently while keeping character colors', () => {
  const pureGreen = computeChromaGreenKey(0, 255, 0);
  assert.equal(pureGreen.alpha, 0);

  const skin = computeChromaGreenKey(224, 172, 132);
  assert.equal(skin.alpha, 255);

  const blondeStreak = computeChromaGreenKey(245, 224, 92);
  assert.equal(blondeStreak.alpha, 255);

  const blackOutline = computeChromaGreenKey(18, 20, 22);
  assert.equal(blackOutline.alpha, 255);

  const softEdge = computeChromaGreenKey(60, 100, 60);
  assert.ok(softEdge.alpha > 0 && softEdge.alpha < 255);
  assert.ok(softEdge.g <= 66);
});

test('detectSpriteFrameColumns splits 6 characters separated by vertical green gaps', () => {
  const w = 120;
  const h = 10;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < 6; i++) {
    const xStart = i * 20 + 2;
    const xEnd = i * 20 + 11;
    for (let x = xStart; x <= xEnd; x++) {
      for (let y = 1; y < 8; y++) {
        data[(y * w + x) * 4 + 3] = 255;
      }
    }
  }
  const cols = detectSpriteFrameColumns(data, w, h, 6);
  assert.equal(cols.length, 6);
  assert.equal(cols[0].startX, 2);
  assert.equal(cols[0].endX, 11);
  assert.equal(cols[5].startX, 102);
  assert.equal(cols[5].endX, 111);
});

test('computeCutoutPoseTransform steps through punch frames and handles idle/block/hit/KO', () => {
  const idle = computeCutoutPoseTransform(
    { state: 'idle', activeMove: null, moveTimer: 0, hitFlashTimer: 0, vy: 0 },
    0.5
  );
  assert.equal(idle.frameIndex, 0);

  const punchPeak = computeCutoutPoseTransform(
    { state: 'attack', activeMove: 'light', moveTimer: 0.16, hitFlashTimer: 0, vy: 0 },
    0.5
  );
  assert.equal(punchPeak.frameIndex, 3);
  assert.ok(punchPeak.offsetX > 0);

  const specialRelease = computeCutoutPoseTransform(
    { state: 'attack', activeMove: 'special1', moveTimer: 0.25, hitFlashTimer: 0, vy: 0 },
    0.5
  );
  assert.equal(specialRelease.frameIndex, 3);

  const block = computeCutoutPoseTransform(
    { state: 'block', activeMove: null, moveTimer: 0, hitFlashTimer: 0, vy: 0 },
    0
  );
  assert.equal(block.frameIndex, 0);
  assert.ok(block.tintCss !== null);

  const ko = computeCutoutPoseTransform(
    { state: 'ko', activeMove: null, moveTimer: 0, hitFlashTimer: 0, vy: 0 },
    0
  );
  assert.ok(ko.rotationRad < -1.2);
});

test('computeCutoutPoseTransform handles athletic kick arc, optional kick/special sheets, and intro stance', () => {
  const fallbackKick = computeCutoutPoseTransform(
    { state: 'attack', activeMove: 'heavy', moveTimer: 0.24, hitFlashTimer: 0, vy: 0 },
    0.5
  );
  assert.equal(fallbackKick.sheetAction, 'punch');
  assert.equal(fallbackKick.frameIndex, 3);
  assert.ok(fallbackKick.offsetX > 20, 'heavy kick should lunge strongly forward');
  assert.ok(fallbackKick.offsetY < -10, 'heavy kick should lift cleanly off the ground');
  assert.ok(fallbackKick.rotationRad > 0.15, 'heavy kick should tilt kinetically forward');

  const sheetKick = computeCutoutPoseTransform(
    { state: 'attack', activeMove: 'heavy', moveTimer: 0.24, hitFlashTimer: 0, vy: 0 },
    0.5,
    { hasKickSheet: true }
  );
  assert.equal(sheetKick.sheetAction, 'kick');
  assert.equal(sheetKick.rotationRad, 0);

  const sheetSpecial = computeCutoutPoseTransform(
    { state: 'attack', activeMove: 'special1', moveTimer: 0.25, hitFlashTimer: 0, vy: 0 },
    0.5,
    { hasSpecialSheet: true }
  );
  assert.equal(sheetSpecial.sheetAction, 'special');
  assert.equal(sheetSpecial.frameIndex, 3);

  const introCharge = computeCutoutPoseTransform(
    { state: 'idle', activeMove: null, moveTimer: 0, hitFlashTimer: 0, vy: 0 },
    0.4,
    { isIntro: true, introProgress: 0.5 }
  );
  assert.equal(introCharge.frameIndex, 1);
  assert.ok(introCharge.offsetY < 0, 'intro stance should lift subtly during power charge');

  const introReady = computeCutoutPoseTransform(
    { state: 'idle', activeMove: null, moveTimer: 0, hitFlashTimer: 0, vy: 0 },
    1.1,
    { isIntro: true, introProgress: 0.95 }
  );
  assert.equal(introReady.frameIndex, 0);
});

test('detectSpriteFrameColumns handles narrow 2px gaps between adjacent frames', () => {
  const w = 132;
  const h = 10;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < 6; i++) {
    const xStart = i * 22 + 1;
    const xEnd = xStart + 19; // only 2px transparent gap between frames
    for (let x = xStart; x <= xEnd; x++) {
      for (let y = 1; y < 8; y++) {
        data[(y * w + x) * 4 + 3] = 255;
      }
    }
  }
  const cols = detectSpriteFrameColumns(data, w, h, 6);
  assert.equal(cols.length, 6);
  assert.equal(cols[0].startX, 1);
  assert.equal(cols[5].endX, 130);
});


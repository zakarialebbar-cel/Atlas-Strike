import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMagentaKeyAlpha,
  DRZACK_SPRITE_SPECS,
  getDrZackFrameIndex,
  getDrZackFrameWidth,
  getDrZackScale,
  selectDrZackAnimState,
} from './drzackSprites';

test('DrZack sprite specs match exact dimensions, frame counts, fps, and hit/fire frames', () => {
  assert.equal(DRZACK_SPRITE_SPECS.idle.frames, 16);
  assert.equal(DRZACK_SPRITE_SPECS.idle.fps, 5);
  assert.equal(DRZACK_SPRITE_SPECS.idle.loop, true);
  assert.equal(DRZACK_SPRITE_SPECS.idle.origWidth, 5088);
  assert.equal(DRZACK_SPRITE_SPECS.idle.origHeight, 471);

  assert.equal(DRZACK_SPRITE_SPECS.punch.frames, 12);
  assert.equal(DRZACK_SPRITE_SPECS.punch.fps, 24);
  assert.equal(DRZACK_SPRITE_SPECS.punch.loop, false);
  assert.deepEqual(DRZACK_SPRITE_SPECS.punch.hitFrames, [4, 6]);
  assert.equal(DRZACK_SPRITE_SPECS.punch.origWidth, 5136);
  assert.equal(DRZACK_SPRITE_SPECS.punch.origHeight, 439);

  assert.equal(DRZACK_SPRITE_SPECS.kick.frames, 14);
  assert.equal(DRZACK_SPRITE_SPECS.kick.fps, 20);
  assert.equal(DRZACK_SPRITE_SPECS.kick.loop, false);
  assert.deepEqual(DRZACK_SPRITE_SPECS.kick.hitFrames, [5, 7]);
  assert.equal(DRZACK_SPRITE_SPECS.kick.origWidth, 7000);
  assert.equal(DRZACK_SPRITE_SPECS.kick.origHeight, 457);

  assert.equal(DRZACK_SPRITE_SPECS.hado.frames, 16);
  assert.equal(DRZACK_SPRITE_SPECS.hado.fps, 14);
  assert.equal(DRZACK_SPRITE_SPECS.hado.loop, false);
  assert.equal(DRZACK_SPRITE_SPECS.hado.fireFrame, 5);
  assert.equal(DRZACK_SPRITE_SPECS.hado.origWidth, 9344);
  assert.equal(DRZACK_SPRITE_SPECS.hado.origHeight, 450);
});

test('getDrZackFrameIndex loops idle and clamps non-looping attacks', () => {
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.idle, 0), 0);
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.idle, 1.0), 5);
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.idle, 3.2), 0); // 16 / 5 = 3.2s loops to 0

  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.punch, 4 / 24), 4);
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.punch, 6 / 24), 6);
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.punch, 2.0), 11);

  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.kick, 5 / 20), 5);
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.kick, 7 / 20), 7);
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.kick, 2.0), 13);

  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.hado, 5 / 14), 5);
  assert.equal(getDrZackFrameIndex(DRZACK_SPRITE_SPECS.hado, 5.0), 15);
});

test('getDrZackFrameWidth and getDrZackScale compute exact ratios and resize correction', () => {
  assert.equal(getDrZackFrameWidth(5088, 16), 318);
  assert.equal(getDrZackFrameWidth(5136, 12), 428);
  assert.equal(getDrZackFrameWidth(7000, 14), 500);
  assert.equal(getDrZackFrameWidth(9344, 16), 584);

  const baseScale = getDrZackScale(348, 450, 450);
  assert.ok(Math.abs(baseScale - 348 / 460) < 1e-9);

  // If image was resized to half height, scale doubles to compensate
  const resizedScale = getDrZackScale(348, 450, 225);
  assert.ok(Math.abs(resizedScale - baseScale * 2) < 1e-9);
});

test('computeMagentaKeyAlpha keys magenta transparently with soft edges and keeps lab coat/pants', () => {
  assert.equal(computeMagentaKeyAlpha(255, 0, 255, 255), 0);
  assert.equal(computeMagentaKeyAlpha(190, 50, 200, 255), 0);
  // Soft fringe pixel is partially transparent
  const fringe = computeMagentaKeyAlpha(170, 100, 175, 255);
  assert.ok(fringe > 0 && fringe < 255, `Expected soft alpha in (0,255), got ${fringe}`);
  // White lab coat stays fully opaque
  assert.equal(computeMagentaKeyAlpha(248, 250, 252, 255), 255);
  // Dark pants stay fully opaque
  assert.equal(computeMagentaKeyAlpha(20, 24, 32, 255), 255);
  // Skin tone stays fully opaque
  assert.equal(computeMagentaKeyAlpha(223, 164, 125, 255), 255);
  // Already transparent stays 0
  assert.equal(computeMagentaKeyAlpha(255, 255, 255, 0), 0);
});

test('selectDrZackAnimState picks attack sheets and returns to idle after attacks', () => {
  assert.deepEqual(
    selectDrZackAnimState({ state: 'idle', activeMove: null, moveTimer: 0 }, 1.2),
    { key: 'idle', elapsed: 1.2 }
  );
  assert.deepEqual(
    selectDrZackAnimState({ state: 'attack', activeMove: 'light', moveTimer: 4 / 24 }, 2.0),
    { key: 'punch', elapsed: 4 / 24 }
  );
  assert.deepEqual(
    selectDrZackAnimState({ state: 'attack', activeMove: 'heavy', moveTimer: 5 / 20 }, 2.0),
    { key: 'kick', elapsed: 5 / 20 }
  );
  assert.deepEqual(
    selectDrZackAnimState({ state: 'attack', activeMove: 'special1', moveTimer: 5 / 14 }, 2.0),
    { key: 'hado', elapsed: 5 / 14 }
  );
  // Once moveTimer passes total clip duration, returns to idle automatically
  assert.deepEqual(
    selectDrZackAnimState({ state: 'attack', activeMove: 'light', moveTimer: 12 / 24 + 0.01 }, 3.4),
    { key: 'idle', elapsed: 3.4 }
  );
  assert.deepEqual(
    selectDrZackAnimState({ state: 'block', activeMove: null, moveTimer: 0 }, 1.2),
    { key: 'idle', elapsed: 0 }
  );
  assert.deepEqual(
    selectDrZackAnimState({ state: 'hitstun', activeMove: null, moveTimer: 0 }, 1.2),
    { key: 'idle', elapsed: 0 }
  );
  assert.deepEqual(
    selectDrZackAnimState({ state: 'ko', activeMove: null, moveTimer: 0 }, 1.2),
    { key: 'idle', elapsed: 0 }
  );
});

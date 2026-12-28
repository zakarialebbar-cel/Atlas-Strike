import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getJaouharaFrameIndex,
  getJaouharaFrameWidth,
  getJaouharaScale,
  JAOUHARA_FIREBALL_ORIG_HEIGHT,
  JAOUHARA_SPRITE_BASE_HEIGHT,
  JAOUHARA_SPRITE_SPECS,
  selectJaouharaAnimState,
} from './jaouharaSprites';

test('Jaouhara sprite specs match exact frame counts, fps, heights, and hit/fire frames', () => {
  assert.equal(JAOUHARA_SPRITE_BASE_HEIGHT, 308);
  assert.equal(JAOUHARA_FIREBALL_ORIG_HEIGHT, 178);

  assert.equal(JAOUHARA_SPRITE_SPECS.idle.frames, 6);
  assert.equal(JAOUHARA_SPRITE_SPECS.idle.fps, 8);
  assert.equal(JAOUHARA_SPRITE_SPECS.idle.loop, true);
  assert.equal(JAOUHARA_SPRITE_SPECS.idle.origHeight, 314);

  assert.equal(JAOUHARA_SPRITE_SPECS.walk.frames, 10);
  assert.equal(JAOUHARA_SPRITE_SPECS.walk.fps, 8);
  assert.equal(JAOUHARA_SPRITE_SPECS.walk.loop, true);
  assert.equal(JAOUHARA_SPRITE_SPECS.walk.origHeight, 347);

  assert.equal(JAOUHARA_SPRITE_SPECS.punch.frames, 6);
  assert.equal(JAOUHARA_SPRITE_SPECS.punch.fps, 18);
  assert.equal(JAOUHARA_SPRITE_SPECS.punch.loop, false);
  assert.equal(JAOUHARA_SPRITE_SPECS.punch.origHeight, 312);
  assert.deepEqual(JAOUHARA_SPRITE_SPECS.punch.hitFrames, [3, 3]);

  assert.equal(JAOUHARA_SPRITE_SPECS.kick.frames, 7);
  assert.equal(JAOUHARA_SPRITE_SPECS.kick.fps, 16);
  assert.equal(JAOUHARA_SPRITE_SPECS.kick.loop, false);
  assert.equal(JAOUHARA_SPRITE_SPECS.kick.origHeight, 311);
  assert.deepEqual(JAOUHARA_SPRITE_SPECS.kick.hitFrames, [2, 4]);

  assert.equal(JAOUHARA_SPRITE_SPECS.hado.frames, 5);
  assert.equal(JAOUHARA_SPRITE_SPECS.hado.fps, 10);
  assert.equal(JAOUHARA_SPRITE_SPECS.hado.loop, false);
  assert.equal(JAOUHARA_SPRITE_SPECS.hado.origHeight, 296);
  assert.equal(JAOUHARA_SPRITE_SPECS.hado.fireFrame, 3);
});

test('getJaouharaFrameIndex loops idle/walk (forward & reverse) and clamps non-looping attacks', () => {
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.idle, 0), 0);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.idle, 3 / 8), 3);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.idle, 6 / 8), 0);

  // Walk forward vs reverse
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.walk, 0, false), 0);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.walk, 2 / 8, false), 2);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.walk, 0, true), 9);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.walk, 2 / 8, true), 7);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.walk, 10 / 8, true), 9);

  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.punch, 3 / 18), 3);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.punch, 2.0), 5);

  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.kick, 2 / 16), 2);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.kick, 4 / 16), 4);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.kick, 2.0), 6);

  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.hado, 3 / 10), 3);
  assert.equal(getJaouharaFrameIndex(JAOUHARA_SPRITE_SPECS.hado, 2.0), 4);
});

test('getJaouharaFrameWidth and getJaouharaScale correct resized punch sheet accurately', () => {
  assert.equal(getJaouharaFrameWidth(1128, 6), 188);
  assert.equal(getJaouharaFrameWidth(2760, 10), 276);
  assert.equal(getJaouharaFrameWidth(2862, 6), 477);
  assert.equal(getJaouharaFrameWidth(2492, 7), 356);
  assert.equal(getJaouharaFrameWidth(1480, 5), 296);

  const idleScale = getJaouharaScale(336, 314, 314);
  assert.ok(Math.abs(idleScale - 336 / 308) < 1e-9);

  // Resized punch sheet (actualHeight 642 vs origHeight 312) scales to exact match!
  const punchScale = getJaouharaScale(336, 312, 642);
  assert.ok(Math.abs(punchScale * 642 - 336 * (312 / 308)) < 1e-9);
});

test('selectJaouharaAnimState maps combat actions, walk reverse, block/hit/ko frame 0, and idle return', () => {
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'idle', activeMove: null, moveTimer: 0 }, 0.7),
    { key: 'idle', elapsed: 0.7 }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'walk', activeMove: null, moveTimer: 0, vx: 220, facing: 1 }, 0.5),
    { key: 'walk', elapsed: 0.5, reverse: false }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'walk', activeMove: null, moveTimer: 0, vx: -220, facing: 1 }, 0.5),
    { key: 'walk', elapsed: 0.5, reverse: true }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'walk', activeMove: null, moveTimer: 0, vx: 220, facing: -1 }, 0.5),
    { key: 'walk', elapsed: 0.5, reverse: true }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'block', activeMove: null, moveTimer: 0 }, 1.2),
    { key: 'idle', elapsed: 0 }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'hitstun', activeMove: null, moveTimer: 0 }, 1.2),
    { key: 'idle', elapsed: 0 }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'ko', activeMove: null, moveTimer: 0 }, 1.2),
    { key: 'idle', elapsed: 0 }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'attack', activeMove: 'light', moveTimer: 3 / 18 }, 1.0),
    { key: 'punch', elapsed: 3 / 18 }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'attack', activeMove: 'heavy', moveTimer: 3 / 16 }, 1.0),
    { key: 'kick', elapsed: 3 / 16 }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'attack', activeMove: 'special1', moveTimer: 3 / 10 }, 1.0),
    { key: 'hado', elapsed: 3 / 10 }
  );
  assert.deepEqual(
    selectJaouharaAnimState({ state: 'attack', activeMove: 'light', moveTimer: 6 / 18 + 0.01 }, 2.2),
    { key: 'idle', elapsed: 2.2 }
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acesFilmicToneMap,
  computeDirectionalShadow,
  getStageLightingProfile,
  linearToSrgb,
  schlickFresnel,
  synthesizePbrSurfaceBuffers,
  tileableFbm2D,
} from './graphicsProfile';
import { ALL_STAGES, getStage } from './stages';

test('tileableFbm2D produces deterministic normalized noise in [0, 1] and wraps seamlessly', () => {
  const a = tileableFbm2D(0.0, 0.25, 4, 4, 1337);
  const b = tileableFbm2D(1.0, 0.25, 4, 4, 1337);
  const c = tileableFbm2D(0.37, 0.61, 4, 4, 1337);
  assert.ok(a >= 0 && a <= 1);
  assert.ok(c >= 0 && c <= 1);
  assert.equal(a, b, 'tileable noise must wrap seamlessly at period boundaries');
  assert.equal(c, tileableFbm2D(0.37, 0.61, 4, 4, 1337), 'noise must be deterministic');
});

test('acesFilmicToneMap compresses HDR values monotonically into [0, 1]', () => {
  const dark = acesFilmicToneMap(0.05);
  const mid = acesFilmicToneMap(0.5);
  const hdr = acesFilmicToneMap(4.0);
  const ultra = acesFilmicToneMap(16.0);
  assert.ok(dark >= 0 && dark < mid);
  assert.ok(mid < hdr && hdr < ultra && ultra <= 1);
  assert.ok(linearToSrgb(mid) > mid, 'sRGB gamma lifts midtones above linear');
});

test('schlickFresnel peaks at grazing angles and minimizes head-on', () => {
  const center = schlickFresnel(1.0, 0.04, 4.0);
  const mid = schlickFresnel(0.5, 0.04, 4.0);
  const rim = schlickFresnel(0.0, 0.04, 4.0);
  assert.ok(center < mid && mid < rim);
  assert.ok(Math.abs(center - 0.04) < 0.001);
  assert.ok(Math.abs(rim - 1.0) < 0.001);
});

test('computeDirectionalShadow softens and stretches with fighter altitude', () => {
  const ground = computeDirectionalShadow(0, 0.7);
  const jump = computeDirectionalShadow(180, 0.7);
  assert.ok(Math.abs(jump.skewX) > Math.abs(ground.skewX));
  assert.ok(jump.opacity < ground.opacity);
  assert.ok(jump.spreadX > ground.spreadX);
  assert.ok(jump.blurLayers >= ground.blurLayers);
});

test('synthesizePbrSurfaceBuffers generates valid unit normals, glossy water roughness, and AO', () => {
  const w = 16;
  const h = 16;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const isWater = y >= 10;
      rgba[o] = isWater ? 24 : 210;
      rgba[o + 1] = isWater ? 140 : 185;
      rgba[o + 2] = isWater ? 240 : 120;
      rgba[o + 3] = 255;
    }
  }
  const profile = getStageLightingProfile(getStage('planet_green'));
  const { normalRgba, roughnessRgba, aoRgba } = synthesizePbrSurfaceBuffers(rgba, w, h, profile);

  assert.equal(normalRgba.length, w * h * 4);
  assert.equal(roughnessRgba.length, w * h * 4);
  assert.equal(aoRgba.length, w * h * 4);

  // Check blue water row is significantly smoother (lower roughness) than upper terrain row
  const topRough = roughnessRgba[(2 * w + 8) * 4];
  const waterRough = roughnessRgba[(14 * w + 8) * 4];
  assert.ok(waterRough < topRough, `expected waterRough (${waterRough}) < topRough (${topRough})`);

  // Verify tangent-space normals point outward (nz > 0 => byte > 127)
  const centerNz = normalRgba[(8 * w + 8) * 4 + 2];
  assert.ok(centerNz > 127, 'normal Z must face viewer');
});

test('all 17 stages have valid lighting profiles with bounded PBR parameters', () => {
  assert.ok(ALL_STAGES.length >= 17);
  for (const s of ALL_STAGES) {
    const p = getStageLightingProfile(s);
    assert.ok(p.exposure > 0.5 && p.exposure < 2.0);
    assert.ok(p.bloomStrength >= 0 && p.bloomStrength <= 1.5);
    assert.ok(p.bloomThreshold >= 0.4 && p.bloomThreshold <= 1.0);
    assert.ok(p.waterLevel >= 0.3 && p.waterLevel <= 0.9);
    assert.ok(p.causticsStrength >= 0 && p.causticsStrength <= 1.0);
  }
  assert.ok(getStageLightingProfile(getStage('planet_green')).causticsStrength > 0.4);
  assert.ok(getStageLightingProfile(getStage('dakhla')).waterStrength > 0.8);
});

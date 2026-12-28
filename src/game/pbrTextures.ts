import {
  getStageLightingProfile,
  synthesizePbrSurfaceBuffers,
  tileableFbm2D,
} from './graphicsProfile';
import { StageDef } from './types';

export interface StagePBRTextureSet {
  stageId: string;
  width: number;
  height: number;
  fromArtwork: boolean;
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  aoCanvas: HTMLCanvasElement;
  version: number;
}

const TEX_W = 384;
const TEX_H = 216;
const NOISE_SIZE = 256;

const stagePbrCache = new Map<string, StagePBRTextureSet>();
let cachedNoiseCanvas: HTMLCanvasElement | null = null;
let texVersionCounter = 1;

/**
 * Generates and caches a seamless 256x256 tileable procedural fBM noise texture
 * (R: soft fBM, G: ridge/detail fBM, B: caustic swirl, A: 255).
 */
export function getProceduralNoiseCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedNoiseCanvas) return cachedNoiseCanvas;

  const canvas = document.createElement('canvas');
  canvas.width = NOISE_SIZE;
  canvas.height = NOISE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(NOISE_SIZE, NOISE_SIZE);
  const d = img.data;
  for (let y = 0; y < NOISE_SIZE; y++) {
    const v = y / NOISE_SIZE;
    for (let x = 0; x < NOISE_SIZE; x++) {
      const u = x / NOISE_SIZE;
      const n1 = tileableFbm2D(u, v, 4, 4, 1337);
      const n2 = tileableFbm2D(u, v, 8, 3, 4219);
      const ridge = 1 - Math.abs(tileableFbm2D(u, v, 6, 3, 8821) * 2 - 1);
      const o = (y * NOISE_SIZE + x) * 4;
      d[o] = Math.round(n1 * 255);
      d[o + 1] = Math.round(n2 * 255);
      d[o + 2] = Math.round(ridge * ridge * 255);
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedNoiseCanvas = canvas;
  return canvas;
}

function makeCanvasFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (ctx) {
    const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
    ctx.putImageData(imgData, 0, 0);
  }
  return c;
}

/**
 * Generates procedural fallback Normal, Roughness, and AO maps before stage artwork finishes loading.
 */
function buildProceduralFallbackSet(stage: StageDef): StagePBRTextureSet {
  const profile = getStageLightingProfile(stage);
  const rgba = new Uint8ClampedArray(TEX_W * TEX_H * 4);
  for (let y = 0; y < TEX_H; y++) {
    const v = y / TEX_H;
    for (let x = 0; x < TEX_W; x++) {
      const u = x / TEX_W;
      const n = tileableFbm2D(u, v, 5, 3, 911);
      const o = (y * TEX_W + x) * 4;
      const shade = v > profile.waterLevel ? 0.55 + n * 0.25 : 0.72 + n * 0.16;
      rgba[o] = Math.round(shade * 220);
      rgba[o + 1] = Math.round(shade * 220);
      rgba[o + 2] = Math.round((v > profile.waterLevel ? 0.85 : 0.75) * 240);
      rgba[o + 3] = 255;
    }
  }
  const { normalRgba, roughnessRgba, aoRgba } = synthesizePbrSurfaceBuffers(
    rgba,
    TEX_W,
    TEX_H,
    profile
  );
  return {
    stageId: stage.id,
    width: TEX_W,
    height: TEX_H,
    fromArtwork: false,
    normalCanvas: makeCanvasFromRgba(normalRgba, TEX_W, TEX_H),
    roughnessCanvas: makeCanvasFromRgba(roughnessRgba, TEX_W, TEX_H),
    aoCanvas: makeCanvasFromRgba(aoRgba, TEX_W, TEX_H),
    version: texVersionCounter++,
  };
}

/**
 * Bakes high-speed Sobel Normal, Roughness, and local cavity AO textures once per stage
 * from the real stage artwork image.
 */
export function getOrBakeStagePBRMaps(
  stage: StageDef,
  bgImg?: HTMLImageElement | null
): StagePBRTextureSet | null {
  if (typeof document === 'undefined') return null;
  const existing = stagePbrCache.get(stage.id);
  const imageReady = Boolean(bgImg && bgImg.complete && bgImg.naturalWidth > 0);
  if (existing && (existing.fromArtwork || !imageReady)) {
    return existing;
  }

  if (!imageReady || !bgImg) {
    if (!existing) {
      const fb = buildProceduralFallbackSet(stage);
      stagePbrCache.set(stage.id, fb);
      return fb;
    }
    return existing;
  }

  try {
    const work = document.createElement('canvas');
    work.width = TEX_W;
    work.height = TEX_H;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    if (!wctx) return existing ?? null;
    wctx.drawImage(bgImg, 0, 0, TEX_W, TEX_H);
    const imgData = wctx.getImageData(0, 0, TEX_W, TEX_H);
    const profile = getStageLightingProfile(stage);
    const { normalRgba, roughnessRgba, aoRgba } = synthesizePbrSurfaceBuffers(
      imgData.data,
      TEX_W,
      TEX_H,
      profile
    );
    const baked: StagePBRTextureSet = {
      stageId: stage.id,
      width: TEX_W,
      height: TEX_H,
      fromArtwork: true,
      normalCanvas: makeCanvasFromRgba(normalRgba, TEX_W, TEX_H),
      roughnessCanvas: makeCanvasFromRgba(roughnessRgba, TEX_W, TEX_H),
      aoCanvas: makeCanvasFromRgba(aoRgba, TEX_W, TEX_H),
      version: texVersionCounter++,
    };
    stagePbrCache.set(stage.id, baked);
    return baked;
  } catch {
    if (!existing) {
      const fb = buildProceduralFallbackSet(stage);
      stagePbrCache.set(stage.id, fb);
      return fb;
    }
    return existing;
  }
}

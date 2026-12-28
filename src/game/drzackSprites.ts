import { FighterRuntime } from './types';

export type DrZackAnimKey = 'idle' | 'punch' | 'kick' | 'hado';

export interface DrZackSpriteSpec {
  key: DrZackAnimKey;
  url: string;
  frames: number;
  fps: number;
  loop: boolean;
  origWidth: number;
  origHeight: number;
  /** Inclusive 0-indexed active melee hit frame range */
  hitFrames?: readonly [number, number];
  /** 0-indexed frame at which projectile fires */
  fireFrame?: number;
}

export const DRZACK_SPRITE_SPECS: Record<DrZackAnimKey, DrZackSpriteSpec> = {
  idle: {
    key: 'idle',
    url: '/assets/aistudio/idle_e1b67e41.png',
    frames: 16,
    fps: 5,
    loop: true,
    origWidth: 5088,
    origHeight: 471,
  },
  punch: {
    key: 'punch',
    url: '/assets/aistudio/punch_243a0a0a.png',
    frames: 12,
    fps: 24,
    loop: false,
    origWidth: 5136,
    origHeight: 439,
    hitFrames: [4, 6],
  },
  kick: {
    key: 'kick',
    url: '/assets/aistudio/kick_2755c748.png',
    frames: 14,
    fps: 20,
    loop: false,
    origWidth: 7000,
    origHeight: 457,
    hitFrames: [5, 7],
  },
  hado: {
    key: 'hado',
    url: '/assets/aistudio/hado_8f27f9ed.png',
    frames: 16,
    fps: 14,
    loop: false,
    origWidth: 9344,
    origHeight: 450,
    fireFrame: 5,
  },
};

/**
 * Computes the 0-indexed frame index for a sprite sheet animation.
 * Loops when `spec.loop` is true, otherwise clamps on the last frame.
 */
export function getDrZackFrameIndex(spec: DrZackSpriteSpec, elapsedSec: number): number {
  const safeElapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const rawFrame = Math.floor(safeElapsed * spec.fps);
  if (spec.loop) {
    return ((rawFrame % spec.frames) + spec.frames) % spec.frames;
  }
  return Math.min(spec.frames - 1, rawFrame);
}

/** Frame width = image width / frame count. */
export function getDrZackFrameWidth(actualWidth: number, frameCount: number): number {
  return actualWidth / frameCount;
}

/**
 * Scale = (characterHeight / 460) * (originalHeight / actualHeight).
 */
export function getDrZackScale(
  characterHeight: number,
  originalHeight: number,
  actualHeight: number
): number {
  if (actualHeight <= 0) return characterHeight / 460;
  return (characterHeight / 460) * (originalHeight / actualHeight);
}

/**
 * Soft-edge magenta chroma-key function.
 * Makes magenta pixels (R > 180, B > 180, G < 90) fully transparent,
 * and smoothly feathers near-magenta fringe pixels while keeping
 * already-transparent pixels, white lab coat, dark pants, and skin intact.
 */
export function computeMagentaKeyAlpha(
  r: number,
  g: number,
  b: number,
  currentAlpha: number
): number {
  if (currentAlpha <= 0) return 0;
  if (r > 180 && b > 180 && g < 90) {
    return 0;
  }
  // Soft feather zone strictly for magenta halo fringe pixels
  const minRB = Math.min(r, b);
  const magentaExcess = minRB - g;
  if (r > 145 && b > 145 && g < 125 && magentaExcess > 55) {
    // 0 at (minRB >= 180 && g <= 90), ramping smoothly up to 1 toward outer edge
    const rDist = Math.max(0, (180 - r) / 35);
    const bDist = Math.max(0, (180 - b) / 35);
    const gDist = Math.max(0, (g - 90) / 35);
    const eDist = Math.max(0, (90 - magentaExcess) / 35);
    const edgeFactor = Math.min(1, Math.max(rDist, bDist, gDist, eDist));
    return Math.round(currentAlpha * edgeFactor);
  }
  return currentAlpha;
}

/**
 * Selects DrZack's active sprite sheet and local playback timer from runtime state.
 * Automatically returns to looping idle once attacks finish.
 */
export function selectDrZackAnimState(
  f: Pick<FighterRuntime, 'state' | 'activeMove' | 'moveTimer'>,
  timeSec: number
): { key: DrZackAnimKey; elapsed: number } {
  if (f.state === 'block' || f.state === 'hitstun' || f.state === 'ko') {
    return { key: 'idle', elapsed: 0 };
  }
  if (f.state === 'attack' && f.activeMove) {
    const moveDur =
      f.activeMove === 'light'
        ? DRZACK_SPRITE_SPECS.punch.frames / DRZACK_SPRITE_SPECS.punch.fps
        : f.activeMove === 'heavy'
          ? DRZACK_SPRITE_SPECS.kick.frames / DRZACK_SPRITE_SPECS.kick.fps
          : f.activeMove === 'special1'
            ? DRZACK_SPRITE_SPECS.hado.frames / DRZACK_SPRITE_SPECS.hado.fps
            : Infinity;

    if (f.moveTimer < moveDur) {
      if (f.activeMove === 'light' || f.activeMove === 'special2') {
        return { key: 'punch', elapsed: f.moveTimer };
      }
      if (f.activeMove === 'heavy') {
        return { key: 'kick', elapsed: f.moveTimer };
      }
      if (f.activeMove === 'special1' || f.activeMove === 'ultimate') {
        return { key: 'hado', elapsed: f.moveTimer };
      }
    }
  }
  return { key: 'idle', elapsed: timeSec };
}

interface LoadedSheet {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const sheetCache = new Map<DrZackAnimKey, LoadedSheet>();
const sheetLoading = new Set<DrZackAnimKey>();

function processSheetToOffscreenCanvas(img: HTMLImageElement): LoadedSheet | null {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0);

  // Key out magenta background pixels (R > 180, B > 180, G < 90) with soft edges
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  let modified = false;

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0) continue;
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const nextA = computeMagentaKeyAlpha(r, g, b, a);
    if (nextA !== a) {
      d[i + 3] = nextA;
      // Gently suppress purple/magenta spill on feathered fringe pixels
      if (nextA > 0 && nextA < a) {
        const spill = Math.min(r, b) - g;
        if (spill > 0) {
          d[i] = Math.max(0, Math.round(r - spill * 0.35));
          d[i + 2] = Math.max(0, Math.round(b - spill * 0.35));
        }
      }
      modified = true;
    }
  }

  if (modified) {
    ctx.putImageData(imgData, 0, 0);
  }

  return { canvas, width: w, height: h };
}

export function preloadDrZackSheets(): void {
  if (typeof window === 'undefined') return;
  const keys: DrZackAnimKey[] = ['idle', 'punch', 'kick', 'hado'];
  for (const key of keys) {
    if (sheetCache.has(key) || sheetLoading.has(key)) continue;
    sheetLoading.add(key);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const processed = processSheetToOffscreenCanvas(img);
        if (processed) {
          sheetCache.set(key, processed);
        }
      } catch {
        // Ignore decode failure gracefully
      } finally {
        sheetLoading.delete(key);
      }
    };
    img.onerror = () => {
      sheetLoading.delete(key);
    };
    img.src = DRZACK_SPRITE_SPECS[key].url;
  }
}

export function isDrZackSpriteReady(key: DrZackAnimKey = 'idle'): boolean {
  return sheetCache.has(key);
}

/**
 * Draws DrZack's active sprite frame anchored at bottom center (0, 0), facing right (+X).
 * Returns true if the keyed sprite sheet rendered; false if still loading.
 */
const zackTintCache = { canvas: null as HTMLCanvasElement | null, ctx: null as CanvasRenderingContext2D | null };

function getZackTintedFrame(
  sheetCanvas: HTMLCanvasElement,
  sx: number,
  frameW: number,
  frameH: number,
  tintColor: string,
  tintAlpha: number
): HTMLCanvasElement {
  const tw = Math.max(1, Math.ceil(frameW));
  const th = Math.max(1, Math.ceil(frameH));
  if (!zackTintCache.canvas || !zackTintCache.ctx) {
    zackTintCache.canvas = document.createElement('canvas');
    zackTintCache.ctx = zackTintCache.canvas.getContext('2d');
  }
  const c = zackTintCache.canvas;
  const tctx = zackTintCache.ctx!;
  if (c.width !== tw || c.height !== th) {
    c.width = tw;
    c.height = th;
  } else {
    tctx.clearRect(0, 0, tw, th);
  }
  tctx.globalCompositeOperation = 'source-over';
  tctx.drawImage(sheetCanvas, sx, 0, frameW, frameH, 0, 0, frameW, frameH);
  tctx.globalCompositeOperation = 'source-atop';
  tctx.globalAlpha = tintAlpha;
  tctx.fillStyle = tintColor;
  tctx.fillRect(0, 0, tw, th);
  tctx.globalAlpha = 1;
  tctx.globalCompositeOperation = 'source-over';
  return c;
}

export function drawDrZackSpriteFrame(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  characterHeight: number,
  timeSec: number
): boolean {
  preloadDrZackSheets();

  const anim = selectDrZackAnimState(f, timeSec);
  let spec = DRZACK_SPRITE_SPECS[anim.key];
  let sheet = sheetCache.get(anim.key);
  let elapsed = anim.elapsed;

  // Fallback to idle sheet while an attack sheet finishes decoding
  if (!sheet) {
    spec = DRZACK_SPRITE_SPECS.idle;
    sheet = sheetCache.get('idle');
    elapsed = timeSec;
  }
  if (!sheet) return false;

  const frameIndex = getDrZackFrameIndex(spec, elapsed);
  const frameW = getDrZackFrameWidth(sheet.width, spec.frames);
  const sx = frameIndex * frameW;
  const scale = getDrZackScale(characterHeight, spec.origHeight, sheet.height);
  const drawW = frameW * scale;
  const drawH = sheet.height * scale;

  ctx.save();

  let tintColor: string | null = null;
  let tintAlpha = 0;

  // Physical tint/shake/rotation feedback for block, hit, and KO states on idle frame 0
  if (f.state === 'ko') {
    ctx.rotate(-1.35);
    ctx.translate(-12, 16);
    ctx.globalAlpha = 0.88;
    tintColor = '#0F172A';
    tintAlpha = 0.42;
  } else if (f.state === 'hitstun') {
    const recoil = Math.sin(timeSec * 42) * 5;
    ctx.translate(-9 + recoil, 0);
    ctx.rotate(-0.1);
    tintColor = '#EF4444';
    tintAlpha = 0.36;
  } else if (f.state === 'block') {
    ctx.translate(-4, 0);
    ctx.scale(0.98, 0.96);
    tintColor = '#38BDF8';
    tintAlpha = 0.28;
  } else if (f.state === 'crouch') {
    ctx.scale(1.03, 0.84);
  }

  // Anchor strictly at bottom center (0, 0)
  if (tintColor && tintAlpha > 0) {
    const tinted = getZackTintedFrame(sheet.canvas, sx, frameW, sheet.height, tintColor, tintAlpha);
    ctx.drawImage(tinted, 0, 0, frameW, sheet.height, -drawW * 0.5, -drawH, drawW, drawH);
  } else {
    ctx.drawImage(sheet.canvas, sx, 0, frameW, sheet.height, -drawW * 0.5, -drawH, drawW, drawH);
  }

  ctx.restore();
  return true;
}

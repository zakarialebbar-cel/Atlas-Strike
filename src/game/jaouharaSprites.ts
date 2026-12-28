import { computeMagentaKeyAlpha } from './drzackSprites';
import { FighterRuntime } from './types';

export type JaouharaAnimKey = 'idle' | 'walk' | 'punch' | 'kick' | 'hado';

export interface JaouharaSpriteSpec {
  key: JaouharaAnimKey;
  url: string;
  frames: number;
  fps: number;
  loop: boolean;
  origHeight: number;
  /** Inclusive 0-indexed active melee hit frame range */
  hitFrames?: readonly [number, number];
  /** 0-indexed frame at which fireball spawns */
  fireFrame?: number;
}

export const JAOUHARA_SPRITE_BASE_HEIGHT = 308;

export const JAOUHARA_SPRITE_SPECS: Record<JaouharaAnimKey, JaouharaSpriteSpec> = {
  idle: {
    key: 'idle',
    url: '/assets/aistudio/jaouhara_idle_b3aa48c8.jpg',
    frames: 6,
    fps: 8,
    loop: true,
    origHeight: 314,
  },
  walk: {
    key: 'walk',
    url: '/assets/aistudio/jaouhara_walk_ca72a0e6.jpg',
    frames: 10,
    fps: 8,
    loop: true,
    origHeight: 347,
  },
  punch: {
    key: 'punch',
    url: '/assets/aistudio/jaouhara_punch_453ee11e.png',
    frames: 6,
    fps: 18,
    loop: false,
    origHeight: 312,
    hitFrames: [3, 3],
  },
  kick: {
    key: 'kick',
    url: '/assets/aistudio/jaouhara_kick_03d6bdfc.jpg',
    frames: 7,
    fps: 16,
    loop: false,
    origHeight: 311,
    hitFrames: [2, 4],
  },
  hado: {
    key: 'hado',
    url: '/assets/aistudio/jaouhara_hado_a7797b01.jpg',
    frames: 5,
    fps: 10,
    loop: false,
    origHeight: 296,
    fireFrame: 3,
  },
};

export const JAOUHARA_FIREBALL_ORIG_HEIGHT = 178;

/**
 * Computes the 0-indexed frame index for a Jaouhara sprite sheet animation.
 * Loops when `spec.loop` is true, otherwise clamps on the last frame.
 * When `reverse` is true on a looping sheet (e.g. walking backward), plays frames in reverse order.
 */
export function getJaouharaFrameIndex(
  spec: JaouharaSpriteSpec,
  elapsedSec: number,
  reverse = false
): number {
  const safeElapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const rawFrame = Math.floor(safeElapsed * spec.fps);
  if (spec.loop) {
    const idx = ((rawFrame % spec.frames) + spec.frames) % spec.frames;
    return reverse ? spec.frames - 1 - idx : idx;
  }
  const clamped = Math.min(spec.frames - 1, rawFrame);
  return reverse ? spec.frames - 1 - clamped : clamped;
}

/** Frame width = image width / frame count. */
export function getJaouharaFrameWidth(actualWidth: number, frameCount: number): number {
  return actualWidth / frameCount;
}

/**
 * Scale = (characterHeight / 308) * (originalHeight / actualHeight).
 */
export function getJaouharaScale(
  characterHeight: number,
  originalHeight: number,
  actualHeight: number
): number {
  if (actualHeight <= 0) return characterHeight / JAOUHARA_SPRITE_BASE_HEIGHT;
  return (characterHeight / JAOUHARA_SPRITE_BASE_HEIGHT) * (originalHeight / actualHeight);
}

/**
 * Selects Jaouhara's active sprite sheet and playback timer from combat state.
 * - Attacks play once and return to looping idle after finishing.
 * - Walk loops forward when advancing and reverses frame order when moving backward.
 * - States without a dedicated sheet (block, hitstun, ko) hold idle frame 0.
 */
export function selectJaouharaAnimState(
  f: Pick<FighterRuntime, 'state' | 'activeMove' | 'moveTimer'> &
    Partial<Pick<FighterRuntime, 'vx' | 'facing'>>,
  timeSec: number
): { key: JaouharaAnimKey; elapsed: number; reverse?: boolean } {
  if (f.state === 'block' || f.state === 'hitstun' || f.state === 'ko') {
    return { key: 'idle', elapsed: 0 };
  }
  if (f.state === 'attack' && f.activeMove) {
    const moveDur =
      f.activeMove === 'light'
        ? JAOUHARA_SPRITE_SPECS.punch.frames / JAOUHARA_SPRITE_SPECS.punch.fps
        : f.activeMove === 'heavy'
          ? JAOUHARA_SPRITE_SPECS.kick.frames / JAOUHARA_SPRITE_SPECS.kick.fps
          : f.activeMove === 'special1'
            ? JAOUHARA_SPRITE_SPECS.hado.frames / JAOUHARA_SPRITE_SPECS.hado.fps
            : Infinity;

    if (f.moveTimer < moveDur) {
      if (f.activeMove === 'light') {
        return { key: 'punch', elapsed: f.moveTimer };
      }
      if (f.activeMove === 'heavy') {
        return { key: 'kick', elapsed: f.moveTimer };
      }
      if (f.activeMove === 'special1' || f.activeMove === 'ultimate') {
        return { key: 'hado', elapsed: f.moveTimer };
      }
      if (f.activeMove === 'special2') {
        return { key: 'punch', elapsed: f.moveTimer };
      }
    }
  }
  if (f.state === 'walk') {
    const vx = f.vx ?? 0;
    const facing = f.facing ?? 1;
    const movingBackward = vx * facing < -1;
    return { key: 'walk', elapsed: timeSec, reverse: movingBackward };
  }
  return { key: 'idle', elapsed: timeSec };
}

interface LoadedSheet {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const sheetCache = new Map<JaouharaAnimKey, LoadedSheet>();
const sheetLoading = new Set<JaouharaAnimKey>();

function processSheetWithMagentaKey(img: HTMLImageElement): LoadedSheet | null {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(img, 0, 0);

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
      // Suppress JPEG magenta edge spill around black ink outlines
      if (nextA > 0 && nextA < a) {
        const spill = Math.min(r, b) - g;
        if (spill > 0) {
          d[i] = Math.max(0, Math.round(r - spill * 0.45));
          d[i + 2] = Math.max(0, Math.round(b - spill * 0.45));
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

const tintCanvasCache = { canvas: null as HTMLCanvasElement | null, ctx: null as CanvasRenderingContext2D | null };

function getTintedFrameCanvas(
  sheetCanvas: HTMLCanvasElement,
  sx: number,
  frameW: number,
  frameH: number,
  tintColor: string,
  tintAlpha: number
): HTMLCanvasElement {
  const tw = Math.max(1, Math.ceil(frameW));
  const th = Math.max(1, Math.ceil(frameH));
  if (!tintCanvasCache.canvas || !tintCanvasCache.ctx) {
    tintCanvasCache.canvas = document.createElement('canvas');
    tintCanvasCache.ctx = tintCanvasCache.canvas.getContext('2d');
  }
  const c = tintCanvasCache.canvas;
  const tctx = tintCanvasCache.ctx!;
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

export function preloadJaouharaSheets(): void {
  if (typeof window === 'undefined') return;
  const keys: JaouharaAnimKey[] = ['idle', 'walk', 'punch', 'kick', 'hado'];
  for (const key of keys) {
    if (sheetCache.has(key) || sheetLoading.has(key)) continue;
    sheetLoading.add(key);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const processed = processSheetWithMagentaKey(img);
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
    img.src = JAOUHARA_SPRITE_SPECS[key].url;
  }
}

export function isJaouharaSpriteReady(key: JaouharaAnimKey = 'idle'): boolean {
  return sheetCache.has(key);
}

/**
 * Draws Jaouhara's active sprite frame anchored at bottom center (0, 0), facing right (+X).
 * Returns true when rendered from sprite sheet; false while decoding.
 */
export function drawJaouharaSpriteFrame(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  characterHeight: number,
  timeSec: number
): boolean {
  preloadJaouharaSheets();

  const anim = selectJaouharaAnimState(f, timeSec);
  let spec = JAOUHARA_SPRITE_SPECS[anim.key];
  let sheet = sheetCache.get(anim.key);
  let elapsed = anim.elapsed;
  let reverse = Boolean(anim.reverse);

  if (!sheet) {
    spec = JAOUHARA_SPRITE_SPECS.idle;
    sheet = sheetCache.get('idle');
    elapsed = timeSec;
    reverse = false;
  }
  if (!sheet) return false;

  const frameIndex = getJaouharaFrameIndex(spec, elapsed, reverse);
  const frameW = getJaouharaFrameWidth(sheet.width, spec.frames);
  const sx = frameIndex * frameW;
  const scale = getJaouharaScale(characterHeight, spec.origHeight, sheet.height);
  const drawW = frameW * scale;
  const drawH = sheet.height * scale;

  ctx.save();

  let tintColor: string | null = null;
  let tintAlpha = 0;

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
    const tinted = getTintedFrameCanvas(sheet.canvas, sx, frameW, sheet.height, tintColor, tintAlpha);
    ctx.drawImage(tinted, 0, 0, frameW, sheet.height, -drawW * 0.5, -drawH, drawW, drawH);
  } else {
    ctx.drawImage(sheet.canvas, sx, 0, frameW, sheet.height, -drawW * 0.5, -drawH, drawW, drawH);
  }

  ctx.restore();
  return true;
}

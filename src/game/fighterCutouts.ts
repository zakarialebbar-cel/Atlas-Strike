import { FighterRuntime } from './types';

export type CutoutSheetAction = 'punch' | 'kick' | 'special';

export interface FighterSheetSpec {
  fighterId: string;
  url: string;
  /** Number of horizontal frames in the sheet. */
  frames: number;
  /** Optional full-resolution chroma-green kick sheet (normalized to punch standing height). */
  kickUrl?: string;
  kickFrames?: number;
  /** Optional full-resolution chroma-green hadouken/special sheet (normalized to punch standing height). */
  specialUrl?: string;
  specialFrames?: number;
  /** Natural horizontal facing in the source artwork (+1 = right, -1 = left). */
  naturalFacing: 1 | -1;
  /** Visual height multiplier relative to the arena's fighter display height. */
  heightScale: number;
}

/**
 * Exact attached 6-frame chroma-green (#00FF00) horizontal sprite sheets.
 * Every sheet has 6 full-body frames facing right:
 *   0: guard stance | 1: wind-up | 2: forward step/extend | 3: full straight punch | 4: follow-through | 5: recover to guard
 *
 * Note: DrZack and Jaouhara continue using their dedicated multi-action sprite sheets
 * (drzackSprites.ts and jaouharaSprites.ts).
 */
export const FIGHTER_CUTOUT_SPECS: Record<string, FighterSheetSpec> = {
  zahra: {
    fighterId: 'zahra',
    url: '/assets/aistudio/5287a797-f8c3-465a-bae7-5c59564dd197_ea77527b.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.0,
  },
  riyad: {
    fighterId: 'riyad',
    url: '/assets/aistudio/57475ca3-0f76-4091-879b-1e15d86a298a_dced44d9.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 0.88,
  },
  malak: {
    fighterId: 'malak',
    url: '/assets/aistudio/629808dc-8e25-449b-af0d-4d326838b392_93c5f383.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 0.98,
  },
  zineb: {
    fighterId: 'zineb',
    url: '/assets/aistudio/7156396d-5c96-43ec-a4e2-5376487dfbe0_3b48ac52.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.0,
  },
  simo: {
    fighterId: 'simo',
    url: '/assets/aistudio/ae74c9cc-f67b-4a3c-be0c-c0fe71cfa475_8acf037c.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.02,
  },
  hamada: {
    fighterId: 'hamada',
    url: '/assets/aistudio/afae69eb-6ff2-4b35-a022-a632ab0dd210_faca2ed7.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.05,
  },
  rania: {
    fighterId: 'rania',
    url: '/assets/aistudio/b8f8ffa0-9da8-4830-b925-c7230e03e009_1317b1cc.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.0,
  },
  zakaria: {
    fighterId: 'zakaria',
    url: '/assets/aistudio/e3b9d60b-5525-4b45-999d-13cfccf291aa_cd43492b.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.03,
  },
  mehdi: {
    fighterId: 'mehdi',
    url: '/assets/aistudio/ee17dee3-b71e-46f3-84db-150a2000d10c_3216bcbc.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.03,
  },
  badr: {
    fighterId: 'badr',
    url: '/assets/aistudio/f44ab0d1-2f42-495a-9fa7-c124d11b8747_3b495bda.webp',
    frames: 6,
    naturalFacing: 1,
    heightScale: 1.05,
  },
};

export interface CutoutPoseTransform {
  sheetAction: CutoutSheetAction;
  frameIndex: number;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  tintCss: string | null;
}

export interface CutoutPoseOptions {
  isIntro?: boolean;
  /** Progress from 0 (round start) to 1 (FIGHT!). */
  introProgress?: number;
  hasKickSheet?: boolean;
  hasSpecialSheet?: boolean;
}

export interface SpriteColumnSegment {
  startX: number;
  endX: number;
}

export interface PreparedFrame {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** Horizontal offset from frame left to the bottom-center foot pivot. */
  pivotX: number;
  /** Bottom Y coordinate (always equals height). */
  pivotY: number;
}

export function hasFighterCutout(fighterId: string): boolean {
  return Object.prototype.hasOwnProperty.call(FIGHTER_CUTOUT_SPECS, fighterId);
}

/**
 * Computes soft alpha + green-spill suppression for pure chroma-green (#00FF00) backgrounds.
 * Preserves dark outlines, skin tones, yellow blonde streaks, blue jeans, gold trim, and white suits.
 */
export function computeChromaGreenKey(
  r: number,
  g: number,
  b: number
): { alpha: number; r: number; g: number; b: number } {
  const maxRB = Math.max(r, b);
  const greenExcess = g - maxRB;

  // Hard transparent inside pure/near-pure chroma green
  if (g > 110 && greenExcess > 55) {
    return { alpha: 0, r, g: maxRB, b };
  }

  // Soft anti-aliased edge ramp with green despill
  if (g > 70 && greenExcess > 22) {
    const t = Math.max(0, Math.min(1, (55 - greenExcess) / (55 - 22)));
    const alpha = Math.round(t * 255);
    const despilledG = Math.min(g, maxRB + 6);
    return { alpha, r, g: despilledG, b };
  }

  // Subtle green fringe cleanup on opaque edge pixels
  if (greenExcess > 14 && g > 85) {
    return { alpha: 255, r, g: Math.min(g, maxRB + 12), b };
  }

  return { alpha: 255, r, g, b };
}

/**
 * Detects horizontal sprite frame column bounds by splitting along vertical transparent gaps.
 * Falls back cleanly to equal-width slicing when the detected count does not match `expectedFrames`.
 */
export function detectSpriteFrameColumns(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  expectedFrames: number
): SpriteColumnSegment[] {
  if (width <= 0 || height <= 0 || expectedFrames <= 0) return [];

  const hasInk = new Uint8Array(width);
  for (let x = 0; x < width; x++) {
    let count = 0;
    for (let y = 0; y < height; y++) {
      if (data[(y * width + x) * 4 + 3] > 28) {
        count++;
        if (count >= 3) {
          hasInk[x] = 1;
          break;
        }
      }
    }
  }

  // Filter out tiny stray compression specks (< 2% of expected frame width)
  const minSegWidth = Math.max(8, Math.floor((width / expectedFrames) * 0.2));

  // Try bridging small interior gaps first, narrowing down if adjacent frames nearly touch
  for (const maxGap of [6, 3, 1, 0]) {
    const rawSegments: SpriteColumnSegment[] = [];
    let inSeg = false;
    let start = 0;
    let emptyRun = 0;

    for (let x = 0; x < width; x++) {
      if (hasInk[x]) {
        if (!inSeg) {
          inSeg = true;
          start = x;
        }
        emptyRun = 0;
      } else if (inSeg) {
        emptyRun++;
        if (emptyRun > maxGap) {
          rawSegments.push({ startX: start, endX: x - emptyRun });
          inSeg = false;
        }
      }
    }
    if (inSeg) {
      rawSegments.push({ startX: start, endX: width - 1 - emptyRun });
    }

    const segments = rawSegments.filter((s) => s.endX - s.startX + 1 >= minSegWidth);
    if (segments.length === expectedFrames) {
      return segments;
    }
  }

  // Fallback to even horizontal slicing
  const step = width / expectedFrames;
  const even: SpriteColumnSegment[] = [];
  for (let i = 0; i < expectedFrames; i++) {
    even.push({
      startX: Math.floor(i * step),
      endX: Math.min(width - 1, Math.floor((i + 1) * step) - 1),
    });
  }
  return even;
}

/**
 * Selects the exact sprite sheet action, frame index (0..5), and crisp secondary motion transform
 * from the fighter's live combat state.
 */
export function computeCutoutPoseTransform(
  f: Pick<FighterRuntime, 'state' | 'activeMove' | 'moveTimer' | 'hitFlashTimer' | 'vy'> &
    Partial<Pick<FighterRuntime, 'vx' | 'facing'>>,
  timeSec: number,
  options?: CutoutPoseOptions
): CutoutPoseTransform {
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  const moveT = Math.max(0, f.moveTimer || 0);
  const flash = f.hitFlashTimer > 0;
  const hasKickSheet = Boolean(options?.hasKickSheet);
  const hasSpecialSheet = Boolean(options?.hasSpecialSheet);

  // Round-start entrance power-up stance: crouch charge -> heroic guard release right before FIGHT!
  if (options?.isIntro && f.state !== 'ko') {
    const p = Math.max(0, Math.min(1, options.introProgress ?? 0));
    const chargeEnv = Math.sin(p * Math.PI);
    const frameIndex = p < 0.25 ? 0 : p < 0.62 ? 1 : p < 0.8 ? 2 : 0;
    const pulse = Math.sin(t * 14) * 0.015 * chargeEnv;
    return {
      sheetAction: hasSpecialSheet && p >= 0.2 && p < 0.8 ? 'special' : 'punch',
      frameIndex,
      offsetX: frameIndex === 2 ? 10 * chargeEnv : 0,
      offsetY: -8 * chargeEnv,
      scaleX: 1 + 0.025 * chargeEnv + pulse,
      scaleY: 1 - 0.02 * chargeEnv - pulse,
      rotationRad: frameIndex === 1 ? -0.05 * chargeEnv : frameIndex === 2 ? 0.05 * chargeEnv : 0,
      tintCss: null,
    };
  }

  if (f.state === 'ko') {
    return {
      sheetAction: 'punch',
      frameIndex: 1,
      offsetX: -18,
      offsetY: -8,
      scaleX: 0.96,
      scaleY: 0.96,
      rotationRad: -1.42,
      tintCss: 'rgba(15, 23, 42, 0.28)',
    };
  }

  if (f.state === 'hitstun') {
    const shakeX = Math.sin(t * 72) * 5;
    return {
      sheetAction: 'punch',
      frameIndex: 1,
      offsetX: -10 + shakeX,
      offsetY: -2,
      scaleX: 0.97,
      scaleY: 1.02,
      rotationRad: -0.14,
      tintCss: flash ? 'rgba(255, 255, 255, 0.45)' : 'rgba(239, 68, 68, 0.26)',
    };
  }

  if (f.state === 'block') {
    return {
      sheetAction: 'punch',
      frameIndex: 0,
      offsetX: -4,
      offsetY: 0,
      scaleX: 1.03,
      scaleY: 0.94,
      rotationRad: -0.07,
      tintCss: 'rgba(56, 189, 248, 0.22)',
    };
  }

  if (f.state === 'crouch') {
    return {
      sheetAction: 'punch',
      frameIndex: 0,
      offsetX: 0,
      offsetY: 0,
      scaleX: 1.1,
      scaleY: 0.72,
      rotationRad: 0.04,
      tintCss: null,
    };
  }

  if (f.state === 'dash') {
    const forward = (f.vx ?? 0) * (f.facing ?? 1) >= 0 ? 1 : -1;
    return {
      sheetAction: 'punch',
      frameIndex: forward > 0 ? 2 : 1,
      offsetX: forward * 10,
      offsetY: -4,
      scaleX: 1.04,
      scaleY: 0.96,
      rotationRad: forward * 0.14,
      tintCss: null,
    };
  }

  if (f.state === 'jump') {
    const rising = f.vy < 0;
    return {
      sheetAction: 'punch',
      frameIndex: rising ? 2 : 0,
      offsetX: 0,
      offsetY: rising ? -4 : 0,
      scaleX: rising ? 0.95 : 1.02,
      scaleY: rising ? 1.06 : 0.98,
      rotationRad: rising ? 0.05 : -0.03,
      tintCss: null,
    };
  }

  if (f.state === 'attack' && f.activeMove) {
    if (f.activeMove === 'light') {
      // Real 6-frame straight punch cycle (0->1->2->3->4->5) synced to jab duration (~0.32s)
      const frame = Math.min(5, Math.floor((moveT / 0.3) * 6));
      const lunge = frame === 3 || frame === 4 ? 14 : frame === 2 ? 6 : 0;
      return {
        sheetAction: 'punch',
        frameIndex: frame,
        offsetX: lunge,
        offsetY: 0,
        scaleX: 1,
        scaleY: 1,
        rotationRad: 0,
        tintCss: null,
      };
    }

    if (f.activeMove === 'heavy') {
      // Dedicated kick sheet when full-resolution kickUrl is attached; otherwise crisp athletic kick burst
      const progress = Math.min(1, moveT / 0.46);
      if (hasKickSheet) {
        const frame = Math.min(5, Math.floor(progress * 6));
        const env = Math.sin(progress * Math.PI);
        return {
          sheetAction: 'kick',
          frameIndex: frame,
          offsetX: 18 * env,
          offsetY: -4 * env,
          scaleX: 1,
          scaleY: 1,
          rotationRad: 0,
          tintCss: null,
        };
      }

      // Snappy wind-up crouch -> explosive snap kick rise/tilt -> follow-through -> return
      const frame =
        progress < 0.16 ? 1 : progress < 0.32 ? 2 : progress < 0.62 ? 3 : progress < 0.82 ? 4 : 5;
      const snap = progress < 0.2 ? -progress / 0.2 : Math.sin(Math.min(1, (progress - 0.16) / 0.72) * Math.PI);
      const lift = progress >= 0.18 && progress <= 0.78 ? Math.sin(((progress - 0.18) / 0.6) * Math.PI) : 0;
      return {
        sheetAction: 'punch',
        frameIndex: frame,
        offsetX: snap < 0 ? -8 * Math.abs(snap) : 34 * snap,
        offsetY: snap < 0 ? 4 * Math.abs(snap) : -24 * lift,
        scaleX: 1 + (snap > 0 ? 0.08 * snap : -0.02 * Math.abs(snap)),
        scaleY: 1 + (snap > 0 ? 0.04 * lift : -0.06 * Math.abs(snap)),
        rotationRad: snap < 0 ? -0.14 * Math.abs(snap) : 0.24 * snap,
        tintCss: null,
      };
    }

    // special1 / special2 / ultimate: wind-up (1,2) then full outstretched release (3,4) -> recover (5)
    const isMajor = f.activeMove === 'special2' || f.activeMove === 'ultimate';
    const progress = Math.min(1, moveT / (isMajor ? 0.56 : 0.5));
    const frame =
      progress < 0.2 ? 1 : progress < 0.34 ? 2 : progress < 0.72 ? 3 : progress < 0.88 ? 4 : 5;
    const thrust = frame === 3 || frame === 4 ? (isMajor ? 22 : 16) : 0;
    return {
      sheetAction: hasSpecialSheet ? 'special' : 'punch',
      frameIndex: frame,
      offsetX: thrust,
      offsetY: frame === 3 ? (isMajor ? -7 : -3) : 0,
      scaleX: frame === 3 ? (isMajor ? 1.07 : 1.05) : 1,
      scaleY: frame === 3 ? (isMajor ? 1.05 : 1.03) : 1,
      rotationRad: frame === 3 ? (isMajor ? 0.07 : 0.05) : 0,
      tintCss: null,
    };
  }

  if (f.state === 'walk') {
    const forward = (f.vx ?? 0) * (f.facing ?? 1) >= 0;
    const cycle = Math.floor(t * 7) % 4;
    const walkFrame = forward ? [0, 5, 0, 2][cycle] : [0, 1, 0, 5][cycle];
    const bob = Math.abs(Math.sin(t * 10)) * 5;
    return {
      sheetAction: 'punch',
      frameIndex: walkFrame,
      offsetX: 0,
      offsetY: -bob,
      scaleX: 1,
      scaleY: 1,
      rotationRad: forward ? 0.05 : -0.04,
      tintCss: null,
    };
  }

  // Idle guard stance with subtle breathing loop
  const breath = Math.sin(t * 3.1);
  return {
    sheetAction: 'punch',
    frameIndex: 0,
    offsetX: 0,
    offsetY: 0,
    scaleX: 1 - breath * 0.008,
    scaleY: 1 + breath * 0.018,
    rotationRad: breath * 0.008,
    tintCss: flash ? 'rgba(255, 255, 255, 0.35)' : null,
  };
}

// ---------- Offscreen chroma-keying & foot-aligned slicing cache ----------

interface LoadedSheetEntry {
  status: 'loading' | 'ready' | 'error';
  frames: PreparedFrame[];
  refHeight: number;
}

interface FighterSheetBundle {
  punch: LoadedSheetEntry;
  kick?: LoadedSheetEntry;
  special?: LoadedSheetEntry;
}

const sheetCache = new Map<string, FighterSheetBundle>();
const tintCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

function processGreenSheet(img: HTMLImageElement, expectedFrames: number): LoadedSheetEntry | null {
  if (typeof document === 'undefined') return null;
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (srcW <= 0 || srcH <= 0) return null;

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = srcW;
  sheetCanvas.height = srcH;
  const sctx = sheetCanvas.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;
  sctx.drawImage(img, 0, 0);

  let imageData: ImageData;
  try {
    imageData = sctx.getImageData(0, 0, srcW, srcH);
  } catch {
    return null;
  }

  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    const keyed = computeChromaGreenKey(d[i], d[i + 1], d[i + 2]);
    d[i] = keyed.r;
    d[i + 1] = keyed.g;
    d[i + 2] = keyed.b;
    d[i + 3] = Math.min(d[i + 3], keyed.alpha);
  }
  sctx.putImageData(imageData, 0, 0);

  const columns = detectSpriteFrameColumns(d, srcW, srcH, expectedFrames);
  const prepared: PreparedFrame[] = [];

  for (const col of columns) {
    let minX = col.endX;
    let maxX = col.startX;
    let minY = srcH;
    let maxY = -1;

    for (let y = 0; y < srcH; y++) {
      const rowOffset = y * srcW * 4;
      for (let x = col.startX; x <= col.endX; x++) {
        if (d[rowOffset + x * 4 + 3] > 24) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      minX = col.startX;
      maxX = col.endX;
      minY = 0;
      maxY = srcH - 1;
    }

    const fw = maxX - minX + 1;
    const fh = maxY - minY + 1;

    // Anchor horizontally to the feet/lower-body centroid (bottom 20%) so billowing capes/hair
    // or extended fists/legs never cause the character's boots to jump left/right between frames.
    const footStartY = Math.max(minY, maxY - Math.floor(fh * 0.2));
    let sumX = 0;
    let sumCount = 0;
    for (let y = footStartY; y <= maxY; y++) {
      const rowOffset = y * srcW * 4;
      for (let x = minX; x <= maxX; x++) {
        if (d[rowOffset + x * 4 + 3] > 40) {
          sumX += x - minX;
          sumCount++;
        }
      }
    }
    const pivotX = sumCount > 0 ? sumX / sumCount : fw * 0.5;

    const frameCanvas = document.createElement('canvas');
    frameCanvas.width = fw;
    frameCanvas.height = fh;
    const fctx = frameCanvas.getContext('2d');
    if (fctx) {
      fctx.drawImage(sheetCanvas, minX, minY, fw, fh, 0, 0, fw, fh);
    }

    prepared.push({
      canvas: frameCanvas,
      width: fw,
      height: fh,
      pivotX,
      pivotY: fh,
    });
  }

  // Normalize all frames against Frame 0's standing height so character scale stays rock-steady
  const refHeight = prepared[0]?.height || srcH;

  return {
    status: 'ready',
    frames: prepared,
    refHeight,
  };
}

function loadSingleSheet(url: string, expectedFrames: number): LoadedSheetEntry {
  const entry: LoadedSheetEntry = { status: 'loading', frames: [], refHeight: 1 };
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const processed = processGreenSheet(img, expectedFrames);
    if (processed && processed.frames.length > 0) {
      entry.frames = processed.frames;
      entry.refHeight = processed.refHeight;
      entry.status = 'ready';
    } else {
      entry.status = 'error';
    }
  };
  img.onerror = () => {
    entry.status = 'error';
  };
  img.src = url;
  return entry;
}

export function ensureFighterCutoutLoaded(fighterId: string): void {
  if (typeof window === 'undefined') return;
  const spec = FIGHTER_CUTOUT_SPECS[fighterId];
  if (!spec || sheetCache.has(fighterId)) return;

  const bundle: FighterSheetBundle = {
    punch: loadSingleSheet(spec.url, spec.frames),
  };
  if (spec.kickUrl) {
    bundle.kick = loadSingleSheet(spec.kickUrl, spec.kickFrames ?? spec.frames);
  }
  if (spec.specialUrl) {
    bundle.special = loadSingleSheet(spec.specialUrl, spec.specialFrames ?? spec.frames);
  }
  sheetCache.set(fighterId, bundle);
}

export function preloadAllFighterCutouts(): void {
  for (const id of Object.keys(FIGHTER_CUTOUT_SPECS)) {
    ensureFighterCutoutLoaded(id);
  }
}

export function isFighterCutoutReady(fighterId: string): boolean {
  const bundle = sheetCache.get(fighterId);
  return bundle?.punch.status === 'ready' && bundle.punch.frames.length > 0;
}

/**
 * Draws the fighter's active frame from their 6-frame chroma-green-keyed sprite sheet
 * (switching cleanly to kick/special sheets when full-resolution sheets are configured),
 * anchored at bottom-center feet (0, 0) in facing-right local space.
 * Returns false while the base punch sheet is still loading.
 */
export function drawFighterCutoutFrame(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  targetHeight: number,
  timeSec: number,
  poseOptions?: Pick<CutoutPoseOptions, 'isIntro' | 'introProgress'>
): boolean {
  const spec = FIGHTER_CUTOUT_SPECS[f.fighterId];
  if (!spec) return false;
  ensureFighterCutoutLoaded(f.fighterId);

  const bundle = sheetCache.get(f.fighterId);
  if (!bundle || bundle.punch.status !== 'ready' || bundle.punch.frames.length === 0) return false;

  const hasKickSheet = bundle.kick?.status === 'ready' && bundle.kick.frames.length > 0;
  const hasSpecialSheet = bundle.special?.status === 'ready' && bundle.special.frames.length > 0;

  const pose = computeCutoutPoseTransform(f, timeSec, {
    ...poseOptions,
    hasKickSheet,
    hasSpecialSheet,
  });

  const activeSheet =
    pose.sheetAction === 'kick' && hasKickSheet
      ? bundle.kick!
      : pose.sheetAction === 'special' && hasSpecialSheet
        ? bundle.special!
        : bundle.punch;

  const frameIdx = Math.max(0, Math.min(activeSheet.frames.length - 1, pose.frameIndex));
  const frame = activeSheet.frames[frameIdx];

  // Always scale relative to the fighter's base punch standing height so switching sheets never pops size
  const scale = (targetHeight * spec.heightScale) / Math.max(1, bundle.punch.refHeight);
  const drawW = frame.width * scale;
  const drawH = frame.height * scale;
  const dx = -frame.pivotX * scale;
  const dy = -frame.pivotY * scale;

  ctx.save();
  ctx.translate(pose.offsetX, pose.offsetY);
  if (pose.rotationRad !== 0) {
    ctx.rotate(pose.rotationRad);
  }
  ctx.scale(pose.scaleX * spec.naturalFacing, pose.scaleY);

  if (pose.tintCss && tintCanvas) {
    const tw = Math.max(1, Math.ceil(drawW));
    const th = Math.max(1, Math.ceil(drawH));
    tintCanvas.width = tw;
    tintCanvas.height = th;
    const tctx = tintCanvas.getContext('2d');
    if (tctx) {
      tctx.clearRect(0, 0, tw, th);
      tctx.globalCompositeOperation = 'source-over';
      tctx.drawImage(frame.canvas, 0, 0, tw, th);
      tctx.globalCompositeOperation = 'source-atop';
      tctx.fillStyle = pose.tintCss;
      tctx.fillRect(0, 0, tw, th);
      tctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(tintCanvas, dx, dy, drawW, drawH);
    } else {
      ctx.drawImage(frame.canvas, dx, dy, drawW, drawH);
    }
  } else {
    ctx.drawImage(frame.canvas, dx, dy, drawW, drawH);
  }

  ctx.restore();
  return true;
}

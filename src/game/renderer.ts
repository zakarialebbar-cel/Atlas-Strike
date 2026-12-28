import { ARENA_HEIGHT, ARENA_WIDTH, CombatSimulation, FLOOR_Y, STATUS_META } from './combatEngine';
import { createNeutralJoints, SkeletonPoints, RigJointAngles } from './animationRig';
import {
  drawDrZackSpriteFrame,
  isDrZackSpriteReady,
  preloadDrZackSheets,
} from './drzackSprites';
import {
  drawJaouharaSpriteFrame,
  isJaouharaSpriteReady,
  preloadJaouharaSheets,
} from './jaouharaSprites';
import {
  drawFighterCutoutFrame,
  ensureFighterCutoutLoaded,
  hasFighterCutout,
  isFighterCutoutReady,
  preloadAllFighterCutouts,
} from './fighterCutouts';
import {
  buildFighterHeadSprite,
  buildPortraitHeadSprite,
  drawArticulatedMartialFighter,
} from './fighterPainter';
import { FIGHTERS, getFighter } from './fighters';
import {
  computeDirectionalShadow,
  getStageLightingProfile,
  hexToRgb01,
  PointLight2D,
  StageLightingProfile,
} from './graphicsProfile';
import { getOrBakeStagePBRMaps, StagePBRTextureSet } from './pbrTextures';
import { ALL_STAGES } from './stages';
import { FighterDef, FighterRuntime, ProjectileRuntime, StageDef } from './types';

// Caches for user portraits, extracted fighter heads, tinted afterimages, and painted stages
const portraitCache = new Map<string, HTMLImageElement>();
const stageBgCache = new Map<string, HTMLImageElement>();
const spriteCanvasCache = new Map<string, HTMLCanvasElement>();
const headSpriteCache = new Map<string, HTMLCanvasElement>();
const spriteGhostCache = new Map<string, HTMLCanvasElement>();
const spriteLoadingSet = new Set<string>();

/**
 * Strips the solid bright magenta (#FF00FF) studio background from a generated character sprite
 * using border + interior-pocket flood fill, 2-pass edge despill (eliminating JPEG pink fringe),
 * and tight auto-crop so the fighter's boots rest cleanly on the bottom pixel row.
 */
function processChromaSprite(
  img: HTMLImageElement,
  tintColor: string
): { sprite: HTMLCanvasElement; ghost: HTMLCanvasElement } | null {
  if (typeof document === 'undefined' || img.naturalWidth === 0 || img.naturalHeight === 0) {
    return null;
  }

  const targetH = 512;
  const targetW = Math.max(1, Math.round((img.naturalWidth / img.naturalHeight) * targetH));
  const work = document.createElement('canvas');
  work.width = targetW;
  work.height = targetH;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  if (!wctx) return null;

  wctx.drawImage(img, 0, 0, targetW, targetH);
  const imgData = wctx.getImageData(0, 0, targetW, targetH);
  const d = imgData.data;
  const total = targetW * targetH;
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  // Magenta detector tuned for #FF00FF with JPEG compression tolerance
  const isMagenta = (idx: number): boolean => {
    const o = idx * 4;
    const r = d[o];
    const g = d[o + 1];
    const b = d[o + 2];
    const minRB = r < b ? r : b;
    return (minRB > 125 && minRB - g > 38) || (r > 180 && b > 150 && g < 120);
  };

  const isPureMagentaCore = (idx: number): boolean => {
    const o = idx * 4;
    return d[o] > 195 && d[o + 2] > 195 && d[o + 1] < 80;
  };

  const enqueue = (idx: number) => {
    if (!visited[idx]) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // Seed BFS from all 4 outer edges + any pure magenta enclosed pockets (between legs / arms)
  for (let x = 0; x < targetW; x++) {
    if (isMagenta(x)) enqueue(x);
    const bot = (targetH - 1) * targetW + x;
    if (isMagenta(bot)) enqueue(bot);
  }
  for (let y = 0; y < targetH; y++) {
    const left = y * targetW;
    if (isMagenta(left)) enqueue(left);
    const right = y * targetW + (targetW - 1);
    if (isMagenta(right)) enqueue(right);
  }
  for (let i = 0; i < total; i++) {
    if (!visited[i] && isPureMagentaCore(i)) {
      enqueue(i);
    }
  }

  // Flood fill contiguous magenta background
  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % targetW;
    const cy = (cur - cx) / targetW;
    if (cx > 0) {
      const n = cur - 1;
      if (!visited[n] && isMagenta(n)) enqueue(n);
    }
    if (cx < targetW - 1) {
      const n = cur + 1;
      if (!visited[n] && isMagenta(n)) enqueue(n);
    }
    if (cy > 0) {
      const n = cur - targetW;
      if (!visited[n] && isMagenta(n)) enqueue(n);
    }
    if (cy < targetH - 1) {
      const n = cur + targetW;
      if (!visited[n] && isMagenta(n)) enqueue(n);
    }
  }

  // Apply transparency to background pixels
  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      d[i * 4 + 3] = 0;
    }
  }

  // 2-Pass Anti-Aliased Edge Fringe Despill (eliminates JPEG pink halo along black comic outlines)
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < targetH - 1; y++) {
      for (let x = 1; x < targetW - 1; x++) {
        const i = y * targetW + x;
        const o = i * 4;
        if (d[o + 3] === 0) continue;
        const touchesTransparent =
          d[(i - 1) * 4 + 3] < 180 ||
          d[(i + 1) * 4 + 3] < 180 ||
          d[(i - targetW) * 4 + 3] < 180 ||
          d[(i + targetW) * 4 + 3] < 180;
        if (!touchesTransparent) continue;

        const r = d[o];
        const g = d[o + 1];
        const b = d[o + 2];
        const spill = (r + b) * 0.5 - g;
        if (spill > 24) {
          if (pass === 0 && spill > 52) {
            d[o + 3] = 0;
          } else {
            // Clamp magenta fringe down to neutral dark comic outline
            const neutral = Math.max(10, Math.min(g, 38));
            d[o] = neutral;
            d[o + 1] = neutral;
            d[o + 2] = neutral;
            d[o + 3] = Math.round(d[o + 3] * (pass === 0 ? 0.65 : 0.85));
          }
        }
      }
    }
  }

  wctx.putImageData(imgData, 0, 0);

  // Compute tight bounding box of visible fighter pixels so boots sit flush on FLOOR_Y
  let minX = targetW;
  let minY = targetH;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      if (d[(y * targetW + x) * 4 + 3] > 32) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) return null;

  const pad = 4;
  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(targetW - cropX, maxX - minX + pad * 2 + 1);
  const cropH = Math.min(targetH - cropY, maxY - minY + pad * 2 + 1);

  const sprite = document.createElement('canvas');
  sprite.width = cropW;
  sprite.height = cropH;
  const sctx = sprite.getContext('2d');
  if (!sctx) return null;
  sctx.drawImage(work, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  // Create a pre-tinted elemental ghost canvas for ultra-fast Drive Impact / Dash afterimages
  const ghost = document.createElement('canvas');
  ghost.width = cropW;
  ghost.height = cropH;
  const gctx = ghost.getContext('2d');
  if (gctx) {
    gctx.drawImage(sprite, 0, 0);
    gctx.globalCompositeOperation = 'source-in';
    gctx.fillStyle = tintColor;
    gctx.fillRect(0, 0, cropW, cropH);
  }

  // Slice the clean chroma-keyed sprite into 6 articulated body-part textures
  // (head, torso, backArm, frontArm, backLeg, frontLeg) with soft joint-collar overlap
  // so every limb moves, punches, kicks, and headbutts independently with zero seams!
  return { sprite, ghost };
}

function ensureFighterSpriteLoaded(def: FighterDef): void {
  if (typeof window === 'undefined') return;
  if (headSpriteCache.has(def.id)) return;

  if (!def.spriteUrl) {
    // New custom portrait PNG fighters (Badr, Zineb, DrZack, Rania):
    // If portraitCache already loaded the PNG, build the head oval synchronously on frame 1!
    const cached = portraitCache.get(def.id);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      const head = buildPortraitHeadSprite(cached, def.id);
      if (head) {
        headSpriteCache.set(def.id, head);
        return;
      }
    }
    if (spriteLoadingSet.has(def.id)) return;
    spriteLoadingSet.add(def.id);
    const pImg = new Image();
    pImg.crossOrigin = 'anonymous';
    const buildNow = () => {
      const head = buildPortraitHeadSprite(pImg, def.id);
      if (head) {
        headSpriteCache.set(def.id, head);
      }
      spriteLoadingSet.delete(def.id);
    };
    pImg.onload = buildNow;
    pImg.onerror = () => {
      spriteLoadingSet.delete(def.id);
    };
    pImg.src = def.portraitUrl;
    if (pImg.complete && pImg.naturalWidth > 0) {
      buildNow();
    }
    return;
  }

  if (spriteLoadingSet.has(def.id)) return;
  spriteLoadingSet.add(def.id);

  const sImg = new Image();
  sImg.crossOrigin = 'anonymous';
  const buildChroma = () => {
    const processed = processChromaSprite(sImg, def.palette.primary);
    if (processed) {
      spriteCanvasCache.set(def.id, processed.sprite);
      spriteGhostCache.set(def.id, processed.ghost);
      const head = buildFighterHeadSprite(processed.sprite, def.id);
      if (head) {
        headSpriteCache.set(def.id, head);
      }
    }
    spriteLoadingSet.delete(def.id);
  };
  sImg.onload = buildChroma;
  sImg.onerror = () => {
    const cached = portraitCache.get(def.id);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      const head = buildPortraitHeadSprite(cached, def.id);
      if (head) headSpriteCache.set(def.id, head);
    }
    spriteLoadingSet.delete(def.id);
  };
  sImg.src = def.spriteUrl;
  if (sImg.complete && sImg.naturalWidth > 0) {
    buildChroma();
  }
}

export function preloadMatchFighters(p1FighterId: string, p2FighterId: string): void {
  if (typeof window === 'undefined') return;
  if (p1FighterId === 'drzack' || p2FighterId === 'drzack') {
    preloadDrZackSheets();
  }
  if (hasFighterCutout(p1FighterId)) ensureFighterCutoutLoaded(p1FighterId);
  if (hasFighterCutout(p2FighterId)) ensureFighterCutoutLoaded(p2FighterId);
  if (p1FighterId === 'jaouhara' || p2FighterId === 'jaouhara') {
    preloadJaouharaSheets();
  }
  ensureFighterSpriteLoaded(getFighter(p1FighterId));
  ensureFighterSpriteLoaded(getFighter(p2FighterId));
}

export function preloadFighterPortraits(): void {
  if (typeof window === 'undefined') return;
  preloadDrZackSheets();
  preloadJaouharaSheets();
  preloadAllFighterCutouts();

  // Preload lightweight fighter portraits; articulated sprite rigs build lazily on demand for active fighters
  for (const f of FIGHTERS) {
    if (!portraitCache.has(f.id)) {
      const pImg = new Image();
      pImg.crossOrigin = 'anonymous';
      pImg.src = f.portraitUrl;
      portraitCache.set(f.id, pImg);
    }
  }

  // Preload all Moroccan stages plus bonus anime arenas
  for (const s of ALL_STAGES) {
    if (s.backgroundUrl && !stageBgCache.has(s.id)) {
      const bgImg = new Image();
      bgImg.crossOrigin = 'anonymous';
      bgImg.src = s.backgroundUrl;
      stageBgCache.set(s.id, bgImg);
    }
  }
}

interface AmbientDot {
  x: number;
  y: number;
  speed: number;
  size: number;
  phase: number;
}

const ambientDots: AmbientDot[] = Array.from({ length: 75 }, (_, i) => ({
  x: (i * 197) % ARENA_WIDTH,
  y: (i * 113) % FLOOR_Y,
  speed: 26 + (i % 5) * 20,
  size: 2 + (i % 4) * 1.4,
  phase: i * 0.73,
}));

// Smooth dynamic Street Fighter camera framing
let smoothZoom = 1.11;
let smoothFocusX = ARENA_WIDTH * 0.5;
let lastParallaxNorm = 0;

// Reusable offscreen pose scratch buffers for zero-allocation Planar Reflections,
// Soft Directional Cast Shadows, Subsurface Scattering, and Fresnel Rim Light!
const SCRATCH_SIZE = 540;
const SCRATCH_PIVOT_X = 270;
const SCRATCH_PIVOT_Y = 446;

interface FighterScratch {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

let p1Scratch: FighterScratch | null = null;
let p2Scratch: FighterScratch | null = null;
let tintScratch: FighterScratch | null = null;

function createScratch(): FighterScratch | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SCRATCH_SIZE;
  c.height = SCRATCH_SIZE;
  const cctx = c.getContext('2d');
  if (!cctx) return null;
  return { canvas: c, ctx: cctx };
}

function getFighterScratch(slot: 1 | 2): FighterScratch | null {
  if (slot === 1) {
    if (!p1Scratch) p1Scratch = createScratch();
    return p1Scratch;
  }
  if (!p2Scratch) p2Scratch = createScratch();
  return p2Scratch;
}

function getTintScratch(): FighterScratch | null {
  if (!tintScratch) tintScratch = createScratch();
  return tintScratch;
}

function rgb01ToCss(rgb: [number, number, number], alpha: number): string {
  const r = Math.round(rgb[0] * 255);
  const g = Math.round(rgb[1] * 255);
  const b = Math.round(rgb[2] * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function makeTintedSilhouette(src: HTMLCanvasElement, colorCss: string): HTMLCanvasElement | null {
  const ts = getTintScratch();
  if (!ts) return null;
  const tctx = ts.ctx;
  tctx.clearRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
  tctx.globalCompositeOperation = 'source-over';
  tctx.drawImage(src, 0, 0);
  tctx.globalCompositeOperation = 'source-in';
  tctx.fillStyle = colorCss;
  tctx.fillRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
  tctx.globalCompositeOperation = 'source-over';
  return ts.canvas;
}

interface CapturedFighterPose {
  scratch: FighterScratch | null;
  joints: RigJointAngles;
  sk: SkeletonPoints;
  isSheetSprite?: boolean;
}

const ORIGIN_PT = { x: 0, y: 0 };
const NEUTRAL_SHEET_SK: SkeletonPoints = {
  scale: 1,
  pelvis: ORIGIN_PT,
  chest: { x: 0, y: -150 },
  neck: { x: 0, y: -220 },
  head: { x: 0, y: -265 },
  backShoulder: { x: -12, y: -200 },
  backElbow: { x: -24, y: -170 },
  backHand: { x: -10, y: -150 },
  frontShoulder: { x: 10, y: -200 },
  frontElbow: { x: 35, y: -170 },
  frontHand: { x: 58, y: -150 },
  backHip: { x: -8, y: -115 },
  backKnee: { x: -20, y: -60 },
  backFoot: { x: -26, y: 0 },
  frontHip: { x: 8, y: -115 },
  frontKnee: { x: 18, y: -60 },
  frontFoot: { x: 22, y: 0 },
  spineWorldAngle: 0,
  headWorldAngle: 0,
  backUpperArmAngle: 0,
  backForearmAngle: 0,
  frontUpperArmAngle: 0,
  frontForearmAngle: 0,
  backThighAngle: 0,
  backShinAngle: 0,
  frontThighAngle: 0,
  frontShinAngle: 0,
};

function captureFighterPose(
  f: FighterRuntime,
  t: number,
  rigNamespace: string,
  opponent?: { x: number; y: number },
  introOptions?: { isIntro?: boolean; introProgress?: number }
): CapturedFighterPose {
  const def = getFighter(f.fighterId);
  const scratch = getFighterScratch(f.slot);

  // DrZack uses exact attached sprite sheets (idle, punch, kick, hado) instead of the puppet rig
  if (f.fighterId === 'drzack' && scratch) {
    const sctx = scratch.ctx;
    sctx.clearRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
    sctx.save();
    sctx.translate(SCRATCH_PIVOT_X, SCRATCH_PIVOT_Y);
    const drewSheet = drawDrZackSpriteFrame(sctx, f, getFighterDisplayHeight('drzack'), t);
    sctx.restore();
    if (drewSheet) {
      return {
        scratch,
        joints: createNeutralJoints(),
        sk: NEUTRAL_SHEET_SK,
        isSheetSprite: true,
      };
    }
  }

  // 6-frame chroma-green WebP sprite sheets for Zahra, Riyad, Malak, Zineb, Simo, Hamada, Rania, Zakaria, Mehdi, Badr
  if (hasFighterCutout(f.fighterId) && scratch) {
    const sctx = scratch.ctx;
    sctx.clearRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
    sctx.save();
    sctx.translate(SCRATCH_PIVOT_X, SCRATCH_PIVOT_Y);
    const drewCutout = drawFighterCutoutFrame(
      sctx,
      f,
      getFighterDisplayHeight(f.fighterId),
      t,
      introOptions
    );
    sctx.restore();
    if (drewCutout) {
      return {
        scratch,
        joints: createNeutralJoints(),
        sk: NEUTRAL_SHEET_SK,
        isSheetSprite: true,
      };
    }
  }

  // Jaouhara uses her dedicated multi-action sprite sheets (idle, walk, punch, kick, hado)
  if (f.fighterId === 'jaouhara' && scratch) {
    const sctx = scratch.ctx;
    sctx.clearRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
    sctx.save();
    sctx.translate(SCRATCH_PIVOT_X, SCRATCH_PIVOT_Y);
    const drewSheet = drawJaouharaSpriteFrame(sctx, f, getFighterDisplayHeight('jaouhara'), t);
    sctx.restore();
    if (drewSheet) {
      return {
        scratch,
        joints: createNeutralJoints(),
        sk: NEUTRAL_SHEET_SK,
        isSheetSprite: true,
      };
    }
  }

  ensureFighterSpriteLoaded(def);
  const headCanvas = headSpriteCache.get(f.fighterId);
  if (!scratch) {
    // Headless/SSR safety fallback
    const dummy = document.createElement('canvas');
    const dctx = dummy.getContext('2d')!;
    const out = drawArticulatedMartialFighter(dctx, f, def, headCanvas, t, rigNamespace, opponent);
    return { scratch: null, ...out };
  }
  const sctx = scratch.ctx;
  sctx.clearRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
  sctx.save();
  sctx.translate(SCRATCH_PIVOT_X, SCRATCH_PIVOT_Y);
  const out = drawArticulatedMartialFighter(sctx, f, def, headCanvas, t, rigNamespace, opponent);
  sctx.restore();
  return { scratch, ...out };
}

export const FIGHTER_SPRITE_CANVAS_SIZE = SCRATCH_SIZE;
export const FIGHTER_SPRITE_PIVOT_Y = 504;

const INTRO_TOTAL_SEC = 1.25;

/**
 * Renders a single fighter (sprite sheet for DrZack/Jaouhara/cutouts, articulated puppet fallback)
 * onto a transparent 540x540 canvas anchored strictly at bottom-center feet (270, 504),
 * flipped horizontally when facing left. Used by the 2.5D Three.js fighter sprite planes.
 */
export function renderFighterSpriteToCanvas(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  t: number,
  rigNamespace: string,
  opponent?: { x: number; y: number },
  matchPhase?: CombatSimulation['phase'],
  phaseTimer = 0
): void {
  const def = getFighter(f.fighterId);
  const targetH = getFighterDisplayHeight(f.fighterId);
  const isIntro = matchPhase === 'intro';
  const introProgress = isIntro
    ? Math.max(0, Math.min(1, 1 - phaseTimer / INTRO_TOTAL_SEC))
    : 0;
  const pose = captureFighterPose(f, t, rigNamespace, opponent, { isIntro, introProgress });
  const isAttack = f.state === 'attack' && f.activeMove !== null;
  const isSpecialCast =
    isAttack &&
    (f.activeMove === 'special1' || f.activeMove === 'special2' || f.activeMove === 'ultimate');
  const isKick = isAttack && f.activeMove === 'heavy';

  ctx.clearRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
  ctx.save();
  ctx.translate(SCRATCH_SIZE * 0.5, FIGHTER_SPRITE_PIVOT_Y);
  ctx.scale(f.facing, 1);

  if (pose.scratch) {
    // Draw clean keyed fighter pose aligned at feet (0, 0)
    ctx.drawImage(pose.scratch.canvas, -SCRATCH_PIVOT_X, -SCRATCH_PIVOT_Y);

    // Subtle crisp hit-impact flash when taking damage (sheet sprites already tint hitstun)
    if (f.hitFlashTimer > 0 && !pose.isSheetSprite) {
      const flashAlpha = Math.min(0.48, f.hitFlashTimer * 3.8);
      const hitSil = makeTintedSilhouette(
        pose.scratch.canvas,
        `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`
      );
      if (hitSil) {
        ctx.drawImage(hitSil, -SCRATCH_PIVOT_X, -SCRATCH_PIVOT_Y);
      }
    }

    // Crisp element-matched crescent kick slash arc on heavy (kick) strikes
    if (isKick) {
      drawFighterKickArcVfx(ctx, def, targetH, f.moveTimer, t);
    }

    // Power-themed Signature VFX right BEHIND the fighter during Round Entrance & Hadouken/Specials!
    if (isSpecialCast && f.activeMove) {
      const isMajor = f.activeMove === 'special2' || f.activeMove === 'ultimate';
      const burstProgress = Math.min(1, f.moveTimer / (isMajor ? 0.34 : 0.24));
      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      const castGlow = ctx.createRadialGradient(0, -targetH * 0.52, 14, 0, -targetH * 0.52, isMajor ? 185 : 148);
      castGlow.addColorStop(0, def.element === 'silk' ? 'rgba(9,11,16,0.58)' : `${def.palette.primary}99`);
      castGlow.addColorStop(0.55, `${def.palette.glow}42`);
      castGlow.addColorStop(1, `${def.palette.primary}00`);
      ctx.fillStyle = castGlow;
      ctx.beginPath();
      ctx.arc(0, -targetH * 0.52, isMajor ? 185 : 148, 0, Math.PI * 2);
      ctx.fill();
      drawFighterSignaturePowerVfx(ctx, def, f.activeMove, f.facing, targetH, t, burstProgress);
      ctx.restore();
    } else if (isIntro) {
      const env = Math.sin(introProgress * Math.PI);
      if (env > 0.04) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-over';
        ctx.globalAlpha = Math.min(0.92, env * 1.15);
        const introGlow = ctx.createRadialGradient(0, -targetH * 0.5, 16, 0, -targetH * 0.5, 172);
        introGlow.addColorStop(0, def.element === 'silk' ? 'rgba(9,11,16,0.6)' : `${def.palette.primary}8A`);
        introGlow.addColorStop(0.55, `${def.palette.glow}38`);
        introGlow.addColorStop(1, `${def.palette.primary}00`);
        ctx.fillStyle = introGlow;
        ctx.beginPath();
        ctx.arc(0, -targetH * 0.5, 172, 0, Math.PI * 2);
        ctx.fill();
        drawFighterSignaturePowerVfx(ctx, def, 'special2', f.facing, targetH, t, introProgress);
        ctx.restore();
      }
    }

    // Subtle elemental aura glow behind charged/fury fighter without washing out sprite art
    if (f.furyActive || f.orbBoostTimer > 0 || f.ex >= 100) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      const glowColor = f.furyActive ? '#F97316' : def.palette.primary;
      const g = ctx.createRadialGradient(0, -170, 18, 0, -170, 155);
      g.addColorStop(0, `${glowColor}88`);
      g.addColorStop(0.55, `${glowColor}30`);
      g.addColorStop(1, `${glowColor}00`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, -170, 155, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Exports real-time stage PBR texture maps, lighting profile, dynamic point lights
 * (both fighters + active projectiles), and normalized camera parallax for the GPU shader pass.
 */
export function getStageFramePostData(
  sim: CombatSimulation,
  stage: StageDef
): {
  profile: StageLightingProfile;
  pbr: StagePBRTextureSet | null;
  lights: PointLight2D[];
  parallaxNorm: number;
} {
  const profile = getStageLightingProfile(stage);
  const bgImg = stageBgCache.get(stage.id) ?? null;
  const pbr = getOrBakeStagePBRMaps(stage, bgImg);

  const toScreenNorm = (wx: number, wy: number): [number, number] => {
    const sx = (wx - smoothFocusX) * smoothZoom + ARENA_WIDTH * 0.5;
    const anchorY = FLOOR_Y - 158;
    const sy = (wy - anchorY) * smoothZoom + anchorY;
    return [sx / ARENA_WIDTH, sy / ARENA_HEIGHT];
  };

  const lights: PointLight2D[] = [];
  for (const f of [sim.p1, sim.p2]) {
    const def = getFighter(f.fighterId);
    const isAttack = f.state === 'attack' && f.activeMove !== null;
    const isPowered = f.furyActive || f.orbBoostTimer > 0 || f.ex >= 100 || isAttack;
    const [lx, ly] = toScreenNorm(f.x, f.y - 165);
    lights.push({
      x: lx,
      y: ly,
      color: hexToRgb01(f.furyActive ? '#F97316' : def.palette.primary),
      radius: isPowered ? 0.38 : 0.24,
      intensity: f.furyActive ? 0.95 : isAttack ? 0.72 : f.ex >= 100 ? 0.58 : 0.28,
    });
  }
  const projLimit = Math.min(4, sim.projectiles.length);
  for (let i = 0; i < projLimit; i++) {
    const pr = sim.projectiles[i];
    const [px, py] = toScreenNorm(pr.x, pr.y);
    lights.push({
      x: px,
      y: py,
      color: hexToRgb01(pr.color),
      radius: pr.isSuper ? 0.44 : 0.3,
      intensity: pr.isSuper ? 1.1 : 0.78,
    });
  }

  return { profile, pbr, lights, parallaxNorm: lastParallaxNorm };
}

export function renderArenaFrame(
  ctx: CanvasRenderingContext2D,
  sim: CombatSimulation,
  stage: StageDef,
  timeSec: number,
  rigNamespace = 'arena'
): void {
  ensureStageBackdropLoaded(stage);
  const profile = getStageLightingProfile(stage);

  ctx.save();

  // Dynamic Street Fighter camera zoom & tracking
  const separation = Math.abs(sim.p1.x - sim.p2.x);
  const targetZoom = sim.superCutIn
    ? 1.06
    : Math.max(1.06, Math.min(1.18, 1.2 - (separation / ARENA_WIDTH) * 0.16));
  const targetFocusX = Math.max(
    ARENA_WIDTH * 0.44,
    Math.min(ARENA_WIDTH * 0.56, (sim.p1.x + sim.p2.x) * 0.5)
  );
  smoothZoom += (targetZoom - smoothZoom) * 0.08;
  smoothFocusX += (targetFocusX - smoothFocusX) * 0.1;

  const shake = sim.shakeTrauma * sim.shakeTrauma * 22;
  const camX = shake > 0.2 ? (Math.random() - 0.5) * 2 * shake : 0;
  const camY = shake > 0.2 ? (Math.random() - 0.5) * 2 * shake : 0;
  const parallax = (smoothFocusX - ARENA_WIDTH * 0.5) * 0.24;
  lastParallaxNorm = (smoothFocusX - ARENA_WIDTH * 0.5) / (ARENA_WIDTH * 0.12);

  const anchorY = FLOOR_Y - 158;
  ctx.translate(ARENA_WIDTH * 0.5 + camX, anchorY + camY);
  ctx.scale(smoothZoom, smoothZoom);
  ctx.translate(-smoothFocusX, -anchorY);

  // 1. High-Res Painted Stage Arena Backdrop
  drawStageBackdrop(ctx, stage, timeSec, parallax);

  // Pre-capture each fighter's articulated pose ONCE into its offscreen scratch buffer
  // so planar reflections, soft directional shadows, SSS, and Fresnel rim all match pixel-for-pixel!
  const isIntro = sim.phase === 'intro';
  const introProgress = isIntro
    ? Math.max(0, Math.min(1, 1 - sim.phaseTimer / INTRO_TOTAL_SEC))
    : 0;
  const introOpts = { isIntro, introProgress };
  const p1Pose = captureFighterPose(sim.p1, timeSec, rigNamespace, sim.p2, introOpts);
  const p2Pose = captureFighterPose(sim.p2, timeSec, rigNamespace, sim.p1, introOpts);

  // 2. True Planar Reflections + Soft Directional Cast Shadows + Contact AO + Elemental Floor Glow
  drawFighterPlanarReflection(ctx, sim.p1, p1Pose.scratch, profile, timeSec);
  drawFighterPlanarReflection(ctx, sim.p2, p2Pose.scratch, profile, timeSec);
  drawProjectilePlanarReflection(ctx, sim, profile, timeSec);
  drawSoftDirectionalShadow(ctx, sim.p1, p1Pose.scratch, profile);
  drawSoftDirectionalShadow(ctx, sim.p2, p2Pose.scratch, profile);
  drawFloorLightAndShadow(ctx, sim.p1, timeSec);
  drawFloorLightAndShadow(ctx, sim.p2, timeSec);
  drawProjectileFloorGlow(ctx, sim);
  drawGroundRunDust(ctx, sim.p1, timeSec);
  drawGroundRunDust(ctx, sim.p2, timeSec);

  // 3. Drive-Impact / Dash / Teleport Portal Afterimage Trails
  drawSpriteAfterimages(ctx, sim.p1, timeSec);
  drawSpriteAfterimages(ctx, sim.p2, timeSec);

  // 4. Fluid Characters with Subsurface Scattering & Fresnel Rim Light
  if (sim.p1.state === 'attack' && sim.p2.state !== 'attack') {
    drawStreetFighterSprite(ctx, sim.p2, timeSec, p2Pose, profile, sim.p1, introOpts);
    drawStreetFighterSprite(ctx, sim.p1, timeSec, p1Pose, profile, sim.p2, introOpts);
  } else {
    drawStreetFighterSprite(ctx, sim.p1, timeSec, p1Pose, profile, sim.p2, introOpts);
    drawStreetFighterSprite(ctx, sim.p2, timeSec, p2Pose, profile, sim.p1, introOpts);
  }

  // 5. High-Impact Elemental Projectiles & Waves
  for (const pr of sim.projectiles) {
    drawProjectile(ctx, pr, timeSec);
  }

  // 5b. Contested Moroccan Arena Orbs (Atay +EX / Argan +HP / Atlas Flame Boost)
  if (sim.arenaOrbs && sim.arenaOrbs.length > 0) {
    drawArenaOrbs(ctx, sim, timeSec);
  }

  // 6. Pooled Impact Particles, Shards & Shockwaves
  drawParticles(ctx, sim);

  // 7. Ambient Foreground Weather
  drawWeather(ctx, stage, timeSec);

  // 8. Floating Comic Impact Callouts
  drawCallouts(ctx, sim);

  ctx.restore();

  // --- SCREEN-SPACE CINEMATIC STREET FIGHTER OVERLAYS ---

  // 9. Dramatic Comic Speedlines & Brief Rim Flash during Heavy Hitstop or KO Slow-Mo
  if (sim.hitstopTimer > 0.025 || sim.phase === 'ko') {
    const flashCol = sim.phase === 'ko' ? '#EF4444' : '#FACC15';
    drawEdgeSpeedlines(ctx, flashCol, sim.phase === 'ko' ? 0.48 : 0.38, timeSec);
    if (sim.hitstopTimer > 0.045) {
      const fAlpha = Math.min(0.18, (sim.hitstopTimer - 0.045) * 2.4);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 240, 180, ${fAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.restore();
    }
  }

  // 10. Subtle Cinematic Broadcast Vignette & Low-HP Danger Pulse
  const lowHp = Math.min(sim.p1.hp / sim.p1.maxHp, sim.p2.hp / sim.p2.maxHp);
  const cvg = ctx.createRadialGradient(
    ARENA_WIDTH * 0.5,
    ARENA_HEIGHT * 0.48,
    ARENA_WIDTH * 0.34,
    ARENA_WIDTH * 0.5,
    ARENA_HEIGHT * 0.5,
    ARENA_WIDTH * 0.7
  );
  cvg.addColorStop(0, 'rgba(0,0,0,0)');
  if (lowHp < 0.25 && sim.phase === 'fight') {
    const pulse = 0.16 + Math.sin(timeSec * 8.5) * 0.07;
    cvg.addColorStop(1, `rgba(220, 38, 38, ${pulse.toFixed(3)})`);
  } else {
    // Crisp, light anime vignette so bright daylight/emerald stages stay luminous
    const vigAlpha = stage.theme === 'planet_green' || stage.theme === 'chefchaouen' || stage.theme === 'dakhla' ? 0.12 : 0.2;
    cvg.addColorStop(1, `rgba(4, 6, 12, ${vigAlpha})`);
  }
  ctx.fillStyle = cvg;
  ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

  // 11. Street Fighter 6 EX Super Art Cut-In Splash
  if (sim.superCutIn) {
    drawSuperCutIn(ctx, sim.superCutIn, timeSec);
  }
}

function ensureStageBackdropLoaded(stage: StageDef): void {
  if (typeof window === 'undefined' || !stage.backgroundUrl) return;
  if (!stageBgCache.has(stage.id)) {
    const bgImg = new Image();
    bgImg.crossOrigin = 'anonymous';
    bgImg.src = stage.backgroundUrl;
    stageBgCache.set(stage.id, bgImg);
  }
}

function drawStageBackdrop(
  ctx: CanvasRenderingContext2D,
  stage: StageDef,
  t: number,
  parallax: number
) {
  ensureStageBackdropLoaded(stage);
  const bgImg = stageBgCache.get(stage.id);
  if (bgImg && bgImg.complete && bgImg.naturalWidth > 0) {
    // Draw the generated 16:9 Street Fighter stage artwork with smooth parallax overscan
    const overscanW = ARENA_WIDTH * 1.14;
    const overscanH = ARENA_HEIGHT * 1.08;
    const drawX = (ARENA_WIDTH - overscanW) * 0.5 - parallax;
    const drawY = (ARENA_HEIGHT - overscanH) * 0.5 - 6;
    ctx.drawImage(bgImg, drawX, drawY, overscanW, overscanH);

    const isAnimeDaylight =
      stage.theme === 'planet_green' ||
      stage.theme === 'chefchaouen' ||
      stage.theme === 'dakhla' ||
      stage.theme === 'waterfall_shrine' ||
      stage.theme === 'snow_temple';

    // Special live Twin Suns corona halos & rippling turf streaks on Emerald Planet
    if (stage.theme === 'planet_green') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sunPulse = 0.92 + Math.sin(t * 2.1) * 0.08;
      // Main sun (~35.8%, 22.4% of artwork) and companion sun (~24.2%, 27.6%)
      const suns = [
        { x: drawX + overscanW * 0.358, y: drawY + overscanH * 0.224, r: 118 * sunPulse, a: 0.36 },
        { x: drawX + overscanW * 0.242, y: drawY + overscanH * 0.276, r: 58 * sunPulse, a: 0.28 },
      ];
      for (const sun of suns) {
        const sg = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, sun.r);
        sg.addColorStop(0, `rgba(255, 255, 210, ${sun.a.toFixed(2)})`);
        sg.addColorStop(0.45, `rgba(254, 240, 138, ${(sun.a * 0.5).toFixed(2)})`);
        sg.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sun.x, sun.y, sun.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Crisp animated anime breeze ribbons along the battle plane
      ctx.save();
      ctx.lineCap = 'round';
      for (let w = 0; w < 6; w++) {
        const wx = ((w * 255 + t * (92 + (w % 3) * 28)) % (ARENA_WIDTH + 220)) - 110;
        const wy = FLOOR_Y - 16 - (w % 3) * 18 + Math.sin(t * 3.4 + w) * 6;
        const len = 38 + (w % 3) * 18;
        ctx.strokeStyle = 'rgba(224, 248, 255, 0.24)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + len, wy - 2);
        ctx.stroke();
      }
      ctx.restore();
    } else if (!isAnimeDaylight) {
      // Volumetric diagonal cinematic light shafts for dramatic evening/interior arenas
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sunBloom = ctx.createRadialGradient(
        ARENA_WIDTH * 0.5 - parallax * 0.3,
        FLOOR_Y * 0.28,
        20,
        ARENA_WIDTH * 0.5 - parallax * 0.3,
        FLOOR_Y * 0.28,
        420
      );
      sunBloom.addColorStop(0, `${stage.accentColor}22`);
      sunBloom.addColorStop(0.45, `${stage.accentColor}0E`);
      sunBloom.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sunBloom;
      ctx.fillRect(-160, -40, ARENA_WIDTH + 320, FLOOR_Y + 80);

      for (let i = 0; i < 3; i++) {
        const sway = Math.sin(t * 0.65 + i * 2.1) * 40;
        const sx = 200 + i * 360 + sway - parallax * 0.45;
        const shaft = ctx.createLinearGradient(sx, 0, sx + 120, FLOOR_Y + 45);
        shaft.addColorStop(0, `${stage.accentColor}00`);
        shaft.addColorStop(0.28, `${stage.accentColor}16`);
        shaft.addColorStop(0.76, `${stage.accentColor}09`);
        shaft.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = shaft;
        ctx.beginPath();
        ctx.moveTo(sx - 50, -30);
        ctx.lineTo(sx + 58, -30);
        ctx.lineTo(sx + 210, FLOOR_Y + 45);
        ctx.lineTo(sx + 40, FLOOR_Y + 45);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Light horizon glow band so the fighting plane breathes without muting painted artwork
    const pulse = (isAnimeDaylight ? 0.06 : 0.09) + Math.sin(t * 2.2) * 0.025;
    const rim = ctx.createLinearGradient(0, FLOOR_Y - 120, 0, FLOOR_Y + 75);
    rim.addColorStop(0, 'rgba(0,0,0,0)');
    rim.addColorStop(0.62, `${stage.accentColor}${Math.round(pulse * 255).toString(16).padStart(2, '0')}`);
    rim.addColorStop(0.74, isAnimeDaylight ? 'rgba(255,255,245,0.08)' : 'rgba(255,248,225,0.10)');
    rim.addColorStop(1, isAnimeDaylight ? 'rgba(5, 18, 34, 0.14)' : 'rgba(5, 7, 12, 0.28)');
    ctx.fillStyle = rim;
    ctx.fillRect(-160, FLOOR_Y - 120, ARENA_WIDTH + 320, 210);

    // Subtle twinkling airborne pollen/ki specks catching sunlight
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let m = 0; m < 16; m++) {
      const mx = ((m * 149 + t * (15 + (m % 3) * 7)) % (ARENA_WIDTH + 160)) - 80;
      const my = FLOOR_Y - 18 - ((t * (16 + (m % 4) * 6) + m * 57) % 290);
      const twinkle = 0.14 + Math.sin(t * 3.8 + m * 1.7) * 0.1;
      const r = 1.4 + (m % 3) * 0.75;
      const speckColor = stage.theme === 'planet_green' ? '#FEF08A' : stage.accentColor;
      ctx.fillStyle = `${speckColor}${Math.round(Math.max(0.05, twinkle) * 255).toString(16).padStart(2, '0')}`;
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, Math.PI * 2);
      ctx.fill();
      if (m % 5 === 0 && twinkle > 0.18) {
        ctx.fillStyle = `rgba(255, 252, 235, ${(twinkle * 1.1).toFixed(2)})`;
        ctx.fillRect(mx - r * 2.1, my - 0.5, r * 4.2, 1.0);
        ctx.fillRect(mx - 0.5, my - r * 2.1, 1.0, r * 4.2);
      }
    }
    ctx.restore();

    // Gentle top/bottom readability gradients (much lighter so painted sky & ground shine brightly!)
    const topGrad = ctx.createLinearGradient(0, 0, 0, 128);
    topGrad.addColorStop(0, isAnimeDaylight ? 'rgba(5, 16, 12, 0.28)' : 'rgba(5, 7, 14, 0.44)');
    topGrad.addColorStop(1, 'rgba(5, 7, 14, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(-160, -40, ARENA_WIDTH + 320, 168);

    const botGrad = ctx.createLinearGradient(0, FLOOR_Y + 36, 0, ARENA_HEIGHT + 40);
    botGrad.addColorStop(0, 'rgba(5, 7, 14, 0)');
    botGrad.addColorStop(1, isAnimeDaylight ? 'rgba(5, 14, 24, 0.22)' : 'rgba(5, 7, 14, 0.34)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(-160, FLOOR_Y + 36, ARENA_WIDTH + 320, ARENA_HEIGHT - FLOOR_Y + 40);
    return;
  }

  // Instant clean gradient fallback while stage image loads (< 100ms)
  const sky = ctx.createLinearGradient(0, -40, 0, FLOOR_Y);
  sky.addColorStop(0, stage.skyTop);
  sky.addColorStop(0.55, stage.skyMid);
  sky.addColorStop(1, stage.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(-160, -80, ARENA_WIDTH + 320, FLOOR_Y + 120);

  const floorGrad = ctx.createLinearGradient(0, FLOOR_Y, 0, ARENA_HEIGHT + 60);
  floorGrad.addColorStop(0, stage.floorTop);
  floorGrad.addColorStop(1, '#07090F');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(-180, FLOOR_Y, ARENA_WIDTH + 360, ARENA_HEIGHT - FLOOR_Y + 90);
}

function getFighterDisplayHeight(fighterId: string): number {
  if (fighterId === 'badr') return 365;
  if (fighterId === 'hamada') return 358;
  if (fighterId === 'riyad') return 290;
  if (fighterId === 'mehdi' || fighterId === 'zakaria' || fighterId === 'simo' || fighterId === 'drzack') {
    return 348;
  }
  return 336;
}

function drawProjectileFloorGlow(ctx: CanvasRenderingContext2D, sim: CombatSimulation) {
  if (sim.projectiles.length === 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const pr of sim.projectiles) {
    const heightRatio = Math.max(0.25, 1 - Math.abs(FLOOR_Y - pr.y) / 360);
    const rx = (pr.isSuper ? 148 : 94) * (0.75 + heightRatio * 0.35);
    const ry = rx * 0.24;
    const pg = ctx.createRadialGradient(pr.x, FLOOR_Y + 5, 6, pr.x, FLOOR_Y + 5, rx);
    pg.addColorStop(0, `${pr.color}${Math.round(0.5 * heightRatio * 255).toString(16).padStart(2, '0')}`);
    pg.addColorStop(0.5, `${pr.glow}${Math.round(0.22 * heightRatio * 255).toString(16).padStart(2, '0')}`);
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(pr.x, FLOOR_Y + 5, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * True Planar Floor Reflection: Mirrors each fighter's actual animated pose beneath the floor plane,
 * modulated by stage gloss/roughness, with horizontal sinusoidal water ripples on water/lagoon stages!
 */
function drawFighterPlanarReflection(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  scratch: FighterScratch | null,
  profile: StageLightingProfile,
  t: number
) {
  const altitude = Math.max(0, FLOOR_Y - f.y);
  const heightRatio = Math.max(0.14, 1 - altitude / 330);
  const gloss = profile.glossBase * (0.55 + profile.waterStrength * 0.45);
  if (heightRatio <= 0.16 || gloss < 0.18 || !scratch) return;

  ctx.save();
  // Clip cleanly to the floor reflection plane
  ctx.beginPath();
  ctx.rect(-180, FLOOR_Y + 2, ARENA_WIDTH + 360, ARENA_HEIGHT - FLOOR_Y + 60);
  ctx.clip();

  const refScaleY = 0.62 + profile.waterStrength * 0.18;
  const baseAlpha = (0.2 + gloss * 0.28) * heightRatio;
  const reflectOriginY = FLOOR_Y + 2 + altitude * 0.34;

  // Always slice planar reflection into soft fading horizontal strips so BOTH water ripples
  // and glossy marble courtyard reflections dissolve naturally with zero rectangular mask seams!
  const bandCount = profile.waterStrength >= 0.35 ? 12 : 8;
  const srcTop = 90;
  const srcBottom = SCRATCH_PIVOT_Y + 20;
  const srcH = srcBottom - srcTop;
  const bandSrcH = srcH / bandCount;

  for (let i = 0; i < bandCount; i++) {
    // i = 0 near boots (top of reflection), increasing toward head (bottom of reflection)
    const sy = srcBottom - (i + 1) * bandSrcH;
    const frac = i / bandCount;
    const fade = Math.pow(1 - frac, 1.35) * baseAlpha * (profile.waterStrength >= 0.35 ? 1.0 : 0.82);
    if (fade < 0.015) continue;
    const waveX =
      profile.waterStrength >= 0.35
        ? Math.sin(t * 4.4 + i * 0.92 + f.slot * 1.7) * (1.8 + frac * 7.2) * profile.waterStrength
        : 0;
    const destY = reflectOriginY + i * bandSrcH * refScaleY;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(f.x + waveX, destY + bandSrcH * refScaleY);
    ctx.scale(f.facing, -refScaleY);
    ctx.drawImage(
      scratch.canvas,
      0,
      sy,
      SCRATCH_SIZE,
      bandSrcH,
      -SCRATCH_PIVOT_X,
      0,
      SCRATCH_SIZE,
      bandSrcH
    );
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Mirrors bright elemental projectiles onto wet/glossy floor planes as live planar reflections.
 */
function drawProjectilePlanarReflection(
  ctx: CanvasRenderingContext2D,
  sim: CombatSimulation,
  profile: StageLightingProfile,
  t: number
) {
  if (sim.projectiles.length === 0 || profile.glossBase < 0.25) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const pr of sim.projectiles) {
    const alt = Math.max(0, FLOOR_Y - pr.y);
    const ratio = Math.max(0.18, 1 - alt / 320);
    const refY = FLOOR_Y + 14 + alt * 0.24;
    const ripple = profile.waterStrength >= 0.35 ? Math.sin(t * 7 + pr.id) * 5 * profile.waterStrength : 0;
    const rx = (pr.isSuper ? 68 : 42) * (0.85 + ratio * 0.3);
    const ry = rx * 0.36;
    const rg = ctx.createRadialGradient(pr.x + ripple, refY, 4, pr.x + ripple, refY, rx);
    const a = Math.min(0.45, (0.2 + profile.glossBase * 0.28) * ratio);
    rg.addColorStop(0, `${pr.color}${Math.round(a * 255).toString(16).padStart(2, '0')}`);
    rg.addColorStop(0.55, `${pr.glow}${Math.round(a * 110).toString(16).padStart(2, '0')}`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.ellipse(pr.x + ripple, refY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Soft Directional Cast Shadow: Multi-pass penumbra shadow skewed strictly along each stage's
 * key sun direction, stretching and softening as fighters jump into the air!
 */
function drawSoftDirectionalShadow(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  scratch: FighterScratch | null,
  profile: StageLightingProfile
) {
  if (!scratch) return;
  const altitude = Math.max(0, FLOOR_Y - f.y);
  const sh = computeDirectionalShadow(altitude, profile.sunDirX, 1);
  const shadowColor = profile.isDaylight ? 'rgba(10, 22, 34, 0.92)' : 'rgba(10, 8, 16, 0.95)';
  const sil = makeTintedSilhouette(scratch.canvas, shadowColor);
  if (!sil) return;

  ctx.save();
  // Soft layered penumbra offset copies simulate PCF directional shadow softness with zero shadowBlur!
  const layers = sh.blurLayers;
  for (let i = 0; i < layers; i++) {
    const spread = (i - (layers - 1) * 0.5) * (5 + altitude * 0.03);
    const layerAlpha = sh.opacity / (layers * 0.72 + 0.35);
    ctx.save();
    ctx.translate(f.x + spread * 0.85, FLOOR_Y + 6 + (i - 0.5) * 1.6);
    ctx.transform(sh.spreadX, 0, -sh.skewX, sh.scaleY, 0, 0);
    ctx.scale(f.facing, 1);
    ctx.globalAlpha = layerAlpha;
    ctx.drawImage(sil, -SCRATCH_PIVOT_X, -SCRATCH_PIVOT_Y);
    ctx.restore();
  }
  ctx.restore();
}

function drawGroundRunDust(ctx: CanvasRenderingContext2D, f: FighterRuntime, t: number) {
  if (!f.isGrounded || Math.abs(f.vx) < 250) return;
  const dir = f.vx > 0 ? -1 : 1;
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const phase = (t * 9 + i * 0.42 + f.slot) % 1;
    const dx = f.x + dir * (16 + phase * 64 + i * 8);
    const dy = FLOOR_Y + 4 - phase * (10 + i * 4);
    const r = (1 - phase) * (9 + i * 2.5);
    ctx.fillStyle = `rgba(245, 224, 185, ${((1 - phase) * 0.42).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(dx, dy, r * 1.4, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawFloorLightAndShadow(ctx: CanvasRenderingContext2D, f: FighterRuntime, t: number) {
  const def = getFighter(f.fighterId);
  const heightRatio = Math.max(0.32, 1 - (FLOOR_Y - f.y) / 360);
  ctx.save();

  // Soft natural radial contact shadow (zero hard-edged sticker look!)
  const shR = 112 * heightRatio;
  const shGrad = ctx.createRadialGradient(f.x, FLOOR_Y + 6, 8 * heightRatio, f.x, FLOOR_Y + 6, shR);
  shGrad.addColorStop(0, `rgba(10, 12, 18, ${(0.68 * heightRatio).toFixed(2)})`);
  shGrad.addColorStop(0.46, `rgba(12, 14, 20, ${(0.42 * heightRatio).toFixed(2)})`);
  shGrad.addColorStop(0.82, `rgba(12, 14, 20, ${(0.12 * heightRatio).toFixed(2)})`);
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.translate(f.x, FLOOR_Y + 6);
  ctx.scale(1, 0.24);
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.arc(0, 0, shR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Dynamic elemental light pool cast onto stage stone/snow
  const hasFury = f.furyActive || f.orbBoostTimer > 0;
  const glowR = (hasFury ? 148 : f.ex >= 100 ? 132 : 98) * heightRatio;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const fg = ctx.createRadialGradient(f.x, FLOOR_Y + 6, 8, f.x, FLOOR_Y + 6, glowR);
  fg.addColorStop(0, `${hasFury ? '#F97316' : def.palette.primary}52`);
  fg.addColorStop(0.55, `${hasFury ? '#FDE047' : def.palette.glow}22`);
  fg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.ellipse(f.x, FLOOR_Y + 7, glowR, 24 * heightRatio, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Refined subtle stance ring (stronger when EX full or Fury active)
  const pulse = (hasFury ? 0.68 : f.ex >= 100 ? 0.52 : 0.28) + Math.sin(t * (hasFury ? 12 : 6.5) + f.slot) * 0.12;
  const ringColor = hasFury ? '#F97316' : def.palette.primary;
  const rx = (hasFury ? 88 : f.ex >= 100 ? 80 : 72) * heightRatio;
  const ry = (hasFury ? 19 : f.ex >= 100 ? 16 : 14) * heightRatio;
  ctx.strokeStyle = ringColor;
  ctx.globalAlpha = Math.min(0.85, pulse) * heightRatio;
  ctx.lineWidth = hasFury ? 3.5 : 2.2;
  ctx.beginPath();
  ctx.ellipse(f.x, FLOOR_Y + 6, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (f.ex >= 100 || hasFury) {
    for (let k = 0; k < 6; k++) {
      const ang = t * (hasFury ? 5 : 3.2) + (k * Math.PI * 2) / 6;
      const dx = f.x + Math.cos(ang) * (rx + 4);
      const dy = FLOOR_Y + 6 + Math.sin(ang) * (ry + 2);
      ctx.fillStyle = hasFury ? '#FEF08A' : def.palette.secondary;
      ctx.beginPath();
      ctx.arc(dx, dy, 2.8 * heightRatio, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawSpriteAfterimages(ctx: CanvasRenderingContext2D, f: FighterRuntime, t: number) {
  if (f.afterimages.length === 0) return;
  const def = getFighter(f.fighterId);
  const ghostCanvas = spriteGhostCache.get(f.fighterId);
  const targetH = getFighterDisplayHeight(f.fighterId);

  for (const ghost of f.afterimages) {
    ctx.save();
    ctx.translate(ghost.x, ghost.y);

    // Swirling dimensional warp ring on teleport/blink echoes!
    if (f.fighterId === 'riyad' || ghost.alpha > 0.65) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = ghost.alpha * 0.68;
      ctx.strokeStyle = ghost.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, -targetH * 0.45, 36 + (1 - ghost.alpha) * 28, targetH * 0.42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = def.palette.secondary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, -targetH * 0.45, 22 + Math.sin(t * 24) * 5, targetH * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.scale(ghost.facing, 1);
    ctx.globalAlpha = ghost.alpha * 0.56;
    if (f.fighterId === 'drzack' && isDrZackSpriteReady()) {
      drawDrZackSpriteFrame(ctx, f, targetH, t);
    } else if (hasFighterCutout(f.fighterId) && isFighterCutoutReady(f.fighterId)) {
      drawFighterCutoutFrame(ctx, f, targetH, t);
    } else if (f.fighterId === 'jaouhara' && isJaouharaSpriteReady()) {
      drawJaouharaSpriteFrame(ctx, f, targetH, t);
    } else if (ghostCanvas) {
      const drawW = (ghostCanvas.width / ghostCanvas.height) * targetH;
      ctx.drawImage(ghostCanvas, -drawW * 0.5, -targetH + 10, drawW, targetH);
    } else {
      const sg = ctx.createLinearGradient(0, -targetH * 0.85, 0, 0);
      sg.addColorStop(0, `${ghost.color}CC`);
      sg.addColorStop(0.6, `${ghost.color}70`);
      sg.addColorStop(1, `${ghost.color}00`);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.ellipse(0, -targetH * 0.45, 34, targetH * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawStreetFighterSprite(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  t: number,
  pose: CapturedFighterPose,
  profile: StageLightingProfile,
  opponent?: FighterRuntime,
  introOpts?: { isIntro?: boolean; introProgress?: number }
) {
  const def = getFighter(f.fighterId);
  const pal = def.palette;
  const targetH = getFighterDisplayHeight(f.fighterId);
  const { joints, sk, scratch } = pose;

  const isAttack = f.state === 'attack' && f.activeMove !== null;
  const moveSpec = isAttack && f.activeMove ? def.moves[f.activeMove] : null;

  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.scale(f.facing, 1);

  // 1. Radiant Elemental Ki Aura + Stylized Rising Anime Aura Tongues behind character
  const hasFury = f.furyActive || f.orbBoostTimer > 0;
  const auraStrength = hasFury ? 0.85 : f.ex >= 100 ? 0.74 : isAttack ? 0.58 : 0.26;
  const auraR = hasFury ? 174 : f.ex >= 100 ? 158 : isAttack ? 136 : 112;
  const auraColor = hasFury ? '#F97316' : pal.primary;
  const auraGlow = hasFury ? '#FDE047' : pal.glow;
  const aura = ctx.createRadialGradient(0, -targetH * 0.52, 16, 0, -targetH * 0.52, auraR);
  aura.addColorStop(
    0,
    auraColor + Math.round(auraStrength * 165).toString(16).padStart(2, '0')
  );
  aura.addColorStop(0.55, `${auraGlow}32`);
  aura.addColorStop(1, `${auraColor}00`);
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, -targetH * 0.52, auraR, 0, Math.PI * 2);
  ctx.fill();

  drawElementalAuraFlames(ctx, def, hasFury || f.ex >= 100, isAttack, t, targetH);

  // 2. Signature Swirling Elemental Ki Ribbon
  drawElementalKiRibbon(ctx, def, f.ex >= 100 || hasFury, t, f.slot, targetH);

  // 3. Draw the Pre-Captured Articulated Body with Subsurface Scattering & Fresnel Rim Light!
  ctx.save();
  if ((isAttack && moveSpec?.isTeleport) || f.statusEffect === 'haunted') {
    ctx.globalAlpha = 0.68 + Math.sin(t * 28) * 0.2;
  }

  if (scratch) {
    // 3A. Subsurface Scattering (SSS) warm backlit halo offset toward stage sun
    const localSunDir = -profile.sunDirX * f.facing;
    const sssSil = makeTintedSilhouette(
      scratch.canvas,
      rgb01ToCss(profile.sssColor, isAttack || hasFury ? 0.58 : 0.34)
    );
    if (sssSil) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(sssSil, -SCRATCH_PIVOT_X + localSunDir * 3.4, -SCRATCH_PIVOT_Y - 2.2);
      ctx.restore();
    }

    // 3B. Dual-Tone Fresnel Rim Light (key sun grazing contour + opposite opponent elemental bounce!)
    const keyRimSil = makeTintedSilhouette(
      scratch.canvas,
      rgb01ToCss(profile.keyColor, profile.isDaylight ? 0.72 : 0.62)
    );
    if (keyRimSil) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(keyRimSil, -SCRATCH_PIVOT_X + localSunDir * 2.2, -SCRATCH_PIVOT_Y - 1.4);
      ctx.restore();
    }
    const oppCol = opponent ? getFighter(opponent.fighterId).palette.primary : def.palette.primary;
    const oppRimSil = makeTintedSilhouette(
      scratch.canvas,
      `${oppCol}${opponent && opponent.state === 'attack' ? 'C4' : '6E'}`
    );
    if (oppRimSil) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(oppRimSil, -SCRATCH_PIVOT_X - localSunDir * 2.4, -SCRATCH_PIVOT_Y - 0.6);
      ctx.restore();
    }

    // 3C. Crisp Main Fighter Pose (unbleached real face, hair, outfits, and comic outlines!)
    ctx.drawImage(scratch.canvas, -SCRATCH_PIVOT_X, -SCRATCH_PIVOT_Y);
  } else {
    drawArticulatedMartialFighter(ctx, f, def, headSpriteCache.get(f.fighterId), t, 'arena', opponent);
  }

  // 4. Bone-Attached Limb Motion Streaks & Element-Matched Idle Hand Wisps (skip for sheet-based DrZack)
  if (!pose.isSheetSprite) {
    if (joints.strikeIntensity > 0 && joints.extendedLimb !== 'none') {
      drawLimbStrikeExtension(ctx, def, joints.extendedLimb, sk, t);
    } else if (def.element !== 'fire') {
      drawIdleHandWisp(ctx, def, sk.frontHand.x, sk.frontHand.y, t);
    }
  }
  ctx.restore();

  // 5. Rising Elemental Cyclone Column on Anti-Air Shoryuken Uppercuts
  if (joints.extendedLimb === 'uppercut_arm') {
    ctx.save();
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 6;
    for (let ring = 0; ring < 3; ring++) {
      const ry = -60 - ring * 78 - ((t * 420) % 45);
      ctx.beginPath();
      ctx.ellipse(sk.chest.x + 12, ry, 58 + ring * 16, 16, -0.1, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5B. Upgraded Dramatic Arena Power Dome & Unique Signature VFX for ALL 12 Fighters!
  if (isAttack && (f.activeMove === 'special1' || f.activeMove === 'special2' || f.activeMove === 'ultimate')) {
    const isMajor = f.activeMove === 'special2' || f.activeMove === 'ultimate';
    const burstProgress = Math.min(1, f.moveTimer / (isMajor ? 0.34 : 0.24));
    const waveR = (isMajor ? 56 : 38) + burstProgress * (f.activeMove === 'ultimate' ? 225 : isMajor ? 155 : 96);
    const fade = Math.max(0, 1 - burstProgress * (isMajor ? 0.8 : 0.92));
    ctx.save();
    ctx.globalAlpha = fade * (isMajor ? 0.78 : 0.56);
    // Expanding ground elemental shockwave ring
    ctx.strokeStyle = def.element === 'silk' ? '#090B10' : pal.primary;
    ctx.lineWidth = f.activeMove === 'ultimate' ? 10 : isMajor ? 6.5 : 4;
    ctx.beginPath();
    ctx.ellipse(0, 4, waveR, waveR * 0.22, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Secondary white core shock ring
    ctx.strokeStyle = def.element === 'silk' ? '#E4E4E7' : '#FFFFFF';
    ctx.lineWidth = isMajor ? 3.2 : 2;
    ctx.beginPath();
    ctx.ellipse(0, 4, waveR * 0.74, waveR * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (isMajor) {
      // Rising elemental power pillar behind fighter
      const pilGrad = ctx.createLinearGradient(0, 10, 0, -targetH * 1.32);
      pilGrad.addColorStop(0, def.element === 'silk' ? 'rgba(9,11,16,0.62)' : `${pal.primary}88`);
      pilGrad.addColorStop(0.58, def.element === 'silk' ? 'rgba(24,24,27,0.32)' : `${pal.glow}42`);
      pilGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pilGrad;
      ctx.beginPath();
      ctx.roundRect(-waveR * 0.56, -targetH * 1.24, waveR * 1.12, targetH * 1.26, 26);
      ctx.fill();
    }

    drawFighterSignaturePowerVfx(ctx, def, f.activeMove, f.facing, targetH, t, burstProgress);
    ctx.restore();
  } else if (introOpts?.isIntro) {
    const p = introOpts.introProgress ?? 0;
    const env = Math.sin(p * Math.PI);
    if (env > 0.04) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.88, env * 1.1);
      drawFighterSignaturePowerVfx(ctx, def, 'special2', f.facing, targetH, t, p);
      ctx.restore();
    }
  } else if (isAttack && f.activeMove === 'heavy') {
    drawFighterKickArcVfx(ctx, def, targetH, f.moveTimer, t);
  }

  // 6. Street Fighter 6 Parry / Guard Hex Energy Shield right in front of crossed forearms
  if (f.state === 'block') {
    ctx.save();
    const gx = Math.max(sk.frontHand.x, sk.frontElbow.x) + 18;
    const gy = (sk.frontHand.y + sk.chest.y) * 0.5;
    ctx.strokeStyle = '#38BDF8';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(gx, gy, 62, -Math.PI * 0.46, Math.PI * 0.46);
    ctx.stroke();
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(gx, gy, 50, -Math.PI * 0.36, Math.PI * 0.36);
    ctx.stroke();
    ctx.restore();
  }

  // 7. High-Impact Comic Starburst Flash when Struck
  if (f.hitFlashTimer > 0) {
    drawComicImpactStar(ctx, sk.chest.x + 8, sk.chest.y, 64, '#FFFFFF', '#FACC15');
  }

  // 8. 3-SECOND SIGNATURE STATUS VISUAL TRANSFORMATIONS (Ice Cube, Taco Fat Sweat, Stars, Silk, Ink, Lightning, Water, Ghost!)
  if (f.statusEffect && f.statusTimer > 0) {
    drawStatusVisualOverlay(ctx, f, targetH, t);
  }

  // 9. Crisp Floating P1 / P2 Player Arrow + Live Status Countdown Pill right above real head (clamped below top HUD & EX bar)
  const markerY = Math.max(188 - f.y, Math.min(-targetH + 8, sk.head.y - 54));
  const badgeShiftX = Math.max(92 - f.x, Math.min(ARENA_WIDTH - 92 - f.x, 0));
  ctx.scale(f.facing, 1);
  if (f.statusEffect && f.statusTimer > 0) {
    const meta = STATUS_META[f.statusEffect];
    const pillText = `${meta.labelAr} · ${f.statusTimer.toFixed(1)}ث`;
    ctx.save();
    ctx.translate(badgeShiftX, 0);
    ctx.direction = 'rtl';
    ctx.font = '800 13px "Cairo", "Barlow Condensed", sans-serif';
    const tw = Math.max(106, ctx.measureText(pillText).width + 26);
    ctx.fillStyle = meta.bgColor;
    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-tw * 0.5, markerY - 46, tw, 24, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, 0, markerY - 34);
    ctx.restore();
  }

  ctx.fillStyle = f.slot === 1 ? '#F59E0B' : '#38BDF8';
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, markerY);
  ctx.lineTo(-10, markerY - 14);
  ctx.lineTo(10, markerY - 14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

/**
 * Renders a snappy, element-matched crescent kick slash arc during heavy (kick) strikes
 * so every fighter's kick reads dynamically across both 2.5D and 2D arenas.
 */
function drawFighterKickArcVfx(
  ctx: CanvasRenderingContext2D,
  def: FighterDef,
  targetH: number,
  moveTimer: number,
  t: number
): void {
  const progress = Math.max(0, Math.min(1, moveTimer / 0.44));
  if (progress < 0.14 || progress > 0.88) return;
  const localP = (progress - 0.14) / 0.74;
  const alpha = Math.sin(localP * Math.PI);
  const cy = -targetH * 0.46;
  const cx = targetH * 0.16;
  const r = targetH * (0.38 + localP * 0.06);
  const sweepStart = -Math.PI * 0.52 + (1 - localP) * 0.45;
  const sweepEnd = sweepStart + Math.PI * (0.52 + 0.16 * alpha);
  const mainCol = def.element === 'silk' ? '#090B10' : def.palette.primary;
  const accentCol = def.element === 'silk' ? '#E4E4E7' : def.palette.secondary;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.18 + Math.sin(t * 20) * 0.02);
  ctx.lineCap = 'round';

  // Outer energy sweep ribbon
  ctx.globalAlpha = alpha * 0.78;
  ctx.strokeStyle = mainCol;
  ctx.lineWidth = 18 * alpha + 4;
  ctx.beginPath();
  ctx.arc(0, 0, r, sweepStart, sweepEnd);
  ctx.stroke();

  // Sharp inner anime core arc
  ctx.globalAlpha = alpha * 0.96;
  ctx.strokeStyle = accentCol;
  ctx.lineWidth = 6 * alpha + 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.01, sweepStart + 0.14, sweepEnd - 0.06);
  ctx.stroke();

  // Impact spark tip at leading edge
  const tipX = Math.cos(sweepEnd) * r;
  const tipY = Math.sin(sweepEnd) * r;
  ctx.fillStyle = '#FFFFFF';
  ctx.globalAlpha = alpha * 0.95;
  ctx.beginPath();
  ctx.arc(tipX, tipY, 7 * alpha + 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Renders each of the 12 original fighters' iconic signature energy VFX during
 * Special 1 (Hadouken), Special 2, and EX Ultimate attacks without shadowBlur/filter.
 */
function drawFighterSignaturePowerVfx(
  ctx: CanvasRenderingContext2D,
  def: FighterDef,
  moveId: string,
  facing: number,
  targetH: number,
  t: number,
  burst: number
): void {
  const cy = -targetH * 0.54;
  const isUlt = moveId === 'ultimate';
  const scale = isUlt ? 1.28 : moveId === 'special2' ? 1.05 : 0.78;
  const pal = def.palette;

  ctx.save();
  ctx.translate(0, cy);
  ctx.scale(scale, scale);

  switch (def.id) {
    case 'zahra': {
      // Soaring Golden Phoenix Wings + spinning Divine Shield hexagon
      ctx.globalAlpha = 0.9;
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#FACC15';
        ctx.strokeStyle = '#92400E';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(side * 12, 8);
        ctx.quadraticCurveTo(side * 96, -86 - Math.sin(t * 14) * 14, side * 148, -54);
        ctx.quadraticCurveTo(side * 116, -6, side * 134, 24);
        ctx.quadraticCurveTo(side * 72, 20, side * 16, 26);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + t * 2.8;
        const px = facing * 20 + Math.cos(a) * 72;
        const py = Math.sin(a) * 86;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 'riyad': {
      // Twin angled purple Psychic Runic Rings + orbiting boulder shards
      ctx.globalAlpha = 0.92;
      for (let r = 0; r < 2; r++) {
        ctx.save();
        ctx.rotate(r === 0 ? -0.35 + t * 1.4 : 0.42 - t * 1.1);
        ctx.strokeStyle = r === 0 ? '#A855F7' : '#E879F9';
        ctx.lineWidth = r === 0 ? 5 : 3.2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 108, 34, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      for (let k = 0; k < 6; k++) {
        const ang = t * 4.4 + (k * Math.PI * 2) / 6;
        const rx = Math.cos(ang) * 98;
        const ry = Math.sin(ang) * 62;
        ctx.fillStyle = '#581C87';
        ctx.strokeStyle = '#F0ABFC';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(rx, ry - 9);
        ctx.lineTo(rx + 8, ry + 2);
        ctx.lineTo(rx - 5, ry + 8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      break;
    }

    case 'mehdi': {
      // Swirling Ouzoud Hydro Spiral Ribbons & white foam crest
      ctx.globalAlpha = 0.88;
      for (let w = 0; w < 3; w++) {
        const rot = t * 5 + w * 2.1;
        ctx.strokeStyle = w % 2 === 0 ? '#06B6D4' : '#E0F2FE';
        ctx.lineWidth = 7 - w * 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 68 + w * 22, rot, rot + Math.PI * 1.18);
        ctx.stroke();
      }
      break;
    }

    case 'simo': {
      // Sumi-e Calligraphy Ink Crescent Slashes & flying ink droplets
      ctx.globalAlpha = 0.92;
      for (let s = 0; s < 3; s++) {
        ctx.save();
        ctx.rotate(s * 2.09 + Math.sin(t * 7) * 0.15);
        ctx.strokeStyle = s === 0 ? '#090B10' : '#4338CA';
        ctx.lineWidth = 10 - s * 2;
        ctx.beginPath();
        ctx.arc(0, 0, 74 + s * 16, -0.7, 0.95);
        ctx.stroke();
        ctx.restore();
      }
      for (let d = 0; d < 8; d++) {
        const ang = (d / 8) * Math.PI * 2 + t * 2.5;
        const dist = 80 + burst * 48;
        ctx.fillStyle = d % 2 === 0 ? '#090B10' : '#818CF8';
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'malak': {
      // Floor-13 Spectral Portal Rings & drifting cyan-emerald ghost wisps
      ctx.globalAlpha = 0.86;
      ctx.strokeStyle = '#2DD4BF';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, 0, 96, 114, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#CCFBF1';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.ellipse(0, 0, 76, 94, t * 1.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let g = 0; g < 5; g++) {
        const a = t * 3.1 + (g * Math.PI * 2) / 5;
        ctx.fillStyle = '#99F6E4';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 86, Math.sin(a) * 76, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'jaouhara': {
      // Criss-crossing Obsidian & Magenta Razor Black Silk Threads
      ctx.globalAlpha = 0.94;
      for (let i = 0; i < 6; i++) {
        const yOff = -78 + i * 31 + Math.sin(t * 10 + i) * 8;
        ctx.strokeStyle = i % 2 === 0 ? '#090B10' : '#EC4899';
        ctx.lineWidth = i % 2 === 0 ? 4.5 : 2.2;
        ctx.beginPath();
        ctx.moveTo(-128, yOff + (i % 2 === 0 ? -18 : 22));
        ctx.quadraticCurveTo(0, -yOff * 0.25, 128, yOff + (i % 2 === 0 ? 22 : -18));
        ctx.stroke();
      }
      break;
    }

    case 'zakaria': {
      // Branching High-Voltage Tesla Lightning Bolts
      ctx.globalAlpha = 0.96;
      for (let b = 0; b < 6; b++) {
        const baseAng = (b / 6) * Math.PI * 2 + Math.floor(t * 18) * 0.35;
        ctx.strokeStyle = b % 2 === 0 ? '#38BDF8' : '#FEF08A';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let seg = 1; seg <= 3; seg++) {
          const r = seg * 38;
          const jitter = Math.sin(t * 60 + b * 7 + seg * 11) * 0.24;
          ctx.lineTo(Math.cos(baseAng + jitter) * r, Math.sin(baseAng + jitter) * r);
        }
        ctx.stroke();
      }
      break;
    }

    case 'hamada': {
      // Seismic Shock Chevrons + orbiting Iron Cap silhouette ring
      ctx.globalAlpha = 0.9;
      for (let c = 0; c < 4; c++) {
        const r = 64 + c * 22 + burst * 28;
        ctx.strokeStyle = c % 2 === 0 ? '#F59E0B' : '#1E293B';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 26, r, -Math.PI * 0.85, -Math.PI * 0.15);
        ctx.stroke();
      }
      const capA = t * 6.5;
      drawMiniIronCap(ctx, Math.cos(capA) * 96, Math.sin(capA) * 58, 17);
      drawMiniIronCap(ctx, Math.cos(capA + Math.PI) * 96, Math.sin(capA + Math.PI) * 58, 17);
      break;
    }

    case 'badr': {
      // Titan Crimson-Gold Radial Impact Beams
      ctx.globalAlpha = 0.94;
      for (let r = 0; r < 12; r++) {
        const ang = (r / 12) * Math.PI * 2 + t * 2.2;
        ctx.strokeStyle = r % 2 === 0 ? '#EF4444' : '#FDE047';
        ctx.lineWidth = r % 2 === 0 ? 8.5 : 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 58, Math.sin(ang) * 58);
        ctx.lineTo(Math.cos(ang) * (148 + burst * 48), Math.sin(ang) * (148 + burst * 48));
        ctx.stroke();
      }
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, 96 + burst * 28, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'zineb': {
      // Luminous Golden Healing Cross Mandala + ascending emerald petals
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 86, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.roundRect(-12, -58, 24, 116, 6);
      ctx.roundRect(-58, -12, 116, 24, 6);
      ctx.fill();
      for (let p = 0; p < 6; p++) {
        const py = 58 - ((t * 95 + p * 38) % 150);
        const px = Math.sin(t * 4 + p * 1.4) * 66;
        ctx.fillStyle = p % 2 === 0 ? '#A7F3D0' : '#FEF08A';
        ctx.beginPath();
        ctx.ellipse(px, py, 7, 13, Math.sin(t * 3 + p) * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'drzack': {
      // Rotating Holographic Cyan Theorem Triangles & Geometric Grid
      ctx.globalAlpha = 0.92;
      for (let k = 0; k < 2; k++) {
        ctx.save();
        ctx.rotate((k === 0 ? 1 : -1) * t * 2.1);
        ctx.strokeStyle = k === 0 ? '#38BDF8' : '#A5F3FC';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          const x = Math.cos(a) * 96;
          const y = Math.sin(a) * 96;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = '#60A5FA';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 108, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'rania':
    default: {
      // Roaring Crimson-Gold Dragon-Fire Spiral Tongues & ember flares
      ctx.globalAlpha = 0.94;
      for (let fIdx = 0; fIdx < 8; fIdx++) {
        const ang = (fIdx / 8) * Math.PI * 2 + t * 5.2;
        const rx = Math.cos(ang) * 74;
        const ry = Math.sin(ang) * 78;
        ctx.fillStyle = fIdx % 2 === 0 ? '#EF4444' : '#FACC15';
        ctx.beginPath();
        ctx.moveTo(rx * 0.45, ry * 0.45);
        ctx.quadraticCurveTo(rx * 1.15 - 12, ry * 1.15 - 16, rx * 1.55, ry * 1.55);
        ctx.quadraticCurveTo(rx * 1.15 + 12, ry * 1.15 + 16, rx * 0.45, ry * 0.45);
        ctx.fill();
      }
      ctx.strokeStyle = pal.glow;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 62 + burst * 40, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

/**
 * Draws unmistakable Capcom cel-shaded limb motion streaks & impact zones attached
 * directly to the REAL live 2D bone coordinates (punch fist, high-kick boot, twin Hadouken palms,
 * rising uppercut fist, or ramming headbutt skull!).
 */
function drawLimbStrikeExtension(
  ctx: CanvasRenderingContext2D,
  def: FighterDef,
  limb: RigJointAngles['extendedLimb'],
  sk: SkeletonPoints,
  t: number
) {
  const pal = def.palette;
  ctx.save();

  if (limb === 'punch_arm') {
    const fx = sk.frontHand.x + 12;
    const fy = sk.frontHand.y;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.8;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(sk.frontShoulder.x + 12, fy + i * 12);
      ctx.lineTo(fx - 10, fy + i * 8);
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(fx, fy, 4, fx, fy, 38);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.42, pal.primary);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, 38, 0, Math.PI * 2);
    ctx.fill();
    drawStreetFighterSmearArc(ctx, fx - 10, fy, 48, pal.primary, pal.glow, def.element);
  } else if (limb === 'kick_leg') {
    const kx = sk.frontFoot.x + 14;
    const ky = sk.frontFoot.y;
    const hipX = sk.frontHip.x;
    const hipY = sk.frontHip.y;
    const kickR = Math.max(82, Math.hypot(kx - hipX, ky - hipY));
    // Huge sweeping bottom-to-top kick trail arc pivoting directly from hip to live boot!
    ctx.strokeStyle = pal.glow;
    ctx.lineWidth = 22;
    ctx.globalAlpha = 0.48;
    ctx.beginPath();
    ctx.arc(hipX, hipY, kickR, -Math.PI * 0.42, Math.PI * 0.18);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 7;
    ctx.globalAlpha = 0.96;
    ctx.beginPath();
    ctx.arc(hipX, hipY, kickR, -Math.PI * 0.36, Math.PI * 0.12);
    ctx.stroke();
    const kg = ctx.createRadialGradient(kx, ky, 4, kx, ky, 44);
    kg.addColorStop(0, '#FFFFFF');
    kg.addColorStop(0.45, pal.primary);
    kg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = kg;
    ctx.beginPath();
    ctx.arc(kx, ky, 44, 0, Math.PI * 2);
    ctx.fill();
  } else if (limb === 'hadouken_hands' || limb === 'double_palms') {
    const hx = Math.max(sk.frontHand.x, sk.backHand.x) + 18;
    const hy = (sk.frontHand.y + sk.backHand.y) * 0.5;
    const ringR = 32 + Math.sin(t * 36) * 6;
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(hx - 10, hy, 16, ringR * 1.35, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(hx + 4, hy, 11, ringR * 0.9, 0, 0, Math.PI * 2);
    ctx.stroke();
    const hg = ctx.createRadialGradient(hx + 6, hy, 6, hx + 6, hy, 56);
    hg.addColorStop(0, '#FFFFFF');
    hg.addColorStop(0.38, pal.primary);
    hg.addColorStop(0.72, `${pal.glow}66`);
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(hx + 6, hy, 56, 0, Math.PI * 2);
    ctx.fill();
  } else if (limb === 'uppercut_arm') {
    const ux = sk.frontHand.x;
    const uy = sk.frontHand.y - 8;
    const ug = ctx.createRadialGradient(ux, uy, 6, ux, uy, 52);
    ug.addColorStop(0, '#FFFFFF');
    ug.addColorStop(0.4, pal.primary);
    ug.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ug;
    ctx.beginPath();
    ctx.arc(ux, uy, 52, 0, Math.PI * 2);
    ctx.fill();
    drawStreetFighterSmearArc(ctx, ux, uy + 36, 76, pal.primary, pal.glow, def.element);
  } else if (limb === 'headbutt') {
    const hx = sk.head.x + 28;
    const hy = sk.head.y;
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(hx - 12, hy, 52, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(hx, hy, 38, -Math.PI * 0.36, Math.PI * 0.36);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws iconic signature status visual transformations on the afflicted fighter:
 * - Zahra 'phoenix_burn': Blazing Golden Phoenix flame spirals & glowing feathers!
 * - Riyad 'inflated': Bloated fat belly sweat drops, taco aroma rings & heavy ground shock!
 * - Mehdi 'soaked': Swirling translucent hydro vortex bubble!
 * - Simo 'inked': Pitch-black calligraphy ink blotches splashed over face & body!
 * - Malak 'haunted': Orbiting teal Floor-13 ghosts & zero-gravity lift rings!
 * - Jaouhara 'webbed': Taut crisscrossing crimson-black silk threads pinning limbs!
 * - Zakaria 'shocked': Crackling high-voltage cyan lightning bolts!
 * - Hamada 'dizzy': Orbiting golden Street Fighter stars around wobbling head!
 */
function drawStatusVisualOverlay(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  targetH: number,
  t: number
) {
  ctx.save();
  const st = f.statusEffect;

  if (st === 'phoenix_burn') {
    // ZAHRA GOLDEN PHOENIX BURN: Swirling solar fire spirals & luminous golden feathers!
    const aura = ctx.createRadialGradient(0, -targetH * 0.48, 12, 0, -targetH * 0.48, 112);
    aura.addColorStop(0, 'rgba(254, 243, 199, 0.25)');
    aura.addColorStop(0.55, 'rgba(251, 191, 36, 0.34)');
    aura.addColorStop(1, 'rgba(234, 88, 12, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -targetH * 0.48, 112, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting golden-orange flame ribbons
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 4.2;
    for (let ring = 0; ring < 2; ring++) {
      const yOff = -targetH * (0.34 + ring * 0.34) + Math.sin(t * 10 + ring * 2) * 8;
      ctx.beginPath();
      ctx.ellipse(0, yOff, 84 - ring * 10, 22, (ring === 0 ? 1 : -1) * 0.14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rising glowing Phoenix feathers
    for (let k = 0; k < 4; k++) {
      const ang = t * 4.5 + (k * Math.PI) / 2;
      const fx = Math.cos(ang) * 72;
      const fy = -targetH * 0.25 - (((t * 95 + k * 42) % 175));
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(Math.sin(t * 8 + k) * 0.4);
      ctx.fillStyle = '#FEF08A';
      ctx.strokeStyle = '#EA580C';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 5, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  } else if (st === 'burned') {
    // RIYAD FIRE BOY BURN: Flickering red, yellow & touch-of-blue flames + flying sparks!
    const flameColors = ['#EF4444', '#FACC15', '#F97316', '#3B82F6'];
    for (let k = 0; k < 6; k++) {
      const ang = t * 5.2 + (k * Math.PI * 2) / 6;
      const fx = Math.cos(ang) * 58;
      const fy = -targetH * 0.45 + Math.sin(ang * 1.4) * 44 - ((t * 90 + k * 23) % 34);
      const col = k === 5 ? '#38BDF8' : flameColors[k % 3];
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(Math.sin(t * 14 + k) * 0.35);
      ctx.fillStyle = col;
      ctx.strokeStyle = '#991B1B';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.quadraticCurveTo(9, 2, 0, 12);
      ctx.quadraticCurveTo(-9, 2, 0, -14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // Small rising spark embers
    for (let s = 0; s < 4; s++) {
      const sx = Math.sin(t * 9 + s * 2.1) * 48;
      const sy = -targetH * 0.25 - ((t * 130 + s * 39) % 140);
      ctx.fillStyle = s % 2 === 0 ? '#FEF08A' : '#EF4444';
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (st === 'soaked') {
    // MEHDI HYDRO VORTEX: Swirling translucent cyan water bubble & orbiting water bands
    const wg = ctx.createRadialGradient(0, -targetH * 0.5, 18, 0, -targetH * 0.5, 108);
    wg.addColorStop(0, 'rgba(6, 182, 212, 0.14)');
    wg.addColorStop(0.75, 'rgba(34, 211, 238, 0.34)');
    wg.addColorStop(1, 'rgba(14, 116, 144, 0.52)');
    ctx.fillStyle = wg;
    ctx.strokeStyle = '#CFFAFE';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, -targetH * 0.5, 104, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#67E8F9';
    ctx.lineWidth = 4;
    for (let r = 0; r < 3; r++) {
      const yRing = -targetH * (0.25 + r * 0.26) + Math.sin(t * 7 + r) * 8;
      ctx.beginPath();
      ctx.ellipse(0, yRing, 86, 18, 0.12, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (st === 'inked') {
    // SIMO INK BLIND: Splashed black sumi ink blotches across eyes & chest + golden '?' marks
    ctx.fillStyle = '#090B10';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 2.5;
    const blobs = [
      { x: 6, y: -targetH * 0.82, r: 24 },
      { x: -16, y: -targetH * 0.78, r: 15 },
      { x: 24, y: -targetH * 0.75, r: 14 },
      { x: -4, y: -targetH * 0.56, r: 22 },
      { x: 18, y: -targetH * 0.48, r: 14 },
    ];
    for (const b of blobs) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Dripping ink trails
    ctx.fillStyle = '#090B10';
    for (let i = -2; i <= 2; i++) {
      const drip = 16 + ((t * 45 + Math.abs(i) * 14) % 26);
      ctx.fillRect(i * 12 - 2, -targetH * 0.76, 4, drip);
    }
  } else if (st === 'haunted') {
    // MALAK GHOST FLOAT: Zero-gravity teal lift rings + 2 orbiting cheeky cartoon ghosts!
    ctx.strokeStyle = '#2DD4BF';
    ctx.lineWidth = 3.5;
    for (let i = 0; i < 2; i++) {
      const ry = 18 + i * 20 + Math.sin(t * 6 + i) * 5;
      ctx.globalAlpha = 0.7 - i * 0.22;
      ctx.beginPath();
      ctx.ellipse(0, ry, 62 - i * 14, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.92;
    for (let g = 0; g < 2; g++) {
      const ang = t * 4.5 + g * Math.PI;
      const gx = Math.cos(ang) * 84;
      const gy = -targetH * 0.62 + Math.sin(ang * 2) * 26;
      ctx.fillStyle = '#CCFBF1';
      ctx.strokeStyle = '#0F766E';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(gx, gy, 14, Math.PI, 0);
      ctx.lineTo(gx + 14, gy + 16);
      ctx.lineTo(gx + 5, gy + 10);
      ctx.lineTo(gx, gy + 16);
      ctx.lineTo(gx - 6, gy + 10);
      ctx.lineTo(gx - 14, gy + 16);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#090B10';
      ctx.beginPath();
      ctx.arc(gx - 4, gy - 2, 2.5, 0, Math.PI * 2);
      ctx.arc(gx + 4, gy - 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (st === 'webbed') {
    // JAOUHARA BLACK SILK BIND: PURE JET-BLACK crisscrossing silk threads wrapping torso & legs!
    for (let i = 0; i < 7; i++) {
      const y1 = -targetH * (0.12 + i * 0.11);
      const y2 = -targetH * (0.18 + ((i + 2) % 6) * 0.11);
      ctx.strokeStyle = '#050608';
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(-78, y1);
      ctx.quadraticCurveTo(0, (y1 + y2) * 0.5 + Math.sin(t * 10 + i) * 5, 78, y2);
      ctx.stroke();
      // Subtle glossy dark-silk sheen thread
      ctx.strokeStyle = '#52525B';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-74, y1 - 1.5);
      ctx.quadraticCurveTo(0, (y1 + y2) * 0.5 - 1.5 + Math.sin(t * 10 + i) * 5, 74, y2 - 1.5);
      ctx.stroke();
    }
  } else if (st === 'shocked') {
    // ZAKARIA PLASMA SHOCK: Jagged crackling cyan-white lightning arcs around body!
    for (let b = 0; b < 5; b++) {
      const startY = -targetH * (0.18 + b * 0.16);
      ctx.strokeStyle = b % 2 === 0 ? '#00D4FF' : '#FFFFFF';
      ctx.lineWidth = b % 2 === 0 ? 4.5 : 2.5;
      ctx.beginPath();
      let px = -72;
      let py = startY;
      ctx.moveTo(px, py);
      for (let seg = 1; seg <= 5; seg++) {
        px = -72 + seg * 29;
        py = startY + Math.sin(t * 48 + b * 7 + seg * 3.1) * 20;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  } else if (st === 'dizzy') {
    // HAMADA IRON CAP DIZZY: Orbiting mini Iron Caps (Casquettes) + golden stars around wobbling head!
    const orbitY = -targetH * 0.9;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.58)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, orbitY, 62, 15, 0, 0, Math.PI * 2);
    ctx.stroke();

    for (let s = 0; s < 3; s++) {
      const ang = t * 6.5 + (s * Math.PI * 2) / 3;
      const sx = Math.cos(ang) * 62;
      const sy = orbitY + Math.sin(ang) * 15;
      if (s === 0) {
        drawMiniIronCap(ctx, sx, sy, 15);
      } else {
        drawComicImpactStar(ctx, sx, sy, 12, '#FFFFFF', '#FACC15');
      }
    }
  } else if (st === 'crushed') {
    // BADR SUPER STRENGTH CRUSH: Glowing crimson magma cracks + orbiting shattered boulders weighing rival down!
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 6, 86, 18, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let r = 0; r < 4; r++) {
      const ang = t * 4.2 + (r * Math.PI) / 2;
      const bx = Math.cos(ang) * 74;
      const by = -targetH * 0.45 + Math.sin(ang * 1.5) * 34;
      ctx.fillStyle = '#292524';
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bx - 12, by - 4);
      ctx.lineTo(bx - 4, by - 13);
      ctx.lineTo(bx + 11, by - 8);
      ctx.lineTo(bx + 13, by + 6);
      ctx.lineTo(bx - 2, by + 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (st === 'dazzled') {
    // ZINEB HEALING LIGHT DAZZLE: Radiant golden "+" crosses & gleaming sanctuary light halo!
    const cy = -targetH * 0.72;
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(0, cy, 66, 22, Math.sin(t * 3) * 0.15, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const ang = t * 5 + (i * Math.PI) / 2;
      const cx = Math.cos(ang) * 68;
      const y = cy + Math.sin(ang) * 26;
      ctx.fillStyle = '#FEF08A';
      ctx.strokeStyle = '#CA8A04';
      ctx.lineWidth = 2;
      ctx.fillRect(cx - 3.5, y - 11, 7, 22);
      ctx.fillRect(cx - 11, y - 3.5, 22, 7);
      ctx.strokeRect(cx - 3.5, y - 11, 7, 22);
    }
  } else if (st === 'analyzed') {
    // DRZACK SUPER INTELLIGENCE ANALYZED: Holographic cyan HUD lock-on reticle & data scan brackets!
    const cy = -targetH * 0.54;
    const rad = 76 + Math.sin(t * 10) * 4;
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, cy, rad, t * 2, t * 2 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    // 4 Corner targeting brackets
    const bw = 64;
    const bh = 88;
    const bl = 18;
    ctx.lineWidth = 4;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(sx * bw, cy + sy * (bh - bl));
        ctx.lineTo(sx * bw, cy + sy * bh);
        ctx.lineTo(sx * (bw - bl), cy + sy * bh);
        ctx.stroke();
      }
    }
    // Scanning horizontal laser sweep line
    const scanY = cy + Math.sin(t * 7) * 74;
    ctx.strokeStyle = '#7DD3FC';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-62, scanY);
    ctx.lineTo(62, scanY);
    ctx.stroke();
  } else if (st === 'telekinesis') {
    // RANIA TELEKINESIS: Spinning neon-purple psychic gravity vortex rings + 4 levitating dark boulders!
    ctx.strokeStyle = '#C084FC';
    ctx.lineWidth = 4;
    for (let r = 0; r < 3; r++) {
      const ry = -targetH * (0.18 + r * 0.3) + Math.sin(t * 7 + r) * 8;
      ctx.beginPath();
      ctx.ellipse(0, ry, 84 - r * 8, 17, Math.sin(t * 4) * 0.12, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let k = 0; k < 4; k++) {
      const ang = t * 5.2 + (k * Math.PI) / 2;
      const rx = Math.cos(ang) * 82;
      const ry = -targetH * 0.52 + Math.sin(ang * 2) * 38;
      ctx.fillStyle = '#1E1B2E';
      ctx.strokeStyle = '#C084FC';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(rx - 10, ry - 6);
      ctx.lineTo(rx + 2, ry - 12);
      ctx.lineTo(rx + 12, ry - 2);
      ctx.lineTo(rx + 6, ry + 11);
      ctx.lineTo(rx - 9, ry + 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawMiniIronCap(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.save();
  ctx.translate(x, y);
  // Dark steel dome of the casquette
  ctx.fillStyle = '#1F2937';
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI, 0);
  ctx.lineTo(r * 1.65, 2);
  ctx.quadraticCurveTo(r * 1.15, 6, 0, 4);
  ctx.lineTo(-r, 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Metallic specular stripe
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.65, Math.PI * 1.15, Math.PI * 1.75);
  ctx.stroke();
  ctx.restore();
}

function drawElementalKiRibbon(
  ctx: CanvasRenderingContext2D,
  def: FighterDef,
  exFull: boolean,
  t: number,
  slot: 1 | 2,
  targetH: number
) {
  const pal = def.palette;
  const cy = -targetH * 0.5;
  const r = targetH * 0.34;
  ctx.save();
  const sw = t * 5.4 + slot * 2.1;
  if (def.element === 'ink') {
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = exFull ? 11 : 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, cy, r, sw, sw + 1.9);
    ctx.stroke();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, cy, r + 9, sw + 0.2, sw + 1.6);
    ctx.stroke();
  } else {
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = exFull ? 6.5 : 3.8;
    ctx.globalAlpha = exFull ? 0.85 : 0.55;
    ctx.beginPath();
    ctx.arc(0, cy, r, sw, sw + 1.7);
    ctx.stroke();

    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, cy, r + 11, -sw * 1.1, -sw * 1.1 + 1.35);
    ctx.stroke();
  }
  ctx.restore();
}

function drawElementalAuraFlames(
  ctx: CanvasRenderingContext2D,
  def: FighterDef,
  intense: boolean,
  isAttack: boolean,
  t: number,
  targetH: number
) {
  const pal = def.palette;
  if (!intense && !isAttack) return; // Keep idle stance crisp & uncluttered!
  const count = intense ? 7 : 5;
  const baseAlpha = intense ? 0.34 : 0.24;

  ctx.save();
  if (def.element !== 'ink' && def.element !== 'silk') {
    ctx.globalCompositeOperation = 'lighter';
  }
  for (let i = 0; i < count; i++) {
    const spread = (i / Math.max(1, count - 1) - 0.5) * 2;
    const xBase = spread * (intense ? 44 : 30) + Math.sin(t * 7 + i * 2.1) * 7;
    const h = (intense ? 148 : 112) + Math.sin(t * 14 + i * 1.6) * 26;
    const w = intense ? 28 : 20;
    const sway1 = Math.sin(t * 12 + i * 2.4) * 18;
    const sway2 = Math.cos(t * 10 + i * 1.9) * 16;
    const yBase = -targetH * 0.1 - (i % 3) * 18;

    const grad = ctx.createLinearGradient(xBase, yBase, xBase + sway2, yBase - h);
    grad.addColorStop(0, `${pal.primary}00`);
    grad.addColorStop(0.28, `${i % 3 === 0 ? pal.secondary : pal.primary}CC`);
    grad.addColorStop(0.75, `${pal.glow}66`);
    grad.addColorStop(1, `${pal.primary}00`);

    ctx.globalAlpha = baseAlpha * (i % 2 === 0 ? 1 : 0.78);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xBase - w * 0.5, yBase);
    ctx.bezierCurveTo(
      xBase - w * 0.72 + sway1,
      yBase - h * 0.35,
      xBase + sway2 * 0.6,
      yBase - h * 0.7,
      xBase + sway2,
      yBase - h
    );
    ctx.bezierCurveTo(
      xBase + w * 0.5 + sway1 * 0.5,
      yBase - h * 0.68,
      xBase + w * 0.62 - sway1 * 0.3,
      yBase - h * 0.3,
      xBase + w * 0.48,
      yBase
    );
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawIdleHandWisp(
  ctx: CanvasRenderingContext2D,
  def: FighterDef,
  hx: number,
  hy: number,
  t: number
) {
  const pal = def.palette;
  const pulse = 0.85 + Math.sin(t * 9) * 0.16;
  ctx.save();
  ctx.translate(hx, hy);

  if (def.element === 'plasma') {
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = t * 14 + (i * Math.PI) / 2;
      ctx.moveTo(Math.cos(a) * 4, Math.sin(a) * 4);
      ctx.lineTo(Math.cos(a + 0.35) * 12 * pulse, Math.sin(a + 0.35) * 12 * pulse);
      ctx.lineTo(Math.cos(a) * 19 * pulse, Math.sin(a) * 19 * pulse);
    }
    ctx.stroke();
  } else if (def.element === 'telekinesis' || def.element === 'intel') {
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 17 * pulse, 7 * pulse, t * 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = pal.secondary;
    ctx.beginPath();
    ctx.arc(0, 0, 4.5 * pulse, 0, Math.PI * 2);
    ctx.fill();
  } else if (def.element === 'healing' || def.element === 'phoenix') {
    ctx.fillStyle = pal.primary;
    ctx.beginPath();
    ctx.arc(0, 0, 6.5 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.secondary;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-12 * pulse, 0);
    ctx.lineTo(12 * pulse, 0);
    ctx.moveTo(0, -12 * pulse);
    ctx.lineTo(0, 12 * pulse);
    ctx.stroke();
  } else if (def.element === 'ink' || def.element === 'silk') {
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, 13 * pulse, t * 6, t * 6 + Math.PI * 1.3);
    ctx.stroke();
  } else {
    // Subtle crisp aura glint instead of bulky flat ball
    const fg = ctx.createRadialGradient(0, 0, 1, 0, 0, 16 * pulse);
    fg.addColorStop(0, 'rgba(255,255,255,0.88)');
    fg.addColorStop(0.45, `${pal.primary}99`);
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(0, 0, 16 * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawStreetFighterSmearArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  glow: string,
  element: FighterDef['element']
) {
  ctx.save();
  ctx.translate(x, y);

  // Outer tapered crescent ribbon (classic Capcom/ArcSys anime smear!)
  ctx.fillStyle = glow;
  ctx.globalAlpha = 0.56;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 12, -Math.PI * 0.52, Math.PI * 0.52);
  ctx.arc(-radius * 0.28, 0, radius + 2, Math.PI * 0.52, -Math.PI * 0.52, true);
  ctx.closePath();
  ctx.fill();

  // Sharp primary colored energy edge
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.arc(0, 0, radius + 4, -Math.PI * 0.44, Math.PI * 0.44);
  ctx.arc(-radius * 0.22, 0, radius - 4, Math.PI * 0.44, -Math.PI * 0.44, true);
  ctx.closePath();
  ctx.fill();

  // Razor-sharp inner white / sumi-ink slash core
  ctx.fillStyle = element === 'ink' ? '#090B10' : '#FFFFFF';
  ctx.globalAlpha = 0.98;
  ctx.beginPath();
  ctx.arc(2, 0, radius, -Math.PI * 0.36, Math.PI * 0.36);
  ctx.arc(-radius * 0.16, 0, radius - 5, Math.PI * 0.36, -Math.PI * 0.36, true);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawComicImpactStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  innerColor: string,
  outerColor: string
) {
  ctx.save();
  ctx.translate(x, y);

  // Crisp expanding shockwave ring around hit spark
  ctx.strokeStyle = outerColor;
  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.72;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Outer fiery Capcom hit-spark glow
  const g = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.55);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.45, outerColor);
  g.addColorStop(0.75, 'rgba(249, 115, 22, 0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.55, 0, Math.PI * 2);
  ctx.fill();

  // Sharp asymmetrical multi-ray Street Fighter starburst
  ctx.fillStyle = outerColor;
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 3;
  ctx.beginPath();
  const spikes = 16;
  for (let i = 0; i < spikes * 2; i++) {
    const rayScale = i % 4 === 0 ? 1.38 : i % 2 === 0 ? 0.96 : 0.3;
    const rad = r * rayScale;
    const ang = (i * Math.PI) / spikes + 0.18;
    if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Blinding white comic inner burst & twin dynamic cross-slash flares
  ctx.fillStyle = innerColor;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const rad = i % 2 === 0 ? r * 0.58 : r * 0.18;
    const ang = (i * Math.PI) / 8;
    if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(-r * 1.55, -r * 0.78);
  ctx.lineTo(r * 1.55, r * 0.78);
  ctx.stroke();
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-r * 0.95, r * 0.85);
  ctx.lineTo(r * 0.95, -r * 0.85);
  ctx.stroke();
  ctx.restore();
}

function drawEdgeSpeedlines(
  ctx: CanvasRenderingContext2D,
  color: string,
  alpha: number,
  t: number
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  const cx = ARENA_WIDTH * 0.5;
  const cy = ARENA_HEIGHT * 0.5;
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2 + Math.sin(t * 25 + i) * 0.04;
    const r0 = 380 + (i % 3) * 45;
    const r1 = 760;
    ctx.lineWidth = i % 2 === 0 ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawProjectile(ctx: CanvasRenderingContext2D, pr: ProjectileRuntime, t: number) {
  ctx.save();
  ctx.translate(pr.x, pr.y);
  const dir = pr.vx >= 0 ? 1 : -1;
  ctx.scale(dir, 1);

  // Upgraded energetic Street Fighter Hadouken plasma tail + jagged tongues + supersonic rings
  if (pr.element !== 'silk') {
    const tailLen = pr.isSuper ? pr.radius * 6.2 : pr.radius * 5.2;
    const tailGrad = ctx.createLinearGradient(-tailLen, 0, pr.radius * 1.4, 0);
    tailGrad.addColorStop(0, 'rgba(0,0,0,0)');
    tailGrad.addColorStop(0.45, `${pr.color}AA`);
    tailGrad.addColorStop(0.82, '#FFFFFF');
    tailGrad.addColorStop(1, '#FFFFFF');
    ctx.fillStyle = tailGrad;
    ctx.beginPath();
    ctx.moveTo(pr.radius * 1.45, 0);
    ctx.quadraticCurveTo(0, -pr.radius * 1.15, -tailLen, -pr.radius * 0.92 + Math.sin(t * 28) * 5);
    ctx.lineTo(-tailLen * 0.62, 0);
    ctx.lineTo(-tailLen, pr.radius * 0.92 - Math.cos(t * 28) * 5);
    ctx.quadraticCurveTo(0, pr.radius * 1.15, pr.radius * 1.45, 0);
    ctx.closePath();
    ctx.fill();

    // Crackling outer plasma/flame tongues sweeping around the orb
    ctx.strokeStyle = pr.color;
    ctx.lineWidth = pr.isSuper ? 5 : 3.2;
    for (let f = -1; f <= 1; f += 2) {
      ctx.beginPath();
      ctx.moveTo(pr.radius * 0.9, f * pr.radius * 0.35);
      ctx.quadraticCurveTo(
        -pr.radius * 1.2,
        f * pr.radius * 1.25 + Math.sin(t * 32 + f) * 6,
        -tailLen * 0.85,
        f * pr.radius * 0.65
      );
      ctx.stroke();
    }

    // Supersonic wind-cone rings trailing behind every power blast
    ctx.save();
    ctx.strokeStyle = '#FFFFFF';
    ctx.globalAlpha = 0.64;
    ctx.lineWidth = pr.isSuper ? 4 : 2.6;
    for (let k = 0; k < 2; k++) {
      const rx = -pr.radius * (0.85 + k * 1.25);
      const ry = pr.radius * (0.98 + k * 0.28);
      ctx.beginPath();
      ctx.ellipse(rx, 0, pr.radius * 0.24, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    const g = ctx.createRadialGradient(pr.radius * 0.2, 0, pr.radius * 0.18, 0, 0, pr.radius * 2.6);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.32, pr.color);
    g.addColorStop(0.7, `${pr.glow}88`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, pr.radius * 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 3.2;

  if (pr.element === 'phoenix') {
    // ZAHRA: Blazing Golden Phoenix Solar Fireball & Flaming Wings!
    const r = pr.radius * 1.15;
    ctx.fillStyle = '#F59E0B';
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 3;
    // Sweeping Phoenix flame wings
    ctx.beginPath();
    ctx.moveTo(r * 0.4, 0);
    ctx.quadraticCurveTo(-r * 0.8, -r * 1.45, -r * 1.85, -r * 0.75 + Math.sin(t * 24) * 5);
    ctx.lineTo(-r * 1.05, 0);
    ctx.lineTo(-r * 1.85, r * 0.75 - Math.sin(t * 24) * 5);
    ctx.quadraticCurveTo(-r * 0.8, r * 1.45, r * 0.4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Radiant golden solar orb core
    const sg = ctx.createRadialGradient(r * 0.35, 0, 2, r * 0.35, 0, r * 0.95);
    sg.addColorStop(0, '#FFFFFF');
    sg.addColorStop(0.45, '#FEF08A');
    sg.addColorStop(1, '#EA580C');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(r * 0.35, 0, r * 0.92, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (pr.element === 'fire') {
    // RANIA (Fire Power / قوة النار): Small fireball (Hadouken) & GIANT fireball (Ultimate)
    // Colors: Blazing RED outer flame + bright YELLOW mid flame + a subtle touch of BLUE core + trailing fire sparks!
    const r = pr.radius;
    const isBig = pr.isSuper;

    // 1. Long roaring red-orange-yellow flame tail sweeping backwards
    const tailLen = isBig ? r * 4.4 : r * 5.2;
    const fTail = ctx.createLinearGradient(-tailLen, 0, r * 0.9, 0);
    fTail.addColorStop(0, 'rgba(220, 38, 38, 0)');
    fTail.addColorStop(0.28, 'rgba(220, 38, 38, 0.72)'); // red tail tip
    fTail.addColorStop(0.65, 'rgba(249, 115, 22, 0.9)'); // fiery orange
    fTail.addColorStop(0.9, 'rgba(250, 204, 21, 0.95)'); // bright yellow
    fTail.addColorStop(1, '#FEF08A');
    ctx.fillStyle = fTail;
    ctx.beginPath();
    ctx.moveTo(r * 0.85, 0);
    ctx.quadraticCurveTo(-r * 0.6, -r * 1.38, -tailLen, -r * 0.82 + Math.sin(t * 30) * (isBig ? 14 : 6));
    ctx.lineTo(-tailLen * 0.56, Math.sin(t * 24) * (isBig ? 8 : 3));
    ctx.lineTo(-tailLen, r * 0.82 - Math.cos(t * 30) * (isBig ? 14 : 6));
    ctx.quadraticCurveTo(-r * 0.6, r * 1.38, r * 0.85, 0);
    ctx.closePath();
    ctx.fill();

    // 2. Visible fiery spark streaks & ember dots trailing behind the fireball!
    const sparkCount = isBig ? 14 : 9;
    for (let i = 0; i < sparkCount; i++) {
      const seed = (i * 0.73 + t * (2.6 + (i % 3) * 0.5)) % 1;
      const sx = -r * 0.65 - seed * tailLen * 1.08;
      const wave = Math.sin(i * 4.1 + t * 18);
      const sy = wave * r * (0.45 + seed * 0.92);
      const sparkLen = (isBig ? 18 : 10) + (1 - seed) * (isBig ? 22 : 11);
      const isBlueSpark = i === sparkCount - 1;
      ctx.strokeStyle = isBlueSpark ? '#60A5FA' : i % 2 === 0 ? '#FEF08A' : '#EF4444';
      ctx.lineWidth = (isBig ? 4.2 : 2.6) * (1 - seed * 0.55);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - sparkLen, sy + wave * (isBig ? 5 : 2.5));
      ctx.stroke();

      ctx.fillStyle = isBlueSpark ? '#93C5FD' : i % 3 === 0 ? '#FFFFFF' : '#FACC15';
      ctx.beginPath();
      ctx.arc(sx, sy, (isBig ? 5.2 : 3.1) * (1 - seed * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Roaring spiky red outer fireball ring
    const spikes = isBig ? 14 : 10;
    ctx.fillStyle = '#DC2626';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = isBig ? 4 : 2.4;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const ang = (i * Math.PI) / spikes + t * 9;
      const rad = i % 2 === 0 ? r * (1.28 + Math.sin(t * 22 + i) * 0.08) : r * 0.92;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 4. Blazing yellow mid fireball body
    const yg = ctx.createRadialGradient(r * 0.14, -r * 0.08, r * 0.08, 0, 0, r * 0.96);
    yg.addColorStop(0, '#FFFFFF');
    yg.addColorStop(0.26, '#FEF08A'); // bright yellow
    yg.addColorStop(0.62, '#FACC15'); // golden yellow
    yg.addColorStop(0.88, '#F97316'); // orange edge
    yg.addColorStop(1, '#DC2626'); // red rim
    ctx.fillStyle = yg;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
    ctx.fill();

    // 5. Subtle touch of intense BLUE flame inside the hottest core ("شووييية ازرق")!
    ctx.save();
    ctx.globalAlpha = 0.72;
    const bg = ctx.createRadialGradient(r * 0.22, 0, r * 0.04, r * 0.14, 0, r * 0.44);
    bg.addColorStop(0, 'rgba(224, 242, 254, 0.95)');
    bg.addColorStop(0.42, 'rgba(56, 189, 248, 0.85)');
    bg.addColorStop(0.76, 'rgba(37, 99, 235, 0.42)');
    bg.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(r * 0.14, 0, r * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Crisp hot-white specular flash on the leading edge
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.beginPath();
    ctx.arc(r * 0.3, -r * 0.18, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  } else if (pr.element === 'water') {
    // MEHDI: Crashing turquoise Waterfall Wave crest with white foam curls!
    const r = pr.radius * 1.2;
    ctx.fillStyle = '#06B6D4';
    ctx.beginPath();
    ctx.moveTo(r * 1.35, r * 0.5);
    ctx.quadraticCurveTo(r * 1.5, -r * 0.95, 0, -r * 0.95);
    ctx.quadraticCurveTo(-r * 1.3, -r * 0.8, -r * 1.5, r * 0.65);
    ctx.lineTo(r * 1.35, r * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // White cresting seafoam curls
    ctx.fillStyle = '#E0F2FE';
    ctx.beginPath();
    ctx.arc(r * 0.7, -r * 0.55, r * 0.36, 0, Math.PI * 2);
    ctx.arc(r * 0.2, -r * 0.72, r * 0.3, 0, Math.PI * 2);
    ctx.arc(r * 1.0, -r * 0.2, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  } else if (pr.element === 'ink') {
    // SIMO: Pitch-black Calligraphy Brush Crescent + ink splatters
    ctx.fillStyle = '#090B10';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(0, 0, pr.radius * 1.2, -Math.PI * 0.58, Math.PI * 0.58);
    ctx.quadraticCurveTo(pr.radius * 0.22, 0, 0, -pr.radius * 1.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#090B10';
    ctx.beginPath();
    ctx.arc(-pr.radius * 0.8, -pr.radius * 0.5, 6, 0, Math.PI * 2);
    ctx.arc(-pr.radius * 1.1, pr.radius * 0.45, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (pr.element === 'ghost') {
    // MALAK: Glowing turquoise Floor-13 Phantom Ghost Wisp with cheeky eyes!
    const r = pr.radius * 1.1;
    ctx.fillStyle = '#CCFBF1';
    ctx.strokeStyle = '#0F766E';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(r * 0.25, 0, r * 0.82, -Math.PI * 0.55, Math.PI * 0.55);
    ctx.lineTo(-r * 1.45, r * 0.58 + Math.sin(t * 22) * 6);
    ctx.lineTo(-r * 0.95, 0);
    ctx.lineTo(-r * 1.45, -r * 0.58 + Math.cos(t * 22) * 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#090B10';
    ctx.beginPath();
    ctx.arc(r * 0.48, -r * 0.22, r * 0.14, 0, Math.PI * 2);
    ctx.arc(r * 0.48, r * 0.18, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
  } else if (pr.element === 'silk') {
    // JAOUHARA: PURE JET-BLACK WHIPPING SILK THREADS & OBSIDIAN NEEDLE (ZERO RED!)
    const r = pr.radius;
    // Whipping black silk ribbons trailing behind
    for (let strand = -1; strand <= 1; strand++) {
      ctx.strokeStyle = '#050608';
      ctx.lineWidth = strand === 0 ? 9 : 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(r * 1.55, 0);
      for (let s = 1; s <= 5; s++) {
        const sx = r * 1.55 - s * r * 0.92;
        const sy = strand * r * 0.36 + Math.sin(t * 26 + s * 1.4 + strand) * r * 0.42;
        ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      // Subtle dark-silver silk sheen highlight
      ctx.strokeStyle = '#71717A';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    // Sharp jet-black silk needle tip
    ctx.fillStyle = '#090B10';
    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r * 1.95, 0);
    ctx.lineTo(r * 0.55, -r * 0.36);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(r * 0.55, r * 0.36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (pr.element === 'plasma') {
    // ZAKARIA: Jagged crackling cyan-white Lightning Plasma Bolt!
    const r = pr.radius * 1.25;
    ctx.strokeStyle = '#00D4FF';
    ctx.lineWidth = 9;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(-r * 1.5, -r * 0.2);
    ctx.lineTo(-r * 0.6, r * 0.45);
    ctx.lineTo(-r * 0.1, -r * 0.48);
    ctx.lineTo(r * 0.65, r * 0.35);
    ctx.lineTo(r * 1.65, -r * 0.08);
    ctx.stroke();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3.5;
    ctx.stroke();
  } else if (pr.element === 'seismic') {
    // HAMADA: SPINNING IRON CAP (CASQUETTE) BOOMERANG WITH STEEL BRIM!
    ctx.rotate(t * 16);
    const r = pr.radius * 1.18;
    // Golden kinetic boomerang ring around cap
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.12, 0, Math.PI * 1.5);
    ctx.stroke();
    // Detailed dark steel baseball cap / casquette dome
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(-r * 0.15, 0, r * 0.78, Math.PI, 0);
    // Extended curved metallic cap visor brim!
    ctx.lineTo(r * 1.22, r * 0.12);
    ctx.quadraticCurveTo(r * 0.75, r * 0.45, -r * 0.1, r * 0.25);
    ctx.lineTo(-r * 0.92, r * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Steel sheen panels & top button rivet
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.arc(-r * 0.15, -r * 0.8, r * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(-r * 0.15, -r * 0.05, r * 0.52, Math.PI * 1.15, Math.PI * 1.75);
    ctx.stroke();
  } else if (pr.element === 'strength') {
    // BADR: Blazing volcanic Magma Boulder with glowing lava fissures!
    ctx.rotate(t * 11);
    const r = pr.radius * 1.18;
    ctx.fillStyle = '#292524';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(r * 1.05, -r * 0.2);
    ctx.lineTo(r * 0.45, -r * 0.95);
    ctx.lineTo(-r * 0.65, -r * 0.78);
    ctx.lineTo(-r * 1.05, r * 0.1);
    ctx.lineTo(-r * 0.45, r * 0.92);
    ctx.lineTo(r * 0.62, r * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Glowing molten crimson-orange lava cracks
    ctx.strokeStyle = '#F97316';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.35);
    ctx.lineTo(0, 0);
    ctx.lineTo(r * 0.68, -r * 0.12);
    ctx.moveTo(0, 0);
    ctx.lineTo(-r * 0.2, r * 0.65);
    ctx.stroke();
  } else if (pr.element === 'healing') {
    // ZINEB: Radiant spinning Golden Healing Cross ("+") inside Sanctuary Halo!
    const r = pr.radius * 1.15;
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
    ctx.stroke();
    ctx.rotate(t * 6);
    ctx.fillStyle = '#FEF08A';
    ctx.strokeStyle = '#CA8A04';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-r * 0.26, -r * 0.82, r * 0.52, r * 1.64, 5);
    ctx.roundRect(-r * 0.82, -r * 0.26, r * 1.64, r * 0.52, 5);
    ctx.fill();
    ctx.stroke();
  } else if (pr.element === 'intel') {
    // DRZACK: Spinning Holographic Blue Wireframe Earth Globe with orbiting data ring!
    const r = pr.radius * 1.15;
    const gg = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
    gg.addColorStop(0, '#E0F2FE');
    gg.addColorStop(0.45, '#38BDF8');
    gg.addColorStop(1, '#0369A1');
    ctx.fillStyle = gg;
    ctx.strokeStyle = '#7DD3FC';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Wireframe latitude & longitude meridians
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
    ctx.lineWidth = 1.8;
    const spin = (t * 2.5) % 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * (0.2 + spin * 0.7), r, 0, 0, Math.PI * 2);
    ctx.ellipse(0, 0, r, r * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Tilted holographic orbital data ring
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.48, r * 0.42, -0.32, 0, Math.PI * 2);
    ctx.stroke();
  } else if (pr.element === 'telekinesis') {
    // RIYAD (Psychic Teleport): Levitating Dark Boulders wrapped in Neon-Purple Psychic Rings!
    const r = pr.radius * 1.12;
    ctx.strokeStyle = '#C084FC';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.45, r * 0.65, t * 4, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const ang = t * 9 + (k * Math.PI * 2) / 3;
      const bx = Math.cos(ang) * r * 0.68;
      const by = Math.sin(ang) * r * 0.48;
      ctx.fillStyle = '#1E1B2E';
      ctx.strokeStyle = '#D8B4FE';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bx + r * 0.42, by);
      ctx.lineTo(bx + r * 0.1, by - r * 0.42);
      ctx.lineTo(bx - r * 0.38, by - r * 0.22);
      ctx.lineTo(bx - r * 0.32, by + r * 0.32);
      ctx.lineTo(bx + r * 0.2, by + r * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = pr.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, pr.radius * 1.3, pr.radius * 0.88, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawParticles(ctx: CanvasRenderingContext2D, sim: CombatSimulation) {
  for (let i = 0; i < sim.particles.length; i++) {
    const p = sim.particles[i];
    if (!p.active) continue;
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (p.shape === 'ring') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4.5 * alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.shape === 'shard') {
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#090B10';
      ctx.lineWidth = 1.4;
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(p.vy, p.vx));
      ctx.beginPath();
      ctx.moveTo(p.size * 2.5, 0);
      ctx.lineTo(-p.size, -p.size * 0.72);
      ctx.lineTo(-p.size, p.size * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (p.shape === 'ink') {
      ctx.fillStyle = '#090B10';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + alpha * 0.75), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawWeather(ctx: CanvasRenderingContext2D, stage: StageDef, t: number) {
  ctx.save();
  for (let i = 0; i < ambientDots.length; i++) {
    const d = ambientDots[i];
    if (stage.weather === 'snow') {
      const x = (d.x + Math.sin(t + d.phase) * 35 + ARENA_WIDTH) % ARENA_WIDTH;
      const y = (d.y + t * d.speed) % FLOOR_Y;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(x, y, d.size, 0, Math.PI * 2);
      ctx.fill();
    } else if (stage.weather === 'sparks' || stage.weather === 'golden_dust') {
      const x = (d.x + Math.sin(t * 1.5 + d.phase) * 28 + ARENA_WIDTH) % ARENA_WIDTH;
      const y = FLOOR_Y - ((d.y + t * d.speed * 0.8) % FLOOR_Y);
      ctx.fillStyle =
        stage.weather === 'sparks' ? 'rgba(251, 146, 60, 0.74)' : 'rgba(251, 191, 36, 0.62)';
      ctx.beginPath();
      ctx.arc(x, y, d.size * 0.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (stage.weather === 'ectoplasm') {
      const x = (d.x + Math.sin(t * 0.9 + d.phase) * 40 + ARENA_WIDTH) % ARENA_WIDTH;
      const y = FLOOR_Y - ((d.y + t * d.speed * 0.5) % FLOOR_Y);
      ctx.fillStyle = 'rgba(45, 212, 191, 0.42)';
      ctx.beginPath();
      ctx.arc(x, y, d.size * 1.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (stage.weather === 'neon_rain') {
      const x = (d.x + t * 20) % ARENA_WIDTH;
      const y = (d.y + t * d.speed * 4.5) % FLOOR_Y;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y + 16);
      ctx.stroke();
    } else if (stage.weather === 'mist') {
      const x = (d.x + t * 18) % ARENA_WIDTH;
      const y = FLOOR_Y - 18 - (d.y % 90);
      ctx.fillStyle = 'rgba(224, 242, 254, 0.24)';
      ctx.beginPath();
      ctx.arc(x, y, d.size * 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (stage.weather === 'sandstorm') {
      // Drifting golden Sahara desert wind sand streaks for Merzouga & Ouarzazate!
      const x = (d.x + t * (d.speed * 2.8)) % ARENA_WIDTH;
      const y = (d.y + Math.sin(t * 2 + d.phase) * 18 + FLOOR_Y) % FLOOR_Y;
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.42)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 14 + d.size * 2.5, y - 2.5);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawArenaOrbs(ctx: CanvasRenderingContext2D, sim: CombatSimulation, t: number) {
  for (const orb of sim.arenaOrbs) {
    const fade = orb.life < 1.8 ? 0.4 + Math.abs(Math.sin(t * 16)) * 0.6 : 1;
    const bobY = orb.y + Math.sin(orb.bobPhase) * 9;
    const core =
      orb.type === 'argan_heal' ? '#34D399' : orb.type === 'atlas_fury' ? '#F97316' : '#FACC15';
    const rim =
      orb.type === 'argan_heal' ? '#A7F3D0' : orb.type === 'atlas_fury' ? '#FDE047' : '#FEF08A';
    const label =
      orb.type === 'argan_heal' ? '+HP' : orb.type === 'atlas_fury' ? 'FURY' : '+EX';

    ctx.save();
    ctx.globalAlpha = fade;

    // Ground target beacon ring
    ctx.strokeStyle = core;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(orb.x, FLOOR_Y + 4, 34 + Math.sin(t * 6) * 4, 9, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Vertical light beam
    const beam = ctx.createLinearGradient(0, bobY - 40, 0, FLOOR_Y + 4);
    beam.addColorStop(0, `${core}00`);
    beam.addColorStop(0.5, `${core}2E`);
    beam.addColorStop(1, `${core}05`);
    ctx.fillStyle = beam;
    ctx.fillRect(orb.x - 18, bobY - 40, 36, FLOOR_Y + 4 - (bobY - 40));

    // Outer orb glow
    const glow = ctx.createRadialGradient(orb.x, bobY, 6, orb.x, bobY, orb.radius * 1.9);
    glow.addColorStop(0, `${rim}CC`);
    glow.addColorStop(0.5, `${core}55`);
    glow.addColorStop(1, `${core}00`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(orb.x, bobY, orb.radius * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Crisp arcade emblem body
    ctx.fillStyle = '#090B10';
    ctx.strokeStyle = rim;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(orb.x, bobY, orb.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(orb.x, bobY, orb.radius - 5, 0, Math.PI * 2);
    ctx.fill();

    // Bold inner symbol
    ctx.font = 'italic 900 16px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#090B10';
    ctx.fillText(label, orb.x, bobY + 1);

    ctx.restore();
  }
}

function drawCallouts(ctx: CanvasRenderingContext2D, sim: CombatSimulation) {
  for (const c of sim.callouts) {
    const alpha = Math.min(1, c.life / (c.maxLife * 0.25));
    const isBanner =
      c.text === 'COUNTER!' ||
      c.text === 'FIRST ATTACK!' ||
      c.text === 'CLASH!' ||
      c.text === 'PARRY!' ||
      c.text === 'ATLAS FURY!' ||
      c.text === 'PERFECT!' ||
      c.text === 'CLUTCH COMEBACK!' ||
      c.text.startsWith('SUPER');

    ctx.save();
    // Force LTR so English comic callouts ("PARRY!", "CHAIN!", "-130") never reverse punctuation on Arabic pages!
    ctx.direction = 'ltr';
    ctx.globalAlpha = alpha;
    ctx.translate(c.x, c.y);

    if (isBanner) {
      ctx.rotate(-0.11);
      ctx.font = `italic 900 ${Math.round(34 * c.scale)}px "Barlow Condensed", sans-serif`;
      const tw = ctx.measureText(c.text).width + 32;
      const th = 34 * c.scale;
      // Spiky dark Street Fighter comic backing ribbon (subtle translucency keeps fighters visible!)
      ctx.fillStyle = c.text === 'COUNTER!' ? 'rgba(153, 27, 27, 0.88)' : 'rgba(9, 11, 16, 0.84)';
      ctx.strokeStyle = '#090B10';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-tw * 0.56, -th * 0.52);
      ctx.lineTo(tw * 0.52, -th * 0.62);
      ctx.lineTo(tw * 0.58, th * 0.42);
      ctx.lineTo(-tw * 0.5, th * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = '#090B10';
      ctx.strokeText(c.text, 0, 2);
      const grad = ctx.createLinearGradient(0, -th * 0.5, 0, th * 0.5);
      grad.addColorStop(0, '#FEF08A');
      grad.addColorStop(1, c.color);
      ctx.fillStyle = grad;
      ctx.fillText(c.text, 0, 2);
    } else {
      ctx.font = `italic 900 ${Math.round(34 * c.scale)}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = '#090B10';
      ctx.strokeText(c.text, 0, 0);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, 0, 0);
    }
    ctx.restore();
  }
}

function drawSuperCutIn(
  ctx: CanvasRenderingContext2D,
  cut: NonNullable<CombatSimulation['superCutIn']>,
  t: number
) {
  const def = getFighter(cut.fighterId);
  const progress = 1 - cut.timer / cut.duration;
  const slideIn = Math.min(1, progress * 5.8);

  ctx.save();
  ctx.fillStyle = 'rgba(4, 6, 14, 0.88)';
  ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

  const bandY = 165;
  const bandH = 310;

  ctx.fillStyle = '#0B0F1A';
  ctx.beginPath();
  ctx.moveTo(0, bandY + 14);
  ctx.lineTo(ARENA_WIDTH, bandY - 14);
  ctx.lineTo(ARENA_WIDTH, bandY + bandH - 14);
  ctx.lineTo(0, bandY + bandH + 14);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = cut.color;
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.strokeStyle = `${cut.color}BB`;
  ctx.lineWidth = 3.5;
  for (let i = 0; i < 20; i++) {
    const ly = bandY + 12 + i * 15;
    const lx = ((t * 2100 + i * 210) % (ARENA_WIDTH + 320)) - 200;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + 220, ly);
    ctx.stroke();
  }

  // Elemental radial burst behind portrait (zero shadowBlur!)
  const burstCx = cut.slot === 1 ? 215 : ARENA_WIDTH - 215;
  const burstCy = bandY + bandH * 0.5;
  const burstGrad = ctx.createRadialGradient(burstCx, burstCy, 24, burstCx, burstCy, 320);
  burstGrad.addColorStop(0, '#FFFFFFAA');
  burstGrad.addColorStop(0.32, `${cut.color}66`);
  burstGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = burstGrad;
  ctx.beginPath();
  ctx.arc(burstCx, burstCy, 320, 0, Math.PI * 2);
  ctx.fill();

  const img = portraitCache.get(def.id);
  const isLeft = cut.slot === 1;
  const targetX = isLeft ? 65 : ARENA_WIDTH - 365;
  const startX = isLeft ? -320 : ARENA_WIDTH + 80;
  const px = startX + (targetX - startX) * slideIn;

  if (img && img.complete && img.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(px + 18, bandY + 8);
    ctx.lineTo(px + 305, bandY + 8);
    ctx.lineTo(px + 285, bandY + bandH - 8);
    ctx.lineTo(px, bandY + bandH - 8);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, px - 6, bandY - 30, 320, 410);
    ctx.restore();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(px + 18, bandY + 8);
    ctx.lineTo(px + 305, bandY + 8);
    ctx.lineTo(px + 285, bandY + bandH - 8);
    ctx.lineTo(px, bandY + bandH - 8);
    ctx.closePath();
    ctx.stroke();
  }

  // Spinning geometric elemental diamond crest watermark behind move title
  ctx.save();
  ctx.translate(isLeft ? ARENA_WIDTH - 220 : 220, bandY + bandH * 0.5);
  ctx.rotate(t * 1.8);
  ctx.strokeStyle = `${cut.color}55`;
  ctx.lineWidth = 6;
  ctx.strokeRect(-72, -72, 144, 144);
  ctx.rotate(Math.PI * 0.25);
  ctx.strokeStyle = '#FFFFFF33';
  ctx.lineWidth = 3;
  ctx.strokeRect(-52, -52, 104, 104);
  ctx.restore();

  const textX = isLeft ? 415 : 110;
  ctx.textAlign = 'left';
  ctx.font = 'italic 900 34px "Barlow Condensed", sans-serif';
  ctx.fillStyle = cut.color;
  ctx.fillText(`SUPER ART · ${def.name}`, textX, bandY + 110);

  ctx.font = 'italic 900 78px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#090B10';
  ctx.strokeText(cut.moveName.toUpperCase(), textX, bandY + 195);
  const txtGrad = ctx.createLinearGradient(0, bandY + 132, 0, bandY + 205);
  txtGrad.addColorStop(0, '#FFFFFF');
  txtGrad.addColorStop(1, '#FDE047');
  ctx.fillStyle = txtGrad;
  ctx.fillText(cut.moveName.toUpperCase(), textX, bandY + 195);

  ctx.font = '700 22px "Cairo", "Barlow Condensed", sans-serif';
  ctx.fillStyle = '#E2E8F0';
  ctx.fillText(def.titleAr, textX, bandY + 236);

  // Brief elemental entry flare flash
  if (progress < 0.22) {
    ctx.fillStyle = `rgba(255, 255, 255, ${((0.22 - progress) * 2.2).toFixed(2)})`;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
  }

  ctx.restore();
}

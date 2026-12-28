import {
  computeTargetJoints,
  createNeutralJoints,
  FighterRigMetrics,
  getFighterRigMetrics,
  lerpJointAngles,
  RigJointAngles,
  SkeletonPoints,
  solveSkeletonPoints,
  Vec2,
} from './animationRig';
import { FighterDef, FighterRuntime } from './types';

interface SmoothedRigEntry {
  joints: RigJointAngles;
  lastTime: number;
  fighterId: string;
  lastFacing: 1 | -1;
  turnTimer: number;
}

// Per-fighter smoothed joint angle cache for silky 60fps transitions
const rigStateMap = new Map<string, SmoothedRigEntry>();

/**
 * Extracts ONLY the fighter's real head, face, hair/hat from the clean chroma-keyed sprite
 * so it mounts seamlessly onto the animated 14-bone martial-arts skeleton neck!
 */
export function buildFighterHeadSprite(
  sprite: HTMLCanvasElement,
  fighterId: string
): HTMLCanvasElement | null {
  const w = sprite.width;
  const h = sprite.height;
  const sctx = sprite.getContext('2d', { willReadFrequently: true });
  if (!sctx) return null;

  // Tight per-fighter chin / neck cutoff ratio inside the chroma-keyed sprite (zero stray fists/collars)
  const neckMap: Record<string, { cutY: number; minU: number; maxU: number }> = {
    riyad: { cutY: 0.330, minU: 0.21, maxU: 0.67 },
    mehdi: { cutY: 0.205, minU: 0.33, maxU: 0.61 },
    simo: { cutY: 0.205, minU: 0.28, maxU: 0.54 },
    malak: { cutY: 0.238, minU: 0.21, maxU: 0.69 },
    jaouhara: { cutY: 0.184, minU: 0.38, maxU: 0.71 },
    zakaria: { cutY: 0.194, minU: 0.505, maxU: 0.675 },
    hamada: { cutY: 0.190, minU: 0.36, maxU: 0.66 },
  };
  const cfg = neckMap[fighterId] ?? { cutY: 0.21, minU: 0.32, maxU: 0.68 };

  const cutPxY = Math.min(h, Math.round(h * cfg.cutY));
  const minPxX = Math.max(0, Math.round(w * cfg.minU));
  const maxPxX = Math.min(w, Math.round(w * cfg.maxU));
  const src = sctx.getImageData(0, 0, w, cutPxY).data;

  // Flood-fill ONLY the main connected head island around the head center so zero stray props/taco slivers survive!
  const winW = maxPxX - minPxX;
  const winH = cutPxY;
  if (winW <= 4 || winH <= 4) return null;

  const visited = new Uint8Array(winW * winH);
  const keep = new Uint8Array(winW * winH);

  // Locate a guaranteed opaque seed pixel near head center
  const seedCX = Math.floor(winW * 0.5);
  const seedCY = Math.floor(winH * 0.45);
  let startIdx = -1;
  outer: for (let rad = 0; rad < Math.max(winW, winH) * 0.45; rad += 2) {
    for (let dy = -rad; dy <= rad; dy += 2) {
      for (let dx = -rad; dx <= rad; dx += 2) {
        const lx = seedCX + dx;
        const ly = seedCY + dy;
        if (lx < 0 || lx >= winW || ly < 0 || ly >= winH) continue;
        const gx = minPxX + lx;
        if (src[(ly * w + gx) * 4 + 3] > 64) {
          startIdx = ly * winW + lx;
          break outer;
        }
      }
    }
  }
  if (startIdx < 0) return null;

  const queue = new Int32Array(winW * winH);
  let qHead = 0;
  let qTail = 0;
  queue[qTail++] = startIdx;
  visited[startIdx] = 1;
  keep[startIdx] = 1;

  let bx0 = winW;
  let by0 = winH;
  let bx1 = 0;
  let by1 = 0;

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const lx = idx % winW;
    const ly = (idx - lx) / winW;
    if (lx < bx0) bx0 = lx;
    if (lx > bx1) bx1 = lx;
    if (ly < by0) by0 = ly;
    if (ly > by1) by1 = ly;

    // 4-neighbor expansion across opaque pixels
    const nbs = [
      lx > 0 ? idx - 1 : -1,
      lx + 1 < winW ? idx + 1 : -1,
      ly > 0 ? idx - winW : -1,
      ly + 1 < winH ? idx + winW : -1,
    ];
    for (let i = 0; i < 4; i++) {
      const ni = nbs[i];
      if (ni < 0 || visited[ni]) continue;
      visited[ni] = 1;
      const nx = ni % winW;
      const ny = (ni - nx) / winW;
      const gx = minPxX + nx;
      if (src[(ny * w + gx) * 4 + 3] > 36) {
        keep[ni] = 1;
        queue[qTail++] = ni;
      }
    }
  }

  if (bx1 <= bx0 || by1 <= by0) return null;

  const cw = bx1 - bx0 + 2;
  const ch = by1 - by0 + 2;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const octx = out.getContext('2d');
  if (!octx) return null;

  const dstImg = octx.createImageData(cw, ch);
  const dst = dstImg.data;
  const fadeStart = ch * 0.9;

  for (let y = 0; y < ch; y++) {
    const ly = by0 + y;
    if (ly >= winH) continue;
    const fade = y > fadeStart ? Math.max(0, 1 - (y - fadeStart) / Math.max(1, ch - fadeStart)) : 1;

    for (let x = 0; x < cw; x++) {
      const lx = bx0 + x;
      if (lx >= winW) continue;
      if (!keep[ly * winW + lx]) continue;

      const gx = minPxX + lx;
      const so = (ly * w + gx) * 4;
      const doff = (y * cw + x) * 4;
      dst[doff] = src[so];
      dst[doff + 1] = src[so + 1];
      dst[doff + 2] = src[so + 2];
      dst[doff + 3] = Math.round(src[so + 3] * fade);
    }
  }

  octx.putImageData(dstImg, 0, 0);
  return out;
}

/**
 * Extracts a clean, background-stripped, forward-facing portrait head cutout from character cards
 * (Zahra, Badr, Zineb, DrZack, Rania) so every face locks naturally onto the neck & collar with zero sticker ring.
 */
export function buildPortraitHeadSprite(
  img: HTMLImageElement,
  fighterId: string
): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || img.naturalWidth === 0 || img.naturalHeight === 0) {
    return null;
  }
  const cropMap: Record<
    string,
    { cx: number; cy: number; rx: number; ry: number; flipX?: boolean; crownHeight?: number }
  > = {
    zahra: { cx: 0.562, cy: 0.225, rx: 0.114, ry: 0.106, flipX: false },
    riyad: { cx: 0.535, cy: 0.276, rx: 0.094, ry: 0.087, flipX: false },
    badr: { cx: 0.602, cy: 0.260, rx: 0.116, ry: 0.120, flipX: true },
    zineb: { cx: 0.562, cy: 0.186, rx: 0.132, ry: 0.116, flipX: false },
    drzack: { cx: 0.572, cy: 0.181, rx: 0.096, ry: 0.112, flipX: false },
    rania: { cx: 0.602, cy: 0.172, rx: 0.122, ry: 0.116, flipX: false },
  };
  const cfg = cropMap[fighterId] ?? { cx: 0.55, cy: 0.22, rx: 0.14, ry: 0.13, flipX: false };

  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const sx = Math.max(0, Math.round((cfg.cx - cfg.rx) * nw));
  const sy = Math.max(0, Math.round((cfg.cy - cfg.ry) * nh));
  const sw = Math.min(nw - sx, Math.round(cfg.rx * 2 * nw));
  const sh = Math.min(nh - sy, Math.round(cfg.ry * 2 * nh));
  if (sw < 16 || sh < 16) return null;

  const outSize = 180;
  const outW = outSize;
  const outH = Math.round((sh / sw) * outSize);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.save();
  if (cfg.flipX) {
    // Flip raw portrait horizontally so fighter faces forward (+X) toward opponent
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, outW, outH);
  const d = imgData.data;

  // Sample upper-left and upper-right outer corner colors to peel exterior sky/fire/neon backdrop
  const samplePixel = (px: number, py: number): [number, number, number] => {
    const o = (py * outW + px) * 4;
    return [d[o], d[o + 1], d[o + 2]];
  };
  const bgSeeds: [number, number, number][] = [
    samplePixel(2, 2),
    samplePixel(outW - 3, 2),
    samplePixel(Math.floor(outW * 0.15), 2),
    samplePixel(Math.floor(outW * 0.85), 2),
  ];

  const isEdgeBgColor = (r: number, g: number, b: number): boolean => {
    // Protect dark hair, beard, glasses, and comic ink lines from backdrop stripping
    const luma = r * 0.299 + g * 0.587 + b * 0.114;
    if (luma < 85) return false;
    for (const [sr, sg, sb] of bgSeeds) {
      const dist = Math.abs(r - sr) + Math.abs(g - sg) + Math.abs(b - sb);
      if (dist < 64) return true;
    }
    // Strip vivid blue sky or blazing orange flame halos touching outer edges while keeping warm skin
    if (b > r + 42 && b > 135) return true;
    if (r > 235 && g > 145 && b < 65 && r - b > 170) return true;
    return false;
  };

  // Perimeter BFS peels contiguous backdrop from top/left/right corners without eating interior face, hair, or jaw
  const total = outW * outH;
  const visited = new Uint8Array(total);
  const bgMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qh = 0;
  let qt = 0;
  const trySeed = (idx: number) => {
    if (visited[idx]) return;
    visited[idx] = 1;
    const o = idx * 4;
    if (isEdgeBgColor(d[o], d[o + 1], d[o + 2])) {
      bgMask[idx] = 1;
      queue[qt++] = idx;
    }
  };
  for (let x = 0; x < outW; x++) {
    trySeed(x);
  }
  for (let y = 0; y < Math.floor(outH * 0.78); y++) {
    trySeed(y * outW);
    trySeed(y * outW + outW - 1);
  }
  const centerX = outW * 0.5;
  const centerY = outH * 0.5;
  while (qh < qt) {
    const idx = queue[qh++];
    const cx = idx % outW;
    const cy = (idx - cx) / outW;
    // Generous protection radius keeps full temples, ears, hair crown, and bearded jawline solid
    const innerDist = Math.hypot((cx - centerX) / (outW * 0.34), (cy - centerY) / (outH * 0.35));
    if (innerDist < 0.85) continue;
    const nbs = [
      cx > 0 ? idx - 1 : -1,
      cx + 1 < outW ? idx + 1 : -1,
      cy > 0 ? idx - outW : -1,
      cy + 1 < Math.floor(outH * 0.85) ? idx + outW : -1,
    ];
    for (let i = 0; i < 4; i++) {
      const ni = nbs[i];
      if (ni >= 0) trySeed(ni);
    }
  }

  // Gentle anatomical feather keeping full chin & hair volume intact
  const halfW = outW * 0.5;
  const halfH = outH * 0.5;
  for (let y = 0; y < outH; y++) {
    const ny = (y - halfH) / halfH;
    const jawPinch = ny > 0.45 ? Math.max(0.78, 1 - (ny - 0.45) * 0.25) : 1;
    for (let x = 0; x < outW; x++) {
      const idx = y * outW + x;
      const off = idx * 4;
      if (bgMask[idx]) {
        d[off + 3] = 0;
        continue;
      }
      const nx = (x - halfW) / (halfW * jawPinch);
      const dist = Math.hypot(nx, ny);
      if (dist >= 0.99) {
        d[off + 3] = 0;
      } else if (dist > 0.85) {
        const fade = 1 - (dist - 0.85) / 0.14;
        d[off + 3] = Math.round(d[off + 3] * fade * fade);
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  return out;
}

export function stepAndSolveFighterRig(
  f: FighterRuntime,
  def: FighterDef,
  timeSec: number,
  rigNamespace = 'arena',
  opponent?: { x: number; y: number }
): { joints: RigJointAngles; sk: SkeletonPoints; metrics: FighterRigMetrics; headTurnScaleX: number } {
  const key = `${rigNamespace}_${f.slot}`;
  const metrics = getFighterRigMetrics(def.id);
  const target = computeTargetJoints(f, def, timeSec, opponent);

  let entry = rigStateMap.get(key);
  if (!entry || entry.fighterId !== def.id || Math.abs(timeSec - entry.lastTime) > 0.5) {
    entry = {
      joints: target,
      lastTime: timeSec,
      fighterId: def.id,
      lastFacing: f.facing,
      turnTimer: 0,
    };
    rigStateMap.set(key, entry);
  } else {
    const dt = Math.max(0.001, Math.min(0.05, timeSec - entry.lastTime));
    if (f.facing !== entry.lastFacing) {
      entry.lastFacing = f.facing;
      entry.turnTimer = 0.15;
    } else if (entry.turnTimer > 0) {
      entry.turnTimer = Math.max(0, entry.turnTimer - dt);
    }
    const isAttackActive = f.state === 'attack' && target.strikeIntensity > 0;
    entry.joints = lerpJointAngles(
      entry.joints,
      target,
      dt,
      isAttackActive,
      false
    );
    entry.lastTime = timeSec;
  }

  const sk = solveSkeletonPoints(entry.joints, metrics);

  // Plant lowest foot cleanly onto stage floor when grounded (unless floating haunted/telekinesis or knocked down)
  if (
    f.isGrounded &&
    f.statusEffect !== 'haunted' &&
    f.statusEffect !== 'telekinesis' &&
    f.state !== 'knockdown' &&
    f.state !== 'ko'
  ) {
    const lowestFootY = Math.max(sk.backFoot.y, sk.frontFoot.y) + 8 * sk.scale;
    const shiftY = -lowestFootY;
    shiftSkeletonY(sk, shiftY);
  }

  const turnProgress = entry.turnTimer / 0.15; // 1 -> 0
  const headTurnScaleX = 1 - turnProgress * 0.42;

  return { joints: entry.joints, sk, metrics, headTurnScaleX };
}

function shiftSkeletonY(sk: SkeletonPoints, dy: number): void {
  sk.pelvis.y += dy;
  sk.chest.y += dy;
  sk.neck.y += dy;
  sk.head.y += dy;
  sk.backShoulder.y += dy;
  sk.backElbow.y += dy;
  sk.backHand.y += dy;
  sk.frontShoulder.y += dy;
  sk.frontElbow.y += dy;
  sk.frontHand.y += dy;
  sk.backHip.y += dy;
  sk.backKnee.y += dy;
  sk.backFoot.y += dy;
  sk.frontHip.y += dy;
  sk.frontKnee.y += dy;
  sk.frontFoot.y += dy;
}

/**
 * Draws a sculpted Capcom / Guilty Gear comic cel-shaded anatomical limb segment
 * with organic bicep/calf muscle & fabric curvature, 2-tone cel shadow, angled comic crease,
 * colored rim highlight, and bold crisp ink outline!
 */
function drawCelLimb(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  rA: number,
  rB: number,
  fill: string,
  shadow: string,
  highlight?: string,
  bulge = 1.18,
  rimColor?: string,
  creaseColor?: string
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ang = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(a.x, a.y);
  ctx.rotate(ang);

  const midR = Math.max(rA, rB) * bulge;
  const midX = len * 0.4;

  const traceSculptedLimb = () => {
    ctx.beginPath();
    ctx.moveTo(0, -rA);
    ctx.quadraticCurveTo(midX, -midR, len, -rB);
    ctx.arc(len, 0, rB, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.quadraticCurveTo(midX, midR * 0.94, 0, rA);
    ctx.arc(0, 0, rA, Math.PI * 0.5, -Math.PI * 0.5);
    ctx.closePath();
  };

  // Solid matte base fill (zero plastic tube gradient)
  traceSculptedLimb();
  ctx.fillStyle = fill;
  ctx.fill();

  // Clipped crisp 2-tone comic cel shadow + clean narrow specular + rim light + ink creases
  ctx.save();
  traceSculptedLimb();
  ctx.clip();

  // Crisp lower cel shadow band
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.moveTo(-rA, rA * 0.08);
  ctx.quadraticCurveTo(midX * 0.92, midR * 0.24, len + rB, rB * 0.06);
  ctx.lineTo(len + rB, midR + 14);
  ctx.lineTo(-rA, midR + 14);
  ctx.closePath();
  ctx.fill();

  // Clean narrow top highlight stripe (sharp comic sheen, not glossy white tube)
  ctx.fillStyle = highlight ?? 'rgba(255, 255, 255, 0.22)';
  ctx.globalAlpha = highlight ? 0.28 : 1;
  ctx.beginPath();
  ctx.moveTo(len * 0.08, -rA * 0.78);
  ctx.quadraticCurveTo(midX, -midR * 0.84, len * 0.92, -rB * 0.74);
  ctx.quadraticCurveTo(midX, -midR * 0.42, len * 0.08, -rA * 0.46);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Stage / elemental rim highlight along top leading edge
  if (rimColor) {
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = Math.max(1.4, Math.min(rA, rB) * 0.22);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(len * 0.1, -rA * 0.88);
    ctx.quadraticCurveTo(midX, -midR * 0.9, len * 0.9, -rB * 0.86);
    ctx.stroke();
  }

  // Crisp comic fabric / anatomy crease folds
  ctx.strokeStyle = creaseColor ?? 'rgba(9, 11, 16, 0.48)';
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(len * 0.34, -midR * 0.04);
  ctx.quadraticCurveTo(len * 0.44, midR * 0.28, len * 0.36, midR * 0.66);
  ctx.moveTo(len * 0.66, -rB * 0.1);
  ctx.quadraticCurveTo(len * 0.72, midR * 0.2, len * 0.64, midR * 0.56);
  ctx.stroke();

  ctx.restore();

  // Bold crisp comic black ink outline (matches friefam.ai.studio!)
  traceSculptedLimb();
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 2.8;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rMatch = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(hex);
  if (rMatch) {
    return [Number(rMatch[1]), Number(rMatch[2]), Number(rMatch[3])];
  }
  return null;
}

function darkenHex(hex: string, factor = 0.68): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 'rgba(9, 11, 16, 0.32)';
  // Cool-shifted comic shadow (keeps dark blues/blacks from turning muddy)
  const r = Math.max(0, Math.round(rgb[0] * factor * 0.96));
  const g = Math.max(0, Math.round(rgb[1] * factor * 0.98));
  const b = Math.min(255, Math.round(rgb[2] * factor * 1.06 + (1 - factor) * 14));
  return `rgb(${r}, ${g}, ${b})`;
}

function lightenHex(hex: string, amount = 0.24): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 'rgba(255, 255, 255, 0.22)';
  const r = Math.min(255, Math.round(rgb[0] + (255 - rgb[0]) * amount));
  const g = Math.min(255, Math.round(rgb[1] + (248 - rgb[1]) * amount));
  const b = Math.min(255, Math.round(rgb[2] + (235 - rgb[2]) * amount));
  return `rgb(${r}, ${g}, ${b})`;
}

function rgbaHex(hex: string, alpha: number): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return `rgba(255, 255, 255, ${alpha})`;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function drawMiniFlameTongue(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  t: number
): void {
  ctx.save();
  ctx.translate(x, y);
  const flicker = Math.sin(t * 24) * 0.14;
  const sway = Math.sin(t * 17) * size * 0.18;

  // Soft warm ambient glow behind flame (zero shadowBlur!)
  const aura = ctx.createRadialGradient(0, -size * 0.35, 1, 0, -size * 0.35, size * 1.45);
  aura.addColorStop(0, 'rgba(254, 240, 138, 0.65)');
  aura.addColorStop(0.5, 'rgba(249, 115, 22, 0.32)');
  aura.addColorStop(1, 'rgba(239, 68, 68, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, -size * 0.35, size * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Outer roaring crimson-red flame silhouette
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.moveTo(0, size * 0.25);
  ctx.bezierCurveTo(size * 0.85, size * 0.08, size * 0.72, -size * 0.58, sway, -size * (1.28 + flicker));
  ctx.bezierCurveTo(-size * 0.72, -size * 0.58, -size * 0.85, size * 0.08, 0, size * 0.25);
  ctx.closePath();
  ctx.fill();

  // Side flame lick
  ctx.fillStyle = '#F97316';
  ctx.beginPath();
  ctx.moveTo(size * 0.1, size * 0.15);
  ctx.quadraticCurveTo(size * 0.68, -size * 0.12, size * 0.55 + sway * 0.6, -size * (0.82 - flicker * 0.5));
  ctx.quadraticCurveTo(size * 0.22, -size * 0.35, 0, size * 0.1);
  ctx.closePath();
  ctx.fill();

  // Bright yellow mid flame
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.moveTo(0, size * 0.18);
  ctx.bezierCurveTo(size * 0.52, size * 0.02, size * 0.44, -size * 0.42, sway * 0.6, -size * (0.94 + flicker * 0.6));
  ctx.bezierCurveTo(-size * 0.44, -size * 0.42, -size * 0.52, size * 0.02, 0, size * 0.18);
  ctx.closePath();
  ctx.fill();

  // Hot white-blue inner core
  ctx.fillStyle = '#60A5FA';
  ctx.beginPath();
  ctx.ellipse(0, -size * 0.05, size * 0.26, size * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(0, -size * 0.02, size * 0.13, size * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawCelBoot(
  ctx: CanvasRenderingContext2D,
  foot: Vec2,
  shinAngle: number,
  scale: number,
  shoeColor: string,
  accentColor: string,
  isKickEnlarged: boolean,
  fighterId: string
): void {
  const boost = isKickEnlarged ? 1.3 : 1.0;
  const s = scale * boost;
  const footRot = -(shinAngle) * 0.52;
  const isWhiteSneaker = fighterId === 'zakaria' || fighterId === 'zineb';
  const isRedSneaker = fighterId === 'riyad';

  ctx.save();
  ctx.translate(foot.x, foot.y);
  ctx.rotate(footRot);

  const upperColor = isWhiteSneaker ? '#F8FAFC' : shoeColor;

  // Sculpted sneaker / combat boot upper with crisp cel-shaded fill and bold ink outline
  ctx.fillStyle = upperColor;
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-12 * s, -10.5 * s);
  ctx.lineTo(8 * s, -10.5 * s);
  ctx.quadraticCurveTo(21 * s, -5 * s, 28 * s, 2 * s);
  ctx.lineTo(28 * s, 9 * s);
  ctx.lineTo(-14.5 * s, 9 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisp angled toe highlight stripe
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.moveTo(4 * s, -8.5 * s);
  ctx.quadraticCurveTo(15 * s, -5 * s, 22 * s, 0.5 * s);
  ctx.lineTo(18 * s, 2.5 * s);
  ctx.quadraticCurveTo(11 * s, -2.5 * s, 2 * s, -6 * s);
  ctx.closePath();
  ctx.fill();

  // Athletic outsole
  ctx.fillStyle = isWhiteSneaker || isRedSneaker ? '#FFFFFF' : '#0F172A';
  ctx.beginPath();
  ctx.roundRect(-14.5 * s, 5.5 * s, 43.5 * s, 5.2 * s, 2.2);
  ctx.fill();
  ctx.stroke();

  // Crisp outsole rim strip
  ctx.fillStyle = accentColor;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(-11 * s, 6.4 * s, 36 * s, 1.5 * s);
  ctx.globalAlpha = 1;

  // Tongue & crisp Street Fighter lace hash marks
  ctx.strokeStyle = isWhiteSneaker ? '#090B10' : accentColor;
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(8 * s, -6.5 * s);
  ctx.lineTo(13.5 * s, -4.2 * s);
  ctx.moveTo(11.5 * s, -3.2 * s);
  ctx.lineTo(16.5 * s, -1.2 * s);
  ctx.stroke();

  if (isRedSneaker || isWhiteSneaker) {
    ctx.fillStyle = isWhiteSneaker ? accentColor : '#FFFFFF';
    ctx.fillRect(-5 * s, -2 * s, 12 * s, 3.2 * s);
  } else {
    ctx.fillStyle = accentColor;
    ctx.fillRect(-6.5 * s, -3 * s, 14.5 * s, 3.2 * s);
  }
  ctx.restore();
}

function drawCelHand(
  ctx: CanvasRenderingContext2D,
  hand: Vec2,
  forearmAngle: number,
  scale: number,
  def: FighterDef,
  handPose: RigJointAngles['handPose'],
  isEnlarged: boolean,
  isFront: boolean
): void {
  const pal = def.palette;
  const boost = isEnlarged ? 1.42 : 1.0;
  const s = scale * boost;
  const rot = Math.PI * 0.5 - forearmAngle;

  ctx.save();
  ctx.translate(hand.x, hand.y);
  ctx.rotate(rot);

  // Fire element wielder ignites a live stylized red-yellow-blue mini flame tongue in lead palm!
  if (def.element === 'fire' && isFront && handPose === 'flame') {
    ctx.save();
    ctx.rotate(-rot); // Keep flame rising naturally upward!
    drawMiniFlameTongue(ctx, 2 * s, -10 * s, 16 * s, performance.now() * 0.001);
    ctx.restore();
  }

  const hasFingerlessGloves =
    def.id === 'zakaria' ||
    def.id === 'zahra' ||
    def.id === 'jaouhara' ||
    def.id === 'rania' ||
    def.id === 'badr';
  const gloveFill = hasFingerlessGloves ? '#18181B' : pal.skin;
  const fingerFill = def.id === 'badr' ? '#27272A' : pal.skin;

  if (handPose === 'open_palm') {
    // Articulated Street Fighter Open Hadouken Palm with splayed fingers & thumb!
    ctx.fillStyle = fingerFill;
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.2;
    const fingerSpecs = [
      { ang: -0.68, len: 10.5, y0: -5.5 },
      { ang: -0.22, len: 13.5, y0: -3.5 },
      { ang: 0.08, len: 14, y0: 0 },
      { ang: 0.36, len: 12.5, y0: 3.5 },
      { ang: 0.72, len: 10, y0: 6 },
    ];
    for (const fg of fingerSpecs) {
      ctx.save();
      ctx.translate(4 * s, fg.y0 * s);
      ctx.rotate(fg.ang);
      ctx.beginPath();
      ctx.roundRect(0, -2.1 * s, fg.len * s, 4.2 * s, 2 * s);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // Palm / fingerless glove back
    ctx.fillStyle = gloveFill;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-6 * s, -7.5 * s, 12.5 * s, 15 * s, 4 * s);
    ctx.fill();
    ctx.stroke();

    // Knuckle specular strip
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(-3 * s, -6 * s, 8 * s, 2.5 * s);

    // Ki energy core glowing from open palm
    const pg = ctx.createRadialGradient(8 * s, 0, 1, 8 * s, 0, 12 * s);
    pg.addColorStop(0, '#FFFFFF');
    pg.addColorStop(0.45, pal.primary);
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(8 * s, 0, 12 * s, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Articulated Street Fighter Boxing/Martial Fist: wrist tape + glove back + 4 curled fingers + thumb
    // Wrist strap / cuff (matches fighter identity — Rania uses fiery crimson-gold!)
    ctx.fillStyle =
      def.id === 'badr'
        ? '#DC2626'
        : def.id === 'zahra'
          ? '#FBBF24'
          : def.id === 'rania'
            ? pal.primary
            : def.id === 'zineb'
              ? '#EAB308'
              : '#334155';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-10 * s, -6.5 * s, 6.5 * s, 13 * s, 2.5 * s);
    ctx.fill();
    ctx.stroke();

    // Main fist body
    ctx.fillStyle = gloveFill;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-5 * s, -8.5 * s, 14 * s, 17 * s, 5 * s);
    ctx.fill();
    ctx.stroke();

    // 4 sculpted curled knuckle segments along the striking face
    ctx.fillStyle = fingerFill;
    ctx.lineWidth = 1.8;
    for (let k = 0; k < 4; k++) {
      const ky = (-6.2 + k * 4.1) * s;
      ctx.beginPath();
      ctx.roundRect(4.5 * s, ky - 1.7 * s, 6.2 * s, 3.6 * s, 1.8 * s);
      ctx.fill();
      ctx.stroke();
    }

    // Folded thumb locked tightly across lower knuckles
    ctx.fillStyle = darkenHex(fingerFill, 0.9);
    ctx.beginPath();
    ctx.roundRect(-1 * s, 3.8 * s, 9.5 * s, 4.8 * s, 2.2 * s);
    ctx.fill();
    ctx.stroke();

    // Subtle energy accent for kinetic/powered fighters
    if (isEnlarged) {
      ctx.fillStyle = pal.primary;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(8 * s, 0, 7 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  ctx.restore();
}

function drawArticulatedTorso(
  ctx: CanvasRenderingContext2D,
  sk: SkeletonPoints,
  metrics: FighterRigMetrics,
  joints: RigJointAngles,
  def: FighterDef,
  t: number,
  facing: 1 | -1
): void {
  const pal = def.palette;
  const s = sk.scale;
  const infl = joints.bellyInflate;
  const topW = metrics.torsoWidthTop * s * (1 + (infl - 1) * 0.35);
  const botW = metrics.torsoWidthBot * s * infl;
  const midW = Math.max(topW, botW) * (infl > 1.1 ? 1.18 : 0.94);

  const mid: Vec2 = {
    x: (sk.pelvis.x + sk.chest.x) * 0.5,
    y: (sk.pelvis.y + sk.chest.y) * 0.5,
  };

  ctx.save();
  ctx.translate(mid.x, mid.y);
  ctx.rotate(sk.spineWorldAngle);
  const halfLen = metrics.torsoLen * 0.54 * s;

  // Dynamic multi-layer billowing cape / lab coat / blazer tails behind torso!
  if (def.palette.outfitStyle === 'hero_armor') {
    // Badr's dramatic double-layered crimson superhero cape with cloth folds & rim highlight!
    const swayA = Math.sin(t * 7.8) * 12 * s;
    const swayB = Math.cos(t * 6.2) * 9 * s;
    const swayC = Math.sin(t * 5.1 + 1.1) * 7 * s;

    // Dark inner shadow lining
    ctx.fillStyle = '#450A0A';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.42, -halfLen + 2 * s);
    ctx.bezierCurveTo(
      -topW * 1.12 + swayA * 0.7,
      halfLen * 0.15,
      -topW * 1.65 + swayB,
      halfLen + 38 * s,
      -topW * 1.48 + swayC,
      halfLen + 74 * s
    );
    ctx.lineTo(-botW * 0.35 + swayA * 0.35, halfLen + 60 * s);
    ctx.lineTo(topW * 0.15, halfLen + 24 * s);
    ctx.lineTo(topW * 0.32, -halfLen + 4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Main sculpted crimson outer cape
    const cg = ctx.createLinearGradient(-topW * 1.5, -halfLen, topW * 0.2, halfLen + 76 * s);
    cg.addColorStop(0, '#F87171');
    cg.addColorStop(0.24, '#DC2626');
    cg.addColorStop(0.68, '#991B1B');
    cg.addColorStop(1, '#5F0D0D');
    ctx.fillStyle = cg;
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.46, -halfLen + 2 * s);
    ctx.bezierCurveTo(
      -topW * 1.2 + swayA,
      halfLen * 0.08,
      -topW * 1.75 + swayB,
      halfLen + 24 * s,
      -topW * 1.72 + swayB * 1.1,
      halfLen + 66 * s
    );
    ctx.quadraticCurveTo(-topW * 1.18 + swayA * 0.6, halfLen + 52 * s, -botW * 0.85 + swayC, halfLen + 64 * s);
    ctx.quadraticCurveTo(-botW * 0.42 + swayA * 0.4, halfLen + 48 * s, -botW * 0.05, halfLen + 38 * s);
    ctx.lineTo(topW * 0.3, -halfLen + 4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crisp anime cloth fold highlight ribbons & shadow pleats
    ctx.strokeStyle = 'rgba(69, 10, 10, 0.72)';
    ctx.lineWidth = 3.2 * s;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.52, -halfLen + 10 * s);
    ctx.quadraticCurveTo(-topW * 1.05 + swayA * 0.7, halfLen * 0.45, -botW * 0.82 + swayC, halfLen + 60 * s);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(254, 202, 202, 0.52)';
    ctx.lineWidth = 2.4 * s;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.48, -halfLen + 3 * s);
    ctx.bezierCurveTo(
      -topW * 1.12 + swayA * 0.9,
      halfLen * 0.05,
      -topW * 1.56 + swayB,
      halfLen + 18 * s,
      -topW * 1.62 + swayB * 1.05,
      halfLen + 56 * s
    );
    ctx.stroke();
  } else if (def.palette.outfitStyle === 'lab_coat') {
    // DrZack's billowing twin-tail white pharmacy lab coat with cool shadow fold!
    const sway = Math.sin(t * 6.8) * 8 * s;
    ctx.fillStyle = '#CBD5E1';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-botW * 0.55, halfLen * 0.32);
    ctx.quadraticCurveTo(-botW * 0.98 + sway * 0.5, halfLen + 18 * s, -botW * 1.24 + sway, halfLen + 55 * s);
    ctx.lineTo(-botW * 0.18 + sway * 0.4, halfLen + 45 * s);
    ctx.lineTo(botW * 0.28, halfLen * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.moveTo(-botW * 0.36, halfLen * 0.4);
    ctx.lineTo(-botW * 0.9 + sway * 0.85, halfLen + 46 * s);
    ctx.lineTo(-botW * 0.42 + sway * 0.55, halfLen + 43 * s);
    ctx.closePath();
    ctx.fill();
  } else if (def.palette.outfitStyle === 'medic_jacket') {
    // Zineb's white & gold tactical pharmacist coat flare with sunlit pleat
    const sway = Math.sin(t * 7.2) * 6 * s;
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-botW * 0.52, halfLen * 0.45);
    ctx.quadraticCurveTo(-botW * 0.78 + sway * 0.4, halfLen + 12 * s, -botW * 1.02 + sway, halfLen + 32 * s);
    ctx.lineTo(-botW * 0.12 + sway * 0.5, halfLen + 25 * s);
    ctx.lineTo(botW * 0.18, halfLen * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#EAB308';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-botW * 0.96 + sway, halfLen + 28 * s);
    ctx.lineTo(-botW * 0.14 + sway * 0.5, halfLen + 22 * s);
    ctx.stroke();
  } else if (def.palette.outfitStyle === 'blazer') {
    const sway = Math.sin(t * 7) * 5.5;
    ctx.fillStyle = darkenHex(pal.top, 0.8);
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-botW * 0.5, halfLen * 0.5);
    ctx.quadraticCurveTo(-botW * 0.76 + sway * 0.4, halfLen + 10 * s, -botW * 0.95 + sway, halfLen + 28 * s);
    ctx.lineTo(-botW * 0.1 + sway * 0.5, halfLen + 21 * s);
    ctx.lineTo(botW * 0.15, halfLen * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  const traceTorso = () => {
    ctx.beginPath();
    ctx.moveTo(-topW * 0.5, -halfLen);
    ctx.quadraticCurveTo(0, -halfLen - 7 * s, topW * 0.5, -halfLen);
    ctx.quadraticCurveTo(midW * 0.58, 0, botW * 0.5, halfLen);
    ctx.quadraticCurveTo(0, halfLen + 9 * s * infl, -botW * 0.5, halfLen);
    ctx.quadraticCurveTo(-midW * 0.52, 0, -topW * 0.5, -halfLen);
    ctx.closePath();
  };

  // Base outfit top
  traceTorso();
  ctx.fillStyle = pal.top;
  ctx.fill();

  // Clipped character-specific outfit details + cel shading
  ctx.save();
  traceTorso();
  ctx.clip();

  // Sculpted 2-tone back cel shadow + front lit chest sheen (gives dark suits crisp anime depth!)
  ctx.fillStyle = darkenHex(pal.top, 0.68);
  ctx.beginPath();
  ctx.moveTo(-midW - 4, -halfLen - 12);
  ctx.lineTo(midW * 0.04, -halfLen - 12);
  ctx.quadraticCurveTo(-midW * 0.18, 0, midW * 0.08, halfLen + 14);
  ctx.lineTo(-midW - 4, halfLen + 14);
  ctx.closePath();
  ctx.fill();

  // Warm forward specular highlight band across chest/ribs
  ctx.fillStyle = 'rgba(255, 250, 235, 0.14)';
  ctx.beginPath();
  ctx.moveTo(topW * 0.12, -halfLen);
  ctx.lineTo(topW * 0.52, -halfLen);
  ctx.quadraticCurveTo(midW * 0.56, -halfLen * 0.15, botW * 0.44, halfLen);
  ctx.lineTo(botW * 0.2, halfLen);
  ctx.quadraticCurveTo(midW * 0.34, -halfLen * 0.15, topW * 0.12, -halfLen);
  ctx.closePath();
  ctx.fill();

  // Subtle sculpted comic pectoral / waist crease lines for heroic anatomy
  ctx.strokeStyle = 'rgba(9, 11, 16, 0.44)';
  ctx.lineWidth = 1.9 * s;
  ctx.beginPath();
  ctx.moveTo(-topW * 0.14, -halfLen * 0.18);
  ctx.quadraticCurveTo(topW * 0.16, -halfLen * 0.06, topW * 0.34, -halfLen * 0.24);
  ctx.stroke();

  // Razor elemental rim highlight along the front leading torso contour
  ctx.strokeStyle = rgbaHex(pal.primary, 0.46);
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath();
  ctx.moveTo(topW * 0.44, -halfLen + 4 * s);
  ctx.quadraticCurveTo(midW * 0.5, 0, botW * 0.44, halfLen - 4 * s);
  ctx.stroke();

  // Character signature chest details!
  if (pal.outfitStyle === 'monk_tee') {
    // Mehdi's iconic blue water "5" jersey (counter-flipped so "5" never mirrors!)
    ctx.save();
    ctx.translate(4 * s, 2 * s);
    ctx.scale(facing, 1);
    ctx.fillStyle = '#06B6D4';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.5;
    ctx.font = `900 ${Math.round(36 * s)}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('5', 0, 0);
    ctx.fillText('5', 0, 0);
    ctx.restore();
  } else if (pal.outfitStyle === 'fire_hoodie') {
    // RYAD (Fire Boy): Sleek black hoodie jacket with crimson hood lining, glowing flame emblem & red flame belt!
    ctx.fillStyle = '#0D1017';
    ctx.fillRect(-midW, -halfLen - 10, midW * 2, halfLen * 2 + 20);
    // Crimson inner hood / collar lapels framing the neck
    ctx.fillStyle = '#B91C1C';
    ctx.beginPath();
    ctx.moveTo(-16 * s, -halfLen - 4);
    ctx.lineTo(-4 * s, -halfLen + 14 * s);
    ctx.lineTo(14 * s, -halfLen + 12 * s);
    ctx.lineTo(18 * s, -halfLen - 4);
    ctx.closePath();
    ctx.fill();
    // Red jacket trim along bottom hem
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(-midW, halfLen - 8 * s, midW * 2, 7 * s);
    // Glowing golden-orange flame emblem on the chest
    ctx.fillStyle = '#F97316';
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(4 * s, -18 * s);
    ctx.quadraticCurveTo(15 * s, -6 * s, 9 * s, 6 * s);
    ctx.quadraticCurveTo(4 * s, 11 * s, -1 * s, 6 * s);
    ctx.quadraticCurveTo(-7 * s, -6 * s, 4 * s, -18 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Red belt with round glowing fire buckle at waist
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(-botW * 0.56, halfLen - 1 * s, botW * 1.12, 8 * s);
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.arc(4 * s, halfLen + 3 * s, 6 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (pal.outfitStyle === 'track_hoodie') {
    // Zakaria's crisp black V-chevron stripe on white zip hoodie!
    ctx.fillStyle = '#18181B';
    ctx.beginPath();
    ctx.moveTo(-midW, -10 * s);
    ctx.lineTo(4 * s, 8 * s);
    ctx.lineTo(midW, -10 * s);
    ctx.lineTo(midW, 2 * s);
    ctx.lineTo(4 * s, 20 * s);
    ctx.lineTo(-midW, 2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(4 * s, -halfLen);
    ctx.lineTo(4 * s, halfLen);
    ctx.stroke();
  } else if (pal.outfitStyle === 'blazer') {
    // Simo's open navy blazer + light blue dress shirt V!
    ctx.fillStyle = pal.topAccent;
    ctx.beginPath();
    ctx.moveTo(-4 * s, -halfLen - 4);
    ctx.lineTo(14 * s, -halfLen - 4);
    ctx.lineTo(6 * s, halfLen + 4);
    ctx.lineTo(-2 * s, halfLen + 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  } else if (pal.outfitStyle === 'hoodie') {
    // Malak's hoodie drawstrings + front pocket!
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-2 * s, -halfLen + 4 * s);
    ctx.lineTo(-2 * s, -2 * s);
    ctx.moveTo(7 * s, -halfLen + 4 * s);
    ctx.lineTo(7 * s, -2 * s);
    ctx.stroke();
    ctx.fillStyle = darkenHex(pal.top, 0.88);
    ctx.beginPath();
    ctx.roundRect(-12 * s, 10 * s, 28 * s, 18 * s, 5);
    ctx.fill();
    ctx.stroke();
  } else if (pal.outfitStyle === 'zip_jacket') {
    // Hamada's zip bomber line
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(6 * s, -halfLen);
    ctx.lineTo(6 * s, halfLen);
    ctx.stroke();
  } else if (pal.outfitStyle === 'phoenix_crop') {
    // Zahra's black sleeveless crop-top with golden phoenix emblem + natural midriff!
    ctx.fillStyle = pal.skin;
    ctx.fillRect(-midW, halfLen * 0.24, midW * 2, halfLen * 0.76);
    // Golden Phoenix chest emblem & high-collar gold trim
    ctx.fillStyle = '#FBBF24';
    ctx.fillRect(-midW, -halfLen, midW * 2, 7 * s);
    ctx.fillRect(-midW, halfLen * 0.21, midW * 2, 4 * s);
    // Winged Phoenix crest on chest
    ctx.beginPath();
    ctx.moveTo(4 * s, -8 * s);
    ctx.lineTo(22 * s, -20 * s);
    ctx.lineTo(13 * s, -4 * s);
    ctx.lineTo(4 * s, 6 * s);
    ctx.lineTo(-5 * s, -4 * s);
    ctx.lineTo(-14 * s, -20 * s);
    ctx.closePath();
    ctx.fill();
  } else if (pal.outfitStyle === 'tactical_tank' || pal.outfitStyle === 'assassin_turtleneck') {
    // Tactical belt & buckle at waist
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-midW, halfLen - 11 * s, midW * 2, 12 * s);
    ctx.fillStyle = pal.outfitStyle === 'assassin_turtleneck' ? '#71717A' : '#CBD5E1';
    ctx.fillRect(0, halfLen - 10 * s, 12 * s, 9 * s);
  } else if (pal.outfitStyle === 'hero_armor') {
    // Badr's sculpted black superhero armor + pectoral plate sheen + glowing crimson "B" emblem!
    ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.beginPath();
    ctx.moveTo(-topW * 0.05, -halfLen + 8 * s);
    ctx.lineTo(topW * 0.46, -halfLen + 8 * s);
    ctx.lineTo(topW * 0.32, -4 * s);
    ctx.lineTo(-topW * 0.04, -1 * s);
    ctx.closePath();
    ctx.fill();

    // Sculpted abs/rib armor panels
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(-botW * 0.22, 8 * s);
    ctx.lineTo(botW * 0.26, 8 * s);
    ctx.moveTo(-botW * 0.2, 20 * s);
    ctx.lineTo(botW * 0.24, 20 * s);
    ctx.stroke();

    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 3.2 * s;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.44, -halfLen + 6 * s);
    ctx.lineTo(-topW * 0.12, 4 * s);
    ctx.lineTo(-botW * 0.34, halfLen);
    ctx.moveTo(topW * 0.44, -halfLen + 6 * s);
    ctx.lineTo(topW * 0.24, 4 * s);
    ctx.stroke();
    // Bold crimson "B" chest emblem (always readable forward!)
    ctx.save();
    ctx.translate(6 * s, -6 * s);
    ctx.scale(facing, 1);
    ctx.fillStyle = '#EF4444';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.8;
    ctx.font = `900 ${Math.round(32 * s)}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('B', 0, 0);
    ctx.fillText('B', 0, 0);
    ctx.fillStyle = '#FCA5A5';
    ctx.globalAlpha = 0.55;
    ctx.fillText('B', -0.8, -1.4);
    ctx.restore();
    // Red shoulder cape collar & silver clasps
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(-topW * 0.55, -halfLen - 2 * s, topW * 1.1, 10 * s);
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.arc(-topW * 0.22, -halfLen + 5 * s, 4.5 * s, 0, Math.PI * 2);
    ctx.arc(topW * 0.22, -halfLen + 5 * s, 4.5 * s, 0, Math.PI * 2);
    ctx.fill();
  } else if (pal.outfitStyle === 'medic_jacket') {
    // Zineb's crisp white & gold pharmacist jacket over black fitted top + gold caduceus emblem!
    ctx.fillStyle = '#11131A';
    ctx.beginPath();
    ctx.moveTo(-2 * s, -halfLen - 4);
    ctx.lineTo(14 * s, -halfLen - 4);
    ctx.lineTo(11 * s, halfLen + 4);
    ctx.lineTo(0, halfLen + 4);
    ctx.closePath();
    ctx.fill();
    // Gold jacket trim lapels
    ctx.strokeStyle = '#EAB308';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-2 * s, -halfLen);
    ctx.lineTo(0, halfLen);
    ctx.moveTo(14 * s, -halfLen);
    ctx.lineTo(11 * s, halfLen);
    ctx.stroke();
    // Gold winged caduceus / healing cross on chest
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(-14 * s, -12 * s, 10 * s, 3.2 * s);
    ctx.fillRect(-10.5 * s, -15.5 * s, 3.2 * s, 10 * s);
  } else if (pal.outfitStyle === 'lab_coat') {
    // DrZack's open white pharmacy lab coat over olive-khaki t-shirt + green caduceus emblem!
    ctx.fillStyle = '#8B7D5B';
    ctx.beginPath();
    ctx.moveTo(-4 * s, -halfLen - 4);
    ctx.lineTo(15 * s, -halfLen - 4);
    ctx.lineTo(12 * s, halfLen + 4);
    ctx.lineTo(-2 * s, halfLen + 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // Emerald-green pharmacy caduceus on white coat lapel
    ctx.strokeStyle = '#16A34A';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-12 * s, -14 * s);
    ctx.lineTo(-12 * s, 2 * s);
    ctx.moveTo(-17 * s, -10 * s);
    ctx.quadraticCurveTo(-12 * s, -15 * s, -7 * s, -10 * s);
    ctx.stroke();
  } else if (pal.outfitStyle === 'psychic_suit') {
    // Rania's sleek black bodysuit with sculpted highlights & fighter-palette piping/emblem (fiery red-gold for Fire Power!)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.beginPath();
    ctx.moveTo(-topW * 0.08, -halfLen + 6 * s);
    ctx.lineTo(topW * 0.44, -halfLen + 6 * s);
    ctx.lineTo(topW * 0.28, -2 * s);
    ctx.lineTo(-topW * 0.04, 2 * s);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 3.2 * s;
    ctx.beginPath();
    ctx.moveTo(-topW * 0.34, -halfLen + 4 * s);
    ctx.quadraticCurveTo(-topW * 0.24, 0, -botW * 0.2, halfLen);
    ctx.moveTo(topW * 0.34, -halfLen + 4 * s);
    ctx.quadraticCurveTo(topW * 0.26, 0, botW * 0.28, halfLen);
    ctx.stroke();

    // Inner bright secondary energy seam
    ctx.strokeStyle = rgbaHex(pal.secondary, 0.55);
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.moveTo(topW * 0.34, -halfLen + 4 * s);
    ctx.quadraticCurveTo(topW * 0.26, 0, botW * 0.28, halfLen);
    ctx.stroke();

    ctx.save();
    ctx.translate(5 * s, -6 * s);
    ctx.scale(facing, 1);
    ctx.fillStyle = pal.secondary;
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.6;
    ctx.font = `900 ${Math.round(29 * s)}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText('R', 0, 0);
    ctx.fillText('R', 0, 0);
    ctx.restore();
  }

  // Shiny comic bloated belly gleam when inflated by Riyad's Taco!
  if (infl > 1.15) {
    const bg = ctx.createRadialGradient(12 * s, 4 * s, 4 * s, 8 * s, 4 * s, botW * 0.62);
    bg.addColorStop(0, 'rgba(254, 243, 199, 0.45)');
    bg.addColorStop(0.7, 'rgba(245, 158, 11, 0.14)');
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(8 * s, 4 * s, botW * 0.56, halfLen * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Draw sculpted trouser waist yoke FIRST (underneath the shirt/jacket hem — no exposed robot pelvis ball!)
  ctx.fillStyle = pal.pants;
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-botW * 0.52, halfLen - 8 * s);
  ctx.lineTo(botW * 0.52, halfLen - 8 * s);
  ctx.quadraticCurveTo(botW * 0.56, halfLen + 11 * s, botW * 0.36, halfLen + 17 * s);
  ctx.lineTo(-botW * 0.36, halfLen + 17 * s);
  ctx.quadraticCurveTo(-botW * 0.56, halfLen + 11 * s, -botW * 0.52, halfLen - 8 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crisp comic outline for torso hem overlapping waist cleanly
  traceTorso();
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Belt & buckle cleanly across the waist seam
  if (pal.outfitStyle === 'phoenix_crop') {
    ctx.fillStyle = '#090B10';
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(-botW * 0.52, halfLen - 7 * s, botW * 1.04, 10 * s, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FBBF24';
    ctx.fillRect(0, halfLen - 6 * s, 12 * s, 8 * s);
  } else if (
    pal.outfitStyle === 'tactical_tank' ||
    pal.outfitStyle === 'assassin_turtleneck' ||
    pal.outfitStyle === 'blazer' ||
    pal.outfitStyle === 'hero_armor' ||
    pal.outfitStyle === 'medic_jacket' ||
    pal.outfitStyle === 'psychic_suit'
  ) {
    ctx.fillStyle =
      pal.outfitStyle === 'hero_armor'
        ? '#DC2626'
        : pal.outfitStyle === 'medic_jacket'
          ? '#CA8A04'
          : '#0F172A';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-botW * 0.52, halfLen - 7 * s, botW * 1.04, 10 * s, 3);
    ctx.fill();
    ctx.stroke();

    if (pal.outfitStyle === 'medic_jacket') {
      // Gold "+" buckle on Zineb's belt!
      ctx.fillStyle = '#FEF08A';
      ctx.fillRect(0, halfLen - 6 * s, 11 * s, 8 * s);
      ctx.fillStyle = '#CA8A04';
      ctx.fillRect(4 * s, halfLen - 5 * s, 3 * s, 6 * s);
      ctx.fillRect(2 * s, halfLen - 3.5 * s, 7 * s, 3 * s);
    } else if (pal.outfitStyle === 'psychic_suit') {
      // Palette-synced buckle on Rania's belt (fiery red-gold for Fire Power!)
      ctx.fillStyle = pal.primary;
      ctx.fillRect(1 * s, halfLen - 6 * s, 12 * s, 8 * s);
      ctx.fillStyle = pal.secondary;
      ctx.fillRect(3 * s, halfLen - 4.5 * s, 8 * s, 3 * s);
    } else if (pal.outfitStyle === 'hero_armor') {
      ctx.fillStyle = '#FCA5A5';
      ctx.fillRect(1 * s, halfLen - 5.5 * s, 12 * s, 7 * s);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(3 * s, halfLen - 4.5 * s, 5 * s, 2.2 * s);
    } else {
      ctx.fillStyle = pal.outfitStyle === 'assassin_turtleneck' ? '#71717A' : '#E2E8F0';
      ctx.fillRect(2 * s, halfLen - 5.5 * s, 11 * s, 7 * s);
    }
  }

  ctx.restore();
}

function drawFlowingHairBehind(
  ctx: CanvasRenderingContext2D,
  sk: SkeletonPoints,
  def: FighterDef,
  t: number
): void {
  const hs = def.palette.hairStyle;
  if (
    hs !== 'long_flowing' &&
    hs !== 'curly_long' &&
    hs !== 'sleek_long' &&
    hs !== 'wavy_long' &&
    hs !== 'straight_long'
  ) {
    return;
  }
  const s = sk.scale;
  const waveA = Math.sin(t * 7.2) * 5.5 * s;
  const waveB = Math.cos(t * 6.4) * 4.5 * s;

  ctx.save();
  // Anchor layered hair cascade tightly from the back of skull & neck behind the shoulders
  const isNaturalCascade = def.id === 'zineb' || def.id === 'rania' || def.id === 'zahra';
  const anchorX = sk.neck.x - 5 * s;
  const anchorY = sk.neck.y - 16 * s;
  const strands = isNaturalCascade
    ? [
        { ox: -3, oy: -2, lenX: -19, lenY: 28, width: 15, wv: waveA * 0.65 },
        { ox: 0, oy: 4, lenX: -14, lenY: 38, width: 14, wv: waveB * 0.55 },
        { ox: 4, oy: 8, lenX: -6, lenY: 42, width: 11, wv: -waveA * 0.4 },
      ]
    : [
        { ox: -5, oy: -6, lenX: -34, lenY: 22, width: 15, wv: waveA },
        { ox: -2, oy: 1, lenX: -28, lenY: 38, width: 14, wv: waveB },
        { ox: 2, oy: 8, lenX: -18, lenY: 46, width: 11, wv: -waveA * 0.6 },
      ];

  for (const st of strands) {
    const sx = anchorX + st.ox * s;
    const sy = anchorY + st.oy * s;
    const ex = sx + st.lenX * s + st.wv;
    const ey = sy + st.lenY * s + st.wv * 0.3;

    ctx.fillStyle = def.palette.hair;
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(sx, sy - st.width * 0.45 * s);
    ctx.bezierCurveTo(
      sx + st.lenX * 0.42 * s,
      sy - st.width * 0.25 * s + st.wv * 0.4,
      sx + st.lenX * 0.78 * s,
      ey - st.width * 0.45 * s,
      ex,
      ey
    );
    ctx.bezierCurveTo(
      sx + st.lenX * 0.72 * s,
      ey + st.width * 0.28 * s,
      sx + st.lenX * 0.32 * s,
      sy + st.width * 0.65 * s,
      sx + 5 * s,
      sy + st.width * 0.55 * s
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Glossy anime sheen ribbon across layered hair locks
  ctx.strokeStyle =
    def.id === 'zahra'
      ? 'rgba(251, 191, 36, 0.58)'
      : def.id === 'zineb'
        ? 'rgba(180, 108, 52, 0.52)'
        : def.id === 'rania'
          ? 'rgba(239, 68, 68, 0.28)'
          : 'rgba(212, 212, 216, 0.36)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(anchorX - 8 * s, anchorY + 2 * s);
  ctx.quadraticCurveTo(
    anchorX - 18 * s,
    anchorY + 18 * s + waveA * 0.35,
    anchorX - 24 * s + waveA * 0.55,
    anchorY + 34 * s
  );
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(anchorX - 4 * s, anchorY + 6 * s);
  ctx.quadraticCurveTo(
    anchorX - 13 * s,
    anchorY + 17 * s + waveB * 0.25,
    anchorX - 16 * s + waveB * 0.4,
    anchorY + 28 * s
  );
  ctx.stroke();

  ctx.restore();
}

function drawNeckCollarAnchor(
  ctx: CanvasRenderingContext2D,
  sk: SkeletonPoints,
  def: FighterDef
): void {
  const s = sk.scale;
  const pal = def.palette;

  // 1. Trapezius muscle slopes bridging shoulders into chest/neck
  ctx.save();
  ctx.fillStyle =
    pal.outfitStyle === 'phoenix_crop' || pal.outfitStyle === 'tactical_tank'
      ? darkenHex(pal.skin, 0.88)
      : darkenHex(pal.top, 0.86);
  ctx.strokeStyle = '#090B10';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(sk.backShoulder.x - 4 * s, sk.backShoulder.y - 2 * s);
  ctx.quadraticCurveTo(sk.neck.x - 12 * s, sk.neck.y + 8 * s, sk.neck.x + 8 * s, sk.neck.y + 8 * s);
  ctx.lineTo(sk.frontShoulder.x + 4 * s, sk.frontShoulder.y - 2 * s);
  ctx.lineTo(sk.chest.x, sk.chest.y + 10 * s);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // 2. Sculpted muscular neck with chin cast shadow
  drawCelLimb(
    ctx,
    { x: sk.chest.x - 1 * s, y: sk.chest.y + 4 * s },
    { x: sk.neck.x, y: sk.neck.y - 4 * s },
    12.5 * s,
    10.2 * s,
    pal.skin,
    darkenHex(pal.skin, 0.72),
    undefined,
    1.04
  );

  // Seamless radial under-chin ambient occlusion shadow integrating real head cutout into neck
  const chinAO = ctx.createRadialGradient(sk.neck.x + 1 * s, sk.neck.y - 2 * s, 2 * s, sk.neck.x + 1 * s, sk.neck.y + 1 * s, 16 * s);
  chinAO.addColorStop(0, 'rgba(9, 11, 16, 0.56)');
  chinAO.addColorStop(0.65, 'rgba(9, 11, 16, 0.24)');
  chinAO.addColorStop(1, 'rgba(9, 11, 16, 0)');
  ctx.fillStyle = chinAO;
  ctx.beginPath();
  ctx.ellipse(sk.neck.x + 1 * s, sk.neck.y - 1 * s, 15 * s, 8 * s, sk.headWorldAngle, 0, Math.PI * 2);
  ctx.fill();

  // Subtle neck muscle contour line (sternocleidomastoid)
  ctx.strokeStyle = 'rgba(9, 11, 16, 0.32)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(sk.neck.x - 4 * s, sk.neck.y + 1 * s);
  ctx.lineTo(sk.chest.x + 4 * s, sk.chest.y + 2 * s);
  ctx.stroke();

  // 3. Character-specific collar / hoodie / lapel / turtleneck wrapping smoothly over neck base!
  ctx.translate(sk.chest.x, sk.chest.y);
  ctx.rotate(sk.spineWorldAngle);

  if (pal.outfitStyle === 'track_hoodie' || pal.outfitStyle === 'hoodie' || pal.outfitStyle === 'zip_jacket') {
    // Sleek athletic jacket/hoodie collar hugging neck sides cleanly (Zakaria white hoodie, Malak dark hoodie, Hamada zip collar)
    ctx.fillStyle = pal.outfitStyle === 'track_hoodie' ? '#F8FAFC' : darkenHex(pal.top, 0.94);
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-13 * s, -2 * s);
    ctx.lineTo(-11 * s, -12 * s);
    ctx.quadraticCurveTo(0, -8 * s, 11 * s, -11 * s);
    ctx.lineTo(13 * s, -1 * s);
    ctx.quadraticCurveTo(1 * s, 5 * s, -13 * s, -2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (pal.outfitStyle === 'assassin_turtleneck' || pal.outfitStyle === 'psychic_suit') {
    // Sleek high mock turtleneck (Rania fire-trimmed, Jaouhara obsidian) covering full neck width
    ctx.fillStyle = '#11131A';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-14 * s, -18 * s, 28 * s, 17 * s, 4 * s);
    ctx.fill();
    ctx.stroke();
    if (pal.outfitStyle === 'psychic_suit') {
      ctx.strokeStyle = pal.primary;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-11 * s, -17 * s);
      ctx.lineTo(11 * s, -17 * s);
      ctx.stroke();
    }
  } else if (pal.outfitStyle === 'phoenix_crop') {
    // Zahra high black-and-gold phoenix mandarin collar
    ctx.fillStyle = '#11131A';
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-12 * s, -16 * s, 24 * s, 12 * s, 3 * s);
    ctx.fill();
    ctx.stroke();
  } else if (pal.outfitStyle === 'hero_armor') {
    // Badr crimson V-neck cape clasp collar leaving room for muscular neck & beard
    ctx.fillStyle = '#DC2626';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-18 * s, -1 * s);
    ctx.lineTo(-14 * s, -11 * s);
    ctx.quadraticCurveTo(0, 0, 15 * s, -9 * s);
    ctx.lineTo(18 * s, 1 * s);
    ctx.quadraticCurveTo(0, 7 * s, -18 * s, -1 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (pal.outfitStyle === 'lab_coat' || pal.outfitStyle === 'medic_jacket' || pal.outfitStyle === 'blazer') {
    // Popped white/navy coat lapels framing inner shirt neatly under chin
    ctx.fillStyle = pal.top;
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-14 * s, -11 * s);
    ctx.lineTo(-4 * s, -3 * s);
    ctx.lineTo(-15 * s, 5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(14 * s, -11 * s);
    ctx.lineTo(5 * s, -3 * s);
    ctx.lineTo(14 * s, 5 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

// Exact per-fighter head proportions & anchor offsets so every chin, beard, and jawline sits squarely on the neck & collar.
const HEAD_FIT_MAP: Record<string, { h: number; ax: number; ay: number }> = {
  zahra: { h: 58, ax: 0.48, ay: 0.78 },
  riyad: { h: 61, ax: 0.48, ay: 0.77 },
  mehdi: { h: 56, ax: 0.43, ay: 0.75 },
  simo: { h: 55, ax: 0.47, ay: 0.75 },
  malak: { h: 57, ax: 0.48, ay: 0.78 },
  jaouhara: { h: 56, ax: 0.48, ay: 0.77 },
  zakaria: { h: 56, ax: 0.46, ay: 0.75 },
  hamada: { h: 55, ax: 0.45, ay: 0.74 },
  badr: { h: 54, ax: 0.44, ay: 0.74 },
  zineb: { h: 57, ax: 0.49, ay: 0.77 },
  drzack: { h: 55, ax: 0.48, ay: 0.76 },
  rania: { h: 57, ax: 0.49, ay: 0.76 },
};

function drawArticulatedHead(
  ctx: CanvasRenderingContext2D,
  sk: SkeletonPoints,
  metrics: FighterRigMetrics,
  def: FighterDef,
  headCanvas: HTMLCanvasElement | undefined,
  headTurnScaleX = 1,
  skipNeck = false
): void {
  const s = sk.scale;
  const pal = def.palette;

  // Anatomical neck + trapezius + collar anchor (can be drawn separately before frontArm!)
  if (!skipNeck) {
    drawNeckCollarAnchor(ctx, sk, def);
  }

  ctx.save();
  ctx.translate(sk.neck.x, sk.neck.y);
  ctx.rotate(sk.headWorldAngle);
  if (headTurnScaleX < 0.999) {
    ctx.scale(headTurnScaleX, 1);
  }

  if (headCanvas) {
    const fit = HEAD_FIT_MAP[def.id] ?? { h: 56, ax: 0.47, ay: 0.80 };
    const targetHeadH = fit.h * s;
    const drawW = (headCanvas.width / headCanvas.height) * targetHeadH;
    ctx.drawImage(headCanvas, -drawW * fit.ax, -targetHeadH * fit.ay, drawW, targetHeadH);
  } else {
    // Crisp illustrated cel-shaded Street Fighter fallback head while sprite loads
    const r = metrics.headRadius * s;
    ctx.fillStyle = pal.skin;
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.85, r * 0.86, r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hair crown
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.arc(-1 * s, -r * 1.1, r * 0.9, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.stroke();

    // Jaw beard if character has facial hair
    if (pal.hasBeard) {
      ctx.fillStyle = pal.hair;
      ctx.beginPath();
      ctx.arc(1 * s, -r * 0.68, r * 0.78, 0.15, Math.PI - 0.15);
      ctx.lineTo(-r * 0.3, -r * 0.42);
      ctx.closePath();
      ctx.fill();
    }

    // Determined eyes & brows facing +X
    ctx.fillStyle = '#090B10';
    ctx.fillRect(r * 0.08, -r * 0.92, 4.2 * s, 3.2 * s);
    ctx.fillRect(r * 0.45, -r * 0.92, 3.8 * s, 3.2 * s);
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(r * 0.02, -r * 1.06);
    ctx.lineTo(r * 0.28, -r * 1.01);
    ctx.moveTo(r * 0.42, -r * 1.01);
    ctx.lineTo(r * 0.65, -r * 1.06);
    ctx.stroke();

    // Glasses if character wears frames (Zakaria, Riyad, DrZack, Rania)
    if (pal.hasGlasses) {
      ctx.strokeStyle = '#090B10';
      ctx.lineWidth = 2 * s;
      ctx.strokeRect(r * 0.02, -r * 1.0, r * 0.32, r * 0.24);
      ctx.strokeRect(r * 0.4, -r * 1.0, r * 0.28, r * 0.24);
      ctx.beginPath();
      ctx.moveTo(r * 0.34, -r * 0.88);
      ctx.lineTo(r * 0.4, -r * 0.88);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawArm(
  ctx: CanvasRenderingContext2D,
  shoulder: Vec2,
  elbow: Vec2,
  hand: Vec2,
  forearmAngle: number,
  metrics: FighterRigMetrics,
  def: FighterDef,
  joints: RigJointAngles,
  isFront: boolean,
  isEnlarged: boolean
): void {
  const s = metrics.scale;
  const pal = def.palette;
  const t = metrics.limbThickness * s * (isFront ? 1.0 : 0.92);
  const dim = isFront ? 1.0 : 0.85;

  const isBareUpper = pal.outfitStyle === 'tactical_tank' || pal.outfitStyle === 'phoenix_crop';
  const isShortSleeve = pal.outfitStyle === 'monk_tee';

  const upperColor = isBareUpper ? pal.skin : pal.top;
  const foreColor =
    isBareUpper || isShortSleeve
      ? def.id === 'mehdi'
        ? '#F1F5F9'
        : pal.skin
      : pal.top;

  // Upper arm (sleek anatomical deltoid + bicep curve + stage/element rim light!)
  const rimCol = isFront ? rgbaHex(pal.secondary, 0.42) : undefined;
  drawCelLimb(
    ctx,
    shoulder,
    elbow,
    t * 0.62,
    t * 0.46,
    darkenHex(upperColor, dim),
    darkenHex(upperColor, dim * 0.66),
    isFront ? 'rgba(255,252,240,0.24)' : 'rgba(255,255,255,0.08)',
    1.18,
    rimCol
  );

  // Sleek deltoid shoulder cap blending cleanly into torso & collarbone (never clips face/beard!)
  ctx.save();
  ctx.fillStyle = darkenHex(upperColor, dim * 0.98);
  ctx.strokeStyle = 'rgba(9, 11, 16, 0.72)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(shoulder.x, shoulder.y, t * 0.47, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (isFront) {
    ctx.strokeStyle = rgbaHex(pal.primary, 0.36);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(shoulder.x, shoulder.y, t * 0.36, -Math.PI * 0.78, -Math.PI * 0.2);
    ctx.stroke();
  }
  ctx.restore();

  // Zahra's golden upper-arm band!
  if (def.id === 'zahra') {
    const mx = (shoulder.x + elbow.x) * 0.52;
    const my = (shoulder.y + elbow.y) * 0.52;
    const ang = Math.atan2(elbow.y - shoulder.y, elbow.x - shoulder.x);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.fillStyle = '#FBBF24';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-3.5 * s, -t * 0.56, 7 * s, t * 1.12);
    ctx.strokeRect(-3.5 * s, -t * 0.56, 7 * s, t * 1.12);
    ctx.restore();
  }

  // Forearm (tapered martial forearm — enlarges on active punch for Capcom foreshortening!)
  const fBoost = isEnlarged ? 1.22 : 1.0;
  drawCelLimb(
    ctx,
    elbow,
    hand,
    t * 0.56 * fBoost,
    t * 0.39 * fBoost,
    darkenHex(foreColor, dim),
    darkenHex(foreColor, dim * 0.66),
    isFront ? 'rgba(255,252,240,0.22)' : 'rgba(255,255,255,0.06)',
    1.18,
    rimCol
  );

  // Rolled sleeve / cuff detail near wrist for jackets & coats (Zakaria white/black stripe, Lab Coats)
  if (
    pal.outfitStyle === 'track_hoodie' ||
    pal.outfitStyle === 'lab_coat' ||
    pal.outfitStyle === 'medic_jacket'
  ) {
    const cuffX = elbow.x + (hand.x - elbow.x) * 0.74;
    const cuffY = elbow.y + (hand.y - elbow.y) * 0.74;
    const ang = Math.atan2(hand.y - elbow.y, hand.x - elbow.x);
    ctx.save();
    ctx.translate(cuffX, cuffY);
    ctx.rotate(ang);
    ctx.fillStyle = pal.outfitStyle === 'track_hoodie' ? '#18181B' : '#CBD5E1';
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-3 * s, -t * 0.43 * fBoost, 6 * s, t * 0.86 * fBoost);
    ctx.strokeRect(-3 * s, -t * 0.43 * fBoost, 6 * s, t * 0.86 * fBoost);
    ctx.restore();
  }

  // Smooth color-matched elbow cap
  ctx.fillStyle = darkenHex(foreColor, dim);
  ctx.beginPath();
  ctx.arc(elbow.x, elbow.y, t * 0.46 * fBoost, 0, Math.PI * 2);
  ctx.fill();

  // Hand / Fist / Open Palm / Fire Flame
  drawCelHand(ctx, hand, forearmAngle, s, def, joints.handPose, isEnlarged, isFront);
}

function drawLeg(
  ctx: CanvasRenderingContext2D,
  hip: Vec2,
  knee: Vec2,
  foot: Vec2,
  shinAngle: number,
  metrics: FighterRigMetrics,
  def: FighterDef,
  isFront: boolean,
  isKickEnlarged: boolean
): void {
  const s = metrics.scale;
  const pal = def.palette;
  const t = metrics.limbThickness * s * (isFront ? 1.1 : 1.0);
  const dim = isFront ? 1.0 : 0.82;
  const kBoost = isKickEnlarged ? 1.15 : 1.0;

  const rimCol = isFront ? rgbaHex(pal.secondary, 0.34) : undefined;

  // Sculpted thigh (athletic Street Fighter denim / tactical fold profile)
  drawCelLimb(
    ctx,
    hip,
    knee,
    t * 0.8,
    t * 0.59 * kBoost,
    darkenHex(pal.pants, dim),
    darkenHex(pal.pants, dim * 0.62),
    isFront ? 'rgba(255,252,240,0.2)' : 'rgba(255,255,255,0.06)',
    1.24,
    rimCol
  );

  // Sleek contoured tactical / gold / palette-matched thigh strap with buckle clasp
  if (
    isFront &&
    (def.id === 'zahra' ||
      def.id === 'jaouhara' ||
      def.id === 'malak' ||
      def.id === 'zineb' ||
      def.id === 'rania' ||
      def.id === 'badr')
  ) {
    const mx = (hip.x + knee.x) * 0.5;
    const my = (hip.y + knee.y) * 0.5;
    const ang = Math.atan2(knee.y - hip.y, knee.x - hip.x);
    const strapCol =
      def.id === 'zahra'
        ? '#FBBF24'
        : def.id === 'zineb'
          ? '#EAB308'
          : def.id === 'rania'
            ? pal.primary
            : def.id === 'badr'
              ? '#DC2626'
              : '#1E293B';
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.fillStyle = strapCol;
    ctx.strokeStyle = '#090B10';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-3.8 * s, -t * 0.64, 7.6 * s, t * 1.28, 2 * s);
    ctx.fill();
    // Underside strap shadow
    ctx.fillStyle = 'rgba(9, 11, 16, 0.36)';
    ctx.fillRect(-3.4 * s, t * 0.14, 6.8 * s, t * 0.46);
    ctx.stroke();
    // Sleek metallic buckle clasp
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(-4.6 * s, -t * 0.38, 9.2 * s, 5.2 * s);
    ctx.strokeRect(-4.6 * s, -t * 0.38, 9.2 * s, 5.2 * s);
    ctx.restore();
  }

  // Sculpted shin / calf
  drawCelLimb(
    ctx,
    knee,
    foot,
    t * 0.59 * kBoost,
    t * 0.43 * kBoost,
    darkenHex(pal.pants, dim),
    darkenHex(pal.pants, dim * 0.62),
    isFront ? 'rgba(255,252,240,0.16)' : 'rgba(255,255,255,0.05)',
    1.18,
    rimCol
  );

  // Smooth color-matched knee blend cap + comic knee sheen & crease lines
  ctx.fillStyle = darkenHex(pal.pants, dim);
  ctx.beginPath();
  ctx.arc(knee.x, knee.y, t * 0.5 * kBoost, 0, Math.PI * 2);
  ctx.fill();
  if (isFront) {
    ctx.fillStyle = lightenHex(pal.pants, 0.14);
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.ellipse(knee.x + 2 * s, knee.y - 3 * s, t * 0.28, t * 0.16, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.strokeStyle = 'rgba(9, 11, 16, 0.72)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(knee.x - 7 * s, knee.y - 2 * s);
  ctx.quadraticCurveTo(knee.x, knee.y + 4 * s, knee.x + 8 * s, knee.y - 1 * s);
  ctx.stroke();

  // Boot / Sneaker
  drawCelBoot(
    ctx,
    foot,
    shinAngle,
    s,
    darkenHex(pal.shoes, dim),
    pal.primary,
    isKickEnlarged,
    def.id
  );
}

/**
 * Renders the full 14-bone smooth cel-shaded Street Fighter martial-arts body
 * with real character head, dynamic depth ordering, and limb-attached impact arcs!
 */
export function drawArticulatedMartialFighter(
  ctx: CanvasRenderingContext2D,
  f: FighterRuntime,
  def: FighterDef,
  headCanvas: HTMLCanvasElement | undefined,
  timeSec: number,
  rigNamespace = 'arena',
  opponent?: { x: number; y: number }
): { joints: RigJointAngles; sk: SkeletonPoints } {
  const { joints, sk, metrics, headTurnScaleX } = stepAndSolveFighterRig(
    f,
    def,
    timeSec,
    rigNamespace,
    opponent
  );

  ctx.save();
  if (Math.abs(joints.rootRot) > 0.01) {
    ctx.translate(sk.pelvis.x, sk.pelvis.y);
    ctx.rotate(joints.rootRot);
    ctx.translate(-sk.pelvis.x, -sk.pelvis.y);
  }

  const isPunchFront =
    joints.extendedLimb === 'punch_arm' ||
    joints.extendedLimb === 'uppercut_arm' ||
    joints.extendedLimb === 'hadouken_hands' ||
    joints.extendedLimb === 'double_palms';
  const isPunchBack =
    joints.extendedLimb === 'hadouken_hands' || joints.extendedLimb === 'double_palms';
  const isKickFront = joints.extendedLimb === 'kick_leg';

  // 1. Flowing Anime Hair behind shoulders (Zahra, Jaouhara, Zineb & Rania)
  drawFlowingHairBehind(ctx, sk, def, timeSec);

  // 2. Back Arm (layered behind torso)
  drawArm(
    ctx,
    sk.backShoulder,
    sk.backElbow,
    sk.backHand,
    sk.backForearmAngle,
    metrics,
    def,
    joints,
    false,
    isPunchBack
  );

  // 3. Back Leg
  drawLeg(
    ctx,
    sk.backHip,
    sk.backKnee,
    sk.backFoot,
    sk.backShinAngle,
    metrics,
    def,
    false,
    false
  );

  // 4. Front Leg (behind torso normally; drawn IN FRONT of torso during high roundhouse kick!)
  if (!isKickFront) {
    drawLeg(
      ctx,
      sk.frontHip,
      sk.frontKnee,
      sk.frontFoot,
      sk.frontShinAngle,
      metrics,
      def,
      true,
      false
    );
  }

  // 5. Sculpted Character-Accurate Torso (with inflatable Riyad Taco Belly!)
  drawArticulatedTorso(ctx, sk, metrics, joints, def, timeSec, f.facing);

  // 6. Anatomical neck + trapezius + collar anchor seated solidly on top of torso
  drawNeckCollarAnchor(ctx, sk, def);

  // 7. High-Kick Front Leg (layered cleanly over torso during active kick!)
  if (isKickFront) {
    drawLeg(
      ctx,
      sk.frontHip,
      sk.frontKnee,
      sk.frontFoot,
      sk.frontShinAngle,
      metrics,
      def,
      true,
      true
    );
  }

  // 8. Front Arm (drawn BEFORE head cutout so the shoulder ball never slices across chin/beard/jaw!)
  drawArm(
    ctx,
    sk.frontShoulder,
    sk.frontElbow,
    sk.frontHand,
    sk.frontForearmAngle,
    metrics,
    def,
    joints,
    true,
    isPunchFront
  );

  // 9. Real Extracted Character Head / Face / Hair / Hat (sits neatly centered on neck above shoulders!)
  drawArticulatedHead(ctx, sk, metrics, def, headCanvas, headTurnScaleX, true);

  // 9. Charging Hadouken Elemental Orb right between BOTH rear-cupped hands!
  if (joints.isChargingHadouken) {
    const cx = (sk.frontHand.x + sk.backHand.x) * 0.5;
    const cy = (sk.frontHand.y + sk.backHand.y) * 0.5;
    const r = 24 + Math.sin(timeSec * 44) * 6;
    const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, r * 2);
    cg.addColorStop(0, '#FFFFFF');
    cg.addColorStop(0.38, def.palette.primary);
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  return { joints, sk };
}

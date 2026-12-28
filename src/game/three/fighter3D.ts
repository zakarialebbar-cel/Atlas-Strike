import * as THREE from 'three';
import {
  computeTargetJoints,
  createNeutralJoints,
  lerpJointAngles,
  RigJointAngles,
} from '../animationRig';
import { FighterDef, FighterRuntime } from '../types';
import { buildFaceSkinTexture, buildIrisTexture, ProceduralTextureSet } from './materials';

export interface Fighter3DRig {
  id: string;
  def: FighterDef;
  root: THREE.Group;
  facingGroup: THREE.Group;
  pelvisGroup: THREE.Group;
  spineGroup: THREE.Group;
  headGroup: THREE.Group;
  frontShoulderPivot: THREE.Group;
  frontElbowPivot: THREE.Group;
  backShoulderPivot: THREE.Group;
  backElbowPivot: THREE.Group;
  frontHipPivot: THREE.Group;
  frontKneePivot: THREE.Group;
  backHipPivot: THREE.Group;
  backKneePivot: THREE.Group;
  frontFootRef: THREE.Object3D;
  backFootRef: THREE.Object3D;
  guardShield: THREE.Mesh;
  auraRing: THREE.Mesh;
  palmFire: THREE.Group | null;
  statusGroup: THREE.Group;
  statusRings: THREE.Mesh[];
  statusOrbs: THREE.Mesh[];
  contactShadow: THREE.Mesh;
  currentJoints: RigJointAngles;
  currentYaw: number;
  baseScale: number;
  emissiveFlashTargets: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: THREE.Color; baseIntensity: number }>;
  update: (
    f: FighterRuntime,
    opponent: { x: number; y: number } | undefined,
    worldX: number,
    worldY: number,
    dt: number,
    elapsed: number
  ) => void;
  getHandWorldPos: (hand: 'front' | 'back', out: THREE.Vector3) => THREE.Vector3;
  getChestWorldPos: (out: THREE.Vector3) => THREE.Vector3;
  setPortraitPose: (elapsed?: number) => void;
  dispose: () => void;
}

const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _white = new THREE.Color('#FFFFFF');

function isFemaleBuild(def: FighterDef): boolean {
  return ['rania', 'zahra', 'jaouhara', 'malak', 'zineb'].includes(def.id);
}

function isTitanBuild(def: FighterDef): boolean {
  return def.id === 'badr' || def.id === 'hamada';
}

function isTeenBuild(def: FighterDef): boolean {
  return def.id === 'riyad';
}

/** Natural eye colors matching each character's real portrait photo. */
function getPhotoIrisHex(id: string): string {
  switch (id) {
    case 'zahra':
      return '#5C3A21'; // Warm dark brown
    case 'riyad':
      return '#4E311D'; // Friendly warm brown
    case 'mehdi':
      return '#3F2A1A'; // Deep determined brown
    case 'simo':
      return '#2C221B'; // Sharp dark espresso
    case 'malak':
      return '#3B4646'; // Cool dark hazel-slate
    case 'jaouhara':
      return '#221A17'; // Deep obsidian brown
    case 'zakaria':
      return '#3D291B'; // Intense dark brown
    case 'hamada':
      return '#3A2E23'; // Weathered warm brown
    case 'badr':
      return '#4A3122'; // Warm heroic brown
    case 'zineb':
      return '#634127'; // Warm chestnut brown
    case 'drzack':
      return '#463322'; // Calm dark hazel-brown
    case 'rania':
      return '#6E4C2B'; // Warm hazel-amber brown
    default:
      return '#4A3122';
  }
}

/** Photo-faithful clothing hex colors (distinct from elemental glow colors). */
function getHairColors(def: FighterDef): { base: string; highlight: string; side?: string; beard?: string } {
  switch (def.id) {
    case 'zahra':
      return { base: '#2B1B12', highlight: '#4E3220' };
    case 'riyad':
      return { base: '#1E1510', highlight: '#3A281E' };
    case 'mehdi':
      return { base: '#2E1E14', highlight: '#4A3222', beard: '#23170F' };
    case 'simo':
      return { base: '#16161A', highlight: '#2E2F38' };
    case 'malak':
      return { base: '#191618', highlight: '#D6A853' }; // Black hair + blonde face-framing streaks!
    case 'jaouhara':
      return { base: '#0F0F13', highlight: '#262936' };
    case 'zakaria':
      return { base: '#1F1611', highlight: '#382A20', side: '#332924', beard: '#1B130F' };
    case 'hamada':
      return { base: '#2A2726', highlight: '#6D6E73', side: '#55565B', beard: '#3F3B3A' };
    case 'badr':
      return { base: '#2B2B31', highlight: '#8C9099', side: '#9498A1', beard: '#5A5C63' };
    case 'zineb':
      return { base: '#432718', highlight: '#6E452C' };
    case 'drzack':
      return { base: '#1E1612', highlight: '#3A2C22', side: '#322924', beard: '#1F1814' };
    case 'rania':
      return { base: '#4A2D1E', highlight: '#764A32' };
    default:
      return { base: def.palette.hair, highlight: def.palette.hairHighlight || def.palette.hair };
  }
}

/** Smooth tapered organic LatheGeometry helper for natural limbs & torso. */
function createProfileLathe(
  radii: Array<[number, number]>,
  segments = 18,
  scaleX = 1,
  scaleZ = 1
): THREE.LatheGeometry {
  const pts = radii.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  if (scaleX !== 1 || scaleZ !== 1) {
    geo.scale(scaleX, 1, scaleZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Build crisp fighter-specific chest/outfit artwork CanvasTextures matching each real photo! */
function buildChestGraphicTexture(id: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const drawCaduceus = (cx: number, cy: number, s: number, color: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    // Staff
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(0, 34);
    ctx.stroke();
    // Wings
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.quadraticCurveTo(dir * 26, -34, dir * 42, -14);
      ctx.quadraticCurveTo(dir * 22, -14, 0, -8);
      ctx.fill();
    }
    // Twined serpents
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, -10);
    ctx.bezierCurveTo(18, -2, -18, 12, 10, 22);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(12, -10);
    ctx.bezierCurveTo(-18, -2, 18, 12, -10, 22);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -34, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  if (id === 'zahra') {
    // Golden Phoenix emblem on sleeveless black athletic crop top
    ctx.save();
    ctx.translate(128, 134);
    const goldGrad = ctx.createLinearGradient(0, -64, 0, 56);
    goldGrad.addColorStop(0, '#FEF08A');
    goldGrad.addColorStop(0.5, '#F59E0B');
    goldGrad.addColorStop(1, '#B45309');
    ctx.fillStyle = goldGrad;
    ctx.strokeStyle = '#FEF3C7';
    ctx.lineWidth = 2;

    // Wings spread wide
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.quadraticCurveTo(dir * 38, -56, dir * 88, -32);
      ctx.quadraticCurveTo(dir * 66, -12, dir * 74, 4);
      ctx.quadraticCurveTo(dir * 48, 2, dir * 56, 18);
      ctx.quadraticCurveTo(dir * 30, 12, dir * 24, 24);
      ctx.quadraticCurveTo(dir * 12, 8, 0, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Head + rising tail
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.lineTo(10, -24);
    ctx.lineTo(14, 16);
    ctx.lineTo(0, 54);
    ctx.lineTo(-14, 16);
    ctx.lineTo(-10, -24);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (id === 'riyad') {
    // Glowing purple flame crest on black tee
    ctx.save();
    ctx.translate(128, 130);
    const glow = ctx.createRadialGradient(0, 6, 4, 0, 6, 62);
    glow.addColorStop(0, 'rgba(216,180,254,0.95)');
    glow.addColorStop(0.45, 'rgba(168,85,247,0.8)');
    glow.addColorStop(1, 'rgba(147,51,234,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 6, 62, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#F3E8FF';
    ctx.strokeStyle = '#9333EA';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -52);
    ctx.quadraticCurveTo(28, -14, 24, 18);
    ctx.quadraticCurveTo(22, 42, 0, 44);
    ctx.quadraticCurveTo(-22, 42, -24, 18);
    ctx.quadraticCurveTo(-28, -14, 0, -52);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#A855F7';
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.quadraticCurveTo(12, 2, 10, 20);
    ctx.quadraticCurveTo(0, 34, -10, 20);
    ctx.quadraticCurveTo(-12, 2, 0, -22);
    ctx.fill();
    ctx.restore();
  } else if (id === 'mehdi') {
    // Bold blue/teal waterfall-styled "5" printed on plain white V-neck t-shirt!
    ctx.save();
    ctx.translate(128, 132);
    const waterGrad = ctx.createLinearGradient(0, -70, 0, 74);
    waterGrad.addColorStop(0, '#0284C7');
    waterGrad.addColorStop(0.48, '#0EA5E9');
    waterGrad.addColorStop(0.85, '#38BDF8');
    waterGrad.addColorStop(1, '#BAE6FD');
    ctx.font = '900 176px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#0369A1';
    ctx.lineWidth = 9;
    ctx.strokeText('5', 0, 4);
    ctx.fillStyle = waterGrad;
    ctx.fillText('5', 0, 4);
    // Subtle splash droplets around bottom of the 5
    ctx.fillStyle = '#38BDF8';
    for (const [dx, dy, r] of [
      [-48, 56, 6],
      [-26, 70, 4.5],
      [34, 62, 7],
      [54, 42, 4],
      [14, -64, 5],
    ]) {
      ctx.beginPath();
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (id === 'badr') {
    // Bold crimson-red "B" superhero emblem on black armor chest!
    ctx.save();
    ctx.translate(128, 128);
    // Shield backdrop
    ctx.fillStyle = '#18181D';
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.lineTo(66, -38);
    ctx.lineTo(52, 22);
    ctx.lineTo(0, 66);
    ctx.lineTo(-52, 22);
    ctx.lineTo(-66, -38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = '900 94px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#7F1D1D';
    ctx.lineWidth = 6;
    ctx.strokeText('B', 0, 4);
    ctx.fillStyle = '#EF4444';
    ctx.fillText('B', 0, 4);
    ctx.restore();
  } else if (id === 'rania') {
    // Glowing fiery orange-yellow "R" emblem on sleek black jumpsuit!
    ctx.save();
    ctx.translate(128, 128);
    const rGlow = ctx.createRadialGradient(0, 0, 6, 0, 0, 68);
    rGlow.addColorStop(0, 'rgba(254,240,138,0.85)');
    rGlow.addColorStop(0.5, 'rgba(249,115,22,0.45)');
    rGlow.addColorStop(1, 'rgba(239,68,68,0)');
    ctx.fillStyle = rGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 68, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '900 108px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fireGrad = ctx.createLinearGradient(0, -48, 0, 48);
    fireGrad.addColorStop(0, '#FEF08A');
    fireGrad.addColorStop(0.5, '#F97316');
    fireGrad.addColorStop(1, '#DC2626');
    ctx.strokeStyle = '#7C2D12';
    ctx.lineWidth = 6;
    ctx.strokeText('R', 0, 2);
    ctx.fillStyle = fireGrad;
    ctx.fillText('R', 0, 2);
    ctx.restore();
  } else if (id === 'zineb') {
    // Golden winged Caduceus emblem on left lapel of white medical jacket
    drawCaduceus(128, 128, 1.55, '#EAB308');
  } else if (id === 'drzack') {
    // Green pharmacy Caduceus emblem on left lapel of white doctor lab coat
    drawCaduceus(128, 128, 1.5, '#15803D');
  } else {
    return null;
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a smooth natural eyebrow arc. */
function buildGlasses(
  frameHex: string,
  lensOpacity: number,
  lensTint: string,
  thickness: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const g = new THREE.Group();
  const frameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: frameHex,
      roughness: 0.25,
      metalness: 0.72,
    })
  );
  const lensMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: lensTint,
      transparent: true,
      opacity: lensOpacity,
      roughness: 0.08,
      metalness: 0.1,
      reflectivity: 0.9,
      depthWrite: false,
    })
  );

  for (const dir of [-1, 1]) {
    const cx = dir * 0.068;
    const cy = 0;
    const lw = 0.082;
    const lh = 0.048;

    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(lw, thickness, 0.012)), frameMat);
    top.position.set(cx, cy + lh * 0.5, 0);
    const bot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(lw, thickness * 0.85, 0.01)), frameMat);
    bot.position.set(cx, cy - lh * 0.5, 0);
    const left = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(thickness, lh, 0.012)), frameMat);
    left.position.set(cx - lw * 0.5, cy, 0);
    const right = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(thickness, lh, 0.012)), frameMat);
    right.position.set(cx + lw * 0.5, cy, 0);

    const lens = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(lw - 0.008, lh - 0.008)), lensMat);
    lens.position.set(cx, cy, -0.002);

    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.008, thickness * 0.8, 0.18)), frameMat);
    arm.position.set(dir * 0.112, cy + 0.008, -0.09);

    g.add(top, bot, left, right, lens, arm);
  }

  // Nose bridge
  const bridge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.056, thickness * 0.9, 0.012)), frameMat);
  bridge.position.set(0, 0.008, 0.004);
  g.add(bridge);

  return g;
}

/**
 * Builds one of the 12 photo-faithful articulated 3D fighters matching each character's
 * actual original `portraitUrl` image (exact hair, beard, glasses, cap, outfit, chest emblem,
 * colors, accessories & signature elemental palm aura).
 */
export function buildFighter3D(
  def: FighterDef,
  sharedTextures: ProceduralTextureSet,
  isPortrait = false
): Fighter3DRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const emissiveFlashTargets: Array<{ mat: THREE.MeshStandardMaterial; baseEmissive: THREE.Color; baseIntensity: number }> = [];
  const ribbonPivots: Array<{ pivot: THREE.Group; baseRx: number; baseRz: number; amp: number; phase: number }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const registerFlash = (mat: THREE.MeshStandardMaterial) => {
    emissiveFlashTargets.push({
      mat,
      baseEmissive: mat.emissive.clone(),
      baseIntensity: mat.emissiveIntensity,
    });
    return mat;
  };

  const p = def.palette;
  const female = isFemaleBuild(def);
  const titan = isTitanBuild(def);
  const teen = isTeenBuild(def);
  const hCol = getHairColors(def);
  const hasBeard = ['mehdi', 'zakaria', 'hamada', 'badr', 'drzack'].includes(def.id);
  const isSmiling = ['zahra', 'riyad', 'badr', 'drzack', 'rania'].includes(def.id);

  // Subtle realistic scale matching each character's build
  const baseScale = titan ? 1.12 : teen ? 0.96 : female ? 1.0 : 1.04;

  // Natural athletic human proportions
  const shoulderHalf = titan ? 0.305 : female ? 0.215 : teen ? 0.22 : 0.258;
  const chestW = titan ? 0.295 : female ? 0.195 : teen ? 0.205 : 0.242;
  const waistW = titan ? 0.235 : female ? 0.145 : teen ? 0.172 : 0.198;
  const hipHalf = female ? 0.132 : titan ? 0.15 : 0.125;
  const torsoHeight = titan ? 0.62 : female ? 0.52 : teen ? 0.5 : 0.57;
  const thighLen = female ? 0.455 : titan ? 0.46 : teen ? 0.42 : 0.455;
  const shinLen = female ? 0.445 : titan ? 0.44 : teen ? 0.4 : 0.445;
  const upperArmLen = titan ? 0.32 : female ? 0.275 : teen ? 0.26 : 0.30;
  const foreArmLen = titan ? 0.3 : female ? 0.255 : teen ? 0.24 : 0.28;
  const headRadius = teen ? 0.155 : female ? 0.148 : 0.152;

  // === PHOTO-FAITHFUL OUTFIT PALETTE ===
  let jacketHex = p.top;
  let innerShirtHex = p.top;
  let sleeveHex = p.top;
  let pantsHex = p.pants;
  let shoeHex = p.shoes;
  let beltHex = '#1C1917';
  let buckleHex = '#D4AF37';
  let skinHex = p.skin;
  let bareArms = false;
  let bareMidriff = false;
  let isOpenJacket = false;
  let isLongCoat = false;
  let isHoodie = false;

  switch (def.id) {
    case 'zahra':
      skinHex = '#D89E74';
      jacketHex = '#131318';
      innerShirtHex = '#131318';
      pantsHex = '#121318';
      shoeHex = '#18181D';
      buckleHex = '#F59E0B';
      bareArms = true;
      bareMidriff = true;
      break;
    case 'riyad':
      skinHex = '#D79F7D';
      jacketHex = '#14151C';
      innerShirtHex = '#111118';
      sleeveHex = '#14151C';
      pantsHex = '#13141B';
      shoeHex = '#201B29';
      buckleHex = '#A855F7';
      isOpenJacket = true;
      isHoodie = true;
      break;
    case 'mehdi':
      skinHex = '#CE9670';
      jacketHex = '#F4F6F9'; // Clean white V-neck t-shirt
      innerShirtHex = '#F4F6F9';
      sleeveHex = '#F4F6F9';
      pantsHex = '#233238'; // Dark charcoal-teal martial pants
      shoeHex = '#78716C';
      bareArms = true;
      break;
    case 'simo':
      skinHex = '#DAA782';
      jacketHex = '#1F2A3E'; // Dark navy tailored blazer
      innerShirtHex = '#9ECBF0'; // Light sky-blue dress shirt
      sleeveHex = '#1F2A3E';
      pantsHex = '#262F3D';
      shoeHex = '#18191E';
      beltHex = '#161618';
      buckleHex = '#CBD5E1';
      isOpenJacket = true;
      break;
    case 'malak':
      skinHex = '#DBAA89';
      jacketHex = '#A3A8AF'; // Light heather-grey pullover hoodie
      innerShirtHex = '#9298A0';
      sleeveHex = '#A3A8AF';
      pantsHex = '#23262C';
      shoeHex = '#1E1F24';
      isHoodie = true;
      break;
    case 'jaouhara':
      skinHex = '#DCAA88';
      jacketHex = '#101014'; // Minimalist solid jet-black turtleneck
      innerShirtHex = '#101014';
      sleeveHex = '#101014';
      pantsHex = '#1F2127';
      shoeHex = '#111115';
      beltHex = '#141418';
      buckleHex = '#71717A';
      break;
    case 'zakaria':
      skinHex = '#D29B75';
      jacketHex = '#F1F5F9'; // White & black zip track jacket
      innerShirtHex = '#F1F5F9';
      sleeveHex = '#F1F5F9';
      pantsHex = '#28394F'; // Dark blue-slate jeans
      shoeHex = '#E5E7EB';
      isHoodie = true;
      break;
    case 'hamada':
      skinHex = '#C68D6A';
      jacketHex = '#1C1E23'; // Dark charcoal zip bomber/track jacket
      innerShirtHex = '#52555C'; // Grey t-shirt underneath
      sleeveHex = '#1C1E23';
      pantsHex = '#2B2E35';
      shoeHex = '#25272C';
      isOpenJacket = true;
      break;
    case 'badr':
      skinHex = '#CC926F';
      jacketHex = '#1B1C22'; // Black armored superhero suit
      innerShirtHex = '#1B1C22';
      sleeveHex = '#1B1C22';
      pantsHex = '#1A1B21';
      shoeHex = '#18191F';
      beltHex = '#DC2626';
      buckleHex = '#EF4444';
      break;
    case 'zineb':
      skinHex = '#DDA783';
      jacketHex = '#F4F5F7'; // Cropped white tailored medical jacket
      innerShirtHex = '#16161B'; // Black fitted top underneath
      sleeveHex = '#F4F5F7';
      pantsHex = '#F0F1F4'; // White fitted tactical pants
      shoeHex = '#EBECEF';
      beltHex = '#4E311E';
      buckleHex = '#EAB308';
      isOpenJacket = true;
      break;
    case 'drzack':
      skinHex = '#D39B76';
      jacketHex = '#F3F5F8'; // Open long white doctor lab coat
      innerShirtHex = '#6B6649'; // Olive/khaki-brown crewneck tee
      sleeveHex = '#F3F5F8';
      pantsHex = '#24272E';
      shoeHex = '#1E2025';
      beltHex = '#1E1B18';
      buckleHex = '#CBD5E1';
      isOpenJacket = true;
      isLongCoat = true;
      break;
    case 'rania':
      skinHex = '#E0AC88';
      jacketHex = '#14151B'; // Sleek black jumpsuit
      innerShirtHex = '#14151B';
      sleeveHex = '#14151B';
      pantsHex = '#14151B';
      shoeHex = '#191518';
      beltHex = '#4C2618';
      buckleHex = '#F97316';
      break;
  }

  // === MATERIALS ===
  const faceSkinTex = trackTex(
    buildFaceSkinTexture(skinHex, hCol.beard || hCol.base, {
      female,
      hasBeard,
      accentHex: p.primary,
    })
  );

  const skinMat = registerFlash(
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color: skinHex,
        roughness: 0.48,
        metalness: 0.0,
        sheen: 0.16,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color('#FFD7BE'),
        emissive: new THREE.Color('#3A180E'),
        emissiveIntensity: 0.04,
      })
    )
  );

  const faceMat = registerFlash(
    trackMat(
      new THREE.MeshPhysicalMaterial({
        map: faceSkinTex,
        roughness: 0.44,
        metalness: 0.0,
        sheen: 0.14,
        sheenRoughness: 0.7,
        sheenColor: new THREE.Color('#FFE2CC'),
        emissive: new THREE.Color('#3A180E'),
        emissiveIntensity: 0.05,
      })
    )
  );

  const makeFabricMat = (hex: string, roughness = 0.76, metalness = 0.04, bumpScale = 0.016) =>
    registerFlash(
      trackMat(
        new THREE.MeshPhysicalMaterial({
          color: hex,
          roughness,
          metalness,
          bumpMap: sharedTextures.fabricBump,
          bumpScale,
          sheen: 0.22,
          sheenRoughness: 0.65,
          sheenColor: new THREE.Color(hex).lerp(_white, 0.35),
          emissive: new THREE.Color('#000000'),
          emissiveIntensity: 0,
        })
      )
    );

  const jacketMat =
    def.id === 'badr'
      ? registerFlash(
          trackMat(
            new THREE.MeshPhysicalMaterial({
              color: jacketHex,
              roughness: 0.36,
              metalness: 0.42,
              bumpMap: sharedTextures.armorHexBump,
              bumpScale: 0.025,
              clearcoat: 0.4,
              clearcoatRoughness: 0.3,
              emissive: new THREE.Color('#000000'),
              emissiveIntensity: 0,
            })
          )
        )
      : makeFabricMat(jacketHex, def.id === 'jaouhara' || def.id === 'rania' ? 0.56 : 0.74, def.id === 'jaouhara' ? 0.08 : 0.03);

  const innerMat = makeFabricMat(innerShirtHex, 0.78, 0.02, 0.014);
  const sleeveMat = def.id === 'badr' ? jacketMat : makeFabricMat(sleeveHex, def.id === 'jaouhara' || def.id === 'rania' ? 0.56 : 0.74, 0.04);
  const pantsMat =
    def.id === 'badr'
      ? jacketMat
      : makeFabricMat(pantsHex, def.id === 'zakaria' || def.id === 'hamada' ? 0.85 : 0.72, 0.03, 0.018);

  const shoeMat = registerFlash(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: shoeHex,
        roughness: 0.48,
        metalness: 0.14,
        bumpMap: sharedTextures.leatherBump,
        bumpScale: 0.015,
      })
    )
  );

  const soleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: def.id === 'zakaria' || def.id === 'riyad' || def.id === 'zineb' ? '#F8FAFC' : '#2E2F35',
      roughness: 0.65,
      metalness: 0.04,
    })
  );

  const beltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: beltHex,
      roughness: 0.42,
      metalness: def.id === 'badr' ? 0.35 : 0.18,
      bumpMap: sharedTextures.leatherBump,
      bumpScale: 0.016,
    })
  );

  const buckleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: buckleHex,
      roughness: 0.2,
      metalness: 0.88,
      emissive: new THREE.Color(def.id === 'riyad' || def.id === 'rania' || def.id === 'zineb' ? buckleHex : '#000000'),
      emissiveIntensity: def.id === 'riyad' || def.id === 'rania' || def.id === 'zineb' ? 0.45 : 0,
    })
  );

  const hairMat = registerFlash(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: hCol.base,
        roughness: def.id === 'jaouhara' || def.id === 'zineb' || def.id === 'rania' ? 0.34 : 0.52,
        metalness: 0.12,
        bumpMap: sharedTextures.hairBump,
        bumpScale: 0.022,
      })
    )
  );

  const hairHighlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: hCol.highlight,
      roughness: 0.38,
      metalness: 0.12,
      bumpMap: sharedTextures.hairBump,
      bumpScale: 0.018,
    })
  );

  const hairSideMat = hCol.side
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: hCol.side,
          roughness: 0.65,
          metalness: 0.06,
          bumpMap: sharedTextures.hairBump,
          bumpScale: 0.016,
        })
      )
    : hairMat;

  const beardMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: hCol.beard || hCol.base,
      roughness: 0.72,
      metalness: 0.04,
      bumpMap: sharedTextures.hairBump,
      bumpScale: 0.018,
    })
  );

  const glowAccentMat = registerFlash(
    trackMat(
      new THREE.MeshStandardMaterial({
        color: p.primary,
        emissive: new THREE.Color(p.primary),
        emissiveIntensity: 0.68,
        roughness: 0.25,
        metalness: 0.3,
      })
    )
  );

  const goldTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#EAB308',
      roughness: 0.24,
      metalness: 0.88,
      emissive: new THREE.Color('#78350F'),
      emissiveIntensity: 0.14,
    })
  );

  const silverMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#E2E8F0',
      roughness: 0.18,
      metalness: 0.92,
    })
  );

  const wrapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: def.id === 'mehdi' ? '#F1F5F9' : '#18181D',
      roughness: 0.82,
      metalness: 0.04,
      bumpMap: sharedTextures.fabricBump,
      bumpScale: 0.02,
    })
  );

  const blackClothMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#111116',
      roughness: 0.72,
      metalness: 0.08,
    })
  );

  const redTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#DC2626',
      roughness: 0.38,
      metalness: 0.2,
      emissive: new THREE.Color('#7F1D1D'),
      emissiveIntensity: 0.18,
    })
  );

  // === SKELETON HIERARCHY ===
  const root = new THREE.Group();
  const facingGroup = new THREE.Group();
  facingGroup.scale.setScalar(baseScale);
  root.add(facingGroup);

  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.y = thighLen + shinLen + 0.08;
  facingGroup.add(pelvisGroup);

  // Pelvis / hips
  const pelvisMesh = new THREE.Mesh(
    trackGeo(
      createProfileLathe(
        [
          [hipHalf * 0.85, -0.09],
          [hipHalf * 1.12, -0.01],
          [waistW * 0.96, 0.085],
        ],
        18,
        1.04,
        0.74
      )
    ),
    pantsMat
  );
  pelvisMesh.castShadow = !isPortrait;
  pelvisMesh.receiveShadow = true;
  pelvisGroup.add(pelvisMesh);

  // Belt & photo-accurate buckle
  const hasBelt = ['zahra', 'riyad', 'simo', 'jaouhara', 'badr', 'zineb', 'drzack', 'rania'].includes(def.id);
  if (hasBelt) {
    const belt = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(waistW * 1.03, waistW * 1.05, 0.062, 20)),
      beltMat
    );
    belt.scale.set(1.02, 1, 0.76);
    belt.position.y = 0.075;
    pelvisGroup.add(belt);

    const buckle = new THREE.Mesh(
      trackGeo(
        def.id === 'riyad'
          ? new THREE.CylinderGeometry(0.036, 0.036, 0.018, 16)
          : new THREE.BoxGeometry(0.072, 0.056, 0.022)
      ),
      buckleMat
    );
    if (def.id === 'riyad') buckle.rotation.x = Math.PI / 2;
    buckle.position.set(0, 0.075, waistW * 0.78);
    pelvisGroup.add(buckle);

    // Extra authentic belt details
    if (def.id === 'zahra') {
      // Subtle gold chain draping along right hip
      const chain = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.095, 0.008, 6, 16, Math.PI)),
        goldTrimMat
      );
      chain.position.set(0.11, 0.03, waistW * 0.56);
      chain.rotation.set(0.2, 0.55, Math.PI);
      pelvisGroup.add(chain);
    } else if (def.id === 'zineb') {
      // Brown medical pouches & glowing gold '+' buckle
      const pouchMat = trackMat(new THREE.MeshStandardMaterial({ color: '#5C3A21', roughness: 0.65, metalness: 0.08 }));
      for (const dir of [-1, 1]) {
        const pouch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.068, 0.075, 0.048)), pouchMat);
        pouch.position.set(dir * 0.145, 0.055, 0.065);
        pouch.rotation.y = dir * 0.55;
        pelvisGroup.add(pouch);
      }
      const pH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.012, 0.01)), goldTrimMat);
      const pV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, 0.04, 0.01)), goldTrimMat);
      pH.position.set(0, 0.075, waistW * 0.8);
      pV.position.set(0, 0.075, waistW * 0.8);
      pelvisGroup.add(pH, pV);
    }
  }

  // Spine & torso
  const spineGroup = new THREE.Group();
  spineGroup.position.y = 0.09;
  pelvisGroup.add(spineGroup);

  // Midriff / lower torso (exposed toned waist for Zahra!)
  const waistMesh = new THREE.Mesh(
    trackGeo(
      createProfileLathe(
        [
          [waistW * 0.94, 0],
          [waistW * 0.92, torsoHeight * 0.2],
          [waistW * 1.0, torsoHeight * 0.38],
        ],
        18,
        1.04,
        0.72
      )
    ),
    bareMidriff ? skinMat : isOpenJacket ? innerMat : jacketMat
  );
  waistMesh.castShadow = !isPortrait;
  waistMesh.receiveShadow = true;
  spineGroup.add(waistMesh);

  // Upper chest (wearing shirt/top directly)
  const chestMat = isOpenJacket ? innerMat : jacketMat;
  const chestGeo = createProfileLathe(
    [
      [waistW * 1.0, torsoHeight * 0.34],
      [chestW * 0.96, torsoHeight * 0.62],
      [chestW * 1.0, torsoHeight * 0.84],
      [chestW * 0.68, torsoHeight * 0.96],
      [0.088, torsoHeight * 1.02],
    ],
    20,
    1.04,
    female ? 0.72 : 0.76
  );
  const chestMesh = new THREE.Mesh(trackGeo(chestGeo), chestMat);
  chestMesh.castShadow = !isPortrait;
  chestMesh.receiveShadow = true;
  spineGroup.add(chestMesh);

  // Subtle natural bust contouring for female athletic builds
  if (female) {
    const bustGeo = trackGeo(new THREE.SphereGeometry(0.082, 16, 12));
    for (const dir of [-1, 1]) {
      const b = new THREE.Mesh(bustGeo, chestMat);
      b.scale.set(0.96, 0.88, 0.82);
      b.position.set(dir * 0.068, torsoHeight * 0.7, chestW * 0.56);
      spineGroup.add(b);
    }
  }

  // Broad muscular pec definition for Badr & Mehdi
  if (def.id === 'badr' || def.id === 'mehdi') {
    const pecGeo = trackGeo(new THREE.BoxGeometry(chestW * 0.72, torsoHeight * 0.24, 0.06));
    for (const dir of [-1, 1]) {
      const pec = new THREE.Mesh(pecGeo, chestMat);
      pec.position.set(dir * chestW * 0.36, torsoHeight * 0.72, chestW * 0.62);
      pec.rotation.y = dir * 0.16;
      spineGroup.add(pec);
    }
  }

  // === OPEN JACKET / BLAZER / LAB COAT PANELS ===
  if (isOpenJacket) {
    const panelH = torsoHeight * 0.78;
    const panelW = chestW * 0.56;
    const frontZ = chestW * (female ? 0.58 : 0.64);
    for (const dir of [-1, 1]) {
      const panel = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(panelW, panelH, 0.062)),
        jacketMat
      );
      panel.position.set(dir * (chestW * 0.62), torsoHeight * 0.56, frontZ * 0.6);
      panel.rotation.y = dir * 0.28;
      panel.castShadow = !isPortrait;
      spineGroup.add(panel);

      // Clean lapel ridge on Simo blazer, Zineb medical jacket, DrZack lab coat
      if (def.id === 'simo' || def.id === 'zineb' || def.id === 'drzack') {
        const lapel = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.044, panelH * 0.72, 0.024)),
          jacketMat
        );
        lapel.position.set(dir * (chestW * 0.38), torsoHeight * 0.72, frontZ + 0.015);
        lapel.rotation.set(-0.08, dir * 0.24, dir * -0.22);
        spineGroup.add(lapel);

        if (def.id === 'zineb') {
          // Gold trim along medical jacket front edge
          const trim = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.014, panelH * 0.96, 0.014)),
            goldTrimMat
          );
          trim.position.set(dir * (chestW * 0.38), torsoHeight * 0.56, frontZ + 0.02);
          trim.rotation.y = dir * 0.22;
          spineGroup.add(trim);
        }
      }

      if (def.id === 'riyad') {
        // Glowing purple piping stripes down open hoodie front edges
        const pipe = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.014, panelH * 0.96, 0.014)),
          glowAccentMat
        );
        pipe.position.set(dir * (chestW * 0.38), torsoHeight * 0.56, frontZ + 0.02);
        pipe.rotation.y = dir * 0.24;
        spineGroup.add(pipe);
      }
    }

    // Back shell so jacket covers back cleanly
    const backShell = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(chestW * 1.9, panelH * 1.02, 0.14)),
      jacketMat
    );
    backShell.position.set(0, torsoHeight * 0.56, -chestW * 0.42);
    backShell.castShadow = !isPortrait;
    spineGroup.add(backShell);

    // Long flowing white doctor lab coat tail for DrZack!
    if (isLongCoat) {
      const coatPivot = new THREE.Group();
      coatPivot.position.set(0, 0.06, -0.02);
      pelvisGroup.add(coatPivot);
      for (const dir of [-1, 1]) {
        const tailSide = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(waistW * 0.98, thighLen * 1.18, 0.04)),
          jacketMat
        );
        tailSide.position.set(dir * waistW * 0.56, -thighLen * 0.56, -0.06);
        tailSide.rotation.y = dir * 0.34;
        tailSide.castShadow = !isPortrait;
        coatPivot.add(tailSide);
      }
      const tailBack = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(waistW * 1.95, thighLen * 1.18, 0.04)),
        jacketMat
      );
      tailBack.position.set(0, -thighLen * 0.56, -0.155);
      tailBack.castShadow = !isPortrait;
      coatPivot.add(tailBack);
      ribbonPivots.push({ pivot: coatPivot, baseRx: 0.06, baseRz: 0, amp: 0.12, phase: 0.8 });
    }
  }

  // === COLLAR / NECKLINE DETAILS ===
  if (def.id === 'mehdi') {
    // Crisp white V-neck collar showing warm chest skin!
    const vSkin = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.068, 0.13, 3)), skinMat);
    vSkin.rotation.x = Math.PI;
    vSkin.scale.set(1, 1, 0.35);
    vSkin.position.set(0, torsoHeight * 0.92, chestW * 0.72);
    spineGroup.add(vSkin);
  } else if (def.id === 'simo') {
    // Open sky-blue dress shirt collar showing subtle neck skin
    const vSkin = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.056, 0.12, 3)), skinMat);
    vSkin.rotation.x = Math.PI;
    vSkin.scale.set(1, 1, 0.35);
    vSkin.position.set(0, torsoHeight * 0.93, chestW * 0.71);
    spineGroup.add(vSkin);
    for (const dir of [-1, 1]) {
      const col = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.032, 0.02)), innerMat);
      col.position.set(dir * 0.052, torsoHeight * 0.96, chestW * 0.56);
      col.rotation.z = dir * -0.45;
      spineGroup.add(col);
    }
    // Buttons down sky-blue shirt
    const btnMat = trackMat(new THREE.MeshStandardMaterial({ color: '#E2E8F0', roughness: 0.4 }));
    for (let i = 0; i < 4; i++) {
      const btn = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.008, 8, 6)), btnMat);
      btn.position.set(0, torsoHeight * (0.48 + i * 0.11), chestW * 0.76);
      spineGroup.add(btn);
    }
  } else if (def.id === 'jaouhara' || def.id === 'zineb') {
    // Sleek fitted black turtleneck collar
    const turtle = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.072, 0.076, 0.09, 16)),
      innerMat
    );
    turtle.position.set(0, torsoHeight * 1.02, 0);
    spineGroup.add(turtle);
  } else if (def.id === 'zahra') {
    // Gold-trimmed athletic high-neck halter collar
    const neckBand = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.078, 0.011, 8, 20)),
      goldTrimMat
    );
    neckBand.rotation.x = Math.PI / 2;
    neckBand.position.set(0, torsoHeight * 1.0, 0.01);
    spineGroup.add(neckBand);
  } else if (isHoodie) {
    // Hoodie hood resting neatly DOWN behind neck/shoulders (NEVER covering hair!)
    const hoodBack = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.115, 0.048, 10, 18, Math.PI * 1.15)),
      def.id === 'zakaria' ? blackClothMat : jacketMat
    );
    hoodBack.rotation.set(Math.PI * 0.68, 0, Math.PI * 0.92);
    hoodBack.position.set(0, torsoHeight * 0.96, -0.055);
    spineGroup.add(hoodBack);

    if (def.id === 'malak') {
      // White hoodie drawstrings + front kangaroo pocket
      const stringMat = trackMat(new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.7 }));
      for (const dir of [-1, 1]) {
        const cord = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.16, 6)), stringMat);
        cord.position.set(dir * 0.036, torsoHeight * 0.84, chestW * 0.74);
        spineGroup.add(cord);
      }
      const pocket = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(waistW * 1.35, torsoHeight * 0.24, 0.036)),
        trackMat(new THREE.MeshStandardMaterial({ color: '#8F959D', roughness: 0.82 }))
      );
      pocket.position.set(0, torsoHeight * 0.22, waistW * 0.72);
      spineGroup.add(pocket);
    }
  }

  // === SIGNATURE CHEST GRAPHICS / EMBLEMS / STRIPES ===
  const emblemTex = buildChestGraphicTexture(def.id);
  if (emblemTex) {
    trackTex(emblemTex);
    const isLapel = def.id === 'zineb' || def.id === 'drzack';
    const eSize = isLapel
      ? 0.092
      : def.id === 'mehdi'
        ? 0.26
        : def.id === 'badr'
          ? 0.23
          : def.id === 'zahra' || def.id === 'rania'
            ? 0.215
            : 0.195;
    const eMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: emblemTex,
        transparent: true,
        depthWrite: false,
      })
    );
    const ePlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(eSize, eSize)), eMat);
    if (isLapel) {
      ePlane.position.set(chestW * 0.62, torsoHeight * 0.76, chestW * 0.78);
      ePlane.rotation.y = 0.28;
    } else {
      ePlane.position.set(
        0,
        torsoHeight * (def.id === 'zahra' ? 0.68 : 0.7),
        female ? chestW * 0.94 : def.id === 'badr' || def.id === 'mehdi' ? chestW * 0.89 : chestW * 0.86
      );
    }
    spineGroup.add(ePlane);
  }

  // Zakaria's iconic bold BLACK V-CHEVRON stripe across his white track jacket!
  if (def.id === 'zakaria') {
    for (const dir of [-1, 1]) {
      const chevron = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18, 0.056, 0.025)),
        blackClothMat
      );
      chevron.position.set(dir * 0.072, torsoHeight * 0.66, chestW * 0.78);
      chevron.rotation.set(0, dir * 0.18, dir * 0.48);
      spineGroup.add(chevron);

      // Black shoulder panel
      const shCap = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.16)),
        blackClothMat
      );
      shCap.position.set(dir * (chestW * 0.74), torsoHeight * 0.9, 0);
      shCap.rotation.z = dir * -0.22;
      spineGroup.add(shCap);
    }
    // Center zipper line
    const zip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, torsoHeight * 0.92, 0.016)), blackClothMat);
    zip.position.set(0, torsoHeight * 0.5, chestW * 0.76);
    spineGroup.add(zip);
  }

  // Rania's fiery red vertical jumpsuit piping stripes!
  if (def.id === 'rania') {
    for (const dir of [-1, 1]) {
      const pipe = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.016, torsoHeight * 0.82, 0.018)),
        redTrimMat
      );
      pipe.position.set(dir * 0.095, torsoHeight * 0.48, chestW * 0.76);
      pipe.rotation.z = dir * 0.08;
      spineGroup.add(pipe);
    }
  }

  // Badr's crimson-red superhero shoulder trim & iconic long flowing RED CAPE!
  let signatureCape: THREE.Group | null = null;
  if (def.id === 'badr') {
    for (const dir of [-1, 1]) {
      const chestLine = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.02, torsoHeight * 0.68, 0.02)), redTrimMat);
      chestLine.position.set(dir * 0.135, torsoHeight * 0.54, chestW * 0.78);
      chestLine.rotation.z = dir * -0.16;
      spineGroup.add(chestLine);

      const clasp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.024, 14)), redTrimMat);
      clasp.rotation.x = Math.PI / 2;
      clasp.position.set(dir * chestW * 0.66, torsoHeight * 0.88, chestW * 0.64);
      spineGroup.add(clasp);
    }

    signatureCape = new THREE.Group();
    signatureCape.position.set(0, torsoHeight * 0.94, -0.16);
    const capeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#DC2626',
        roughness: 0.62,
        metalness: 0.06,
        side: THREE.DoubleSide,
      })
    );
    const capeShape = new THREE.Shape();
    capeShape.moveTo(-0.27, 0);
    capeShape.lineTo(0.27, 0);
    capeShape.lineTo(0.42, -1.28);
    capeShape.quadraticCurveTo(0, -1.16, -0.42, -1.28);
    capeShape.closePath();
    const capeMesh = new THREE.Mesh(trackGeo(new THREE.ShapeGeometry(capeShape)), capeMat);
    capeMesh.rotation.x = 0.08;
    capeMesh.castShadow = !isPortrait;
    signatureCape.add(capeMesh);
    spineGroup.add(signatureCape);
  }

  // Zineb's golden shoulder cross badge
  if (def.id === 'zineb') {
    const crossH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.015, 0.012)), goldTrimMat);
    const crossV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.015, 0.048, 0.012)), goldTrimMat);
    crossH.position.set(-shoulderHalf - 0.04, torsoHeight * 0.8, 0.01);
    crossV.position.set(-shoulderHalf - 0.04, torsoHeight * 0.8, 0.01);
    crossH.rotation.y = -Math.PI / 2;
    crossV.rotation.y = -Math.PI / 2;
    spineGroup.add(crossH, crossV);
  }

  // === NECK & SCULPTED HEAD ===
  const neck = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(female ? 0.056 : 0.068, female ? 0.068 : 0.082, 0.125, 16)),
    skinMat
  );
  neck.position.set(0, torsoHeight + 0.055, 0);
  neck.castShadow = !isPortrait;
  spineGroup.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, torsoHeight + 0.11 + headRadius * 0.96, 0.01);
  spineGroup.add(headGroup);

  const skullGeo = createProfileLathe(
    [
      [headRadius * 0.3, -headRadius * 1.0],
      [headRadius * (female ? 0.56 : 0.72), -headRadius * 0.82],
      [headRadius * (female ? 0.76 : 0.86), -headRadius * 0.44],
      [headRadius * 0.9, -headRadius * 0.04],
      [headRadius * 0.93, headRadius * 0.34],
      [headRadius * 0.84, headRadius * 0.68],
      [headRadius * 0.54, headRadius * 0.92],
      [0.008, headRadius * 1.0],
    ],
    22,
    0.96,
    1.03
  );
  const headMesh = new THREE.Mesh(trackGeo(skullGeo), faceMat);
  headMesh.castShadow = !isPortrait;
  headGroup.add(headMesh);

  // Soft sculpted ears + photo-accurate jewelry / earbud!
  const earGeo = trackGeo(new THREE.SphereGeometry(0.029, 10, 8));
  for (const dir of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.scale.set(0.45, 1.15, 0.82);
    ear.position.set(dir * headRadius * 0.92, -0.006, -0.008);
    headGroup.add(ear);

    if (def.id === 'zahra' || def.id === 'rania') {
      const hoop = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(def.id === 'zahra' ? 0.022 : 0.015, 0.0038, 6, 14)),
        silverMat
      );
      hoop.position.set(dir * headRadius * 0.95, -0.048, -0.004);
      hoop.rotation.y = Math.PI / 2;
      headGroup.add(hoop);
    } else if (def.id === 'zineb') {
      const hoop = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.032, 0.0048, 8, 18)),
        goldTrimMat
      );
      hoop.position.set(dir * headRadius * 0.96, -0.056, -0.004);
      hoop.rotation.y = Math.PI / 2;
      headGroup.add(hoop);
    } else if (def.id === 'jaouhara' && dir === 1) {
      // Multiple tiny silver ear piercings along Jaouhara's right ear
      for (let i = 0; i < 3; i++) {
        const stud = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0055, 6, 6)), silverMat);
        stud.position.set(headRadius * 0.98, -0.026 + i * 0.016, 0.005 - i * 0.004);
        headGroup.add(stud);
      }
    } else if (def.id === 'hamada' && dir === 1) {
      // Hamada's iconic white wireless earbud (AirPod)!
      const podMat = trackMat(new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.25, metalness: 0.1 }));
      const bulb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.014, 10, 8)), podMat);
      bulb.position.set(headRadius * 0.96, -0.012, 0.012);
      const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.0045, 0.004, 0.036, 8)), podMat);
      stem.position.set(headRadius * 0.99, -0.034, 0.016);
      stem.rotation.x = 0.22;
      headGroup.add(bulb, stem);
    }
  }

  // Natural sculpted nose
  const noseBridge = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(female ? 0.016 : 0.022, female ? 0.05 : 0.058, 8)),
    skinMat
  );
  noseBridge.position.set(0, -0.012, headRadius * 0.94);
  noseBridge.rotation.x = -0.35;
  headGroup.add(noseBridge);
  const noseTip = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(female ? 0.012 : 0.016, 8, 6)),
    skinMat
  );
  noseTip.position.set(0, -0.033, headRadius * 1.0);
  headGroup.add(noseTip);

  // Expressive human-cartoon EYES (natural almond proportions, warm matching iris!)
  const scleraMat = trackMat(new THREE.MeshStandardMaterial({ color: '#F7F5F2', roughness: 0.2 }));
  const irisTex = trackTex(buildIrisTexture(getPhotoIrisHex(def.id), false));
  const irisMat = trackMat(new THREE.MeshBasicMaterial({ map: irisTex }));
  const lashMat = trackMat(new THREE.MeshStandardMaterial({ color: '#141010', roughness: 0.6 }));
  const browMat = trackMat(new THREE.MeshStandardMaterial({ color: hCol.beard || hCol.base, roughness: 0.72 }));

  const blinkLids: THREE.Mesh[] = [];
  const eyeBrows: Array<{ mesh: THREE.Mesh; baseY: number; side: number }> = [];

  for (const dir of [-1, 1]) {
    const ex = dir * 0.054;
    const ey = 0.016;
    const ez = headRadius * 0.855;

    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(ex, ey, ez);
    eyeSocket.rotation.y = dir * 0.16;
    headGroup.add(eyeSocket);

    const sclera = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.024, 14, 12)), scleraMat);
    sclera.scale.set(1.16, 0.78, 0.5);
    eyeSocket.add(sclera);

    const iris = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.0145, 16)), irisMat);
    iris.position.set(0, 0, 0.0128);
    eyeSocket.add(iris);

    // Clean upper eyelid lash line
    const upperLash = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.054, female ? 0.0085 : 0.0068, 0.014)),
      lashMat
    );
    upperLash.position.set(0, 0.016, 0.008);
    upperLash.rotation.z = dir * -0.06;
    eyeSocket.add(upperLash);

    const lid = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.026, 12, 8)), skinMat);
    lid.scale.set(1.2, 0.86, 0.56);
    lid.position.set(0, 0, 0.003);
    lid.visible = false;
    eyeSocket.add(lid);
    blinkLids.push(lid);

    // Expressive eyebrow matching hair color
    const browY = ey + 0.044;
    const brow = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(female ? 0.058 : 0.068, female ? 0.011 : 0.016, 0.014)),
      browMat
    );
    brow.position.set(ex, browY, ez + 0.014);
    brow.rotation.y = dir * 0.14;
    brow.rotation.z = dir * (isSmiling ? 0.04 : 0.14);
    headGroup.add(brow);
    eyeBrows.push({ mesh: brow, baseY: browY, side: dir });
  }

  // Natural mouth / lips matching expression in each photo
  const lipColor = female ? '#B86464' : '#965A50';
  const lipMat = trackMat(new THREE.MeshStandardMaterial({ color: lipColor, roughness: female ? 0.42 : 0.6 }));
  if (isSmiling) {
    const smile = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.032, 0.0065, 6, 14, Math.PI)),
      lipMat
    );
    smile.position.set(0, -0.062, headRadius * 0.84);
    smile.rotation.z = Math.PI;
    headGroup.add(smile);

    if (def.id === 'badr' || def.id === 'rania' || def.id === 'zahra') {
      const teethMat = trackMat(new THREE.MeshStandardMaterial({ color: '#F8FAFC', roughness: 0.3 }));
      const teeth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.044, 0.014, 0.012)), teethMat);
      teeth.position.set(0, -0.068, headRadius * 0.835);
      headGroup.add(teeth);
    }
  } else {
    const mouth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.048, 0.011, 0.012)), lipMat);
    mouth.position.set(0, -0.072, headRadius * 0.845);
    headGroup.add(mouth);
  }

  // === PHOTO-ACCURATE BEARDS ===
  if (hasBeard) {
    const isFullBeard = def.id === 'mehdi' || def.id === 'zakaria' || def.id === 'badr';
    // Tapered jawline beard kept strictly on chin/lower jaw (never swallowing mouth or nose!)
    const chinGeo = trackGeo(new THREE.SphereGeometry(headRadius * 0.82, 16, 12));
    const chinBeard = new THREE.Mesh(chinGeo, beardMat);
    chinBeard.scale.set(isFullBeard ? 0.84 : 0.78, isFullBeard ? 0.44 : 0.34, 0.74);
    chinBeard.position.set(0, isFullBeard ? -0.102 : -0.108, headRadius * 0.08);
    headGroup.add(chinBeard);

    // Sideburn / jaw connectors
    for (const dir of [-1, 1]) {
      const sideBeard = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.016, isFullBeard ? 0.068 : 0.048, 6, 8)),
        beardMat
      );
      sideBeard.position.set(dir * (headRadius * 0.72), -0.056, headRadius * 0.38);
      sideBeard.rotation.set(0.28, 0, dir * 0.16);
      headGroup.add(sideBeard);
    }

    // Neat trimmed mustache cleanly above mouth
    const stache = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.011, 0.052, 6, 10)),
      beardMat
    );
    stache.rotation.z = Math.PI / 2;
    stache.position.set(0, -0.049, headRadius * 0.84);
    headGroup.add(stache);
  }

  // === PHOTO-ACCURATE GLASSES (crystal clear lenses so eyes shine right through!) ===
  if (def.id === 'simo') {
    const glasses = buildGlasses('#18191F', 0.06, '#E2E8F0', 0.0085, trackGeo, trackMat);
    glasses.position.set(0, 0.018, headRadius * 0.94);
    headGroup.add(glasses);
  } else if (def.id === 'zakaria') {
    const glasses = buildGlasses('#121318', 0.06, '#E2E8F0', 0.01, trackGeo, trackMat);
    glasses.position.set(0, 0.018, headRadius * 0.94);
    headGroup.add(glasses);
  } else if (def.id === 'drzack') {
    const glasses = buildGlasses('#1E3A5F', 0.06, '#DBEAFE', 0.0068, trackGeo, trackMat);
    glasses.position.set(0, 0.018, headRadius * 0.94);
    headGroup.add(glasses);
  } else if (def.id === 'rania') {
    const glasses = buildGlasses('#93C5FD', 0.08, '#DBEAFE', 0.0062, trackGeo, trackMat);
    glasses.position.set(0, 0.018, headRadius * 0.94);
    headGroup.add(glasses);
  }

  // === 12 PHOTO-FAITHFUL HAIRSTYLES & HEADWEAR ===
  // Hair cap tilted cleanly backward ABOVE the eyebrows + smooth back-of-head volume (ZERO ski masks!)
  const addHairCap = (mat: THREE.Material, radiusScale = 1.03, yOffset = 0.022) => {
    const cap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(headRadius * radiusScale, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.44)),
      mat
    );
    cap.position.set(0, yOffset, -0.016);
    cap.rotation.x = -0.34;
    cap.castShadow = !isPortrait;
    headGroup.add(cap);

    // Rounded rear skull coverage strictly behind the ears/face
    const backDome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(headRadius * (radiusScale - 0.02), 18, 12)),
      mat
    );
    backDome.scale.set(0.95, 0.92, 0.8);
    backDome.position.set(0, 0.022, -headRadius * 0.28);
    backDome.castShadow = !isPortrait;
    headGroup.add(backDome);
    return cap;
  };

  if (def.id === 'zahra') {
    // HUGE voluminous cascading dark-brown curly/afro-wave long hair framing face cleanly!
    addHairCap(hairMat, 1.05, 0.03);
    const curlGeo = trackGeo(new THREE.SphereGeometry(0.062, 12, 10));
    // Crown & wide upper halo strictly behind the hairline (forehead & eyes 100% open!)
    for (let i = 0; i < 14; i++) {
      const a = Math.PI * 0.28 + (i / 13) * Math.PI * 1.44;
      const rad = headRadius * 1.08 + (i % 2) * 0.02;
      const c = new THREE.Mesh(curlGeo, i % 3 === 0 ? hairHighlightMat : hairMat);
      c.position.set(Math.sin(a) * rad, 0.115 + Math.cos(i * 1.7) * 0.03, Math.cos(a) * rad * 0.72 - 0.045);
      headGroup.add(c);
    }
    // Top volume puffs lifted well above forehead
    for (let i = -2; i <= 2; i++) {
      const puff = new THREE.Mesh(curlGeo, i % 2 === 0 ? hairMat : hairHighlightMat);
      puff.scale.set(1.05, 0.9, 1.0);
      puff.position.set(i * 0.055, headRadius * 1.0 + (2 - Math.abs(i)) * 0.015, -0.015);
      headGroup.add(puff);
    }
    // Thick cascading curls falling wide past shoulders on sides & back
    const cascadePivot = new THREE.Group();
    cascadePivot.position.set(0, 0.04, -0.055);
    headGroup.add(cascadePivot);
    for (let row = 0; row < 4; row++) {
      for (let col = -3; col <= 3; col++) {
        if (row === 0 && Math.abs(col) < 2) continue;
        const c = new THREE.Mesh(curlGeo, (row + col) % 3 === 0 ? hairHighlightMat : hairMat);
        const spread = 1.0 + row * 0.07;
        c.scale.set(0.92 + row * 0.05, 1.08, 0.92);
        c.position.set(col * 0.062 * spread, -row * 0.08, -0.035);
        c.position.z += Math.abs(col) >= 2 ? 0.048 : -0.035;
        cascadePivot.add(c);
      }
    }
    ribbonPivots.push({ pivot: cascadePivot, baseRx: 0.05, baseRz: 0, amp: 0.08, phase: 0.2 });
  } else if (def.id === 'riyad') {
    // Young short fluffy dark curly hair perched cleanly above forehead (NO headband!)
    addHairCap(hairMat, 1.03, 0.025);
    const fluffGeo = trackGeo(new THREE.SphereGeometry(0.044, 10, 8));
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const tier = i % 2;
      const r = headRadius * (0.76 - tier * 0.24);
      const puff = new THREE.Mesh(fluffGeo, i % 3 === 0 ? hairHighlightMat : hairMat);
      puff.position.set(
        Math.sin(a) * r,
        headRadius * (0.76 + tier * 0.2),
        Math.cos(a) * r * 0.78 - 0.02
      );
      headGroup.add(puff);
    }
  } else if (def.id === 'mehdi') {
    // Medium-short messy wavy dark-brown hair swept naturally on top & back (NO side lumps!)
    addHairCap(hairMat, 1.03, 0.024);
    const waveGeo = trackGeo(new THREE.SphereGeometry(0.048, 12, 10));
    for (let i = -3; i <= 3; i++) {
      const w = new THREE.Mesh(waveGeo, i % 2 === 0 ? hairMat : hairHighlightMat);
      w.scale.set(1.15, 0.68, 1.38);
      w.position.set(i * 0.034, headRadius * 0.88 + (3 - Math.abs(i)) * 0.008, 0.018 - Math.abs(i) * 0.014);
      w.rotation.set(-0.24, i * 0.14, -i * 0.08);
      headGroup.add(w);
    }
    // Slight tousled crown layers behind
    for (let i = -2; i <= 2; i++) {
      const w = new THREE.Mesh(waveGeo, hairMat);
      w.scale.set(1.2, 0.72, 1.25);
      w.position.set(i * 0.04, headRadius * 0.94, -0.055);
      headGroup.add(w);
    }
  } else if (def.id === 'simo') {
    // Short clean textured black hair styled smoothly upward/forward above forehead
    addHairCap(hairMat, 1.02, 0.02);
    const topGeo = trackGeo(new THREE.SphereGeometry(0.042, 12, 8));
    for (let i = -2; i <= 2; i++) {
      const lock = new THREE.Mesh(topGeo, i === 0 ? hairHighlightMat : hairMat);
      lock.scale.set(1.05, 0.62, 1.6);
      lock.position.set(i * 0.032, headRadius * 0.88, 0.022);
      lock.rotation.set(-0.26, i * -0.06, 0);
      headGroup.add(lock);
    }
  } else if (def.id === 'malak') {
    // Shoulder-length sleek black hair worn DOWN with curved GOLDEN-BLONDE front streaks!
    addHairCap(hairMat, 1.03, 0.026);
    // Smooth rounded back hair drape
    const backHair = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.125, 0.18, 10, 16)),
      hairMat
    );
    backHair.scale.set(1.12, 1.0, 0.6);
    backHair.position.set(0, -0.1, -0.085);
    headGroup.add(backHair);

    // Smooth curved side black hair + iconic golden-blonde face-framing front locks!
    for (const dir of [-1, 1]) {
      const sideLock = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.038, 0.24, 8, 12)),
        hairMat
      );
      sideLock.scale.set(0.88, 1.0, 1.15);
      sideLock.position.set(dir * (headRadius * 0.96), -0.075, -0.015);
      sideLock.rotation.z = dir * -0.06;
      headGroup.add(sideLock);

      const blondeStreak = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.019, 0.22, 8, 10)),
        hairHighlightMat
      );
      blondeStreak.position.set(dir * (headRadius * 0.84), -0.055, 0.045);
      blondeStreak.rotation.set(0.08, dir * 0.18, dir * -0.1);
      headGroup.add(blondeStreak);
    }
  } else if (def.id === 'jaouhara') {
    // Long straight glossy jet-black hair worn LOOSE & flowing past shoulders!
    addHairCap(hairMat, 1.03, 0.026);
    const backPivot = new THREE.Group();
    backPivot.position.set(0, 0.02, -0.07);
    headGroup.add(backPivot);
    const longBack = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.135, 0.34, 10, 16)),
      hairMat
    );
    longBack.scale.set(1.12, 1.0, 0.56);
    longBack.position.set(0, -0.22, -0.02);
    backPivot.add(longBack);
    ribbonPivots.push({ pivot: backPivot, baseRx: 0.04, baseRz: 0, amp: 0.09, phase: 0.4 });

    for (const dir of [-1, 1]) {
      const drape = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.036, 0.32, 8, 12)),
        hairMat
      );
      drape.position.set(dir * (headRadius * 0.95), -0.125, -0.005);
      drape.rotation.z = dir * -0.05;
      headGroup.add(drape);
    }
  } else if (def.id === 'zakaria' || def.id === 'drzack') {
    // Crisp high skin fade + smooth sculpted short dark hair on top (ZERO boxy slabs!)
    addHairCap(hairSideMat, 1.01, 0.018);
    const topDome = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(headRadius * 0.86, 18, 12)),
      hairMat
    );
    topDome.scale.set(0.92, 0.46, 0.96);
    topDome.position.set(0, headRadius * 0.78, -0.005);
    topDome.rotation.x = -0.18;
    headGroup.add(topDome);
    const frontQuiff = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(headRadius * 0.46, 12, 8)),
      hairHighlightMat
    );
    frontQuiff.scale.set(1.32, 0.46, 0.78);
    frontQuiff.position.set(0, headRadius * 0.9, headRadius * 0.28);
    headGroup.add(frontQuiff);
  } else if (def.id === 'hamada') {
    // Iconic MATTE BLACK BACKWARDS BASEBALL CAP sitting clearly ABOVE eyebrows!
    const capMat = trackMat(new THREE.MeshStandardMaterial({ color: '#17171B', roughness: 0.84, metalness: 0.04 }));
    const meshBackMat = trackMat(new THREE.MeshStandardMaterial({ color: '#26272E', roughness: 0.94, metalness: 0.02 }));
    const crown = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(headRadius * 1.07, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.44)),
      capMat
    );
    crown.position.set(0, 0.044, -0.008);
    crown.rotation.x = -0.18;
    headGroup.add(crown);

    // Subtle matte rear dome & back strap
    const backCap = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(headRadius * 1.03, 18, 12)),
      meshBackMat
    );
    backCap.scale.set(0.98, 0.82, 0.78);
    backCap.position.set(0, 0.042, -headRadius * 0.26);
    headGroup.add(backCap);

    // Curved cap visor sticking cleanly out the BACK!
    const brim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(headRadius * 0.86, headRadius * 0.96, 0.016, 18, 1, false, Math.PI * 0.65, Math.PI * 0.7)),
      capMat
    );
    brim.position.set(0, 0.036, -0.115);
    brim.scale.set(0.96, 1, 1.35);
    brim.rotation.x = 0.08;
    headGroup.add(brim);

    // Crisp small white emblem above forehead band
    const logo = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.052, 0.022, 0.012)), soleMat);
    logo.position.set(0, 0.112, headRadius * 0.72);
    logo.rotation.x = -0.35;
    headGroup.add(logo);

    // Salt-and-pepper side hair peeking cleanly by temples
    for (const dir of [-1, 1]) {
      const temple = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.018, 0.044, 6, 8)), hairSideMat);
      temple.position.set(dir * (headRadius * 0.92), 0.006, 0.012);
      headGroup.add(temple);
    }
  } else if (def.id === 'badr') {
    // Swept-back dark-grey hair with smooth SILVER-GREY faded sides!
    addHairCap(hairSideMat, 1.02, 0.022);
    const swept = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(headRadius * 0.88, 18, 12)),
      hairMat
    );
    swept.scale.set(0.92, 0.48, 1.02);
    swept.position.set(0, headRadius * 0.78, -0.025);
    swept.rotation.x = 0.08;
    headGroup.add(swept);
  } else if (def.id === 'zineb' || def.id === 'rania') {
    // Long voluminous chestnut-brown wavy hair worn LOOSE & flowing behind shoulders!
    addHairCap(hairMat, 1.04, 0.026);
    const wavyPivot = new THREE.Group();
    wavyPivot.position.set(0, 0.02, -0.075);
    headGroup.add(wavyPivot);
    const waveLock = trackGeo(new THREE.CapsuleGeometry(0.056, 0.34, 8, 12));
    for (let c = -2; c <= 2; c++) {
      const lk = new THREE.Mesh(waveLock, c % 2 === 0 ? hairMat : hairHighlightMat);
      lk.scale.set(1.05, 1.0, 0.85);
      lk.position.set(c * 0.064, -0.2, Math.abs(c) === 2 ? 0.052 : -0.018);
      lk.rotation.z = c * -0.05;
      wavyPivot.add(lk);
    }
    ribbonPivots.push({ pivot: wavyPivot, baseRx: 0.04, baseRz: 0, amp: 0.09, phase: 0.5 });

    // Smooth curved face-framing side waves keeping cheeks, eyes & glasses 100% open!
    for (const dir of [-1, 1]) {
      const side = new THREE.Mesh(
        trackGeo(new THREE.CapsuleGeometry(0.038, 0.3, 8, 12)),
        hairMat
      );
      side.position.set(dir * (headRadius * 0.96), -0.105, -0.008);
      side.rotation.z = dir * -0.07;
      headGroup.add(side);
    }
  }

  // === ARMS & HANDS ===
  let palmFire: THREE.Group | null = null;
  let orbitingCompanion: THREE.Group | null = null;

  const buildArm = (side: -1 | 1, isFrontArm: boolean) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (shoulderHalf + 0.015), torsoHeight * 0.87, 0);
    spineGroup.add(shoulder);

    const upperMat = bareArms ? skinMat : sleeveMat;
    const upperGeo = createProfileLathe(
      [
        [titan ? 0.082 : female ? 0.056 : 0.068, 0],
        [titan ? 0.072 : female ? 0.048 : 0.058, -upperArmLen * 0.55],
        [titan ? 0.062 : female ? 0.042 : 0.052, -upperArmLen],
      ],
      14
    );
    const upperMesh = new THREE.Mesh(trackGeo(upperGeo), upperMat);
    upperMesh.castShadow = !isPortrait;
    shoulder.add(upperMesh);

    // Shoulder ball + authentic sleeve detail
    const shBall = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(titan ? 0.088 : female ? 0.058 : 0.072, 14, 12)),
      upperMat
    );
    shoulder.add(shBall);

    // Short-sleeve cuff on Mehdi's white tee
    if (def.id === 'mehdi') {
      const sleeveCuff = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.076, 0.072, upperArmLen * 0.48, 14)),
        sleeveMat
      );
      sleeveCuff.position.y = -upperArmLen * 0.22;
      shoulder.add(sleeveCuff);
    }

    // Black sleeve stripe on Zakaria's track jacket
    if (def.id === 'zakaria') {
      const stripe = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.024, upperArmLen * 0.92, 0.028)),
        blackClothMat
      );
      stripe.position.set(side * 0.052, -upperArmLen * 0.5, 0);
      shoulder.add(stripe);
    }

    const elbow = new THREE.Group();
    elbow.position.y = -upperArmLen;
    shoulder.add(elbow);

    const foreMat = bareArms ? skinMat : sleeveMat;
    const foreGeo = createProfileLathe(
      [
        [titan ? 0.064 : female ? 0.043 : 0.054, 0],
        [titan ? 0.056 : female ? 0.038 : 0.048, -foreArmLen * 0.52],
        [titan ? 0.046 : female ? 0.032 : 0.04, -foreArmLen],
      ],
      14
    );
    const foreMesh = new THREE.Mesh(trackGeo(foreGeo), foreMat);
    foreMesh.castShadow = !isPortrait;
    elbow.add(foreMesh);

    // Photo-accurate forearm wraps / bracers / watch
    if (def.id === 'zahra') {
      // Black fingerless elbow wraps with gold bands
      const wrap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.046, 0.036, foreArmLen * 0.85, 12)),
        wrapMat
      );
      wrap.position.y = -foreArmLen * 0.54;
      elbow.add(wrap);
      const band = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.045, 0.006, 6, 14)), goldTrimMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = -foreArmLen * 0.2;
      elbow.add(band);
    } else if (def.id === 'mehdi' || def.id === 'jaouhara') {
      const wrap = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.048, 0.042, foreArmLen * 0.42, 12)),
        wrapMat
      );
      wrap.position.y = -foreArmLen * 0.78;
      elbow.add(wrap);
    } else if (def.id === 'riyad') {
      // Purple piping down sleeve
      const pipe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, foreArmLen * 0.9, 0.012)), glowAccentMat);
      pipe.position.set(side * 0.038, -foreArmLen * 0.46, 0.02);
      elbow.add(pipe);
    } else if (def.id === 'badr') {
      // Red armored gauntlet trim
      const cuff = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.068, 0.056, foreArmLen * 0.42, 14)),
        redTrimMat
      );
      cuff.position.y = -foreArmLen * 0.74;
      elbow.add(cuff);
    } else if (def.id === 'drzack' && !isFrontArm) {
      // Silver wristwatch on DrZack's left wrist!
      const watch = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.042, 0.008, 6, 14)), silverMat);
      watch.rotation.x = Math.PI / 2;
      watch.position.y = -foreArmLen * 0.88;
      elbow.add(watch);
    }

    // Hand
    const handMat =
      def.id === 'badr' ? blackClothMat : def.id === 'rania' ? blackClothMat : skinMat;
    const fist = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(titan ? 0.095 : female ? 0.068 : 0.082, 0.088, titan ? 0.092 : female ? 0.068 : 0.08)),
      handMat
    );
    fist.position.y = -foreArmLen - 0.032;
    fist.castShadow = !isPortrait;
    elbow.add(fist);

    const handTip = new THREE.Object3D();
    handTip.position.set(0, -foreArmLen - 0.09, 0);
    elbow.add(handTip);

    // Signature living elemental palm orbs matching each fighter's real photo!
    if (isFrontArm && ['rania', 'zahra', 'riyad', 'drzack'].includes(def.id)) {
      const orbGroup = new THREE.Group();
      orbGroup.position.set(0, -foreArmLen - 0.09, 0.055);
      if (def.id === 'drzack') {
        // Holographic cyan Earth globe hovering over DrZack's palm!
        const globe = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(0.068, 16, 12)),
          trackMat(
            new THREE.MeshBasicMaterial({
              color: '#38BDF8',
              transparent: true,
              opacity: 0.78,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          )
        );
        const grid = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.082, 0.005, 6, 20)),
          trackMat(new THREE.MeshBasicMaterial({ color: '#BAE6FD', transparent: true, opacity: 0.8 }))
        );
        grid.rotation.x = Math.PI * 0.35;
        orbGroup.add(globe, grid);
      } else if (def.id === 'riyad') {
        // Purple psychic energy swirl orb!
        const core = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(0.056, 12, 10)),
          trackMat(new THREE.MeshBasicMaterial({ color: '#F3E8FF', transparent: true, opacity: 0.92 }))
        );
        const ring = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.092, 0.012, 8, 22)),
          trackMat(
            new THREE.MeshBasicMaterial({
              color: '#A855F7',
              transparent: true,
              opacity: 0.85,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          )
        );
        ring.rotation.x = Math.PI / 2.2;
        orbGroup.add(core, ring);
      } else {
        // Rania (orange/yellow flame + blue center!) & Zahra (golden phoenix flame!)
        const outer = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(0.072, 0.16, 10)),
          trackMat(
            new THREE.MeshBasicMaterial({
              color: def.id === 'zahra' ? '#FBBF24' : '#F97316',
              transparent: true,
              opacity: 0.88,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          )
        );
        outer.position.y = 0.05;
        const inner = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(0.042, 10, 8)),
          trackMat(
            new THREE.MeshBasicMaterial({
              color: def.id === 'rania' ? '#38BDF8' : '#FEF08A',
              transparent: true,
              opacity: 0.95,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          )
        );
        inner.position.y = 0.01;
        orbGroup.add(outer, inner);
      }
      elbow.add(orbGroup);
      palmFire = orbGroup;
    }

    return { shoulder, elbow, handTip };
  };

  const frontArm = buildArm(1, true);
  const backArm = buildArm(-1, false);

  // Zineb's subtle orbiting golden '+' healing cross!
  if (def.id === 'zineb') {
    orbitingCompanion = new THREE.Group();
    const gMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FDE047',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const barH = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.032, 0.02)), gMat);
    const barV = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.032, 0.11, 0.02)), gMat);
    orbitingCompanion.add(barH, barV);
    facingGroup.add(orbitingCompanion);
  }

  // === LEGS & BOOTS / SNEAKERS ===
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * hipHalf, -0.04, 0);
    pelvisGroup.add(hip);

    const thighGeo = createProfileLathe(
      [
        [titan ? 0.105 : female ? 0.088 : 0.092, 0],
        [titan ? 0.095 : female ? 0.078 : 0.082, -thighLen * 0.52],
        [titan ? 0.075 : female ? 0.062 : 0.068, -thighLen],
      ],
      16
    );
    const thighMesh = new THREE.Mesh(trackGeo(thighGeo), pantsMat);
    thighMesh.castShadow = !isPortrait;
    hip.add(thighMesh);

    // Thigh strap on Zahra / Jaouhara / Zineb / Rania
    if (['zahra', 'jaouhara', 'zineb', 'rania'].includes(def.id) && side === 1) {
      const strapMat = def.id === 'zahra' || def.id === 'zineb' ? goldTrimMat : def.id === 'rania' ? redTrimMat : beltMat;
      const strap = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.084, 0.008, 6, 16)), strapMat);
      strap.rotation.x = Math.PI / 2;
      strap.position.y = -thighLen * 0.45;
      hip.add(strap);
    }

    // Purple piping stripe down Riyad's cargo pants
    if (def.id === 'riyad') {
      const pipe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.012, thighLen * 0.9, 0.014)), glowAccentMat);
      pipe.position.set(side * 0.085, -thighLen * 0.48, 0.01);
      hip.add(pipe);
    }

    const knee = new THREE.Group();
    knee.position.y = -thighLen;
    hip.add(knee);

    const shinGeo = createProfileLathe(
      [
        [titan ? 0.074 : female ? 0.06 : 0.066, 0],
        [titan ? 0.068 : female ? 0.056 : 0.062, -shinLen * 0.42],
        [titan ? 0.052 : female ? 0.044 : 0.048, -shinLen],
      ],
      16
    );
    const shinMesh = new THREE.Mesh(trackGeo(shinGeo), pantsMat);
    shinMesh.castShadow = !isPortrait;
    knee.add(shinMesh);

    // Combat boot shaft for tactical fighters
    if (['zahra', 'malak', 'jaouhara', 'badr', 'zineb', 'rania'].includes(def.id)) {
      const bootShaft = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.064, 0.055, shinLen * 0.46, 14)),
        shoeMat
      );
      bootShaft.position.y = -shinLen * 0.77;
      knee.add(bootShaft);
    }

    // Foot / sneaker
    const foot = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(titan ? 0.115 : 0.095, 0.076, titan ? 0.24 : 0.21)),
      shoeMat
    );
    foot.position.set(0, -shinLen - 0.025, 0.046);
    foot.castShadow = !isPortrait;
    knee.add(foot);

    const sole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(titan ? 0.12 : 0.1, 0.024, titan ? 0.25 : 0.22)),
      soleMat
    );
    sole.position.set(0, -shinLen - 0.068, 0.048);
    knee.add(sole);

    const footRef = new THREE.Object3D();
    footRef.position.set(0, -shinLen - 0.08, 0.04);
    knee.add(footRef);

    return { hip, knee, footRef };
  };

  const frontLeg = buildLeg(1);
  const backLeg = buildLeg(-1);

  // === COMBAT FX LAYERS (Guard shield, floor aura ring, status indicators, shadow) ===
  const guardShield = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.88, 18, 14)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: p.primary,
        transparent: true,
        opacity: 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    )
  );
  guardShield.position.set(0, 1.08, 0.22);
  guardShield.scale.set(0.68, 1.05, 0.65);
  guardShield.visible = false;
  facingGroup.add(guardShield);

  const contactShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: sharedTextures.contactShadow,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    })
  );
  const contactShadow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.4, 1.0)), contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.014;
  root.add(contactShadow);

  const auraRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: sharedTextures.ringTexture,
      color: p.primary,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const auraRing = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.9, 1.9)), auraRingMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.024;
  root.add(auraRing);

  const statusGroup = new THREE.Group();
  statusGroup.visible = false;
  root.add(statusGroup);

  const statusRings: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const srMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#C084FC',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const sr = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.68 + i * 0.14, 0.022, 8, 28)), srMat);
    sr.rotation.x = Math.PI / 2 + (i === 0 ? 0.25 : -0.35);
    sr.position.y = 1.05 + i * 0.28;
    statusGroup.add(sr);
    statusRings.push(sr);
  }

  const statusOrbs: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const soMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#FDE047',
        emissive: new THREE.Color('#F59E0B'),
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.4,
      })
    );
    const so = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.095, 0)), soMat);
    statusGroup.add(so);
    statusOrbs.push(so);
  }

  let currentJoints = createNeutralJoints();
  let currentYaw = Math.PI / 2 - 0.34;

  const update = (
    f: FighterRuntime,
    opponent: { x: number; y: number } | undefined,
    worldX: number,
    worldY: number,
    dt: number,
    elapsed: number
  ) => {
    const target = computeTargetJoints(f, def, elapsed, opponent);
    currentJoints = lerpJointAngles(
      currentJoints,
      target,
      dt,
      f.state === 'attack',
      f.statusEffect === 'webbed'
    );

    root.position.set(worldX, worldY, f.state === 'attack' ? 0.06 : 0);
    const targetYaw = f.facing === 1 ? Math.PI * 0.5 - 0.32 : -Math.PI * 0.5 + 0.32;
    currentYaw = THREE.MathUtils.damp(currentYaw, targetYaw, 14, dt);
    facingGroup.rotation.y = currentYaw;

    const j = currentJoints;
    const pelvisOffsetY = (j.pelvisY + 102) * 0.0085;
    pelvisGroup.position.set(0, thighLen + shinLen + 0.08 + pelvisOffsetY, j.pelvisX * 0.008);
    pelvisGroup.rotation.set(j.rootRot, 0, 0);

    const twistYaw =
      j.extendedLimb === 'punch_arm'
        ? -0.32 * j.strikeIntensity
        : j.extendedLimb === 'kick_leg'
          ? 0.28 * j.strikeIntensity
          : 0.08;
    spineGroup.rotation.set(j.spineAngle, twistYaw, 0);
    headGroup.rotation.set(j.headTilt - j.spineAngle * 0.45, -twistYaw * 0.55, 0);

    const frontArmFlare = j.isChargingHadouken ? 0.28 : 0.14;
    const backArmFlare = j.isChargingHadouken ? -0.28 : -0.14;
    frontArm.shoulder.rotation.set(-j.frontShoulder - j.spineAngle * 0.25, 0, frontArmFlare);
    frontArm.elbow.rotation.set(-j.frontElbow, 0, -0.06);
    backArm.shoulder.rotation.set(-j.backShoulder - j.spineAngle * 0.25, 0, backArmFlare);
    backArm.elbow.rotation.set(-j.backElbow, 0, 0.06);

    frontLeg.hip.rotation.set(-j.frontHip, 0, 0.06);
    frontLeg.knee.rotation.set(-j.frontKnee, 0, 0);
    backLeg.hip.rotation.set(-j.backHip, 0, -0.06);
    backLeg.knee.rotation.set(-j.backKnee, 0, 0);

    facingGroup.updateMatrixWorld(true);
    if (f.isGrounded && f.state !== 'knockdown' && f.state !== 'ko') {
      frontLeg.footRef.getWorldPosition(_tmpVec);
      backLeg.footRef.getWorldPosition(_tmpVec2);
      const minFootY = Math.min(_tmpVec.y, _tmpVec2.y);
      pelvisGroup.position.y -= minFootY - worldY;
    }

    const flash = f.hitFlashTimer > 0 ? Math.min(1, f.hitFlashTimer * 10) : 0;
    for (let i = 0; i < emissiveFlashTargets.length; i++) {
      const t = emissiveFlashTargets[i];
      if (flash > 0.02) {
        t.mat.emissive.copy(t.baseEmissive).lerp(_white, flash * 0.8);
        t.mat.emissiveIntensity = t.baseIntensity + flash * 1.4;
      } else {
        t.mat.emissive.copy(t.baseEmissive);
        t.mat.emissiveIntensity = t.baseIntensity;
      }
    }

    guardShield.visible = f.state === 'block';
    if (guardShield.visible) {
      guardShield.scale.setScalar(1 + Math.sin(elapsed * 18) * 0.03);
    }

    if (palmFire) {
      const s = 0.88 + Math.sin(elapsed * 16) * 0.14;
      palmFire.scale.set(s, def.id === 'drzack' ? s : 1.04 + Math.cos(elapsed * 20) * 0.18, s);
      palmFire.rotation.y = elapsed * (def.id === 'drzack' ? 2.5 : 5);
    }

    const speedFactor = Math.min(1, Math.abs(f.vx) / 340);

    for (let i = 0; i < ribbonPivots.length; i++) {
      const r = ribbonPivots[i];
      const wave = Math.sin(elapsed * (3.2 + speedFactor * 8.0) + r.phase) * (0.04 + speedFactor * r.amp);
      r.pivot.rotation.x = r.baseRx + speedFactor * 0.24 + (f.isGrounded ? 0 : 0.22) + wave;
      r.pivot.rotation.z = r.baseRz + Math.cos(elapsed * 2.5 + r.phase) * (0.03 + speedFactor * 0.06);
    }

    if (signatureCape) {
      const wave = Math.sin(elapsed * (3.2 + speedFactor * 8)) * (0.06 + speedFactor * 0.18);
      signatureCape.rotation.x = 0.14 + speedFactor * 0.48 + (f.isGrounded ? 0 : 0.35) + wave;
      signatureCape.rotation.z = Math.sin(elapsed * 2.4) * 0.05;
    }

    if (orbitingCompanion) {
      const bob = Math.sin(elapsed * 3.1) * 0.1;
      orbitingCompanion.position.set(
        -0.44 + Math.cos(elapsed * 1.4) * 0.07,
        1.52 + bob,
        -0.08 + Math.sin(elapsed * 1.4) * 0.08
      );
      orbitingCompanion.rotation.y = elapsed * 2.4;
    }

    const blinkCycle = (elapsed + def.id.charCodeAt(0) * 0.7) % 4.3;
    const isBlinking = f.state !== 'attack' && f.state !== 'victory' && blinkCycle > 4.14;
    for (let i = 0; i < blinkLids.length; i++) {
      blinkLids[i].visible = isBlinking;
    }
    const browTilt =
      f.state === 'attack' || f.furyActive
        ? 0.24
        : f.state === 'hitstun' || f.state === 'knockdown' || f.state === 'ko'
          ? -0.18
          : isSmiling
            ? 0.04
            : 0.14;
    for (let i = 0; i < eyeBrows.length; i++) {
      const b = eyeBrows[i];
      b.mesh.rotation.z = b.side * browTilt;
      b.mesh.position.y = b.baseY;
    }

    const sx = THREE.MathUtils.clamp(f.scaleX || 1, 0.88, 1.14);
    const sy = THREE.MathUtils.clamp(f.scaleY || 1, 0.88, 1.14);
    facingGroup.scale.set(baseScale * sx, baseScale * sy, baseScale * sx);

    const heightAboveFloor = Math.max(0, worldY);
    const shadowScale = Math.max(0.45, 1 - heightAboveFloor * 0.24);
    contactShadow.position.y = -worldY + 0.014;
    contactShadow.scale.set(shadowScale * baseScale, shadowScale * baseScale, 1);
    contactShadowMat.opacity = Math.max(0.22, 0.65 - heightAboveFloor * 0.18);

    const exReady = f.ex >= 100 || f.furyActive;
    auraRing.position.y = -worldY + 0.024;
    auraRing.rotation.z = elapsed * (f.furyActive ? 2.4 : 0.9);
    auraRingMat.opacity = exReady
      ? (f.furyActive ? 0.68 : 0.36) + Math.sin(elapsed * 8) * 0.12
      : 0;
    if (f.furyActive) {
      auraRingMat.color.set('#F97316');
      auraRing.scale.setScalar(1.22);
    } else {
      auraRingMat.color.set(p.primary);
      auraRing.scale.setScalar(1.0);
    }

    if (f.statusEffect) {
      statusGroup.visible = true;
      const isTele = f.statusEffect === 'telekinesis';
      const isBurn = f.statusEffect === 'burned' || f.statusEffect === 'phoenix_burn';
      const isDizzy = f.statusEffect === 'dizzy';
      const isCrush = f.statusEffect === 'crushed';
      const fxColor = isTele ? '#C084FC' : isBurn ? '#F97316' : isDizzy ? '#FDE047' : isCrush ? '#EF4444' : '#38BDF8';

      statusRings.forEach((sr, i) => {
        sr.visible = isTele || isBurn || isCrush;
        (sr.material as THREE.MeshBasicMaterial).color.set(fxColor);
        sr.rotation.z = elapsed * (i === 0 ? 3.5 : -2.8);
        sr.position.y = (isTele ? 1.15 : 0.72) + i * 0.36 + Math.sin(elapsed * 6 + i) * 0.08;
      });

      statusOrbs.forEach((so, i) => {
        const ang = elapsed * (isDizzy ? 5.2 : 3.2) + (i * Math.PI * 2) / statusOrbs.length;
        const rad = isDizzy ? 0.34 : isCrush ? 0.62 : 0.56;
        so.position.set(
          Math.cos(ang) * rad,
          isDizzy ? 2.15 : 0.85 + Math.sin(ang * 2) * 0.32,
          Math.sin(ang) * rad
        );
        so.rotation.x = elapsed * 4 + i;
        so.rotation.y = elapsed * 3;
        const m = so.material as THREE.MeshStandardMaterial;
        m.color.set(fxColor);
        m.emissive.set(fxColor);
      });
    } else {
      statusGroup.visible = false;
    }
  };

  const getHandWorldPos = (hand: 'front' | 'back', out: THREE.Vector3) => {
    facingGroup.updateMatrixWorld(true);
    return (hand === 'front' ? frontArm.handTip : backArm.handTip).getWorldPosition(out);
  };

  const getChestWorldPos = (out: THREE.Vector3) => {
    facingGroup.updateMatrixWorld(true);
    _tmpVec.set(0, torsoHeight * 0.62, 0.25);
    return spineGroup.localToWorld(out.copy(_tmpVec));
  };

  // Clean natural portrait bust pose showcasing exact face, hair/cap & chest emblem!
  const setPortraitPose = (elapsed = 0.25) => {
    root.position.set(0, 0, 0);
    facingGroup.scale.setScalar(baseScale);
    facingGroup.rotation.y = 0.14;
    pelvisGroup.position.set(0, thighLen + shinLen + 0.08, 0);
    pelvisGroup.rotation.set(0, 0, 0);
    spineGroup.rotation.set(0.02, -0.04, 0);
    headGroup.rotation.set(-0.01, -0.06, 0);

    // Relaxed natural arms kept clear of chest emblems ("5", "B", "R", phoenix, V-chevron!)
    frontArm.shoulder.rotation.set(-0.18, 0, 0.22);
    frontArm.elbow.rotation.set(-0.48, 0, -0.08);
    backArm.shoulder.rotation.set(-0.12, 0, -0.2);
    backArm.elbow.rotation.set(-0.36, 0, 0.08);

    frontLeg.hip.rotation.set(-0.08, 0, 0.05);
    frontLeg.knee.rotation.set(0.1, 0, 0);
    backLeg.hip.rotation.set(0.08, 0, -0.05);
    backLeg.knee.rotation.set(0.08, 0, 0);

    guardShield.visible = false;
    auraRing.visible = false;
    statusGroup.visible = false;
    contactShadow.visible = false;

    for (let i = 0; i < blinkLids.length; i++) blinkLids[i].visible = false;
    if (palmFire) {
      palmFire.scale.setScalar(0.95);
      palmFire.rotation.y = elapsed;
    }
    if (orbitingCompanion) {
      orbitingCompanion.position.set(-0.42, 1.58, 0.04);
    }
    if (signatureCape) {
      signatureCape.rotation.x = 0.22;
    }
    facingGroup.updateMatrixWorld(true);
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  return {
    id: def.id,
    def,
    root,
    facingGroup,
    pelvisGroup,
    spineGroup,
    headGroup,
    frontShoulderPivot: frontArm.shoulder,
    frontElbowPivot: frontArm.elbow,
    backShoulderPivot: backArm.shoulder,
    backElbowPivot: backArm.elbow,
    frontHipPivot: frontLeg.hip,
    frontKneePivot: frontLeg.knee,
    backHipPivot: backLeg.hip,
    backKneePivot: backLeg.knee,
    frontFootRef: frontLeg.footRef,
    backFootRef: backLeg.footRef,
    guardShield,
    auraRing,
    palmFire,
    statusGroup,
    statusRings,
    statusOrbs,
    contactShadow,
    currentJoints,
    currentYaw,
    baseScale,
    emissiveFlashTargets,
    update,
    getHandWorldPos,
    getChestWorldPos,
    setPortraitPose,
    dispose,
  };
}

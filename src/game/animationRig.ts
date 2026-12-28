import { FighterDef, FighterRuntime, MoveAnimType, StatusEffectType } from './types';

export interface Vec2 {
  x: number;
  y: number;
}

export interface RigJointAngles {
  pelvisX: number;
  pelvisY: number; // negative = up from floor (0 = ground)
  rootRot: number; // full-body roll (knockdown / KO / dive)
  spineAngle: number; // 0 = vertical up, + = lean forward (+X), - = lean back (-X)
  headTilt: number; // relative to spine
  backShoulder: number; // 0 = straight down, +PI/2 = straight forward (+X), +PI = straight up
  backElbow: number; // + = bends forward/upward naturally
  frontShoulder: number;
  frontElbow: number;
  backHip: number; // 0 = straight down, +PI/2 = straight forward (+X), - = kicked back
  backKnee: number; // - = bends backward naturally
  frontHip: number;
  frontKnee: number;
  bellyInflate: number; // 1 = normal
  handPose: 'fist' | 'open_palm' | 'flame';
  extendedLimb:
    | 'none'
    | 'punch_arm'
    | 'kick_leg'
    | 'hadouken_hands'
    | 'uppercut_arm'
    | 'headbutt'
    | 'double_palms';
  strikeIntensity: number; // 0..1 active VFX intensity
  isChargingHadouken: boolean;
}

export interface SkeletonPoints {
  scale: number;
  pelvis: Vec2;
  chest: Vec2;
  neck: Vec2;
  head: Vec2;
  backShoulder: Vec2;
  backElbow: Vec2;
  backHand: Vec2;
  frontShoulder: Vec2;
  frontElbow: Vec2;
  frontHand: Vec2;
  backHip: Vec2;
  backKnee: Vec2;
  backFoot: Vec2;
  frontHip: Vec2;
  frontKnee: Vec2;
  frontFoot: Vec2;
  spineWorldAngle: number;
  headWorldAngle: number;
  backUpperArmAngle: number;
  backForearmAngle: number;
  frontUpperArmAngle: number;
  frontForearmAngle: number;
  backThighAngle: number;
  backShinAngle: number;
  frontThighAngle: number;
  frontShinAngle: number;
}

export interface FighterRigMetrics {
  scale: number;
  torsoLen: number;
  neckLen: number;
  upperArmLen: number;
  forearmLen: number;
  thighLen: number;
  shinLen: number;
  headRadius: number;
  torsoWidthTop: number;
  torsoWidthBot: number;
  limbThickness: number;
}

const DEFAULT_METRICS: FighterRigMetrics = {
  scale: 1.24,
  torsoLen: 66,
  neckLen: 12,
  upperArmLen: 41,
  forearmLen: 39,
  thighLen: 60,
  shinLen: 58,
  headRadius: 27,
  torsoWidthTop: 52,
  torsoWidthBot: 38,
  limbThickness: 20,
};

export function getFighterRigMetrics(fighterId: string): FighterRigMetrics {
  switch (fighterId) {
    case 'riyad':
      return {
        ...DEFAULT_METRICS,
        scale: 1.06,
        torsoLen: 58,
        neckLen: 11,
        thighLen: 52,
        shinLen: 50,
        headRadius: 28,
        torsoWidthTop: 46,
        torsoWidthBot: 35,
        limbThickness: 18,
      };
    case 'badr':
      return {
        ...DEFAULT_METRICS,
        scale: 1.28,
        torsoLen: 70,
        torsoWidthTop: 62,
        torsoWidthBot: 44,
        limbThickness: 23,
      };
    case 'hamada':
      return {
        ...DEFAULT_METRICS,
        scale: 1.25,
        torsoLen: 68,
        torsoWidthTop: 58,
        torsoWidthBot: 42,
        limbThickness: 22,
      };
    case 'mehdi':
    case 'zakaria':
    case 'simo':
    case 'drzack':
      return {
        ...DEFAULT_METRICS,
        scale: 1.23,
        torsoLen: 67,
        torsoWidthTop: 54,
        torsoWidthBot: 40,
        limbThickness: 20,
      };
    case 'zahra':
    case 'jaouhara':
    case 'malak':
    case 'zineb':
    case 'rania':
      return {
        ...DEFAULT_METRICS,
        scale: 1.2,
        torsoLen: 63,
        neckLen: 12,
        torsoWidthTop: 46,
        torsoWidthBot: 34,
        limbThickness: 17.5,
      };
    default:
      return DEFAULT_METRICS;
  }
}

export function createNeutralJoints(): RigJointAngles {
  return {
    pelvisX: 0,
    pelvisY: -94,
    rootRot: 0,
    spineAngle: 0.12,
    headTilt: -0.09,
    backShoulder: 0.42,
    backElbow: 1.88,
    frontShoulder: 0.72,
    frontElbow: 1.62,
    backHip: -0.5,
    backKnee: -0.24,
    frontHip: 0.54,
    frontKnee: -0.66,
    bellyInflate: 1,
    handPose: 'fist',
    extendedLimb: 'none',
    strikeIntensity: 0,
    isChargingHadouken: false,
  };
}

function getMoveAnimType(f: FighterRuntime, def: FighterDef): MoveAnimType {
  if (!f.activeMove) return 'punch';
  const move = def.moves[f.activeMove];
  if (move.animType) return move.animType;
  if (f.activeMove === 'light') return 'punch';
  if (f.activeMove === 'heavy') return 'kick';
  if (f.activeMove === 'special1') return 'hadouken';
  if (f.activeMove === 'ultimate') return 'super_beam';
  return move.isAntiAir ? 'uppercut' : 'double_strike';
}

/**
 * Computes the target 14-bone martial-arts keyframe pose for any fighter state,
 * attack phase (startup / active / recovery), walk cycle, or 3-second signature status effect.
 */
export function computeTargetJoints(
  f: FighterRuntime,
  def: FighterDef,
  timeSec: number,
  opponent?: { x: number; y: number }
): RigJointAngles {
  const j = createNeutralJoints();
  const isFire = def.element === 'fire';
  const breathe = Math.sin(timeSec * 4.8 + f.slot * 1.4);
  const bounce = Math.sin(timeSec * 6.4 + f.slot * 1.4);

  // Base athletic Street Fighter wide fighting stance (tucked chin, wide braced knees, tight boxer guard)
  j.pelvisY = -102 + Math.abs(bounce) * 4.5;
  j.spineAngle = 0.14 + breathe * 0.035;
  j.headTilt = -0.1 - breathe * 0.025;
  j.backShoulder = 0.42 + breathe * 0.09;
  j.backElbow = 1.9 - breathe * 0.07;
  j.frontShoulder = 0.72 - breathe * 0.09;
  j.frontElbow = 1.62 + breathe * 0.08;
  j.backHip = -0.52 - Math.abs(bounce) * 0.04;
  j.backKnee = -0.24 - Math.abs(bounce) * 0.05;
  j.frontHip = 0.56 + Math.abs(bounce) * 0.04;
  j.frontKnee = -0.68 - Math.abs(bounce) * 0.05;
  if (isFire) {
    j.handPose = 'flame';
  }

  // 1. State-driven full-body skeletal motion
  if (f.state === 'walk') {
    const isBurned = f.statusEffect === 'burned';
    const w = f.walkPhase * (isBurned ? 0.92 : 1.0);
    const s = Math.sin(w);
    const c = Math.cos(w);
    const stride = isBurned ? 0.56 : 0.68;

    // Smooth alternating two-leg stride with real knee bend during swing phase
    j.pelvisY = -108 + Math.abs(s) * 9;
    j.spineAngle = (isBurned ? 0.1 : 0.15) + c * 0.04;
    j.headTilt = -0.08;

    j.frontHip = s * stride + 0.12;
    j.frontKnee = s > 0 ? -0.32 - (1 - s) * 0.45 : -0.88 - Math.abs(s) * 0.35;

    j.backHip = -s * stride + 0.08;
    j.backKnee = s < 0 ? -0.32 - (1 + s) * 0.45 : -0.88 - Math.abs(s) * 0.35;

    // Counter-swinging martial-arts guard arms
    j.frontShoulder = 0.56 - s * 0.34;
    j.frontElbow = 1.52 + s * 0.18;
    j.backShoulder = 0.32 + s * 0.34;
    j.backElbow = 1.72 - s * 0.18;
  } else if (f.state === 'dash') {
    j.pelvisX = 12;
    j.pelvisY = -98;
    j.spineAngle = 0.52;
    j.headTilt = -0.34;
    j.frontHip = 0.78;
    j.frontKnee = -1.12;
    j.backHip = -0.88;
    j.backKnee = -0.48;
    j.frontShoulder = -0.58;
    j.frontElbow = 0.92;
    j.backShoulder = -0.82;
    j.backElbow = 0.75;
  } else if (f.state === 'crouch') {
    j.pelvisY = -72;
    j.spineAngle = 0.24;
    j.headTilt = -0.18;
    j.frontHip = 1.08;
    j.frontKnee = -1.58;
    j.backHip = -0.25;
    j.backKnee = -1.48;
    j.frontShoulder = 0.82;
    j.frontElbow = 1.58;
    j.backShoulder = 0.45;
    j.backElbow = 1.85;
  } else if (f.state === 'jump') {
    const rising = f.vy < -55;
    j.pelvisY = -114;
    j.spineAngle = rising ? 0.18 : 0.06;
    j.headTilt = rising ? -0.1 : 0.12;
    j.frontHip = rising ? 1.25 : 0.65;
    j.frontKnee = rising ? -1.45 : -0.78;
    j.backHip = rising ? -0.35 : -0.48;
    j.backKnee = rising ? -1.18 : -0.52;
    j.frontShoulder = rising ? 1.12 : 0.72;
    j.frontElbow = rising ? 1.35 : 1.15;
    j.backShoulder = rising ? -0.35 : -0.22;
    j.backElbow = 1.45;
  } else if (f.state === 'block') {
    j.pelvisX = -8;
    j.pelvisY = -98;
    j.spineAngle = -0.14;
    j.headTilt = 0.18;
    j.frontShoulder = 1.05;
    j.frontElbow = 1.72;
    j.backShoulder = 0.88;
    j.backElbow = 1.92;
    j.frontHip = 0.56;
    j.frontKnee = -0.72;
    j.backHip = -0.48;
    j.backKnee = -0.42;
  } else if (f.state === 'hitstun') {
    j.pelvisX = -16;
    j.pelvisY = -104;
    j.spineAngle = -0.38;
    j.headTilt = -0.46;
    j.frontShoulder = 0.45;
    j.frontElbow = 0.42;
    j.backShoulder = -0.72;
    j.backElbow = 0.55;
    j.frontHip = 0.18;
    j.frontKnee = -0.35;
    j.backHip = -0.42;
    j.backKnee = -0.58;
  } else if (f.state === 'knockdown' || f.state === 'ko') {
    j.pelvisY = -28;
    j.rootRot = -1.42;
    j.spineAngle = -0.12;
    j.headTilt = -0.22;
    j.frontShoulder = 0.95;
    j.frontElbow = 0.4;
    j.backShoulder = -0.65;
    j.backElbow = 0.35;
    j.frontHip = 0.28;
    j.frontKnee = -0.45;
    j.backHip = -0.15;
    j.backKnee = -0.25;
  } else if (f.state === 'victory') {
    const cheer = Math.sin(timeSec * 5.2);
    j.pelvisY = -112 + Math.abs(cheer) * 5;
    j.spineAngle = -0.06;
    j.headTilt = -0.12;
    j.frontShoulder = 2.75 + cheer * 0.12;
    j.frontElbow = 0.22;
    j.backShoulder = -0.35;
    j.backElbow = 1.25;
    j.frontHip = 0.28;
    j.frontKnee = -0.22;
    j.backHip = -0.28;
    j.backKnee = -0.18;
  } else if (f.state === 'attack' && f.activeMove) {
    const spec = def.moves[f.activeMove];
    const animType = getMoveAnimType(f, def);
    const inStartup = f.moveTimer < spec.startup;
    const inActive = f.moveTimer >= spec.startup && f.moveTimer < spec.startup + spec.active;
    const activeRatio = inActive
      ? Math.max(0, Math.min(1, (f.moveTimer - spec.startup) / Math.max(0.01, spec.active)))
      : 0;

    if (animType === 'punch') {
      // SINGLE-ARM STRAIGHT PUNCH (F): Front arm snaps 100% straight forward!
      if (inStartup) {
        j.pelvisX = -8;
        j.pelvisY = -102;
        j.spineAngle = -0.14;
        j.frontShoulder = -0.18;
        j.frontElbow = 2.05;
        j.backShoulder = 0.65;
        j.backElbow = 1.65;
      } else if (inActive) {
        j.pelvisX = 24;
        j.pelvisY = -100;
        j.spineAngle = 0.28;
        j.headTilt = -0.16;
        // Front arm straight horizontal punch!
        j.frontShoulder = 1.56;
        j.frontElbow = 0.05;
        // Back arm tight boxer chamber at chin/ribs
        j.backShoulder = -0.42;
        j.backElbow = 2.05;
        // Forward step lunge
        j.frontHip = 0.68;
        j.frontKnee = -0.78;
        j.backHip = -0.62;
        j.backKnee = -0.22;
        j.extendedLimb = 'punch_arm';
        j.strikeIntensity = 1 - activeRatio * 0.35;
      } else {
        j.pelvisX = 8;
        j.spineAngle = 0.14;
        j.frontShoulder = 0.95;
        j.frontElbow = 1.12;
      }
    } else if (animType === 'kick') {
      // SINGLE-LEG HIGH ROUNDHOUSE KICK (G): Standing leg planted, kicking leg swings high & STRAIGHT!
      if (inStartup) {
        j.pelvisX = -4;
        j.pelvisY = -104;
        j.spineAngle = -0.22;
        j.frontHip = 1.38;
        j.frontKnee = -1.68; // knee chambered high!
        j.backHip = -0.12;
        j.backKnee = -0.22;
        j.frontShoulder = 0.35;
        j.frontElbow = 1.65;
      } else if (inActive) {
        j.pelvisX = 18;
        j.pelvisY = -110;
        j.spineAngle = -0.38; // counter-lean back!
        j.headTilt = 0.28; // eyes locked on opponent!
        // Kicking leg extends HIGH & STRAIGHT toward opponent's head!
        j.frontHip = 1.78;
        j.frontKnee = -0.04;
        // Planted standing leg
        j.backHip = -0.16;
        j.backKnee = -0.12;
        // Arms counterbalance
        j.frontShoulder = 0.28;
        j.frontElbow = 1.65;
        j.backShoulder = -0.72;
        j.backElbow = 0.92;
        j.extendedLimb = 'kick_leg';
        j.strikeIntensity = 1 - activeRatio * 0.3;
      } else {
        j.spineAngle = -0.12;
        j.frontHip = 0.85;
        j.frontKnee = -1.1;
      }
    } else if (animType === 'hadouken' || animType === 'super_beam') {
      // TWO-HANDED HADOUKEN / FIREBALL THROW / EX SUPER (H / T)
      const isSuper = animType === 'super_beam';
      j.handPose = isFire ? 'flame' : 'open_palm';
      if (inStartup) {
        // Classic Street Fighter double-arm charge at rear hip!
        j.pelvisX = -16;
        j.pelvisY = -92;
        j.spineAngle = -0.22;
        j.headTilt = 0.16;
        j.frontShoulder = -0.45;
        j.frontElbow = 1.35;
        j.backShoulder = -0.68;
        j.backElbow = 1.48;
        j.frontHip = 0.72;
        j.frontKnee = -1.05;
        j.backHip = -0.58;
        j.backKnee = -0.72;
        j.isChargingHadouken = true;
      } else if (inActive) {
        // BOTH ARMS THRUST STRAIGHT FORWARD TOGETHER!
        j.pelvisX = isSuper ? 32 : 24;
        j.pelvisY = -95;
        j.spineAngle = isSuper ? 0.42 : 0.34;
        j.headTilt = -0.22;
        j.frontShoulder = 1.58;
        j.frontElbow = 0.04;
        j.backShoulder = 1.44;
        j.backElbow = 0.06;
        j.frontHip = 0.82;
        j.frontKnee = -0.96;
        j.backHip = -0.68;
        j.backKnee = -0.22;
        j.extendedLimb = 'hadouken_hands';
        j.strikeIntensity = 1;
      } else {
        j.pelvisX = 12;
        j.spineAngle = 0.2;
        j.frontShoulder = 1.25;
        j.frontElbow = 0.45;
        j.backShoulder = 1.1;
        j.backElbow = 0.55;
      }
    } else if (animType === 'uppercut') {
      // RISING SHORYUKEN DRAGON UPPERCUT (R)
      if (inStartup) {
        j.pelvisY = -74;
        j.spineAngle = 0.28;
        j.frontShoulder = 0.25;
        j.frontElbow = 1.95;
        j.frontHip = 0.95;
        j.frontKnee = -1.48;
        j.backHip = -0.45;
        j.backKnee = -1.2;
      } else if (inActive) {
        j.pelvisX = 14;
        j.pelvisY = -124;
        j.spineAngle = -0.1;
        j.headTilt = -0.18;
        // Lead arm punches STRAIGHT UP!
        j.frontShoulder = 2.94;
        j.frontElbow = 0.06;
        j.backShoulder = -0.58;
        j.backElbow = 1.45;
        // Lead knee drives high in classic Shoryuken form!
        j.frontHip = 1.45;
        j.frontKnee = -1.62;
        j.backHip = -0.18;
        j.backKnee = -0.14;
        j.extendedLimb = 'uppercut_arm';
        j.strikeIntensity = 1;
      } else {
        j.frontShoulder = 1.95;
        j.frontElbow = 0.85;
      }
    } else if (animType === 'headbutt') {
      // RAMMING HEADBUTT CHARGE (R on Riyad / Hamada)
      if (inStartup) {
        j.pelvisX = -16;
        j.spineAngle = -0.36;
        j.headTilt = -0.32;
        j.frontShoulder = -0.78;
        j.frontElbow = 0.85;
        j.backShoulder = -0.95;
        j.backElbow = 0.72;
      } else if (inActive) {
        j.pelvisX = 34;
        j.pelvisY = -96;
        j.spineAngle = 0.74; // violent forward torso & skull ram!
        j.headTilt = 0.54;
        j.frontShoulder = -0.92;
        j.frontElbow = 0.42;
        j.backShoulder = -1.05;
        j.backElbow = 0.35;
        j.frontHip = 0.78;
        j.frontKnee = -0.92;
        j.backHip = -0.72;
        j.backKnee = -0.24;
        j.extendedLimb = 'headbutt';
        j.strikeIntensity = 1;
      } else {
        j.spineAngle = 0.32;
        j.headTilt = 0.16;
      }
    } else {
      // DOUBLE PALM / TELEPORT MULTI-STRIKE (Simo / Jaouhara / Malak)
      j.handPose = 'open_palm';
      if (inStartup) {
        j.pelvisX = -10;
        j.spineAngle = -0.16;
        j.frontShoulder = 0.15;
        j.frontElbow = 1.95;
        j.backShoulder = 0.1;
        j.backElbow = 1.95;
      } else if (inActive) {
        const secondBeat = activeRatio > 0.48;
        j.pelvisX = 28;
        j.pelvisY = -100;
        j.spineAngle = 0.3;
        j.frontShoulder = secondBeat ? 1.62 : 1.15;
        j.frontElbow = secondBeat ? 0.05 : 1.1;
        j.backShoulder = secondBeat ? 0.95 : 1.56;
        j.backElbow = secondBeat ? 1.15 : 0.06;
        j.frontHip = 0.74;
        j.frontKnee = -0.82;
        j.backHip = -0.62;
        j.backKnee = -0.26;
        j.extendedLimb = 'double_palms';
        j.strikeIntensity = 1;
      } else {
        j.pelvisX = 10;
        j.frontShoulder = 1.0;
        j.backShoulder = 0.85;
      }
    }
  }

  // 1b. Dynamic eye/head tracking toward opponent height (look up when rival jumps, look down when above rival)
  if (
    opponent &&
    f.state !== 'knockdown' &&
    f.state !== 'ko' &&
    f.state !== 'hitstun' &&
    f.state !== 'victory'
  ) {
    const dy = opponent.y - f.y;
    const dx = Math.max(40, Math.abs(opponent.x - f.x));
    const rawLookPitch = Math.atan2(dy, dx) * 0.62;
    const clampedPitch = Math.max(-0.4, Math.min(0.32, rawLookPitch));
    j.headTilt = Math.max(-0.56, Math.min(0.46, j.headTilt + clampedPitch));
  }

  // 2. Signature 3-Second Status Visual Deformations on the Real Skeleton!
  applyStatusToJoints(j, f.statusEffect, timeSec);

  return j;
}

function applyStatusToJoints(
  j: RigJointAngles,
  status: StatusEffectType | null,
  t: number
): void {
  if (!status) return;
  if (status === 'phoenix_burn') {
    // Blazing golden phoenix flame stagger with sizzling heat flinch
    const shiv = Math.sin(t * 28) * 1.6;
    j.pelvisX += shiv;
    j.spineAngle += 0.14;
    j.headTilt -= 0.1;
    j.frontShoulder += 0.18;
    j.backShoulder -= 0.22;
  } else if (status === 'burned') {
    // RIYAD FIRE BOY BURN: Quick scorching flinch with waving arms against the heat!
    const flicker = Math.sin(t * 22) * 0.06;
    j.spineAngle += 0.1 + flicker;
    j.headTilt -= 0.12;
    j.frontShoulder += 0.14 + Math.sin(t * 18) * 0.08;
    j.backShoulder -= 0.14 - Math.sin(t * 18) * 0.08;
  } else if (status === 'dizzy') {
    const wob = Math.sin(t * 7.5);
    j.spineAngle += wob * 0.24;
    j.headTilt = 0.34 + wob * 0.28;
    j.pelvisY += 8;
    j.frontShoulder = 0.22 + wob * 0.25;
    j.frontElbow = 0.75;
    j.backShoulder = -0.25 - wob * 0.25;
    j.backElbow = 0.75;
  } else if (status === 'haunted') {
    // Zero-gravity ghost float off the floor!
    j.pelvisY = -146 + Math.sin(t * 5.2) * 14;
    j.spineAngle = -0.14 + Math.sin(t * 3.8) * 0.08;
    j.frontHip = 0.28 + Math.sin(t * 4.5) * 0.16;
    j.frontKnee = -0.55;
    j.backHip = -0.18 - Math.sin(t * 4.5) * 0.16;
    j.backKnee = -0.62;
    j.frontShoulder = 1.25 + Math.sin(t * 6) * 0.2;
    j.frontElbow = 0.65;
    j.backShoulder = 0.95 - Math.sin(t * 6) * 0.2;
    j.backElbow = 0.65;
  } else if (status === 'webbed') {
    // Both arms bound tight across chest by black silk!
    j.frontShoulder = 0.24;
    j.frontElbow = 2.15;
    j.backShoulder = 0.18;
    j.backElbow = 2.18;
    j.frontHip = 0.12;
    j.backHip = -0.12;
  } else if (status === 'shocked') {
    // High-voltage electric spasmodic jolt!
    const z = Math.sin(t * 54);
    j.pelvisX += z * 4;
    j.spineAngle += z * 0.16;
    j.headTilt -= z * 0.26;
    j.frontShoulder += z * 0.34;
    j.backShoulder -= z * 0.34;
    j.frontElbow = 0.6 + Math.abs(z) * 0.7;
    j.backElbow = 0.6 + Math.abs(z) * 0.7;
  } else if (status === 'inked') {
    // Head shaking wildly trying to wipe ink off eyes!
    j.headTilt = Math.sin(t * 16) * 0.38;
  } else if (status === 'crushed') {
    // Weighed down low under Badr's crushing volcanic gravity!
    j.pelvisY += 18;
    j.spineAngle += 0.28;
    j.headTilt += 0.18;
    j.frontHip += 0.22;
    j.frontKnee -= 0.42;
    j.backKnee -= 0.35;
  } else if (status === 'telekinesis') {
    // Suspended helplessly mid-air in Rania's neon-purple psychic grip!
    j.pelvisY = -164 + Math.sin(t * 6.5) * 14;
    j.spineAngle = -0.22 + Math.sin(t * 5) * 0.1;
    j.headTilt = -0.18;
    j.frontHip = 0.48 + Math.sin(t * 7) * 0.18;
    j.frontKnee = -0.78;
    j.backHip = -0.26 - Math.sin(t * 7) * 0.18;
    j.backKnee = -0.68;
    j.frontShoulder = 1.65 + Math.sin(t * 8) * 0.22;
    j.frontElbow = 0.52;
    j.backShoulder = 1.25 - Math.sin(t * 8) * 0.22;
    j.backElbow = 0.55;
  } else if (status === 'dazzled') {
    // Shielding eyes from Zineb's blinding golden light!
    j.headTilt = -0.24 + Math.sin(t * 10) * 0.12;
    j.frontShoulder = 1.35;
    j.frontElbow = 1.88;
  } else if (status === 'analyzed') {
    // Subtle holographic target lock jitter
    j.pelvisX += Math.sin(t * 36) * 1.4;
  }
}

/**
 * Exponentially interpolates every joint angle toward the target pose at 60Hz+
 * so transitions between idle, walk, punch, kick, hadouken, jump, and hitstun are silky smooth.
 */
export function lerpJointAngles(
  current: RigJointAngles,
  target: RigJointAngles,
  dt: number,
  isAttackActive: boolean,
  isFrozen: boolean
): RigJointAngles {
  if (isFrozen) {
    // Freeze limbs solidly in place (only allow tiny ice shiver)
    return {
      ...current,
      pelvisX: target.pelvisX,
      extendedLimb: 'none',
      strikeIntensity: 0,
      isChargingHadouken: false,
    };
  }

  const speed = isAttackActive ? 34 : 18;
  const alpha = 1 - Math.exp(-speed * Math.min(0.05, Math.max(0.001, dt)));
  const mix = (a: number, b: number) => a + (b - a) * alpha;

  return {
    pelvisX: mix(current.pelvisX, target.pelvisX),
    pelvisY: mix(current.pelvisY, target.pelvisY),
    rootRot: mix(current.rootRot, target.rootRot),
    spineAngle: mix(current.spineAngle, target.spineAngle),
    headTilt: mix(current.headTilt, target.headTilt),
    backShoulder: mix(current.backShoulder, target.backShoulder),
    backElbow: mix(current.backElbow, target.backElbow),
    frontShoulder: mix(current.frontShoulder, target.frontShoulder),
    frontElbow: mix(current.frontElbow, target.frontElbow),
    backHip: mix(current.backHip, target.backHip),
    backKnee: mix(current.backKnee, target.backKnee),
    frontHip: mix(current.frontHip, target.frontHip),
    frontKnee: mix(current.frontKnee, target.frontKnee),
    bellyInflate: mix(current.bellyInflate, target.bellyInflate),
    handPose: target.handPose,
    extendedLimb: target.extendedLimb,
    strikeIntensity: target.strikeIntensity,
    isChargingHadouken: target.isChargingHadouken,
  };
}

/**
 * Forward Kinematics (FK): converts joint angles into exact 2D coordinates of all 14 joints
 * in local fighter space (facing +X, floor at y = 0).
 */
export function solveSkeletonPoints(
  j: RigJointAngles,
  metrics: FighterRigMetrics
): SkeletonPoints {
  const s = metrics.scale;
  const pelvis: Vec2 = { x: j.pelvisX * s, y: j.pelvisY * s };

  // Spine extends UPWARD from pelvis: angle 0 = (0, -1), +angle leans toward +X
  const spineWorldAngle = j.spineAngle;
  const chest: Vec2 = {
    x: pelvis.x + Math.sin(spineWorldAngle) * metrics.torsoLen * s,
    y: pelvis.y - Math.cos(spineWorldAngle) * metrics.torsoLen * s,
  };

  const neck: Vec2 = {
    x: chest.x + Math.sin(spineWorldAngle) * metrics.neckLen * s,
    y: chest.y - Math.cos(spineWorldAngle) * metrics.neckLen * s,
  };

  const headWorldAngle = spineWorldAngle + j.headTilt;
  const head: Vec2 = {
    x: neck.x + Math.sin(headWorldAngle) * (metrics.headRadius * 0.72) * s,
    y: neck.y - Math.cos(headWorldAngle) * (metrics.headRadius * 0.72) * s,
  };

  // Shoulders offset perpendicular to spine (widen slightly when inflated!)
  const perpX = Math.cos(spineWorldAngle);
  const perpY = Math.sin(spineWorldAngle);
  const shSpread = 13 * s * (1 + (j.bellyInflate - 1) * 0.45);
  const backShoulder: Vec2 = {
    x: chest.x - perpX * shSpread,
    y: chest.y - perpY * shSpread + 5 * s,
  };
  const frontShoulder: Vec2 = {
    x: chest.x + perpX * shSpread,
    y: chest.y + perpY * shSpread + 5 * s,
  };

  // Arm FK: angle 0 = straight DOWN (0, +1), +PI/2 = straight FORWARD (+1, 0), +PI = straight UP (0, -1)
  const solveLimb = (
    root: Vec2,
    upperAngle: number,
    bendAngle: number,
    len1: number,
    len2: number
  ): { mid: Vec2; tip: Vec2; a1: number; a2: number } => {
    const mid: Vec2 = {
      x: root.x + Math.sin(upperAngle) * len1 * s,
      y: root.y + Math.cos(upperAngle) * len1 * s,
    };
    const a2 = upperAngle + bendAngle;
    const tip: Vec2 = {
      x: mid.x + Math.sin(a2) * len2 * s,
      y: mid.y + Math.cos(a2) * len2 * s,
    };
    return { mid, tip, a1: upperAngle, a2 };
  };

  const backArm = solveLimb(
    backShoulder,
    j.backShoulder + spineWorldAngle * 0.3,
    j.backElbow,
    metrics.upperArmLen,
    metrics.forearmLen
  );
  const frontArm = solveLimb(
    frontShoulder,
    j.frontShoulder + spineWorldAngle * 0.3,
    j.frontElbow,
    metrics.upperArmLen,
    metrics.forearmLen
  );

  // Hips offset horizontally from pelvis
  const hipSpread = 11 * s * (1 + (j.bellyInflate - 1) * 0.35);
  const backHip: Vec2 = { x: pelvis.x - hipSpread, y: pelvis.y + 4 * s };
  const frontHip: Vec2 = { x: pelvis.x + hipSpread, y: pelvis.y + 4 * s };

  const backLeg = solveLimb(backHip, j.backHip, j.backKnee, metrics.thighLen, metrics.shinLen);
  const frontLeg = solveLimb(frontHip, j.frontHip, j.frontKnee, metrics.thighLen, metrics.shinLen);

  return {
    scale: s,
    pelvis,
    chest,
    neck,
    head,
    backShoulder,
    backElbow: backArm.mid,
    backHand: backArm.tip,
    frontShoulder,
    frontElbow: frontArm.mid,
    frontHand: frontArm.tip,
    backHip,
    backKnee: backLeg.mid,
    backFoot: backLeg.tip,
    frontHip,
    frontKnee: frontLeg.mid,
    frontFoot: frontLeg.tip,
    spineWorldAngle,
    headWorldAngle,
    backUpperArmAngle: backArm.a1,
    backForearmAngle: backArm.a2,
    frontUpperArmAngle: frontArm.a1,
    frontForearmAngle: frontArm.a2,
    backThighAngle: backLeg.a1,
    backShinAngle: backLeg.a2,
    frontThighAngle: frontLeg.a1,
    frontShinAngle: frontLeg.a2,
  };
}

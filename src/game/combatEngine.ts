import { FIGHTERS, getFighter } from './fighters';
import {
  ArenaOrbRuntime,
  ArenaOrbType,
  CombatSnapshot,
  DifficultyLevel,
  ElementType,
  FighterDef,
  FighterRuntime,
  FloatingCallout,
  InputFrame,
  MoveKind,
  OnlineCombatSyncState,
  OnlineFighterSync,
  ProjectileRuntime,
  RankingEntry,
  RankingSortKey,
  StatusEffectType,
  SuperCutIn,
  TournamentEntryRecord,
  TournamentMatch,
  TrainingDummyMode,
} from './types';

export const STATUS_META: Record<
  StatusEffectType,
  { labelEn: string; labelAr: string; color: string; bgColor: string }
> = {
  phoenix_burn: { labelEn: 'PHOENIX BURN!', labelAr: '🔥 لهب العنقاء!', color: '#FBBF24', bgColor: '#7C2D12' },
  burned: { labelEn: 'ON FIRE!', labelAr: '🔥 محترق بالنار!', color: '#EF4444', bgColor: '#7F1D1D' },
  soaked: { labelEn: 'WATERLOGGED!', labelAr: '💧 دوامة ماء!', color: '#22D3EE', bgColor: '#164E63' },
  inked: { labelEn: 'INK BLIND!', labelAr: '🖋️ أعمى بالحبر!', color: '#F59E0B', bgColor: '#18181B' },
  haunted: { labelEn: 'HAUNTED FLOAT!', labelAr: '👻 مسكون!', color: '#2DD4BF', bgColor: '#134E4A' },
  webbed: { labelEn: 'BLACK SILK!', labelAr: '🕸️ خيط أسود!', color: '#E4E4E7', bgColor: '#09090B' },
  shocked: { labelEn: 'ELECTRIFIED!', labelAr: '⚡ مصعوق!', color: '#38BDF8', bgColor: '#0C4A6E' },
  dizzy: { labelEn: 'IRON CAP DIZZY!', labelAr: '🧢 دايخ!', color: '#FDE047', bgColor: '#713F12' },
  crushed: { labelEn: 'CRUSHED!', labelAr: '🪨 مسحوق!', color: '#FCA5A5', bgColor: '#7F1D1D' },
  dazzled: { labelEn: 'DAZZLED!', labelAr: '✨ مبهر بالنور!', color: '#FEF08A', bgColor: '#713F12' },
  analyzed: { labelEn: 'ANALYZED +20%!', labelAr: '🌐 تم التحليل!', color: '#7DD3FC', bgColor: '#082F49' },
  telekinesis: { labelEn: 'PSYCHIC LIFT!', labelAr: '🔮 رفع ذهني!', color: '#E9D5FF', bgColor: '#3B0764' },
};

export function getEffectiveMoveSpeed(baseSpeed: number, status: StatusEffectType | null): number {
  switch (status) {
    case 'phoenix_burn':
      return baseSpeed * 0.74;
    case 'webbed':
      return baseSpeed * 0.45;
    case 'burned':
      return baseSpeed * 0.72;
    case 'crushed':
      return baseSpeed * 0.6;
    case 'dizzy':
      return baseSpeed * 0.62;
    case 'telekinesis':
      return baseSpeed * 0.68;
    case 'soaked':
      return baseSpeed * 0.62;
    case 'dazzled':
      return baseSpeed * 0.66;
    case 'inked':
      return baseSpeed * 0.68;
    case 'haunted':
      return baseSpeed * 0.74;
    case 'shocked':
      return baseSpeed * 0.72;
    case 'analyzed':
      return baseSpeed * 0.78;
    default:
      return baseSpeed;
  }
}

export function getEffectiveJumpForce(baseJump: number, status: StatusEffectType | null): number {
  switch (status) {
    case 'webbed':
      return baseJump * 0.45;
    case 'phoenix_burn':
      return baseJump * 0.8;
    case 'burned':
      return baseJump * 0.82;
    case 'crushed':
      return baseJump * 0.45;
    case 'dizzy':
    case 'dazzled':
      return baseJump * 0.7;
    case 'soaked':
    case 'analyzed':
      return baseJump * 0.76;
    default:
      return baseJump;
  }
}

export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 720;
export const FLOOR_Y = 612;
export const STAGE_LEFT = 86;
export const STAGE_RIGHT = ARENA_WIDTH - 86;
export const GRAVITY = 2250;
export const ROUND_TIME_SECONDS = 99;

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  glow: string;
  shape: 'circle' | 'shard' | 'ring' | 'ink' | 'spark';
  gravity: number;
}

export interface CombatEvents {
  onHit?: (weight: 'light' | 'heavy' | 'super' | 'block') => void;
  onSwing?: (weight: 'light' | 'heavy') => void;
  onPower?: (element: ElementType, isSuper: boolean, fighterId: string) => void;
  onPowerImpact?: (fighterId: string, element: ElementType, isSuper: boolean) => void;
  onClash?: () => void;
  onParry?: () => void;
  onOrbPickup?: (orbType: ArenaOrbType) => void;
  onDash?: () => void;
  onGong?: (kind: 'fight' | 'ko' | 'victory') => void;
}

export function createEmptyInput(): InputFrame {
  return {
    left: false,
    right: false,
    jump: false,
    crouch: false,
    block: false,
    dash: false,
    light: false,
    heavy: false,
    special1: false,
    special2: false,
    ultimate: false,
    customCombo: false,
  };
}

export function computeComboDamage(baseDamage: number, comboIndex: number, isBlocked: boolean): number {
  const scaling = Math.max(0.45, 1 - Math.max(0, comboIndex - 1) * 0.11);
  const raw = Math.round(baseDamage * scaling);
  if (isBlocked) {
    return Math.max(4, Math.round(raw * 0.18));
  }
  return Math.max(10, raw);
}

export function calculateEloDelta(playerElo: number, opponentElo: number, won: boolean): number {
  const k = 32;
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  return Math.round(k * ((won ? 1 : 0) - expected));
}

export const RANK_TIER_THRESHOLDS: Array<{
  tier: RankingEntry['rankTier'];
  minElo: number;
}> = [
  { tier: 'Bronze', minElo: 0 },
  { tier: 'Silver', minElo: 1150 },
  { tier: 'Gold', minElo: 1350 },
  { tier: 'Platinum', minElo: 1600 },
  { tier: 'Diamond', minElo: 1850 },
  { tier: 'Atlas Legend', minElo: 2100 },
];

export function getRankTier(elo: number): RankingEntry['rankTier'] {
  if (elo >= 2100) return 'Atlas Legend';
  if (elo >= 1850) return 'Diamond';
  if (elo >= 1600) return 'Platinum';
  if (elo >= 1350) return 'Gold';
  if (elo >= 1150) return 'Silver';
  return 'Bronze';
}

export function computeWinRate(wins: number, losses: number): number {
  const safeWins = Math.max(0, wins);
  const safeLosses = Math.max(0, losses);
  const total = safeWins + safeLosses;
  if (total <= 0) return 0;
  return Math.round((safeWins / total) * 100);
}

export function computeWinLossDiff(wins: number, losses: number): number {
  return Math.round(wins) - Math.round(losses);
}

export function sortRankings(
  entries: RankingEntry[],
  sortBy: RankingSortKey
): RankingEntry[] {
  return [...entries].sort((a, b) => {
    const aDiff = computeWinLossDiff(a.wins, a.losses);
    const bDiff = computeWinLossDiff(b.wins, b.losses);
    const aRate = computeWinRate(a.wins, a.losses);
    const bRate = computeWinRate(b.wins, b.losses);
    const aTotal = a.wins + a.losses;
    const bTotal = b.wins + b.losses;

    if (sortBy === 'wl') {
      return (
        bDiff - aDiff ||
        b.wins - a.wins ||
        a.losses - b.losses ||
        b.elo - a.elo ||
        a.id.localeCompare(b.id)
      );
    }
    if (sortBy === 'winRate') {
      return (
        bRate - aRate ||
        bDiff - aDiff ||
        bTotal - aTotal ||
        b.elo - a.elo ||
        a.id.localeCompare(b.id)
      );
    }
    if (sortBy === 'titles') {
      return (
        b.tournamentTitles - a.tournamentTitles ||
        bDiff - aDiff ||
        b.elo - a.elo ||
        a.id.localeCompare(b.id)
      );
    }
    // 'elo'
    return (
      b.elo - a.elo ||
      bDiff - aDiff ||
      b.wins - a.wins ||
      a.id.localeCompare(b.id)
    );
  });
}

export function evaluateCustomCombo(
  fighter: FighterDef,
  sequence: MoveKind[]
): { totalDamage: number; totalExCost: number; totalExGain: number; duration: number; rating: string } {
  let totalDamage = 0;
  let totalExCost = 0;
  let totalExGain = 0;
  let duration = 0;
  sequence.forEach((moveId, idx) => {
    const m = fighter.moves[moveId];
    if (!m) return;
    totalDamage += computeComboDamage(m.damage, idx + 1, false);
    totalExCost += m.exCost;
    totalExGain += m.exGain;
    duration += m.startup + m.active + m.recovery * 0.55;
  });
  const rating =
    totalDamage >= 420 ? 'S+ LEGENDARY' : totalDamage >= 310 ? 'S MASTER' : totalDamage >= 200 ? 'A PRO' : 'B SOLID';
  return {
    totalDamage,
    totalExCost,
    totalExGain,
    duration: Number(duration.toFixed(2)),
    rating,
  };
}

export function computeMatchGrade(params: {
  won: boolean;
  roundsWon: number;
  roundsLost: number;
  maxCombo: number;
  parries: number;
  remainingHpRatio: number;
}): 'S+' | 'S' | 'A' | 'B' {
  if (!params.won) {
    return params.roundsWon > 0 && (params.maxCombo >= 4 || params.parries >= 2) ? 'A' : 'B';
  }
  let score = 50;
  if (params.roundsLost === 0) score += 22;
  score += Math.min(20, params.maxCombo * 4);
  score += Math.min(18, params.parries * 6);
  score += Math.round(Math.max(0, Math.min(1, params.remainingHpRatio)) * 18);
  if (score >= 95) return 'S+';
  if (score >= 80) return 'S';
  if (score >= 64) return 'A';
  return 'B';
}

export function createFighterRuntime(slot: 1 | 2, fighterId: string): FighterRuntime {
  const def = getFighter(fighterId);
  return {
    slot,
    fighterId: def.id,
    x: slot === 1 ? 330 : ARENA_WIDTH - 330,
    y: FLOOR_Y,
    vx: 0,
    vy: 0,
    facing: slot === 1 ? 1 : -1,
    hp: def.maxHp,
    maxHp: def.maxHp,
    trailHp: def.maxHp,
    ex: 30,
    state: 'idle',
    stateTimer: 0,
    walkPhase: 0,
    activeMove: null,
    moveTimer: 0,
    moveHitConnected: false,
    moveProjectileSpawned: false,
    hitFlashTimer: 0,
    invulnTimer: 0,
    blockStunTimer: 0,
    comboCount: 0,
    comboDamage: 0,
    comboResetTimer: 0,
    scaleX: 1,
    scaleY: 1,
    isGrounded: true,
    dashCooldown: 0,
    aiDecisionTimer: 0.18,
    comboQueue: [],
    comboQueueTimer: 0,
    bufferedAction: null,
    bufferTimer: 0,
    statusEffect: null,
    statusTimer: 0,
    statusMaxDuration: 0,
    statusTickTimer: 0,
    blockHoldElapsed: 0,
    parryCount: 0,
    furyActive: false,
    furyTriggered: false,
    orbBoostTimer: 0,
    afterimages: [],
  };
}

export function createTournamentBracket(
  playerFighterId: string,
  playerName: string,
  onlineEntries?: TournamentEntryRecord[]
): TournamentMatch[] {
  const registeredRivals = (onlineEntries ?? []).filter(
    (entry) => entry.displayName && entry.displayName.toLowerCase() !== playerName.toLowerCase()
  );
  const pickedIds = new Set<string>([playerFighterId]);
  const pool: Array<{ fighterId: string; name: string; isPlayer: boolean }> = [
    { fighterId: playerFighterId, name: playerName, isPlayer: true },
  ];

  for (const entry of registeredRivals) {
    if (pool.length >= 8) break;
    const f = getFighter(entry.fighterId);
    pool.push({ fighterId: f.id, name: `${entry.displayName} · ${f.name}`, isPlayer: false });
    pickedIds.add(f.id);
  }

  for (const f of FIGHTERS) {
    if (pool.length >= 8) break;
    if (pickedIds.has(f.id)) continue;
    pool.push({ fighterId: f.id, name: `${f.name} · ${f.title}`, isPlayer: false });
    pickedIds.add(f.id);
  }

  // Fallback fill if roster ever has duplicate selections
  let fillIdx = 0;
  while (pool.length < 8) {
    const f = FIGHTERS[fillIdx % FIGHTERS.length];
    fillIdx += 1;
    pool.push({ fighterId: f.id, name: `${f.name} · ${f.title}`, isPlayer: false });
  }

  const qf: TournamentMatch[] = [0, 1, 2, 3].map((idx) => ({
    id: `qf-${idx}`,
    roundIndex: 0,
    matchIndex: idx,
    p1FighterId: pool[idx * 2].fighterId,
    p2FighterId: pool[idx * 2 + 1].fighterId,
    p1Name: pool[idx * 2].name,
    p2Name: pool[idx * 2 + 1].name,
    p1IsPlayer: pool[idx * 2].isPlayer,
    p2IsPlayer: pool[idx * 2 + 1].isPlayer,
    winnerFighterId: null,
    winnerName: null,
    completed: false,
  }));

  const sf: TournamentMatch[] = [0, 1].map((idx) => ({
    id: `sf-${idx}`,
    roundIndex: 1,
    matchIndex: idx,
    p1FighterId: null,
    p2FighterId: null,
    p1Name: 'TBD',
    p2Name: 'TBD',
    p1IsPlayer: false,
    p2IsPlayer: false,
    winnerFighterId: null,
    winnerName: null,
    completed: false,
  }));

  const gf: TournamentMatch = {
    id: 'gf-0',
    roundIndex: 2,
    matchIndex: 0,
    p1FighterId: null,
    p2FighterId: null,
    p1Name: 'TBD',
    p2Name: 'TBD',
    p1IsPlayer: false,
    p2IsPlayer: false,
    winnerFighterId: null,
    winnerName: null,
    completed: false,
  };

  return [...qf, ...sf, gf];
}

export function advanceTournamentBracket(
  bracket: TournamentMatch[],
  matchId: string,
  winnerSlot: 1 | 2
): TournamentMatch[] {
  const next = bracket.map((m) => ({ ...m }));
  const target = next.find((m) => m.id === matchId);
  if (!target || target.completed) return next;

  const winnerFighterId = winnerSlot === 1 ? target.p1FighterId : target.p2FighterId;
  const winnerName = winnerSlot === 1 ? target.p1Name : target.p2Name;
  const winnerIsPlayer = winnerSlot === 1 ? target.p1IsPlayer : target.p2IsPlayer;

  target.winnerFighterId = winnerFighterId;
  target.winnerName = winnerName;
  target.completed = true;

  // Simulate any remaining AI-only matches in the same round
  for (const m of next) {
    if (m.roundIndex === target.roundIndex && !m.completed && !m.p1IsPlayer && !m.p2IsPlayer && m.p1FighterId && m.p2FighterId) {
      const f1 = getFighter(m.p1FighterId);
      const f2 = getFighter(m.p2FighterId);
      const s1 = f1.stats.power + f1.stats.speed + f1.stats.magic;
      const s2 = f2.stats.power + f2.stats.speed + f2.stats.magic;
      const pickFirst = s1 >= s2;
      m.winnerFighterId = pickFirst ? m.p1FighterId : m.p2FighterId;
      m.winnerName = pickFirst ? m.p1Name : m.p2Name;
      m.completed = true;
    }
  }

  // Propagate winners to next round
  const propagate = (fromRound: 0 | 1, toRound: 1 | 2) => {
    const sources = next.filter((m) => m.roundIndex === fromRound);
    const dests = next.filter((m) => m.roundIndex === toRound);
    sources.forEach((src) => {
      if (!src.completed || !src.winnerFighterId) return;
      const destIdx = Math.floor(src.matchIndex / 2);
      const isTop = src.matchIndex % 2 === 0;
      const dest = dests[destIdx];
      if (!dest) return;
      const srcWinnerIsPlayer =
        src.winnerFighterId === src.p1FighterId ? src.p1IsPlayer : src.p2IsPlayer;
      if (isTop) {
        dest.p1FighterId = src.winnerFighterId;
        dest.p1Name = src.winnerName ?? 'Fighter';
        dest.p1IsPlayer = srcWinnerIsPlayer;
      } else {
        dest.p2FighterId = src.winnerFighterId;
        dest.p2Name = src.winnerName ?? 'Fighter';
        dest.p2IsPlayer = srcWinnerIsPlayer;
      }
    });
  };

  propagate(0, 1);
  propagate(1, 2);

  // Also ensure winnerIsPlayer is kept when target directly propagated
  void winnerIsPlayer;
  return next;
}

export class CombatSimulation {
  public p1: FighterRuntime;
  public p2: FighterRuntime;
  public projectiles: ProjectileRuntime[] = [];
  public arenaOrbs: ArenaOrbRuntime[] = [];
  public callouts: FloatingCallout[] = [];
  public particles: Particle[];
  private particleCursor = 0;
  private nextId = 1;

  public timer = ROUND_TIME_SECONDS;
  public round = 1;
  public maxRounds = 3;
  public p1RoundsWon = 0;
  public p2RoundsWon = 0;
  public phase: 'intro' | 'fight' | 'ko' | 'match_over' = 'intro';
  public phaseTimer = 1.25;
  public bannerText = 'ROUND 1';
  public winnerSlot: 1 | 2 | 0 = 0;

  public hitstopTimer = 0;
  public shakeTrauma = 0;
  public superCutIn: SuperCutIn | null = null;
  public isTraining = false;
  public enableArenaOrbs = false;
  private orbSpawnTimer = 8.0;
  private orbCycleIndex = 0;
  public trainingInfiniteEx = true;
  public firstAttackAwarded = false;
  private trainingHealIdleTimer = 0;
  private trainingDummyJumpTimer = 0.8;
  public difficulty: DifficultyLevel = 'fighter';
  public p1CustomCombo: MoveKind[];
  public p2CustomCombo: MoveKind[];
  private events: CombatEvents;

  constructor(options: {
    p1FighterId: string;
    p2FighterId: string;
    maxRounds?: number;
    isTraining?: boolean;
    enableArenaOrbs?: boolean;
    difficulty?: DifficultyLevel;
    p1CustomCombo?: MoveKind[];
    p2CustomCombo?: MoveKind[];
    events?: CombatEvents;
  }) {
    this.p1 = createFighterRuntime(1, options.p1FighterId);
    this.p2 = createFighterRuntime(2, options.p2FighterId);
    this.maxRounds = options.maxRounds ?? 3;
    this.isTraining = Boolean(options.isTraining);
    this.enableArenaOrbs = Boolean(options.enableArenaOrbs) && !this.isTraining;
    this.difficulty = options.difficulty ?? 'fighter';
    this.p1CustomCombo = options.p1CustomCombo ?? getFighter(options.p1FighterId).defaultCombo;
    this.p2CustomCombo = options.p2CustomCombo ?? getFighter(options.p2FighterId).defaultCombo;
    this.events = options.events ?? {};

    // Zero-GC fixed particle pool
    this.particles = Array.from({ length: 240 }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 4,
      life: 0,
      maxLife: 0.4,
      color: '#fff',
      glow: '#fff',
      shape: 'circle',
      gravity: 0,
    }));

    if (this.isTraining) {
      this.phase = 'fight';
      this.phaseTimer = 0;
      this.bannerText = '';
      this.p1.ex = 100;
    }
  }

  public spawnParticles(
    x: number,
    y: number,
    count: number,
    color: string,
    glow: string,
    speed: number,
    shape: Particle['shape'] = 'spark',
    gravity = 520
  ) {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 16;
      p.y = y + (Math.random() - 0.5) * 16;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd - 60;
      p.size = shape === 'ring' ? 14 + Math.random() * 16 : 3 + Math.random() * 6;
      p.life = 0.25 + Math.random() * 0.35;
      p.maxLife = p.life;
      p.color = color;
      p.glow = glow;
      p.shape = shape;
      p.gravity = shape === 'ring' ? 0 : gravity;
    }
  }

  public addCallout(x: number, y: number, text: string, color: string, scale = 1, subtext?: string) {
    this.callouts.push({
      id: this.nextId++,
      x,
      y,
      text,
      subtext,
      color,
      life: 0.9,
      maxLife: 0.9,
      scale,
    });
    if (this.callouts.length > 14) {
      this.callouts.shift();
    }
  }

  public resetRound(nextRoundNumber: number) {
    const f1 = this.p1.fighterId;
    const f2 = this.p2.fighterId;
    const p1Parries = this.p1.parryCount;
    const p2Parries = this.p2.parryCount;
    this.p1 = createFighterRuntime(1, f1);
    this.p2 = createFighterRuntime(2, f2);
    this.p1.parryCount = p1Parries;
    this.p2.parryCount = p2Parries;
    this.projectiles = [];
    this.arenaOrbs = [];
    this.orbSpawnTimer = 8.0;
    this.callouts = [];
    this.round = nextRoundNumber;
    this.timer = ROUND_TIME_SECONDS;
    this.phase = 'intro';
    this.phaseTimer = 1.25;
    this.bannerText = `ROUND ${nextRoundNumber}`;
    this.superCutIn = null;
    this.firstAttackAwarded = false;
  }

  public resetTrainingPositions() {
    const f1 = this.p1.fighterId;
    const f2 = this.p2.fighterId;
    this.p1 = createFighterRuntime(1, f1);
    this.p2 = createFighterRuntime(2, f2);
    this.p1.x = 430;
    this.p2.x = ARENA_WIDTH - 430;
    this.p1.ex = this.trainingInfiniteEx ? 100 : 30;
    this.p2.ex = 30;
    this.projectiles = [];
    this.arenaOrbs = [];
    this.callouts = [];
    this.superCutIn = null;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.firstAttackAwarded = false;
    this.trainingHealIdleTimer = 0;
    this.phase = 'fight';
    this.bannerText = '';
  }

  public computeTrainingDummyInput(dummyMode: TrainingDummyMode, dt: number): InputFrame {
    if (dummyMode === 'stand') {
      return createEmptyInput();
    }
    if (dummyMode === 'block') {
      return { ...createEmptyInput(), block: true };
    }
    if (dummyMode === 'jump') {
      this.trainingDummyJumpTimer -= dt;
      const inp = createEmptyInput();
      if (this.trainingDummyJumpTimer <= 0 && this.p2.isGrounded && this.p2.statusEffect !== 'webbed') {
        inp.jump = true;
        this.trainingDummyJumpTimer = 1.25;
      }
      return inp;
    }
    return this.computeAiInput(this.p2, this.p1, dt);
  }

  public computeAiInput(ai: FighterRuntime, target: FighterRuntime, dt: number): InputFrame {
    const input = createEmptyInput();
    if (this.phase !== 'fight') return input;

    ai.aiDecisionTimer -= dt;
    const def = getFighter(ai.fighterId);
    const dx = target.x - ai.x;
    const dist = Math.abs(dx);

    // Distinct Easy / Medium / Hard challenge profiles (fair reaction & special pacing)
    const profile =
      this.difficulty === 'champion'
        ? { aggro: 0.9, blockChance: 0.64, projReact: 0.74, decisionRate: 0.14, comboChance: 0.36, superChance: 0.72, antiAir: 0.55 }
        : this.difficulty === 'fighter'
          ? { aggro: 0.6, blockChance: 0.38, projReact: 0.48, decisionRate: 0.29, comboChance: 0.2, superChance: 0.45, antiAir: 0.28 }
          : { aggro: 0.28, blockChance: 0.15, projReact: 0.2, decisionRate: 0.62, comboChance: 0.05, superChance: 0.14, antiAir: 0.08 };

    const sp2Cost = def.moves.special2.exCost;

    // React to incoming projectiles (Hard jumps/blocks or clashes back with own Hadouken!)
    const threatProj = this.projectiles.find(
      (pr) => pr.ownerSlot !== ai.slot && Math.abs(pr.x - ai.x) < 250
    );
    if (threatProj && Math.random() < profile.projReact) {
      const r = Math.random();
      if (this.difficulty === 'champion' && r < 0.26 && ai.isGrounded) {
        input.special1 = true; // Counter-fire Hadouken to trigger a Power Clash!
      } else if (r < 0.72) {
        input.block = true;
      } else if (ai.isGrounded) {
        input.jump = true;
      }
      return input;
    }

    // Hard/Medium reactive anti-air when opponent jumps overhead
    if (!target.isGrounded && dist < 190 && ai.isGrounded && Math.random() < profile.antiAir * dt * 10) {
      if (ai.ex >= sp2Cost && Math.random() < 0.55) input.special2 = true;
      else input.heavy = true;
      return input;
    }

    // Archetype spacing policies
    const desiredRange =
      def.archetype === 'zoner' || def.archetype === 'tactician'
        ? 340
        : def.archetype === 'grappler'
          ? 95
          : 125;

    if (dist > desiredRange + 45) {
      if (dx > 0) input.right = true;
      else input.left = true;
    } else if (def.archetype === 'zoner' && dist < 165 && this.difficulty !== 'rookie') {
      if (dx > 0) input.left = true;
      else input.right = true;
    }

    // Defensive block when opponent attacks close
    if (target.state === 'attack' && dist < 175 && Math.random() < profile.blockChance) {
      input.block = true;
      return input;
    }

    if (ai.aiDecisionTimer <= 0) {
      ai.aiDecisionTimer = profile.decisionRate;
      const targetAlreadyStatused = Boolean(target.statusEffect && target.statusTimer > 0.6);

      if (ai.ex >= 100 && dist < 460 && Math.random() < profile.superChance) {
        input.ultimate = true;
      } else if (dist < 135) {
        const roll = Math.random();
        if (roll < profile.comboChance) input.customCombo = true;
        else if (roll < 0.64) input.light = true;
        else if (roll < 0.88) input.heavy = true;
        else if (ai.ex >= sp2Cost && !targetAlreadyStatused && roll < 0.96) input.special2 = true;
      } else if (dist < 290) {
        const roll = Math.random();
        if (roll < 0.2 * profile.aggro && ai.ex >= sp2Cost && !targetAlreadyStatused) {
          input.special2 = true;
        } else if (roll < 0.44 * profile.aggro + 0.12 && !targetAlreadyStatused) {
          input.special1 = true;
        } else if (roll < 0.72 * profile.aggro) {
          input.dash = true;
        }
      } else if (!targetAlreadyStatused && Math.random() < 0.42 * profile.aggro) {
        input.special1 = true;
      }
    }

    return input;
  }

  public step(rawDt: number, p1Input: InputFrame, p2Input: InputFrame) {
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Always update camera trauma, particles, hit flash, callouts, and super cut-in
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.6);
    this.updateParticles(dt);
    this.updateCallouts(dt);

    if (this.superCutIn) {
      this.superCutIn.timer -= dt;
      if (this.superCutIn.timer <= 0) {
        this.superCutIn = null;
      } else {
        return; // Dramatic freeze frame during Ultimate Cut-In
      }
    }

    // Buffer early attack presses during hitstop so combo cancels feel effortless on touch & keyboard
    const bufferPress = (f: FighterRuntime, inp: InputFrame) => {
      if (inp.ultimate) {
        f.bufferedAction = 'ultimate';
        f.bufferTimer = 0.2;
      } else if (inp.customCombo) {
        f.bufferedAction = 'customCombo';
        f.bufferTimer = 0.2;
      } else if (inp.special2) {
        f.bufferedAction = 'special2';
        f.bufferTimer = 0.18;
      } else if (inp.special1) {
        f.bufferedAction = 'special1';
        f.bufferTimer = 0.18;
      } else if (inp.heavy) {
        f.bufferedAction = 'heavy';
        f.bufferTimer = 0.16;
      }
    };
    if (this.hitstopTimer > 0) {
      bufferPress(this.p1, p1Input);
      bufferPress(this.p2, p2Input);
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    // Trailing HP bar smooth catchup
    [this.p1, this.p2].forEach((f) => {
      if (f.trailHp > f.hp) {
        f.trailHp = Math.max(f.hp, f.trailHp - dt * 280);
      } else {
        f.trailHp = f.hp;
      }
      f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
      f.invulnTimer = Math.max(0, f.invulnTimer - dt);
      f.dashCooldown = Math.max(0, f.dashCooldown - dt);
      f.orbBoostTimer = Math.max(0, f.orbBoostTimer - dt);
      if (f.hp > 0 && f.hp <= f.maxHp * 0.3 && !f.furyTriggered) {
        f.furyTriggered = true;
        f.furyActive = true;
        f.ex = Math.min(100, f.ex + 28);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.36);
        this.spawnParticles(f.x, f.y - 96, 22, '#F97316', '#FDE047', 340, 'spark', -90);
        this.spawnParticles(f.x, f.y - 96, 3, '#F97316', '#EF4444', 105, 'ring', 0);
        this.addCallout(f.x, f.y - 216, 'ATLAS FURY!', '#F97316', 1.24);
      } else if (f.furyActive && f.hp > f.maxHp * 0.36) {
        f.furyActive = false;
      }
      if ((f.furyActive || f.orbBoostTimer > 0) && Math.random() < 0.22) {
        this.spawnParticles(f.x + (Math.random() - 0.5) * 44, f.y - 12, 1, '#F97316', '#FDE047', 95, 'spark', -160);
      }
      if (f.comboResetTimer > 0) {
        f.comboResetTimer -= dt;
        if (f.comboResetTimer <= 0) {
          f.comboCount = 0;
          f.comboDamage = 0;
        }
      }
      // Update signature status effects (1s Hadouken / 4s Special) & periodic ticks
      if (f.statusEffect && f.statusTimer > 0) {
        f.statusTimer = Math.max(0, f.statusTimer - dt);
        f.statusTickTimer -= dt;
        if (f.statusEffect === 'shocked' && f.statusTickTimer <= 0) {
          f.statusTickTimer = 0.75;
          f.hp = Math.max(1, f.hp - 9);
          f.hitFlashTimer = 0.08;
          this.spawnParticles(f.x, f.y - 110, 8, '#00D4FF', '#38BDF8', 260, 'spark', 40);
        } else if (f.statusEffect === 'soaked' && f.statusTickTimer <= 0) {
          f.statusTickTimer = 0.8;
          f.hp = Math.max(1, f.hp - 6);
          this.spawnParticles(f.x, f.y - 90, 6, '#22D3EE', '#06B6D4', 180, 'circle', 280);
        } else if (f.statusEffect === 'phoenix_burn' && f.statusTickTimer <= 0) {
          f.statusTickTimer = 0.6;
          f.hp = Math.max(1, f.hp - 8);
          f.hitFlashTimer = 0.06;
          this.spawnParticles(f.x, f.y - 108, 7, '#FBBF24', '#EA580C', 175, 'spark', -90);
        } else if (f.statusEffect === 'burned' && f.statusTickTimer <= 0) {
          f.statusTickTimer = 0.58;
          f.hp = Math.max(1, f.hp - 7);
          f.hitFlashTimer = 0.06;
          this.spawnParticles(f.x, f.y - 105, 6, '#EF4444', '#FACC15', 165, 'spark', -100);
          if (Math.random() < 0.35) {
            this.spawnParticles(f.x, f.y - 102, 2, '#38BDF8', '#FACC15', 110, 'spark', -120);
          }
        } else if (f.statusEffect === 'crushed' && f.statusTickTimer <= 0) {
          f.statusTickTimer = 0.65;
          f.hp = Math.max(1, f.hp - 5);
          this.spawnParticles(f.x, f.y - 50, 5, '#EF4444', '#F97316', 140, 'shard', 460);
        } else if (f.statusEffect === 'dazzled' && f.statusTickTimer <= 0) {
          f.statusTickTimer = 0.4;
          this.spawnParticles(f.x, f.y - 145, 5, '#FEF08A', '#FACC15', 130, 'spark', 20);
        } else if (f.statusEffect === 'analyzed' && f.statusTickTimer <= 0) {
          f.statusTickTimer = 0.5;
          this.spawnParticles(f.x, f.y - 125, 4, '#38BDF8', '#0EA5E9', 100, 'ring', 0);
        } else if (f.statusEffect === 'haunted') {
          // Gentle haunted zero-gravity hover (keeps fighter able to guard/dash out!)
          const targetHoverY = FLOOR_Y - 38 + Math.sin(f.statusTimer * 5) * 11;
          f.y += (targetHoverY - f.y) * Math.min(1, dt * 6);
          f.vy = 0;
          f.isGrounded = false;
        } else if (f.statusEffect === 'telekinesis') {
          // Fair psychic levitation lift (keeps fighter able to guard/dash out!)
          const targetHoverY = FLOOR_Y - 46 + Math.sin(f.statusTimer * 6.5) * 11;
          f.y += (targetHoverY - f.y) * Math.min(1, dt * 6.5);
          f.vy = 0;
          f.isGrounded = false;
          if (f.statusTickTimer <= 0) {
            f.statusTickTimer = 0.45;
            this.spawnParticles(f.x, f.y - 95, 5, '#C084FC', '#9333EA', 140, 'ring', 0);
          }
        }
        if (f.statusTimer <= 0) {
          if (f.statusEffect === 'phoenix_burn') {
            this.spawnParticles(f.x, f.y - 110, 14, '#FBBF24', '#EA580C', 240, 'spark', -120);
          }
          f.statusEffect = null;
          f.statusMaxDuration = 0;
        }
      }
      // Decay squash & stretch back to 1
      f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 14);
      f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 14);
      // Fade dash afterimages
      for (let i = f.afterimages.length - 1; i >= 0; i--) {
        f.afterimages[i].alpha -= dt * 3.4;
        if (f.afterimages[i].alpha <= 0) f.afterimages.splice(i, 1);
      }
    });

    // Phase management
    if (this.phase === 'intro') {
      this.phaseTimer -= dt;
      if (this.phaseTimer < 0.45) {
        this.bannerText = 'FIGHT!';
      }
      if (this.phaseTimer <= 0) {
        this.phase = 'fight';
        this.bannerText = '';
        this.events.onGong?.('fight');
      }
      return;
    }

    if (this.phase === 'ko') {
      this.phaseTimer -= dt;
      // Dramatic Street Fighter cinematic slow-motion finish during KO!
      const slowDt = dt * (this.phaseTimer > 1.0 ? 0.24 : 0.38);
      this.updatePhysicsOnly(this.p1, slowDt);
      this.updatePhysicsOnly(this.p2, slowDt);
      if (this.phaseTimer <= 0) {
        const needed = Math.ceil(this.maxRounds / 2);
        if (this.p1RoundsWon >= needed || this.p2RoundsWon >= needed) {
          this.phase = 'match_over';
          this.winnerSlot = this.p1RoundsWon >= needed ? 1 : 2;
          this.bannerText = this.winnerSlot === 1 ? 'PLAYER 1 WINS!' : 'PLAYER 2 WINS!';
          this.events.onGong?.('victory');
        } else {
          this.resetRound(this.round + 1);
        }
      }
      return;
    }

    if (this.phase === 'match_over') {
      return;
    }

    // Active fighting phase
    if (!this.isTraining) {
      this.timer = Math.max(0, this.timer - dt);
      if (this.timer <= 0) {
        this.resolveRoundWinner(this.p1.hp >= this.p2.hp ? 1 : 2, 'TIME UP!');
        return;
      }
    } else {
      // Training Dojo: wait ~1.3s after combo ends before auto-healing so combo damage stays readable
      const dummyRecovering =
        this.p2.state === 'hitstun' ||
        this.p2.state === 'knockdown' ||
        this.p2.statusEffect !== null ||
        this.p1.comboCount > 0;
      if (dummyRecovering) {
        this.trainingHealIdleTimer = 0;
      } else {
        this.trainingHealIdleTimer += dt;
        if (this.trainingHealIdleTimer >= 1.3 && this.p2.hp < this.p2.maxHp) {
          this.p2.hp = Math.min(this.p2.maxHp, this.p2.hp + dt * 420);
        }
      }
      if (this.p1.state === 'idle' && this.p1.hp < this.p1.maxHp) {
        this.p1.hp = Math.min(this.p1.maxHp, this.p1.hp + dt * 360);
      }
      if (this.trainingInfiniteEx) {
        this.p1.ex = Math.min(100, this.p1.ex + dt * 120);
      } else {
        this.p1.ex = Math.min(100, this.p1.ex + dt * 14);
      }
    }

    // Update facing direction toward opponent whenever not mid-attack, dash, or knocked down
    if (this.p1.state !== 'attack' && this.p1.state !== 'dash' && this.p1.state !== 'knockdown' && this.p1.state !== 'ko') {
      this.p1.facing = this.p2.x >= this.p1.x ? 1 : -1;
    }
    if (this.p2.state !== 'attack' && this.p2.state !== 'dash' && this.p2.state !== 'knockdown' && this.p2.state !== 'ko') {
      this.p2.facing = this.p1.x >= this.p2.x ? 1 : -1;
    }

    this.updateFighter(this.p1, this.p2, p1Input, dt);
    this.updateFighter(this.p2, this.p1, p2Input, dt);

    // Body pushbox separation so fighters don't overlap identically
    const minDist = 66;
    const dx = this.p2.x - this.p1.x;
    if (Math.abs(dx) < minDist && Math.abs(this.p1.y - this.p2.y) < 110) {
      const push = (minDist - Math.abs(dx)) * 0.5;
      const dir = dx >= 0 ? 1 : -1;
      this.p1.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, this.p1.x - dir * push));
      this.p2.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, this.p2.x + dir * push));
    }

    this.updateProjectiles(dt);
    if (this.enableArenaOrbs && !this.isTraining) {
      this.updateArenaOrbs(dt);
    }

    // Check KO
    if (!this.isTraining) {
      if (this.p1.hp <= 0 || this.p2.hp <= 0) {
        const winner: 1 | 2 = this.p2.hp <= 0 ? 1 : 2;
        const winFighter = winner === 1 ? this.p1 : this.p2;
        const isPerfect = winFighter.hp >= winFighter.maxHp;
        const isComeback = winFighter.hp > 0 && winFighter.hp <= winFighter.maxHp * 0.25;
        const label = isPerfect ? 'PERFECT K.O.!' : isComeback ? 'COMEBACK K.O.!' : 'K.O.!';
        if (isPerfect) {
          this.addCallout(winFighter.x, winFighter.y - 230, 'PERFECT!', '#FACC15', 1.32);
        } else if (isComeback) {
          this.addCallout(winFighter.x, winFighter.y - 230, 'CLUTCH COMEBACK!', '#F97316', 1.28);
        }
        this.resolveRoundWinner(winner, label);
      }
    } else {
      if (this.p1.hp < 1) this.p1.hp = 1;
      if (this.p2.hp < 1) this.p2.hp = 1;
    }
  }

  private resolveRoundWinner(winner: 1 | 2, label: string) {
    this.phase = 'ko';
    this.phaseTimer = 1.85;
    this.bannerText = label;
    this.hitstopTimer = 0.16;
    this.shakeTrauma = 0.95;
    if (winner === 1) {
      this.p1RoundsWon += 1;
      this.p1.state = 'victory';
      this.p2.state = 'ko';
      this.p2.vx = -this.p2.facing * 320;
      this.p2.vy = -260;
    } else {
      this.p2RoundsWon += 1;
      this.p2.state = 'victory';
      this.p1.state = 'ko';
      this.p1.vx = -this.p1.facing * 320;
      this.p1.vy = -260;
    }
    this.events.onGong?.('ko');
  }

  private updatePhysicsOnly(f: FighterRuntime, dt: number) {
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    const gravMult =
      f.statusEffect === 'crushed'
        ? 1.48
        : f.statusEffect === 'haunted' || f.statusEffect === 'telekinesis'
          ? 0.22
          : 1;
    if (f.y < FLOOR_Y) {
      f.vy += GRAVITY * gravMult * dt;
      f.isGrounded = false;
    } else {
      f.y = FLOOR_Y;
      f.vy = 0;
      f.isGrounded = true;
      f.vx *= Math.pow(f.statusEffect === 'soaked' ? 0.22 : 0.06, dt);
    }
    f.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, f.x));
  }

  private startMove(f: FighterRuntime, opponent: FighterRuntime, moveId: MoveKind) {
    const def = getFighter(f.fighterId);
    const move = def.moves[moveId];
    if (!move) return false;
    if (f.ex < move.exCost) return false;

    if (Math.abs(opponent.x - f.x) > 2) {
      f.facing = opponent.x >= f.x ? 1 : -1;
    }
    f.ex = Math.max(0, f.ex - move.exCost);
    f.state = 'attack';
    f.activeMove = moveId;
    f.moveTimer = 0;
    f.moveHitConnected = false;
    f.moveProjectileSpawned = false;
    f.scaleX = 1.12;
    f.scaleY = 0.92;

    // Self-healing power (e.g. Zineb's Healing Power restores HP & cleanses debuffs on Special/Ultimate)
    if (move.healSelf && move.healSelf > 0) {
      const prevHp = f.hp;
      f.hp = Math.min(f.maxHp, f.hp + move.healSelf);
      const gained = Math.round(f.hp - prevHp);
      if (moveId === 'special2' || moveId === 'ultimate') {
        f.statusEffect = null;
        f.statusTimer = 0;
        f.statusMaxDuration = 0;
      }
      this.spawnParticles(f.x, f.y - 105, 18, '#FEF08A', '#FACC15', 220, 'ring', 0);
      this.addCallout(
        f.x,
        f.y - 210,
        gained > 0 ? `+${gained} HP` : 'HEAL AURA!',
        '#FACC15',
        1.05
      );
    }

    if (move.isSuper) {
      this.superCutIn = {
        active: true,
        timer: 0.72,
        duration: 0.72,
        slot: f.slot,
        fighterId: f.fighterId,
        moveName: move.name,
        color: def.palette.primary,
      };
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.65);
      this.spawnParticles(f.x, f.y - 95, 28, def.palette.primary, def.palette.glow, 420, 'shard', 80);
      this.events.onPower?.(def.element, true, f.fighterId);
    } else if (moveId === 'special1' || moveId === 'special2') {
      this.events.onPower?.(def.element, false, f.fighterId);
      // Upgraded dramatic power burst rings & sparks on cast!
      this.spawnParticles(
        f.x + f.facing * 30,
        f.y - 96,
        moveId === 'special2' ? 22 : 15,
        def.palette.primary,
        def.palette.glow,
        moveId === 'special2' ? 340 : 260,
        'spark',
        90
      );
      this.spawnParticles(
        f.x + f.facing * 24,
        f.y - 96,
        moveId === 'special2' ? 4 : 2,
        def.palette.primary,
        def.palette.glow,
        90,
        'ring',
        0
      );
      // Ground brace energy dust under lead/back boots like classic Street Fighter Hadouken!
      this.spawnParticles(f.x - f.facing * 22, FLOOR_Y - 4, 8, def.palette.secondary, def.palette.primary, 150, 'circle', 280);
      if (moveId === 'special2') {
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.24);
      }
    } else if (moveId === 'light' || moveId === 'heavy') {
      this.events.onSwing?.(moveId);
    }

    if (move.isTeleport) {
      f.afterimages.push({ x: f.x, y: f.y, facing: f.facing, alpha: 0.78, color: def.palette.primary });
      this.spawnParticles(f.x, f.y - 80, 18, def.palette.primary, def.palette.glow, 260, 'ring', 0);
      this.spawnParticles(f.x, f.y - 80, 14, def.palette.secondary, def.palette.primary, 240, 'spark', 0);
      if (f.fighterId === 'riyad') {
        this.addCallout(f.x, f.y - 165, 'TELEPORT!', def.palette.accent, 0.9);
      }
      const behindX = opponent.x - opponent.facing * 138;
      f.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, behindX));
      f.facing = opponent.x >= f.x ? 1 : -1;
      // Flip defender reflexively so teleport strikes are readable and blockable!
      opponent.facing = f.x >= opponent.x ? 1 : -1;
      this.spawnParticles(f.x, f.y - 80, 10, def.palette.primary, def.palette.glow, 220, 'ring', 0);
      this.spawnParticles(f.x, f.y - 80, 18, def.palette.primary, def.palette.glow, 280, 'spark', 0);
    } else if (move.isDashStrike) {
      f.vx = f.facing * 720;
    } else if (move.isAntiAir && f.isGrounded) {
      f.vy = -560;
      f.vx = f.facing * 190;
      f.isGrounded = false;
    }

    return true;
  }

  private updateFighter(f: FighterRuntime, opponent: FighterRuntime, input: InputFrame, dt: number) {
    const def = getFighter(f.fighterId);

    // Hitstun or knockdown recovery
    if (f.state === 'hitstun' || f.state === 'knockdown') {
      f.stateTimer -= dt;
      this.updatePhysicsOnly(f, dt);
      if (f.stateTimer <= 0 && f.isGrounded) {
        f.state = 'idle';
        f.invulnTimer = 0.16;
      }
      return;
    }

    if (f.blockStunTimer > 0) {
      f.blockStunTimer -= dt;
      this.updatePhysicsOnly(f, dt);
      if (f.blockStunTimer <= 0) f.state = 'idle';
      return;
    }

    // Active custom combo queue continuation
    if (f.comboQueue.length > 0 && f.state !== 'attack') {
      f.comboQueueTimer -= dt;
      if (f.comboQueueTimer <= 0) {
        const nextMove = f.comboQueue.shift()!;
        if (this.startMove(f, opponent, nextMove)) {
          f.comboQueueTimer = 0.04;
        }
      }
    }

    // Handle active attack phases (startup -> active -> recovery)
    if (f.state === 'attack' && f.activeMove) {
      const move = def.moves[f.activeMove];
      f.moveTimer += dt;

      if (move.isDashStrike && f.moveTimer < move.startup + move.active) {
        if (Math.random() < 0.65) {
          f.afterimages.push({ x: f.x, y: f.y, facing: f.facing, alpha: 0.55, color: def.palette.primary });
        }
      }

      // Spawn projectile on active start
      if (move.isProjectile && !f.moveProjectileSpawned && f.moveTimer >= move.startup) {
        f.moveProjectileSpawned = true;
        const projRadius =
          def.element === 'fire' ? (move.isSuper ? 78 : 20) : move.isSuper ? 54 : 28;
        this.projectiles.push({
          id: this.nextId++,
          ownerSlot: f.slot,
          fighterId: f.fighterId,
          element: def.element,
          x: f.x + f.facing * (move.isSuper && def.element === 'fire' ? 88 : 64),
          y: f.y - 96,
          vx: f.facing * (move.projectileSpeed ?? 760),
          vy: 0,
          radius: projRadius,
          damage: move.damage,
          knockbackX: move.knockbackX,
          knockbackY: move.knockbackY,
          exGain: move.exGain,
          hitstop: move.hitstop,
          inflictsStatus: move.inflictsStatus,
          statusDuration: move.statusDuration,
          life: move.isSuper ? 1.8 : 1.35,
          maxLife: move.isSuper ? 1.8 : 1.35,
          color: def.palette.primary,
          glow: def.palette.glow,
          isSuper: Boolean(move.isSuper),
          piercing: Boolean(move.isSuper),
          hitDone: false,
        });
      }

      // Melee hitbox check during active frames
      if (
        !move.isProjectile &&
        !f.moveHitConnected &&
        f.moveTimer >= move.startup &&
        f.moveTimer <= move.startup + move.active
      ) {
        const strikeCenterX = f.x + f.facing * (move.range * 0.62);
        const strikeCenterY = f.y - 88;
        const distX = Math.abs(strikeCenterX - opponent.x);
        const distY = Math.abs(strikeCenterY - (opponent.y - 86));
        if (distX <= move.range * 0.68 && distY <= 112) {
          f.moveHitConnected = true;
          const isSpecialMove =
            f.activeMove === 'special1' ||
            f.activeMove === 'special2' ||
            f.activeMove === 'ultimate';
          this.applyHit(
            f,
            opponent,
            move.damage,
            move.knockbackX,
            move.knockbackY,
            move.exGain,
            move.hitstop,
            Boolean(move.isSuper),
            move.inflictsStatus,
            move.statusDuration,
            isSpecialMove
          );
        }
      }

      // Decay & capture 160-200ms combo input buffer during attacks for effortless chaining
      if ((f.bufferTimer ?? 0) > 0) {
        f.bufferTimer = Math.max(0, (f.bufferTimer ?? 0) - dt);
        if (f.bufferTimer === 0) f.bufferedAction = null;
      }
      if (input.ultimate) {
        f.bufferedAction = 'ultimate';
        f.bufferTimer = 0.2;
      } else if (input.customCombo) {
        f.bufferedAction = 'customCombo';
        f.bufferTimer = 0.2;
      } else if (input.special2) {
        f.bufferedAction = 'special2';
        f.bufferTimer = 0.18;
      } else if (input.special1) {
        f.bufferedAction = 'special1';
        f.bufferTimer = 0.18;
      } else if (input.heavy) {
        f.bufferedAction = 'heavy';
        f.bufferTimer = 0.16;
      }

      // Allow cancel into next combo queue step right after hit connects
      if (f.moveHitConnected && f.comboQueue.length > 0 && f.moveTimer >= move.startup + move.active * 0.5) {
        const nextMove = f.comboQueue.shift()!;
        if (this.startMove(f, opponent, nextMove)) {
          f.bufferedAction = null;
          f.bufferTimer = 0;
          this.spawnParticles(f.x + f.facing * 24, f.y - 98, 12, def.palette.primary, '#FEF08A', 260, 'spark', 40);
          return;
        }
      }

      // Smooth HIT-CANCEL (supports buffered inputs!): light -> heavy -> special1 -> special2 -> ultimate
      if (f.moveHitConnected && f.moveTimer >= move.startup + move.active * 0.32) {
        const currentMove = f.activeMove;
        const buf = f.bufferedAction;
        const wantUltimate = input.ultimate || buf === 'ultimate';
        const wantCustom = input.customCombo || buf === 'customCombo';
        const wantSpecial2 = input.special2 || buf === 'special2';
        const wantSpecial1 = input.special1 || buf === 'special1';
        const wantHeavy = input.heavy || buf === 'heavy';

        const canCancelToPower =
          currentMove === 'light' || currentMove === 'heavy';
        const canSuperCancel =
          canCancelToPower || currentMove === 'special1' || currentMove === 'special2';
        const canPowerChain =
          currentMove === 'special1';

        if (canSuperCancel && wantUltimate && f.ex >= 100) {
          if (this.startMove(f, opponent, 'ultimate')) {
            f.bufferedAction = null;
            f.bufferTimer = 0;
            this.addCallout(f.x, f.y - 196, 'SUPER CANCEL!', '#FACC15', 1.2);
            this.spawnParticles(f.x, f.y - 96, 18, '#FACC15', def.palette.glow, 340, 'ring', 0);
            return;
          }
        }
        if (canCancelToPower && wantCustom) {
          const customSeq = f.slot === 1 ? this.p1CustomCombo : this.p2CustomCombo;
          if (customSeq.length > 0) {
            f.comboQueue = [...customSeq];
            const first = f.comboQueue.shift()!;
            if (this.startMove(f, opponent, first)) {
              f.bufferedAction = null;
              f.bufferTimer = 0;
              this.addCallout(f.x, f.y - 184, 'CHAIN COMBO!', def.palette.primary, 1.04);
              this.spawnParticles(f.x, f.y - 96, 12, def.palette.primary, '#FEF08A', 270, 'ring', 0);
              return;
            }
          }
        }
        if ((canCancelToPower || canPowerChain) && wantSpecial2 && f.ex >= def.moves.special2.exCost) {
          if (this.startMove(f, opponent, 'special2')) {
            f.bufferedAction = null;
            f.bufferTimer = 0;
            this.addCallout(
              f.x,
              f.y - 184,
              canPowerChain ? 'POWER CHAIN!' : 'POWER CANCEL!',
              def.palette.primary,
              1.08
            );
            this.spawnParticles(f.x, f.y - 96, 14, def.palette.primary, '#FEF08A', 280, 'ring', 0);
            return;
          }
        }
        if (canCancelToPower && wantSpecial1) {
          if (this.startMove(f, opponent, 'special1')) {
            f.bufferedAction = null;
            f.bufferTimer = 0;
            this.addCallout(f.x, f.y - 184, 'POWER CANCEL!', def.palette.primary, 1.02);
            this.spawnParticles(f.x, f.y - 96, 10, def.palette.primary, def.palette.glow, 240, 'ring', 0);
            return;
          }
        }
        if (currentMove === 'light' && wantHeavy) {
          if (this.startMove(f, opponent, 'heavy')) {
            f.bufferedAction = null;
            f.bufferTimer = 0;
            this.addCallout(f.x, f.y - 172, 'CHAIN!', '#38BDF8', 0.9);
            return;
          }
        }
      }

      this.updatePhysicsOnly(f, dt);

      if (f.moveTimer >= move.startup + move.active + move.recovery) {
        f.state = 'idle';
        f.activeMove = null;
        f.moveTimer = 0;
      }
      return;
    }

    // Handle active dash
    if (f.state === 'dash') {
      f.stateTimer -= dt;
      if (Math.random() < 0.7) {
        f.afterimages.push({ x: f.x, y: f.y, facing: f.facing, alpha: 0.5, color: def.palette.primary });
      }
      this.updatePhysicsOnly(f, dt);
      if (f.stateTimer <= 0) {
        f.state = 'idle';
        f.vx *= 0.35;
      }
      return;
    }

    // Trigger attacks (priority: Ultimate -> Custom Combo -> Special2 -> Special1 -> Heavy -> Light)
    if (input.ultimate && f.ex >= 100) {
      this.startMove(f, opponent, 'ultimate');
      return;
    }
    if (input.customCombo) {
      const customSeq = f.slot === 1 ? this.p1CustomCombo : this.p2CustomCombo;
      if (customSeq.length > 0) {
        f.comboQueue = [...customSeq];
        const first = f.comboQueue.shift()!;
        if (this.startMove(f, opponent, first)) {
          this.addCallout(f.x, f.y - 170, 'COMBO!', def.palette.primary, 0.9);
          return;
        }
      }
    }
    if (input.special2 && f.ex >= def.moves.special2.exCost) {
      this.startMove(f, opponent, 'special2');
      return;
    }
    if (input.special1) {
      this.startMove(f, opponent, 'special1');
      return;
    }
    if (input.heavy) {
      this.startMove(f, opponent, 'heavy');
      return;
    }
    if (input.light) {
      this.startMove(f, opponent, 'light');
      return;
    }

    // Dash (disabled when webbed or crushed — allowed during haunted/telekinesis to escape!)
    const canDash =
      f.statusEffect !== 'webbed' &&
      f.statusEffect !== 'crushed';
    if (input.dash && f.dashCooldown <= 0 && canDash) {
      f.state = 'dash';
      f.stateTimer = 0.16;
      f.dashCooldown = 0.45;
      f.invulnTimer = f.fighterId === 'riyad' ? 0.18 : 0.14;
      const dashDir = input.left ? -1 : input.right ? 1 : f.facing;
      if (f.fighterId === 'riyad') {
        // Riyad signature Psychic Blink Teleportation dash
        f.afterimages.push({ x: f.x, y: f.y, facing: f.facing, alpha: 0.78, color: def.palette.primary });
        this.spawnParticles(f.x, f.y - 76, 8, def.palette.primary, def.palette.glow, 200, 'ring', 0);
        this.spawnParticles(f.x, f.y - 76, 12, def.palette.secondary, def.palette.primary, 240, 'spark', 0);
        const blinkDist = 200;
        const targetX = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, f.x + dashDir * blinkDist));
        // Add a midpoint ghost echo so the blink reads unmistakably across the arena
        f.afterimages.push({
          x: (f.x + targetX) * 0.5,
          y: f.y,
          facing: dashDir,
          alpha: 0.48,
          color: def.palette.accent,
        });
        f.x = targetX;
        f.facing = opponent.x >= f.x ? 1 : -1;
        f.vx = dashDir * 240;
        f.scaleX = 0.86;
        f.scaleY = 1.18;
        this.spawnParticles(f.x, f.y - 76, 8, def.palette.primary, def.palette.glow, 210, 'ring', 0);
        this.spawnParticles(f.x, f.y - 76, 14, def.palette.primary, def.palette.accent, 260, 'spark', 0);
        this.addCallout(f.x, f.y - 165, 'BLINK!', def.palette.accent, 0.7);
      } else {
        f.vx = dashDir * 860;
        f.scaleX = 1.24;
        f.scaleY = 0.84;
        this.spawnParticles(f.x, f.y - 24, 10, def.palette.primary, def.palette.glow, 220, 'spark', 120);
      }
      this.events.onDash?.();
      return;
    }

    // Block (allowed while floating under haunted/telekinesis so rivals are never locked out of defending!)
    const holdingBack = (f.facing === 1 && input.left) || (f.facing === -1 && input.right);
    const opponentThreat =
      opponent.state === 'attack' ||
      this.projectiles.some((pr) => pr.ownerSlot !== f.slot && Math.abs(pr.x - f.x) < 260);
    const canGuardState = f.isGrounded || f.statusEffect === 'haunted' || f.statusEffect === 'telekinesis';
    if ((input.block || (holdingBack && opponentThreat)) && canGuardState && f.statusEffect !== 'dizzy') {
      if (f.state !== 'block') {
        f.blockHoldElapsed = 0;
      } else {
        f.blockHoldElapsed += dt;
      }
      f.state = 'block';
      f.vx *= 0.6;
      this.updatePhysicsOnly(f, dt);
      return;
    }
    f.blockHoldElapsed = 0;

    // Jump (modified by status effect — e.g. inflated taco makes jump super heavy/short, webbed prevents jump!)
    const effectiveJump = getEffectiveJumpForce(def.jumpForce, f.statusEffect);
    if (input.jump && f.isGrounded && effectiveJump < 0) {
      f.vy = effectiveJump;
      f.isGrounded = false;
      f.state = 'jump';
      f.scaleX = 0.84;
      f.scaleY = 1.18;
      this.spawnParticles(f.x, FLOOR_Y, 6, '#E2E8F0', '#94A3B8', 130, 'circle', 320);
    }

    // Horizontal movement & crouch (modified by active signature status effect + Flame Orb boost!)
    const effectiveSpeed = getEffectiveMoveSpeed(def.moveSpeed, f.statusEffect) * (f.orbBoostTimer > 0 ? 1.35 : 1);
    if (input.crouch && f.isGrounded) {
      f.state = 'crouch';
      f.vx = 0;
    } else if (input.left && !input.right) {
      f.vx = -effectiveSpeed;
      if (f.isGrounded) f.state = 'walk';
      f.walkPhase += Math.abs(f.vx) * dt * 0.028;
    } else if (input.right && !input.left) {
      f.vx = effectiveSpeed;
      if (f.isGrounded) f.state = 'walk';
      f.walkPhase += Math.abs(f.vx) * dt * 0.028;
    } else {
      f.vx *= Math.pow(0.01, dt);
      if (f.isGrounded) f.state = 'idle';
    }

    // Airborne fast-fall when holding down while mid-air
    if (
      !f.isGrounded &&
      input.crouch &&
      f.vy < 460 &&
      f.statusEffect !== 'haunted' &&
      f.statusEffect !== 'telekinesis'
    ) {
      f.vy = Math.min(820, Math.max(f.vy + 1400 * dt, 340));
    }

    const wasAir = !f.isGrounded;
    this.updatePhysicsOnly(f, dt);
    if (wasAir && f.isGrounded) {
      f.scaleX = 1.22;
      f.scaleY = 0.78;
      this.spawnParticles(f.x, FLOOR_Y, 7, '#CBD5E1', '#64748B', 140, 'circle', 380);
    }
  }

  private applyHit(
    attacker: FighterRuntime,
    defender: FighterRuntime,
    baseDamage: number,
    knockbackX: number,
    knockbackY: number,
    exGain: number,
    hitstop: number,
    isSuper: boolean,
    inflictsStatus?: StatusEffectType,
    statusDuration?: number,
    isSpecialHit = false
  ) {
    if (defender.invulnTimer > 0) return;

    const attackerDef = getFighter(attacker.fighterId);
    const defenderDef = getFighter(defender.fighterId);
    const isBlocked = defender.state === 'block';
    const hasArmor =
      defender.state === 'attack' &&
      defender.activeMove !== null &&
      Boolean(defenderDef.moves[defender.activeMove]?.hasArmor) &&
      !isSuper;

    const hitX = (attacker.x + defender.x) * 0.5;
    const hitY = defender.y - 94;

    if (isBlocked) {
      if (defender.blockHoldElapsed <= 0.18) {
        // SF3-style PERFECT PARRY: 0 chip damage, +22 EX, instant recovery, golden shockwave!
        defender.parryCount += 1;
        defender.ex = Math.min(100, defender.ex + 22);
        defender.blockStunTimer = 0.04;
        defender.hitFlashTimer = 0.1;
        if (Math.abs(attacker.x - defender.x) < 220) {
          attacker.vx = -attacker.facing * 240;
        }
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.09);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.34);
        this.spawnParticles(hitX, hitY, 20, '#FACC15', '#38BDF8', 420, 'spark', 60);
        this.spawnParticles(hitX, hitY, 3, '#38BDF8', '#FEF08A', 95, 'ring', 0);
        this.addCallout(defender.x, defender.y - 185, 'PARRY!', '#FACC15', 1.28);
        this.events.onParry?.();
        return;
      }
      const chip = computeComboDamage(baseDamage, 1, true);
      defender.hp = Math.max(1, defender.hp - chip);
      defender.blockStunTimer = 0.16;
      defender.vx = attacker.facing * knockbackX * 0.45;
      attacker.ex = Math.min(100, attacker.ex + exGain * 0.5);
      defender.ex = Math.min(100, defender.ex + 6);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.03);
      this.spawnParticles(hitX, hitY, 10, '#38BDF8', '#0EA5E9', 260, 'ring', 0);
      this.addCallout(defender.x, defender.y - 165, 'GUARD', '#38BDF8', 0.85);
      this.events.onHit?.('block');
      return;
    }

    // Detect Street Fighter Counter Hit when intercepting an opponent mid-attack!
    const isCounterHit = defender.state === 'attack' && !hasArmor;

    // Increment combo on attacker
    attacker.comboCount += 1;
    attacker.comboResetTimer = 1.65;
    const vulnBonus =
      defender.statusEffect === 'analyzed'
        ? 1.2
        : defender.statusEffect === 'dizzy' || defender.statusEffect === 'crushed'
          ? 1.18
          : 1;
    const counterMult = isCounterHit ? 1.15 : 1;
    const furyMult = attacker.furyActive ? 1.18 : 1;
    const orbMult = attacker.orbBoostTimer > 0 ? 1.25 : 1;
    const finalDamage = Math.round(
      computeComboDamage(baseDamage, attacker.comboCount, false) *
        vulnBonus *
        counterMult *
        furyMult *
        orbMult
    );
    attacker.comboDamage += finalDamage;

    defender.hp = Math.max(0, defender.hp - finalDamage);
    defender.hitFlashTimer = isCounterHit ? 0.12 : 0.08;
    attacker.ex = Math.min(100, attacker.ex + exGain);
    defender.ex = Math.min(100, defender.ex + Math.round(exGain * 0.65));

    if (!this.firstAttackAwarded && !this.isTraining) {
      this.firstAttackAwarded = true;
      attacker.ex = Math.min(100, attacker.ex + 8);
      this.addCallout(attacker.x, attacker.y - 220, 'FIRST ATTACK!', '#FACC15', 1.12);
    }

    if (isCounterHit) {
      this.addCallout(defender.x, defender.y - 208, 'COUNTER!', '#FF4D00', 1.25);
    }

    // Apply fighter's signature status effect on unblocked hit (dampen repeat re-application to prevent infinite stunlock)
    if (inflictsStatus && !hasArmor) {
      const dur = statusDuration ?? 3.0;
      const alreadySameActive = defender.statusEffect === inflictsStatus && defender.statusTimer > 0.2;
      if (alreadySameActive) {
        // Only grant a brief refresh instead of resetting to a full 4s lock!
        defender.statusTimer = Math.max(defender.statusTimer, Math.min(dur, 1.4));
      } else {
        defender.statusEffect = inflictsStatus;
        defender.statusTimer = dur;
        defender.statusMaxDuration = dur;
        defender.statusTickTimer = 0.45;
      }
      const meta = STATUS_META[inflictsStatus];
      this.addCallout(defender.x, defender.y - 238, meta.labelEn, meta.color, 1.08);
      this.spawnParticles(defender.x, defender.y - 110, 22, meta.color, attackerDef.palette.glow, 310, 'ring', 0);
    }

    if (!hasArmor) {
      defender.activeMove = null;
      defender.comboQueue = [];
      defender.state = Math.abs(knockbackY) > 280 ? 'knockdown' : 'hitstun';
      defender.stateTimer = isSuper ? 0.58 : Math.abs(knockbackY) > 280 ? 0.44 : 0.28;
      defender.vx = attacker.facing * knockbackX;
      defender.vy = knockbackY;
      if (defender.vy < -100) defender.isGrounded = false;
      defender.scaleX = 0.84;
      defender.scaleY = 1.16;
    } else {
      this.addCallout(defender.x, defender.y - 170, 'ARMOR!', '#F59E0B', 0.9);
    }

    this.hitstopTimer = Math.max(this.hitstopTimer, hitstop + (isCounterHit ? 0.025 : 0));
    this.shakeTrauma = Math.min(1, this.shakeTrauma + (isSuper ? 0.85 : isCounterHit || finalDamage > 95 ? 0.52 : 0.22));

    const particleCount = isSuper ? 34 : finalDamage > 95 ? 20 : 10;
    this.spawnParticles(
      hitX,
      hitY,
      particleCount,
      attackerDef.palette.primary,
      attackerDef.palette.glow,
      isSuper ? 560 : 340,
      attackerDef.element === 'ink' ? 'ink' : 'shard',
      380
    );

    const triggerBespokeImpact = isSpecialHit || Boolean(inflictsStatus) || isSuper;
    if (isSuper) {
      this.addCallout(hitX, hitY - 40, `SUPER! -${finalDamage}`, '#FACC15', 1.35);
      this.events.onPowerImpact?.(attacker.fighterId, attackerDef.element, true);
    } else if (triggerBespokeImpact) {
      this.addCallout(hitX, hitY - 30, `-${finalDamage}`, attackerDef.palette.primary, 1.1);
      this.events.onPowerImpact?.(attacker.fighterId, attackerDef.element, false);
    } else if (finalDamage >= 100) {
      this.addCallout(hitX, hitY - 30, `-${finalDamage}`, attackerDef.palette.primary, 1.1);
      this.events.onHit?.('heavy');
    } else {
      this.addCallout(hitX, hitY - 24, `-${finalDamage}`, '#FFFFFF', 0.88);
      this.events.onHit?.('light');
    }
  }

  private updateProjectiles(dt: number) {
    // 1. Advance projectiles & emit rich elemental trails
    for (let i = 0; i < this.projectiles.length; i++) {
      const pr = this.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;

      if (pr.element === 'fire') {
        // Rich red/yellow + subtle blue fire sparks trailing behind Fire Boy's fireballs!
        const trailX = pr.x - Math.sign(pr.vx || 1) * (pr.radius * 0.85);
        this.spawnParticles(trailX, pr.y + (Math.random() - 0.5) * pr.radius * 0.9, pr.isSuper ? 5 : 3, '#EF4444', '#FACC15', pr.isSuper ? 220 : 155, 'spark', -35);
        if (Math.random() < 0.75) {
          this.spawnParticles(trailX, pr.y + (Math.random() - 0.5) * pr.radius * 0.7, pr.isSuper ? 3 : 2, '#FACC15', '#F97316', 140, 'spark', -50);
        }
        if (Math.random() < 0.28) {
          this.spawnParticles(trailX, pr.y + (Math.random() - 0.5) * pr.radius * 0.4, 1, '#38BDF8', '#2563EB', 120, 'spark', -20);
        }
      } else if (Math.random() < 0.85) {
        this.spawnParticles(pr.x, pr.y, pr.isSuper ? 4 : 2, pr.color, pr.glow, 145, 'spark', 35);
      }
    }

    // 2. Mid-Air Projectile Power Clash! (Opposing Hadoukens / Powers collide with anime explosion)
    const destroyedIds = new Set<number>();
    for (let i = 0; i < this.projectiles.length; i++) {
      const a = this.projectiles[i];
      if (destroyedIds.has(a.id)) continue;
      for (let j = i + 1; j < this.projectiles.length; j++) {
        const b = this.projectiles[j];
        if (destroyedIds.has(b.id) || a.ownerSlot === b.ownerSlot) continue;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist <= a.radius + b.radius + 18) {
          const midX = (a.x + b.x) * 0.5;
          const midY = (a.y + b.y) * 0.5;
          if (a.isSuper && !b.isSuper) {
            destroyedIds.add(b.id);
          } else if (b.isSuper && !a.isSuper) {
            destroyedIds.add(a.id);
          } else {
            destroyedIds.add(a.id);
            destroyedIds.add(b.id);
          }
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.08);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.55);
          this.spawnParticles(midX, midY, 26, '#FACC15', '#FFFFFF', 480, 'spark', 60);
          this.spawnParticles(midX, midY, 5, '#FFFFFF', '#F59E0B', 110, 'ring', 0);
          this.addCallout(midX, midY - 42, 'CLASH!', '#FACC15', 1.32);
          this.events.onClash?.();
          if (destroyedIds.has(a.id)) break;
        }
      }
    }

    if (destroyedIds.size > 0) {
      this.projectiles = this.projectiles.filter((pr) => !destroyedIds.has(pr.id));
    }

    // 3. Fighter collision & bounds cleanup
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const target = pr.ownerSlot === 1 ? this.p2 : this.p1;
      const owner = pr.ownerSlot === 1 ? this.p1 : this.p2;
      const distX = Math.abs(pr.x - target.x);
      const distY = Math.abs(pr.y - (target.y - 86));

      if (!pr.hitDone && distX < pr.radius + 46 && distY < pr.radius + 78) {
        this.applyHit(
          owner,
          target,
          pr.damage,
          pr.knockbackX,
          pr.knockbackY,
          pr.exGain,
          pr.hitstop,
          pr.isSuper,
          pr.inflictsStatus,
          pr.statusDuration,
          true
        );
        if (!pr.piercing) {
          this.projectiles.splice(i, 1);
          continue;
        } else {
          pr.hitDone = true;
        }
      }

      if (pr.life <= 0 || pr.x < -80 || pr.x > ARENA_WIDTH + 80) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  public spawnArenaOrb(forcedType?: ArenaOrbType, xPos?: number) {
    const order: ArenaOrbType[] = ['atay_ex', 'argan_heal', 'atlas_fury'];
    const p1Low = this.p1.hp < this.p1.maxHp * 0.6;
    const p2Low = this.p2.hp < this.p2.maxHp * 0.6;
    let type: ArenaOrbType = forcedType ?? order[this.orbCycleIndex % order.length];
    if (!forcedType && (p1Low || p2Low) && this.orbCycleIndex % 2 === 1) {
      type = 'argan_heal';
    }
    this.orbCycleIndex += 1;
    const x = xPos ?? 480 + Math.random() * 320;
    const orb: ArenaOrbRuntime = {
      id: this.nextId++,
      type,
      x,
      y: FLOOR_Y - 78,
      radius: 26,
      life: 9.0,
      maxLife: 9.0,
      bobPhase: Math.random() * Math.PI * 2,
    };
    this.arenaOrbs.push(orb);
    const ringColor =
      type === 'argan_heal' ? '#34D399' : type === 'atlas_fury' ? '#F97316' : '#FACC15';
    this.spawnParticles(orb.x, orb.y, 12, ringColor, '#FFFFFF', 220, 'ring', 0);
  }

  private updateArenaOrbs(dt: number) {
    this.orbSpawnTimer -= dt;
    if (this.orbSpawnTimer <= 0 && this.arenaOrbs.length === 0) {
      this.spawnArenaOrb();
      this.orbSpawnTimer = 9.5;
    }

    for (let i = this.arenaOrbs.length - 1; i >= 0; i--) {
      const orb = this.arenaOrbs[i];
      orb.life -= dt;
      orb.bobPhase += dt * 4.2;

      const fighters = [this.p1, this.p2];
      let pickedBy: FighterRuntime | null = null;
      for (const f of fighters) {
        if (f.hp <= 0) continue;
        const distX = Math.abs(f.x - orb.x);
        const distY = Math.abs((f.y - 82) - orb.y);
        if (distX < 62 && distY < 96) {
          pickedBy = f;
          break;
        }
      }

      if (pickedBy) {
        if (orb.type === 'atay_ex') {
          pickedBy.ex = Math.min(100, pickedBy.ex + 32);
          this.spawnParticles(orb.x, orb.y, 18, '#FACC15', '#FEF08A', 280, 'spark', -40);
          this.addCallout(pickedBy.x, pickedBy.y - 190, 'ATAY +32 EX!', '#FACC15', 1.15);
        } else if (orb.type === 'argan_heal') {
          const prev = pickedBy.hp;
          pickedBy.hp = Math.min(pickedBy.maxHp, pickedBy.hp + 115);
          const gained = Math.round(pickedBy.hp - prev);
          this.spawnParticles(orb.x, orb.y, 18, '#34D399', '#A7F3D0', 260, 'ring', 0);
          this.addCallout(
            pickedBy.x,
            pickedBy.y - 190,
            gained > 0 ? `ARGAN +${gained} HP!` : 'ARGAN SHIELD!',
            '#34D399',
            1.15
          );
        } else {
          pickedBy.orbBoostTimer = 6.0;
          this.spawnParticles(orb.x, orb.y, 20, '#F97316', '#FDE047', 320, 'spark', -70);
          this.addCallout(pickedBy.x, pickedBy.y - 190, 'FLAME +25% DMG!', '#F97316', 1.18);
        }
        this.events.onOrbPickup?.(orb.type);
        this.arenaOrbs.splice(i, 1);
        continue;
      }

      if (orb.life <= 0) {
        this.arenaOrbs.splice(i, 1);
      }
    }
  }

  private updateParticles(dt: number) {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      if (p.shape === 'ring') {
        p.size += dt * 190;
      }
    }
  }

  private updateCallouts(dt: number) {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life -= dt;
      c.y -= dt * 52;
      if (c.life <= 0) this.callouts.splice(i, 1);
    }
  }

  public getSnapshot(): CombatSnapshot {
    return {
      p1Hp: Math.round(this.p1.hp),
      p1MaxHp: this.p1.maxHp,
      p1TrailHp: Math.round(this.p1.trailHp),
      p1Ex: Math.round(this.p1.ex),
      p1Combo: this.p1.comboCount,
      p1ComboDmg: Math.round(this.p1.comboDamage),
      p1Status: this.p1.statusEffect,
      p1StatusTimer: Number(this.p1.statusTimer.toFixed(1)),
      p1Fury: this.p1.furyActive || this.p1.orbBoostTimer > 0,
      p1Parries: this.p1.parryCount,
      p2Hp: Math.round(this.p2.hp),
      p2MaxHp: this.p2.maxHp,
      p2TrailHp: Math.round(this.p2.trailHp),
      p2Ex: Math.round(this.p2.ex),
      p2Combo: this.p2.comboCount,
      p2ComboDmg: Math.round(this.p2.comboDamage),
      p2Status: this.p2.statusEffect,
      p2StatusTimer: Number(this.p2.statusTimer.toFixed(1)),
      p2Fury: this.p2.furyActive || this.p2.orbBoostTimer > 0,
      p2Parries: this.p2.parryCount,
      timer: Math.ceil(this.timer),
      round: this.round,
      maxRounds: this.maxRounds,
      p1RoundsWon: this.p1RoundsWon,
      p2RoundsWon: this.p2RoundsWon,
      phase: this.phase,
      bannerText: this.bannerText,
      winnerSlot: this.winnerSlot,
      superCutIn: this.superCutIn ? { ...this.superCutIn } : null,
    };
  }

  private packFighterSync(f: FighterRuntime): OnlineFighterSync {
    return {
      x: Math.round(f.x * 10) / 10,
      y: Math.round(f.y * 10) / 10,
      vx: Math.round(f.vx * 10) / 10,
      vy: Math.round(f.vy * 10) / 10,
      facing: f.facing,
      hp: Math.round(f.hp * 10) / 10,
      trailHp: Math.round(f.trailHp * 10) / 10,
      ex: Math.round(f.ex * 10) / 10,
      state: f.state,
      stateTimer: Number(f.stateTimer.toFixed(3)),
      walkPhase: Number(f.walkPhase.toFixed(3)),
      activeMove: f.activeMove,
      moveTimer: Number(f.moveTimer.toFixed(3)),
      moveHitConnected: f.moveHitConnected,
      moveProjectileSpawned: f.moveProjectileSpawned,
      hitFlashTimer: Number(f.hitFlashTimer.toFixed(3)),
      invulnTimer: Number(f.invulnTimer.toFixed(3)),
      blockStunTimer: Number(f.blockStunTimer.toFixed(3)),
      comboCount: f.comboCount,
      comboDamage: Math.round(f.comboDamage),
      isGrounded: f.isGrounded,
      statusEffect: f.statusEffect,
      statusTimer: Number(f.statusTimer.toFixed(3)),
      statusMaxDuration: Number(f.statusMaxDuration.toFixed(3)),
    };
  }

  private applyFighterSync(f: FighterRuntime, s: OnlineFighterSync) {
    f.x = s.x;
    f.y = s.y;
    f.vx = s.vx;
    f.vy = s.vy;
    f.facing = s.facing;
    f.hp = s.hp;
    f.trailHp = s.trailHp;
    f.ex = s.ex;
    f.state = s.state;
    f.stateTimer = s.stateTimer;
    f.walkPhase = s.walkPhase;
    f.activeMove = s.activeMove;
    f.moveTimer = s.moveTimer;
    f.moveHitConnected = s.moveHitConnected;
    f.moveProjectileSpawned = s.moveProjectileSpawned;
    f.hitFlashTimer = s.hitFlashTimer;
    f.invulnTimer = s.invulnTimer;
    f.blockStunTimer = s.blockStunTimer;
    f.comboCount = s.comboCount;
    f.comboDamage = s.comboDamage;
    f.isGrounded = s.isGrounded;
    f.statusEffect = s.statusEffect;
    f.statusTimer = s.statusTimer;
    f.statusMaxDuration = s.statusMaxDuration;
  }

  public exportOnlineState(seq: number): OnlineCombatSyncState {
    return {
      seq,
      timer: Number(this.timer.toFixed(2)),
      round: this.round,
      p1RoundsWon: this.p1RoundsWon,
      p2RoundsWon: this.p2RoundsWon,
      phase: this.phase,
      phaseTimer: Number(this.phaseTimer.toFixed(3)),
      bannerText: this.bannerText,
      winnerSlot: this.winnerSlot,
      p1: this.packFighterSync(this.p1),
      p2: this.packFighterSync(this.p2),
      projectiles: this.projectiles.map((pr) => ({
        id: pr.id,
        ownerSlot: pr.ownerSlot,
        fighterId: pr.fighterId,
        element: pr.element,
        x: Math.round(pr.x * 10) / 10,
        y: Math.round(pr.y * 10) / 10,
        vx: pr.vx,
        vy: pr.vy,
        radius: pr.radius,
        color: pr.color,
        glow: pr.glow,
        isSuper: pr.isSuper,
        life: Number(pr.life.toFixed(3)),
        maxLife: pr.maxLife,
      })),
    };
  }

  public applyOnlineState(sync: OnlineCombatSyncState): void {
    this.timer = sync.timer;
    this.round = sync.round;
    this.p1RoundsWon = sync.p1RoundsWon;
    this.p2RoundsWon = sync.p2RoundsWon;
    this.phase = sync.phase;
    this.phaseTimer = sync.phaseTimer;
    this.bannerText = sync.bannerText;
    this.winnerSlot = sync.winnerSlot;
    this.applyFighterSync(this.p1, sync.p1);
    this.applyFighterSync(this.p2, sync.p2);
    this.projectiles = sync.projectiles.map((pr) => ({
      ...pr,
      damage: 0,
      knockbackX: 0,
      knockbackY: 0,
      exGain: 0,
      hitstop: 0,
      piercing: pr.isSuper,
      hitDone: false,
    }));
  }
}

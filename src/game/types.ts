export type Language = 'ar' | 'en' | 'fr';

export type GameMode =
  | 'arcade'
  | 'local2p'
  | 'online'
  | 'tournament'
  | 'training';

export type TrainingDummyMode = 'stand' | 'block' | 'jump' | 'cpu';

export type AppScreen =
  | 'title'
  | 'select'
  | 'fighting'
  | 'combo_studio'
  | 'online_lobby'
  | 'tournament'
  | 'leaderboard';

export type ElementType =
  | 'phoenix'
  | 'fire'
  | 'water'
  | 'ink'
  | 'ghost'
  | 'silk'
  | 'plasma'
  | 'seismic'
  | 'strength'
  | 'healing'
  | 'intel'
  | 'telekinesis';

export type FighterArchetype =
  | 'zoner'
  | 'rushdown'
  | 'shoto'
  | 'counter'
  | 'trickster'
  | 'assassin'
  | 'tactician'
  | 'grappler';

export type MoveKind =
  | 'light'
  | 'heavy'
  | 'special1'
  | 'special2'
  | 'ultimate';

export type StatusEffectType =
  | 'phoenix_burn'
  | 'burned'
  | 'soaked'
  | 'inked'
  | 'haunted'
  | 'webbed'
  | 'shocked'
  | 'dizzy'
  | 'crushed'
  | 'dazzled'
  | 'analyzed'
  | 'telekinesis';

export type MoveAnimType =
  | 'punch'
  | 'kick'
  | 'hadouken'
  | 'uppercut'
  | 'headbutt'
  | 'double_strike'
  | 'teleport_strike'
  | 'super_beam';

export interface MoveSpec {
  id: MoveKind;
  name: string;
  nameAr: string;
  damage: number;
  exGain: number;
  exCost: number;
  startup: number; // seconds
  active: number; // seconds
  recovery: number; // seconds
  range: number; // px
  knockbackX: number;
  knockbackY: number;
  hitstop: number; // seconds
  animType?: MoveAnimType;
  inflictsStatus?: StatusEffectType;
  statusDuration?: number;
  healSelf?: number;
  isProjectile?: boolean;
  projectileSpeed?: number;
  isDashStrike?: boolean;
  isAntiAir?: boolean;
  isTeleport?: boolean;
  isSuper?: boolean;
  hasArmor?: boolean;
  description: string;
  descriptionAr: string;
}

export interface FighterVisualPalette {
  primary: string;
  secondary: string;
  accent: string;
  glow: string;
  skin: string;
  hair: string;
  hairHighlight?: string;
  top: string;
  topAccent: string;
  pants: string;
  shoes: string;
  hasGlasses?: boolean;
  hasBeard?: boolean;
  hatStyle?: 'ushanka' | 'backwards_cap' | 'none';
  hairStyle:
    | 'long_flowing'
    | 'curly'
    | 'curly_long'
    | 'wavy'
    | 'short_styled'
    | 'hoodie_highlights'
    | 'sleek_long'
    | 'fade_curly'
    | 'capped'
    | 'wavy_long'
    | 'straight_long';
  outfitStyle:
    | 'tactical_tank'
    | 'phoenix_crop'
    | 'fire_hoodie'
    | 'monk_tee'
    | 'blazer'
    | 'hoodie'
    | 'assassin_turtleneck'
    | 'track_hoodie'
    | 'zip_jacket'
    | 'hero_armor'
    | 'medic_jacket'
    | 'lab_coat'
    | 'psychic_suit';
}

export interface FighterDef {
  id: string;
  name: string;
  title: string;
  titleAr: string;
  portraitUrl: string;
  spriteUrl?: string;
  element: ElementType;
  archetype: FighterArchetype;
  archetypeLabel: string;
  archetypeLabelAr: string;
  homeStageId: string;
  maxHp: number;
  moveSpeed: number;
  jumpForce: number;
  stats: {
    power: number; // 1-100
    speed: number; // 1-100
    defense: number; // 1-100
    magic: number; // 1-100
  };
  palette: FighterVisualPalette;
  specialtyEffect: {
    type: StatusEffectType;
    duration: number;
    name: string;
    nameAr: string;
    description: string;
    descriptionAr: string;
    color: string;
  };
  moves: Record<MoveKind, MoveSpec>;
  defaultCombo: MoveKind[];
}

export interface StageDef {
  id: string;
  name: string;
  nameAr: string;
  location: string;
  locationAr: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  floorTop: string;
  floorBottom: string;
  accentColor: string;
  ambientColor: string;
  weather: 'snow' | 'sparks' | 'mist' | 'neon_rain' | 'ectoplasm' | 'golden_dust' | 'sandstorm';
  theme:
    | 'snow_temple'
    | 'waterfall_shrine'
    | 'casablanca_rooftop'
    | 'marrakech'
    | 'chefchaouen'
    | 'fes'
    | 'tangier'
    | 'casablanca_mosque'
    | 'rabat'
    | 'agadir'
    | 'ouarzazate'
    | 'merzouga'
    | 'dakhla'
    | 'meknes'
    | 'oujda'
    | 'essaouira'
    | 'laayoune'
    | 'planet_green';
  backgroundUrl?: string;
  mapCoords?: {
    x: number;
    y: number;
    shortName: string;
    shortNameAr: string;
    region: string;
    regionAr: string;
    labelSide?: 'left' | 'right' | 'top' | 'bottom';
  };
}

export type ControlAction =
  | 'left'
  | 'right'
  | 'jump'
  | 'crouch'
  | 'block'
  | 'dash'
  | 'light'
  | 'heavy'
  | 'special1'
  | 'special2'
  | 'ultimate'
  | 'customCombo';

export type KeyBindings = Record<ControlAction, string>;

export type GamepadAction =
  | 'light'
  | 'heavy'
  | 'special1'
  | 'special2'
  | 'block'
  | 'dash'
  | 'ultimate'
  | 'customCombo'
  | 'pause';

export type GamepadBindings = Record<GamepadAction, number>;

export type GamepadAssignmentMode = 'auto' | 'p2_only' | 'swapped';

export interface GamepadConfig {
  bindings: GamepadBindings;
  assignment: GamepadAssignmentMode;
  vibration: boolean;
}

export interface ControlConfig {
  p1: KeyBindings;
  p2: KeyBindings;
  touchControls: boolean;
  gamepad: GamepadConfig;
}

export interface CustomCombo {
  id: string;
  fighterId: string;
  name: string;
  sequence: MoveKind[];
  createdAt: number;
}

export type FighterAnimState =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'crouch'
  | 'dash'
  | 'block'
  | 'attack'
  | 'hitstun'
  | 'knockdown'
  | 'victory'
  | 'ko';

export interface FighterRuntime {
  slot: 1 | 2;
  fighterId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  trailHp: number;
  ex: number; // 0 - 100
  state: FighterAnimState;
  stateTimer: number;
  walkPhase: number;
  activeMove: MoveKind | null;
  moveTimer: number;
  moveHitConnected: boolean;
  moveProjectileSpawned: boolean;
  hitFlashTimer: number;
  invulnTimer: number;
  blockStunTimer: number;
  comboCount: number;
  comboDamage: number;
  comboResetTimer: number;
  scaleX: number;
  scaleY: number;
  isGrounded: boolean;
  dashCooldown: number;
  aiDecisionTimer: number;
  comboQueue: MoveKind[];
  comboQueueTimer: number;
  bufferedAction?: 'heavy' | 'special1' | 'special2' | 'ultimate' | 'customCombo' | null;
  bufferTimer?: number;
  statusEffect: StatusEffectType | null;
  statusTimer: number;
  statusMaxDuration: number;
  statusTickTimer: number;
  blockHoldElapsed: number;
  parryCount: number;
  furyActive: boolean;
  furyTriggered: boolean;
  orbBoostTimer: number;
  afterimages: Array<{ x: number; y: number; facing: 1 | -1; alpha: number; color: string }>;
}

export type ArenaOrbType = 'atay_ex' | 'argan_heal' | 'atlas_fury';

export interface ArenaOrbRuntime {
  id: number;
  type: ArenaOrbType;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  bobPhase: number;
}

export interface ProjectileRuntime {
  id: number;
  ownerSlot: 1 | 2;
  fighterId: string;
  element: ElementType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  knockbackX: number;
  knockbackY: number;
  exGain: number;
  hitstop: number;
  inflictsStatus?: StatusEffectType;
  statusDuration?: number;
  life: number;
  maxLife: number;
  color: string;
  glow: string;
  isSuper: boolean;
  piercing: boolean;
  hitDone: boolean;
}

export interface FloatingCallout {
  id: number;
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface SuperCutIn {
  active: boolean;
  timer: number;
  duration: number;
  slot: 1 | 2;
  fighterId: string;
  moveName: string;
  color: string;
}

export interface CombatSnapshot {
  p1Hp: number;
  p1MaxHp: number;
  p1TrailHp: number;
  p1Ex: number;
  p1Combo: number;
  p1ComboDmg: number;
  p1Status: StatusEffectType | null;
  p1StatusTimer: number;
  p1Fury: boolean;
  p1Parries: number;
  p2Hp: number;
  p2MaxHp: number;
  p2TrailHp: number;
  p2Ex: number;
  p2Combo: number;
  p2ComboDmg: number;
  p2Status: StatusEffectType | null;
  p2StatusTimer: number;
  p2Fury: boolean;
  p2Parries: number;
  timer: number;
  round: number;
  maxRounds: number;
  p1RoundsWon: number;
  p2RoundsWon: number;
  phase: 'intro' | 'fight' | 'ko' | 'match_over';
  bannerText: string;
  winnerSlot: 1 | 2 | 0;
  superCutIn: SuperCutIn | null;
}

export interface InputFrame {
  left: boolean;
  right: boolean;
  jump: boolean;
  crouch: boolean;
  block: boolean;
  dash: boolean;
  light: boolean;
  heavy: boolean;
  special1: boolean;
  special2: boolean;
  ultimate: boolean;
  customCombo: boolean;
}

export type RankingSortKey = 'wl' | 'winRate' | 'elo' | 'titles';

export interface RankingEntry {
  id: string;
  ownerId: string;
  displayName: string;
  elo: number;
  wins: number;
  losses: number;
  tournamentTitles: number;
  favoriteFighterId: string;
  rankTier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Atlas Legend';
  isSeeded?: boolean;
  isLocal?: boolean;
}

export interface TournamentMatch {
  id: string;
  roundIndex: 0 | 1 | 2; // 0 = QF, 1 = SF, 2 = Final
  matchIndex: number;
  p1FighterId: string | null;
  p2FighterId: string | null;
  p1Name: string;
  p2Name: string;
  p1IsPlayer: boolean;
  p2IsPlayer: boolean;
  winnerFighterId: string | null;
  winnerName: string | null;
  completed: boolean;
}

export interface TournamentEntryRecord {
  userId: string;
  displayName: string;
  fighterId: string;
  joinedAt?: number;
}

export interface OnlineTournamentRecord {
  id: string;
  title: string;
  hostId: string;
  hostName: string;
  status: 'open' | 'active' | 'completed';
  maxPlayers: number;
  participantsCount: number;
  winnerName: string;
  championFighterId: string;
  entries?: TournamentEntryRecord[];
}

export type DifficultyLevel = 'rookie' | 'fighter' | 'champion';

export interface OnlineFighterSync {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  trailHp: number;
  ex: number;
  state: FighterAnimState;
  stateTimer: number;
  walkPhase: number;
  activeMove: MoveKind | null;
  moveTimer: number;
  moveHitConnected: boolean;
  moveProjectileSpawned: boolean;
  hitFlashTimer: number;
  invulnTimer: number;
  blockStunTimer: number;
  comboCount: number;
  comboDamage: number;
  isGrounded: boolean;
  statusEffect: StatusEffectType | null;
  statusTimer: number;
  statusMaxDuration: number;
}

export interface OnlineCombatSyncState {
  seq: number;
  timer: number;
  round: number;
  p1RoundsWon: number;
  p2RoundsWon: number;
  phase: 'intro' | 'fight' | 'ko' | 'match_over';
  phaseTimer: number;
  bannerText: string;
  winnerSlot: 1 | 2 | 0;
  p1: OnlineFighterSync;
  p2: OnlineFighterSync;
  projectiles: Array<{
    id: number;
    ownerSlot: 1 | 2;
    fighterId: string;
    element: ElementType;
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    color: string;
    glow: string;
    isSuper: boolean;
    life: number;
    maxLife: number;
  }>;
}

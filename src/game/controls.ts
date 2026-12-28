import { DEFAULT_GAMEPAD_BINDINGS, DEFAULT_GAMEPAD_CONFIG } from './gamepad';
import { ControlAction, ControlConfig, CustomCombo, KeyBindings } from './types';

export const DEFAULT_P1_CONTROLS: KeyBindings = {
  left: 'KeyA',
  right: 'KeyD',
  jump: 'KeyW',
  crouch: 'KeyS',
  block: 'ShiftLeft',
  dash: 'KeyQ',
  light: 'KeyF',
  heavy: 'KeyG',
  special1: 'KeyH',
  special2: 'KeyR',
  ultimate: 'KeyT',
  customCombo: 'KeyV',
};

export const DEFAULT_P2_CONTROLS: KeyBindings = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  jump: 'ArrowUp',
  crouch: 'ArrowDown',
  block: 'ShiftRight',
  dash: 'Slash',
  light: 'KeyJ',
  heavy: 'KeyK',
  special1: 'KeyL',
  special2: 'KeyU',
  ultimate: 'KeyI',
  customCombo: 'KeyO',
};

export const DEFAULT_CONTROL_CONFIG: ControlConfig = {
  p1: { ...DEFAULT_P1_CONTROLS },
  p2: { ...DEFAULT_P2_CONTROLS },
  touchControls: true,
  gamepad: {
    bindings: { ...DEFAULT_GAMEPAD_BINDINGS },
    assignment: DEFAULT_GAMEPAD_CONFIG.assignment,
    vibration: DEFAULT_GAMEPAD_CONFIG.vibration,
  },
};

export const CONTROL_PRESETS: Record<string, { label: string; labelAr: string; p1: KeyBindings }> = {
  arcade: {
    label: 'Arcade WASD + F/G/H/R/T/V',
    labelAr: 'أركيد WASD + F/G/H/R/T/V',
    p1: { ...DEFAULT_P1_CONTROLS },
  },
  arrows: {
    label: 'Arrows + Z/X/C/A/S/D',
    labelAr: 'الأسهم + Z/X/C/A/S/D',
    p1: {
      left: 'ArrowLeft',
      right: 'ArrowRight',
      jump: 'ArrowUp',
      crouch: 'ArrowDown',
      block: 'ShiftLeft',
      dash: 'KeyQ',
      light: 'KeyZ',
      heavy: 'KeyX',
      special1: 'KeyC',
      special2: 'KeyA',
      ultimate: 'KeyS',
      customCombo: 'KeyD',
    },
  },
  compact: {
    label: 'Compact WASD + U/I/O/J/K/L',
    labelAr: 'مريح WASD + U/I/O/J/K/L',
    p1: {
      left: 'KeyA',
      right: 'KeyD',
      jump: 'KeyW',
      crouch: 'KeyS',
      block: 'Space',
      dash: 'ShiftLeft',
      light: 'KeyJ',
      heavy: 'KeyK',
      special1: 'KeyL',
      special2: 'KeyU',
      ultimate: 'KeyI',
      customCombo: 'KeyO',
    },
  },
};

export const ACTION_META: Array<{ action: ControlAction; label: string; labelAr: string }> = [
  { action: 'left', label: 'Move Left', labelAr: 'تحرك يساراً' },
  { action: 'right', label: 'Move Right', labelAr: 'تحرك يميناً' },
  { action: 'jump', label: 'Jump', labelAr: 'قفز' },
  { action: 'crouch', label: 'Crouch', labelAr: 'انحناء' },
  { action: 'block', label: 'Guard / Block', labelAr: 'دفاع / صد' },
  { action: 'dash', label: 'Dash / Dodge', labelAr: 'اندفاع سريع' },
  { action: 'light', label: 'Light Strike', labelAr: 'ضربة خفيفة' },
  { action: 'heavy', label: 'Heavy Strike', labelAr: 'ضربة ثقيلة' },
  { action: 'special1', label: 'Power 1 (Range)', labelAr: 'قوة خاصة 1' },
  { action: 'special2', label: 'Power 2 (Burst)', labelAr: 'قوة خاصة 2' },
  { action: 'ultimate', label: 'EX Ultimate', labelAr: 'الضربة القاضية EX' },
  { action: 'customCombo', label: 'Custom Combo', labelAr: 'تنفيذ الكومبو المخصص' },
];

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'ShiftLeft') return 'L-Shift';
  if (code === 'ShiftRight') return 'R-Shift';
  if (code === 'Space') return 'Space';
  if (code === 'Slash') return '/';
  return code;
}

const CONTROLS_STORAGE_KEY = 'atlas_strike_controls_v2';
const COMBOS_STORAGE_KEY = 'atlas_strike_combos_v1';

export function sanitizeControlConfig(raw: unknown): ControlConfig {
  const parsed = raw && typeof raw === 'object' ? (raw as Partial<ControlConfig>) : {};
  const p1Raw = parsed.p1 && typeof parsed.p1 === 'object' ? parsed.p1 : {};
  const p2Raw = parsed.p2 && typeof parsed.p2 === 'object' ? parsed.p2 : {};
  const gpRaw = parsed.gamepad && typeof parsed.gamepad === 'object' ? parsed.gamepad : undefined;
  const gpBindingsRaw =
    gpRaw?.bindings && typeof gpRaw.bindings === 'object' ? gpRaw.bindings : {};

  return {
    p1: { ...DEFAULT_P1_CONTROLS, ...p1Raw },
    p2: { ...DEFAULT_P2_CONTROLS, ...p2Raw },
    touchControls: typeof parsed.touchControls === 'boolean' ? parsed.touchControls : true,
    gamepad: {
      bindings: {
        ...DEFAULT_GAMEPAD_BINDINGS,
        ...gpBindingsRaw,
      },
      assignment: gpRaw?.assignment ?? DEFAULT_GAMEPAD_CONFIG.assignment,
      vibration:
        typeof gpRaw?.vibration === 'boolean'
          ? gpRaw.vibration
          : DEFAULT_GAMEPAD_CONFIG.vibration,
    },
  };
}

export function sanitizeCustomCombos(raw: unknown): CustomCombo[] {
  if (!Array.isArray(raw)) return [];
  const validMoves = new Set(['light', 'heavy', 'special1', 'special2', 'ultimate']);
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const seq = Array.isArray(item.sequence)
        ? item.sequence.filter((m): m is CustomCombo['sequence'][number] =>
            typeof m === 'string' && validMoves.has(m)
          )
        : [];
      const fighterId =
        typeof item.fighterId === 'string' && item.fighterId !== 'afafe'
          ? item.fighterId
          : 'zahra';
      return {
        id: typeof item.id === 'string' ? item.id : `cmb_safe_${idx}`,
        fighterId,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.slice(0, 32) : 'Custom Combo',
        sequence: seq.length >= 2 ? seq.slice(0, 6) : ['light', 'heavy'],
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
      };
    });
}

export function loadLocalControls(): ControlConfig {
  try {
    const raw = localStorage.getItem(CONTROLS_STORAGE_KEY);
    if (!raw) return DEFAULT_CONTROL_CONFIG;
    return sanitizeControlConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_CONTROL_CONFIG;
  }
}

export function saveLocalControls(cfg: ControlConfig): void {
  try {
    localStorage.setItem(CONTROLS_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalCombos(): CustomCombo[] {
  try {
    const raw = localStorage.getItem(COMBOS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeCustomCombos(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveLocalCombos(combos: CustomCombo[]): void {
  try {
    localStorage.setItem(COMBOS_STORAGE_KEY, JSON.stringify(combos));
  } catch {
    // ignore storage quota errors
  }
}

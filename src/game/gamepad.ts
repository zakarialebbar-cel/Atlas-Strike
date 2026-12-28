import { createEmptyInput } from './combatEngine';
import {
  GamepadAction,
  GamepadAssignmentMode,
  GamepadBindings,
  GamepadConfig,
  InputFrame,
} from './types';

export type ControllerStyle = 'playstation' | 'xbox' | 'switch' | 'generic';

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
  shortName: string;
  style: ControllerStyle;
  assignedSlot: 1 | 2 | null;
}

/**
 * Lightweight subset of the W3C Gamepad interface so polling and mapping logic
 * stay 100% pure and unit-testable in Node without a real browser/controller.
 */
export interface GamepadLike {
  index: number;
  id: string;
  connected: boolean;
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
  vibrationActuator?: {
    playEffect?: (
      type: 'dual-rumble',
      params?: {
        startDelay?: number;
        duration?: number;
        weakMagnitude?: number;
        strongMagnitude?: number;
      }
    ) => Promise<unknown>;
  } | null;
}

export const DEFAULT_GAMEPAD_BINDINGS: GamepadBindings = {
  light: 2, // Square / X
  heavy: 3, // Triangle / Y
  special1: 0, // Cross / A (Hadouken 1s)
  special2: 1, // Circle / B (Special 4s)
  block: 4, // L1 / LB (also triggers with L2 unless remapped)
  dash: 5, // R1 / RB
  ultimate: 7, // R2 / RT
  customCombo: 8, // Share / Back / Select (also triggers with L3)
  pause: 9, // Options / Start
};

export const DEFAULT_GAMEPAD_CONFIG: GamepadConfig = {
  bindings: { ...DEFAULT_GAMEPAD_BINDINGS },
  assignment: 'auto',
  vibration: true,
};

export const GAMEPAD_ACTION_META: Array<{
  action: GamepadAction;
  label: string;
  labelAr: string;
}> = [
  { action: 'light', label: 'Light Punch', labelAr: 'لكمة يد' },
  { action: 'heavy', label: 'Heavy Kick', labelAr: 'ركلة رجل' },
  { action: 'special1', label: 'Hadouken (1s)', labelAr: 'هادوغان (1ث)' },
  { action: 'special2', label: 'Special (4s)', labelAr: 'سبيسيال (4ث)' },
  { action: 'block', label: 'Guard / Block', labelAr: 'دفاع / صد' },
  { action: 'dash', label: 'Dash / Dodge', labelAr: 'اندفاع سريع' },
  { action: 'ultimate', label: 'EX Ultimate', labelAr: 'سوبر EX القاضي' },
  { action: 'customCombo', label: 'Custom Combo', labelAr: 'كومبو مخصص' },
  { action: 'pause', label: 'Pause Menu', labelAr: 'إيقاف مؤقت' },
];

export function detectControllerStyle(id: string): ControllerStyle {
  const lower = id.toLowerCase();
  if (
    lower.includes('dualsense') ||
    lower.includes('dualshock') ||
    lower.includes('playstation') ||
    lower.includes('sony') ||
    lower.includes('054c')
  ) {
    return 'playstation';
  }
  if (
    lower.includes('xbox') ||
    lower.includes('xinput') ||
    lower.includes('microsoft') ||
    lower.includes('045e')
  ) {
    return 'xbox';
  }
  if (
    lower.includes('nintendo') ||
    lower.includes('joy-con') ||
    lower.includes('pro controller') ||
    lower.includes('057e')
  ) {
    return 'switch';
  }
  return 'generic';
}

export function cleanControllerName(id: string, index: number): string {
  const trimmed = id.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (!trimmed) return `Controller #${index + 1}`;
  return trimmed.length > 28 ? `${trimmed.slice(0, 26)}…` : trimmed;
}

export function formatGamepadButton(btnIndex: number, style: ControllerStyle = 'generic'): string {
  const ps: Record<number, string> = {
    0: '✕',
    1: '○',
    2: '□',
    3: '△',
    4: 'L1',
    5: 'R1',
    6: 'L2',
    7: 'R2',
    8: 'Share',
    9: 'Options',
    10: 'L3',
    11: 'R3',
    12: 'D-Up',
    13: 'D-Down',
    14: 'D-Left',
    15: 'D-Right',
  };
  const xb: Record<number, string> = {
    0: 'A',
    1: 'B',
    2: 'X',
    3: 'Y',
    4: 'LB',
    5: 'RB',
    6: 'LT',
    7: 'RT',
    8: 'View',
    9: 'Menu',
    10: 'LS',
    11: 'RS',
    12: 'D-Up',
    13: 'D-Down',
    14: 'D-Left',
    15: 'D-Right',
  };
  const both: Record<number, string> = {
    0: '✕ / A',
    1: '○ / B',
    2: '□ / X',
    3: '△ / Y',
    4: 'L1 / LB',
    5: 'R1 / RB',
    6: 'L2 / LT',
    7: 'R2 / RT',
    8: 'Select',
    9: 'Start',
    10: 'L3',
    11: 'R3',
    12: 'D-Up',
    13: 'D-Down',
    14: 'D-Left',
    15: 'D-Right',
  };
  if (style === 'playstation') return ps[btnIndex] ?? `B${btnIndex}`;
  if (style === 'xbox') return xb[btnIndex] ?? `B${btnIndex}`;
  return both[btnIndex] ?? `Btn ${btnIndex}`;
}

/**
 * Resolves which active connected gamepad maps to Player 1 and Player 2
 * for single-player, PC Local 2P (keyboard + controller or 2 controllers),
 * and phone Bluetooth controller sessions.
 */
export function resolveSlotGamepads(
  pads: readonly (GamepadLike | null | undefined)[],
  assignment: GamepadAssignmentMode
): { p1: GamepadLike | null; p2: GamepadLike | null } {
  const active = pads.filter((p): p is GamepadLike => Boolean(p && p.connected));
  if (active.length === 0) return { p1: null, p2: null };

  if (assignment === 'p2_only') {
    // Single controller assigned to Player 2 so P1 can play on Keyboard/Touch in Local 2P!
    return {
      p1: active[1] ?? null,
      p2: active[0] ?? null,
    };
  }

  if (assignment === 'swapped') {
    return {
      p1: active[1] ?? active[0] ?? null,
      p2: active[1] ? active[0] : null,
    };
  }

  // 'auto': Controller 1 -> P1, Controller 2 -> P2
  return {
    p1: active[0] ?? null,
    p2: active[1] ?? null,
  };
}

export function getConnectedGamepads(
  assignment: GamepadAssignmentMode = 'auto',
  padsOverride?: readonly (GamepadLike | null | undefined)[]
): ConnectedGamepadInfo[] {
  const rawPads =
    padsOverride ??
    (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
      ? Array.from(navigator.getGamepads())
      : []);

  const resolved = resolveSlotGamepads(rawPads, assignment);
  const out: ConnectedGamepadInfo[] = [];

  for (const pad of rawPads) {
    if (!pad || !pad.connected) continue;
    const assignedSlot: 1 | 2 | null =
      resolved.p1?.index === pad.index
        ? 1
        : resolved.p2?.index === pad.index
          ? 2
          : null;
    out.push({
      index: pad.index,
      id: pad.id,
      shortName: cleanControllerName(pad.id, pad.index),
      style: detectControllerStyle(pad.id),
      assignedSlot,
    });
  }
  return out;
}

function isBtnDown(pad: GamepadLike, index: number): boolean {
  const b = pad.buttons[index];
  if (!b) return false;
  return b.pressed || b.value > 0.45;
}

/**
 * Decodes Android/Generic Bluetooth POV Hat on axes[9] when standard D-pad buttons aren't populated.
 */
function readPovHatDirections(pad: GamepadLike): {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
} {
  const hat = pad.axes[9];
  if (typeof hat !== 'number' || Number.isNaN(hat) || hat > 1.1) {
    return { left: false, right: false, up: false, down: false };
  }
  // Standard HID hat mapping: -1=Up, -0.43=Right, +0.14=Down, +0.71=Left, >1.1=Center
  const up = hat <= -0.7 || (hat >= 0.85 && hat <= 1.05);
  const right = hat >= -0.8 && hat <= -0.1;
  const down = hat >= -0.2 && hat <= 0.48;
  const left = hat >= 0.42 && hat <= 1.05;
  return { left, right, up, down };
}

export interface GamepadPollResult {
  p1: InputFrame;
  p2: InputFrame;
  pausePressed: boolean;
}

/**
 * Stateful 60Hz Gamepad Poller with clean edge-trigger detection for attacks/jumps/pause
 * and continuous hold detection for movement/crouch/block across P1 and P2 controllers.
 */
export class GamepadPoller {
  private prevStateByPad = new Map<
    number,
    {
      jump: boolean;
      dash: boolean;
      light: boolean;
      heavy: boolean;
      special1: boolean;
      special2: boolean;
      ultimate: boolean;
      customCombo: boolean;
      pause: boolean;
    }
  >();

  public reset() {
    this.prevStateByPad.clear();
  }

  public poll(
    config: GamepadConfig = DEFAULT_GAMEPAD_CONFIG,
    padsOverride?: readonly (GamepadLike | null | undefined)[]
  ): GamepadPollResult {
    const rawPads =
      padsOverride ??
      (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
        ? Array.from(navigator.getGamepads())
        : []);

    const { p1: p1Pad, p2: p2Pad } = resolveSlotGamepads(rawPads, config.assignment);
    const r1 = p1Pad ? this.readSinglePad(p1Pad, config.bindings) : { input: createEmptyInput(), pausePressed: false };
    const r2 = p2Pad ? this.readSinglePad(p2Pad, config.bindings) : { input: createEmptyInput(), pausePressed: false };

    return {
      p1: r1.input,
      p2: r2.input,
      pausePressed: r1.pausePressed || r2.pausePressed,
    };
  }

  /**
   * Detects the first newly pressed button index on any connected gamepad (for interactive button remapping).
   */
  public pollFirstPressedButton(
    padsOverride?: readonly (GamepadLike | null | undefined)[]
  ): number | null {
    const rawPads =
      padsOverride ??
      (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
        ? Array.from(navigator.getGamepads())
        : []);

    for (const pad of rawPads) {
      if (!pad || !pad.connected) continue;
      // Ignore D-pad (12..15) so movement remains dedicated to D-pad + Left Stick
      for (let i = 0; i < Math.min(pad.buttons.length, 12); i++) {
        if (isBtnDown(pad, i)) {
          return i;
        }
      }
    }
    return null;
  }

  private readSinglePad(
    pad: GamepadLike,
    bindings: GamepadBindings
  ): { input: InputFrame; pausePressed: boolean } {
    const axX = pad.axes[0] ?? 0;
    const axY = pad.axes[1] ?? 0;
    const pov = readPovHatDirections(pad);

    const left = axX < -0.36 || isBtnDown(pad, 14) || pov.left;
    const right = axX > 0.36 || isBtnDown(pad, 15) || pov.right;
    const upHeld = axY < -0.58 || isBtnDown(pad, 12) || pov.up;
    const crouch = axY > 0.56 || isBtnDown(pad, 13) || pov.down;

    // Block accepts bound block button (default L1) + L2 (6) as a natural trigger convenience
    const block =
      isBtnDown(pad, bindings.block) ||
      (bindings.block === DEFAULT_GAMEPAD_BINDINGS.block && isBtnDown(pad, 6));
    const dashHeld = isBtnDown(pad, bindings.dash);
    const lightHeld = isBtnDown(pad, bindings.light);
    const heavyHeld = isBtnDown(pad, bindings.heavy);
    const sp1Held = isBtnDown(pad, bindings.special1);
    const sp2Held = isBtnDown(pad, bindings.special2);
    const ultHeld = isBtnDown(pad, bindings.ultimate);
    const comboHeld =
      isBtnDown(pad, bindings.customCombo) ||
      (bindings.customCombo === DEFAULT_GAMEPAD_BINDINGS.customCombo && isBtnDown(pad, 10));
    const pauseHeld = isBtnDown(pad, bindings.pause);

    const prev = this.prevStateByPad.get(pad.index) ?? {
      jump: false,
      dash: false,
      light: false,
      heavy: false,
      special1: false,
      special2: false,
      ultimate: false,
      customCombo: false,
      pause: false,
    };

    const input: InputFrame = {
      left,
      right,
      jump: upHeld && !prev.jump,
      crouch,
      block,
      dash: dashHeld && !prev.dash,
      light: lightHeld && !prev.light,
      heavy: heavyHeld && !prev.heavy,
      special1: sp1Held && !prev.special1,
      special2: sp2Held && !prev.special2,
      ultimate: ultHeld && !prev.ultimate,
      customCombo: comboHeld && !prev.customCombo,
    };
    const pausePressed = pauseHeld && !prev.pause;

    this.prevStateByPad.set(pad.index, {
      jump: upHeld,
      dash: dashHeld,
      light: lightHeld,
      heavy: heavyHeld,
      special1: sp1Held,
      special2: sp2Held,
      ultimate: ultHeld,
      customCombo: comboHeld,
      pause: pauseHeld,
    });

    return { input, pausePressed };
  }
}

export function mergeInputFrames(a: InputFrame, b: InputFrame): InputFrame {
  return {
    left: a.left || b.left,
    right: a.right || b.right,
    jump: a.jump || b.jump,
    crouch: a.crouch || b.crouch,
    block: a.block || b.block,
    dash: a.dash || b.dash,
    light: a.light || b.light,
    heavy: a.heavy || b.heavy,
    special1: a.special1 || b.special1,
    special2: a.special2 || b.special2,
    ultimate: a.ultimate || b.ultimate,
    customCombo: a.customCombo || b.customCombo,
  };
}

/**
 * Triggers gentle controller vibration/rumble on supported PC USB & Bluetooth gamepads.
 */
export function triggerGamepadRumble(
  weight: 'light' | 'heavy' | 'super' | 'block',
  config: GamepadConfig = DEFAULT_GAMEPAD_CONFIG,
  slot: 1 | 2 | 'both' = 'both'
): void {
  if (!config.vibration || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return;
  }
  try {
    const resolved = resolveSlotGamepads(Array.from(navigator.getGamepads()), config.assignment);
    const targets: GamepadLike[] = [];
    if ((slot === 1 || slot === 'both') && resolved.p1) targets.push(resolved.p1);
    if ((slot === 2 || slot === 'both') && resolved.p2) targets.push(resolved.p2);

    const spec =
      weight === 'super'
        ? { duration: 260, weakMagnitude: 0.9, strongMagnitude: 1.0 }
        : weight === 'heavy'
          ? { duration: 130, weakMagnitude: 0.65, strongMagnitude: 0.75 }
          : weight === 'block'
            ? { duration: 60, weakMagnitude: 0.35, strongMagnitude: 0.2 }
            : { duration: 70, weakMagnitude: 0.4, strongMagnitude: 0.3 };

    for (const pad of targets) {
      pad.vibrationActuator?.playEffect?.('dual-rumble', {
        startDelay: 0,
        ...spec,
      })?.catch?.(() => {});
    }
  } catch {
    // Gracefully ignore browsers/controllers without vibration support
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GAMEPAD_BINDINGS,
  DEFAULT_GAMEPAD_CONFIG,
  detectControllerStyle,
  formatGamepadButton,
  GamepadLike,
  GamepadPoller,
  getConnectedGamepads,
  mergeInputFrames,
} from './gamepad';
import { createEmptyInput } from './combatEngine';

function makePad(
  index: number,
  id: string,
  opts: { axes?: number[]; pressed?: number[] } = {}
): GamepadLike {
  const buttons = Array.from({ length: 16 }, (_, idx) => {
    const down = opts.pressed?.includes(idx) ?? false;
    return { pressed: down, value: down ? 1 : 0 };
  });
  return {
    index,
    id,
    connected: true,
    axes: opts.axes ?? [0, 0, 0, 0],
    buttons,
  };
}

test('detects PlayStation, Xbox, Switch, and generic Bluetooth controller styles and button labels', () => {
  assert.equal(detectControllerStyle('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)'), 'playstation');
  assert.equal(detectControllerStyle('Xbox Wireless Controller'), 'xbox');
  assert.equal(detectControllerStyle('Nintendo Pro Controller'), 'switch');
  assert.equal(detectControllerStyle('Bluetooth Mobile Gamepad BT-01'), 'generic');

  assert.equal(formatGamepadButton(0, 'playstation'), '✕');
  assert.equal(formatGamepadButton(0, 'xbox'), 'A');
  assert.equal(formatGamepadButton(2, 'generic'), '□ / X');
});

test('GamepadPoller handles analog deadzone, D-pad, continuous holds, and edge-triggered attacks/pause', () => {
  const poller = new GamepadPoller();

  // Small stick drift inside deadzone should NOT move
  const driftPad = makePad(0, 'DualSense Wireless Controller', { axes: [0.2, -0.3, 0, 0] });
  const rDrift = poller.poll(DEFAULT_GAMEPAD_CONFIG, [driftPad]);
  assert.equal(rDrift.p1.left, false);
  assert.equal(rDrift.p1.right, false);
  assert.equal(rDrift.p1.jump, false);

  // Frame 1: Move right + hold block (L1=4) + press light punch (Square=2) + press Start (9)
  const frame1Pad = makePad(0, 'DualSense Wireless Controller', {
    axes: [0.85, 0, 0, 0],
    pressed: [2, 4, 9],
  });
  const r1 = poller.poll(DEFAULT_GAMEPAD_CONFIG, [frame1Pad]);
  assert.equal(r1.p1.right, true);
  assert.equal(r1.p1.block, true);
  assert.equal(r1.p1.light, true);
  assert.equal(r1.pausePressed, true);

  // Frame 2: Still holding same buttons -> holds remain true, edge-triggered light/pause become false!
  const r2 = poller.poll(DEFAULT_GAMEPAD_CONFIG, [frame1Pad]);
  assert.equal(r2.p1.right, true);
  assert.equal(r2.p1.block, true);
  assert.equal(r2.p1.light, false);
  assert.equal(r2.pausePressed, false);
});

test('Local 2P supports 2 simultaneous controllers (auto/swapped) AND 1 controller assigned to P2 (Keyboard P1)', () => {
  const padA = makePad(0, 'Xbox Wireless Controller', { pressed: [0] }); // Hadouken (0)
  const padB = makePad(1, 'DualSense Wireless Controller', { pressed: [3] }); // Heavy Kick (3)

  // Auto: Pad 0 -> P1, Pad 1 -> P2
  const pAuto = new GamepadPoller();
  const rAuto = pAuto.poll({ ...DEFAULT_GAMEPAD_CONFIG, assignment: 'auto' }, [padA, padB]);
  assert.equal(rAuto.p1.special1, true);
  assert.equal(rAuto.p2.heavy, true);
  assert.equal(rAuto.p1.heavy, false);

  // Swapped: Pad 1 -> P1, Pad 0 -> P2
  const pSwap = new GamepadPoller();
  const rSwap = pSwap.poll({ ...DEFAULT_GAMEPAD_CONFIG, assignment: 'swapped' }, [padA, padB]);
  assert.equal(rSwap.p1.heavy, true);
  assert.equal(rSwap.p2.special1, true);

  // Single Bluetooth controller assigned to P2 (so P1 uses Keyboard in Local 2P!)
  const p2Only = new GamepadPoller();
  const rP2Only = p2Only.poll({ ...DEFAULT_GAMEPAD_CONFIG, assignment: 'p2_only' }, [padA]);
  assert.equal(rP2Only.p1.special1, false);
  assert.equal(rP2Only.p2.special1, true);

  const info = getConnectedGamepads('p2_only', [padA]);
  assert.equal(info.length, 1);
  assert.equal(info[0].assignedSlot, 2);
});

test('supports custom remapped gamepad buttons, POV hat directions, and merging with keyboard input', () => {
  const poller = new GamepadPoller();
  const customCfg = {
    ...DEFAULT_GAMEPAD_CONFIG,
    bindings: { ...DEFAULT_GAMEPAD_BINDINGS, special1: 5 },
  };
  // Bluetooth controller using POV hat axis[9] = 0.71 (Left) + remapped button 5
  const axes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.71];
  const btPad = makePad(0, 'Mobile Bluetooth Pad', { axes, pressed: [5] });
  const res = poller.poll(customCfg, [btPad]);
  assert.equal(res.p1.left, true);
  assert.equal(res.p1.special1, true);

  const merged = mergeInputFrames({ ...createEmptyInput(), block: true }, res.p1);
  assert.equal(merged.block, true);
  assert.equal(merged.left, true);
  assert.equal(merged.special1, true);
});

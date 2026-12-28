import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAnalogStickInput } from './touchStick';

test('analog stick ignores small jitter inside deadzone', () => {
  const res = resolveAnalogStickInput(5, -4, 44);
  assert.equal(res.active, false);
  assert.equal(res.left, false);
  assert.equal(res.right, false);
  assert.equal(res.jumpZone, false);
  assert.equal(res.crouch, false);
});

test('analog stick clamps knob radius and detects walk right, left, crouch, and diagonal jump', () => {
  const right = resolveAnalogStickInput(100, 0, 44);
  assert.equal(Math.round(right.knobX), 44);
  assert.equal(right.right, true);
  assert.equal(right.left, false);
  assert.equal(right.jumpZone, false);

  const left = resolveAnalogStickInput(-60, 4, 44);
  assert.equal(left.left, true);
  assert.equal(left.right, false);

  const crouch = resolveAnalogStickInput(0, 40, 44);
  assert.equal(crouch.crouch, true);
  assert.equal(crouch.jumpZone, false);

  const jumpForward = resolveAnalogStickInput(34, -34, 44);
  assert.equal(jumpForward.right, true);
  assert.equal(jumpForward.jumpZone, true);
  assert.ok(Math.hypot(jumpForward.knobX, jumpForward.knobY) <= 44.01);

  const gentleUp = resolveAnalogStickInput(0, -17, 44); // normY ≈ -0.386
  assert.equal(gentleUp.jumpZone, true);

  const gentleDown = resolveAnalogStickInput(0, 17, 44); // normY ≈ +0.386
  assert.equal(gentleDown.crouch, true);
});

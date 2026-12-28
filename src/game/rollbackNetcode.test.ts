import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyInput, CombatSimulation } from './combatEngine';
import {
  computeAdaptiveInputDelay,
  predictRemoteInput,
  RollbackNetcodeEngine,
} from './rollbackNetcode';

test('computeAdaptiveInputDelay scales smoothly with RTT ping', () => {
  assert.equal(computeAdaptiveInputDelay(20), 1);
  assert.equal(computeAdaptiveInputDelay(60), 2);
  assert.equal(computeAdaptiveInputDelay(120), 3);
  assert.equal(computeAdaptiveInputDelay(220), 4);
  assert.equal(computeAdaptiveInputDelay(null), 2);
});

test('predictRemoteInput holds movement and guard but never fabricates attacks', () => {
  const pred = predictRemoteInput({
    ...createEmptyInput(),
    right: true,
    block: true,
    heavy: true,
    special2: true,
  });
  assert.equal(pred.right, true);
  assert.equal(pred.block, true);
  assert.equal(pred.heavy, false);
  assert.equal(pred.special2, false);
});

test('RollbackNetcodeEngine detects misprediction and produces clean rewind plan', () => {
  const rb = new RollbackNetcodeEngine(10, 120, 0);
  const sim = new CombatSimulation({ p1FighterId: 'zahra', p2FighterId: 'riyad' });

  // Simulate 3 frames without remote input arriving (prediction assumes neutral)
  for (let i = 0; i < 3; i++) {
    const { input: loc } = rb.recordLocalInput({ ...createEmptyInput(), right: true });
    rb.saveSnapshot(rb.getCurrentFrame(), sim.exportOnlineState(rb.getCurrentFrame()));
    const rem = rb.getRemoteInputForFrame(rb.getCurrentFrame());
    sim.step(1 / 60, loc, rem);
    rb.advanceFrame();
  }

  assert.equal(rb.getCurrentFrame(), 3);
  assert.equal(rb.consumeRollbackPlan(), null);

  // Late confirmed remote input arrives for frame 1 with an attack!
  const mispredicted = rb.receiveRemoteInput(1, { ...createEmptyInput(), left: true, light: true });
  assert.equal(mispredicted, true);

  const plan = rb.consumeRollbackPlan();
  assert.ok(plan !== null);
  assert.equal(plan.rewindFrame, 1);
  assert.deepEqual(plan.resimFrames, [1, 2]);
  assert.equal(rb.getStats().rollbackCount, 1);
  assert.equal(rb.getStats().lastRollbackDepth, 2);
});

test('RollbackNetcodeEngine does not trigger rollback when confirmed input matches prediction', () => {
  const rb = new RollbackNetcodeEngine(10, 120, 1);
  const neutral = createEmptyInput();
  const sim = new CombatSimulation({ p1FighterId: 'badr', p2FighterId: 'rania' });

  rb.saveSnapshot(0, sim.exportOnlineState(0));
  rb.getRemoteInputForFrame(0); // predicts neutral
  rb.advanceFrame();

  const mispredicted = rb.receiveRemoteInput(0, neutral);
  assert.equal(mispredicted, false);
  assert.equal(rb.consumeRollbackPlan(), null);
  assert.equal(rb.getStats().rollbackCount, 0);
});

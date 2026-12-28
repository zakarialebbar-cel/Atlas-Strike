import { InputFrame, OnlineCombatSyncState } from './types';

export interface RollbackInputEntry {
  frame: number;
  input: InputFrame;
  predicted: boolean;
}

export interface RollbackSnapshotEntry {
  frame: number;
  state: OnlineCombatSyncState;
}

export interface RollbackStats {
  currentFrame: number;
  confirmedRemoteFrame: number;
  inputDelayFrames: number;
  rollbackCount: number;
  lastRollbackDepth: number;
  maxRollbackDepth: number;
  pendingMispredictionFrame: number | null;
}

export function cloneInput(inp: InputFrame): InputFrame {
  return {
    left: Boolean(inp.left),
    right: Boolean(inp.right),
    jump: Boolean(inp.jump),
    crouch: Boolean(inp.crouch),
    block: Boolean(inp.block),
    dash: Boolean(inp.dash),
    light: Boolean(inp.light),
    heavy: Boolean(inp.heavy),
    special1: Boolean(inp.special1),
    special2: Boolean(inp.special2),
    ultimate: Boolean(inp.ultimate),
    customCombo: Boolean(inp.customCombo),
  };
}

export function inputsEqual(a: InputFrame, b: InputFrame): boolean {
  return (
    Boolean(a.left) === Boolean(b.left) &&
    Boolean(a.right) === Boolean(b.right) &&
    Boolean(a.jump) === Boolean(b.jump) &&
    Boolean(a.crouch) === Boolean(b.crouch) &&
    Boolean(a.block) === Boolean(b.block) &&
    Boolean(a.dash) === Boolean(b.dash) &&
    Boolean(a.light) === Boolean(b.light) &&
    Boolean(a.heavy) === Boolean(b.heavy) &&
    Boolean(a.special1) === Boolean(b.special1) &&
    Boolean(a.special2) === Boolean(b.special2) &&
    Boolean(a.ultimate) === Boolean(b.ultimate) &&
    Boolean(a.customCombo) === Boolean(b.customCombo)
  );
}

/**
 * Predicts missing remote inputs by holding continuous movement/guard keys
 * while never fabricating one-frame attack edges (prevents phantom hits).
 */
export function predictRemoteInput(lastKnown: InputFrame | undefined): InputFrame {
  if (!lastKnown) {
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
  return {
    left: Boolean(lastKnown.left),
    right: Boolean(lastKnown.right),
    jump: false,
    crouch: Boolean(lastKnown.crouch),
    block: Boolean(lastKnown.block),
    dash: false,
    light: false,
    heavy: false,
    special1: false,
    special2: false,
    ultimate: false,
    customCombo: false,
  };
}

/**
 * Adapts GGPO-style local input delay between 1 and 4 frames based on RTT ping.
 */
export function computeAdaptiveInputDelay(rttMs: number | null | undefined): number {
  if (rttMs === null || rttMs === undefined || !Number.isFinite(rttMs)) return 2;
  if (rttMs < 35) return 1;
  if (rttMs < 85) return 2;
  if (rttMs < 150) return 3;
  return 4;
}

/**
 * Lightweight, deterministic 60Hz Rollback Netcode ring-buffer controller inspired by GGPO.
 * - Stores local inputs, remote inputs, and serialized combat state snapshots up to 120 frames.
 * - Predicts missing remote inputs immediately so local movement stays zero-stutter.
 * - Flags mispredictions whenever late remote inputs arrive that differ from prediction,
 *   returning the exact rewind frame so the simulation cleanly rolls back & resimulates.
 */
export class RollbackNetcodeEngine {
  public readonly maxRollbackFrames: number;
  public readonly bufferSize: number;

  private currentFrame = 0;
  private confirmedRemoteFrame = -1;
  private inputDelayFrames = 2;
  private rollbackCount = 0;
  private lastRollbackDepth = 0;
  private maxRollbackDepth = 0;
  private pendingMispredictionFrame: number | null = null;

  private localInputs = new Map<number, RollbackInputEntry>();
  private remoteInputs = new Map<number, RollbackInputEntry>();
  private snapshots = new Map<number, RollbackSnapshotEntry>();
  private lastConfirmedRemoteInput: InputFrame | undefined;

  constructor(maxRollbackFrames = 10, bufferSize = 120, initialInputDelay = 2) {
    this.maxRollbackFrames = Math.max(2, Math.min(20, maxRollbackFrames));
    this.bufferSize = Math.max(32, bufferSize);
    this.inputDelayFrames = Math.max(0, Math.min(6, initialInputDelay));
  }

  public reset(initialInputDelay = 2): void {
    this.currentFrame = 0;
    this.confirmedRemoteFrame = -1;
    this.inputDelayFrames = Math.max(0, Math.min(6, initialInputDelay));
    this.rollbackCount = 0;
    this.lastRollbackDepth = 0;
    this.maxRollbackDepth = 0;
    this.pendingMispredictionFrame = null;
    this.localInputs.clear();
    this.remoteInputs.clear();
    this.snapshots.clear();
    this.lastConfirmedRemoteInput = undefined;
  }

  public setRttMs(rttMs: number | null | undefined): void {
    this.inputDelayFrames = computeAdaptiveInputDelay(rttMs);
  }

  public getInputDelayFrames(): number {
    return this.inputDelayFrames;
  }

  public getCurrentFrame(): number {
    return this.currentFrame;
  }

  public recordLocalInput(rawInput: InputFrame): { frame: number; input: InputFrame } {
    const targetFrame = this.currentFrame + this.inputDelayFrames;
    const clean = cloneInput(rawInput);
    this.localInputs.set(targetFrame, { frame: targetFrame, input: clean, predicted: false });
    this.pruneOldEntries(this.currentFrame - this.bufferSize);
    return { frame: targetFrame, input: clean };
  }

  public getLocalInputForFrame(frame: number): InputFrame {
    const exact = this.localInputs.get(frame);
    if (exact) return exact.input;
    // Before delay window fills, hold neutral
    return predictRemoteInput(undefined);
  }

  public receiveRemoteInput(frame: number, rawInput: InputFrame): boolean {
    if (!Number.isInteger(frame) || frame < 0) return false;
    // Ignore frames older than our rollback horizon
    if (frame < this.currentFrame - this.maxRollbackFrames) return false;

    const clean = cloneInput(rawInput);
    const existing = this.remoteInputs.get(frame);
    this.remoteInputs.set(frame, { frame, input: clean, predicted: false });

    if (frame > this.confirmedRemoteFrame) {
      this.confirmedRemoteFrame = frame;
      this.lastConfirmedRemoteInput = clean;
    }

    // Detect misprediction if we already simulated this frame with a different predicted input
    if (existing && existing.predicted && !inputsEqual(existing.input, clean)) {
      if (this.pendingMispredictionFrame === null || frame < this.pendingMispredictionFrame) {
        this.pendingMispredictionFrame = frame;
      }
      return true;
    }
    return false;
  }

  public getRemoteInputForFrame(frame: number): InputFrame {
    const entry = this.remoteInputs.get(frame);
    if (entry) return entry.input;

    // Predict from most recent confirmed remote input at or before this frame
    let basis = this.lastConfirmedRemoteInput;
    if (!basis) {
      for (let f = frame - 1; f >= Math.max(0, frame - 8); f--) {
        const prev = this.remoteInputs.get(f);
        if (prev && !prev.predicted) {
          basis = prev.input;
          break;
        }
      }
    }
    const predicted = predictRemoteInput(basis);
    this.remoteInputs.set(frame, { frame, input: predicted, predicted: true });
    return predicted;
  }

  public saveSnapshot(frame: number, state: OnlineCombatSyncState): void {
    this.snapshots.set(frame, { frame, state });
    this.pruneOldEntries(this.currentFrame - this.bufferSize);
  }

  /**
   * Consumes pending misprediction (if any) and returns the rollback plan
   * containing the authoritative snapshot to rewind to and the frames to resimulate.
   */
  public consumeRollbackPlan(): {
    rewindFrame: number;
    snapshot: OnlineCombatSyncState;
    resimFrames: number[];
  } | null {
    if (this.pendingMispredictionFrame === null) return null;

    const startFrame = Math.max(
      this.pendingMispredictionFrame,
      this.currentFrame - this.maxRollbackFrames
    );
    this.pendingMispredictionFrame = null;

    const snap = this.snapshots.get(startFrame);
    if (!snap || startFrame >= this.currentFrame) {
      return null;
    }

    const resimFrames: number[] = [];
    for (let f = startFrame; f < this.currentFrame; f++) {
      resimFrames.push(f);
    }

    const depth = resimFrames.length;
    this.rollbackCount++;
    this.lastRollbackDepth = depth;
    if (depth > this.maxRollbackDepth) {
      this.maxRollbackDepth = depth;
    }

    return {
      rewindFrame: startFrame,
      snapshot: snap.state,
      resimFrames,
    };
  }

  public advanceFrame(): number {
    this.currentFrame += 1;
    return this.currentFrame;
  }

  public getStats(): RollbackStats {
    return {
      currentFrame: this.currentFrame,
      confirmedRemoteFrame: this.confirmedRemoteFrame,
      inputDelayFrames: this.inputDelayFrames,
      rollbackCount: this.rollbackCount,
      lastRollbackDepth: this.lastRollbackDepth,
      maxRollbackDepth: this.maxRollbackDepth,
      pendingMispredictionFrame: this.pendingMispredictionFrame,
    };
  }

  private pruneOldEntries(minFrame: number): void {
    if (minFrame <= 0) return;
    for (const key of this.localInputs.keys()) {
      if (key < minFrame) this.localInputs.delete(key);
    }
    for (const key of this.remoteInputs.keys()) {
      if (key < minFrame) this.remoteInputs.delete(key);
    }
    for (const key of this.snapshots.keys()) {
      if (key < minFrame) this.snapshots.delete(key);
    }
  }
}

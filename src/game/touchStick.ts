export interface AnalogStickResult {
  /** Clamped visual offset X in pixels from center */
  knobX: number;
  /** Clamped visual offset Y in pixels from center */
  knobY: number;
  /** Normalized [-1, 1] horizontal axis */
  normX: number;
  /** Normalized [-1, 1] vertical axis (negative = up, positive = down) */
  normY: number;
  /** Directional holds */
  left: boolean;
  right: boolean;
  crouch: boolean;
  /** True when stick is pushed decisively upward (jump zone) */
  jumpZone: boolean;
  /** Active engagement beyond deadzone */
  active: boolean;
}

/**
 * Resolves a finger offset (dx, dy) from the center of a virtual analog stick
 * into clamped visual knob coordinates and discrete 2D fighting directions.
 *
 * Ergonomic deadzones tuned for mobile fighting games:
 * - Inner deadzone (20%): avoids micro-jitter when resting thumb
 * - Horizontal walk threshold (26%): crisp left/right movement
 * - Upward jump threshold (normY <= -0.34): responsive jump & diagonal jump without accidental hops
 * - Downward crouch threshold (normY >= 0.34): reliable low-guard / crouch & airborne fast-fall
 */
export function resolveAnalogStickInput(
  dx: number,
  dy: number,
  maxRadius: number
): AnalogStickResult {
  const radius = Math.max(1, maxRadius);
  const dist = Math.hypot(dx, dy);
  const clampedDist = Math.min(dist, radius);
  const angle = dist > 0.0001 ? Math.atan2(dy, dx) : 0;

  const knobX = Math.cos(angle) * clampedDist;
  const knobY = Math.sin(angle) * clampedDist;
  const normX = knobX / radius;
  const normY = knobY / radius;
  const magnitude = clampedDist / radius;

  if (magnitude < 0.2) {
    return {
      knobX,
      knobY,
      normX,
      normY,
      left: false,
      right: false,
      crouch: false,
      jumpZone: false,
      active: false,
    };
  }

  return {
    knobX,
    knobY,
    normX,
    normY,
    left: normX <= -0.26,
    right: normX >= 0.26,
    crouch: normY >= 0.34,
    jumpZone: normY <= -0.34,
    active: true,
  };
}

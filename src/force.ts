/**
 * The game's steering torque → the force on the rim. Everything here is + = right and a share of the wheel's full force.
 *
 * Adapted from LibreCorsa (github.com/librecorsa/librecorsa), src/lib/input/wheel-ffb.ts at 70b4bf7, MIT,
 * (c) 2026 KhazP.
 */
import type { WheelSettings } from "./input.js";

/** Degrees past the car's steering lock over which the soft-lock spring builds to full force */
const SOFT_LOCK_RAMP_DEG = 12;
/** Below this the minimum force eases in, so the rim does not notch across the centre */
const MIN_FORCE_EASE = 0.02;
/** Rim speed (deg/s) at which the damper reaches its full force */
const DAMPING_FULL_DEG_S = 600;
/** Share of full force the damper may add at most */
const DAMPING_MAX_FORCE = 0.35;
/** Extra damping on motion deeper into the soft lock, so the rim does not bounce off it */
const SOFT_LOCK_DAMPING = 0.45;

const clamp1 = (v: number) => Math.min(1, Math.max(-1, v));

/** Steering torque −1..1 → force: strength, then the minimum force */
export function shapeFfbForce(torque: number, wheel: Pick<WheelSettings, "strength" | "minForce">): number {
  const f = clamp1(torque) * wheel.strength;
  const a = Math.abs(f);
  // Never more than the strength: that is the player's limit
  const minForce = Math.min(wheel.minForce, wheel.strength);
  if (minForce <= 0 || a === 0) return f;
  const u = Math.min(1, a / MIN_FORCE_EASE);
  return Math.sign(f) * (minForce * u * u * (3 - 2 * u) + (1 - minForce / wheel.strength) * a);
}

/** Soft-lock spring once the rim turns past the car's steering lock: the end stop a real rack has */
export function softLockForce(rimDeg: number, carLockDeg: number): number {
  const over = Math.abs(rimDeg) - carLockDeg / 2;
  return over > 0 ? -Math.sign(rimDeg) * Math.min(1, over / SOFT_LOCK_RAMP_DEG) : 0;
}

/** Resists rim movement, and more so movement deeper into the soft lock */
export function dampingForce(rimDeg: number, rimSpeedDegS: number, damping: number, carLockDeg: number): number {
  const intoLock = Math.abs(rimDeg) > carLockDeg / 2 && rimSpeedDegS * rimDeg > 0;
  return -(damping * DAMPING_MAX_FORCE + (intoLock ? SOFT_LOCK_DAMPING : 0)) * clamp1(rimSpeedDegS / DAMPING_FULL_DEG_S);
}

/** Direction test: a held pull each way (s, s between) */
const TEST_PULL_S = 1.0;
const TEST_GAP_S = 0.3;

export const DIRECTION_TEST_S = 2 * TEST_PULL_S + TEST_GAP_S;
const smoothStep = (e0: number, e1: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return u * u * (3 - 2 * u);
};
const pull = (x: number) => smoothStep(0, 0.2, x) * (1 - smoothStep(0.8, 1, x));

/** Direction-test force −1..1 `tS` seconds in: right then left, the other way round when inverted (as the game's forces will be) */
export function directionTestForce(tS: number, invert: boolean): number {
  const sign = invert ? -1 : 1;
  const second = TEST_PULL_S + TEST_GAP_S;
  if (tS < 0 || tS >= DIRECTION_TEST_S) return 0;
  if (tS < TEST_PULL_S) return sign * pull(tS / TEST_PULL_S);
  if (tS < second) return 0;
  return -sign * pull((tS - second) / TEST_PULL_S);
}

/** If the game stops calling setForce() (stalled loop, closed race), the force goes to zero after this long */
export const WATCHDOG_MS = 150;
const TICK_MS = 2;
const VIBRATION_HZ = 40;
/** Vibration amplitude as a share of the strength */
const VIBRATION_SHARE = 0.4;

/**
 * Plays the latest force. The vibration is made on this clock rather than the game's frame rate, which would alias a
 * 40 Hz buzz, and the watchdog lets go of the wheel when the game goes quiet.
 */
export class ForcePlayer {
  private force = 0;
  private vibration = 0;
  private limit = 0;
  private pushedAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly sink: (force: number) => void) {}

  /** `limit`: the most force to send, vibration included */
  push(force: number, vibration: number, limit: number): void {
    this.force = force;
    this.vibration = vibration;
    this.limit = limit;
    this.pushedAt = performance.now();
    if (force === 0 && vibration === 0) return this.stop();
    this.emit(this.pushedAt);
    this.timer ??= setInterval(() => {
      const now = performance.now();
      if (now - this.pushedAt > WATCHDOG_MS) this.stop();
      else if (this.vibration > 0) this.emit(now);
    }, TICK_MS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.sink(0);
  }

  private emit(nowMs: number): void {
    const buzz = VIBRATION_SHARE * this.limit * this.vibration * Math.sin((2 * Math.PI * VIBRATION_HZ * nowMs) / 1000);
    this.sink(Math.min(this.limit, Math.max(-this.limit, this.force + buzz)));
  }
}

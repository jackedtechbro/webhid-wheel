/**
 * Steering, pedals and buttons from the Gamepad API, through the player's saved setup. Wheel, pedals and button box may
 * be separate USB devices, so every binding names its device by `Gamepad.id`.
 *
 * Adapted from LibreCorsa (github.com/librecorsa/librecorsa), src/lib/input/device-input.ts at 70b4bf7, MIT,
 * (c) 2026 KhazP.
 */
import { fanatecModel, logitechClassicModel, logitechHidppModel } from "./wheel-support.js";

export type WheelType = "direct_drive" | "belt_gear";

export interface AxisBinding {
  padId: string;
  axis: number;
  /** Raw value with the wheel centred */
  center: number;
  /** True when turning left raises the raw value (steering is + = right) */
  invert: boolean;
}

export interface PedalBinding {
  padId: string;
  axis: number;
  /** Raw value released / fully pressed (full < idle for inverted pedals) */
  idle: number;
  full: number;
}

export interface ButtonBinding {
  padId: string;
  button: number;
}

/** What the setup screen saves */
export interface WheelSettings {
  /** Rotation the wheel itself is set to, lock to lock (deg) */
  rotationDeg: number;
  steer: AxisBinding;
  throttle: PedalBinding;
  brake: PedalBinding;
  clutch: PedalBinding | null;
  /** Steering dead zone around centre (fraction of half the rotation) */
  steerDeadzone: number;
  /** Steering low-pass time constant (s); 0 = raw */
  steerSmoothingS: number;
  /** Force feedback strength 0..1: the most force the wheel is ever sent */
  strength: number;
  /** Minimum force 0..0.2: lifts small forces over a belt / gear wheel's friction */
  minForce: number;
  /** Rim damping 0..1: resists fast rim movement, so a direct-drive wheel does not oscillate */
  damping: number;
  /** Reverse the force (for a wheel that pushes the other way) */
  invert: boolean;
  /** One entry per action the game asked for */
  buttons: Record<string, ButtonBinding | null>;
}

/** Direct-drive bases are precise and noise-free; belt / gear wheels get a small dead zone, a filter and a minimum force */
export const WHEEL_TYPE_DEFAULTS: Record<
  WheelType,
  Pick<WheelSettings, "steerDeadzone" | "steerSmoothingS" | "rotationDeg" | "minForce">
> = {
  direct_drive: { steerDeadzone: 0, steerSmoothingS: 0, rotationDeg: 1080, minForce: 0 },
  belt_gear: { steerDeadzone: 0.01, steerSmoothingS: 0.025, rotationDeg: 900, minForce: 0.06 },
};
export const DEFAULT_STRENGTH = 0.3;
export const DEFAULT_DAMPING = 0.1;

/** Minimal Gamepad shape (the real Gamepad satisfies it; tests pass plain objects) */
export interface PadLike {
  id: string;
  index: number;
  mapping: string;
  connected?: boolean;
  axes: readonly number[];
  buttons: readonly { value: number; pressed: boolean }[];
}

export interface WheelInput {
  /** The wheel is set up and plugged in. When false every other value is at rest: use the game's own controls */
  connected: boolean;
  /** True for the one frame the wheel or its pedals were unplugged: pause the game */
  lost: boolean;
  /** −1 full left … 1 full right */
  steer: number;
  /** Pedals, 0 released … 1 fully pressed */
  throttle: number;
  brake: number;
  clutch: number;
  /** Actions pressed since the last read() */
  pressed: ReadonlySet<string>;
  /** Actions held down now */
  held: ReadonlySet<string>;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Connected Gamepad API devices. Two identical devices report the same Gamepad.id, and bindings are keyed by id: the
 * second and later ones get " #2", " #3" … appended (in slot order), so each can be bound on its own.
 */
export function connectedPads(): PadLike[] {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return [];
  const seen = new Map<string, number>();
  return navigator
    .getGamepads()
    .filter((p): p is Gamepad => Boolean(p && p.connected !== false))
    .map((p) => {
      const n = (seen.get(p.id) ?? 0) + 1;
      seen.set(p.id, n);
      if (n === 1) return p;
      return { id: `${p.id} #${n}`, index: p.index, mapping: p.mapping, connected: p.connected, axes: p.axes, buttons: p.buttons };
    });
}

export function findPad(pads: readonly PadLike[], padId: string): PadLike | undefined {
  return pads.find((p) => p.id === padId);
}

const WHEEL_ID = /wheel|pxn|v99|fanatec|moza|simucube|simagic|thrustmaster|logitech g(2|9)|g29|g920|g923|g pro|t300|t150|t248|tmx|csl|podium|clubsport|asetek|cammus|accuforce|vrs/i;
/** Belt / gear-driven bases (the rest are taken as direct drive); the CSL Elite is belt-driven, the CSL DD is not */
const BELT_GEAR_ID = /pxn|v99|g25|g27|g29|g920|g923|t150|t248|t300|tmx|csl elite/i;
/** Pedal sets, shifters and handbrakes share the wheel brands' names but never steer */
const NOT_A_WHEEL_BASE = /pedal|srp|sr-p|handbrake|shifter|hgp|sequential/i;
/** Virtual joysticks (vJoy / SimHub Control Mapper) mirror physical devices and should yield to real hardware */
const isVirtualPad = (padId: string): boolean => /vjoy|virtual joystick/i.test(padId);

/** USB ids in a Gamepad.id: Chrome appends "(… Vendor: 046d Product: c29a)", Firefox starts with "046d-c29a-" */
function padUsbIds(id: string): { vendorId: number; productId: number } | null {
  const m = /vendor:\s*([0-9a-f]{4})\b.*?product:\s*([0-9a-f]{4})\b/i.exec(id) ?? /^([0-9a-f]{4})-([0-9a-f]{4})-/i.exec(id);
  return m ? { vendorId: parseInt(m[1] as string, 16), productId: parseInt(m[2] as string, 16) } : null;
}

/** A wheel base's type by its Gamepad.id; null for anything that is not a known wheel base (pedals, gamepads, vJoy) */
export function wheelType(id: string): WheelType | null {
  if (NOT_A_WHEEL_BASE.test(id) || isVirtualPad(id)) return null;
  const ids = padUsbIds(id);
  if (ids && (logitechClassicModel(ids.vendorId, ids.productId) || logitechHidppModel(ids.vendorId, ids.productId))) return "belt_gear";
  const fanatec = ids && fanatecModel(ids.vendorId, ids.productId);
  if (fanatec) return fanatec.drive;
  if (!WHEEL_ID.test(id)) return null;
  return BELT_GEAR_ID.test(id) ? "belt_gear" : "direct_drive";
}

/** Calibrated pedal 0..1 (inversion falls out of idle / full) */
export function pedalValue(raw: number, binding: Pick<PedalBinding, "idle" | "full">): number {
  const span = binding.full - binding.idle;
  if (Math.abs(span) < 1e-3) return 0;
  const n = clamp((raw - binding.idle) / span, 0, 1);
  // 2 % slack at the idle end hides sensor noise on a resting pedal
  return n < 0.02 ? 0 : (n - 0.02) / 0.98;
}

/**
 * Wheel axis → steering −1..1 (+ = right). The rim's angle maps 1:1 onto the car's steering wheel: a 900° wheel turned
 * 180° gives full lock in a car with 360° of steering. A wheel set narrower than the car uses its full travel instead.
 */
export function wheelSteerValue(
  raw: number,
  binding: Pick<AxisBinding, "center" | "invert">,
  rotationDeg: number,
  deadzone: number,
  carLockDeg: number
): number {
  let c = clamp((raw - binding.center) * (binding.invert ? -1 : 1), -1, 1);
  if (deadzone > 0) {
    const a = Math.abs(c);
    c = a <= deadzone ? 0 : (Math.sign(c) * (a - deadzone)) / (1 - deadzone);
  }
  return clamp((c * rotationDeg) / Math.min(rotationDeg, carLockDeg), -1, 1);
}

/** Rim angle from centre (degrees, + = right), before the car's lock clamps it */
export function wheelRimAngleDeg(raw: number, binding: Pick<AxisBinding, "center" | "invert">, rotationDeg: number): number {
  return (clamp((raw - binding.center) * (binding.invert ? -1 : 1), -1, 1) * rotationDeg) / 2;
}

const isDown = (b: { value: number; pressed: boolean } | undefined) => Boolean(b && (b.pressed || b.value > 0.5));

/** Per-frame reader: holds the button edges, the steering filter and whether the wheel was there last frame */
export class WheelReader {
  /** Rim angle at the last read (deg, + = right); null without a wheel */
  rimDeg: number | null = null;
  private settings: WheelSettings | null = null;
  private present = false;
  /** Null when there was no wheel last frame: what is already held then is a baseline, not a press */
  private prevHeld: ReadonlySet<string> | null = null;
  private smoothed: number | null = null;

  read(pads: readonly PadLike[], settings: WheelSettings | null, dtS: number, carLockDeg: number): WheelInput {
    const input = { connected: false, lost: false, steer: 0, throttle: 0, brake: 0, clutch: 0, pressed: new Set<string>(), held: new Set<string>() };
    const wheelPad = settings ? findPad(pads, settings.steer.padId) : undefined;
    // Pedals on their own USB device count too: losing the brake silently is worse than losing the wheel
    const present =
      wheelPad !== undefined &&
      [settings?.throttle, settings?.brake, settings?.clutch].every((b) => !b || findPad(pads, b.padId) !== undefined);
    // New settings are a rebind, not an unplug
    input.lost = this.present && !present && settings === this.settings;
    this.present = present;
    this.settings = settings;
    if (!settings || !wheelPad || !present) {
      this.rimDeg = null;
      this.prevHeld = null;
      this.smoothed = null;
      return input;
    }

    input.connected = true;
    const raw = wheelPad.axes[settings.steer.axis] ?? settings.steer.center;
    this.rimDeg = wheelRimAngleDeg(raw, settings.steer, settings.rotationDeg);
    const target = wheelSteerValue(raw, settings.steer, settings.rotationDeg, settings.steerDeadzone, carLockDeg);
    if (this.smoothed === null || settings.steerSmoothingS <= 0) this.smoothed = target;
    else this.smoothed += (target - this.smoothed) * (1 - Math.exp(-dtS / settings.steerSmoothingS));
    input.steer = this.smoothed;

    const pedal = (b: PedalBinding | null) => (b ? pedalValue(findPad(pads, b.padId)?.axes[b.axis] ?? b.idle, b) : 0);
    input.throttle = pedal(settings.throttle);
    input.brake = pedal(settings.brake);
    input.clutch = pedal(settings.clutch);

    for (const [action, b] of Object.entries(settings.buttons)) {
      if (b && isDown(findPad(pads, b.padId)?.buttons[b.button])) input.held.add(action);
    }
    if (this.prevHeld) for (const a of input.held) if (!this.prevHeld.has(a)) input.pressed.add(a);
    this.prevHeld = input.held;
    return input;
  }
}

// ---- Calibration helpers for the setup screen ----

export interface TrackedAxis {
  padId: string;
  axis: number;
  first: number;
  last: number;
  min: number;
  max: number;
  /** How many times the value changed */
  changes: number;
}

/**
 * Follows every axis while the player moves one. Browsers read an axis as 0 until its device first reports it, so an
 * untouched pedal can jump from 0 to its resting end: `changes` tells that one jump from a real sweep.
 */
export class AxisTracker {
  private axes = new Map<string, TrackedAxis>();

  observe(pads: readonly PadLike[]): void {
    for (const p of pads) {
      p.axes.forEach((v, axis) => {
        const key = `${axis} ${p.id}`;
        const t = this.axes.get(key);
        if (!t) {
          this.axes.set(key, { padId: p.id, axis, first: v, last: v, min: v, max: v, changes: 0 });
          return;
        }
        if (v !== t.last) t.changes++;
        t.last = v;
        t.min = Math.min(t.min, v);
        t.max = Math.max(t.max, v);
      });
    }
  }

  /** The axis that swept furthest. A real device wins over a virtual one mirroring it, unless only the virtual one moved */
  strongest(except?: { padId: string; axis: number }): TrackedAxis | null {
    const sweep = (t: TrackedAxis) => t.max - t.min;
    const sorted = [...this.axes.values()]
      .filter((t) => t.changes >= 4 && !(t.padId === except?.padId && t.axis === except.axis))
      .sort((a, b) => sweep(b) - sweep(a));
    const best = sorted[0];
    const real = sorted.find((t) => !isVirtualPad(t.padId));
    return (real && best && (sweep(real) >= 0.1 || sweep(real) >= 0.8 * sweep(best)) ? real : best) ?? null;
  }
}

/** The pedal an axis sweep describes, read once the pedal is released again; null when it barely moved */
export function pedalFromSweep(t: TrackedAxis | null): PedalBinding | null {
  if (!t || t.max - t.min < 0.3) return null;
  const full = t.max - t.last > t.last - t.min ? t.max : t.min;
  return { padId: t.padId, axis: t.axis, idle: t.last, full };
}

export type ButtonSnapshot = Map<string, boolean[]>;

export function snapshotButtons(pads: readonly PadLike[]): ButtonSnapshot {
  return new Map(pads.map((p) => [p.id, p.buttons.map(isDown)]));
}

/** First button that is down now but was up in `prev` */
export function newlyPressedButton(prev: ButtonSnapshot, pads: readonly PadLike[]): ButtonBinding | null {
  for (const pad of pads) {
    const before = prev.get(pad.id) ?? [];
    const button = pad.buttons.findIndex((b, i) => isDown(b) && !before[i]);
    if (button >= 0) return { padId: pad.id, button };
  }
  return null;
}

// ---- Saved settings ----

/** Settings read back from storage; null when they are missing or damaged, so the player is asked to set up again */
export function parseSettings(json: string | null): WheelSettings | null {
  let raw: any;
  try {
    raw = JSON.parse(json ?? "null");
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
  const index = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  const pedal = (p: any): PedalBinding | null =>
    typeof p?.padId === "string" && index(p.axis) && Number.isFinite(p.idle) && Number.isFinite(p.full)
      ? { padId: p.padId, axis: p.axis, idle: p.idle, full: p.full }
      : null;
  const s = raw.steer;
  const throttle = pedal(raw.throttle);
  const brake = pedal(raw.brake);
  if (typeof s?.padId !== "string" || !index(s.axis) || !throttle || !brake) return null;
  const buttons: WheelSettings["buttons"] = {};
  for (const [action, b] of Object.entries<any>(raw.buttons ?? {})) {
    buttons[action] = typeof b?.padId === "string" && index(b.button) ? { padId: b.padId, button: b.button } : null;
  }
  return {
    rotationDeg: num(raw.rotationDeg, 90, 2520, 900),
    steer: { padId: s.padId, axis: s.axis, center: num(s.center, -1, 1, 0), invert: s.invert === true },
    throttle,
    brake,
    clutch: pedal(raw.clutch),
    steerDeadzone: num(raw.steerDeadzone, 0, 0.2, 0),
    steerSmoothingS: num(raw.steerSmoothingS, 0, 0.2, 0),
    strength: num(raw.strength, 0, 1, DEFAULT_STRENGTH),
    minForce: num(raw.minForce, 0, 0.2, 0),
    damping: num(raw.damping, 0, 1, DEFAULT_DAMPING),
    invert: raw.invert === true,
    buttons,
  };
}

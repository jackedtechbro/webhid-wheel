import { DIRECTION_TEST_S, dampingForce, directionTestForce, ForcePlayer, shapeFfbForce, softLockForce } from "./force.js";
import { connectedPads, parseSettings, WheelReader, wheelType, type WheelInput, type WheelSettings } from "./input.js";
import { openSetupDialog } from "./setup.js";
import { WebHidFfb } from "./webhid-ffb.js";

export type { WheelInput } from "./input.js";

export interface WheelOptions {
  /** Degrees the car's steering wheel turns, lock to lock: 360 for a formula car, 540 (default) for a GT car, 900 for a road car */
  rotation?: number;
  /** Actions the setup screen asks a wheel button for; read() reports them by these names. Default: shiftUp, shiftDown */
  buttons?: readonly string[];
}

export interface WheelStatus {
  /** Set up and plugged in: read() returns live values */
  connected: boolean;
  /** A wheel is plugged in but not set up yet: offer a button that calls openSetup() */
  needsSetup: boolean;
  /** "unsupported" also covers wheels that only do steering and pedals; `message` says why */
  forceFeedback: "ready" | "connecting" | "idle" | "unsupported" | "error";
  message: string | null;
}

const STORAGE_KEY = "webhid-wheel";
/** Peak of the direction test, as a share of full force: a direct-drive base has several times a belt wheel's torque */
const TEST_LEVEL = { direct_drive: 0.1, belt_gear: 0.25 };
/** With the wheel's own damper on, the one worked out here from the frame-rate rim angle keeps this share */
const SOFTWARE_DAMPER_SHARE = 0.3;

/** A wheel let go of by dispose() must be closed before another instance opens it (React mounts components twice in development) */
let closing: Promise<unknown> = Promise.resolve();

export class Wheel {
  private readonly ffb = new WebHidFfb();
  /** The driver takes a PID magnitude, + = left (the direction the force comes from); everything here is + = right */
  private readonly player = new ForcePlayer((f) => this.ffb.setForce(-f));
  private readonly reader = new WheelReader();
  private readonly buttons: readonly string[];
  private rotation: number;
  private settings: WheelSettings | null = null;
  private rimSpeed = 0;
  private lastReadMs = 0;
  private setup: { done: Promise<void>; close: () => void } | null = null;
  private endTest: (() => void) | null = null;
  private disposed = false;

  constructor(options: WheelOptions = {}) {
    this.buttons = options.buttons ?? ["shiftUp", "shiftDown"];
    this.rotation = 540;
    if (options.rotation !== undefined) this.setRotation(options.rotation);
    // Server rendering: nothing to do until the page is in a browser
    if (typeof window === "undefined") return;
    this.settings = parseSettings(load());
    window.addEventListener("pagehide", this.onPageHide);
    window.addEventListener("pageshow", this.onPageShow);
    document.addEventListener("visibilitychange", this.onVisibility);
    const { settings } = this;
    if (settings) {
      void closing.then(() => {
        if (this.disposed) return;
        this.ffb.setRotationDeg(settings.rotationDeg);
        return this.ffb.reconnect();
      });
    }
  }

  /** The guided setup, saved for the next visit. Call it from a click: the browser's device list needs one. */
  openSetup(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.setup) return this.setup.done;
    this.halt();
    const { done, close } = openSetupDialog({
      ffb: this.ffb,
      buttons: this.buttons,
      settings: this.settings,
      save: (settings) => {
        this.settings = settings;
        this.ffb.setRotationDeg(settings.rotationDeg);
        store(JSON.stringify(settings));
      },
      test: () => this.test(),
    });
    const setup = {
      close,
      done: done.then(() => {
        this.halt();
        this.setup = null;
        // Set up never finished: hand the wheel back rather than leave it limp
        if (!this.settings) void this.ffb.dispose();
      }),
    };
    this.setup = setup;
    return setup.done;
  }

  /** Call once per frame. With `connected` false every value is at rest: use the game's own controls. */
  read(): WheelInput {
    const now = performance.now();
    const dtS = this.lastReadMs > 0 ? Math.min(0.1, (now - this.lastReadMs) / 1000) : 0;
    this.lastReadMs = now;
    const before = this.reader.rimDeg;
    // While the setup screen is open the pedals and buttons are its own
    const input = this.reader.read(this.setup ? [] : connectedPads(), this.setup ? null : this.settings, dtS, this.rotation);
    const rim = this.reader.rimDeg;
    // Two reads in one frame would see no movement: keep the speed until time has passed
    if (rim === null || before === null) this.rimSpeed = 0;
    else if (dtS > 0.001) this.rimSpeed = (rim - before) / dtS;
    if (input.lost) this.halt();
    return input;
  }

  /**
   * The force on the rim, −1..1, + pushes right. Call every frame: it goes to zero by itself when the calls stop. The
   * player's strength, an end stop at the car's lock and damping are added here.
   * @param vibration 0..1, a buzz for kerbs, ABS or gravel
   */
  setForce(torque: number, vibration = 0): void {
    const s = this.settings;
    if (!s || this.setup || this.disposed || document.hidden) return;
    const hardwareDamper = this.ffb.hasHardwareDamper();
    if (hardwareDamper) this.ffb.setDamper(s.damping);
    let force = shapeFfbForce(Number.isFinite(torque) ? torque : 0, s);
    const rim = this.reader.rimDeg;
    if (rim !== null) {
      const damping = s.damping * (hardwareDamper ? SOFTWARE_DAMPER_SHARE : 1);
      force += s.strength * (softLockForce(rim, this.rotation) + dampingForce(rim, this.rimSpeed, damping, this.rotation));
    }
    const buzz = Number.isFinite(vibration) ? Math.min(1, Math.max(0, vibration)) : 0;
    this.player.push(s.invert ? -force : force, buzz, s.strength);
  }

  /** Degrees the car's steering wheel turns, lock to lock (see {@link WheelOptions.rotation}): call it when the car changes */
  setRotation(deg: number): void {
    if (!(deg >= 90 && deg <= 2520)) throw new RangeError(`rotation must be 90 to 2520 degrees, got ${deg}`);
    this.rotation = deg;
  }

  /** No force, now: pause menus, race over. The setup screen's force test is its own and goes on */
  stop(): void {
    if (!this.setup) this.halt();
  }

  private halt(): void {
    this.endTest?.();
    this.player.stop();
    this.ffb.stop();
  }

  get status(): WheelStatus {
    const pads = connectedPads();
    const s = this.settings;
    const plugged = (b: { padId: string } | null) => !b || pads.some((p) => p.id === b.padId);
    return {
      connected: s !== null && plugged(s.steer) && plugged(s.throttle) && plugged(s.brake) && plugged(s.clutch),
      needsSetup: s === null && pads.some((p) => wheelType(p.id) !== null),
      forceFeedback: this.ffb.status.state,
      message: this.ffb.status.message,
    };
  }

  /** Plain text for a bug report: browser, wheel, its HID reports and the last commands sent */
  async diagnose(): Promise<string> {
    const pads = connectedPads().map((p) => `  ${p.id} [${p.mapping || "no mapping"}] axes ${p.axes.map((a) => a.toFixed(3)).join(" ")}`);
    return [await this.ffb.diagnose(), "", "Gamepad API devices:", ...(pads.length > 0 ? pads : ["  (none)"]), "", `Setup: ${JSON.stringify(this.settings)}`].join("\n");
  }

  /** Lets go of the wheel for good. The setup stays saved. */
  dispose(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.halt();
    this.disposed = true;
    this.setup?.close();
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", this.onPageHide);
      window.removeEventListener("pageshow", this.onPageShow);
      document.removeEventListener("visibilitychange", this.onVisibility);
    }
    const done = closing.then(() => this.ffb.dispose());
    closing = done;
    return done;
  }

  /** The setup screen's test: a light pull right, then left. Resolves when it is over or stopped */
  private test(): Promise<void> {
    this.endTest?.();
    const s = this.settings;
    if (!s) return Promise.resolve();
    const level = Math.min(s.strength, TEST_LEVEL[wheelType(s.steer.padId) ?? "direct_drive"]);
    const startedAt = performance.now();
    return new Promise((resolve) => {
      const timer = setInterval(() => {
        const t = (performance.now() - startedAt) / 1000;
        if (t >= DIRECTION_TEST_S) this.endTest?.();
        else this.player.push(directionTestForce(t, s.invert) * level, 0, level);
      }, 10);
      this.endTest = () => {
        clearInterval(timer);
        this.endTest = null;
        this.player.stop();
        resolve();
      };
    });
  }

  // The page is closing: the stop commands go out at once, since nothing later may get to run
  private onPageHide = () => {
    this.endTest?.();
    this.player.stop();
    this.ffb.emergencyStop();
  };

  private onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) void this.ffb.resume();
  };

  private onVisibility = () => {
    if (document.hidden) this.halt();
  };
}

/** Steering wheel, pedals and force feedback for a browser game. One per page. */
export function createWheel(options?: WheelOptions): Wheel {
  return new Wheel(options);
}

// Storage can be blocked (private windows, embedded frames): the setup then lasts for this visit
function load(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function store(json: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, json);
  } catch {
    // see load()
  }
}

/** Input, force shaping and the public API. Checks marked (LC) come from LibreCorsa's scripts/verify-input.ts (MIT, (c) 2026 KhazP) */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createWheel } from "../src/index.js";
import { DIRECTION_TEST_S, dampingForce, directionTestForce, ForcePlayer, shapeFfbForce, softLockForce, WATCHDOG_MS } from "../src/force.js";
import {
  AxisTracker,
  newlyPressedButton,
  parseSettings,
  pedalFromSweep,
  pedalValue,
  snapshotButtons,
  WheelReader,
  wheelSteerValue,
  wheelType,
  type PadLike,
  type WheelSettings,
} from "../src/input.js";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pad = (id: string, axes: number[], pressed: number[] = []): PadLike => ({
  id,
  index: 0,
  mapping: "",
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
});
const BASE = "DD base";
const SETTINGS: WheelSettings = {
  rotationDeg: 1080,
  steer: { padId: BASE, axis: 0, center: 0, invert: false },
  throttle: { padId: "Pedals", axis: 1, idle: -1, full: 1 },
  brake: { padId: "Pedals", axis: 2, idle: 1, full: -1 },
  clutch: { padId: "Pedals", axis: 0, idle: -1, full: 1 },
  steerDeadzone: 0,
  steerSmoothingS: 0,
  strength: 1,
  minForce: 0,
  damping: 0,
  invert: false,
  buttons: { shiftUp: { padId: BASE, button: 4 }, shiftDown: null },
};

test("(LC) steering: 1:1 with the car's wheel, clamped past its lock, inverted, off-centre, dead zone", () => {
  const b = { center: 0, invert: false };
  near(wheelSteerValue(180 / 450, b, 900, 0, 360), 1);
  near(wheelSteerValue(90 / 450, b, 900, 0, 360), 0.5);
  near(wheelSteerValue(1, b, 900, 0, 360), 1);
  near(wheelSteerValue(1, b, 540, 0, 640), 1, 1e-9); // a wheel set narrower than the car still reaches full lock
  near(wheelSteerValue(0.3, { center: 0.1, invert: true }, 360, 0, 360), -0.2);
  near(wheelSteerValue(0.01, b, 360, 0.02, 360), 0);
  near(wheelSteerValue(1, b, 360, 0.02, 360), 1);
});

test("(LC) pedals: normal, inverted and combined-axis", () => {
  near(pedalValue(1, { idle: -1, full: 1 }), 1);
  near(pedalValue(-1, { idle: -1, full: 1 }), 0);
  near(pedalValue(-1, { idle: 1, full: -1 }), 1);
  near(pedalValue(0.5, { idle: 0, full: -1 }), 0);
  near(pedalValue(-1, { idle: 0, full: -1 }), 1);
});

test("(LC) reader: wheel, three pedals and paddles across two devices; a press is reported once", () => {
  const r = new WheelReader();
  const pedals = pad("Pedals", [0, 1, -1]);
  r.read([pad(BASE, [0]), pedals], SETTINGS, 1 / 60, 360);
  const f = r.read([pad(BASE, [60 / 540], [4]), pedals], SETTINGS, 1 / 60, 360);
  assert.equal(f.connected, true);
  near(f.steer, 60 / 180);
  near(r.rimDeg!, 60);
  near(f.throttle, 1);
  near(f.brake, 1);
  near(f.clutch, (0.5 - 0.02) / 0.98);
  assert.deepEqual([...f.pressed], ["shiftUp"]);
  const next = r.read([pad(BASE, [0], [4]), pedals], SETTINGS, 1 / 60, 360);
  assert.equal(next.pressed.size, 0);
  assert.ok(next.held.has("shiftUp"));
});

test("(LC) reader: losing the wheel or its pedals is reported once; new settings are not an unplug", () => {
  const all = [pad(BASE, [0]), pad("Pedals", [0, 1, 1])];
  for (const left of [[all[0]], [all[1]], []] as PadLike[][]) {
    const r = new WheelReader();
    assert.equal(r.read(all, SETTINGS, 1 / 60, 360).lost, false);
    const lost = r.read(left, SETTINGS, 1 / 60, 360);
    assert.deepEqual([lost.lost, lost.connected, lost.throttle, r.rimDeg], [true, false, 0, null]);
    assert.equal(r.read(left, SETTINGS, 1 / 60, 360).lost, false);
  }
  const r = new WheelReader();
  r.read(all, SETTINGS, 1 / 60, 360);
  assert.equal(r.read(all, { ...SETTINGS, steer: { ...SETTINGS.steer, padId: "other" } }, 1 / 60, 360).lost, false);
  assert.equal(r.read(all, null, 1 / 60, 360).lost, false);
});

test("reader: a paddle already held when the wheel comes back is not a press", () => {
  const r = new WheelReader();
  const held = [pad(BASE, [0], [4]), pad("Pedals", [0, 1, 1])];
  assert.equal(r.read(held, SETTINGS, 1 / 60, 360).pressed.size, 0);
  assert.equal(r.read(held, SETTINGS, 1 / 60, 360).pressed.size, 0);
});

test("(LC) wheel bases are told from pedals and gamepads, belt from direct drive", () => {
  assert.equal(wheelType("MOZA R9 Base (Vendor: 346e Product: 0002)"), "direct_drive");
  assert.equal(wheelType("MOZA SRP pedals (Vendor: 346e Product: 0003)"), null);
  assert.equal(wheelType("Xbox Wireless Controller"), null);
  assert.equal(wheelType("Logitech G29 Driving Force Racing Wheel"), "belt_gear");
  assert.equal(wheelType("Driving Force GT (Vendor: 046d Product: c29a)"), "belt_gear");
  assert.equal(wheelType("046d-c29a-Driving Force GT"), "belt_gear");
  assert.equal(wheelType("Logitech Dual Action (Vendor: 046d Product: c216)"), null);
  assert.equal(wheelType("FANATEC CSL Elite Wheel Base"), "belt_gear");
});

test("calibration: an untouched pedal's one jump from 0 to rest does not beat the axis the player sweeps", () => {
  const t = new AxisTracker();
  t.observe([pad(BASE, [0, 0, 0])]);
  for (let i = 1; i <= 10; i++) t.observe([pad(BASE, [-0.02 * i, 1, -1])]);
  const steer = t.strongest();
  assert.equal(steer?.axis, 0);
  near(steer!.last, -0.2);
});

test("calibration: a pedal pressed and released binds whichever way it runs, from a browser that first reads 0", () => {
  const sweep = (values: number[]) => {
    const t = new AxisTracker();
    for (const v of values) t.observe([pad(BASE, [0.3, v])]);
    return pedalFromSweep(t.strongest({ padId: BASE, axis: 0 }));
  };
  assert.deepEqual(sweep([0, -1, -0.5, 0, 0.5, 1, 0, -1]), { padId: BASE, axis: 1, idle: -1, full: 1 });
  assert.deepEqual(sweep([1, 0.5, 0, -0.5, -1, 0, 1]), { padId: BASE, axis: 1, idle: 1, full: -1 });
  assert.deepEqual(sweep([0, -0.3, -0.6, -1, -0.5, 0]), { padId: BASE, axis: 1, idle: 0, full: -1 });
  assert.equal(sweep([0, 0.01, 0, 0.01, 0, 0.01]), null, "noise is not a pedal");
});

test("(LC) calibration prefers the real wheel over a vJoy mirror, but takes a vJoy-only axis", () => {
  const run = (real: number) => {
    const t = new AxisTracker();
    for (let i = 0; i <= 10; i++) t.observe([pad("vJoy - Virtual Joystick", [0.08 * i]), pad("Simucube 2 Pro", [real * i])]);
    return t.strongest()?.padId;
  };
  assert.equal(run(0.045), "Simucube 2 Pro");
  assert.equal(run(0.001), "vJoy - Virtual Joystick");
});

test("calibration: only a newly pressed button counts", () => {
  const before = snapshotButtons([pad(BASE, [], [3])]);
  assert.equal(newlyPressedButton(before, [pad(BASE, [], [3])]), null);
  assert.deepEqual(newlyPressedButton(before, [pad(BASE, [], [3, 5])]), { padId: BASE, button: 5 });
});

test("saved settings: round trip; damaged ones ask for a new setup; numbers are clamped", () => {
  assert.deepEqual(parseSettings(JSON.stringify(SETTINGS)), SETTINGS);
  for (const bad of [null, "", "{", "null", "[]", "3", '{"steer":{}}', JSON.stringify({ ...SETTINGS, brake: null }), JSON.stringify({ ...SETTINGS, throttle: { padId: "x", axis: -1, idle: 0, full: 1 } })]) {
    assert.equal(parseSettings(bad), null, String(bad));
  }
  const s = parseSettings(JSON.stringify({ ...SETTINGS, strength: 99, rotationDeg: "x", buttons: { shiftUp: { button: "4" } } }))!;
  assert.deepEqual([s.strength, s.rotationDeg, s.buttons], [1, 900, { shiftUp: null }]);
});

test("(LC) force: strength is the ceiling; minimum force is continuous through zero, monotonic, sign kept", () => {
  near(shapeFfbForce(0.4, { strength: 0.5, minForce: 0 }), 0.2);
  near(shapeFfbForce(5, { strength: 0.3, minForce: 0 }), 0.3);
  const w = { strength: 0.6, minForce: 0.1 };
  near(shapeFfbForce(0, w), 0);
  near(shapeFfbForce(-1, w), -0.6);
  assert.ok(Math.abs(shapeFfbForce(1e-5, w)) < 1e-3, "no notch at the centre");
  let prev = 0;
  for (let t = 0.001; t <= 1; t += 0.001) {
    const f = shapeFfbForce(t, w);
    assert.ok(f >= prev - 1e-12 && f <= 0.6 + 1e-9, `at ${t}`);
    prev = f;
  }
  assert.equal(shapeFfbForce(1, { strength: 0, minForce: 0.1 }), 0, "strength 0 is off");
});

test("(LC) soft lock pushes back past the car's lock only; damping opposes movement, harder into the lock", () => {
  assert.equal(softLockForce(179, 360), 0);
  assert.ok(softLockForce(182, 360) < 0);
  assert.ok(softLockForce(-182, 360) > 0);
  near(softLockForce(230, 360), -1);
  assert.ok(dampingForce(0, 300, 0.1, 360) < 0);
  assert.ok(dampingForce(0, -300, 0.1, 360) > 0);
  assert.ok(dampingForce(200, 300, 0.1, 360) < dampingForce(0, 300, 0.1, 360));
  near(dampingForce(200, -300, 0.1, 360), dampingForce(0, -300, 0.1, 360));
});

test("(LC) direction test: right then left (left first inverted), zero in the gap and after", () => {
  near(directionTestForce(0.5, false), 1);
  near(directionTestForce(0.5, true), -1);
  near(directionTestForce(1.15, false), 0);
  near(directionTestForce(1.8, false), -1);
  assert.equal(directionTestForce(DIRECTION_TEST_S, false), 0);
  assert.equal(directionTestForce(-0.1, false), 0);
});

test("(LC) player: the watchdog lets go when the game goes quiet", async () => {
  const sent: number[] = [];
  const p = new ForcePlayer((f) => sent.push(f));
  p.push(0.6, 0, 1);
  assert.deepEqual(sent, [0.6]);
  await wait(WATCHDOG_MS + 60);
  assert.deepEqual(sent, [0.6, 0]);
});

test("(LC) player: vibration is about 40 Hz whatever the frame rate, and stays inside the limit", async () => {
  const out: { t: number; f: number }[] = [];
  const p = new ForcePlayer((f) => out.push({ t: performance.now(), f }));
  const t0 = performance.now();
  while (performance.now() - t0 < 600) {
    p.push(0.25, 1, 0.3);
    await wait(16);
  }
  const v = out.slice();
  p.stop();
  assert.equal(out.at(-1)?.f, 0);
  assert.ok(v.every((s) => Math.abs(s.f) <= 0.3));
  let crossings = 0;
  for (let i = 1; i < v.length; i++) if ((v[i].f - 0.25) * (v[i - 1].f - 0.25) < 0) crossings++;
  const hz = crossings / 2 / ((v.at(-1)!.t - v[0].t) / 1000);
  assert.ok(hz > 30 && hz < 50, `${hz.toFixed(1)} Hz`);
});

// ---- The public API, down to the bytes on a simulated GT DD Pro ----

/** Just enough browser for createWheel(): the globals it uses, a wheel on the Gamepad API and the same wheel on WebHID */
function fakeBrowser(saved: string | null) {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  const sent: number[][] = [];
  const item = { usages: [1], reportSize: 8, reportCount: 7, logicalMinimum: 0, logicalMaximum: 255, isArray: false, isConstant: false };
  const device = {
    opened: false,
    vendorId: 0x0eb7,
    productId: 0x0020,
    productName: "FANATEC Wheel",
    collections: [{ usagePage: 1, usage: 4, outputReports: [{ reportId: 0, items: [item] }] }],
    open: async () => void (device.opened = true),
    close: async () => void (device.opened = false),
    sendReport: async (_id: number, data: Uint8Array) => void sent.push([...data]),
  };
  const hid = Object.assign(new EventTarget(), { getDevices: async () => [device], requestDevice: async () => [device] });
  const state = { pads: [pad(BASE, [0]), pad("Pedals", [-1, -1, 1])] };
  const globals = { window: win, document: doc, navigator: { userAgent: "Macintosh", getGamepads: () => state.pads, hid }, localStorage: { getItem: () => saved, setItem: () => {} } };
  const own = Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  const restore = () => {
    for (const [k, d] of own) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
  };
  /** Force levels sent since the last call, 0 for "slot off" */
  const levels = () => sent.splice(0).filter((b) => b[1] === 0x08).map((b) => (b[0] === 0x03 ? 0 : b[2] + 256 * b[3] - 0x8000));
  return { win, doc, sent, device, state, levels, restore };
}

test("createWheel: a saved wheel reconnects by itself, reads, and + torque pushes right, capped at the strength", async () => {
  const b = fakeBrowser(JSON.stringify({ ...SETTINGS, strength: 0.3 }));
  try {
    const wheel = createWheel({ rotation: 360 });
    await wait(20);
    assert.deepEqual(wheel.status, { connected: true, needsSetup: false, forceFeedback: "ready", message: null });
    assert.deepEqual(b.sent.at(-1), [0xf8, 0x81, 1080 & 0xff, 1080 >> 8, 0, 0, 0], "the wheel's own rotation, not the car's");
    b.state.pads = [pad(BASE, [90 / 540], [4]), pad("Pedals", [-1, 1, 1])];
    const input = wheel.read();
    near(input.steer, 0.5);
    near(input.throttle, 1);
    b.levels();
    wheel.setForce(5);
    await wait(10);
    const [right] = b.levels();
    // The driver's + is the direction the force comes from, so right is below the midpoint
    assert.ok(right < -9000 && right >= -0.3 * 0x8000 - 1, String(right));
    wheel.setForce(-0.5);
    await wait(10);
    assert.ok(b.levels()[0] > 0);
    wheel.setForce(NaN, NaN);
    await wait(10);
    assert.deepEqual(b.levels(), [0]);
    await wheel.dispose();
    assert.equal(b.device.opened, false);
  } finally {
    b.restore();
  }
});

test("createWheel: force stops on a hidden tab, a closing page, an unplug and silence; none is sent before setup", async () => {
  const b = fakeBrowser(JSON.stringify(SETTINGS));
  try {
    const wheel = createWheel();
    await wait(20);
    const drive = async () => {
      wheel.read();
      wheel.setForce(0.5);
      await wait(10);
      assert.notEqual(b.levels().at(-1), 0);
    };
    await drive();
    b.doc.hidden = true;
    b.doc.dispatchEvent(new Event("visibilitychange"));
    wheel.setForce(0.5);
    await wait(10);
    assert.equal(b.levels().at(-1), 0, "hidden");
    b.doc.hidden = false;

    await drive();
    await wait(WATCHDOG_MS + 60);
    assert.equal(b.levels().at(-1), 0, "silence");

    await drive();
    const pads = b.state.pads;
    b.state.pads = [];
    assert.equal(wheel.read().lost, true);
    await wait(10);
    assert.equal(b.levels().at(-1), 0, "unplugged");
    b.state.pads = pads;

    await drive();
    b.win.dispatchEvent(new Event("pagehide"));
    assert.ok(b.sent.some((c) => c[0] === 0xf3), "stop commands out before the handler returns");
    await wheel.dispose();
  } finally {
    b.restore();
  }

  const fresh = fakeBrowser(null);
  try {
    fresh.state.pads = [pad("FANATEC Wheel (Vendor: 0eb7 Product: 0020)", [0])];
    const wheel = createWheel();
    await wait(20);
    assert.equal(wheel.status.needsSetup, true);
    assert.equal(wheel.read().connected, false);
    wheel.setForce(1);
    await wait(10);
    assert.deepEqual(fresh.sent, []);
    await wheel.dispose();
  } finally {
    fresh.restore();
  }
});

test("createWheel: a second instance made right after dispose() gets the wheel", async () => {
  const b = fakeBrowser(JSON.stringify(SETTINGS));
  try {
    void createWheel().dispose();
    const wheel = createWheel();
    await wait(30);
    assert.equal(wheel.status.forceFeedback, "ready");
    assert.equal(b.device.opened, true);
    await wheel.dispose();
  } finally {
    b.restore();
  }
});

test("createWheel: the game calling stop() every paused frame does not end the setup screen's force test", async () => {
  const b = fakeBrowser(JSON.stringify(SETTINGS));
  try {
    const wheel = createWheel();
    await wait(20);
    // The dialog needs a real page; this is the state it puts the wheel in
    const inside = wheel as unknown as { setup: object | null; test(): Promise<void> };
    inside.setup = { close: () => {}, done: Promise.resolve() };
    void inside.test();
    await wait(150);
    b.levels();
    wheel.stop();
    await wait(60);
    assert.ok(b.levels().some((l) => l !== 0), "still pulling");
    b.doc.hidden = true;
    b.doc.dispatchEvent(new Event("visibilitychange"));
    await wait(40);
    assert.equal(b.levels().at(-1), 0, "a hidden tab does end it");
    inside.setup = null;
    await wheel.dispose();
  } finally {
    b.restore();
  }
});

test("createWheel: safe to call on a server; a wrong rotation is an error", async () => {
  const wheel = createWheel();
  assert.equal(wheel.status.connected, false);
  await wheel.dispose();
  assert.throws(() => createWheel({ rotation: Math.PI }), RangeError);
});

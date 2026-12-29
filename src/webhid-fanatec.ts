/**
 * EXPERIMENTAL force feedback over WebHID for the Fanatec bases in FANATEC_WHEELS (wheel-support.ts). They do not speak
 * HID PID: on Windows Fanatec's driver translates for them, on Linux hid-fanatecff does.
 *
 * Every byte below is a protocol fact taken from hid-fanatecff (github.com/gotzl/hid-fanatecff); the code is not. The
 * function named on each command is the one there that sends it. Not yet confirmed on a wheel.
 *
 * Transport: 7-byte commands on the base's 7-byte output report, whose id is read from the descriptor. The force is a
 * constant force in effect slot 0, streamed at the driver's own rate (at most every 2 ms, the {@link ForceWriter}'s
 * spacing).
 *
 * Not sent: the f8 09 01 06 ff … and tuning-menu requests of ftec_event_driven_init, which set up what the base reports
 * back. If a base takes these commands without moving, try those first (probe/index.html has them).
 */
import {
  bestEffort,
  defaultFfbDeps,
  errorMessage,
  ForceWriter,
  gatherReports,
  type FfbDeps,
  type HidCollectionLike,
  type HidDeviceLike,
  type SessionBase,
  type SetupResult,
} from "./webhid-ffb.js";
import { FANATEC_MIN_RANGE_DEG, type FanatecModel } from "./wheel-support.js";

/*
 * This module and webhid-ffb.ts import each other: neither may use the other's exports at the top level, only inside
 * functions.
 */

type Command = readonly number[];
const COMMAND_BYTES = 7;

/**
 * ftecff_update_slot, FF_CONSTANT in slot 0 (command 08): the level around its midpoint, 16-bit little-endian with a
 * trailing 01, or 8-bit. No force switches the slot off (03).
 *
 * Sign: `setForce` takes a PID magnitude along +X (90°); hid-fanatecff scales the level by sin(direction) = +1 there, so
 * + force → above the midpoint, as on the classic Logitech wheels.
 */
function constantForce(model: FanatecModel, level: number): Command {
  if (level === (model.highRes ? 0x8000 : 0x80)) return [0x03, 0x08, 0, 0, 0, 0, 0];
  return model.highRes ? [0x01, 0x08, level & 0xff, level >> 8, 0, 0, 0x01] : [0x01, 0x08, level, 0, 0, 0, 0];
}

/** ftecff_stop_effects: every slot off */
const STOP_ALL: Command = [0xf3, 0, 0, 0, 0, 0, 0];

/** The first command of ftec_set_range: the base's own centring spring off */
const SPRING_OFF: Command = [0xf5, 0, 0, 0, 0, 0, 0];

/** ftec_set_range */
const range = (deg: number): Command[] => [SPRING_OFF, [0xf8, 0x09, 0x01, 0x06, 0x01, 0, 0], [0xf8, 0x81, deg & 0xff, deg >> 8, 0, 0, 0]];

/** The id of the 7-byte output report the commands go out on; null on an interface without one (its 64-byte one is the tuning menu's) */
export function fanatecReportId(collections: readonly HidCollectionLike[]): number | null {
  for (const [id, { bits }] of gatherReports(collections, "outputReports")) if (bits === COMMAND_BYTES * 8) return id;
  return null;
}

function rangeDeg(model: FanatecModel, deg: number | null | undefined): number | null {
  if (typeof deg !== "number" || !Number.isFinite(deg)) return null;
  return Math.min(model.maxRangeDeg, Math.max(FANATEC_MIN_RANGE_DEG, Math.round(deg)));
}

export interface FanatecSession extends SessionBase {
  kind: "fanatec";
  model: FanatecModel;
  /** Writes one command; called directly at setup and release, else through `writer` */
  send: (c: Command) => Promise<void>;
  /** Rotation lock to lock (deg), a stream of `writer`, clamped to the model's range */
  setRange: (deg: number) => void;
  /** A range command went out, so release hands the rotation back to the base */
  rangeChanged: boolean;
}

export interface FanatecSetupOptions {
  deps?: FfbDeps;
  onFail?: (message: string, fatal: boolean) => void;
  /** Rotation to set, lock to lock (deg); null leaves the base's own */
  rotationDeg?: number | null;
}

/** What the base gets when the page lets go of it: force off, every slot off, the rotation handed back if it was changed */
function releaseCommands(model: FanatecModel, rangeChanged: boolean): Command[] {
  return [constantForce(model, model.highRes ? 0x8000 : 0x80), STOP_ALL, ...(rangeChanged ? range(model.releaseRangeDeg) : [])];
}

export const fanatecReleaseCommands = (session: FanatecSession): Command[] => releaseCommands(session.model, session.rangeChanged);

/** Connect-time setup: whatever another program left playing off, centring spring off, then the range. No force is sent. */
export async function setupFanatecDevice(
  device: HidDeviceLike,
  model: FanatecModel,
  options: FanatecSetupOptions = {}
): Promise<SetupResult<FanatecSession>> {
  const reportId = fanatecReportId(device.collections);
  if (reportId === null) {
    return { ok: false, unsupported: true, message: `This ${model.name} interface has no 7-byte output report for force feedback` };
  }
  const send = (c: Command) => device.sendReport(reportId, new Uint8Array(c));
  let opened = false;
  let rangeChanged = false;
  try {
    if (!device.opened) await device.open();
    opened = true;
    const deg = rangeDeg(model, options.rotationDeg);
    await send(STOP_ALL);
    rangeChanged = deg !== null;
    for (const c of deg === null ? [SPRING_OFF] : range(deg)) await send(c);

    const max = model.highRes ? 0xffff : 0xff;
    const writer = new ForceWriter(
      { bitOffset: 0, bitSize: model.highRes ? 16 : 8, min: 0, max, signed: false },
      (level) => send(constantForce(model, level)),
      options.deps ?? defaultFfbDeps,
      options.onFail
    );
    const session: FanatecSession = { kind: "fanatec", device, model, writer, send, rangeChanged, setRange: () => {} };
    const queueRange = writer.addChannel({
      toRaw: (v) => v,
      threshold: 1,
      initialRaw: deg,
      send: async (v) => {
        session.rangeChanged = true;
        for (const c of range(v)) await send(c);
      },
    });
    session.setRange = (v) => {
      const next = rangeDeg(model, v);
      if (next !== null) queueRange(next);
    };
    return { ok: true, session };
  } catch (e) {
    if (opened) for (const c of releaseCommands(model, rangeChanged)) await bestEffort(() => send(c));
    return { ok: false, unsupported: false, message: errorMessage(e) };
  }
}

/** Best-effort shutdown. Never throws. */
export async function teardownFanatecSession(session: FanatecSession): Promise<void> {
  await session.writer.close();
  for (const c of fanatecReleaseCommands(session)) await bestEffort(() => session.send(c));
}

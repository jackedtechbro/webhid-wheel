/**
 * From LibreCorsa (github.com/librecorsa/librecorsa) at 70b4bf7, MIT, (c) 2026 KhazP; its support table lives in the README.
 *
 * The wheels the force-feedback drivers know, by USB product id. Bases that speak USB HID PID need no entry here.
 */

export const LOGITECH_VENDOR_ID = 0x046d;

export interface LogitechClassicModel {
  productId: number;
  name: string;
  /** Five rev LEDs on the rim, set with lg4ff_set_leds (hid-lg4ff registers them for the G27 and G29 only) */
  revLeds?: boolean;
  /**
   * The constant force as new-lg4ff sends it (lg4ff_update_slot): loaded and started once, then refreshed. Without, as
   * mainline hid-lg4ff does (lg4ff_play)
   */
  slotForce?: boolean;
}

/**
 * Logitech wheels driven over WebHID with the classic Logitech commands, as Linux drivers/hid/hid-lg4ff.c drives them
 * (its lg4ff_devices table), all with lg4ff_set_range_g25, from 40 to 900°. The G923 for PlayStation is not in that
 * table: its range, spring and rev LEDs are the G29's in the out-of-tree new-lg4ff (github.com/berarma/new-lg4ff), and
 * its force commands are new-lg4ff's.
 *
 * Left out, so they get steering and pedals only: the Driving Force Pro (c298), whose firmware keeps reporting the
 * steering axis over its full range after a range change (hid-lg4ff rescales it in the driver, which the Gamepad API
 * cannot); a wheel in a compatibility mode (c294 "Driving Force EX", which a G29 can enumerate as); the G PRO, which
 * neither driver lists. The G920 and the G923 for Xbox speak HID++ and have their own list below.
 */
export const LOGITECH_CLASSIC_WHEELS: readonly LogitechClassicModel[] = [
  { productId: 0xc299, name: "G25" },
  { productId: 0xc29b, name: "G27", revLeds: true },
  { productId: 0xc29a, name: "Driving Force GT" },
  { productId: 0xc24f, name: "G29", revLeds: true },
  { productId: 0xc266, name: "G923 for PlayStation", revLeds: true, slotForce: true },
];
/**
 * The G923 for PlayStation before it is switched to PC mode (c266). The switch makes it come back as another USB device,
 * which the page would have to be granted again, so it is left to Logitech G HUB (or new-lg4ff on Linux)
 */
export const G923_PLAYSTATION_MODE_ID = 0xc267;
export const LG4FF_MIN_RANGE_DEG = 40;
export const LG4FF_MAX_RANGE_DEG = 900;

export function logitechClassicModel(vendorId: number, productId: number): LogitechClassicModel | null {
  if (vendorId !== LOGITECH_VENDOR_ID) return null;
  return LOGITECH_CLASSIC_WHEELS.find((m) => m.productId === productId) ?? null;
}

export interface LogitechHidppModel {
  productId: number;
  name: string;
}

/**
 * Logitech wheels driven over WebHID with HID++ 2.0 force feedback (feature 0x8123), as Linux
 * drivers/hid/hid-logitech-hidpp.c drives them (its HIDPP_QUIRK_CLASS_G920 entries); see webhid-logitech-hidpp.ts.
 * These are their PC-mode ids: in Xbox mode, how they start until Logitech G HUB switches them, they are not HID
 * devices and the browser cannot see them.
 *
 * Left out, so they get steering and pedals only:
 * - the G PRO (c268 / c272): no mainline driver lists it. The out-of-tree hid-logitech-dd (mescon) drives it through
 *   the RS50's own force-feedback path, not feature 0x8123, says it is expected to work rather than tested, and c272
 *   is also the RS50's id in compatibility mode;
 * - c26d, which new-lg4ff's README names next to the G923 for Xbox: most likely its Xbox-mode id, as c261 is the
 *   G920's (not a HID device); hid-logitech-hidpp's table does not list it.
 */
export const LOGITECH_HIDPP_WHEELS: readonly LogitechHidppModel[] = [
  { productId: 0xc262, name: "G920" },
  { productId: 0xc26e, name: "G923 for Xbox" },
];
/** The rotation hidpp_ff_range_store accepts (it clamps to these) */
export const HIDPP_MIN_RANGE_DEG = 180;
export const HIDPP_MAX_RANGE_DEG = 900;

export function logitechHidppModel(vendorId: number, productId: number): LogitechHidppModel | null {
  if (vendorId !== LOGITECH_VENDOR_ID) return null;
  return LOGITECH_HIDPP_WHEELS.find((m) => m.productId === productId) ?? null;
}

const nameList = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");

/** Every Logitech wheel the browser drives, classic and HID++, for copy */
export const LOGITECH_WEBHID_NAMES = nameList([...LOGITECH_CLASSIC_WHEELS, ...LOGITECH_HIDPP_WHEELS].map((m) => m.name));

export const THRUSTMASTER_VENDOR_ID = 0x044f;

/**
 * Start-up ids: a Thrustmaster wheel first shows itself as a generic "Thrustmaster FFB Wheel" without force feedback,
 * until a driver sends it a USB control request that switches it to its own id (Thrustmaster's driver on Windows; on
 * Linux hid-tminit, github.com/Kimplul/hid-tminit, whose HID id table these are, or the tmdrv tool for some wheels).
 * WebHID cannot send that request, so a wheel still on one of these gets steering and pedals only.
 */
export const THRUSTMASTER_STARTUP_PRODUCT_IDS: readonly number[] = [0xb65d, 0xb664, 0xb69c];

export interface ThrustmasterModel {
  productId: number;
  name: string;
  /** Rotation lock to lock (deg) the base takes, as hid-tmff2 clamps it (t300rs_set_range, t248_set_range, …) */
  minRangeDeg: number;
  maxRangeDeg: number;
  /**
   * Which hid-tmff2 backend drives it. "t300rs" (hid-tmt300rs.c): open is one command, close one. "t248"
   * (hid-tmt248.c, hid-tmtx.c, hid-tmtsxw.c, hid-tmtspc.c): a burst of setup packets at init, open and close are two
   * commands each. Both use the same effect commands (t300rs_upload_effect and the rest)
   */
  backend: "t300rs" | "t248";
  /** Data bytes of the command report: 63, or 31 for the T300RS in PS4 mode (T300RS_PS4_BUFFER_LENGTH) */
  reportBytes: 63 | 31;
}

/**
 * Thrustmaster belt bases driven over WebHID with the commands of the out-of-tree Linux driver hid-tmff2
 * (github.com/Kimplul/hid-tmff2), by the product ids in its tmff2_devices table. The T-GT II reuses the T300RS id
 * and the T128 the T248's, so they get the same driver.
 *
 * Left out, so they get steering and pedals only: the T150 and TMX (0xb677, 0xb67f), which take a different command set (the
 * Linux driver for them is scarburato's t150_driver: no 0x60 command report, an effect loaded in three packets, an
 * 8-bit force); the T500RS and any Thrustmaster id hid-tmff2 does not list; a wheel still on a start-up id
 * ({@link THRUSTMASTER_STARTUP_PRODUCT_IDS}).
 */
export const THRUSTMASTER_WHEELS: readonly ThrustmasterModel[] = [
  { productId: 0xb66e, name: "T300RS or T-GT II", minRangeDeg: 40, maxRangeDeg: 1080, backend: "t300rs", reportBytes: 63 },
  { productId: 0xb66f, name: "T300RS (F1 mode)", minRangeDeg: 40, maxRangeDeg: 1080, backend: "t300rs", reportBytes: 63 },
  { productId: 0xb66d, name: "T300RS (PS4 mode)", minRangeDeg: 40, maxRangeDeg: 1080, backend: "t300rs", reportBytes: 31 },
  { productId: 0xb696, name: "T248 or T128", minRangeDeg: 140, maxRangeDeg: 900, backend: "t248", reportBytes: 63 },
  { productId: 0xb669, name: "TX", minRangeDeg: 140, maxRangeDeg: 900, backend: "t248", reportBytes: 63 },
  { productId: 0xb692, name: "TS-XW", minRangeDeg: 140, maxRangeDeg: 1080, backend: "t248", reportBytes: 63 },
  { productId: 0xb689, name: "TS-PC Racer", minRangeDeg: 140, maxRangeDeg: 1080, backend: "t248", reportBytes: 63 },
];

export function thrustmasterModel(vendorId: number, productId: number): ThrustmasterModel | null {
  if (vendorId !== THRUSTMASTER_VENDOR_ID) return null;
  return THRUSTMASTER_WHEELS.find((m) => m.productId === productId) ?? null;
}

/** "T300RS, T-GT II, T248, TX, TS-XW and TS-PC": the wheels the Thrustmaster driver is written for, for copy */
export const THRUSTMASTER_NAMES = "T300RS, T-GT II, T248, TX, TS-XW and TS-PC";

export const FANATEC_VENDOR_ID = 0x0eb7;

export interface FanatecModel {
  productId: number;
  name: string;
  drive: "direct_drive" | "belt_gear";
  /** The constant force is 16-bit; 8-bit without */
  highRes: boolean;
  /** Rotation lock to lock (deg) */
  maxRangeDeg: number;
  /** Range value that hands the rotation back to the base's own tuning menu ("auto"), or the full range on a base without one */
  releaseRangeDeg: number;
}

/**
 * Fanatec bases, by the ids, force resolution and ranges in the out-of-tree Linux driver hid-fanatecff
 * (github.com/gotzl/hid-fanatecff). These are PC-mode ids (red LED). A direct-drive base in its compatibility mode
 * (yellow LED) shows up as 0004, a ClubSport V2.5, and is driven as one.
 */
export const FANATEC_WHEELS: readonly FanatecModel[] = [
  { productId: 0x0020, name: "CSL DD, GT DD Pro or ClubSport DD", drive: "direct_drive", highRes: true, maxRangeDeg: 2520, releaseRangeDeg: 2530 },
  { productId: 0x0006, name: "Podium DD1", drive: "direct_drive", highRes: true, maxRangeDeg: 2520, releaseRangeDeg: 2530 },
  { productId: 0x0007, name: "Podium DD2", drive: "direct_drive", highRes: true, maxRangeDeg: 2520, releaseRangeDeg: 2530 },
  { productId: 0x0e03, name: "CSL Elite", drive: "belt_gear", highRes: true, maxRangeDeg: 1080, releaseRangeDeg: 1090 },
  { productId: 0x0005, name: "CSL Elite PS4", drive: "belt_gear", highRes: true, maxRangeDeg: 1080, releaseRangeDeg: 1090 },
  { productId: 0x0001, name: "ClubSport V2", drive: "belt_gear", highRes: false, maxRangeDeg: 900, releaseRangeDeg: 900 },
  { productId: 0x0004, name: "ClubSport V2.5", drive: "belt_gear", highRes: false, maxRangeDeg: 900, releaseRangeDeg: 900 },
  { productId: 0x0011, name: "CSR Elite", drive: "belt_gear", highRes: false, maxRangeDeg: 900, releaseRangeDeg: 900 },
];
export const FANATEC_MIN_RANGE_DEG = 90;

export function fanatecModel(vendorId: number, productId: number): FanatecModel | null {
  if (vendorId !== FANATEC_VENDOR_ID) return null;
  return FANATEC_WHEELS.find((m) => m.productId === productId) ?? null;
}

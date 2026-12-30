/** The video's timeline: every picture is worked out from its time alone, so render.mjs can record it frame by frame. */
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import fanatec from "../../src/webhid-fanatec.ts?raw";
import driver from "../../src/webhid-ffb.ts?raw";
import { createMirror, EYES } from "../cockpit.js";
import { createInstruments } from "../instruments.js";
import { heightAt } from "../track.js";
import { createCarModel, createWorld } from "../world.js";
import { drive } from "./drive.js";
import { createSoundtrack } from "./soundtrack.js";
import { createStudio, FACING, PAGE, RED, YELLOW } from "./studio.js";

// ---- What it says ----

const DEVICES = [
  ["Fanatec", ["GT DD Pro", "CSL DD", "ClubSport DD", "Podium DD1 / DD2", "CSL Elite", "ClubSport V2 / V2.5", "CSR Elite"]],
  ["Logitech", ["G923", "G920", "G29", "G27", "G25", "Driving Force GT"]],
  ["Thrustmaster", ["T300RS", "T-GT II", "T248", "TX", "TS-XW", "TS-PC"]],
  ["USB force feedback", ["MOZA", "Simucube", "VRS"]],
];

// ---- When it happens (seconds; the music is 120 beats a minute, so every cut is on a beat) ----

export const LENGTH = 29;
const FPS = 60;
const [PLUG, PEDALS_IN, WHEEL_IN, GO, PEDAL_SHOT, FORCE_SHOT, CHASE, INSIDE, LIST, CARD, LOGO] = [4, 6.5, 7.5, 8, 10, 12, 14, 16, 18, 22, 26];
const cues = { PLUG, PEDALS_IN, WHEEL_IN, GO, CHASE, INSIDE, LIST, CARD, LOGO, LENGTH };

const W = 1920;
const H = 1080;
/** The Six Seven Labs mark, in the off-white of their site's dark theme */
const mark = document.createElement("canvas");
{
  const image = Object.assign(new Image(), { src: new URL("sixsevenlabs.png", import.meta.url).href });
  await image.decode();
  Object.assign(mark, { width: image.width, height: image.height });
  const m = mark.getContext("2d");
  m.drawImage(image, 0, 0);
  m.globalCompositeOperation = "source-in";
  m.fillStyle = "#ededed";
  m.fillRect(0, 0, mark.width, mark.height);
}
const film = document.getElementById("film");
const g = film.getContext("2d");
const FONT = '"Avenir Next Condensed", sans-serif';
const MONO = "Menlo, monospace";
const WHITE = "#f2efe8";

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
/** 0..1 while `t` goes from `a` to `b` */
const part = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const smooth = (k) => k * k * (3 - 2 * k);
const out = (k) => 1 - (1 - k) ** 4;

// The dashboard's lights flash by the clock: give them the video's
let now = 0;
performance.now = () => now * 1000;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;

// ---- The game ----

const world = createWorld(renderer);
const instruments = createInstruments(document.createElement("canvas"));
const mirror = createMirror();
const model = createCarModel(instruments, mirror.texture);
world.scene.add(model.object);
const eye = new THREE.PerspectiveCamera(58, W / H, 0.08, 5000);
const page = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
page.texture.generateMipmaps = true;
page.texture.minFilter = THREE.LinearMipmapLinearFilter;
page.texture.anisotropy = 16;

const log = drive(100, 40, 34);
/** Seconds into that drive. The full-screen shots pick its fastest straight and its tightest corner */
function driveTime(t) {
  if (t < CHASE) return 9.7 + (t - GO);
  if (t < INSIDE) return 2.3 + (t - CHASE);
  if (t < LIST) return 20 + (t - INSIDE);
  return 22 + (t - LIST);
}
function stateAt(t) {
  const at = clamp(driveTime(Math.max(t, GO)) * 120, 0, log.length - 2);
  const i = Math.floor(at);
  const f = at - i;
  const [a, b] = [log[i], log[i + 1]];
  const mix = (p, q) => Object.fromEntries(Object.keys(p).map((k) => [k, k === "gear" ? p[k] : lerp(p[k], q[k], f)]));
  return { car: mix(a.car, b.car), controls: mix(a.controls, b.controls), slopes: mix(a.slopes, b.slopes), rough: a.rough };
}

const look = new THREE.Vector3();
let heading = null;
let gaze = 0;
function gameCamera(s, inside, dt, cut) {
  const { car } = s;
  if (cut || heading === null) [heading, gaze] = [car.heading, car.steerAngle * 1.6];
  if (inside) {
    model.object.updateMatrixWorld(true);
    gaze += (car.steerAngle * 1.6 - gaze) * Math.min(1, dt * 4);
    const [x, y, z] = EYES;
    const buzz = Math.sin(now * 97) * (s.rough * 0.0035 + 0.0006);
    eye.position.copy(model.body.localToWorld(look.set(x - car.ay * 0.0022, y + buzz, z - car.ax * 0.0024)));
    eye.up.set(0, 1, 0).applyQuaternion(model.object.quaternion);
    eye.lookAt(model.body.localToWorld(look.set(x * 0.8 + gaze, y - 0.55, z + 10)));
    eye.fov = 70;
  } else {
    heading += Math.atan2(Math.sin(car.heading - heading), Math.cos(car.heading - heading)) * Math.min(1, dt * 7);
    const back = 5.2 + car.vx * 0.016;
    const x = car.x - Math.sin(heading) * back;
    const z = car.z - Math.cos(heading) * back;
    eye.position.set(x, Math.max(heightAt(x, z) + 0.6, heightAt(car.x, car.z) + 1.7) + Math.sin(now * 61) * car.vx * 0.00018, z);
    eye.up.set(0, 1, 0);
    eye.lookAt(look.set(car.x + Math.sin(heading) * 4, heightAt(car.x, car.z) + 0.95, car.z + Math.cos(heading) * 4));
    eye.fov = 58 + Math.min(14, car.vx * 0.2);
  }
  eye.updateProjectionMatrix();
}

// ---- The garage ----

const studio = createStudio(renderer, page.texture, `${fanatec}\n${driver}`);
const view = new THREE.PerspectiveCamera(35, W / H, 0.05, 60);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(studio.scene, view));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.42, 0.5, 1.5));
composer.addPass(new OutputPass());

/** [from, position, target, position at the end, target at the end, end] */
const SHOTS = [
  [0, [-0.25, 1.9, 1.95], [-0.62, 1.7, 0], [-0.05, 1.82, 1.72], [-0.55, 1.68, 0], PLUG],
  [PLUG, [5.2, 2.0, 3.9], [0.45, 1.12, -0.5], [4.3, 1.75, 4.1], [0.5, 1.12, -0.6], GO],
  [GO, [1.35, 2.25, 2.2], [0.35, 1.7, -0.9], [0.95, 2.2, 2.3], [0.4, 1.7, -0.9], PEDAL_SHOT],
  [PEDAL_SHOT, [2.75, 1.5, 0.35], [0.68, 1.08, -1.6], [2.4, 1.3, 0.6], [0.66, 1.02, -1.6], FORCE_SHOT],
  [FORCE_SHOT, [2.0, 1.75, 1.35], [0.5, 1.42, -0.9], [1.75, 1.62, 1.4], [0.5, 1.42, -0.9], CHASE],
  [LIST, [4.8, 1.8, 4.4], [0.4, 1.35, -0.6], [5.4, 1.9, 4.6], [0.4, 1.35, -0.6], LENGTH],
];
const from = new THREE.Vector3();
const to = new THREE.Vector3();
function studioCamera(t, force) {
  const [start, p0, t0, p1, t1, end] = SHOTS.findLast((s) => t >= s[0]);
  const k = lerp(part(t, start, end), smooth(part(t, start, end)), 0.4);
  view.position.set(...p0).lerp(from.set(...p1), k);
  to.set(...t0).lerp(from.set(...t1), k);
  // Into the browser, where it becomes the whole picture, and back out
  const dive = t < CHASE ? part(t, CHASE - 0.5, CHASE) ** 3 : 1 - smooth(part(t, LIST, LIST + 0.9));
  view.position.lerp(from.copy(PAGE).addScaledVector(FACING, 3.76), dive);
  to.lerp(PAGE, dive);
  const knock = Math.max(...[PEDALS_IN, WHEEL_IN, GO].map((c) => (t >= c ? Math.exp(-(t - c) * 9) : 0))) + force * 0.12;
  view.position.x += Math.sin(t * 83) * 0.012 * knock;
  view.position.y += Math.sin(t * 97) * 0.016 * knock + Math.sin(t * 1.3) * 0.006;
  view.lookAt(to);
}

function drawStudio(t, s) {
  const { wheel, pedals, browser, wall, cables, scene } = studio;
  const wheelOn = t >= WHEEL_IN;
  const running = t >= GO;
  // Force on the rim, and the tremble it makes
  const force = running ? s.car.steeringTorque : 0;
  const strong = t >= FORCE_SHOT ? 1 : 0;
  const shake = running ? Math.sin(t * 140) * Math.abs(force) * (0.004 + strong * 0.012) : 0;
  // Before the game starts: it turns slowly for the camera, then centres itself as it connects
  const idle = Math.sin(t * 0.9 + 0.4) * 0.35 * (1 - smooth(part(t, WHEEL_IN - 0.3, WHEEL_IN)));
  const rim = running ? THREE.MathUtils.degToRad(s.controls.steer * 270) * smooth(part(t, GO, GO + 0.35)) : idle;
  wheel.update(s.car, rim + shake, wheelOn ? 1 : 0, part(t, WHEEL_IN, WHEEL_IN + 0.5), running ? force : 0);
  const rest = { clutch: 0, brake: 0, throttle: 0 };
  // A stab at each pedal as they connect
  if (!running) for (const [i, name] of ["clutch", "brake", "throttle"].entries()) rest[name] = Math.sin(Math.PI * part(t, PEDALS_IN + 0.1 + i * 0.12, PEDALS_IN + 0.5 + i * 0.12)) * 0.9;
  pedals.update(running ? s.controls : rest, t >= PEDALS_IN ? 1 : 0);

  browser.object.visible = t >= PLUG;
  // The close-ups look from where the driver sits
  for (const o of studio.seat) o.visible = (t >= PLUG && t < GO) || t >= LIST;
  wall.update(t, part(t, 3.55, PLUG) ** 2, 1);
  const typed = Math.floor(part(t, PLUG + 0.3, PLUG + 2.9) * 116);
  const toast = (at) => out(part(t, at + 0.05, at + 0.35));
  browser.update(typed, t < PLUG + 2.9 || t % 0.5 < 0.3, [["Pedals connected", toast(PEDALS_IN)], ["Wheel connected", toast(WHEEL_IN)]], out(part(t, GO, GO + 0.25)), running ? Math.exp(-(t - GO) * 6) : 0);

  const fly = (end) => (t < PLUG ? 0 : 0.04 + 0.96 * smooth(part(t, end - 1.7, end) ** 1.4));
  const input = running ? 1 : 0;
  cables.pedals.update(fly(PEDALS_IN), t - PEDALS_IN, input, 0, t);
  // One story a shot: the steering, then the pedals, then the force coming back
  cables.wheel.update(fly(WHEEL_IN), t - WHEEL_IN, t >= PEDAL_SHOT && t < CHASE ? 0 : input, strong ? 0.75 + Math.abs(force) * 0.25 : 0, t);
  studioCamera(t, Math.abs(force) * strong);
  renderer.toneMappingExposure = 1;
  scene.updateMatrixWorld();
  composer.render();
}

// ---- Words ----

function type(text, x, y, size, { colour = WHITE, align = "left", weight = 800, italic = true, font = FONT, alpha = 1 } = {}) {
  g.save();
  g.globalAlpha *= alpha;
  g.font = `${italic ? "italic " : ""}${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = "alphabetic";
  g.fillStyle = colour;
  g.fillText(text, x, y);
  const width = g.measureText(text).width;
  g.restore();
  return width;
}

/** Slides up from behind an edge */
function rise(t, at, text, x, y, size, options = {}) {
  const k = out(part(t, at, at + 0.28));
  if (t < at) return;
  g.save();
  g.beginPath();
  g.rect(0, y - size * 0.95, W, size * 1.22);
  g.clip();
  type(text, x, y + (1 - k) * size * 1.2, size, options);
  g.restore();
}

/** Hits the screen: starts big, lands in place. `at` 0 is already there, so the video's still picture says something */
function slam(t, at, text, x, y, size, options) {
  if (t < at) return;
  const k = at === 0 ? 1 : out(part(t, at, at + 0.16));
  g.save();
  g.translate(x, y);
  g.scale(1 + (1 - k) * 0.5, 1 + (1 - k) * 0.5);
  type(text, 0, 0, size, { ...options, alpha: k });
  g.restore();
}

function shade(x0, y0, x1, y1, strength) {
  const s = g.createLinearGradient(x0, y0, x1, y1);
  s.addColorStop(0, `rgba(5,6,7,${strength})`);
  s.addColorStop(1, "rgba(5,6,7,0)");
  g.fillStyle = s;
  g.fillRect(0, 0, W, H);
}

const signed = (v) => (v < 0 ? "-" : "+") + Math.abs(v).toFixed(2);

function words(t, s) {
  if (t < PLUG) {
    shade(0, 0, 1500, 0, 0.75);
    const leave = part(t, 3.55, PLUG) ** 2;
    g.save();
    g.globalAlpha = 1 - leave;
    g.translate(-leave * 300, 0);
    slam(t, 0, "STOP BUILDING", 110, 305, 218);
    slam(t, 0.5, "WHEEL + PEDAL", 110, 510, 218);
    slam(t, 0.75, "SUPPORT", 110, 715, 218);
    slam(t, 1.5, "FROM SCRATCH", 110, 920, 218, { colour: RED });
    // Struck out
    const strike = out(part(t, 2.5, 2.75));
    if (strike > 0) {
      g.fillStyle = WHITE;
      g.fillRect(85, 838, 1450 * strike, 20);
    }
    g.restore();
  } else if (t < GO) {
    const leave = part(t, GO - 0.12, GO);
    g.globalAlpha = 1 - leave;
    rise(t, PLUG + 0.1, "USE", 850, 1010, 125);
    rise(t, PLUG + 0.35, "webhid-wheel", 1068, 1010, 125, { colour: YELLOW });
    g.globalAlpha = 1;
  } else if (t < CHASE) {
    const { steer, throttle, brake } = s.controls;
    const [at, title, code, value, colour] =
      t < PEDAL_SHOT
        ? [GO, "STEERING", "input.steer", signed(steer), YELLOW]
        : t < FORCE_SHOT
          ? [PEDAL_SHOT, "PEDALS", brake > 0.03 ? "input.brake" : "input.throttle", (brake > 0.03 ? brake : throttle).toFixed(2), brake > 0.03 ? RED : YELLOW]
          : [FORCE_SHOT, "FORCE FEEDBACK", "wheel.setForce", `(${signed(s.car.steeringTorque)})`, RED];
    g.globalAlpha = 1 - part(t, CHASE - 0.35, CHASE - 0.15);
    const x = W - 110;
    // Only behind the words: the wheel and the pedals stay lit
    shade(W, H, W - 620, 420, 0.9);
    rise(t, at, title, x, 900, title.length > 9 ? 160 : 190, { align: "right" });
    if (t > at + 0.12) {
      g.font = `600 58px ${MONO}`;
      const line = title === "FORCE FEEDBACK" ? code + value : `${code}  ${value}`;
      const start = x - g.measureText(line).width;
      const name = type(code, start, 985, 58, { font: MONO, italic: false, weight: 600, colour: WHITE });
      type(title === "FORCE FEEDBACK" ? value : `  ${value}`, start + name, 985, 58, { font: MONO, italic: false, weight: 600, colour });
    }
    g.globalAlpha = 1;
  } else if (t < LIST) {
    if (t < INSIDE) {
      shade(0, H, 0, 620, 0.8);
      rise(t, CHASE + 0.1, "IN YOUR BROWSER GAME", 110, 965, 165);
    } else {
      // At the top, clear of the steering wheel
      shade(0, 0, 0, 480, 0.85);
      rise(t, INSIDE + 0.1, "ANY FRAMEWORK", 110, 235, 165);
    }
  } else if (t < CARD) {
    g.fillStyle = `rgba(5,6,7,${0.84 * part(t, LIST, LIST + 0.25)})`;
    g.fillRect(0, 0, W, H);
    rise(t, LIST, "PLANNED SUPPORTED DEVICES", 110, 218, 134);
    const columns = [110, 610, 1040, 1440];
    DEVICES.forEach(([brand, names], c) => {
      const at = LIST + 0.25 + c * 0.125;
      const k = out(part(t, at, at + 0.35));
      g.save();
      g.globalAlpha = k;
      g.translate(0, (1 - k) * 40);
      type(brand, columns[c], 345, 54, { colour: YELLOW, weight: 700, italic: false });
      names.forEach((name, i) => type(name, columns[c], 440 + i * 84, 58, { weight: 600, italic: false }));
      g.restore();
    });
  } else if (t >= LOGO) {
    const k = out(part(t, LOGO, LOGO + 0.5));
    g.fillStyle = "#0a0a0a";
    g.fillRect(0, 0, W, H);
    const w = 520 * lerp(0.9, 1, k) * lerp(1, 1.03, part(t, LOGO, LENGTH));
    const h = (w * mark.height) / mark.width;
    g.save();
    // Drawn on from left to right, the way it is written
    g.beginPath();
    g.rect(0, 0, W / 2 - 300 + 600 * smooth(part(t, LOGO, LOGO + 0.45)), H);
    g.clip();
    g.drawImage(mark, (W - w) / 2, 470 - h / 2, w, h);
    g.restore();
    type("sixsevenlabs.si", W / 2, 860, 72, { align: "center", weight: 600, italic: false, font: "system-ui, sans-serif", colour: "#ededed", alpha: part(t, LOGO + 0.4, LOGO + 0.7) });
  } else {
    g.fillStyle = `rgba(5,6,7,${lerp(0.84, 0.8, part(t, CARD, CARD + 0.3))})`;
    g.fillRect(0, 0, W, H);
    slam(t, CARD, "webhid-wheel", W / 2, 400, 250, { colour: YELLOW, align: "center" });
    rise(t, CARD + 0.4, "Steering, pedals and force feedback for browser games", W / 2, 535, 66, { align: "center", weight: 600, italic: false });
    const k = out(part(t, CARD + 0.75, CARD + 1.05));
    if (k > 0) {
      g.save();
      g.globalAlpha = k;
      g.fillStyle = "#1c2024";
      g.beginPath();
      g.roundRect(W / 2 - 560, 625, 1120, 136, 22);
      g.fill();
      type("npm install webhid-wheel", W / 2, 715, 66, { align: "center", weight: 600, italic: false, font: MONO });
      type("github.com/jackedtechbro/webhid-wheel", W / 2, 860, 56, { align: "center", weight: 600, italic: false });
      type("Open source (MIT)   |   Force feedback in Chrome and Edge", W / 2, 940, 46, { align: "center", weight: 500, italic: false, colour: "#a9afb4" });
      g.restore();
    }
  }
  // Cuts land with a flash; the last second fades out
  const cut = Math.max(...[PLUG, CHASE, INSIDE, LIST].map((c) => (t >= c ? Math.exp(-(t - c) * 16) : 0)));
  if (cut > 0.02) {
    g.fillStyle = `rgba(255,244,225,${cut * 0.5})`;
    g.fillRect(0, 0, W, H);
  }
  const end = part(t, LENGTH - 0.5, LENGTH - 0.05);
  if (end > 0) {
    g.fillStyle = `rgba(0,0,0,${end})`;
    g.fillRect(0, 0, W, H);
  }
}

// ---- One picture ----

let previous = -1;
function frame(t) {
  now = t;
  const s = stateAt(t);
  const dt = Math.max(0, Math.min(0.05, t - previous));
  const cut = t < previous || t - previous > 0.1 || [GO, CHASE, INSIDE, LIST].some((c) => previous < c && t >= c);
  previous = t;
  const full = t >= CHASE && t < LIST;
  const inside = t >= INSIDE && t < LIST;

  if (t >= GO) {
    // A cut jumps to another part of the lap: the needles go straight to their new values
    instruments.draw(s.car, true, cut ? 1 : dt);
    model.inside(inside);
    model.update(s.car, s.slopes, THREE.MathUtils.degToRad(s.controls.steer * 270), s.controls.brake > 0.05, dt);
    world.follow(model.object.position);
    gameCamera(s, inside, dt, cut);
    if (inside) mirror.render(renderer, world.scene, model.object);
    renderer.toneMappingExposure = 0.5;
    renderer.setRenderTarget(full ? null : page);
    renderer.render(world.scene, eye);
    renderer.setRenderTarget(null);
  }
  if (!full && t < LOGO) drawStudio(t, s);
  g.globalAlpha = 1;
  g.drawImage(renderer.domElement, 0, 0);
  words(t, s);
}

// ---- Show it, or record it ----

const query = new URLSearchParams(location.search);
const send = (path, body) => fetch(path, { method: "POST", body }).then((r) => {
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
});
const still = (name) => new Promise((done) => film.toBlob(done, "image/jpeg", 0.97)).then((b) => send(`/video/${name}.jpg`, b));

if (query.has("render")) {
  try {
    frame(0); // warms up shaders and textures
    const stills = query.get("render");
    if (stills) {
      for (const t of stills.split(",").map(Number)) {
        // Run up to it, so whatever trails has settled
        for (let k = 12; k >= 0; k--) frame(Math.max(0, t - k / FPS));
        await still(`still-${t.toFixed(2)}`);
      }
    } else {
      // Nothing carries over a cut, so render.mjs can have each part made at the same time
      const [a, b] = [[0, GO], [GO, CHASE], [CHASE, LIST], [LIST, LENGTH]][query.get("part")];
      if (a === 0) await send("/video/sound.wav", await createSoundtrack(cues, stateAt));
      for (let i = a * FPS; i < b * FPS; i++) {
        frame(i / FPS);
        await still(String(i).padStart(5, "0"));
      }
    }
    await send("/video/done", "");
  } catch (e) {
    await send("/video/failed", String(e?.stack ?? e));
  }
} else if (query.has("t")) {
  frame(Number(query.get("t")));
} else {
  const start = Date.now();
  renderer.setAnimationLoop(() => frame(((Date.now() - start) / 1000) % LENGTH));
}

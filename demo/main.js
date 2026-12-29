/** The game loop: reads the wheel or the keyboard, moves the car, sends the force back, draws. */
import * as THREE from "three";
import { createWheel } from "webhid-wheel";
import { autoShift, createCar, keyboardSteer, shift, stepCar } from "./car.js";
import { createMirror, EYES } from "./cockpit.js";
import { createInstruments } from "./instruments.js";
import { createSound } from "./sound.js";
import { collide, createGround, heightAt, path } from "./track.js";
import { createCarModel, createWorld, START } from "./world.js";

const $ = (id) => document.getElementById(id);

// ---- 1. The wheel: this, wheel.read() and wheel.setForce() below are all a game needs ----

/** Degrees this car's steering wheel turns, lock to lock */
const ROTATION = 540;
const wheel = createWheel({ rotation: ROTATION });
$("setup").onclick = async (e) => {
  e.currentTarget.blur();
  keys.clear();
  settingUp = true;
  sound.pause(true);
  await wheel.openSetup();
  settingUp = false;
  sound.pause(paused);
};

// ---- 2. The keyboard ----

const keys = new Set();
const held = (...codes) => codes.some((c) => keys.has(c));
const SHIFT_UP = ["ShiftLeft", "ShiftRight", "KeyE"];
const SHIFT_DOWN = ["ControlLeft", "ControlRight", "KeyQ"];
const DRIVING = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
addEventListener("keydown", (e) => {
  if (e.metaKey || e.altKey) return;
  // Ctrl is a gear key here: Ctrl+S and Ctrl+D must not save or bookmark the page
  if (DRIVING.includes(e.code)) e.preventDefault();
  if (e.code === "Escape" || e.code === "KeyP") return e.repeat || pause(!paused);
  if (paused) return;
  keys.add(e.code);
  if (e.repeat) return;
  if (SHIFT_UP.includes(e.code)) changeGear(1);
  if (SHIFT_DOWN.includes(e.code)) changeGear(-1);
  if (e.code === "KeyT") {
    automatic = !automatic;
    if (automatic && car.gear < 1) car.gear = 1;
  }
  if (e.code === "KeyC") camera.next();
  if (e.code === "KeyR") backToTrack();
  if (e.code === "KeyM") sound.toggle();
  if (e.code === "KeyH") document.body.classList.toggle("clean");
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
// On Windows and Linux Ctrl+W closes the tab and no page can block it, only ask first
addEventListener("beforeunload", (e) => {
  if (held("ControlLeft", "ControlRight")) e.preventDefault();
});

// ---- 3. The game ----

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 0.5;
renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
document.body.prepend(renderer.domElement);
const world = createWorld(renderer);
const instruments = createInstruments($("dials"));
const mirror = createMirror();
const model = createCarModel(instruments, mirror.texture);
world.scene.add(model.object);
const sound = createSound();

const headingAt = (i) => Math.atan2(path[i].dx, path[i].dz);
const GRID = START - 14;
let car = createCar(path[GRID].x, path[GRID].z, headingAt(GRID));
let ground = createGround();
let automatic = true;
let keySteer = 0;
let jolt = 0;
let slopes = ground.at(car.x, car.z);
let paused = false;
let settingUp = false;

function pause(on, why = "") {
  paused = on;
  keys.clear();
  $("why").textContent = why;
  $("pause").hidden = !on;
  document.body.classList.toggle("paused", on);
  if (on) {
    wheel.stop();
    $("resume").focus();
  } else $("resume").blur();
  sound.pause(on);
}
$("resume").onclick = () => pause(false);
document.addEventListener("visibilitychange", () => document.hidden && pause(true));

function changeGear(by) {
  automatic = false;
  shift(car, by);
}

function backToTrack() {
  const { index } = ground;
  car = createCar(path[index].x, path[index].z, headingAt(index));
  ground = createGround();
  slopes = ground.at(car.x, car.z);
  lap.void();
}

/** What the driver wants, from whichever device they are using */
function readControls(dt) {
  const input = wheel.read();
  if (input.lost) pause(true, "The wheel was unplugged. Plug it back in, or carry on with the keyboard.");
  const gas = held("KeyW", "ArrowUp") ? 1 : 0;
  const brake = held("KeyS", "ArrowDown") ? 1 : 0;
  const turn = (held("KeyD", "ArrowRight") ? 1 : 0) - (held("KeyA", "ArrowLeft") ? 1 : 0);

  // A driving key takes over from the wheel for as long as it is held
  if (input.connected && !held(...DRIVING)) {
    keySteer = input.steer;
    if (input.pressed.has("shiftUp")) changeGear(1);
    if (input.pressed.has("shiftDown")) changeGear(-1);
    return { source: "wheel", steer: input.steer, throttle: input.throttle, brake: input.brake, clutch: input.clutch };
  }
  keySteer = keyboardSteer(car, keySteer, turn, dt);
  // With automatic gears, holding the brake at a standstill backs up
  if (automatic) {
    if (car.gear > 0 && brake && !gas && car.vx < 0.4) car.gear = -1;
    else if (car.gear < 0 && gas && car.vx > -0.5) car.gear = 1;
  }
  const backing = automatic && car.gear < 0;
  return { source: "keyboard", steer: keySteer, throttle: backing ? brake : gas, brake: backing ? gas : brake, clutch: 0 };
}

function update(dt) {
  const controls = readControls(dt);
  if (automatic) autoShift(car, controls.throttle);
  stepCar(car, controls, dt, (x, z) => (slopes = ground.at(x, z)));
  const hit = collide(car, ground);
  if (hit > 1) {
    jolt = Math.min(1, hit / 8);
    sound.thud(jolt);
  }
  jolt = Math.max(0, jolt - dt * 3);
  lap.update(dt);

  // Force feedback: the tyres' own torque, and a buzz for kerbs, grass and knocks
  const rolling = Math.min(1, Math.abs(car.vx) / 12);
  const rough = Math.max(...[ground.left, ground.right].map((s) => ({ road: 0, kerb: 0.7, grass: 0.45 })[s]));
  const vibration = Math.max(jolt, rough * rolling);
  // Nobody is holding the wheel while the keyboard drives
  if (controls.source === "wheel") wheel.setForce(car.steeringTorque, vibration);
  else if (wheel.status.connected) wheel.setForce(0);

  const rim = (controls.steer * ROTATION) / 2;
  model.update(car, slopes, THREE.MathUtils.degToRad(rim), controls.brake > 0.05, dt);
  sound.update(car, controls.throttle, rough * rolling);
  return { ...controls, rim, shake: vibration };
}

// ---- 4. Laps ----

const lap = (() => {
  const KEY = "webhid-wheel-demo-best";
  const show = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;
  const read = () => {
    try {
      return Number(localStorage.getItem(KEY)) || null;
    } catch {
      return null;
    }
  };
  let best = read();
  let time = null;
  let previous = GRID;
  let quarters = new Set();
  if (best) $("best").textContent = show(best);
  return {
    void() {
      time = null;
      quarters = new Set();
      $("lap").textContent = "0:00.00";
    },
    update(dt) {
      const i = ground.index;
      const past = (k) => (k - START + path.length) % path.length;
      if (time !== null) time += dt;
      quarters.add(Math.floor((past(i) / path.length) * 4));
      // Over the line, forwards
      if (past(previous) > path.length * 0.9 && past(i) < path.length * 0.1) {
        if (time !== null && quarters.size === 4) {
          $("last").textContent = show(time);
          if (!best || time < best) {
            best = time;
            $("best").textContent = show(best);
            say("Best lap");
            try {
              localStorage.setItem(KEY, String(best));
            } catch {
              // storage is blocked: the best lap lasts for this visit
            }
          }
        }
        time = 0;
        quarters = new Set([0]);
      }
      previous = i;
      if (time !== null) $("lap").textContent = show(time);
    },
  };
})();

// ---- 5. Camera ----

const camera = (() => {
  const view = new THREE.PerspectiveCamera(60, 1, 0.08, 5000);
  const VIEWS = ["chase", "cockpit", "hood"];
  let mode = 0;
  let heading = car.heading;
  const target = new THREE.Vector3();
  /** The driver's head: thrown about a little by braking, corners and bumps */
  const head = new THREE.Vector3();
  const push = new THREE.Vector3();
  let look = 0;
  return {
    view,
    get inside() {
      return VIEWS[mode] === "cockpit";
    },
    next() {
      mode = (mode + 1) % VIEWS.length;
      model.inside(this.inside);
      document.body.classList.toggle("cockpit", this.inside);
    },
    update(dt, shake) {
      const name = VIEWS[mode];
      const speed = Math.abs(car.vx);
      if (name === "chase") {
        // Trails the way the car is going, so a slide shows
        const drift = Math.abs(car.vx) > 3 ? Math.atan2(car.vy, Math.abs(car.vx)) : 0;
        const want = car.heading + drift * 0.6;
        heading += Math.atan2(Math.sin(want - heading), Math.cos(want - heading)) * Math.min(1, dt * 7);
        const back = 5.6 + speed * 0.018;
        const x = car.x - Math.sin(heading) * back;
        const z = car.z - Math.cos(heading) * back;
        view.position.set(x, Math.max(heightAt(x, z) + 0.6, heightAt(car.x, car.z) + 1.95), z);
        target.set(car.x + Math.sin(heading) * 4, heightAt(car.x, car.z) + 0.95, car.z + Math.cos(heading) * 4);
        view.up.set(0, 1, 0);
        view.lookAt(target);
      } else {
        model.object.updateMatrixWorld(true);
        const [px, py, pz] = name === "cockpit" ? EYES : [0, 1.02, 0.85];
        const t = performance.now() / 1000;
        const buzz = paused ? 0 : shake * 0.0035 + (speed / 80) ** 2 * 0.0009;
        push.set(-car.ay * 0.0022, Math.abs(car.ax) * -0.0004, -car.ax * 0.0024).clampLength(0, 0.045);
        head.lerp(push, Math.min(1, dt * 6));
        // Eyes go into the corner before the car does
        look += (car.steerAngle * 1.6 - look) * Math.min(1, dt * 4);
        const [hx, hy, hz] = [px + head.x + Math.sin(t * 71) * buzz * 0.5, py + head.y + Math.sin(t * 97) * buzz, pz + head.z];
        view.position.copy(model.body.localToWorld(target.set(hx, hy, hz)));
        view.up.set(0, 1, 0).applyQuaternion(model.object.quaternion);
        view.lookAt(model.body.localToWorld(target.set(px * 0.8 + look, py - 0.55, pz + 10)));
        heading = car.heading;
      }
      view.fov = (name === "cockpit" ? 66 : 58) + Math.min(14, speed * 0.17);
      view.updateProjectionMatrix();
    },
  };
})();

// ---- 6. Screen ----

let noteTimer;
function say(text) {
  $("note").textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => ($("note").textContent = ""), 3500);
}

const map = $("map");
{
  const xs = path.map((p) => -p.x);
  const zs = path.map((p) => -p.z);
  const [x0, z0] = [Math.min(...xs), Math.min(...zs)];
  map.setAttribute("viewBox", `${x0 - 25} ${z0 - 25} ${Math.max(...xs) - x0 + 50} ${Math.max(...zs) - z0 + 50}`);
  const line = map.querySelector("path");
  line.setAttribute("d", `M${path.map((p) => `${-p.x} ${-p.z}`).join("L")}Z`);
  line.setAttribute("stroke-width", "14");
  map.querySelector("circle").setAttribute("r", "19");
}

const scaleX = (id, v) => ($(id).firstElementChild.style.transform = `scaleX(${v})`);
const scaleY = (id, v) => ($(id).firstElementChild.style.transform = `scaleY(${v})`);
const text = (id, value) => {
  if ($(id).textContent !== value) $(id).textContent = value;
};

function draw(c, dt) {
  instruments.draw(car, automatic, dt);
  text("speed", String(Math.round(Math.abs(car.vx) * 3.6)));
  text("gear", car.gear < 0 ? "R" : car.gear === 0 ? "N" : String(car.gear));
  text("box", automatic ? "automatic" : "manual");
  $("rim").style.rotate = `${c.rim}deg`;
  text("angle", `${Math.round(c.rim)}°`);
  scaleY("clutch", c.clutch);
  scaleY("brake", c.brake);
  scaleY("gas", c.throttle);
  scaleX("force", car.steeringTorque);
  const dot = map.querySelector("circle");
  dot.setAttribute("cx", -car.x);
  dot.setAttribute("cy", -car.z);

  const s = wheel.status;
  text("source", c.source === "wheel" ? "Steering wheel" : "Keyboard");
  text(
    "detail",
    s.needsSetup
      ? "A wheel is plugged in. Set it up once to drive with it."
      : !s.connected
        ? "Plug in a steering wheel to use it here."
        : s.forceFeedback === "ready"
          ? "Wheel and force feedback are connected."
          : "Wheel connected without force feedback."
  );
  text("setup", s.connected ? "Wheel settings" : "Set up wheel");
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.view.aspect = innerWidth / innerHeight;
}
addEventListener("resize", resize);
resize();

let last = performance.now();
let controls = update(0);
renderer.setAnimationLoop(() => {
  const now = performance.now();
  // A stalled tab must not send the car through a wall in one jump
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused && !settingUp) controls = update(dt);
  camera.update(dt, controls.shake);
  world.follow(model.object.position);
  draw(controls, dt);
  if (camera.inside) mirror.render(renderer, world.scene, model.object);
  renderer.render(world.scene, camera.view);
});

/** The set: a wheel, pedals and a browser window in a dark garage, and the cables that join them. Nothing is any maker's design. */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { shiftLights } from "../instruments.js";

export const YELLOW = "#ffc91f";
export const RED = "#ff4326";
const FONT = '"Avenir Next Condensed", sans-serif';
const MONO = "Menlo, monospace";

const material = (color, roughness, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
const glow = (color, strength = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength) });
const dark = material(0x1b1d20, 0.55, 0.4);
const suede = material(0x141517, 0.95);
const carbon = material(0x0f1113, 0.32, 0.5);
const steel = material(0xb4babf, 0.28, 0.95);
const knob = material(0x6f757a, 0.65, 0.3);

function mesh(geometry, m, x, y, z, parent) {
  const o = new THREE.Mesh(geometry, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}
const block = (w, h, d, r, m, x, y, z, parent) => mesh(new RoundedBoxGeometry(w, h, d, 4, r), m, x, y, z, parent);
const rod = (r, l, m, x, y, z, parent, axis = "z") => {
  const g = new THREE.CylinderGeometry(r, r, l, 40);
  if (axis === "z") g.rotateX(Math.PI / 2);
  if (axis === "x") g.rotateZ(Math.PI / 2);
  return mesh(g, m, x, y, z, parent);
};
function screen(w, h) {
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return { g: canvas.getContext("2d"), texture, w, h };
}

/** Faces +z, towards the driver */
function createRim() {
  const R = 0.62;
  const rim = new THREE.Group();
  const outline = Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * Math.PI * 2;
    return new THREE.Vector3(R * Math.cos(a), Math.max(-0.8 * R, R * Math.sin(a)), 0);
  });
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline, true), 220, 0.058, 20, true), suede, 0, 0, 0, rim);
  for (const from of [-0.5, Math.PI - 0.5]) mesh(new THREE.TorusGeometry(R, 0.071, 20, 40, 1).rotateZ(from), suede, 0, 0, 0, rim);
  // Stitching round the inside of each grip
  const stitch = material(0xd9a514, 0.7);
  for (const side of [0, Math.PI])
    for (let i = 0; i < 26; i++) {
      const a = side - 0.46 + (i / 25) * 0.92;
      mesh(new THREE.BoxGeometry(0.02, 0.005, 0.006), stitch, Math.cos(a) * (R - 0.05), Math.sin(a) * (R - 0.05), 0.05, rim).rotation.z = a + 0.5;
    }
  const mark = mesh(new THREE.TorusGeometry(R, 0.0605, 20, 8, 0.075).rotateZ(Math.PI / 2 - 0.0375), material(0xf2c230, 0.7), 0, 0, 0, rim);
  mark.castShadow = false;

  const plate = new THREE.Shape();
  const half = [[0.6, 0.1], [0.42, 0.13], [0.3, 0.215], [0, 0.225]];
  plate.moveTo(...half[0]);
  half.slice(1).forEach((p) => plate.lineTo(...p));
  half.slice(0, 3).reverse().forEach(([x, y]) => plate.lineTo(-x, y));
  for (const p of [[-0.6, -0.08], [-0.36, -0.12], [-0.25, -0.24], [-0.15, -0.49], [0.15, -0.49], [0.25, -0.24], [0.36, -0.12], [0.6, -0.08]]) plate.lineTo(...p);
  const hole = new THREE.Path();
  hole.absellipse(0, -0.37, 0.07, 0.06, 0, 7);
  plate.holes.push(hole);
  mesh(new THREE.ExtrudeGeometry(plate, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3 }), carbon, 0, 0, 0, rim);
  block(0.52, 0.3, 0.06, 0.025, dark, 0, 0.03, 0.06, rim);

  const display = screen(512, 288);
  mesh(new THREE.PlaneGeometry(0.3, 0.169), new THREE.MeshBasicMaterial({ map: display.texture }), 0, 0.035, 0.0915, rim);
  const lamps = Array.from({ length: 11 }, (_, i) => {
    mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.02, 20).rotateX(Math.PI / 2), dark, (i - 5) * 0.042, 0.153, 0.085, rim);
    return mesh(new THREE.CircleGeometry(0.0125, 20), glow(0xffffff), (i - 5) * 0.042, 0.153, 0.0965, rim);
  });
  const hues = lamps.map((_, i) => new THREE.Color(i < 4 ? 0x23e65f : i < 8 ? 0xffb01c : 0xff2d1a).multiplyScalar(2.6));
  const off = new THREE.Color(0x15181a);

  for (const s of [1, -1]) {
    [[0.3, 0.14, 0xd6281a], [0.385, 0.085, 0x2f7fe0], [0.3, -0.075, 0x9c9a93], [0.205, -0.17, 0x35b45a]].forEach(([x, y, c], i) => {
      rod(0.031, 0.03, knob, x * s, y, 0.06, rim);
      rod(0.024, 0.04, material(s > 0 ? c : [0xf2b11e, 0x9c9a93, 0xd6281a, 0x2f7fe0][i], 0.4), x * s, y, 0.067, rim);
    });
    rod(0.043, 0.06, dark, 0.1 * s, -0.2, 0.06, rim);
    rod(0.034, 0.07, knob, 0.1 * s, -0.2, 0.066, rim);
    block(0.3, 0.2, 0.014, 0.006, carbon, 0.36 * s, 0.1, -0.075, rim).rotation.z = 0.16 * s;
  }
  rod(0.13, 0.12, steel, 0, 0, -0.07, rim);

  let shown = "";
  return {
    object: rim,
    /** `power`: 0 off, 1 on; `sweep`: 0..1 runs the lights up once, as wheels do when they connect */
    update(car, power, sweep) {
      const lit = sweep > 0 && sweep < 1 ? Math.round((1 - Math.abs(sweep * 2 - 1)) * 11) : power ? shiftLights(car.rpm, performance.now(), 11) : 0;
      lamps.forEach((l, i) => l.material.color.copy(i < lit ? hues[i] : off));
      const text = power ? `${car.gear}|${Math.round(car.vx * 3.6)}` : "";
      if (text === shown) return;
      shown = text;
      const { g, w, h } = display;
      g.fillStyle = "#05070a";
      g.fillRect(0, 0, w, h);
      if (power) {
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillStyle = YELLOW;
        g.font = `800 230px ${FONT}`;
        g.fillText(car.gear, 150, 158);
        g.fillStyle = "#f2efe8";
        g.font = `700 120px ${FONT}`;
        g.fillText(Math.round(car.vx * 3.6), 365, 130);
        g.font = `600 44px ${FONT}`;
        g.fillStyle = "#8d9499";
        g.fillText("KM/H", 365, 218);
      }
      display.texture.needsUpdate = true;
    },
  };
}

function createWheel() {
  const group = new THREE.Group();
  // Motor housing with cooling fins
  const base = new THREE.Group();
  base.position.set(0, 2.78, 0);
  base.rotation.x = -0.12;
  group.add(base);
  block(0.8, 0.66, 0.7, 0.07, dark, 0, 0, -0.56, base);
  for (let i = 0; i < 9; i++) block(0.86, 0.012, 0.56, 0.004, carbon, 0, -0.26 + i * 0.065, -0.58, base);
  rod(0.25, 0.05, carbon, 0, 0, -0.2, base);
  const ring = mesh(new THREE.TorusGeometry(0.262, 0.009, 12, 90), glow(0xffffff), 0, 0, -0.19, base);
  ring.castShadow = false;
  rod(0.075, 0.24, steel, 0, 0, -0.12, base);
  const rim = createRim();
  base.add(rim.object);
  const colour = new THREE.Color();
  return {
    object: group,
    update(car, angle, power, sweep, force) {
      rim.object.rotation.z = -angle;
      rim.update(car, power, sweep);
      ring.material.color.copy(colour.set(force ? RED : YELLOW)).multiplyScalar(power ? 2.2 + Math.abs(force) * 3 : 0.05);
    },
  };
}

function createPedals() {
  const group = new THREE.Group();
  group.position.set(0, 0.42, -1.75);
  const deck = new THREE.Group();
  deck.position.y = 0.09;
  deck.rotation.x = 0.3;
  group.add(deck);
  block(1.6, 0.05, 1.2, 0.02, dark, 0, 0, 0, deck);
  for (const x of [-0.72, 0.72]) block(0.07, 0.11, 1.24, 0.015, steel, x, 0.03, 0, deck);
  const heel = block(1.34, 0.02, 0.38, 0.008, carbon, 0, 0.035, 0.36, deck);
  heel.receiveShadow = true;
  const pedals = [["clutch", -0.46, 0.27, 0.36], ["brake", 0, 0.34, 0.3], ["throttle", 0.46, 0.25, 0.52]].map(([name, x, w, h]) => {
    const arm = new THREE.Group();
    arm.position.set(x, 0.06, -0.02);
    deck.add(arm);
    rod(0.03, 0.3, steel, 0, 0, 0, arm, "x");
    for (const s of [-0.05, 0.05]) block(0.022, 0.62, 0.075, 0.008, dark, s, 0.3, 0, arm);
    const pad = new THREE.Group();
    pad.position.set(0, 0.86 - h / 2, 0.06);
    arm.add(pad);
    const face = new THREE.Shape();
    const [a, b, r] = [w / 2, h / 2, 0.035];
    face.moveTo(-a + r, -b).lineTo(a - r, -b).quadraticCurveTo(a, -b, a, -b + r).lineTo(a, b - r).quadraticCurveTo(a, b, a - r, b).lineTo(-a + r, b).quadraticCurveTo(-a, b, -a, b - r).lineTo(-a, -b + r).quadraticCurveTo(-a, -b, -a + r, -b);
    for (let px = -a + 0.06; px < a - 0.04; px += (w - 0.12) / 3)
      for (let py = -b + 0.065; py < b - 0.05; py += 0.085) {
        const hole = new THREE.Path();
        hole.absarc(px, py, 0.017, 0, 7);
        face.holes.push(hole);
      }
    mesh(new THREE.ExtrudeGeometry(face, { depth: 0.02, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2 }), steel, 0, 0, 0, pad);
    // Lights up with how far the pedal is pressed
    const bar = mesh(new THREE.BoxGeometry(w * 0.86, 0.014, 0.012), glow(0xffffff), 0, -b - 0.035, 0.02, pad);
    bar.castShadow = false;
    // Spring from the deck to the back of the arm
    const spring = new THREE.Group();
    spring.position.set(x, 0.1, -0.5);
    deck.add(spring);
    rod(0.018, 1, steel, 0, 0, 0.5, spring);
    const helix = Array.from({ length: 160 }, (_, i) => new THREE.Vector3(Math.cos(i * 0.4) * 0.048, Math.sin(i * 0.4) * 0.048, 0.12 + (i / 160) * 0.76));
    mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 420, 0.011, 8), material(name === "brake" ? 0xc22a17 : 0xd9a514, 0.4, 0.4), 0, 0, 0, spring);
    return { name, arm, bar, spring, x };
  });
  const joint = new THREE.Vector3();
  const colour = new THREE.Color();
  return {
    object: group,
    update(controls, power) {
      for (const { name, arm, bar, spring, x } of pedals) {
        const v = controls[name];
        arm.rotation.x = -0.12 - v * 0.34;
        arm.updateMatrix();
        joint.set(0, 0.34, -0.03).applyMatrix4(arm.matrix);
        spring.scale.z = Math.hypot(joint.y - spring.position.y, joint.z - spring.position.z);
        spring.rotation.x = -Math.atan2(joint.y - spring.position.y, joint.z - spring.position.z);
        bar.scale.x = power ? Math.max(0.02, v) : 1;
        bar.material.color.copy(colour.set(name === "brake" ? RED : YELLOW)).multiplyScalar(power ? 2.4 : 0.05);
      }
    },
  };
}

/** How big the rig is next to the browser */
const RIG = 0.62;

/** An aluminium-profile sim rig: frame, wheel deck, bucket seat and harness. The driver faces -z */
function createRig() {
  const rig = new THREE.Group();
  const alloy = material(0x7b8186, 0.6, 0.55);
  const groove = material(0x0a0b0c, 0.8);
  const X = 0.95;
  /** A length of slotted profile along one axis */
  const profile = (axis, l, x, y, z) => {
    const size = (across, along) => (axis === "x" ? [along, across, across] : axis === "y" ? [across, along, across] : [across, along === l ? across * 1.7 : across, along]);
    const [w, h, d] = size(0.16, l);
    block(w, h, d, 0.018, alloy, x, y, z, rig);
    // The slots, showing on every side
    const thin = 0.03;
    if (axis === "z") for (const dy of [-h / 4, h / 4]) block(w + 0.004, thin, l - 0.01, 0.002, groove, x, y + dy, z, rig);
    if (axis === "z") block(thin, h + 0.004, l - 0.01, 0.002, groove, x, y, z, rig);
    if (axis === "y") block(w + 0.004, l - 0.01, thin, 0.002, groove, x, y, z, rig), block(thin, l - 0.01, d + 0.004, 0.002, groove, x, y, z, rig);
    if (axis === "x") block(l - 0.01, thin, d + 0.004, 0.002, groove, x, y, z, rig), block(l - 0.01, h + 0.004, thin, 0.002, groove, x, y, z, rig);
  };
  for (const s of [-1, 1]) {
    profile("z", 5.9, X * s, 0.24, 0.45);
    profile("y", 2.05, X * s, 1.4, -0.6);
    for (const z of [-2.35, 3.2]) rod(0.09, 0.1, dark, X * s, 0.05, z, rig, "y");
    // Gussets, and a brace that keeps a strong wheel from flexing the uprights
    const gusset = new THREE.Shape();
    gusset.moveTo(0, 0).lineTo(0.5, 0).lineTo(0, 0.62);
    mesh(new THREE.ExtrudeGeometry(gusset, { depth: 0.03, bevelEnabled: false }).rotateY(-Math.PI / 2), carbon, X * s + 0.015, 0.38, -0.52, rig);
    // Side plates that carry the seat
    block(0.03, 0.5, 1.1, 0.01, carbon, 0.72 * s, 0.68, 1.85, rig);
  }
  for (const z of [-2.35, -0.6, 1.4, 2.3, 3.25]) profile("x", X * 2 - 0.16, 0, 0.24, z);
  profile("x", X * 2 - 0.16, 0, 1.75, -0.6);
  block(X * 2 + 0.16, 0.05, 0.85, 0.01, carbon, 0, 2.43, -0.6, rig);

  // Seat: a shell swept along the line of the driver's back, [height, depth, half width, how far the sides wrap]
  const LINE = [[1.1, 0.95, 0.6, 0.12], [0.98, 1.3, 0.64, 0.26], [0.9, 1.9, 0.66, 0.34], [1.02, 2.4, 0.64, 0.4], [1.6, 2.68, 0.6, 0.42], [2.4, 2.88, 0.72, 0.42], [2.95, 3.0, 0.8, 0.4], [3.3, 3.08, 0.56, 0.24], [3.7, 3.17, 0.42, 0.24], [4.02, 3.24, 0.34, 0.14]];
  const spine = new THREE.CatmullRomCurve3(LINE.map(([y, z]) => new THREE.Vector3(0, y, z)));
  const extra = new THREE.CatmullRomCurve3(LINE.map(([, , w, wrap]) => new THREE.Vector3(w, wrap, 0)));
  /** A point of the seat: `v` 0 knees .. 1 head, `u` -1..1 across, `lift` towards the driver */
  const seatAt = (v, u, lift) => {
    const p = spine.getPoint(v);
    const t = spine.getTangent(v);
    const { x: w, y: wrap } = extra.getPoint(v);
    const up = wrap * Math.abs(u) ** 3.2 + lift;
    return new THREE.Vector3(u * (w - lift * 0.5), p.y + t.z * up, p.z - t.y * up);
  };
  const surface = (u0, u1, v0, v1, lift, m) => {
    const [nu, nv] = [28, 90];
    const g = new THREE.PlaneGeometry(1, 1, nu, nv);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) g.attributes.position.setXYZ(j * (nu + 1) + i, ...seatAt(v0 + ((v1 - v0) * j) / nv, u0 + ((u1 - u0) * i) / nu, lift));
    g.computeVertexNormals();
    return mesh(g, m, 0, 0, 0, rig);
  };
  const both = (m) => Object.assign(m.clone(), { side: THREE.DoubleSide });
  const seat = [
    surface(-1, 1, 0, 1, -0.05, both(material(0x34383d, 0.45, 0.15))),
    surface(-0.97, 0.97, 0.01, 0.99, 0.01, both(material(0x24272b, 0.95))),
    // Padding in blocks, the middle ones in the accent colour
    ...[[0.05, 0.3], [0.41, 0.53], [0.545, 0.665], [0.83, 0.95]].map(([a, b], i) => surface(-0.52, 0.52, a, b, 0.055, both(material(i === 3 ? 0xa67c0c : 0x393e44, 0.9)))),
    // Shoulder and lap belts
    ...[-1, 1].map((s) => surface(0.2 * s, 0.36 * s, 0.36, 0.8, 0.085, both(material(0xb3210f, 0.7)))),
    surface(-0.9, 0.9, 0.3, 0.345, 0.1, both(material(0xb3210f, 0.7))),
  ];
  const edge = [];
  for (let i = 0; i <= 40; i++) edge.push(seatAt(i / 40, 1, -0.02));
  for (let i = 1; i < 12; i++) edge.push(seatAt(1, 1 - i / 6, -0.02));
  for (let i = 40; i >= 0; i--) edge.push(seatAt(i / 40, -1, -0.02));
  for (let i = 1; i < 12; i++) edge.push(seatAt(0, -1 + i / 6, -0.02));
  seat.push(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 400, 0.04, 10, true), material(0x7d5f0e, 0.95), 0, 0, 0, rig));
  const buckle = seatAt(0.33, 0, 0.14);
  seat.push(block(0.17, 0.17, 0.07, 0.03, steel, buckle.x, buckle.y, buckle.z, rig));
  seat.at(-1).rotation.x = -0.7;
  return { object: rig, seat };
}

const W = 4.2;
const H = (W * 9) / 16;
/** Middle of the browser's page and the way it faces, for the camera to fly into */
export const PAGE = new THREE.Vector3(1.25, 2.05, -2.45);
const TURN = 0.42;
export const FACING = new THREE.Vector3(Math.sin(TURN), 0, Math.cos(TURN));

function createBrowser(game) {
  const group = new THREE.Group();
  group.position.copy(PAGE);
  group.rotation.y = TURN;
  block(W + 0.08, H + 0.36, 0.07, 0.05, material(0x24272b, 0.45, 0.3), 0, 0.14, -0.045, group);
  const bar = screen(2048, 137);
  {
    const { g, w, h } = bar;
    g.fillStyle = "#24272b";
    g.fillRect(0, 0, w, h);
    ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(62 + i * 48, h / 2, 14, 0, 7);
      g.fill();
    });
    g.fillStyle = "#121416";
    g.beginPath();
    g.roundRect(420, 26, 1208, 85, 42);
    g.fill();
    g.fillStyle = "#c9cdd0";
    g.font = `500 44px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("localhost:5173", w / 2, h / 2 + 3);
  }
  mesh(new THREE.PlaneGeometry(W, (W * 137) / 2048), new THREE.MeshBasicMaterial({ map: bar.texture }), 0, H / 2 + 0.15, 0.001, group);

  const editor = screen(1920, 1080);
  const page = mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: editor.texture }), 0, 0, 0, group);
  const play = mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: game }), 0, 0, 0.004, group);
  // Halved: the game is lit for the demo's exposure of 0.5, the studio for 1. A bright sky is held below where the glow starts
  play.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      diffuseColor.rgb *= 0.5;
      float top = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
      if (top > 0.6) diffuseColor.rgb *= (0.6 + 0.32 * (1.0 - exp((0.6 - top) / 0.32))) / top;`);
  };
  const flash = mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }), 0, 0, 0.006, group);
  for (const o of [page, play, flash]) o.castShadow = o.receiveShadow = false;
  const light = new THREE.PointLight(0xdfe9ff, 0, 12, 1.6);
  light.position.set(0, 0, 1);
  group.add(light);

  const CODE = [
    [["import", RED], [" { createWheel } ", "#f2efe8"], ["from", RED], [' "webhid-wheel"', YELLOW], [";", "#8d9499"]],
    [],
    [["const", RED], [" wheel = ", "#f2efe8"], ["createWheel", "#7fd0ff"], ["();", "#8d9499"]],
    [["const", RED], [" input = wheel.", "#f2efe8"], ["read", "#7fd0ff"], ["();", "#8d9499"]],
  ];
  return {
    object: group,
    /** `typed`: characters of code so far. `toasts`: [text, 0..1] */
    update(typed, caret, toasts, on, flashing) {
      play.visible = on > 0;
      play.scale.y = Math.max(0.004, on);
      flash.material.opacity = flashing;
      flash.visible = flashing > 0.01;
      light.intensity = on > 0 ? 6 + flashing * 20 : 3;
      if (on >= 1) return;
      const { g, w, h } = editor;
      g.fillStyle = "#0d0f12";
      g.fillRect(0, 0, w, h);
      g.textBaseline = "alphabetic";
      g.textAlign = "left";
      g.font = `600 62px ${MONO}`;
      let left = typed;
      let [cx, cy] = [170, 260];
      CODE.forEach((line, row) => {
        let x = 170;
        const y = 260 + row * 108;
        g.fillStyle = "#3b4146";
        g.fillText(row + 1, 70, y);
        for (const [text, colour] of line) {
          const part = text.slice(0, Math.max(0, left));
          left -= text.length;
          g.fillStyle = colour;
          g.fillText(part, x, y);
          x += g.measureText(part).width;
          if (part) [cx, cy] = [x, y];
        }
      });
      if (caret) {
        g.fillStyle = YELLOW;
        g.fillRect(cx + 5, cy - 54, 30, 68);
      }
      toasts.forEach(([text, k], i) => {
        if (k <= 0) return;
        g.globalAlpha = Math.min(1, k * 2);
        const y = 750 + i * 142 + (1 - k) * 50;
        g.fillStyle = "#1e2226";
        g.beginPath();
        g.roundRect(620, y, 1000, 116, 22);
        g.fill();
        g.fillStyle = "#2be36b";
        g.beginPath();
        g.arc(686, y + 58, 17, 0, 7);
        g.fill();
        g.fillStyle = "#f2efe8";
        g.font = `600 62px ${FONT}`;
        g.fillText(text, 734, y + 79);
        g.globalAlpha = 1;
      });
      editor.texture.needsUpdate = true;
    },
  };
}

/** A cable whose plug flies along it to a port, then carries pulses both ways */
function createCable(points, scene) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal");
  const SEGMENTS = 260;
  const SIDES = 12;
  const cable = mesh(new THREE.TubeGeometry(curve, SEGMENTS, 0.026, SIDES), material(0x2b2e32, 0.5, 0.2), 0, 0, 0, scene);
  const plug = new THREE.Group();
  scene.add(plug);
  block(0.115, 0.075, 0.2, 0.015, dark, 0, 0, -0.1, plug);
  block(0.085, 0.036, 0.11, 0.004, material(0x6b7075, 0.7, 0.2), 0, 0, 0.05, plug);
  const lamp = mesh(new THREE.BoxGeometry(0.118, 0.01, 0.12), glow(YELLOW, 3), 0, 0, -0.1, plug);
  lamp.castShadow = false;
  const end = curve.getPointAt(1);
  // The port in the bottom edge of the browser
  block(0.2, 0.05, 0.11, 0.012, material(0x5d6266, 0.7, 0.2), end.x, end.y + 0.11, end.z, scene).rotation.y = TURN;
  const COUNT = 9;
  const beads = (colour, strength) => {
    const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.033, 14, 10), glow(colour, strength), COUNT);
    m.frustumCulled = false;
    scene.add(m);
    return m;
  };
  const [out, back] = [beads(YELLOW, 3.4), beads(RED, 1.5)];
  // Pure red is too dark for the bloom to pick up, so its glow is painted
  const soft = screen(128, 128);
  const fade = soft.g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, "rgba(255,255,255,0.75)");
  fade.addColorStop(0.35, "rgba(255,255,255,0.22)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  soft.g.fillStyle = fade;
  soft.g.fillRect(0, 0, 128, 128);
  const halos = Array.from({ length: COUNT }, () => {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft.texture, color: RED, blending: THREE.AdditiveBlending, depthWrite: false }));
    scene.add(halo);
    return halo;
  });
  const matrix = new THREE.Matrix4();
  const stretch = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const at = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1);
  const run = (m, on, position) => {
    m.visible = on > 0;
    if (m === back) for (const halo of halos) halo.visible = m.visible;
    for (let i = 0; m.visible && i < COUNT; i++) {
      const u = (((position + i / COUNT) % 1) + 1) % 1;
      curve.getPointAt(u, at);
      turn.setFromUnitVectors(Z, curve.getTangentAt(u));
      const s = on * Math.min(1, u * 12, (1 - u) * 12);
      m.setMatrixAt(i, matrix.compose(at, turn, stretch.set(s, s, s * 3.2)));
      if (m === back) halos[i].scale.setScalar(s * 0.5), halos[i].position.copy(at);
    }
    m.instanceMatrix.needsUpdate = true;
  };
  // Sparks where it plugs in
  const SPARKS = 46;
  const sparks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.012, 6, 5), glow(YELLOW, 5), SPARKS);
  sparks.frustumCulled = false;
  scene.add(sparks);
  return {
    end,
    /** `reach`: 0..1 how far the plug has got. `since`: seconds after it plugged in. `input` and `force`: how strong each stream is */
    update(reach, since, input, force, t) {
      cable.geometry.setDrawRange(0, Math.floor(reach * SEGMENTS) * SIDES * 6);
      cable.visible = plug.visible = reach > 0;
      const u = Math.max(0.001, reach);
      curve.getPointAt(u, plug.position);
      plug.quaternion.setFromUnitVectors(Z, curve.getTangentAt(u));
      run(out, input, t * 0.75);
      run(back, force, -t * 1.05);
      sparks.visible = since > 0 && since < 0.7;
      for (let i = 0; sparks.visible && i < SPARKS; i++) {
        const a = i * 2.399;
        const v = 0.7 + ((i * 0.618) % 1) * 1.9;
        at.set(end.x + Math.cos(a) * v * since, end.y + Math.abs(Math.sin(a * 1.7)) * v * since * 0.5 - 2.6 * since * since, end.z + 0.1 + Math.abs(Math.sin(a)) * v * since);
        sparks.setMatrixAt(i, matrix.compose(at, turn.identity(), stretch.setScalar(1 - since / 0.7)));
      }
      sparks.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Real driver source, drifting past: what you would otherwise write */
function createCodeWall(source) {
  const lines = source.split("\n").filter((l) => l.trim() && !/^\s*(\*|\/)/.test(l));
  const group = new THREE.Group();
  const columns = [[-5.3, -2.6, 0.55], [-2.1, -3.4, 0.8], [1.0, -2.8, 0.62], [3.4, -3.8, 0.9]].map(([x, z, speed], c) => {
    const { g, texture, w, h } = screen(1024, 2048);
    g.font = `500 21px ${MONO}`;
    for (let i = 0; i < 68; i++) {
      const line = lines[(c * 397 + i) % lines.length];
      g.fillStyle = /0x|send|report|throw/i.test(line) ? "#ff7a5c" : /^\s*(const|if|for|return|export|function)/.test(line) ? "#c9cdd0" : "#7d858b";
      g.fillText(line.slice(0, 78), 8, 26 + i * 30);
    }
    texture.wrapT = THREE.RepeatWrapping;
    const wall = mesh(new THREE.PlaneGeometry((5 * w) / h * 1.5, 7.5), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }), x + 1.2, 1.6, z, group);
    wall.castShadow = wall.receiveShadow = false;
    return { wall, texture, speed };
  });
  return {
    object: group,
    /** `gone`: 0..1 as it is sucked away */
    update(t, gone, seen) {
      group.visible = gone < 1;
      for (const { wall, texture, speed } of columns) {
        texture.offset.y = -t * speed * 0.16;
        wall.material.opacity = 0.42 * (1 - gone) * seen;
        wall.scale.y = 1 - gone;
      }
    },
  };
}

function createFloor() {
  const floor = new Reflector(new THREE.PlaneGeometry(40, 40), {
    textureWidth: 960,
    textureHeight: 540,
    multisample: 4,
    shader: {
      name: "SoftFloor",
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vP;
        void main() { vUv = textureMatrix * vec4(position, 1.0); vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // Satin paint: the reflection blurs, and fades towards the back of the garage
      fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vUv; varying vec3 vP;
        void main() {
          vec2 uv = vUv.xy / vUv.w; vec3 sum = vec3(0.0); float total = 0.0;
          for (int x = -3; x <= 3; x++) for (int y = -6; y <= 6; y++) {
            float w = exp(-float(x * x) * 0.16 - float(y * y) * 0.05);
            sum += min(texture2D(tDiffuse, uv + vec2(float(x) * 0.0022, float(y) * 0.0045)).rgb, vec3(3.0)) * w; total += w;
          }
          float far = length(vP.xz);
          gl_FragColor = vec4(sum / total * 0.3 * smoothstep(11.0, 3.0, far) + vec3(0.011, 0.012, 0.014) * smoothstep(9.0, 1.0, far), 1.0);
        }`,
    },
  });
  floor.rotation.x = -Math.PI / 2;
  return floor;
}

export function createStudio(renderer, game, source) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060708);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
  scene.environmentIntensity = 0.6;
  scene.add(createFloor());
  // A grid box painted on the floor, as on a starting grid
  const paint = new THREE.MeshBasicMaterial({ color: 0x3a3b3a, transparent: true, opacity: 0.8 });
  for (const [w, d, x, z] of [[2.4, 0.07, 0, -1.85], [0.07, 1.6, -1.165, -1.05], [0.07, 1.6, 1.165, -1.05]]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), paint);
    line.position.set(x, 0.004, z);
    scene.add(line);
  }

  const spot = (color, intensity, from, to, angle) => {
    const s = new THREE.SpotLight(color, intensity, 0, angle, 0.7, 1.6);
    s.position.set(...from);
    s.target.position.set(...to);
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.01;
    scene.add(s, s.target);
    return s;
  };
  // From the front
  spot(0xfff2dd, 80, [3.4, 4.4, 3.6], [0, 1.1, 0.2], 0.55);
  spot(0xfff2dd, 40, [4.2, 1.6, 0.2], [0, 0.6, -0.8], 0.4);
  // Edges, from behind
  spot(0xffb35a, 60, [-4.6, 3.4, -1.2], [0, 1.5, 0.5], 0.42);
  spot(0xffb35a, 34, [-3.6, 3.6, 3.4], [0, 1.4, 0.8], 0.5);

  const wheel = createWheel();
  const pedals = createPedals();
  const browser = createBrowser(game);
  const wall = createCodeWall(source);
  const { object: rig, seat } = createRig();
  rig.add(wheel.object, pedals.object);
  rig.scale.setScalar(RIG);
  scene.add(rig, browser.object, wall.object);
  /** The last stretch of a cable: along the floor, then up into a port `x` from the middle of the browser */
  const plugIn = (x) => {
    const at = (out, y) => [PAGE.x + Math.cos(TURN) * x + FACING.x * out, y, PAGE.z - Math.sin(TURN) * x + FACING.z * out];
    return [at(0.75, 0.03), at(0.35, 0.12), at(0.04, 0.42), at(0, PAGE.y - H / 2 - 0.16)];
  };
  const cables = {
    // Out of the back of the motor and down in one loop, clear of the frame so its pulses show
    wheel: createCable([[0.18, 1.75, -0.6], [0.45, 1.78, -0.82], [0.85, 1.5, -1.0], [0.92, 0.9, -0.95], [0.95, 0.3, -0.85], [1.1, 0.03, -0.95], ...plugIn(0.6)], scene),
    pedals: createCable([[0.1, 0.42, -1.45], [0.2, 0.2, -1.65], [0.4, 0.03, -1.75], ...plugIn(-0.15)], scene),
  };
  return { scene, seat, wheel, pedals, browser, wall, cables };
}

/** Everything you see: sky, hills, road, kerbs, barriers, trees and the car. All made in code, so there is nothing to download. */
import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { createCockpit } from "./cockpit.js";
import { BARRIER, HALF_WIDTH, heightAt, KERB, length, path } from "./track.js";

const COUNT = path.length;
export const START = 70;

/** Same scenery every visit */
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function canvasTexture(width, height, draw, repeatX = 1, repeatY = 1) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  draw(canvas.getContext("2d"), width, height);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function speckle(g, w, h, count, random, colours) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colours[(random() * colours.length) | 0];
    g.fillRect(random() * w, random() * h, 1 + random() * 2, 1 + random() * 2);
  }
}

/** A strip following the track between two offsets from its centre line (+ = left); `keep(i)` leaves gaps */
function strip(from, to, lift, material, { keep = () => true, metresPerRepeat = 12, liftTo = lift } = {}) {
  const position = [];
  const uv = [];
  const index = [];
  for (let i = 0; i <= COUNT; i++) {
    const p = path[i % COUNT];
    for (const [side, up, u] of [[from, lift, 0], [to, liftTo, 1]]) {
      const x = p.x + side * p.dz;
      const z = p.z - side * p.dx;
      position.push(x, heightAt(x, z) + up, z);
      uv.push(u, (i / COUNT) * Math.round(length / metresPerRepeat));
    }
    if (i < COUNT && keep(i)) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  return mesh;
}

function distanceToTrack(x, z) {
  let best = Infinity;
  for (let i = 0; i < COUNT; i += 4) best = Math.min(best, (path[i].x - x) ** 2 + (path[i].z - z) ** 2);
  return Math.sqrt(best);
}

export function createWorld(renderer) {
  const scene = new THREE.Scene();
  const random = seeded(7);
  const sunDirection = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(-128));

  const sky = new Sky();
  sky.scale.setScalar(4000);
  Object.assign(sky.material.uniforms.rayleigh, { value: 1.3 });
  Object.assign(sky.material.uniforms.mieCoefficient, { value: 0.0025 });
  Object.assign(sky.material.uniforms.mieDirectionalG, { value: 0.8 });
  sky.material.uniforms.sunPosition.value.copy(sunDirection);
  // The sky never changes, and its clouds are too slow to work out every frame: draw it once, all round. It also lights
  // the scene and reflects in the paint
  const skyScene = new THREE.Scene();
  skyScene.add(sky);
  const skyBox = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(1, 5000, skyBox).update(renderer, skyScene);
  scene.background = skyBox.texture;
  scene.environment = new THREE.PMREMGenerator(renderer).fromCubemap(skyBox.texture).texture;
  scene.environmentIntensity = 0.5;
  scene.fog = new THREE.Fog(0xb9cad6, 300, 2400);

  const sun = new THREE.DirectionalLight(0xfff0d8, 3.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  // Ground
  const grass = canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#58763a";
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 9000, random, ["#4d6a32", "#648343", "#6f8b48", "#465f2e", "#5e7a3c"]);
  }, 390, 390);
  const land = new THREE.PlaneGeometry(3600, 3600, 360, 360).rotateX(-Math.PI / 2);
  const lp = land.attributes.position;
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i);
    const z = lp.getZ(i);
    // Beyond the circuit the land rises into hills
    const far = Math.max(0, Math.hypot(x, z * 1.2) - 480);
    lp.setY(i, heightAt(x, z) - 0.12 + Math.min(far / 100, 7) ** 1.4 * (4 + 2.5 * Math.sin(x / 170) * Math.cos(z / 130)));
  }
  land.computeVertexNormals();
  const ground = new THREE.Mesh(land, new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }));
  ground.receiveShadow = true;
  scene.add(ground);

  // Road: one texture across its width, with the edge lines and the darker line the tyres have laid down
  const asphalt = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = "#6b6a68";
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 26000, random, ["#5f5f5d", "#747371", "#7d7c79", "#585856", "#6e6d6a"]);
    for (const [at, width, alpha] of [[0.36, 0.13, 0.3], [0.64, 0.13, 0.3], [0.5, 0.36, 0.14]]) {
      const rubber = g.createLinearGradient((at - width) * w, 0, (at + width) * w, 0);
      rubber.addColorStop(0, "#15151600");
      rubber.addColorStop(0.5, `rgba(18,18,20,${alpha})`);
      rubber.addColorStop(1, "#15151600");
      g.fillStyle = rubber;
      g.fillRect(0, 0, w, h);
    }
    g.fillStyle = "#e9e9e4";
    for (const x of [0.018, 0.968]) g.fillRect(x * w, 0, 0.014 * w, h);
  });
  const near = (material) => Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  scene.add(strip(HALF_WIDTH, -HALF_WIDTH, 0.03, near(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.88 }))));

  const kerbTexture = canvasTexture(8, 64, (g, w, h) => {
    g.fillStyle = "#e8e6e0";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#b9281f";
    g.fillRect(0, 0, w, h / 2);
  });
  const kerbMaterial = near(new THREE.MeshStandardMaterial({ map: kerbTexture, roughness: 0.7 }));
  const kerbed = { keep: (i) => path[i].kerb, metresPerRepeat: 3 };
  scene.add(strip(HALF_WIDTH + KERB, HALF_WIDTH, 0.09, kerbMaterial, { ...kerbed, liftTo: 0.035 }));
  scene.add(strip(-HALF_WIDTH, -HALF_WIDTH - KERB, 0.035, kerbMaterial, { ...kerbed, liftTo: 0.09 }));

  // Barriers: steel rails, both faces drawn
  const rail = canvasTexture(64, 64, (g, w, h) => {
    const shade = g.createLinearGradient(0, 0, w, 0);
    for (const [at, c] of [[0, "#7d8489"], [0.2, "#c9cfd2"], [0.4, "#7b8286"], [0.55, "#6b7175"], [0.75, "#cdd3d6"], [1, "#80878b"]]) shade.addColorStop(at, c);
    g.fillStyle = shade;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#4b5054";
    g.fillRect(0, 0, w, 3);
  });
  const railMaterial = new THREE.MeshStandardMaterial({ map: rail, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide });
  for (const side of [BARRIER, -BARRIER]) {
    const mesh = strip(side, side + 0.02, 0.25, railMaterial, { metresPerRepeat: 4, liftTo: 0.95 });
    mesh.castShadow = true;
    scene.add(mesh);
  }

  addStartArea(scene, random);
  addTrees(scene, random);
  addHills(scene);

  return {
    scene,
    /** Keeps the shadows around the car */
    follow(position) {
      sun.target.position.copy(position);
      sun.position.copy(position).addScaledVector(sunDirection, 130);
    },
  };
}

/** Puts an object beside the track at path point `i`, `side` metres from the centre, facing along it */
function place(object, i, side, lift = 0) {
  const p = path[(i + COUNT) % COUNT];
  const x = p.x + side * p.dz;
  const z = p.z - side * p.dx;
  object.position.set(x, heightAt(x, z) + lift, z);
  object.rotation.y = Math.atan2(p.dx, p.dz);
  return object;
}

function addStartArea(scene, random) {
  const chequers = canvasTexture(64, 16, (g) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
      g.fillStyle = (x + y) % 2 ? "#141414" : "#f2f2f2";
      g.fillRect(x * 4, y * 4, 4, 4);
    }
  });
  const line = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALF_WIDTH - 0.5, 1.6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: chequers, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  line.receiveShadow = true;
  scene.add(place(line, START, 0, 0.045));

  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.6, metalness: 0.4 });
  const gantry = new THREE.Group();
  const box = (w, h, d, material, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  const banner = canvasTexture(1024, 96, (g, w, h) => {
    g.fillStyle = "#14181d";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#f4f4f0";
    g.font = "700 58px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("WEBHID-WHEEL RACEWAY", w / 2, h / 2 + 3);
  });
  gantry.add(
    box(0.5, 6.6, 0.5, steel, 9, 3.3, 0), box(0.5, 6.6, 0.5, steel, -9, 3.3, 0), box(18.5, 1.7, 0.6, steel, 0, 6.2, 0),
    box(16, 1.5, 0.05, new THREE.MeshStandardMaterial({ map: banner, roughness: 0.6 }), 0, 6.2, -0.34)
  );
  // The banner faces the cars coming towards it, so its text must not be mirrored
  gantry.children[3].rotation.y = Math.PI;
  scene.add(place(gantry, START, 0));

  // Grandstand and pit building along the straight
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb9b8b2, roughness: 0.95 });
  const roof = new THREE.MeshStandardMaterial({ color: 0xe9ebec, roughness: 0.5 });
  const crowd = canvasTexture(512, 64, (g, w, h) => {
    g.fillStyle = "#4d565e";
    g.fillRect(0, 0, w, h);
    for (let x = 4; x < w; x += 7) {
      if (random() < 0.22) continue;
      g.fillStyle = `hsl(${random() * 360} ${20 + random() * 45}% ${35 + random() * 40}%)`;
      g.fillRect(x, 26, 5, 30);
      g.fillStyle = ["#d9a98a", "#8d5a3c", "#c68d6a", "#f0c8ab"][(random() * 4) | 0];
      g.fillRect(x + 1, 14, 3.5, 10);
    }
  });
  const seats = new THREE.MeshStandardMaterial({ map: crowd, roughness: 1 });
  for (let k = -1; k <= 1; k++) {
    const stand = new THREE.Group();
    for (let row = 0; row < 8; row++) {
      stand.add(box(1.1, 0.55 + row * 0.55, 34, concrete, row * 1.1, (0.55 + row * 0.55) / 2, 0));
      const people = new THREE.Mesh(new THREE.PlaneGeometry(34, 1.05), seats);
      people.position.set(row * 1.1 - 0.1, 1.05 + row * 0.55, 0);
      people.rotation.y = -Math.PI / 2;
      stand.add(people);
    }
    stand.add(box(10.5, 0.25, 35, roof, 4.6, 8.4, 0));
    for (const z of [-16, 0, 16]) stand.add(box(0.3, 8.4, 0.3, steel, 9, 4.2, z));
    scene.add(place(stand, START + k * 21, BARRIER + 5));
  }
  const pits = new THREE.Group();
  pits.add(box(9, 4.2, 92, concrete, -5, 2.1, 0), box(10.5, 0.35, 94, roof, -4.6, 4.4, 0), box(6, 3, 60, new THREE.MeshStandardMaterial({ color: 0x2d3d4a, roughness: 0.15, metalness: 0.6 }), -6, 6, 0), box(7.5, 0.3, 62, roof, -5.6, 7.6, 0));
  for (let g = 0; g < 12; g++) pits.add(box(0.1, 3, 5.6, new THREE.MeshStandardMaterial({ color: g % 2 ? 0x31363b : 0x8d2a22, roughness: 0.6 }), -0.46, 1.6, -41.8 + g * 7.6));
  scene.add(place(pits, START, -BARRIER - 5));
}

function addTrees(scene, random) {
  const pine = [[2.3, 3.6, 3.2], [1.8, 3.2, 5.2], [1.2, 2.8, 7]].map(([r, h, y]) => new THREE.ConeGeometry(r, h, 7).translate(0, y, 0));
  const round = [[2.4, 0, 4.6, 0], [1.9, 1.3, 3.9, 0.6], [1.8, -1.1, 4.1, -0.7]].map(([r, x, y, z]) => new THREE.IcosahedronGeometry(r, 1).translate(x, y, z));
  const trunk = new THREE.CylinderGeometry(0.2, 0.3, 3, 5).translate(0, 1.5, 0);
  const spots = [];
  while (spots.length < 1500) {
    const x = (random() - 0.5) * 1150;
    const z = (random() - 0.5) * 950;
    // Trees grow in clumps
    if (Math.sin(x / 47 + 1) * Math.cos(z / 39) + random() * 0.9 < 0.35) continue;
    const d = distanceToTrack(x, z);
    const p = path[START];
    if (d < BARRIER + 9 || Math.hypot(x - p.x, z - p.z) < 75) continue;
    spots.push({ x, z, size: 0.75 + random() * 0.8, turn: random() * 6.3, pine: Math.sin(x / 90) + Math.cos(z / 80) > 0, tint: random() });
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const add = (geometry, list, colour) => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), list.length);
    list.forEach((s, i) => {
      m.compose(new THREE.Vector3(s.x, heightAt(s.x, s.z) - 0.2, s.z), q.setFromAxisAngle(up, s.turn), new THREE.Vector3(s.size, s.size * (0.9 + s.tint * 0.3), s.size));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, colour(s));
    });
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  const pines = spots.filter((s) => s.pine);
  const rounds = spots.filter((s) => !s.pine);
  for (const g of pine) add(g, pines, (s) => new THREE.Color().setHSL(0.3 + s.tint * 0.05, 0.34, 0.2 + s.tint * 0.07, THREE.SRGBColorSpace));
  for (const g of round) add(g, rounds, (s) => new THREE.Color().setHSL(0.22 + s.tint * 0.07, 0.42, 0.27 + s.tint * 0.09, THREE.SRGBColorSpace));
  add(trunk, spots, () => new THREE.Color(0x4a3826));
}

/** Two rows of mountains, paler with distance */
function addHills(scene) {
  for (const [radius, height, colour, seed] of [[2600, 430, 0xaabdcb, 1.7], [1780, 235, 0x93a9b2, 0.4]]) {
    const position = [];
    const index = [];
    const n = 220;
    for (let i = 0; i <= n; i++) {
      const a = ((i % n) / n) * Math.PI * 2;
      const h = height * (0.55 + 0.25 * Math.sin(a * 5 + seed) + 0.14 * Math.sin(a * 13 + seed * 3) + 0.08 * Math.sin(a * 31 + seed));
      for (const y of [-60, h]) position.push(Math.cos(a) * radius, y, Math.sin(a) * radius);
      if (i < n) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setIndex(index);
    scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, fog: false, side: THREE.DoubleSide })));
  }
}

// ---- The car ----

/**
 * A smooth shell through cross-sections [z, half width, bottom, top, how boxy], nose to tail. With `hideBehind` the part
 * behind that z has its own material, which the cockpit view hides
 */
function shell(sections, material, hideBehind = null) {
  const around = 28;
  const position = [];
  const index = [];
  const smooth = [];
  for (let s = 0; s < sections.length - 1; s++) {
    const pick = (k) => sections[Math.min(sections.length - 1, Math.max(0, k))];
    for (let t = 0; t < 1; t += 0.25) {
      smooth.push(sections[0].map((_, c) => {
        const [a, b, d, e] = [pick(s - 1)[c], pick(s)[c], pick(s + 1)[c], pick(s + 2)[c]];
        return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t ** 3);
      }));
    }
  }
  smooth.push(sections.at(-1));
  for (const [z, w, bottom, top, boxy] of smooth) {
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2;
      const round = (v) => Math.sign(v) * Math.abs(v) ** (2 / boxy);
      position.push(w * round(Math.cos(a)), (top + bottom) / 2 + ((top - bottom) / 2) * round(Math.sin(a)), z);
    }
  }
  for (let r = 0; r < smooth.length - 1; r++) for (let k = 0; k < around; k++) {
    const a = r * around + k;
    const b = r * around + ((k + 1) % around);
    index.push(a, a + around, b, b, a + around, b + around);
  }
  for (const [ring, flip] of [[0, false], [smooth.length - 1, true]]) for (let k = 1; k < around - 1; k++) {
    const o = ring * around;
    index.push(o, ...(flip ? [o + k + 1, o + k] : [o + k, o + k + 1]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  if (hideBehind !== null) {
    const nose = smooth.findIndex(([z]) => z <= hideBehind) * around * 6;
    g.addGroup(0, nose, 0);
    g.addGroup(nose, Infinity, 1);
  }
  const mesh = new THREE.Mesh(g, hideBehind === null ? material : [material, material.clone()]);
  mesh.castShadow = true;
  return mesh;
}

export function createCarModel(instruments, mirrorTexture) {
  const car = new THREE.Group();
  const body = new THREE.Group();
  car.add(body);
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x930b04, roughness: 0.5, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 0.3 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0f13, roughness: 0.06, metalness: 0.3, envMapIntensity: 1.8 });
  const black = new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.6 });
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf0efe9, roughness: 0.4, clearcoat: 1 });
  const box = (w, h, d, material, x, y, z, parent = body) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  };

  const hull = shell([
    [2.28, 0.7, 0.26, 0.5, 3.2], [2.14, 0.86, 0.19, 0.62, 3.4], [1.7, 0.95, 0.16, 0.74, 3.8], [1.2, 0.96, 0.16, 0.81, 3.8], [0.7, 0.92, 0.16, 0.85, 4],
    [0, 0.91, 0.16, 0.86, 4.2], [-0.7, 0.94, 0.16, 0.88, 4], [-1.3, 0.99, 0.18, 0.92, 3.8], [-1.85, 0.97, 0.3, 0.91, 3.6], [-2.2, 0.88, 0.42, 0.86, 3.6],
  ], paint, 0.7);
  body.add(hull);
  const cabin = new THREE.Group();
  cabin.add(shell([[0.95, 0.66, 0.74, 0.8, 3], [0.45, 0.72, 0.74, 1.1, 3], [-0.05, 0.72, 0.74, 1.22, 3.2], [-0.6, 0.71, 0.74, 1.23, 3.2], [-1.2, 0.66, 0.74, 1.1, 3], [-1.85, 0.55, 0.74, 0.9, 2.8]], glass));
  cabin.add(shell([[0.12, 0.5, 1.15, 1.225, 3], [-0.1, 0.62, 1.14, 1.25, 3.2], [-0.6, 0.62, 1.14, 1.26, 3.2], [-1.05, 0.55, 1.08, 1.17, 3]], paint));
  body.add(cabin);

  // Stripes, splitter, skirts, wing, mirrors, lights
  for (const x of [0.17, -0.17]) {
    const hood = box(0.2, 0.012, 1.15, white, x, 0.806, 1.3);
    hood.rotation.x = 0.08;
    box(0.2, 0.012, 0.62, white, x, 1.258, -0.38, cabin).rotation.x = -0.02;
  }
  box(1.72, 0.05, 0.4, black, 0, 0.17, 2.12);
  box(1.1, 0.16, 0.1, black, 0, 0.36, 2.24);
  for (const x of [0.93, -0.93]) box(0.08, 0.1, 2, black, x, 0.2, 0);
  box(1.24, 0.2, 0.3, black, 0, 0.36, -2.08);
  box(1.52, 0.15, 0.06, black, 0, 0.7, -2.18);
  box(1.66, 0.03, 0.32, black, 0, 1.2, -2.05).rotation.x = 0.12;
  for (const x of [0.83, -0.83]) box(0.02, 0.15, 0.36, black, x, 1.19, -2.05);
  for (const x of [0.5, -0.5]) box(0.03, 0.34, 0.12, black, x, 1.03, -2);
  for (const x of [0.98, -0.98]) {
    box(0.15, 0.09, 0.07, black, x * 0.97, 0.95, 0.5);
    box(0.2, 0.02, 0.05, black, x * 0.82, 0.9, 0.52);
  }
  const headlight = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f8ff, emissiveIntensity: 1.6 });
  for (const x of [0.62, -0.62]) box(0.3, 0.07, 0.12, headlight, x, 0.57, 2.09).rotation.y = Math.sign(x) * 0.4;
  const brakeLight = new THREE.MeshStandardMaterial({ color: 0x5a0a06, emissive: 0xff2010, emissiveIntensity: 1.2 });
  for (const x of [0.52, -0.52]) box(0.44, 0.05, 0.06, brakeLight, x, 0.7, -2.2);
  for (const x of [0.28, -0.28]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 12).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 1, roughness: 0.3 }));
    pipe.position.set(x, 0.36, -2.24);
    body.add(pipe);
  }

  // Doors, handles and the race number, a centimetre off the flat of the sides
  const doorTexture = (nose) => canvasTexture(1024, 512, (g, w, h) => {
    // Drawn with the nose on the left, turned round for the other side of the car
    g.save();
    if (nose === "right") g.transform(-1, 0, 0, 1, w, 0);
    g.strokeStyle = "#1a0302";
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(150, 0);
    g.bezierCurveTo(140, 200, 150, 380, 200, 470);
    g.lineTo(820, 470);
    g.bezierCurveTo(900, 380, 890, 200, 860, 0);
    g.stroke();
    g.fillStyle = "#1a0302";
    g.beginPath();
    g.roundRect(735, 60, 105, 26, 12);
    g.fill();
    g.restore();
    g.fillStyle = "#f3f1ea";
    g.beginPath();
    g.arc(512, 262, 165, 0, 7);
    g.fill();
    g.fillStyle = "#121314";
    g.font = "800 230px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("27", 508, 274);
  });
  const sides = new THREE.Group();
  for (const s of [1, -1]) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.5), new THREE.MeshStandardMaterial({ map: doorTexture(s > 0 ? "left" : "right"), transparent: true, roughness: 0.4 }));
    door.position.set(0.938 * s, 0.53, -0.12);
    door.rotation.y = (Math.PI / 2) * s;
    sides.add(door);
  }
  body.add(sides);

  // Wheels, in dark arches
  const rubber = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.92 });
  const alloy = new THREE.MeshStandardMaterial({ color: 0xb4b7bb, metalness: 0.9, roughness: 0.32 });
  const wheels = [[0.82, 1.3], [-0.82, 1.3], [0.82, -1.3], [-0.82, -1.3]].map(([x, z]) => {
    const side = Math.sign(x);
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.375, 0.375, 0.27, 28).rotateZ(Math.PI / 2), black);
    arch.position.set(x, 0.36, z);
    body.add(arch);
    const steer = new THREE.Group();
    steer.position.set(x + side * 0.05, 0.33, z);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.09, 10, 32).rotateY(Math.PI / 2).scale(1.35, 1, 1), rubber);
    const tread = new THREE.Mesh(new THREE.CylinderGeometry(0.332, 0.332, 0.2, 32, 1, true).rotateZ(Math.PI / 2), rubber);
    tyre.castShadow = tread.castShadow = true;
    spin.add(tyre, tread);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 24).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x55585b, metalness: 0.8, roughness: 0.5 }));
    disc.position.x = side * 0.06;
    spin.add(disc);
    for (let k = 0; k < 5; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.235, 0.055).translate(0, 0.12, 0), alloy);
      spoke.position.x = side * 0.105;
      spoke.rotation.x = (k / 5) * Math.PI * 2;
      spin.add(spoke);
    }
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.016, 8, 32).rotateY(Math.PI / 2), alloy);
    lip.position.x = side * 0.1;
    spin.add(lip);
    steer.add(spin);
    car.add(steer);
    return { steer, spin, front: z > 0 };
  });

  // Shown from the driver's seat only
  const cockpit = createCockpit(instruments, mirrorTexture);
  body.add(cockpit.object);

  const up = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const left = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  let roll = 0;
  return {
    object: car,
    body,
    /** `rimAngle`: the steering wheel's turn (rad, + = right) */
    update(state, slopes, rimAngle, braking, dt) {
      up.set(-slopes.slopeX, 1, -slopes.slopeZ).normalize();
      forward.set(Math.sin(state.heading), 0, Math.cos(state.heading)).addScaledVector(up, -up.dot(forward)).normalize();
      left.crossVectors(up, forward);
      car.quaternion.setFromRotationMatrix(basis.makeBasis(left, up, forward));
      car.position.set(state.x, heightAt(state.x, state.z) + 0.03, state.z);
      body.rotation.x = -state.ax * 0.0035;
      body.rotation.z = state.ay * 0.0045;
      roll += (state.vx / 0.33) * dt;
      for (const w of wheels) {
        if (w.front) w.steer.rotation.y = state.steerAngle;
        w.spin.rotation.x = roll;
      }
      cockpit.update(state, rimAngle);
      brakeLight.emissiveIntensity = braking ? 3 : 0.9;
    },
    inside(on) {
      cockpit.object.visible = on;
      cabin.visible = !on;
      sides.visible = !on;
      hull.material[1].visible = !on;
    },
  };
}

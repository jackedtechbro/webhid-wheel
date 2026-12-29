/** The driver's seat: dashboard with working instruments, steering wheel with shift lights, roll cage and mirrors. Left is +x */
import * as THREE from "three";
import { shiftLights } from "./instruments.js";

/** Where the driver's eyes are, in the car */
export const EYES = [0.36, 1.09, -0.24];
const LIGHTS = 9;

/** Mirrors show what this camera behind the car sees */
export function createMirror() {
  const target = new THREE.WebGLRenderTarget(768, 192, { type: THREE.HalfFloatType, samples: 4 });
  // A mirror shows left and right swapped
  target.texture.wrapS = THREE.RepeatWrapping;
  const camera = new THREE.PerspectiveCamera(17, 4, 0.5, 2000);
  return {
    texture: target.texture,
    render(renderer, scene, car) {
      car.updateMatrixWorld(true);
      camera.position.copy(car.localToWorld(new THREE.Vector3(0, 1.25, -2.5)));
      camera.up.set(0, 1, 0).applyQuaternion(car.quaternion);
      camera.lookAt(car.localToWorld(new THREE.Vector3(0, 0.6, -30)));
      // The shadows are the same ones the main view draws
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = true;
    },
  };
}

/** The mirror's picture, or a part of it: `from`..`to` across its width as the driver sees it */
function mirrorGlass(width, height, texture, from, to) {
  const g = new THREE.PlaneGeometry(width, height);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - (from + (to - from) * uv.getX(i)));
  const glass = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: texture, color: 0xcfd6da }));
  glass.rotation.order = "YXZ";
  glass.rotation.y = Math.PI;
  return glass;
}

export function createCockpit(instruments, mirrorTexture) {
  const cockpit = new THREE.Group();
  const material = (color, roughness, more) => new THREE.MeshStandardMaterial({ color, roughness, ...more });
  const suede = material(0x1a1b1e, 0.98);
  const plastic = material(0x24272b, 0.8);
  const carbon = material(0x121417, 0.35, { metalness: 0.3 });
  const cage = material(0x8d9398, 0.45, { metalness: 0.5 });
  const add = (geometry, m, x, y, z, parent = cockpit) => {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d, m, x, y, z, parent) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent);
  const tube = (points, radius, m) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "catmullrom", 0.2), 40, radius, 10), m, 0, 0, 0);

  // Dashboard: a padded top that falls away to the windscreen, a carbon panel below it
  const section = new THREE.Shape();
  section.moveTo(-0.98, 0.8);
  section.bezierCurveTo(-0.8, 0.862, -0.62, 0.872, -0.5, 0.868);
  section.lineTo(-0.46, 0.845);
  section.lineTo(-0.47, 0.72);
  section.lineTo(-0.56, 0.3);
  section.lineTo(-0.98, 0.3);
  const dash = add(new THREE.ExtrudeGeometry(section, { depth: 1.9, bevelEnabled: false, curveSegments: 10 }).rotateY(Math.PI / 2), suede, -0.95, 0, 0);
  dash.castShadow = false;
  box(1.74, 0.014, 0.012, carbon, 0, 0.84, 0.462);
  box(1.8, 0.04, 2.2, suede, 0, 0.3, -0.3);

  // Instruments under a hood
  const cluster = new THREE.Group();
  cluster.position.set(0.36, 0.882, 0.442);
  cluster.rotation.x = 0.24;
  cockpit.add(cluster);
  const texture = new THREE.CanvasTexture(instruments.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const width = 0.298;
  const height = (width * instruments.canvas.height) / instruments.canvas.width;
  // Lit from behind, so they read in shadow too
  const dials = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }));
  dials.rotation.y = Math.PI;
  dials.position.z = -0.012;
  cluster.add(dials);
  box(0.35, 0.16, 0.02, plastic, 0, -0.005, 0.004, cluster);
  const hood = new THREE.Shape();
  hood.absellipse(0, 0, 0.19, 0.09, 0, Math.PI, false);
  hood.lineTo(-0.177, 0);
  hood.absellipse(0, 0, 0.177, 0.077, Math.PI, 0, true);
  add(new THREE.ExtrudeGeometry(hood, { depth: 0.14, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 24 }), suede, 0, -0.004, -0.095, cluster);

  // Centre panel: switches, a kill switch, vents
  const panel = new THREE.Group();
  panel.position.set(-0.06, 0.77, 0.45);
  panel.rotation.x = 0.12;
  cockpit.add(panel);
  box(0.34, 0.15, 0.02, carbon, 0, 0, 0, panel);
  const steel = material(0xb9bec2, 0.3, { metalness: 0.9 });
  for (let i = 0; i < 5; i++) {
    add(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 16).rotateX(Math.PI / 2), steel, 0.11 - i * 0.055, 0.035, -0.014, panel);
    const lever = add(new THREE.CylinderGeometry(0.004, 0.006, 0.034, 8), steel, 0.11 - i * 0.055, 0.048, -0.03, panel);
    lever.rotation.x = i % 2 ? -0.9 : 0.5;
    const lamp = i % 3 ? 0x35e06a : 0xffb02e;
    add(new THREE.CircleGeometry(0.005, 12).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: lamp }), 0.11 - i * 0.055, 0.012, -0.0115, panel);
  }
  add(new THREE.CylinderGeometry(0.017, 0.02, 0.03, 20).rotateX(Math.PI / 2), material(0xc4170c, 0.5), 0.1, -0.035, -0.022, panel);
  for (const x of [-0.03, -0.1]) add(new THREE.TorusGeometry(0.026, 0.005, 8, 24), plastic, x, -0.035, -0.012, panel);
  for (const x of [0.72, -0.48, -0.72]) {
    add(new THREE.TorusGeometry(0.042, 0.007, 10, 28), carbon, x, 0.79, 0.455);
    add(new THREE.CircleGeometry(0.04, 24).rotateY(Math.PI), material(0x050607, 1), x, 0.79, 0.458);
    for (const y of [-0.016, 0, 0.016]) box(0.07, 0.003, 0.006, plastic, x, 0.79 + y, 0.453);
  }

  // Roll cage and doors
  for (const s of [1, -1]) {
    tube([[0.83 * s, 0.82, 0.98], [0.75 * s, 1.04, 0.52], [0.66 * s, 1.235, 0.1], [0.64 * s, 1.255, -0.35], [0.66 * s, 1.22, -0.75]], 0.016, cage);
    tube([[0.87 * s, 0.42, 0.45], [0.84 * s, 0.66, -0.2], [0.84 * s, 0.8, -0.8]], 0.019, cage);
    box(0.05, 0.56, 1.7, suede, 0.93 * s, 0.57, -0.4);
    box(0.09, 0.03, 1.65, carbon, 0.915 * s, 0.855, -0.38);
  }
  tube([[0.67, 1.225, 0.12], [0, 1.262, 0.16], [-0.67, 1.225, 0.12]], 0.016, cage);
  // The tinted band across the top of the windscreen
  const band = add(new THREE.PlaneGeometry(1.36, 0.06), new THREE.MeshBasicMaterial({ color: 0x07090c, side: THREE.DoubleSide }), 0, 1.232, 0.2);
  band.rotation.x = -1;
  band.castShadow = false;
  box(1.5, 0.02, 1.26, suede, 0, 1.285, -0.4);

  // Mirrors
  box(0.3, 0.075, 0.018, carbon, -0.02, 1.17, 0.262).rotation.set(0, 0.2, 0);
  const middle = mirrorGlass(0.285, 0.062, mirrorTexture, 0, 1);
  middle.position.set(-0.018, 1.17, 0.25);
  middle.rotation.y = Math.PI + 0.2;
  cockpit.add(middle);
  box(0.17, 0.105, 0.03, carbon, 0.957, 0.95, 0.433).rotation.y = 0.42;
  const side = mirrorGlass(0.15, 0.085, mirrorTexture, 0, 0.42);
  side.position.set(0.95, 0.95, 0.415);
  side.rotation.y = Math.PI + 0.42;
  cockpit.add(side);

  // Steering wheel: flat at the bottom, suede grips, buttons, paddles, shift lights along the top
  const column = new THREE.Group();
  column.position.set(0.36, 0.86, 0.26);
  column.rotation.x = 0.3;
  cockpit.add(column);
  add(new THREE.CylinderGeometry(0.028, 0.034, 0.24, 20).rotateX(Math.PI / 2), plastic, 0, 0, 0.13, column);
  const wheel = new THREE.Group();
  column.add(wheel);
  const R = 0.158;
  const outline = Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2;
    return new THREE.Vector3(R * Math.cos(a), Math.max(-0.76 * R, R * Math.sin(a)), 0);
  });
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline, true), 144, 0.0155, 14, true), suede, 0, 0, 0, wheel);
  // Thicker where the hands go
  for (const [from, length] of [[-0.42, 0.95], [Math.PI - 0.53, 0.95]]) add(new THREE.TorusGeometry(R, 0.019, 14, 24, length).rotateZ(from), suede, 0, 0, 0, wheel);
  const plate = new THREE.Shape();
  plate.moveTo(-0.15, 0.022);
  plate.lineTo(-0.06, 0.034);
  plate.lineTo(0.06, 0.034);
  plate.lineTo(0.15, 0.022);
  plate.lineTo(0.15, -0.022);
  plate.lineTo(0.062, -0.05);
  plate.lineTo(0.03, -0.12);
  plate.lineTo(-0.03, -0.12);
  plate.lineTo(-0.062, -0.05);
  plate.lineTo(-0.15, -0.022);
  add(new THREE.ExtrudeGeometry(plate, { depth: 0.008, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 }), carbon, 0, 0, -0.004, wheel);
  add(new THREE.CylinderGeometry(0.026, 0.03, 0.016, 28).rotateX(Math.PI / 2), plastic, 0, 0, -0.012, wheel);
  for (const [x, y, colour] of [[0.075, 0.022, 0xd6281a], [0.105, 0.012, 0x2f7fe0], [0.075, -0.02, 0xe9e7df], [-0.075, 0.022, 0x35b45a], [-0.105, 0.012, 0xf2b11e], [-0.075, -0.02, 0xe9e7df]]) {
    add(new THREE.CylinderGeometry(0.0085, 0.0085, 0.01, 18).rotateX(Math.PI / 2), material(colour, 0.45), x, y, -0.011, wheel);
  }
  for (const s of [1, -1]) box(0.075, 0.05, 0.004, carbon, 0.095 * s, 0.03, 0.022, wheel).rotation.z = 0.25 * s;
  // The mark at the top shows how far it has turned
  box(0.018, 0.034, 0.034, material(0xf2c230, 0.8), 0, R, 0, wheel);
  const colours = [0x35e06a, 0x35e06a, 0x35e06a, 0xffd23c, 0xffd23c, 0xffd23c, 0xff3b24, 0xff3b24, 0xff3b24].map((c) => new THREE.Color(c));
  const off = new THREE.Color(0x202327);
  const lamps = colours.map((_, i) => {
    // Left to right as the driver sees them, just under the rim
    const a = Math.PI / 2 + (4 - i) * -0.085;
    const lamp = add(new THREE.CircleGeometry(0.0045, 14).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: off, toneMapped: false }), Math.cos(a) * (R - 0.022), Math.sin(a) * (R - 0.022), -0.0125, wheel);
    lamp.castShadow = false;
    return lamp;
  });
  const strip = new THREE.Shape();
  strip.absarc(0, 0, R - 0.014, Math.PI / 2 - 0.42, Math.PI / 2 + 0.42, false);
  strip.absarc(0, 0, R - 0.031, Math.PI / 2 + 0.42, Math.PI / 2 - 0.42, true);
  add(new THREE.ExtrudeGeometry(strip, { depth: 0.012, bevelEnabled: false, curveSegments: 20 }), carbon, 0, 0, -0.012, wheel);

  cockpit.visible = false;
  return {
    object: cockpit,
    /** `rimAngle`: the steering wheel's turn (rad, + = right) */
    update(car, rimAngle) {
      wheel.rotation.z = rimAngle;
      if (!cockpit.visible) return;
      texture.needsUpdate = true;
      const lit = shiftLights(car.rpm, performance.now(), LIGHTS);
      lamps.forEach((l, i) => l.material.color.copy(i < lit ? colours[i] : off));
    },
  };
}

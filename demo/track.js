/** The circuit's shape: centre line, hills, and what is under a point. Drawing it is world.js's job. */
import { CatmullRomCurve3, Vector3 } from "three";

const POINTS = [
  [-210, 190], [-40, 196], [150, 190], [262, 160], [300, 84], [250, 22], [160, 4], [104, -52], [150, -112],
  [236, -146], [262, -222], [190, -274], [70, -256], [-36, -196], [-84, -96], [-160, -34], [-262, -52], [-342, 14], [-318, 130],
];
export const HALF_WIDTH = 6;
export const KERB = 1.1;
/** Distance from the centre line to the barrier */
export const BARRIER = 17;
const COUNT = 1200;

/** Gentle hills, the same function for the road, the grass and the physics */
export const heightAt = (x, z) => 5 * Math.sin(x / 95 + 0.6) * Math.cos(z / 120) + 3 * Math.sin((x + z) / 150);
const slope = (x, z) => ({ slopeX: (heightAt(x + 0.5, z) - heightAt(x - 0.5, z)), slopeZ: (heightAt(x, z + 0.5) - heightAt(x, z - 0.5)) });

const curve = new CatmullRomCurve3(POINTS.map(([x, z]) => new Vector3(x, 0, z)), true, "centripetal");
curve.arcLengthDivisions = 4000;
export const length = curve.getLength();
/** Centre-line points, evenly spaced: position, direction, bend (1/m, + = left) */
export const path = Array.from({ length: COUNT }, (_, i) => {
  const p = curve.getPointAt(i / COUNT);
  const t = curve.getTangentAt(i / COUNT);
  return { x: p.x, z: p.z, dx: t.x, dz: t.z, bend: 0 };
});
path.forEach((p, i) => {
  const a = path[(i + COUNT - 3) % COUNT];
  const b = path[(i + 3) % COUNT];
  p.bend = (b.dx * a.dz - b.dz * a.dx) / ((6 * length) / COUNT);
});
/** Kerbs line every real corner, eased in by a few metres */
path.forEach((p, i) => {
  p.kerb = [-8, -4, 0, 4, 8].some((k) => Math.abs(path[(i + k + COUNT) % COUNT].bend) > 1 / 130);
});

/** Nearest centre-line point: `index`, and `side`, metres to the left (+) or right (−) of it. `hint`: the last index */
export function locate(x, z, hint) {
  let index = 0;
  let best = Infinity;
  const [from, to] = hint === undefined ? [0, COUNT] : [hint - 25, hint + 25];
  for (let k = from; k < to; k++) {
    const i = (k + COUNT) % COUNT;
    const d = (path[i].x - x) ** 2 + (path[i].z - z) ** 2;
    if (d < best) [best, index] = [d, i];
  }
  const p = path[index];
  return { index, side: (x - p.x) * p.dz - (z - p.z) * p.dx };
}

export function surfaceAt(side, index) {
  const off = Math.abs(side) - HALF_WIDTH;
  if (off <= 0) return "road";
  return off <= KERB && path[index].kerb ? "kerb" : "grass";
}

/** The ground under the car for stepCar(), following it round so the search stays short */
export function createGround() {
  const ground = { index: undefined, side: 0, left: "road", right: "road" };
  ground.at = (x, z) => {
    Object.assign(ground, locate(x, z, ground.index));
    ground.left = surfaceAt(ground.side + 0.85, ground.index);
    ground.right = surfaceAt(ground.side - 0.85, ground.index);
    const grass = (ground.left === "grass" ? 0.5 : 0) + (ground.right === "grass" ? 0.5 : 0);
    return { grip: 1 - 0.45 * grass, rolling: 0.012 + 0.09 * grass, ...slope(x, z) };
  };
  return ground;
}

/** Keeps the car inside the barriers: it slides along them and loses speed. Returns how hard it hit (m/s) */
export function collide(car, ground) {
  const p = path[ground.index];
  const limit = BARRIER - 1.1;
  const over = Math.abs(ground.side) - limit;
  if (over <= 0) return 0;
  const sign = Math.sign(ground.side);
  // Outward normal of the barrier
  const nx = p.dz * sign;
  const nz = -p.dx * sign;
  car.x -= nx * over;
  car.z -= nz * over;
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  let wx = fx * car.vx + fz * car.vy;
  let wz = fz * car.vx - fx * car.vy;
  const into = wx * nx + wz * nz;
  if (into <= 0) return 0;
  wx = (wx - nx * into * 1.2) * 0.985;
  wz = (wz - nz * into * 1.2) * 0.985;
  car.vx = wx * fx + wz * fz;
  car.vy = wx * fz - wz * fx;
  // Turn the nose along the barrier
  const along = Math.atan2(p.dx, p.dz);
  const turn = Math.atan2(Math.sin(along - car.heading), Math.cos(along - car.heading));
  car.yawRate = Math.abs(turn) < 1.5 ? turn * 1.5 : 0;
  return into;
}

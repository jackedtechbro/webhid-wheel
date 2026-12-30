/** The lap in the video: a scripted driver in the demo's own car, so the wheel, pedals and force on screen are real values. */
import { autoShift, CAR, createCar, stepCar } from "../car.js";
import { createGround, HALF_WIDTH, path } from "../track.js";

const N = path.length;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const DT = 1 / 120;

/** Every 1/120 s of a drive that starts at path point `from`, already moving at `speed` (m/s) */
export function drive(from, speed, seconds) {
  const p = path[from];
  const car = createCar(p.x, p.z, Math.atan2(p.dx, p.dz));
  car.vx = speed;
  car.gear = 4;
  const ground = createGround();
  let slopes = ground.at(car.x, car.z);
  let [steer, throttle, brake] = [0, 1, 0];
  const log = [];
  for (let t = 0; t < seconds; t += DT) {
    // As fast as the bends ahead allow, with room to brake for them
    let safe = 70;
    for (let k = 0; k < 60; k++) {
      const bend = Math.abs(path[(ground.index + k) % N].bend);
      safe = Math.min(safe, Math.sqrt(9.5 / Math.max(bend, 1e-4) + 2 * 9 * k * 1.75));
    }
    const want = clamp((safe - car.vx) * 0.5, -1, 1);
    throttle += (Math.max(0, want) - throttle) * DT * 9;
    brake += (Math.max(0, -want * 1.3) - brake) * DT * 11;
    // Aim at a point on the road ahead
    const reach = 7 + car.vx * 0.42;
    const aim = path[(ground.index + Math.round(reach / 1.75)) % N];
    const off = Math.atan2(aim.x - car.x, aim.z - car.z) - car.heading;
    const turn = (2 * car.vx * Math.sin(off)) / reach;
    // Like keyboardSteer(): chase that turn rate without pushing the front tyres past their grip
    const flow = Math.atan2(car.vy + CAR.toFront * car.yawRate, car.vx);
    const angle = clamp((2.6 * turn) / car.vx + 0.12 * (turn - car.yawRate), flow - 0.1, flow + 0.1);
    steer += (clamp(-angle / CAR.maxSteer, -1, 1) - steer) * DT * 12;
    const controls = { steer, throttle: clamp(throttle, 0, 1), brake: clamp(brake, 0, 1), clutch: car.shiftTimer > 0 ? 1 : 0 };
    autoShift(car, controls.throttle);
    stepCar(car, { ...controls, clutch: 0 }, DT, (x, z) => (slopes = ground.at(x, z)));
    if (Math.abs(ground.side) > HALF_WIDTH + 1) throw new Error(`the scripted driver left the road after ${t.toFixed(1)} s`);
    const rough = [ground.left, ground.right].includes("kerb") ? 0.7 : 0;
    log.push({ car: { ...car }, controls, slopes, rough, index: ground.index });
  }
  return log;
}

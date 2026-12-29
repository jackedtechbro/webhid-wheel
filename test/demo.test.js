/** Drives the demo's car without graphics: figures a real GT car would give, then laps by wheel and by keyboard */
import assert from "node:assert/strict";
import { test } from "node:test";
import { autoShift, CAR, createCar, keyboardSteer, stepCar } from "../demo/car.js";
import { shiftLights } from "../demo/instruments.js";
import { BARRIER, createGround, HALF_WIDTH, length, locate, path } from "../demo/track.js";

const flat = () => ({ grip: 1, rolling: 0.012, slopeX: 0, slopeZ: 0 });
const DT = 1 / 60;
const run = (car, controls, seconds, each = () => false) => {
  for (let t = 0; t < seconds; t += DT) {
    const c = { steer: 0, throttle: 0, brake: 0, clutch: 0, ...controls };
    autoShift(car, c.throttle);
    stepCar(car, c, DT, flat);
    if (each(t)) return t;
  }
  return seconds;
};

test("track: long enough, no corner too tight for the barrier, no two parts too close", () => {
  assert.ok(length > 1800 && length < 3000, `${length.toFixed(0)} m`);
  const tightest = 1 / Math.max(...path.map((p) => Math.abs(p.bend)));
  assert.ok(tightest > BARRIER + 4, `tightest corner ${tightest.toFixed(0)} m`);
  let gap = Infinity;
  for (let i = 0; i < path.length; i += 4)
    for (let j = i + 60; j < path.length + i - 60; j += 4) {
      const q = path[j % path.length];
      gap = Math.min(gap, Math.hypot(path[i].x - q.x, path[i].z - q.z));
    }
  assert.ok(gap > 2 * BARRIER + 4, `closest parts ${gap.toFixed(0)} m apart`);
  // `side` is + to the left of travel
  const p = path[0];
  assert.ok(Math.abs(locate(p.x + 3 * p.dz, p.z - 3 * p.dx).side - 3) < 0.1);
});

test("car: 0 to 100 km/h, top speed, braking distance and cornering are a GT car's", () => {
  const car = createCar(0, 0, 0);
  const to100 = run(car, { throttle: 1 }, 20, () => car.vx > 27.8);
  assert.ok(to100 > 2.5 && to100 < 5, `0-100 in ${to100.toFixed(1)} s`);
  run(car, { throttle: 1 }, 60);
  assert.ok(car.vx * 3.6 > 240 && car.vx * 3.6 < 310, `top speed ${(car.vx * 3.6).toFixed(0)} km/h`);
  car.vx = 27.8;
  const from = car.z;
  run(car, { brake: 1 }, 10, () => car.vx < 0.3);
  assert.ok(car.z - from > 22 && car.z - from < 42, `100-0 in ${(car.z - from).toFixed(0)} m`);
  assert.ok(Math.abs(car.x) < 0.01, "straight");
  run(car, { brake: 1 }, 5);
  assert.ok(Math.abs(car.vx) < 0.05, "stays stopped");
});

test("car: steer right turns right, the wheel pulls back to centre, and goes light past the limit", () => {
  const car = createCar(0, 0, 0);
  car.vx = 25;
  car.gear = 3;
  run(car, { steer: 0.15, throttle: 0.3 }, 0.8);
  assert.ok(car.yawRate < -0.1 && car.x < 0, "right");
  assert.ok(car.steeringTorque < -0.1, "pulled back left");
  const feel = (steer) => {
    const c = createCar(0, 0, 0);
    c.vx = 30;
    c.gear = 3;
    run(c, { steer, throttle: 0.3 }, 0.25);
    return -c.steeringTorque;
  };
  const torques = [0.05, 0.1, 0.2, 0.3, 0.6, 1].map(feel);
  const peak = Math.max(...torques);
  assert.ok(peak > 0.5 && peak < 1, `peak ${peak.toFixed(2)}`);
  assert.ok(torques.at(-1) < peak * 0.75, `light at full lock: ${torques.map((t) => t.toFixed(2))}`);
});

test("shift lights: dark while cruising, one more at a time, all flashing at the shift point", () => {
  assert.equal(shiftLights(4000, 0, 9), 0);
  let lit = 0;
  for (let rpm = 5000; rpm < CAR.shiftRpm - 200; rpm += 20) {
    const now = shiftLights(rpm, 0, 9);
    assert.ok(now === lit || now === lit + 1, `${lit} then ${now} at ${rpm}`);
    lit = now;
  }
  assert.ok(lit >= 8);
  assert.deepEqual([shiftLights(CAR.shiftRpm, 0, 9), shiftLights(CAR.shiftRpm, 100, 9)], [9, 0]);
});

/** A driver who looks ahead, brakes for the corners and holds the middle of the road */
function lap(steerWith) {
  const start = path[0];
  const car = createCar(start.x, start.z, Math.atan2(start.dx, start.dz));
  const ground = createGround();
  const spacing = length / path.length;
  let steer = 0;
  let done = 0;
  let last = 0;
  let worst = 0;
  let top = 0;
  let t = 0;
  for (; t < 200 && done < path.length; t += DT) {
    ground.at(car.x, car.z);
    done += ((ground.index - last + path.length * 1.5) % path.length) - path.length / 2;
    last = ground.index;
    const at = (m) => path[(ground.index + Math.round(m / spacing)) % path.length];
    const aim = at(6 + car.vx * 0.45);
    const angle = Math.atan2(aim.x - car.x, aim.z - car.z) - car.heading;
    const wanted = Math.atan2(Math.sin(angle), Math.cos(angle));
    let limit = 90;
    for (let m = 0; m < 140; m += 5) limit = Math.min(limit, Math.sqrt(9.5 / Math.max(1e-3, Math.abs(at(m).bend)) + 2 * 8 * m));
    const c = { throttle: car.vx < limit - 1 ? 1 : 0, brake: car.vx > limit + 0.5 ? 0.8 : 0, clutch: 0 };
    steer = c.steer = steerWith(car, wanted, steer);
    autoShift(car, c.throttle);
    stepCar(car, c, DT, ground.at);
    worst = Math.max(worst, Math.abs(ground.side));
    top = Math.max(top, car.vx);
  }
  return { t, worst, top: top * 3.6, finished: done >= path.length };
}

test("a lap with a wheel stays on the road", () => {
  const r = lap((car, wanted) => Math.max(-1, Math.min(1, (-wanted * 2 * 2.6) / (6 + car.vx * 0.45) / CAR.maxSteer)));
  assert.ok(r.finished && r.worst < HALF_WIDTH + 0.5, JSON.stringify(r));
  assert.ok(r.t > 45 && r.t < 100, JSON.stringify(r));
});

test("a lap on the keyboard, keys only fully down or up, stays on the road", () => {
  const r = lap((car, wanted, steer) => keyboardSteer(car, steer, Math.abs(wanted) < 0.03 ? 0 : -Math.sign(wanted), DT));
  assert.ok(r.finished && r.worst < HALF_WIDTH + 1, JSON.stringify(r));
});

test("full throttle and full steering on the keyboard does not spin the car", () => {
  const car = createCar(0, 0, 0);
  let steer = 0;
  let worst = 0;
  for (let t = 0; t < 12; t += DT) {
    steer = keyboardSteer(car, steer, t % 4 < 2 ? 1 : -1, DT);
    autoShift(car, 1);
    stepCar(car, { steer, throttle: 1, brake: 0, clutch: 0 }, DT, flat);
    if (car.vx > 8) worst = Math.max(worst, Math.abs(Math.atan2(car.vy, car.vx)));
  }
  assert.ok(worst < 0.35, `${((worst * 180) / Math.PI).toFixed(0)}° of slide`);
});

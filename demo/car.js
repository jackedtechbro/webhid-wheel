/**
 * The car: a two-axle model with real tyre curves. SI units. Forward is +x, left is +y, turning left is positive.
 * No graphics and no input devices in here, so test/demo.test.js can drive it.
 */
const G = 9.81;
export const CAR = {
  mass: 1300, inertia: 2000, toFront: 1.3, toRear: 1.3, comHeight: 0.42,
  wheelRadius: 0.33, drag: 0.5, downforce: 1.3, grip: 1.3,
  /** Wider rear tyres: the front lets go first, so the car is stable */
  rearGrip: 1.12,
  /** Front wheel angle at full steering lock (rad) */
  maxSteer: 0.36,
  gears: [3.1, 2.15, 1.65, 1.32, 1.1, 0.93], reverse: 2.9, finalDrive: 3.7,
  idleRpm: 1000, shiftRpm: 7300, limitRpm: 7600, brakeForce: 21000,
};
const WHEELBASE = CAR.toFront + CAR.toRear;
/** Slip angle where a tyre grips most (rad) */
const PEAK_SLIP = 0.11;
/** Steering torque that counts as full force on the rim (Nm at the kingpin) */
const FULL_TORQUE = 420;
const STEP = 1 / 500;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const engineTorque = (rpm) => 520 * (1 - ((rpm - 5200) / 6500) ** 2);

export function createCar(x, z, heading) {
  return {
    x, z, heading, vx: 0, vy: 0, yawRate: 0, ax: 0, ay: 0,
    gear: 1, rpm: CAR.idleRpm, steerAngle: 0, shiftTimer: 0, time: 0,
    /** Self-aligning torque for the wheel, −1..1, + = right */
    steeringTorque: 0,
    /** 0 rolling … 1 sliding, for sound */
    slide: 0,
  };
}

/** Sideways tyre force as a share of the grip: rises to a peak, then falls away as the tyre slides */
const tyre = (slip) => -Math.sin(1.35 * Math.atan((2.32 / PEAK_SLIP) * slip));

/** Traction left for steering when `along` is already used for driving or braking */
const sideways = (along, limit) => Math.sqrt(Math.max(0.05, 1 - (along / limit) ** 2));

/**
 * Moves the car `dt` seconds. `controls`: steer −1 left..1 right, throttle / brake / clutch 0..1.
 * `ground(x, z)`: { grip 0..1, rolling, slopeX, slopeZ } under the car.
 */
export function stepCar(car, controls, dt, ground) {
  car.time += dt;
  for (; car.time >= STEP; car.time -= STEP) step(car, controls, ground(car.x, car.z), STEP);
}

function step(car, c, ground, dt) {
  const { mass, toFront, toRear } = CAR;
  const speed = Math.abs(car.vx);
  car.steerAngle = -clamp(c.steer, -1, 1) * CAR.maxSteer;

  // Weight on each axle: static, moved by acceleration, plus downforce
  const shift = (mass * car.ax * CAR.comHeight) / WHEELBASE;
  const aero = CAR.downforce * car.vx * car.vx;
  const loadF = Math.max(500, (mass * G * toRear) / WHEELBASE - shift + aero * 0.45);
  const loadR = Math.max(500, (mass * G * toFront) / WHEELBASE + shift + aero * 0.55);
  const gripF = CAR.grip * ground.grip * loadF;
  const gripR = CAR.grip * CAR.rearGrip * ground.grip * loadR;

  // Slip angles: where each axle is going against where its wheels point
  const cos = Math.cos(car.steerAngle);
  const sin = Math.sin(car.steerAngle);
  const sideF = car.vy + toFront * car.yawRate;
  const slipF = Math.atan2(sideF * cos - car.vx * sin, Math.max(3, Math.abs(car.vx * cos + sideF * sin)));
  const slipR = Math.atan2(car.vy - toRear * car.yawRate, Math.max(3, speed));

  // Engine through the gearbox; the clutch slips at low speed so the car can pull away
  const ratio = (car.gear < 0 ? -CAR.reverse : car.gear === 0 ? 0 : CAR.gears[car.gear - 1]) * CAR.finalDrive;
  const wheelRpm = Math.abs((car.vx / CAR.wheelRadius) * ratio) * (30 / Math.PI);
  car.shiftTimer = Math.max(0, car.shiftTimer - dt);
  const engaged = ratio === 0 || car.shiftTimer > 0 ? 0 : 1 - c.clutch;
  const freeRpm = CAR.idleRpm + c.throttle * (CAR.limitRpm - CAR.idleRpm);
  const targetRpm = engaged > 0.5 ? Math.max(wheelRpm, CAR.idleRpm + c.throttle * 2600 * Math.max(0, 1 - speed / 12)) : freeRpm;
  car.rpm += (Math.min(targetRpm, CAR.limitRpm + 100) - car.rpm) * Math.min(1, dt * 18);
  let drive = 0;
  if (car.rpm < CAR.limitRpm) drive = c.throttle * engineTorque(car.rpm);
  drive -= (1 - c.throttle) * 60 * clamp((wheelRpm - CAR.idleRpm) / 2000, 0, 1); // engine braking
  drive *= (engaged * ratio * 0.92) / CAR.wheelRadius;

  // Traction control eases off as the rear steps out; ABS keeps the brakes just short of locking
  const traction = gripR * (0.9 - 0.6 * clamp(Math.abs(slipR) / PEAK_SLIP, 0, 1));
  const brake = c.brake * CAR.brakeForce;
  const direction = Math.sign(car.vx) * Math.min(1, speed / 0.5);
  const alongF = -direction * Math.min(brake * 0.7, gripF * 0.88);
  // Slowing, the engine and the brakes together must leave the rear tyres enough to steer with, or the car spins
  const pushR = clamp(drive, -traction, traction) - direction * brake * 0.3;
  const alongR = pushR * direction < 0 ? clamp(pushR, -gripR * 0.5, gripR * 0.5) : pushR;

  const acrossF = gripF * tyre(slipF) * sideways(alongF, gripF);
  const acrossR = gripR * tyre(slipR) * sideways(alongR, gripR);

  // Hills pull along their slope
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  const hillX = -mass * G * (ground.slopeX * fx + ground.slopeZ * fz);
  const hillY = -mass * G * (ground.slopeX * fz - ground.slopeZ * fx);
  // Parked: the tyres hold the car still
  const parked = speed < 0.3 && c.throttle < 0.02;

  const resist = Math.sign(car.vx) * (CAR.drag * speed * speed + ground.rolling * mass * G * Math.min(1, speed));
  const forceX = alongF * cos - acrossF * sin + alongR - resist + (parked ? 0 : hillX);
  const forceY = alongF * sin + acrossF * cos + acrossR + (speed < 1 ? 0 : hillY);
  const ax = forceX / mass;
  const ay = forceY / mass;
  car.vx += (ax + car.yawRate * car.vy) * dt;
  car.vy += (ay - car.yawRate * car.vx) * dt;
  car.yawRate += ((toFront * (acrossF * cos + alongF * sin) - toRear * acrossR) / CAR.inertia) * dt;
  if (parked) {
    car.vx *= 0.98;
    car.vy *= 0.98;
    car.yawRate *= 0.98;
  }
  car.ax += (ax - car.ax) * dt * 12;
  car.ay += (ay - car.ay) * dt * 12;
  car.heading += car.yawRate * dt;
  car.x += (fx * car.vx + fz * car.vy) * dt;
  car.z += (fz * car.vx - fx * car.vy) * dt;

  // What the driver feels: the front tyres' side force times its lever arm. The arm shrinks as the tyres near their
  // limit, so the wheel goes light just before the front slides
  const trail = 0.018 + 0.032 * Math.max(0, 1 - Math.abs(slipF) / (PEAK_SLIP * 1.6));
  car.steeringTorque = clamp((acrossF * trail) / FULL_TORQUE, -1, 1);
  const over = Math.max(Math.abs(slipF), Math.abs(slipR)) / PEAK_SLIP;
  car.slide = speed < 4 ? 0 : clamp((over - 0.9) / 1.2, 0, 1);
}

export function shift(car, by) {
  const gear = clamp(car.gear + by, -1, CAR.gears.length);
  if (gear === car.gear) return;
  // No reverse at speed, and no downshift that would over-rev the engine
  if (gear < 0 && car.vx > 2) return;
  if (gear > 0 && by < 0 && car.vx * CAR.gears[gear - 1] * CAR.finalDrive * (30 / Math.PI) > CAR.limitRpm * CAR.wheelRadius) return;
  car.gear = gear;
  car.shiftTimer = 0.09;
}

/** Automatic gearbox for the forward gears */
export function autoShift(car, throttle) {
  if (car.shiftTimer > 0 || car.gear < 1) return;
  const rpmIn = (gear) => (car.vx / CAR.wheelRadius) * CAR.gears[gear - 1] * CAR.finalDrive * (30 / Math.PI);
  if (car.gear < CAR.gears.length && throttle > 0.1 && rpmIn(car.gear) > CAR.shiftRpm - (1 - throttle) * 2000) shift(car, 1);
  else if (car.gear > 1 && rpmIn(car.gear - 1) < 5200 - (1 - throttle) * 1200) shift(car, -1);
}

/**
 * Keys are all or nothing, tyres are not. A held key asks for the fastest turn the car can hold at this speed, no key
 * asks for none, and the steering chases that turn rate. It never turns the front tyres past their best slip angle, so
 * it catches slides too.
 */
export function keyboardSteer(car, previous, direction, dt) {
  const speed = Math.max(4, car.vx);
  const turn = -direction * Math.min(10.5 / speed, (speed * Math.tan(CAR.maxSteer)) / WHEELBASE);
  const angle = (WHEELBASE * turn) / speed + 0.14 * (turn - car.yawRate);
  const flow = Math.atan2(car.vy + CAR.toFront * car.yawRate, speed);
  const slip = PEAK_SLIP + CAR.maxSteer * Math.max(0, 1 - speed / 16);
  const target = clamp(-clamp(angle, flow - slip, flow + slip) / CAR.maxSteer, -1, 1);
  return previous + (target - previous) * Math.min(1, dt * 9);
}

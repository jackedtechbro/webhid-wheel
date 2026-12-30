# webhid-wheel

Add Logitech and Fanatec steering wheels, pedals and force feedback to a three.js or WebGL browser racing game. No dependencies, works with any renderer or framework.

**Status: early release.** No wheel has been confirmed on real hardware with this package yet.

## Install

```bash
npm install webhid-wheel
```

## Use

```js
import { createWheel } from "webhid-wheel";

const wheel = createWheel({ rotation: 540 }); // degrees the car's steering wheel turns, lock to lock

setupButton.onclick = async () => {
  pauseGame(); // while the setup is open, read() reports no wheel and setForce() does nothing
  await wheel.openSetup(); // guided setup, remembered for the next visit
  resumeGame();
};

function frame() {
  const input = wheel.read();
  if (input.connected) {
    car.steer = input.steer; //       -1 left .. 1 right
    car.throttle = input.throttle; // 0 .. 1, and the same for brake and clutch
    car.brake = input.brake;
    if (input.pressed.has("shiftUp")) car.gear++;
    if (input.pressed.has("shiftDown")) car.gear--;
  } // else: your keyboard or gamepad controls
  if (input.lost) pauseGame(); // the wheel was unplugged; its force has already stopped

  wheel.setForce(steeringTorque, onKerb ? 0.5 : 0); // -1 .. 1, + pushes right; then an optional vibration, 0 .. 1
  requestAnimationFrame(frame);
}
```

| | |
| :-- | :-- |
| `createWheel({ rotation, buttons })` | `rotation`: 90 to 2520, 540 by default. `buttons`: the actions the setup asks a wheel button for, `["shiftUp", "shiftDown"]` by default |
| `wheel.openSetup()` | Call it from a click. Resolves when the player closes it |
| `wheel.read()` | Once per frame, paused or not, so a paddle pressed in a menu is not taken for a shift later. `lost` is true for the one frame a wheel was unplugged |
| `wheel.setForce(torque, vibration)` | Every frame while driving. It drops to zero by itself 0.15 s after the calls stop |
| `wheel.setRotation(degrees)` | When the player changes car |
| `wheel.stop()` | No force, now: pause menu, race over |
| `wheel.status` | `connected`, `needsSetup` (offer the setup button), `forceFeedback` (`ready`, `connecting`, `idle`, `unsupported` or `error`), `message` |
| `wheel.diagnose()` | Text for a bug report |
| `wheel.dispose()` | Lets go of the wheel |

What to send as the force: a real wheel pulls back towards straight, so the torque is negative in a right turn. With tyre physics, use the front tyres' self-aligning torque divided by its largest value. Without, `-input.steer * Math.min(1, speed / 20) * 0.6` (speed in m/s) is a fair start.

Browsers hide a wheel until it moves or a button on it is pressed, so a returning player may have to turn it before `connected` is true.

## Demo

In [the repository](https://github.com/jackedtechbro/webhid-wheel), not in the npm package:

```bash
npm install
npm run demo
```

A GT car on a 2 km circuit, for a wheel or the keyboard: WASD or arrows to drive, Shift / Ctrl for gears, Esc or P to pause, C for the cockpit, H to hide the panels. The wheel code is in [demo/main.js](https://github.com/jackedtechbro/webhid-wheel/blob/main/demo/main.js); the tyre physics behind the force is in [demo/car.js](https://github.com/jackedtechbro/webhid-wheel/blob/main/demo/car.js).

## For coding agents

Follow [the step-by-step guide](plugin/skills/add-steering-wheel/SKILL.md), which is also in the npm package. The parts that go wrong most often:

- `openSetup()` must run inside a click, or the browser refuses to list devices.
- Keep the game's existing controls for when `input.connected` is false.
- Do not run the wheel's steering through the keyboard's smoothing or steering limits.
- Call `setForce()` every frame and `stop()` on pause. Check the sign: negative in a right turn. In a game where + steering is left, the signs flip.
- Pause the game while the setup is open.
- Do not write your own axis mappings or HID commands.

To have an agent add it to your game, paste this:

> Add steering wheel, pedal and force feedback support to this game with the npm package `webhid-wheel`. Read its README in node_modules first. Keep the keyboard controls working, add a "Set up wheel" button, and send the car's steering torque as the force.

In Claude Code you can install the guide as a plugin:

```bash
claude plugin marketplace add jackedtechbro/webhid-wheel
claude plugin install webhid-wheel@webhid-wheel
```

## Requirements

- Force feedback needs Chrome or Edge on a computer, on HTTPS or `localhost`. Other browsers may still give steering and pedals.
- A game in an iframe needs `allow="hid; gamepad"` on it.
- Fanatec bases must be in PC mode (red LED). Xbox Logitech wheels and the G923 for PlayStation need Logitech G HUB to switch them to PC mode.

Force starts at 30 % of the wheel's strength, and the player's setting is the most it is ever sent.

## Planned supported devices

The code for these is written and checked against simulated wheels. None has been confirmed on real hardware yet.

| Device | Force feedback |
| :-- | :-- |
| Fanatec GT DD Pro, CSL DD, ClubSport DD, Podium DD1 / DD2, CSL Elite, ClubSport V2 / V2.5, CSR Elite | Planned |
| Logitech G25, G27, G29, Driving Force GT, G920, G923 (Xbox and PlayStation) | Planned |
| Thrustmaster T300RS, T-GT II, T248, TX, TS-XW, TS-PC | Planned; Windows may refuse the commands |
| MOZA, Simucube, VRS and other bases with standard USB force feedback (HID PID) | Planned |
| Logitech G PRO, Driving Force Pro and wheels not listed | Steering and pedals only |

## Develop

In the repository:

```bash
npm test
npm run build
```

`probe/index.html` checks whether a Fanatec base takes force commands from the browser. Serve it with `python3 -m http.server 5178 --bind 127.0.0.1 --directory probe`, then open http://localhost:5178.

To release, raise the version and push it to `main`. GitHub Actions runs the tests and publishes any version npm does not have yet:

```bash
npm version patch
git push --follow-tags
```

`node demo/video/render.mjs` makes the project's video (macOS with Chrome).

## Credits and license

MIT. The drivers and the input code come from [LibreCorsa](https://github.com/librecorsa/librecorsa) by KhazP, at commit `70b4bf7`, the last one released under the MIT License. This project is not affiliated with LibreCorsa or any wheel maker. The Six Seven Labs logo in `demo/video` is not covered by the MIT License.

Command bytes were taken as protocol facts from the Linux drivers [hid-fanatecff](https://github.com/gotzl/hid-fanatecff) and [new-lg4ff](https://github.com/berarma/new-lg4ff); no code was copied from them.

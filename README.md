# webhid-wheel

Steering wheel, pedal and force feedback support for browser racing games: Fanatec, Logitech and more. No dependencies, works with three.js, WebGL or any framework.

## Install

```bash
npm install webhid-wheel
```

## Use

```js
import { createWheel } from "webhid-wheel";

const wheel = createWheel({ rotation: 540 }); // degrees the car's steering wheel turns, lock to lock
setupButton.onclick = () => wheel.openSetup(); // must be a click; the setup is remembered

// every frame
const input = wheel.read();
if (input.connected) {
  car.steer = input.steer; //       -1 left .. 1 right
  car.throttle = input.throttle; // 0 .. 1, and the same for brake and clutch
  car.brake = input.brake;
  if (input.pressed.has("shiftUp")) car.gear++;
} // else keep your keyboard or gamepad controls
wheel.setForce(torque); // -1 .. 1, + pushes right, so negative in a right turn

// pause menu, race over
wheel.stop();
```

Force feedback needs Chrome or Edge on HTTPS or `localhost`. The [guide](plugin/skills/add-steering-wheel/SKILL.md) has the rest: what to send as the force, vibration, extra buttons, iframes and wheel modes.

**Using a coding agent?** Paste this:

> Add steering wheel, pedal and force feedback support to this game with the npm package `webhid-wheel`. Follow node_modules/webhid-wheel/plugin/skills/add-steering-wheel/SKILL.md.

## Planned supported devices

- **Fanatec:** GT DD Pro, CSL DD, ClubSport DD, Podium DD1 / DD2, CSL Elite, ClubSport V2 / V2.5, CSR Elite
- **Logitech:** G923, G920, G29, G27, G25, Driving Force GT
- **Thrustmaster:** T300RS, T-GT II, T248, TX, TS-XW, TS-PC
- **Others:** MOZA, Simucube, VRS and bases with standard USB force feedback

## Demo

**[Drive it in your browser](https://jackedtechbro.github.io/webhid-wheel/):** a GT car on a 2 km circuit, for a wheel or the keyboard. To run it yourself, clone the repository, then `npm install` and `npm run demo`.

## Contributing

Contributors are welcome, and you don't have to write code. The most useful thing is a real wheel: run the demo, then [open an issue](https://github.com/jackedtechbro/webhid-wheel/issues/new) with your wheel, your browser and what happened. Pull requests for fixes and new wheels are welcome too; `npm test` runs the checks.

## License

MIT. Built on wheel code from [LibreCorsa](https://github.com/librecorsa/librecorsa) by KhazP (commit `70b4bf7`, MIT), with protocol facts from [hid-fanatecff](https://github.com/gotzl/hid-fanatecff) and [new-lg4ff](https://github.com/berarma/new-lg4ff). Not affiliated with them or any wheel maker.

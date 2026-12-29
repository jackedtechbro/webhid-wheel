---
name: add-steering-wheel
description: Add steering wheel, pedal and force feedback support (Logitech G29, G920, G923, Fanatec, Thrustmaster, MOZA) to a browser racing or driving game built with three.js, WebGL, Babylon.js or a similar engine. Use when the user wants a sim racing wheel, pedals, paddles or force feedback in a web game, or is building a browser racing game and asks about controllers.
---

# Add a steering wheel to a browser game

Use the `webhid-wheel` npm package. It covers steering, pedals, buttons, a guided setup screen and force feedback, with no dependencies. Do not write Gamepad API axis mappings or WebHID commands by hand: axes differ by wheel and browser, and wrong commands can move a strong motor.

## Steps

1. Find the game's frame loop, where it reads the keyboard, and its pause code.
2. `npm install webhid-wheel`. In a page with no build step, import `https://esm.sh/webhid-wheel` instead.
3. Create one wheel for the page:

   ```js
   import { createWheel } from "webhid-wheel";
   const wheel = createWheel({ rotation: 540 }); // degrees the car's steering wheel turns, lock to lock
   ```

   Use 360 for a formula car, 540 for a GT or arcade car, 900 for a road car.
4. Add a visible "Set up wheel" button. The browser's device list only opens from a click:

   ```js
   button.onclick = async () => {
     pause(); // the game gets no wheel input while the setup is open
     await wheel.openSetup();
     resume();
   };
   ```

5. Read it once per frame, also while paused, beside the existing controls. Keep those: they are used whenever `connected` is false.

   ```js
   const input = wheel.read();
   if (input.connected) {
     steer = input.steer;       // -1 left .. 1 right
     throttle = input.throttle; // 0 .. 1, and the same for brake and clutch
     brake = input.brake;
     if (input.pressed.has("shiftUp")) shiftUp();
     if (input.pressed.has("shiftDown")) shiftDown();
   }
   if (input.lost) pause(); // the wheel was unplugged
   ```

   Check which way the game steers: here + is right. The input is already smooth: do not run it through the keyboard's steering ramp or a speed-sensitive steering limit.
6. Send a force every frame while the player drives with the wheel:

   ```js
   wheel.setForce(torque, vibration); // torque -1 .. 1, + pushes right; vibration 0 .. 1, optional
   ```

7. Call `wheel.stop()` when the game pauses or the race ends.

## What to send as the force

A real wheel pulls back towards straight, so in a right turn the torque is negative.

- **The game has tyre physics:** use the front tyres' self-aligning torque divided by its largest value. It should fall as the front tyres slide; that is how a driver feels the limit.
- **It does not:** `-input.steer * Math.min(1, speed / 20) * 0.6` (speed in m/s) is a fair start.
- **Vibration:** about 0.6 on kerbs, 0.4 on grass, a short 1 for a crash.

## Rules

- `setForce` drops to zero by itself when the calls stop. Do not add a timer that keeps it alive.
- Do not raise the strength in code. It starts at 30 % and the player sets it in the setup screen: strong wheels can hurt hands.
- In React, create the wheel in an effect and return `() => wheel.dispose()` from it. In Next.js, do it in a client component.
- `wheel.status` has `connected`, `needsSetup`, `forceFeedback` and `message`. Show the setup button when `needsSetup` is true.
- For other buttons, pass their names: `createWheel({ buttons: ["shiftUp", "shiftDown", "handbrake"] })`. `input.held` has the ones held down.

## Tell the user

- Force feedback needs Chrome or Edge on a computer, on HTTPS or `localhost`. A game in an iframe (itch.io and similar) needs `allow="hid; gamepad"` on it.
- Fanatec bases must be in PC mode (red LED). Xbox Logitech wheels and the G923 for PlayStation need Logitech G HUB to switch them to PC mode.
- You cannot test force feedback without the wheel. Say so, and ask them to try it with the setup screen's "Test force" button first.

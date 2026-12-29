# webhid-wheel

Steering wheel, pedal and force feedback support for three.js and WebGL browser racing games, aimed at Fanatec and Logitech wheels in Chrome and Edge.

**Status: early work, nothing to install yet.** So far this repo holds one page that checks whether a Fanatec base accepts force commands from the browser. It has been run against a simulated wheel only, not real hardware.

## Fanatec force test

```bash
python3 -m http.server 5178 --bind 127.0.0.1 --directory probe
```

Open http://localhost:5178 in Chrome or Edge and follow the steps on the page. Clamp the base down, set it to PC mode (red LED), and keep a hand near its power button.

The command bytes come from the protocol used by the Linux driver [hid-fanatecff](https://github.com/gotzl/hid-fanatecff). No code was copied from it.

## Planned

- A `createWheel()` API for steering, pedals, buttons and force feedback
- Logitech and Thrustmaster drivers based on the MIT-licensed releases of [LibreCorsa](https://github.com/librecorsa/librecorsa)
- A Fanatec driver, a guided setup screen and a three.js demo

## License

MIT

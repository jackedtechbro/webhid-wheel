/** The car's instruments, drawn on one canvas: the dashboard shows it as a texture, the outside views on screen */
import { CAR } from "./car.js";

const W = 1024;
const H = 440;
const TOP_SPEED = 320;
const TOP_RPM = 9000;
/** Both dials sweep 270°, from lower left to lower right */
const FROM = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;
const INK = "#f1efe6";
const RED = "#ff3b24";
const FONT = '"Avenir Next", "Segoe UI", system-ui, sans-serif';

const SPEEDO = { x: 238, y: 222, r: 196, max: TOP_SPEED, step: 40, minor: 4, name: "km/h", label: (v) => v };
const TACHO = { x: 786, y: 222, r: 196, max: TOP_RPM, step: 1000, minor: 5, name: "rpm × 1000", label: (v) => v / 1000, red: CAR.shiftRpm };

const angleAt = (dial, value) => FROM + SWEEP * Math.min(1, Math.max(0, value / dial.max));

function face(g, dial) {
  const { x, y, r } = dial;
  const metal = g.createLinearGradient(x - r, y - r, x + r, y + r);
  for (const [at, c] of [[0, "#8f959b"], [0.35, "#33373b"], [0.65, "#1d2023"], [1, "#6a7076"]]) metal.addColorStop(at, c);
  g.fillStyle = metal;
  g.beginPath();
  g.arc(x, y, r + 10, 0, 7);
  g.fill();
  const black = g.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
  black.addColorStop(0, "#1d2124");
  black.addColorStop(1, "#070809");
  g.fillStyle = black;
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();

  if (dial.red) {
    g.strokeStyle = RED;
    g.lineWidth = 13;
    g.beginPath();
    g.arc(x, y, r - 14, angleAt(dial, dial.red), angleAt(dial, dial.max));
    g.stroke();
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  const count = (dial.max / dial.step) * dial.minor;
  for (let i = 0; i <= count; i++) {
    const value = (i / dial.minor) * dial.step;
    const major = i % dial.minor === 0;
    const a = angleAt(dial, value);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const inner = r - (major ? 34 : 20);
    g.strokeStyle = dial.red && value >= dial.red ? "#ffffff" : INK;
    g.lineWidth = major ? 6 : 2.5;
    g.beginPath();
    g.moveTo(x + c * inner, y + s * inner);
    g.lineTo(x + c * (r - 7), y + s * (r - 7));
    g.stroke();
    if (major) {
      g.fillStyle = dial.red && value >= dial.red ? RED : INK;
      g.font = `600 ${dial.red ? 40 : 32}px ${FONT}`;
      g.fillText(dial.label(value), x + c * (r - 62), y + s * (r - 62));
    }
  }
  g.fillStyle = "#a9adb0";
  g.font = `500 21px ${FONT}`;
  g.fillText(dial.name, x, y + r * 0.42);
}

function needle(g, dial, value) {
  const { x, y, r } = dial;
  g.save();
  g.translate(x, y);
  g.rotate(angleAt(dial, value));
  g.shadowColor = "#000c";
  g.shadowBlur = 10;
  g.shadowOffsetY = 5;
  g.fillStyle = "#ff5a2e";
  g.beginPath();
  g.moveTo(-34, -6);
  g.lineTo(r - 26, -2);
  g.lineTo(r - 26, 2);
  g.lineTo(-34, 6);
  g.fill();
  g.restore();
  const cap = g.createRadialGradient(x - 6, y - 8, 2, x, y, 27);
  cap.addColorStop(0, "#5c6166");
  cap.addColorStop(1, "#141618");
  g.fillStyle = cap;
  g.beginPath();
  g.arc(x, y, 25, 0, 7);
  g.fill();
}

/** Shift lights, 0..`count`: how many are lit. All flash at the limit */
export function shiftLights(rpm, now, count) {
  const share = (rpm - (CAR.shiftRpm - 1900)) / 1750;
  if (share >= 1) return now % 120 < 70 ? count : 0;
  return Math.max(0, Math.ceil(share * count));
}

export function createInstruments(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  // The faces never change: draw them once
  const back = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const b = back.getContext("2d");
  face(b, SPEEDO);
  face(b, TACHO);

  let speed = 0;
  let rpm = 0;
  let trip = 0;
  return {
    canvas,
    draw(car, automatic, dt) {
      const kmh = Math.abs(car.vx) * 3.6;
      // Needles have weight: they trail the real value by a moment
      speed += (kmh - speed) * Math.min(1, dt * 14);
      rpm += (car.rpm - rpm) * Math.min(1, dt * 24);
      trip += (kmh / 3600) * dt;
      g.clearRect(0, 0, W, H);
      g.drawImage(back, 0, 0);

      // Digital readouts, as on the real thing
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#0b1412";
      g.fillRect(SPEEDO.x - 56, SPEEDO.y + 114, 112, 38);
      g.fillStyle = "#b9e8d2";
      g.font = `500 25px ui-monospace, Menlo, Consolas, monospace`;
      g.fillText(trip.toFixed(1).padStart(6, "0"), SPEEDO.x, SPEEDO.y + 134);
      needle(g, SPEEDO, speed);
      needle(g, TACHO, rpm);

      g.fillStyle = "#0a0c0e";
      g.strokeStyle = "#3a3f44";
      g.lineWidth = 3;
      g.beginPath();
      g.roundRect(452, 116, 120, 208, 14);
      g.fill();
      g.stroke();
      g.fillStyle = car.rpm > CAR.shiftRpm - 150 ? RED : "#ffd23c";
      g.font = `700 112px ${FONT}`;
      g.fillText(car.gear < 0 ? "R" : car.gear === 0 ? "N" : car.gear, 512, 196);
      g.fillStyle = "#c5c9cc";
      g.font = `600 21px ${FONT}`;
      g.fillText(automatic ? "AUTO" : "MANUAL", 512, 292);

      const lit = shiftLights(car.rpm, performance.now(), 6);
      for (let i = 0; i < 6; i++) {
        g.fillStyle = i < lit ? ["#35e06a", "#35e06a", "#ffd23c", "#ffd23c", RED, RED][i] : "#24282b";
        g.beginPath();
        g.arc(457 + i * 22, 82, 8, 0, 7);
        g.fill();
      }
    },
  };
}

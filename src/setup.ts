/** The guided setup: a <dialog> in a shadow root, so neither the game's styles nor its key handlers reach it */
import {
  AxisTracker,
  connectedPads,
  DEFAULT_DAMPING,
  DEFAULT_STRENGTH,
  newlyPressedButton,
  pedalFromSweep,
  snapshotButtons,
  WHEEL_TYPE_DEFAULTS,
  wheelType,
  type ButtonBinding,
  type PadLike,
  type PedalBinding,
  type WheelSettings,
} from "./input.js";
import { PAIR_MESSAGE, type WebHidFfb } from "./webhid-ffb.js";

export interface SetupHost {
  ffb: WebHidFfb;
  settings: WheelSettings | null;
  /** Actions to ask a button for */
  buttons: readonly string[];
  save(settings: WheelSettings): void;
  /** Pulls right, then left; resolves when it is over */
  test(): Promise<void>;
}

const CSS = `
  dialog { box-sizing: border-box; width: min(30rem, calc(100vw - 2rem)); padding: 1.5rem; border: 1px solid #8886; border-radius: 12px;
    font: 16px/1.5 system-ui, sans-serif; color: CanvasText; background: Canvas; color-scheme: light dark; }
  dialog::backdrop { background: #000a; }
  h2 { margin: 0 0 .5rem; font-size: 1.25rem; line-height: 1.3; }
  p { margin: 0 0 1rem; }
  #note:empty { display: none; }
  #note { font-weight: 600; }
  label { display: block; margin: 0 0 1rem; }
  input, progress { display: block; box-sizing: border-box; width: 100%; margin-top: .25rem; font: inherit; }
  small { display: block; opacity: .75; }
  #choices { display: flex; flex-wrap: wrap; gap: .5rem; }
  button { font: inherit; padding: .5rem 1rem; border: 1px solid #8888; border-radius: 8px; color: inherit; background: transparent; cursor: pointer; }
  #close { float: right; padding: 0 .5rem; border: 0; }
  #choices button:first-child { background: #1a5fd0; border-color: #1a5fd0; color: #fff; }
  button:disabled { opacity: .45; cursor: default; }
  :focus-visible { outline: 3px solid #6aa5ff; outline-offset: 2px; }
`;

/** A quarter turn on a 1080° wheel moves the axis 0.17; on one set to 2520°, 0.07 */
const STEER_TRAVEL = 0.06;

interface Choice {
  id: string;
  label: string;
  /** Runs inside the click itself, which the browser's device list needs */
  onClick?: () => void;
}

interface Step {
  title: string;
  text: string;
  choices: Choice[];
  body?: HTMLElement;
  /** Every 10 ms; `pick` ends the step without a click */
  onPoll?: (pads: PadLike[], pick: (id: string) => void) => void;
}

/** "shiftUp" → "shift up" */
const spoken = (action: string) => action.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ").toLowerCase();

/** Thrown by a step when the player closes the screen */
const CLOSED = Symbol("closed");

export function openSetupDialog(host: SetupHost): { done: Promise<void>; close: () => void } {
  const root = document.createElement("div");
  const shadow = root.attachShadow({ mode: "open" });
  shadow.innerHTML = `<style>${CSS}</style><dialog aria-labelledby="title"><button id="close" aria-label="Close">✕</button><h2 id="title"></h2><p id="text"></p><div id="body"></div><p id="note" role="status"></p><div id="choices"></div></dialog>`;
  const $ = (id: string) => shadow.getElementById(id) as HTMLElement;
  const dialog = shadow.querySelector("dialog") as HTMLDialogElement;
  const note = (text: string) => {
    if ($("note").textContent !== text) $("note").textContent = text;
  };
  // Not keyup: a key the game saw go down before this opened must also be seen to come up
  for (const type of ["keydown", "keypress"]) root.addEventListener(type, (e) => e.stopPropagation());
  document.exitPointerLock?.();
  document.body.append(root);
  dialog.showModal();

  let current: Step | null = null;
  let settle: { pick: (id: string) => void; close: () => void } | null = null;
  let closed = false;
  const close = () => {
    closed = true;
    settle?.close();
  };
  $("close").onclick = close;
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });

  // A timer, not animation frames: a heavy scene behind the dialog drops frames, and a quick pedal press with them
  const poll = setInterval(() => {
    if (settle) current?.onPoll?.(connectedPads(), settle.pick);
  }, 10);

  const ask = (step: Step, keepNote = false): Promise<string> =>
    new Promise((resolve, reject) => {
      if (closed) return reject(CLOSED);
      current = step;
      settle = {
        pick: (id) => {
          settle = null;
          resolve(id);
        },
        close: () => reject(CLOSED),
      };
      $("title").textContent = step.title;
      $("text").textContent = step.text;
      $("body").replaceChildren(...(step.body ? [step.body] : []));
      if (!keepNote) note("");
      $("choices").replaceChildren(
        ...step.choices.map((c) => {
          const b = document.createElement("button");
          b.textContent = c.label;
          b.dataset.id = c.id;
          b.onclick = () => {
            c.onClick?.();
            settle?.pick(c.id);
          };
          return b;
        })
      );
      shadow.querySelector<HTMLElement>("#choices button")?.focus();
    });

  const connect = async (choices: Choice[], step: Omit<Step, "choices">) => {
    let connecting: Promise<string | null> | null = null;
    const choice = { id: "connect", label: "Connect wheel", onClick: () => (connecting = host.ffb.connect()) };
    const id = await ask({ ...step, choices: [choice, ...choices] }, true);
    if (id === "connect") {
      note("Connecting…");
      await connecting;
    }
    return id;
  };

  const forceStep = async () => {
    // A wheel allowed on an earlier visit needs no list
    if (host.ffb.status.state !== "ready") await host.ffb.reconnect();
    note("");
    while (host.ffb.status.state !== "ready") {
      const { message } = host.ffb.status;
      if (message && message !== PAIR_MESSAGE) note(message);
      const id = await connect([{ id: "skip", label: "Continue without" }], {
        title: "Connect force feedback",
        text: "Plug in the wheel, switch it to PC mode, then pick it in the browser's list. Hold the rim: it may move.",
      });
      if (id === "skip") return;
    }
  };

  const pedal = async (name: string, optional: boolean, taken: PedalBinding[], steer: WheelSettings["steer"]): Promise<PedalBinding | null> => {
    let retry = false;
    for (;;) {
      const tracker = new AxisTracker();
      const meter = document.createElement("progress");
      meter.setAttribute("aria-label", "Pedal movement");
      const id = await ask(
        {
          title: `Press the ${name} pedal`,
          text: "Press it all the way down, let it go, then choose Next.",
          body: meter,
          choices: [{ id: "next", label: "Next" }, ...(optional ? [{ id: "skip", label: `No ${name}` }] : [])],
          onPoll: (pads) => {
            tracker.observe(pads);
            const t = tracker.strongest(steer);
            meter.value = t ? (t.max - t.min) / 2 : 0;
          },
        },
        retry
      );
      if (id === "skip") return null;
      tracker.observe(connectedPads());
      const p = pedalFromSweep(tracker.strongest(steer));
      retry = true;
      if (!p) note("No pedal movement seen. Press it all the way down, then let it go.");
      else if (taken.some((t) => t.padId === p.padId && t.axis === p.axis && Math.sign(t.full - t.idle) === Math.sign(p.full - p.idle))) {
        note("That pedal is already in use. Press a different one.");
      } else return p;
    }
  };

  const calibrate = async (previous: WheelSettings | null): Promise<WheelSettings> => {
    await forceStep();
    let straight: PadLike[] = [];
    const next = { id: "next", label: "Next" };
    await ask({
      title: "Hold the wheel straight",
      text: "Turn the wheel a little so the browser sees it, bring it back to straight, then choose Next.",
      choices: [next],
      onPoll: (pads) => {
        straight = pads;
        const button = shadow.querySelector<HTMLButtonElement>("#choices button");
        if (button) button.disabled = pads.length === 0;
        note(pads.length === 0 ? "No wheel seen yet. Turn it or press a button on it." : "");
      },
    });
    const centers = new Map(straight.map((p) => [p.id, [...p.axes]]));

    const tracker = new AxisTracker();
    await ask({
      title: "Turn the wheel left",
      text: "Turn it about a quarter turn to the left.",
      choices: [],
      onPoll: (pads, pick) => {
        tracker.observe(pads);
        const t = tracker.strongest();
        if (t && Math.abs(t.last - t.first) >= STEER_TRAVEL) pick("found");
      },
    });
    const turned = tracker.strongest()!;
    const rest = centers.get(turned.padId)?.[turned.axis] ?? 0;
    // A rim held off-centre is not taken as the centre
    const center = Math.abs(rest) < 0.25 ? rest : 0;
    const steer = { padId: turned.padId, axis: turned.axis, center, invert: turned.last > turned.first };
    const defaults = WHEEL_TYPE_DEFAULTS[wheelType(turned.padId) ?? "direct_drive"];
    host.ffb.setRotationDeg(defaults.rotationDeg);

    const throttle = (await pedal("gas", false, [], steer))!;
    const brake = (await pedal("brake", false, [throttle], steer))!;
    const clutch = await pedal("clutch", true, [throttle, brake], steer);

    const buttons: Record<string, ButtonBinding | null> = {};
    for (const action of host.buttons) {
      const before = snapshotButtons(connectedPads());
      let found: ButtonBinding | null = null;
      await ask({
        title: `Press the button for “${spoken(action)}”`,
        text: "Use a paddle or any button on the wheel.",
        choices: [{ id: "skip", label: "Skip" }],
        onPoll: (pads, pick) => {
          found = newlyPressedButton(before, pads);
          if (found) pick("found");
        },
      });
      buttons[action] = found;
    }
    return {
      ...defaults,
      steer,
      throttle,
      brake,
      clutch,
      strength: previous?.strength ?? DEFAULT_STRENGTH,
      damping: previous?.damping ?? DEFAULT_DAMPING,
      invert: previous?.invert ?? false,
      buttons,
    };
  };

  const field = (label: string, hint: string, input: Partial<Pick<HTMLInputElement, "type" | "min" | "max" | "step" | "value" | "required">>, onChange: (v: number) => void) => {
    const el = document.createElement("label");
    const i = Object.assign(document.createElement("input"), input);
    const small = document.createElement("small");
    small.textContent = hint;
    i.onchange = () => {
      if (i.value === "" || !i.checkValidity()) i.value = i.defaultValue;
      onChange(Number(i.value));
    };
    i.defaultValue = String(input.value);
    el.append(label, i, small);
    if (i.type === "range") {
      const shown = document.createElement("output");
      i.oninput = () => (shown.textContent = `: ${i.value}%`);
      shown.textContent = `: ${i.value}%`;
      i.before(shown);
    }
    return el;
  };

  /** Strength, rotation and the test: where a wheel that is set up starts */
  const home = async (start: WheelSettings): Promise<void> => {
    let s = start;
    const change = (patch: Partial<WheelSettings>) => {
      s = { ...s, ...patch };
      host.save(s);
    };
    for (;;) {
      const ready = host.ffb.status.state === "ready";
      if (!ready) note(host.ffb.status.message ?? "Force feedback is not connected.");
      const body = document.createElement("div");
      body.append(
        field("Force strength", "Raise it in small steps. A strong wheel can hurt your hands.", { type: "range", min: "0", max: "100", step: "5", value: String(Math.round(s.strength * 100)) }, (v) => change({ strength: v / 100 })),
        field("Wheel rotation (degrees)", "Must match the rotation in the wheel's own software, if it has any.", { type: "number", min: "90", max: "2520", value: String(s.rotationDeg), required: true }, (v) => change({ rotationDeg: v }))
      );
      const step = { title: "Your wheel is set up", text: "Changes are saved as you make them.", body };
      const redo = { id: "redo", label: "Set up again" };
      const done = { id: "done", label: "Done" };
      const id = ready
        ? await ask({ ...step, choices: [done, { id: "test", label: "Test force" }, redo] }, true)
        : await connect([done, redo], step);
      note("");
      if (id === "done") return;
      if (id === "redo") {
        change(await calibrate(s));
      } else if (id === "test") {
        const over = ask({ title: "Hold the rim", text: "The wheel pulls one way, then the other.", choices: [] });
        void host.test().then(() => settle?.pick("over"));
        await over;
        const felt = await ask({
          title: "Which way did it pull first?",
          text: "It should pull right, then left.",
          choices: [{ id: "right", label: "Right" }, { id: "left", label: "Left" }, { id: "none", label: "I felt nothing" }],
        });
        if (felt === "left") {
          change({ invert: !s.invert });
          note("Direction corrected. Test it again to check.");
        } else if (felt === "none") note("Raise the strength and test again. Check that the base is powered and in PC mode.");
      }
    }
  };

  const done = (async () => {
    try {
      let s = host.settings;
      if (!s) {
        s = await calibrate(null);
        host.save(s);
      }
      await home(s);
    } catch (e) {
      if (e !== CLOSED) throw e;
    } finally {
      clearInterval(poll);
      dialog.close();
      root.remove();
    }
  })();
  return { done, close };
}

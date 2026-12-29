/** Engine, tyres and wind, made with Web Audio. Browsers only allow sound after a click or a key. */
export function createSound() {
  let on = true;
  let audio = null;

  function start() {
    if (audio) return;
    const ctx = new AudioContext();
    const out = new GainNode(ctx, { gain: 0.35 });
    out.connect(ctx.destination);

    const engineGain = new GainNode(ctx, { gain: 0 });
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 600, Q: 1.2 });
    filter.connect(engineGain).connect(out);
    // A six-cylinder fires three times a turn; the half and double notes give it body
    const notes = [[0.5, 0.5, "sawtooth"], [1, 0.45, "sawtooth"], [1.5, 0.16, "square"], [2, 0.12, "sawtooth"]].map(([ratio, gain, type]) => {
      const osc = new OscillatorNode(ctx, { type });
      osc.connect(new GainNode(ctx, { gain })).connect(filter);
      osc.start();
      return { osc, ratio };
    });

    const buffer = new AudioBuffer({ length: ctx.sampleRate * 2, sampleRate: ctx.sampleRate });
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const noise = (type, frequency, Q) => {
      const source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
      const gain = new GainNode(ctx, { gain: 0 });
      source.connect(new BiquadFilterNode(ctx, { type, frequency, Q })).connect(gain).connect(out);
      source.start();
      return gain;
    };
    audio = { ctx, out, engineGain, filter, notes, squeal: noise("bandpass", 1150, 5), wind: noise("lowpass", 500, 0.5), rumble: noise("lowpass", 110, 1), thud: noise("lowpass", 180, 1) };
    out.gain.value = on ? 0.35 : 0;
  }
  addEventListener("keydown", start, { once: true });
  addEventListener("pointerdown", start, { once: true });

  return {
    toggle() {
      on = !on;
      audio?.out.gain.setTargetAtTime(on ? 0.35 : 0, audio.ctx.currentTime, 0.03);
    },
    pause(on) {
      if (on) audio?.ctx.suspend();
      else audio?.ctx.resume();
    },
    update(car, throttle, rough) {
      if (!audio) return;
      const t = audio.ctx.currentTime;
      const set = (param, value, lag = 0.04) => param.setTargetAtTime(value, t, lag);
      for (const { osc, ratio } of audio.notes) set(osc.frequency, (car.rpm / 60) * 3 * ratio, 0.02);
      set(audio.filter.frequency, 350 + car.rpm * 0.28 + throttle * 1500);
      set(audio.engineGain.gain, 0.2 + throttle * 0.32);
      set(audio.squeal.gain, car.slide * 0.5);
      set(audio.wind.gain, Math.min(0.5, (car.vx / 75) ** 2 * 0.6));
      set(audio.rumble.gain, rough * 1.6);
    },
    thud(strength) {
      if (!audio) return;
      const t = audio.ctx.currentTime;
      audio.thud.gain.cancelScheduledValues(t);
      audio.thud.gain.setValueAtTime(strength * 2.5, t);
      audio.thud.gain.setTargetAtTime(0, t + 0.03, 0.08);
    },
  };
}

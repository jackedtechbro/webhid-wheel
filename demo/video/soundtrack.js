/** Music and engine for the video, made with Web Audio: nothing sampled, nothing licensed. Returns a WAV file. */
const RATE = 48000;
const BEAT = 0.5;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

export async function createSoundtrack({ PLUG, PEDALS_IN, WHEEL_IN, GO, CHASE, INSIDE, LIST, CARD, LOGO, LENGTH }, stateAt) {
  const ctx = new OfflineAudioContext(2, LENGTH * RATE, RATE);
  const out = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 5, attack: 0.004, release: 0.16 });
  out.connect(new GainNode(ctx, { gain: 0.8 })).connect(ctx.destination);
  const music = new GainNode(ctx, { gain: 1 });
  music.connect(out);

  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const noise = new AudioBuffer({ length: RATE * 3, sampleRate: RATE });
  noise.getChannelData(0).forEach((_, i, a) => (a[i] = random() * 2 - 1));
  // A garage-sized echo
  const room = new AudioBuffer({ length: RATE * 2.4, sampleRate: RATE, numberOfChannels: 2 });
  for (const c of [0, 1]) room.getChannelData(c).forEach((_, i, a) => (a[i] = (random() * 2 - 1) * Math.exp((-i / RATE) * 3.2)));
  const echo = new ConvolverNode(ctx, { buffer: room });
  echo.connect(new GainNode(ctx, { gain: 0.35 })).connect(out);

  const envelope = (t, peak, attack, decay) => {
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return gain;
  };
  const hiss = (t, peak, attack, decay, type, frequency, Q = 0.8, wet = false, sweepTo = frequency) => {
    const source = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
    const filter = new BiquadFilterNode(ctx, { type, frequency, Q });
    filter.frequency.setValueAtTime(frequency, t);
    filter.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
    const gain = envelope(t, peak, attack, decay);
    source.connect(filter).connect(gain).connect(music);
    if (wet) gain.connect(echo);
    source.start(t, random() * 2);
    source.stop(t + attack + decay + 0.05);
  };
  const tone = (t, type, from, to, peak, attack, decay, { glide = decay, wet = false, cutoff = 18000 } = {}) => {
    const osc = new OscillatorNode(ctx, { type, frequency: from });
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + glide);
    const gain = envelope(t, peak, attack, decay);
    osc.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: cutoff, Q: 1 })).connect(gain).connect(music);
    if (wet) gain.connect(echo);
    osc.start(t);
    osc.stop(t + attack + decay + 0.05);
  };
  const kick = (t, level = 0.95) => {
    tone(t, "sine", 165, 44, level, 0.002, 0.32, { glide: 0.11 });
    hiss(t, level * 0.2, 0.001, 0.02, "highpass", 3000);
  };
  const clap = (t) => hiss(t, 0.42, 0.001, 0.17, "bandpass", 1700, 0.9, true);
  const hat = (t, level) => hiss(t, level, 0.001, 0.045, "highpass", 8500);
  const impact = (t, level = 1) => {
    tone(t, "sine", 95, 27, level, 0.003, 1.5, { glide: 0.6 });
    hiss(t, level * 0.55, 0.002, 0.9, "lowpass", 5000, 0.5, true, 160);
  };
  const click = (t) => {
    hiss(t, 0.7, 0.001, 0.035, "bandpass", 2600, 2, true);
    hiss(t + 0.055, 0.9, 0.001, 0.05, "bandpass", 1300, 2, true);
    tone(t + 0.05, "sine", 180, 60, 0.7, 0.002, 0.2);
  };
  const chime = (t, notes) => notes.forEach((n, i) => tone(t + i * 0.085, "triangle", hz(n), hz(n), 0.2, 0.003, 0.5, { wet: true }));

  // The problem: a low drone and a hit for each line
  for (const n of [28, 35, 40.08]) {
    const osc = new OscillatorNode(ctx, { type: "sawtooth", frequency: hz(n) });
    const filter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 160, Q: 4 });
    filter.frequency.setValueAtTime(160, 0);
    filter.frequency.linearRampToValueAtTime(420, PLUG);
    filter.frequency.exponentialRampToValueAtTime(2600, GO);
    const gain = new GainNode(ctx, { gain: 0.13 });
    gain.gain.setValueAtTime(0.13, GO - 0.13);
    gain.gain.linearRampToValueAtTime(0, GO - 0.1);
    osc.connect(filter).connect(gain).connect(music);
    osc.start(0);
    osc.stop(GO);
  }
  impact(0, 0.8);
  impact(0.5, 0.65);
  impact(1.5, 1);
  hiss(2.5, 0.5, 0.12, 0.12, "bandpass", 900, 1.2, true, 5200);
  hiss(3.3, 0.55, 0.68, 0.03, "bandpass", 300, 0.9, true, 5000);
  for (let t = 1; t < PLUG; t += BEAT / 2) hat(t, 0.05);

  // The answer: plugs fly in, a roll builds, one breath, then go
  impact(PLUG, 0.6);
  for (let t = PLUG; t < GO - 1; t += BEAT) kick(t, 0.6);
  for (let t = PLUG; t < GO - 0.25; t += BEAT / 4) hat(t, 0.04 + 0.08 * ((t - PLUG) / (GO - PLUG)));
  for (let t = 6; t < GO - 0.13; t += t < 7 ? BEAT / 2 : BEAT / 4) hiss(t, 0.08 + 0.13 * (t - 6), 0.001, 0.08, "bandpass", 1500 + 500 * (t - 6), 0.8);
  for (let i = 0; i < 24; i++) hiss(PLUG + 0.32 + i * 0.107, 0.11, 0.001, 0.018, "bandpass", 2600 + random() * 1500, 3); // typing
  hiss(PEDALS_IN - 0.9, 0.4, 0.86, 0.05, "bandpass", 350, 1.6, false, 3200);
  hiss(WHEEL_IN - 0.9, 0.45, 0.86, 0.05, "bandpass", 350, 1.6, false, 4200);
  click(PEDALS_IN);
  chime(PEDALS_IN + 0.08, [76, 83]);
  click(WHEEL_IN);
  chime(WHEEL_IN + 0.08, [76, 83, 88]);

  // Go: E minor, C, G, D, two bars each time round
  const ROOTS = [28, 24, 31, 26];
  const CHORDS = [[64, 67, 71], [60, 64, 67], [59, 62, 67], [57, 62, 66]];
  impact(GO, 1.1);
  for (let step = 0; GO + (step * BEAT) / 4 < LOGO; step++) {
    const t = GO + (step * BEAT) / 4;
    const bar = Math.floor((t - GO) / 2) % 4;
    const calm = t >= LIST; // the device list is for reading
    const last = t >= CARD; // only the melody is left
    if (step % 4 === 0 && !last) kick(t, calm ? 0.6 : 0.95);
    if (step % 8 === 4 && !last) clap(t);
    if (step % 4 === 2) hat(t, last ? 0.08 : 0.2);
    else if (!calm) hat(t, 0.06);
    if (step % 4 !== 0 && !last) tone(t, "sawtooth", hz(ROOTS[bar] + (step % 8 === 7 ? 12 : 0) + 12), hz(ROOTS[bar] + 12), 0.34, 0.004, 0.12, { cutoff: calm ? 380 : 900 });
    const note = CHORDS[bar][[0, 1, 2, 1, 0, 2, 1, 2][step % 8]] + (step % 16 >= 8 ? 12 : 0);
    tone(t, "square", hz(note), hz(note), calm ? 0.028 : 0.05, 0.003, 0.11, { wet: true, cutoff: 3200 });
    if (step % 16 === 0) for (const n of CHORDS[bar]) for (const d of [-0.07, 0.07]) tone(t, "sawtooth", hz(n + d), hz(n + d), 0.045, 0.03, 1.8, { wet: true, cutoff: 1500 });
  }
  for (const t of [CHASE, INSIDE, LIST]) {
    hiss(t - 0.5, 0.35, 0.48, 0.04, "bandpass", 500, 1, false, 6000);
    impact(t, 0.6);
  }
  impact(CARD, 1.1);
  for (const n of [40, 52, 59, 64, 67, 71]) for (const d of [-0.06, 0.06]) tone(CARD, "sawtooth", hz(n + d), hz(n + d), 0.1, 0.01, 11, { wet: true, cutoff: 1900 });
  chime(CARD + 0.75, [76, 83, 88, 95]);
  // The makers' mark: one low note and a chord that rings out
  impact(LOGO, 0.7);
  for (const n of [40, 47, 52, 59, 64, 68]) tone(LOGO, "triangle", hz(n), hz(n), 0.13, 0.01, 6, { wet: true });
  chime(LOGO + 0.4, [80, 83, 88]);

  // The car: its own revs, quiet behind the browser window and loud when it fills the screen
  const engine = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 900, Q: 1.1 });
  const level = new GainNode(ctx, { gain: 0 });
  engine.connect(level).connect(out);
  const oscillators = [[0.5, 0.5, "sawtooth"], [1, 0.45, "sawtooth"], [1.5, 0.16, "square"], [2, 0.12, "sawtooth"]].map(([ratio, gain, type]) => {
    const osc = new OscillatorNode(ctx, { type });
    osc.connect(new GainNode(ctx, { gain })).connect(engine);
    osc.start(GO);
    osc.stop(CARD);
    return { osc, ratio };
  });
  for (let t = GO; t < CARD; t += 1 / 60) {
    const { car, controls } = stateAt(t);
    for (const { osc, ratio } of oscillators) osc.frequency.setTargetAtTime((car.rpm / 60) * 3 * ratio, t, 0.02);
    engine.frequency.setTargetAtTime(350 + car.rpm * 0.28 + controls.throttle * 1500, t, 0.03);
    const near = t >= CHASE && t < LIST ? 0.2 : t < LIST ? 0.075 : 0.02;
    level.gain.setTargetAtTime(near * (0.45 + controls.throttle * 0.55), t, 0.04);
  }
  return wav(await ctx.startRendering());
}

/** 16-bit stereo, brought up to just under full scale and faded at the end */
function wav(buffer) {
  const channels = [buffer.getChannelData(0), buffer.getChannelData(1)];
  let peak = 0;
  for (const c of channels) for (const v of c) peak = Math.max(peak, Math.abs(v));
  const view = new DataView(new ArrayBuffer(44 + buffer.length * 4));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + buffer.length * 4, true);
  text(8, "WAVEfmt ");
  [[16, 16, 4], [20, 1, 2], [22, 2, 2], [24, RATE, 4], [28, RATE * 4, 4], [32, 4, 2], [34, 16, 2]].forEach(([at, v, size]) => (size === 4 ? view.setUint32(at, v, true) : view.setUint16(at, v, true)));
  text(36, "data");
  view.setUint32(40, buffer.length * 4, true);
  for (let i = 0; i < buffer.length; i++) {
    const fade = Math.min(1, (buffer.length - i) / (RATE * 0.5));
    channels.forEach((c, k) => view.setInt16(44 + i * 4 + k * 2, (c[i] / peak) * 0.89 * fade * 32767, true));
  }
  return view.buffer;
}

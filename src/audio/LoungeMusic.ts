/** Endless, softly varying lounge jazz: electric piano, upright bass and brushes. */

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

// Eight-bar progression: [bass root, chord voicing]
const BARS: [number, number[]][] = [
  [38, [53, 57, 60, 64]], // Dm9
  [43, [53, 57, 59, 64]], // G13
  [36, [52, 55, 59, 62]], // Cmaj9
  [45, [55, 58, 61, 64]], // A7b9
  [38, [53, 57, 60, 64]], // Dm9
  [43, [53, 56, 59, 63]], // G7alt
  [40, [55, 59, 62, 66]], // Em9
  [45, [55, 59, 61, 65]], // A7
];
const SCALE = [62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79];

export class LoungeMusic {
  private timer = 0;
  private beat = 0;
  private next = 0;
  private melody = 5;
  private readonly spb = 60 / 88;

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: AudioNode,
    private readonly noise: AudioBuffer,
  ) {}

  start(): void {
    if (this.timer) return;
    this.next = this.ctx.currentTime + 0.15;
    this.timer = window.setInterval(() => this.schedule(), 120);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = 0;
  }

  private schedule(): void {
    if (this.next < this.ctx.currentTime - 0.5) this.next = this.ctx.currentTime + 0.1;
    while (this.next < this.ctx.currentTime + 0.45) {
      this.playBeat(this.beat, this.next);
      this.next += this.spb;
      this.beat = (this.beat + 1) % (BARS.length * 4);
    }
  }

  private playBeat(beat: number, t: number): void {
    const bar = Math.floor(beat / 4);
    const pos = beat % 4;
    const [root, chord] = BARS[bar];
    const nextRoot = BARS[(bar + 1) % BARS.length][0];
    const swing = this.spb * 0.66;

    // Walking bass: root, third-ish, fifth, chromatic approach.
    const walk = [root, root + 4 - (chord.includes(root + 15) ? 1 : 0), root + 7, nextRoot + (Math.random() < 0.5 ? 1 : -1)];
    this.bass(hz(walk[pos]), t, this.spb * 0.92);

    // Sparse piano comping.
    if (pos === 0 || (pos === 2 && Math.random() < 0.4)) {
      const late = pos === 0 && Math.random() < 0.35 ? swing : 0;
      chord.forEach((n, i) => this.keys(hz(n), t + late + i * 0.008, 0.05, pos === 0 ? 1.9 : 0.8));
    }
    // Occasional melody fragments.
    if (Math.random() < 0.3) {
      this.melody = Math.max(0, Math.min(SCALE.length - 1, this.melody + Math.floor(Math.random() * 5) - 2));
      this.keys(hz(SCALE[this.melody]), t + (Math.random() < 0.5 ? swing : 0), 0.055, 0.9);
    }
    // Brushes: ride pattern with a soft backbeat.
    this.brush(t, 0.035, 0.16, 6500);
    if (pos % 2 === 1) {
      this.brush(t, 0.06, 0.22, 2600);
      this.brush(t + swing, 0.025, 0.08, 7000);
    }
  }

  private gain(t: number, level: number, attack: number, length: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    g.connect(this.out);
    return g;
  }

  private keys(f: number, t: number, level: number, length: number): void {
    // Two-operator FM gives the bell-like electric piano attack.
    const { ctx } = this;
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const depth = ctx.createGain();
    carrier.frequency.value = f;
    mod.frequency.value = f * 2;
    depth.gain.setValueAtTime(f * 1.1, t);
    depth.gain.exponentialRampToValueAtTime(f * 0.08, t + 0.5);
    mod.connect(depth).connect(carrier.frequency);
    carrier.connect(this.gain(t, level, 0.006, length));
    for (const o of [carrier, mod]) {
      o.start(t);
      o.stop(t + length + 0.05);
    }
  }

  private bass(f: number, t: number, length: number): void {
    const o = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f * 1.015, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.25);
    o.connect(lp).connect(this.gain(t, 0.3, 0.008, length));
    o.start(t);
    o.stop(t + length + 0.05);
  }

  private brush(t: number, level: number, length: number, freq: number): void {
    const s = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    s.buffer = this.noise;
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 0.6;
    s.connect(f).connect(this.gain(t, level, 0.012, length));
    s.start(t, Math.random() * 0.6, length + 0.05);
  }
}

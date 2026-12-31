import { settings } from '../core/settings';
import { LoungeMusic } from './LoungeMusic';

/** All sounds are synthesised with Web Audio, so there is nothing to download. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private sfx!: GainNode;
  private musicGain!: GainNode;
  private noise!: AudioBuffer;
  private music!: LoungeMusic;
  private lastClick = 0;

  constructor() {
    // Browsers only allow audio after a user gesture.
    const unlock = () => this.unlock();
    for (const e of ['pointerdown', 'pointerup', 'keydown', 'touchend']) addEventListener(e, unlock, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    });
  }

  private unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx = ctx;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.ratio.value = 8;
      limiter.release.value = 0.12;
      limiter.connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.musicGain = ctx.createGain();
      this.sfx.connect(limiter);
      this.musicGain.connect(limiter);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.music = new LoungeMusic(ctx, this.musicGain, this.noise);
      this.applySettings();
    }
    if (this.ctx.state !== 'running' && !document.hidden) void this.ctx.resume();
  }

  applySettings(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfx.gain.setTargetAtTime(settings.sfxOn ? settings.sfxVolume : 0, t, 0.02);
    this.musicGain.gain.setTargetAtTime(settings.musicOn ? settings.musicVolume * 0.6 : 0, t, 0.08);
    if (settings.musicOn && settings.musicVolume > 0) this.music.start();
    else this.music.stop();
  }

  /** Two phenolic balls: a very short bright click whose pitch rises with force. */
  ball(speed: number, pan = 0): void {
    const v = Math.min(1, speed / 5);
    if (!this.ctx || v < 0.004) return;
    const now = this.ctx.currentTime;
    // Merge the dozens of simultaneous clicks of a break into a dense crack.
    if (now - this.lastClick < 0.004 && v < 0.4) return;
    this.lastClick = now;
    const out = this.out(pan);
    const level = Math.pow(v, 0.65) * 0.9;
    this.tone(out, 2350 + v * 700 + Math.random() * 160, level * 0.5, 0.028, 'sine');
    this.tone(out, 4900 + Math.random() * 400, level * 0.22, 0.014, 'sine');
    this.tone(out, 1150, level * 0.2, 0.02, 'triangle');
    this.burst(out, 'bandpass', 3800 + v * 2500, 0.9, level * 0.8, 0.012);
  }

  /** Rubber: a dull thump with a hint of cloth. */
  cushion(speed: number, pan = 0): void {
    const v = Math.min(1, speed / 5);
    if (!this.ctx || v < 0.01) return;
    const out = this.out(pan);
    const level = Math.pow(v, 0.8);
    this.tone(out, 150, level * 0.8, 0.09, 'sine', 78);
    this.burst(out, 'lowpass', 520 + v * 700, 0.6, level * 0.7, 0.07);
  }

  /** Ball drops: hits the leather, then rattles down the return. */
  pocket(speed: number, pan = 0): void {
    if (!this.ctx) return;
    const out = this.out(pan);
    const v = 0.45 + Math.min(0.55, speed / 6);
    this.tone(out, 185, v * 0.8, 0.13, 'sine', 70);
    this.burst(out, 'lowpass', 900, 0.8, v * 0.8, 0.1);
    for (const [d, a] of [[0.09, 0.4], [0.17, 0.26], [0.26, 0.16], [0.33, 0.1]]) {
      this.burst(out, 'bandpass', 620 + Math.random() * 300, 3, v * a, 0.05, d);
      this.tone(out, 330 + Math.random() * 90, v * a * 0.4, 0.05, 'triangle', 240, d);
    }
  }

  /** Leather tip on the cue ball. */
  strike(power: number): void {
    if (!this.ctx) return;
    const out = this.out(0);
    const v = 0.25 + power * 0.75;
    this.tone(out, 720 + power * 240, v * 0.55, 0.035, 'triangle', 420);
    this.tone(out, 210, v * 0.5, 0.06, 'sine', 130);
    this.burst(out, 'bandpass', 1900 + power * 1500, 1.1, v * 0.75, 0.022);
  }

  button(): void {
    if (!this.ctx) return;
    const out = this.out(0);
    this.tone(out, 660, 0.16, 0.05, 'sine', 880);
    this.burst(out, 'highpass', 3000, 0.7, 0.06, 0.012);
  }

  foul(): void {
    if (!this.ctx) return;
    const out = this.out(0);
    this.tone(out, 233, 0.24, 0.28, 'triangle');
    this.tone(out, 185, 0.24, 0.42, 'triangle', 185, 0.16);
  }

  turn(): void {
    if (!this.ctx) return;
    const out = this.out(0);
    this.tone(out, 523, 0.12, 0.2, 'sine');
    this.tone(out, 784, 0.12, 0.3, 'sine', 784, 0.09);
  }

  win(): void {
    if (!this.ctx) return;
    const out = this.out(0);
    [392, 523, 659, 784, 1047].forEach((f, i) => {
      this.tone(out, f, 0.22, i === 4 ? 1.1 : 0.35, 'triangle', f, i * 0.12);
      this.tone(out, f * 2, 0.06, 0.4, 'sine', f * 2, i * 0.12);
    });
  }

  // -------------------------------------------------------------- building blocks

  private out(pan: number): AudioNode {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    p.connect(this.sfx);
    return p;
  }

  private envelope(out: AudioNode, level: number, decay: number, at: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), at + 0.0012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.0012 + decay * 2.2);
    g.connect(out);
    return g;
  }

  private tone(out: AudioNode, freq: number, level: number, decay: number, type: OscillatorType, end = freq, delay = 0): void {
    const ctx = this.ctx!;
    const at = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (end !== freq) o.frequency.exponentialRampToValueAtTime(end, at + decay);
    o.connect(this.envelope(out, level, decay, at));
    o.start(at);
    o.stop(at + decay * 2.4 + 0.01);
  }

  private burst(out: AudioNode, type: BiquadFilterType, freq: number, q: number, level: number, decay: number, delay = 0): void {
    const ctx = this.ctx!;
    const at = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(f).connect(this.envelope(out, level, decay, at));
    s.start(at, Math.random() * 0.7, decay * 2.4 + 0.02);
  }
}

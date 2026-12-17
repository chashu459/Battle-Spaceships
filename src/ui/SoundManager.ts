/**
 * Procedural Web Audio sound effects — no assets. Context is
 * created lazily on first user interaction (autoplay policy).
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;

  /** Call from a user-gesture handler. */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  private tone(
    freqFrom: number,
    freqTo: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqFrom, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(freqTo, 1), t0 + duration);
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private noise(duration: number, cutoffFrom: number, cutoffTo: number, volume: number, delay = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return;
    const t0 = this.ctx.currentTime + delay;
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoffFrom, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(cutoffTo, 10), t0 + duration);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(t0);
  }

  click(): void {
    this.tone(880, 660, 0.07, "sine", 0.12);
  }

  orderSet(): void {
    this.tone(520, 780, 0.12, "triangle", 0.16);
  }

  launch(): void {
    this.noise(0.55, 400, 2400, 0.1);
    this.tone(220, 660, 0.5, "sawtooth", 0.04);
  }

  impact(hit: boolean): void {
    this.noise(0.35, hit ? 1800 : 900, 120, hit ? 0.32 : 0.16);
    this.tone(hit ? 140 : 100, 45, 0.35, "sine", hit ? 0.4 : 0.2);
  }

  explosion(): void {
    this.noise(0.9, 2600, 60, 0.5);
    this.tone(90, 32, 0.9, "sine", 0.55);
  }

  victory(): void {
    [523, 659, 784, 1047].forEach((freq, i) =>
      this.tone(freq, freq, 0.32, "triangle", 0.18, i * 0.14),
    );
  }

  defeat(): void {
    [392, 330, 262, 196].forEach((freq, i) =>
      this.tone(freq, freq, 0.36, "triangle", 0.16, i * 0.16),
    );
  }
}

/** Fully synthesised sound effects (no audio files needed). Music is in music.ts. */
export class Sfx {
  muted = false;
  private ctx?: AudioContext;
  private master?: GainNode;
  private noise?: AudioBuffer;
  private filter?: BiquadFilterNode;
  private samples = new Map<string, AudioBuffer>();
  private loadingSamples?: Promise<void>;
  volume = 0.5;
  /** Told about loud combat sounds, so the music can duck. */
  onLoud?: () => void;
  loud() {
    if (!this.muted && this.volume > 0) this.onLoud?.();
  }
  private ensure() {
    return this.muted ? null : this.context();
  }
  /** The one AudioContext, shared with the music (created even while effects are muted). */
  context() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = "lowpass";
      this.filter.frequency.value = 20000;
      // no audio work (or battery use) while the page is in the background
      document.addEventListener("visibilitychange", () => void (document.hidden ? this.ctx?.suspend() : this.ctx?.resume()));
      this.master.connect(this.filter).connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }
  setVolume(v: number, muted: boolean) {
    this.volume = v;
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : v;
  }
  private fallsGain?: GainNode;
  private fallsLevel = 0;
  private nextDrop = 0;
  /** Waterfall loop (roar plus patter of drops); `level` 0..1 follows the listener's distance. */
  falls(level: number) {
    const c = this.ctx;
    if (!c || !this.master) return; // created by the first tap or key press
    if (!this.fallsGain) {
      if (level <= 0) return;
      this.fallsGain = c.createGain();
      this.fallsGain.gain.value = 0;
      this.fallsGain.connect(this.master);
      for (const [type, f, q, v] of [["lowpass", 520, 0.5, 1], ["bandpass", 2600, 0.6, 0.45]] as const) {
        const src = c.createBufferSource(), fil = c.createBiquadFilter(), g = c.createGain();
        src.buffer = this.noise!;
        src.loop = true;
        fil.type = type;
        fil.frequency.value = f;
        fil.Q.value = q;
        g.gain.value = v;
        src.connect(fil).connect(g).connect(this.fallsGain);
        src.start(0, v % 1);
      }
    }
    if (Math.abs(level - this.fallsLevel) > 0.004 || (level === 0 && this.fallsLevel !== 0)) {
      this.fallsLevel = level;
      this.fallsGain.gain.setTargetAtTime(level * 0.3, c.currentTime, 0.15);
    }
    if (level > 0.25 && c.currentTime > this.nextDrop) {
      this.nextDrop = c.currentTime + 0.12 + Math.random() * 0.25;
      this.hiss(0.09, 1800 + Math.random() * 2200, 700, level * 0.05, 3);
    }
  }
  /** For tests: the loop's current target level. */
  get fallsVolume() {
    return this.fallsLevel;
  }
  /** Muffle everything while the listener is under water. */
  setUnderwater(on: boolean) {
    if (this.filter && this.ctx) this.filter.frequency.setTargetAtTime(on ? 520 : 20000, this.ctx.currentTime, 0.08);
  }
  /** Preload generated action clips after the first user gesture; playback shares the game SFX bus. */
  loadActionSounds() {
    if (this.loadingSamples) return this.loadingSamples;
    const c = this.context();
    if (!c) return Promise.resolve();
    this.loadingSamples = Promise.all([
      "attack-swing", "attack-impact", "blast-cast", "blast-explosion",
      "block-parry", "pickup",
    ].map(async (name) => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}audio/actions/${name}.mp3`);
        if (response.ok) this.samples.set(name, await c.decodeAudioData(await response.arrayBuffer()));
      } catch {
        // Keep the synthesized fallback if an asset is unavailable.
      }
    })).then(() => undefined);
    return this.loadingSamples;
  }
  private playSample(name: string) {
    const buffer = this.samples.get(name);
    if (!buffer || !this.ctx || !this.master) return false;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    source.start();
    return true;
  }
  door() {
    this.hiss(0.5, 260, 110, 0.22, 2, "lowpass");
    this.tone(95, 0.45, "sawtooth", 0.05, 0.8);
  }
  splash() {
    this.hiss(0.5, 2400, 350, 0.3, 0.6, "lowpass");
  }
  stroke() {
    this.hiss(0.22, 900, 300, 0.08, 0.8);
  }
  alert() {
    this.tone(150, 0.3, "sawtooth", 0.07, 1.5);
  }
  enemySwing() {
    this.hiss(0.2, 300, 1300, 0.14, 1.4);
  }
  slam() {
    this.loud();
    this.hiss(0.45, 900, 60, 0.4, 0.6, "lowpass");
    this.tone(75, 0.4, "sine", 0.25, 0.4);
  }
  unlock() {
    this.context();
    void this.loadActionSounds();
  }
  roar(p = 1) {
    this.loud();
    this.tone(110 * p, 0.9, "sawtooth", 0.16, 0.55);
    this.tone(73 * p, 1.1, "square", 0.08, 0.7);
    this.hiss(0.9, 700 * p, 180, 0.22, 0.7, "lowpass");
  }
  fireBreath() {
    this.loud();
    this.hiss(1.9, 500, 1500, 0.34, 0.6);
    this.hiss(1.9, 180, 90, 0.3, 0.5, "lowpass");
  }
  thunder() {
    this.hiss(0.16, 7000, 1500, 0.45, 0.5, "highpass");
    this.hiss(1.3, 700, 50, 0.55, 0.4, "lowpass");
    this.tone(55, 0.9, "sine", 0.3, 0.5);
  }
  sizzle() {
    this.hiss(0.45, 3800, 900, 0.2, 0.9);
    this.tone(90, 0.35, "sawtooth", 0.07, 0.6);
  }
  bubble() {
    this.tone(70 + Math.random() * 50, 0.22, "sine", 0.09, 2.2);
  }
  freeze() {
    this.tone(2400, 0.25, "sine", 0.05, 1.3);
    this.hiss(0.4, 6000, 3000, 0.07, 3);
  }
  tone(freq: number, dur = 0.12, type: OscillatorType = "sine", vol = 0.12, end = 0.5, delay = 0) {
    const c = this.ensure();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * end), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.master!);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  hiss(dur: number, f0: number, f1: number, vol = 0.2, q = 1, type: BiquadFilterType = "bandpass", delay = 0) {
    const c = this.ensure();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noise!;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t0, Math.random() * 0.5);
    s.stop(t0 + dur + 0.02);
  }
  swing(combo = 0) {
    if (this.playSample("attack-swing")) return;
    this.hiss(0.22, 500 + combo * 120, 2600, 0.22, 1.2);
    this.tone(160 + combo * 25, 0.12, "triangle", 0.05, 0.6);
  }
  hit() {
    this.loud();
    if (this.playSample("attack-impact")) return;
    this.hiss(0.12, 3000, 500, 0.35, 0.8);
    this.tone(120, 0.14, "square", 0.14, 0.4);
    this.tone(1400, 0.08, "triangle", 0.08, 0.6);
  }
  clang() {
    this.loud();
    if (this.playSample("block-parry")) return;
    this.tone(1800, 0.3, "triangle", 0.12, 0.8);
    this.tone(2750, 0.22, "square", 0.05, 0.9);
    this.hiss(0.08, 5000, 2000, 0.2, 2);
  }
  jump() {
    this.tone(300, 0.16, "sine", 0.1, 2);
  }
  land(force = 0.5) {
    this.hiss(0.12, 500, 120, 0.12 + force * 0.2, 0.7, "lowpass");
  }
  step() {
    this.hiss(0.06, 700, 250, 0.05, 0.8, "lowpass");
  }
  dash() {
    this.hiss(0.25, 800, 3500, 0.2, 0.7);
  }
  hurt() {
    this.loud();
    this.tone(220, 0.25, "sawtooth", 0.14, 0.4);
    this.hiss(0.15, 1500, 300, 0.2, 1, "lowpass");
  }
  death() {
    this.loud();
    this.tone(260, 0.9, "sawtooth", 0.14, 0.2);
    this.tone(130, 1.2, "triangle", 0.14, 0.3, 0.1);
  }
  blastCast() {
    if (this.playSample("blast-cast")) return;
    this.tone(220, 0.5, "sawtooth", 0.09, 4);
    this.tone(440, 0.5, "sine", 0.1, 3);
    this.hiss(0.5, 400, 4000, 0.18, 1.5);
  }
  explode() {
    this.loud();
    if (this.playSample("blast-explosion")) return;
    this.hiss(0.8, 1800, 60, 0.5, 0.5, "lowpass");
    this.tone(90, 0.6, "sine", 0.3, 0.3);
    this.tone(500, 0.35, "sawtooth", 0.08, 0.3);
  }
  spring() {
    this.tone(180, 0.35, "sine", 0.16, 4);
    this.tone(540, 0.3, "triangle", 0.08, 2.5, 0.05);
  }
  pickup() {
    if (this.playSample("pickup")) return;
    this.tone(880, 0.12, "sine", 0.12, 1.5);
    this.tone(1320, 0.2, "sine", 0.1, 1.2, 0.08);
  }
  seal() {
    [660, 880, 1320, 1760].forEach((f, i) => this.tone(f, 0.5, "sine", 0.1, 0.9, i * 0.1));
  }
  portal() {
    this.tone(440, 0.8, "sine", 0.1, 3);
  }
  crate() {
    this.hiss(0.2, 1200, 200, 0.3, 0.6, "lowpass");
    this.tone(140, 0.12, "square", 0.08, 0.5);
  }
  close() {
    void this.ctx?.close();
  }
}

/**
 * Biome music: two local tracks streamed through Web Audio.
 *
 *   media element -> deck gain -> track gain (distance + biome) -> duck -> music bus (volume) -> speakers
 *
 * Effects keep their own gain chain in audio.ts; both share one AudioContext.
 * A small 10 Hz timer does all the work, so nothing here runs or allocates per frame.
 */
import { biome, islands } from "./world";
import { CITADEL, shoreR } from "./isle";

export type MusicSettings = { music: boolean; musicVolume: number; mute: boolean };

/** Centre of each biome (its castle): Highcrest, Frosthold, Infernum, Paradise. */
export const CENTERS: readonly (readonly [number, number])[] = [[0, -20], [-68, -49], [74, -53], [-56, 56]];
/** Spatial midpoint of the floating islands, used as the music source centre. */
export const ISLAND_MIDPOINT = {
  x: islands.reduce((sum, island) => sum + island.x, 0) / islands.length,
  y: islands.reduce((sum, island) => sum + island.y, 0) / islands.length,
  z: islands.reduce((sum, island) => sum + island.z, 0) / islands.length,
};
export const TUNING = {
  /** Metres past a border before the other track takes over. */
  hysteresis: 3,
  /** Time constant of the volume ramps, seconds. */
  ramp: 0.35,
  /** Overlap of the end of a track with its start, seconds. */
  loopOverlap: 1.5,
  /** Music level while combat is loud, how long it holds, and the ramps. */
  duck: 0.6,
  duckHold: 1.2,
  duckAttack: 0.06,
  duckRelease: 0.6,
  tickMs: 100,
};
const SNOW = 1;
/** Events a browser accepts as a user gesture (a touch counts when the finger lifts). */
const GESTURES = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;

/* ---------------- distance to the biome edge (built once) ---------------- */
const HALF = 200, CELL = 2, N = (HALF * 2) / CELL + 1;
const isSea = (x: number, z: number) => Math.hypot(x, z) > shoreR(x, z) && Math.hypot(x - CITADEL.x, z - CITADEL.z) > CITADEL.r;
/** Biome 0..3, or -1 for the open sea, which counts as an edge. */
export const regionAt = (x: number, z: number) => (isSea(x, z) ? -1 : biome(x, z));

let ids: Int8Array | null = null;
let dist: Float32Array | null = null;
function buildField() {
  if (dist) return;
  const id = (ids = new Int8Array(N * N));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) id[j * N + i] = regionAt(i * CELL - HALF, j * CELL - HALF);
  const d = (dist = new Float32Array(N * N).fill(1e4));
  // cells touching another region are half a cell from the border
  for (let j = 1; j < N - 1; j++)
    for (let i = 1; i < N - 1; i++) {
      const k = j * N + i, v = id[k];
      if (id[k - 1] !== v || id[k + 1] !== v || id[k - N] !== v || id[k + N] !== v) d[k] = CELL / 2;
    }
  const relax = (k: number, n: number, step: number) => {
    if (id[n] === id[k] && d[n] + step < d[k]) d[k] = d[n] + step;
  };
  const D = CELL * Math.SQRT2;
  for (let j = 1; j < N - 1; j++)
    for (let i = 1; i < N - 1; i++) {
      const k = j * N + i;
      relax(k, k - 1, CELL); relax(k, k - N, CELL); relax(k, k - N - 1, D); relax(k, k - N + 1, D);
    }
  for (let j = N - 2; j > 0; j--)
    for (let i = N - 2; i > 0; i--) {
      const k = j * N + i;
      relax(k, k + 1, CELL); relax(k, k + N, CELL); relax(k, k + N + 1, D); relax(k, k + N - 1, D);
    }
}
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Metres from (x,z) to the edge of region `b`; 0 outside it. Bilinear, so it changes smoothly. */
export function edgeDistance(x: number, z: number, b: number) {
  buildField();
  const id = ids!, d = dist!;
  const fx = Math.max(0, Math.min(N - 1.001, (x + HALF) / CELL)), fz = Math.max(0, Math.min(N - 1.001, (z + HALF) / CELL));
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i;
  const a = id[k] === b ? d[k] : 0, c = id[k + 1] === b ? d[k + 1] : 0;
  const e = id[k + N] === b ? d[k + N] : 0, f = id[k + N + 1] === b ? d[k + N + 1] : 0;
  return (a + (c - a) * u) * (1 - v) + (e + (f - e) * u) * v;
}
/** 1 at the biome's centre, 0 at its edge, smoothstep in between. */
export function falloff(x: number, z: number) {
  const b = regionAt(x, z);
  if (b < 0) return 0;
  const e = edgeDistance(x, z, b);
  const c = Math.hypot(x - CENTERS[b][0], z - CENTERS[b][1]);
  const t = e + c > 0 ? clamp01(e / (e + c)) : 1;
  return t * t * (3 - 2 * t);
}

/* ---------------- loop crossfade curves (equal power, built once) ---------------- */
const FADE_IN = new Float32Array(33), FADE_OUT = new Float32Array(33);
for (let i = 0; i < 33; i++) {
  FADE_IN[i] = Math.sin((i / 32) * Math.PI * 0.5);
  FADE_OUT[i] = Math.cos((i / 32) * Math.PI * 0.5);
}

type Deck = { el: HTMLAudioElement; gain: GainNode };
type Track = {
  url: string;
  decks: Deck[];
  cur: number;
  out: GainNode;
  panner?: PannerNode;
  target: number;
  playing: boolean;
  /** Context time the loop overlap ends, or 0. */
  fadeEnd: number;
  /** Context time until which a track that lost focus keeps running (its fade out). */
  holdUntil: number;
  loops: number;
};

export class Music {
  private ctx?: AudioContext;
  private tracks: Track[] = [];
  private bus?: GainNode;
  private duckGain?: GainNode;
  private timer = 0;
  private settings: MusicSettings;
  private x = 0;
  private z = 0;
  private y = 1;
  private menu = true;
  /** 0 = world.mp3, 1 = snow.mp3 */
  private active = 0;
  private busTarget = -1;
  private silentSince = 0;
  private duckUntil = 0;
  private ducked = false;
  private level = 0;
  private context: () => AudioContext | null;

  constructor(context: () => AudioContext | null, settings: MusicSettings) {
    this.context = context;
    this.settings = settings;
  }

  /** Call from a tap or key press: creates the graph and lets the elements play later. */
  unlock() {
    // a page opened straight from disk may not feed media into Web Audio (it would be silent)
    if (location.protocol === "file:") return;
    if (this.ctx) return this.retry();
    const ctx = this.context();
    if (!ctx) return;
    this.ctx = ctx;
    buildField();
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.duckGain = ctx.createGain();
    this.duckGain.connect(this.bus).connect(ctx.destination);
    this.tracks = ["audio/world.mp3", "audio/snow.mp3"].map((url) => {
      const out = ctx.createGain();
      out.gain.value = 0;
      let panner: PannerNode | undefined;
      if (typeof ctx.createPanner === "function") {
        panner = ctx.createPanner();
        panner.panningModel = "HRTF";
        panner.distanceModel = "inverse";
        panner.refDistance = 25;
        panner.maxDistance = 200;
        panner.rolloffFactor = 0.8;
        panner.positionX.value = ISLAND_MIDPOINT.x;
        panner.positionY.value = ISLAND_MIDPOINT.y;
        panner.positionZ.value = ISLAND_MIDPOINT.z;
        out.connect(panner).connect(this.duckGain!);
      } else {
        out.connect(this.duckGain!);
      }
      const decks = [0, 1].map(() => {
        const el = new Audio();
        el.preload = "none"; // nothing is downloaded until the track is needed
        el.load(); // inside the gesture, so iOS allows play() later
        const gain = ctx.createGain();
        ctx.createMediaElementSource(el).connect(gain).connect(out);
        return { el, gain };
      });
      return { url, decks, cur: 0, out, panner, target: 0, playing: false, fadeEnd: 0, holdUntil: 0, loops: 0 };
    });
    document.addEventListener("visibilitychange", this.onVisibility);
    addEventListener("pagehide", this.onVisibility);
    addEventListener("pageshow", this.onVisibility);
    for (const e of GESTURES) addEventListener(e, this.retry, true);
    this.start();
  }

  /** Listener position. Only stores numbers, so it is safe to call every frame. */
  place(x: number, z: number, y = 1) {
    this.x = x;
    this.z = z;
    this.y = y;
    if (this.ctx?.listener) {
      const listener = this.ctx.listener;
      if (typeof listener.positionX?.setValueAtTime === "function") {
        listener.positionX.setValueAtTime(x, this.ctx.currentTime);
        listener.positionY.setValueAtTime(y, this.ctx.currentTime);
        listener.positionZ.setValueAtTime(z, this.ctx.currentTime);
      } else {
        listener.setPosition?.(x, y, z);
      }
    }
  }
  setMenu(on: boolean) {
    this.menu = on;
  }
  apply(s: MusicSettings) {
    this.settings = s;
    this.tick();
  }
  /** Loud combat sound: dip the music for a moment. */
  duck() {
    if (!this.ctx) return;
    this.duckUntil = this.ctx.currentTime + TUNING.duckHold;
    if (!this.ducked) {
      this.ducked = true;
      this.duckGain!.gain.setTargetAtTime(TUNING.duck, this.ctx.currentTime, TUNING.duckAttack);
    }
  }

  private start() {
    if (this.timer || document.hidden) return;
    this.timer = window.setInterval(this.tick, TUNING.tickMs);
    this.tick();
  }

  private play(d: Deck) {
    // a refused play() (autoplay rules, interruption) is retried on the next tap or key
    d.el.play()?.catch(() => {});
  }
  private retry = () => {
    const c = this.ctx;
    if (!c || document.hidden) return;
    if (c.state !== "running") void c.resume();
    for (const t of this.tracks) if (t.playing && t.decks[t.cur].el.paused) this.play(t.decks[t.cur]);
  };
  private onVisibility = (e: Event) => {
    if (document.hidden || e.type === "pagehide") {
      clearInterval(this.timer);
      this.timer = 0;
      for (const t of this.tracks) for (const d of t.decks) d.el.pause();
      void this.ctx?.suspend();
    } else {
      void this.ctx?.resume();
      for (const t of this.tracks) {
        if (!t.playing) continue;
        this.play(t.decks[t.cur]);
        const old = t.decks[1 - t.cur].el;
        if (t.fadeEnd && !old.ended) this.play(t.decks[1 - t.cur]);
      }
      this.start();
    }
  };

  /** Ends a loop overlap: the old deck stops and rewinds, the new one is at full level. */
  private settle(t: Track) {
    const c = this.ctx!, cur = t.decks[t.cur], old = t.decks[1 - t.cur];
    cur.gain.gain.cancelScheduledValues(0);
    cur.gain.gain.value = 1;
    old.gain.gain.cancelScheduledValues(0);
    old.gain.gain.setValueAtTime(0, c.currentTime);
    old.el.pause();
    if (old.el.currentTime > 0) old.el.currentTime = 0;
    t.fadeEnd = 0;
  }

  private loop(t: Track) {
    const c = this.ctx!, el = t.decks[t.cur].el;
    if (t.fadeEnd) {
      if (c.currentTime >= t.fadeEnd) this.settle(t);
      return;
    }
    const length = el.duration;
    if (!(length > 0) || length === Infinity) return;
    const left = length - el.currentTime;
    const next = t.decks[1 - t.cur];
    if (left < 12 && !next.el.src) {
      next.el.preload = "auto";
      next.el.src = t.url;
    }
    if (left <= TUNING.loopOverlap || el.ended) {
      const span = Math.max(0.05, Math.min(TUNING.loopOverlap, left));
      if (!next.el.src) next.el.src = t.url;
      if (next.el.currentTime > 0) next.el.currentTime = 0;
      for (const [g, curve] of [[next.gain.gain, FADE_IN], [t.decks[t.cur].gain.gain, FADE_OUT]] as const) {
        g.cancelScheduledValues(0);
        g.setValueCurveAtTime(curve, c.currentTime, span);
      }
      t.cur = 1 - t.cur;
      t.fadeEnd = c.currentTime + span + 0.05;
      t.loops++;
      this.play(next);
    }
  }

  private tick = () => {
    const c = this.ctx;
    if (!c || document.hidden) return;
    const s = this.settings, now = c.currentTime;
    const volume = s.music && !s.mute ? s.musicVolume : 0;
    if (volume !== this.busTarget) {
      this.busTarget = volume;
      this.bus!.gain.setTargetAtTime(volume, now, 0.03);
      this.silentSince = now;
    }
    if (this.ducked && now > this.duckUntil) {
      this.ducked = false;
      this.duckGain!.gain.setTargetAtTime(1, now, TUNING.duckRelease);
    }

    // which track, with hysteresis: it only changes once clearly inside the other side
    const region = this.menu ? 0 : regionAt(this.x, this.z);
    const want = region < 0 ? this.active : region === SNOW ? 1 : 0; // the sea changes nothing
    if (want !== this.active && (this.menu || edgeDistance(this.x, this.z, region) > TUNING.hysteresis)) {
      this.tracks[this.active].holdUntil = now + TUNING.ramp * 6;
      this.active = want;
    }
    // the menu plays at the chosen volume; in the world it depends on the distance
    this.level = this.menu ? 1 : (region === SNOW) === (this.active === 1) ? falloff(this.x, this.z) : 0;

    const audible = volume > 0 || now - this.silentSince < 0.25;
    for (let i = 0; i < this.tracks.length; i++) {
      const t = this.tracks[i];
      const on = i === this.active;
      const target = on ? this.level : 0;
      if (Math.abs(target - t.target) > 0.002 || (target !== t.target && (target === 0 || target === 1))) {
        t.target = target;
        t.out.gain.setTargetAtTime(target, now, TUNING.ramp);
      }
      const run = audible && (on || now < t.holdUntil);
      if (run && !t.playing) {
        const d = t.decks[t.cur];
        if (!d.el.src) {
          d.el.preload = "auto";
          d.el.src = t.url;
          d.gain.gain.value = 1;
        }
        t.playing = true;
        this.play(d);
      } else if (!run && t.playing) {
        if (t.fadeEnd) this.settle(t);
        t.decks[t.cur].el.pause(); // position is kept for next time
        t.playing = false;
      }
      if (t.playing) this.loop(t);
    }
  };

  /** For tests: what is playing and at what level. */
  debug() {
    return {
      state: this.ctx?.state ?? "locked",
      active: this.active ? "snow" : "world",
      region: regionAt(this.x, this.z),
      falloff: this.level,
      bus: this.bus?.gain.value ?? 0,
      duck: this.duckGain?.gain.value ?? 1,
      time: this.ctx?.currentTime ?? 0,
      tracks: this.tracks.map((t) => ({
        url: t.url,
        gain: t.out.gain.value,
        playing: t.playing,
        loops: t.loops,
        cur: t.cur,
        decks: t.decks.map((d) => ({ src: !!d.el.src, paused: d.el.paused, pos: d.el.currentTime, duration: d.el.duration, gain: d.gain.gain.value })),
      })),
    };
  }
  /** For tests: jump the playing deck close to its end. */
  seekNearEnd(i: number, seconds: number) {
    const t = this.tracks[i], el = t.decks[t.cur].el;
    el.currentTime = el.duration - seconds;
  }

  dispose() {
    clearInterval(this.timer);
    document.removeEventListener("visibilitychange", this.onVisibility);
    removeEventListener("pagehide", this.onVisibility);
    removeEventListener("pageshow", this.onVisibility);
    for (const e of GESTURES) removeEventListener(e, this.retry, true);
    for (const t of this.tracks)
      for (const d of t.decks) {
        d.el.pause();
        d.el.removeAttribute("src");
        d.el.load();
      }
  }
}

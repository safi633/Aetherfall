import { SEEN_N } from "./isle";
/** Persisted settings, HUD layouts and save games. */
import type { Action } from "./world";
import type { HeroId } from "./heroes";

export type Bind = Exclude<Action, never> | "map";
export type Quality = "low" | "medium" | "high";
export type HudItem = { x: number; y: number; s: number; o: number; hidden?: boolean };
export type HudLayout = Partial<Record<string, HudItem>>;

export type Settings = {
  sens: number;
  invertY: boolean;
  sprintToggle: boolean;
  bindings: Record<Bind, string>;
  quality: Quality;
  fps: number;
  shake: boolean;
  reduceFlash: boolean;
  blood: boolean;
  hero: HeroId;
  mapRotate: boolean;
  volume: number;
  mute: boolean; // everything: music and action sounds
  music: boolean;
  musicVolume: number;
  saver: boolean;
  dynRes: boolean; // lower the resolution only while the frame rate is short
  stats: boolean; // on-screen performance display
  letterbox: boolean; // cinematic bars over the menu drone shots
  hud: { phone: HudLayout; pc: HudLayout };
};

export const BIND_LABELS: Record<Bind, string> = {
  forward: "Move forward", back: "Move back", left: "Move left", right: "Move right", jump: "Jump / swim up",
  attack: "Attack", block: "Block (hold)", sprint: "Sprint", interact: "Interact", blast: "Power Blast",
  leap: "Trample leap", dash: "Dash", dive: "Dive (hold)", map: "Map",
};

export const DEFAULT_BINDINGS: Record<Bind, string> = {
  forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", jump: "Space", attack: "Mouse0", block: "Mouse2",
  sprint: "ShiftLeft", interact: "KeyE", blast: "KeyQ", leap: "KeyF", dash: "KeyR", dive: "KeyC", map: "KeyM",
};

export const isPhone = () => matchMedia("(pointer: coarse)").matches;

export const defaultSettings = (): Settings => ({
  sens: 1, invertY: false, sprintToggle: false, bindings: { ...DEFAULT_BINDINGS },
  quality: "high", fps: 60, shake: true, reduceFlash: false, blood: true, hero: "knight", mapRotate: false, volume: 0.5, mute: false, music: true, musicVolume: 0.5, saver: false, dynRes: false, stats: false, letterbox: false,
  hud: { phone: {}, pc: {} },
});

const SET_KEY = "aetherfall.settings.v2";
const SAVE_KEY = "aetherfall.save.v2";

/* Stored data is untrusted: every field is type- and range-checked, unknown keys are dropped. */
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const oneOf = <V>(v: unknown, list: readonly V[], d: V) => (list.includes(v as V) ? (v as V) : d);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function cleanLayout(v: unknown): HudLayout {
  const out: HudLayout = {};
  for (const [k, raw] of Object.entries(obj(v)).slice(0, 24)) {
    if (!/^[a-z]{2,12}$/.test(k)) continue;
    const i = obj(raw);
    out[k] = { x: num(i.x, 0, 1, 0.5), y: num(i.y, 0, 1, 0.5), s: num(i.s, 0.4, 2.5, 1), o: Math.round(num(i.o, 0, 2, 0)), hidden: bool(i.hidden, false) };
  }
  return out;
}
export function loadSettings(): Settings {
  const d = defaultSettings();
  try {
    const s = obj(JSON.parse((localStorage.getItem(SET_KEY) || "null").slice(0, 20000)));
    const binds = obj(s.bindings),
      bindings = { ...d.bindings };
    for (const k of Object.keys(bindings) as Bind[]) if (typeof binds[k] === "string" && /^[A-Za-z0-9]{1,20}$/.test(binds[k] as string)) bindings[k] = binds[k] as string;
    const hud = obj(s.hud);
    return {
      sens: num(s.sens, 0.2, 3, d.sens), invertY: bool(s.invertY, d.invertY), sprintToggle: bool(s.sprintToggle, d.sprintToggle), bindings,
      quality: oneOf(s.quality, ["low", "medium", "high"] as const, d.quality), fps: oneOf(s.fps, [30, 60, 90, 120], d.fps),
      shake: bool(s.shake, d.shake), reduceFlash: bool(s.reduceFlash, d.reduceFlash), blood: bool(s.blood, d.blood), hero: oneOf(s.hero, ["valkyrie", "legion", "knight"] as const, d.hero),
      mapRotate: bool(s.mapRotate, d.mapRotate), volume: num(s.volume, 0, 1, d.volume), mute: bool(s.mute, d.mute), music: bool(s.music, d.music), musicVolume: num(s.musicVolume, 0, 1, d.musicVolume), saver: bool(s.saver, d.saver), dynRes: bool(s.dynRes, d.dynRes), stats: bool(s.stats, d.stats), letterbox: bool(s.letterbox, d.letterbox),
      hud: { phone: cleanLayout(hud.phone), pc: cleanLayout(hud.pc) },
    };
  } catch {
    /* storage blocked or corrupt: use defaults */
    return d;
  }
}
export function storeSettings(s: Settings) {
  try {
    localStorage.setItem(SET_KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
}

export type SaveData = {
  v: 2;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  stamina: number;
  checkpoint: [number, number, number];
  seals: number[];
  chests: string[];
  places: string[];
  seen: string;
  tod?: number;
  dragon?: boolean;
  wyrm?: boolean;
  /** One row of numbers per boat (see ships.ts), and the boat being sailed (-1: none). */
  boats?: number[][];
  helm?: number;
};
/** Returns a fully sanitised save, or null if the stored data is unusable. */
export function parseSave(text: string | null): SaveData | null {
  try {
    if (!text || text.length > 40000) return null;
    const s = obj(JSON.parse(text));
    if (s.v !== 2 || !Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.z)) return null;
    const strings = (v: unknown, re: RegExp, max: number) => (Array.isArray(v) ? v.filter((q): q is string => typeof q === "string" && re.test(q)).slice(0, max) : []);
    const cp = Array.isArray(s.checkpoint) ? s.checkpoint : [];
    return {
      v: 2,
      x: num(s.x, -250, 250, 0), y: num(s.y, -20, 80, 1), z: num(s.z, -250, 250, 42), yaw: num(s.yaw, -1e4, 1e4, 0),
      hp: num(s.hp, 1, 100, 100), stamina: num(s.stamina, 0, 100, 100),
      checkpoint: [num(cp[0], -250, 250, -4.5), num(cp[1], -20, 80, 1), num(cp[2], -250, 250, 44)],
      seals: Array.isArray(s.seals) ? [...new Set(s.seals.filter((q): q is number => Number.isInteger(q) && q >= 0 && q < 5))] : [],
      chests: strings(s.chests, /^[\w:.-]{1,24}$/, 60),
      places: strings(s.places, /^[A-Za-z ]{1,32}$/, 40),
      seen: typeof s.seen === "string" ? s.seen.slice(0, SEEN_N * SEEN_N) : "",
      tod: num(s.tod, 0, 1, 0.34),
      dragon: s.dragon === true,
      wyrm: s.wyrm === true,
      // saves from before boats were stored have neither field
      boats: Array.isArray(s.boats) && s.boats.length === 13 && s.boats.every((b) => Array.isArray(b) && b.length === 10 && b.every((v) => Number.isFinite(v)))
        ? s.boats.map((b: number[]) => [
            num(b[0], -350, 350, 0), num(b[1], -350, 350, 0), num(b[2], -7, 7, 0), num(b[3], 1, 100, 60), Math.round(num(b[4], 0, 8, 6)),
            num(b[5], -7, 7, 0), num(b[6], -40, 40, 0), num(b[7], 0, 30, 0), Math.round(num(b[8], 0, 1, 0)), num(b[9], 0, 60, 0),
          ])
        : undefined,
      helm: Math.round(num(s.helm, -1, 12, -1)),
    };
  } catch {
    return null;
  }
}
export function loadSave(): SaveData | null {
  try {
    return parseSave(localStorage.getItem(SAVE_KEY));
  } catch {
    return null;
  }
}
export function storeSave(s: SaveData) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
}

export const keyName = (code: string) =>
  code.startsWith("Mouse")
    ? ["Left click", "Middle click", "Right click"][Number(code.slice(5))] ?? code
    : code.replace(/^Key|^Digit/, "").replace("ShiftLeft", "Shift").replace("ControlLeft", "Ctrl").replace("Arrow", "");

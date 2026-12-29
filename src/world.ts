import { isleHeight, SEA, EDGE, CITADEL, shoreR } from "./isle";
export { SEA };

export const { sin, cos, abs, max, min, PI } = Math;
// Math.hypot allocates on every call in V8; this is the same value for game-sized numbers
export const hypot = (a: number, b: number, c = 0) => Math.sqrt(a * a + b * b + c * c);
export const clamp = (n: number, a = 0, b = 1) => max(a, min(b, n));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const realms = [
  { name: "Highcrest", x: 0, z: -20, roof: 0x30518b, wall: 0xf6d9ab, flag: 0xc52130 },
  { name: "Frosthold", x: -68, z: -49, roof: 0x379ac5, wall: 0xd9f4ff, flag: 0x3045b9 },
  { name: "Infernum", x: 74, z: -53, roof: 0x922737, wall: 0x543c52, flag: 0xff7812 },
  { name: "Paradise", x: -56, z: 56, roof: 0xd78094, wall: 0xffe5bd, flag: 0x10ada8 },
  { name: "Skyreach", x: 31, z: -26, roof: 0x6340a0, wall: 0xffebcf, flag: 0xe05797 },
];

/**
 * Floating islands, high and well apart. "east" (Eastwatch) hangs directly above
 * Mirrormere: its waterfall drops into the lake and the Storm Dragon circles it.
 */
export const islands = [
  { id: "sky", x: 31, y: 44, z: -26, w: 12 },
  { id: "keep", x: -46, y: 42, z: -32, w: 11 },
  { id: "s1", x: -24, y: 17, z: 17, w: 3.4 },
  { id: "s2", x: -31, y: 29, z: -7, w: 3.2 },
  { id: "east", x: 46, y: 36, z: 38, w: 13 },
];
/** The keep on the waterfall isle: built at the back, clear of the source pool and the pad landing. */
export const FALL_KEEP = { x: 48, y: 36, z: 35, s: 0.63 };
/** Height of the Skyreach isle, shared by its castle, guard and campfire. */
export const SKY_Y = islands[0].y;

export const road = (z: number) =>
  z < -12 ? 0 : sin((42 - z) * 0.119) * 2.7 * clamp((z + 12) / 12);

/** Height of the world's terrain before the castle platforms are flattened. */
function raw(x: number, z: number) {
  const d = hypot(x, z + 20),
    r = abs(x - road(z));
  const hills =
    (1.5 * sin(x * 0.052 + 1.3) * cos(z * 0.047 - 0.4) +
      1.0 * sin(x * 0.091 - z * 0.073 + 2) +
      0.55 * cos(x * 0.13 + z * 0.15)) *
    clamp((r - 5) / 10) *
    clamp((d - 28) / 16);
  return (
    5.7 * clamp((34 - d) / 23) +
    (0.95 * sin(x * 0.17 + z * 0.11) +
      0.64 * cos(z * 0.24 - x * 0.12) +
      0.4 * sin(x * 0.38 - z * 0.21)) *
      clamp((r - 2) / 8) *
      clamp((d - 10) / 12) +
    hills +
    // fine ridged relief on open ground (collision reads this same function)
    0.2 * (1 - abs(sin(x * 0.53 + z * 0.21) * cos(z * 0.47 - x * 0.17))) * clamp((r - 5) / 8) * clamp((d - 30) / 12) +
    max(0, hypot(x, z) - 83) * 0.32
  );
}
const flat = [0, 1, 2, 3].map((i) => ({
  x: realms[i].x,
  z: realms[i].z,
  h: raw(realms[i].x, realms[i].z),
}));
/** Castle platform radius (fully flat) and blend radius. */
export const FLAT_R = 23;
export const BLEND_R = 36;
/** The lake: a carved basin filled with water up to `level`. */
export const LAKE = { x: 46, z: 38, r: 18, bed: 5, h0: 0, level: 0 };
LAKE.h0 = raw(LAKE.x, LAKE.z);
LAKE.level = LAKE.h0 - 0.45;
/** Frozen pond in the snow biome: slippery ice ring around freezing open water. */
export const POND = { x: -72, z: -4, r: 11, hole: 4.6, level: 0 };
POND.level = raw(POND.x, POND.z) - 0.3;
export const isIce = (x: number, z: number) => {
  const d = hypot(x - POND.x, z - POND.z);
  return d < POND.r && d > POND.hole;
};
/**
 * River gorge east of Mirrormere. It starts as a walkable slope at its western
 * head and runs out to the sea, so nobody can be trapped at the bottom.
 */
export const GORGE = { x0: 60, x1: 182, z: 72, bridge: 92 };
export const gorgeZ = (x: number) => GORGE.z + 3 * sin(x * 0.07);
export const inGorge = (x: number, z: number, pad = 0) => x > GORGE.x0 - pad && x < GORGE.x1 && abs(z - gorgeZ(x)) < 7 + pad;
const atSea = (x: number, z: number) => max(abs(x), abs(z)) > EDGE;
export const waterLevel = (x: number, z: number) => (atSea(x, z) || inGorge(x, z) ? SEA : hypot(x - POND.x, z - POND.z) < POND.r ? POND.level : LAKE.level);
export const waterDepth = (x: number, z: number) =>
  inGorge(x, z)
    ? max(0, SEA - height(x, z))
    : atSea(x, z)
    ? hypot(x, z) > shoreR(x, z) - 24 ? max(0, SEA - height(x, z)) : 0
    : hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 2.6 || hypot(x - POND.x, z - POND.z) < POND.hole + 0.6
    ? max(0, waterLevel(x, z) - height(x, z))
    : 0;

/** Edge of the original square world. The island and sea (isle.ts) lie beyond it. */
export const COAST = EDGE;

/* ---- lava ---- */
export const RIVER = { x0: 46, x1: 157, half: 2.7 };
// past the old square the river swings north, away from the beached boats, to its sea fall
export const riverZ = (x: number) => -9 + 2.4 * sin(x * 0.13) - 22 * smooth(100, 150, x);
export const BRIDGES = [56, 74, 124];
/** The channel floor falls steadily from the source to the lip of the sea fall. */
const BED: [number, number][] = [[46, 1.9], [70, 1.45], [100, 1.05], [135, 0.75], [157, 0.45]];
export function riverBed(x: number) {
  for (let i = 1; i < BED.length; i++)
    if (x <= BED[i][0]) return BED[i - 1][1] + (BED[i][1] - BED[i - 1][1]) * clamp((x - BED[i - 1][0]) / (BED[i][0] - BED[i - 1][0]));
  return BED[BED.length - 1][1];
}
/** Depth of molten rock above the floor. */
export const LAVA_DEPTH = 0.5;
/** Where the fall meets the sea. */
export const LAVA_MOUTH = { x: 159.5, z: riverZ(159.5) };
/** Distance to the river centre line (approximately perpendicular). */
export function riverDist(x: number, z: number) {
  if (x < RIVER.x0 - 16 || x > RIVER.x1 + 16) return 99;
  const cx = clamp(x, RIVER.x0, RIVER.x1);
  const slope = riverZ(cx + 0.5) - riverZ(cx - 0.5);
  return hypot(x - cx, (z - riverZ(cx)) / Math.sqrt(1 + slope * slope));
}
export const STONES_X = 88;
export const POOLS: [number, number, number][] = [[47, -23, 3.2], [45, -80, 3.6], [89, 2, 3.2]];
/** 0 = solid ground, 1 = the middle of a lava channel or pool. */
export function lavaK(x: number, z: number) {
  let k = 0;
  if (x > RIVER.x0 && x < RIVER.x1) k = (1 - smooth(RIVER.half - 0.4, RIVER.half + 0.5, riverDist(x, z))) * smooth(RIVER.x0, RIVER.x0 + 2, x);
  for (const [px, pz, r] of POOLS) k = max(k, 1 - smooth(r - 0.7, r + 0.9, hypot(x - px, z - pz)));
  return k;
}
/** Height of the lava surface at a point inside a channel, or null on safe ground. */
const poolK = (x: number, z: number) => POOLS.reduce((k, [px, pz, r]) => max(k, 1 - smooth(r - 0.7, r + 0.9, hypot(x - px, z - pz))), 0);
export function lavaSurface(x: number, z: number) {
  const k = lavaK(x, z);
  if (k <= 0.45) return null;
  return x > RIVER.x0 && x < RIVER.x1 && riverDist(x, z) < RIVER.half + 0.5 ? riverBed(x) + LAVA_DEPTH : height(x, z) + 1.2 * k - 0.55;
}

/** Basalt banks: a level floor, a raised rim, then a walkable slope back to the land. */
function carveRiver(x: number, z: number, h: number) {
  const d = riverDist(x, z);
  if (d > 20) return h;
  const bed = riverBed(x),
    crest = bed + 0.95,
    rim = RIVER.half + 1.6;
  const wide = max(3.5, 2.1 * abs(h - crest));
  let y = d < rim ? bed + (crest - bed) * smooth(RIVER.half - 0.3, RIVER.half + 1.0, d) : crest + (h - crest) * smooth(rim, rim + wide, d);
  if (x > RIVER.x1) {
    // the cliff at the lip and the cove the lava falls into
    const out = smooth(RIVER.x1, RIVER.x1 + 1.6, x),
      side = 1 - smooth(5, 9, abs(z - riverZ(RIVER.x1)));
    y += (min(y, SEA - 2.2) - y) * out * side;
  }
  return y;
}

export function height(x: number, z: number) {
  let h = carveRiver(x, z, baseHeight(x, z));
  if (inGorge(x, z)) {
    // jagged, ridged walls; collision reads this same function
    const d = abs(z - gorgeZ(x)) + 0.7 * abs(sin(x * 0.9 + z * 0.4) * cos(x * 0.37)) * smooth(2.5, 4.5, abs(z - gorgeZ(x)));
    const k = (1 - smooth(3.4, 6.8, d)) * smooth(GORGE.x0, GORGE.x0 + 20, x);
    h += (min(h, SEA - 1.7) - h) * k;
  }
  return h;
}
function baseHeight(x: number, z: number): number {
  let h = raw(x, z);
  const ld = hypot(x - LAKE.x, z - LAKE.z);
  if (ld < 28) {
    h += (LAKE.h0 - h) * (1 - smooth(19, 28, ld));
    // irregular shoreline rather than a perfect circle
    const a = Math.atan2(z - LAKE.z, x - LAKE.x);
    const wobble = (0.09 * sin(3 * a + 0.6) + 0.06 * sin(5 * a + 1)) * smooth(0.35, 1, PI - abs(a)); // even bank at the dock
    h -= LAKE.bed * (1 - smooth(7, LAKE.r, ld * (1 + wobble)));
  }
  for (const f of flat) {
    const d = hypot(x - f.x, z - f.z);
    if (d < BLEND_R) {
      const w = 1 - smooth(FLAT_R, BLEND_R, d);
      h += (f.h - h) * w;
    }
  }
  const pd = hypot(x - POND.x, z - POND.z);
  if (pd < POND.r + 9) {
    h += (POND.level + 0.14 - h) * (1 - smooth(POND.r, POND.r + 9, pd));
    h -= 3.4 * (1 - smooth(POND.hole - 1.1, POND.hole + 0.2, pd));
  }
  if (x > 40) h -= 1.2 * poolK(x, z);
  const edge = max(abs(x), abs(z));
  if (edge > COAST) return isleHeight(x, z, baseHeight);
  return h;
}
export const castleBase = (i: number) => (i < 4 ? flat[i].h : SKY_Y);

export function biome(x: number, z: number) {
  if (hypot(x - POND.x, z - POND.z) < POND.r + 5) return 1;
  const n = sin(z * 0.24 + x * 0.11) * 3 + sin(x * 0.37) * 2;
  return x < -22 + n && z < 3 + n
    ? 1
    : x > 39 + n && z < 4 + n
      ? 2
      : x < -25 + n && z > 16 + n
        ? 3
        : 0;
}
export function ground(x: number, z: number) {
  const b = biome(x, z);
  if (lavaK(x, z) > 0.12) return 0x241a1e;
  if (riverDist(x, z) < RIVER.half + 2.6) return 0x2e2429;
  if (atSea(x, z)) {
    const s = hypot(x, z) - shoreR(x, z);
    if (hypot(x - CITADEL.x, z - CITADEL.z) < CITADEL.r + 3) return abs(sin(x * 1.1)) < 0.12 || abs(sin(z * 1.1)) < 0.12 ? 0x8b8474 : 0xc4baa2;
    if (s > 7) return 0x8a8a68;
    if (s > -3.5) return 0xa58c63;
    if (s > -19 + 2 * sin(x * 0.2) * cos(z * 0.23)) return 0xe8d29c;
    if (abs(x - CITADEL.x) < 2.4 && z > 0 && z < CITADEL.z) return 0xc4baa2;
  }
  if (abs(x - road(z)) < 1.65 + 0.28 * sin(z * 1.2) && z > -21) return 0xe4bb7b;
  if (b === 1) return 0xe4f4ff;
  if (b === 2)
    return abs(sin(z * 0.33 + x * 0.2 + sin(x * 0.5))) < 0.16
      ? 0x7a3226
      : 0x453340;
  if (b === 3) return 0x66c99a;
  if (hypot(x - LAKE.x, z - LAKE.z) < 19.5) return waterDepth(x, z) > 1.6 ? 0x6d7a63 : 0xcdb985;
  return sin(x * 0.4 + z * 0.3) + cos(z * 0.6) > 0.25 ? 0x95bd43 : 0x79ad42;
}

/** Device-independent input, written by the controls layer and read by the simulation. */
export type Action =
  | "forward" | "back" | "left" | "right" | "jump" | "attack" | "sprint" | "interact"
  | "blast" | "block" | "leap" | "dash" | "dive";
export type Input = {
  held: Set<Action>;
  pressed: Set<Action>;
  dx: number;
  dy: number;
  turn: number;
  tilt: number;
};
export const makeInput = (): Input => ({ held: new Set(), pressed: new Set(), dx: 0, dy: 0, turn: 0, tilt: 0 });

export type EnemyInfo = { name: string; hp: number; max: number; boss: boolean };
export type Status = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  stamina: number;
  dead: boolean;
  blast: number;
  blastSec: number;
  leaps: number;
  enemy: EnemyInfo | null;
  area: string;
  areaSeq: number;
  message: string;
  prompt: string;
  sign: string;
  swimming: boolean;
  blocking: boolean;
  seals: number[];
  fps: number;
  burning: boolean;
  freezing: boolean;
  clock: string;
};
export const initial: Status = {
  x: 0, y: 0, z: 42, yaw: 0, hp: 100, stamina: 100, dead: false, blast: 0, blastSec: 0, leaps: 2,
  enemy: null, area: "", areaSeq: 0, message: "", prompt: "", sign: "", swimming: false,
  blocking: false, seals: [], fps: 0, burning: false, freezing: false, clock: "",
};

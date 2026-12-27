/**
 * The island around the original square world: coastline shape, beach and seabed
 * heights, sea level and the Gerstner waves shared by the shader and buoyancy.
 * Nothing inside the original square (|x|,|z| <= 98) is changed by this file.
 */
export const SEA = -2;
export const EDGE = 98;
/** World half-size covered by the map and minimap. */
export const MAP_HALF = 230;
export const SEEN_N = 46;
export const SEEN_CELL = (MAP_HALF * 2) / SEEN_N;
/** The new citadel biome on the southern headland. */
export const CITADEL = { x: 0, z: 146, y: SEA + 5, r: 36, scale: 52 };
/** How far past the shore the current starts dragging swimmers back. */
export const CURRENT = 44;

const { sin, cos, atan2, hypot, min, max, abs, exp, PI } = Math;
const clamp = (v: number, a = 0, b = 1) => max(a, min(b, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Distance from the centre to the waterline in the direction of (x,z). */
export function shoreR(x: number, z: number) {
  const a = atan2(z, x);
  let r = 170 + 9 * sin(2 * a + 0.7) + 8 * sin(3 * a - 1.2) + 5 * sin(7 * a + 2) + 2.5 * sin(13 * a);
  let d = a - PI / 2;
  if (d < -PI) d += 2 * PI;
  r += 40 * exp(-((d / 0.45) ** 2)); // citadel headland
  const square = EDGE / max(abs(cos(a)), abs(sin(a)));
  return max(r, square + 28);
}

export function isleHeight(x: number, z: number, inner: (x: number, z: number) => number) {
  const ex = clamp(x, -EDGE, EDGE),
    ez = clamp(z, -EDGE, EDGE);
  const d = hypot(x - ex, z - ez),
    r = hypot(x, z),
    s = r - shoreR(x, z);
  const top = SEA + 2.4 + 0.45 * sin(x * 0.11 + z * 0.07) * cos(z * 0.13);
  let h: number;
  if (s <= -18) {
    const k = smooth(0, 1, d / (d - s - 18 + 0.001));
    h = inner(ex, ez) * (1 - k) + top * k;
  } else if (s <= 0) h = top + (SEA - 0.15 - top) * smooth(-18, 0, s);
  else if (s <= 10) h = SEA - 0.15 - s * 0.14;
  else h = SEA - 1.55 - min(11, (s - 10) * 0.24) + 0.5 * sin(x * 0.19) * sin(z * 0.17);
  const c = hypot(x - CITADEL.x, z - CITADEL.z);
  if (c < CITADEL.r + 13) {
    // never pull the original square's edge out of place
    const w = (1 - smooth(CITADEL.r, CITADEL.r + 13, c)) * smooth(0, 9, d);
    h += (CITADEL.y - h) * w;
  }
  return h;
}

/* ---- waves: [dirX, dirZ, wavelength, amplitude, steepness] ---- */
export const WAVES: [number, number, number, number, number][] = [
  [1, 0.25, 31, 0.42, 0.55],
  [-0.4, 1, 19, 0.24, 0.6],
  [0.7, -0.75, 11, 0.13, 0.6],
  [-1, -0.3, 6.5, 0.06, 0.5],
];
export const WAVE_GLSL = WAVES.map(([dx, dz, len, amp, q]) => {
  const l = hypot(dx, dz),
    k = (2 * PI) / len;
  return `gw(vec2(${(dx / l).toFixed(4)}, ${(dz / l).toFixed(4)}), ${k.toFixed(5)}, ${amp.toFixed(3)}, ${q.toFixed(3)}, p, amp, off, tx, tz);`;
}).join("\n");

/** Height of the sea surface above SEA at (x,z), matching the vertex shader. */
export function waveAt(x: number, z: number, t: number, depth = 8) {
  const a = smooth(0, 3.5, depth);
  let y = 0;
  for (const [dx, dz, len, amp] of WAVES) {
    const l = hypot(dx, dz),
      k = (2 * PI) / len,
      w = Math.sqrt(9.8 * k);
    y += amp * a * sin(k * ((dx / l) * x + (dz / l) * z) - w * t);
  }
  return y;
}

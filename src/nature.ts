/**
 * Natural scenery: procedural trees, rocks, bushes and grass (with LOD) plus a
 * chunked instancing helper that keeps draw calls and shadow cost low.
 */
import * as T from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { BatchSet, type Source } from "./render/instbatch";
import { rng, treeAtlas, rockTexture, normalFrom } from "./textures";

const { sin, cos, atan2, PI, floor, abs, max, min, sqrt } = Math;
const clamp01 = (v: number) => max(0, min(1, v));

export const windTime = { value: 0 };
/** World-space direction towards the sun, for light shining through leaves. */
export const sunDirection = { value: new T.Vector3(0.4, 0.8, 0.3) };

type BG = T.BufferGeometry;

function finish(g: BG, uvFix?: (u: number, v: number) => [number, number]): BG {
  const out = g.index ? g.toNonIndexed() : g;
  if (uvFix && out.attributes.uv) {
    const uv = out.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const [u, v] = uvFix(uv.getX(i), uv.getY(i));
      uv.setXY(i, u, v);
    }
  }
  if (!out.attributes.uv) {
    out.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  }
  return out;
}
function paintColors(g: BG, fn: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => [number, number, number]) {
  const p = g.attributes.position,
    n = g.attributes.normal;
  const c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const [r, gg, b] = fn(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
    c[i * 3] = r;
    c[i * 3 + 1] = gg;
    c[i * 3 + 2] = b;
  }
  g.setAttribute("color", new T.Float32BufferAttribute(c, 3));
  return g;
}

/** Atlas cells on the leaf half: [u0, v0]; each cell is 0.25 x 0.5. */
const LEAF = { broad: [0.5, 0.5], small: [0.75, 0.5], blossom: [0.5, 0], needle: [0.75, 0] } as const;
type Cell = readonly [number, number];

/**
 * A layered cluster of alpha-cut leaf cards at random angles. Normals are bent
 * away from the canopy centre so the whole crown shades as one soft, round mass,
 * and inner and lower leaves are darkened.
 */
function leaves(r: () => number, at: T.Vector3, radius: number, n: number, size: number, cell: Cell, c0: number, c1: number, core: T.Vector3, span: number) {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [];
  const a = new T.Color(c0),
    b = new T.Color(c1),
    tmp = new T.Color(),
    q = new T.Quaternion(),
    e = new T.Euler(),
    v = new T.Vector3(),
    nn = new T.Vector3();
  for (let i = 0; i < n; i++) {
    const c = new T.Vector3(r() - 0.5, (r() - 0.5) * 0.75, r() - 0.5).multiplyScalar(radius * 1.7).add(at);
    e.set((r() - 0.5) * 1.9, r() * 6.283, (r() - 0.5) * 1.9);
    q.setFromEuler(e);
    const h = size * (0.75 + r() * 0.5) * 0.5,
      flip = r() < 0.5;
    const corner = [
      [-h, -h, 0, 0],
      [h, -h, 1, 0],
      [h, h, 1, 1],
      [-h, h, 0, 1],
    ];
    const tone = 0.85 + r() * 0.3;
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [x, y, u, w] = corner[k];
      v.set(x, y, 0).applyQuaternion(q).add(c);
      pos.push(v.x, v.y, v.z);
      nn.subVectors(v, core).normalize();
      nn.y += 0.35;
      nn.normalize();
      nor.push(nn.x, nn.y, nn.z);
      uv.push(cell[0] + (flip ? 1 - u : u) * 0.25, cell[1] + w * 0.5);
      const height = clamp01((v.y - core.y) / span + 0.55),
        outer = clamp01(v.distanceTo(core) / span);
      tmp.copy(a).lerp(b, height).multiplyScalar(tone * (0.55 + 0.45 * outer));
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  return g;
}

/** Surface roots spreading from the base of a trunk. */
function roots(r: () => number, radius: number, c0: number, c1: number) {
  const out: BG[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 2 * PI + r() * 0.8,
      len = radius * (2.2 + r() * 1.4);
    const mid = new T.Vector3(cos(a) * len * 0.55, 0.17 + r() * 0.08, sin(a) * len * 0.55);
    out.push(tube(new T.Vector3(cos(a) * radius * 0.4, radius * 1.5, sin(a) * radius * 0.4), mid, radius * 0.5, radius * 0.27, 5, c0, c1));
    out.push(tube(mid, new T.Vector3(cos(a + 0.25) * len, -0.08, sin(a + 0.25) * len), radius * 0.27, 0.03, 5, c0, c1));
  }
  return out;
}

/** Tapered tube from p0 to p1 (bark UVs). */
function tube(p0: T.Vector3, p1: T.Vector3, r0: number, r1: number, seg: number, c0: number, c1: number) {
  const len = p0.distanceTo(p1);
  const g = new T.CylinderGeometry(r1, r0, len, seg, 1, true);
  g.translate(0, len / 2, 0);
  const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
  g.applyQuaternion(q);
  g.translate(p0.x, p0.y, p0.z);
  const col = new T.Color(c0),
    col1 = new T.Color(c1),
    tmp = new T.Color();
  const pos = g.attributes.position,
    arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = clamp01((pos.getY(i) - min(p0.y, p1.y)) / max(0.01, abs(p1.y - p0.y) + len * 0.2));
    tmp.copy(col).lerp(col1, t);
    arr[i * 3] = tmp.r;
    arr[i * 3 + 1] = tmp.g;
    arr[i * 3 + 2] = tmp.b;
  }
  g.setAttribute("color", new T.Float32BufferAttribute(arr, 3));
  return finish(g, (u, v) => [0.02 + u * 0.46, v]);
}

/** Trunk with root flare, lean and bumpy bark profile. */
function trunk(h: number, r0: number, r1: number, flare: number, lean: number, seed: number, seg: number, c0: number, c1: number) {
  const g = new T.CylinderGeometry(r1, r0, h, seg, seg > 6 ? 11 : 2, true);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position,
    col = new Float32Array(p.count * 3),
    a = new T.Color(c0),
    b = new T.Color(c1),
    tmp = new T.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i),
      t = y / h;
    const ang = atan2(p.getZ(i), p.getX(i));
    const f = 1 + flare * Math.pow(1 - t, 5) * (0.7 + 0.5 * sin(ang * 3 + seed)) + 0.09 * sin(ang * 5 + seed + t * 9) + 0.07 * abs(sin(ang * 8 - t * 17 + seed * 2)) - 0.035;
    p.setXYZ(i, p.getX(i) * f + lean * t * t, y, p.getZ(i) * f);
    tmp.copy(a).lerp(b, clamp01(t * 1.2));
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return finish(g, (u, v) => [0.02 + u * 0.46, v]);
}

export type TreeKind = "oak" | "birch" | "pine" | "snowpine" | "dead" | "blossom" | "autumn" | "oak2";
export type TreeVariant = { kind: TreeKind; hi: BG; lo: BG; tr: number; th: number };

const PAL: Record<string, [number, number]> = {
  oak: [0x2f6220, 0x9fd44e],
  oak2: [0x47741f, 0xc2dc52],
  autumn: [0x9a3512, 0xffb53a],
  blossom: [0xd4668f, 0xffdbe9],
  birch: [0x5b8a26, 0xd2ea62],
};
const BARK = 0x9a7254,
  BARK2 = 0xbb9878;

/** Recursive branching: each limb splits into thinner, shorter children and ends in leaves. */
function grow(parts: BG[], r: () => number, from: T.Vector3, dir: T.Vector3, len: number, rad: number, depth: number, tips: T.Vector3[], seg: number, c0: number, c1: number) {
  const to = from.clone().addScaledVector(dir, len);
  // a bent limb: two tubes through an off-axis middle point
  const mid = from.clone().lerp(to, 0.5).add(new T.Vector3((r() - 0.5) * len * 0.18, (r() - 0.3) * len * 0.14, (r() - 0.5) * len * 0.18));
  if (seg) parts.push(tube(from, mid, rad, rad * 0.8, seg, c0, c1), tube(mid, to, rad * 0.8, rad * 0.6, seg, c0, c1));
  if (depth <= 0) {
    tips.push(to);
    return;
  }
  const kids = 2 + (r() > 0.55 ? 1 : 0),
    spin = r() * 6.28;
  for (let k = 0; k < kids; k++) {
    const a = spin + (k / kids) * 6.28;
    const d = dir.clone().add(new T.Vector3(cos(a) * 0.85, (r() - 0.35) * 0.7, sin(a) * 0.85)).normalize();
    grow(parts, r, k ? mid.clone().lerp(to, r()) : to, d, len * (0.62 + r() * 0.18), rad * 0.55, depth - 1, tips, seg, c0, c1);
  }
}

function broadleaf(kind: "oak" | "oak2" | "autumn" | "blossom", seed: number, lod: boolean): BG {
  const r = rng(seed * 977 + 13);
  const [c0, c1] = PAL[kind];
  const cell = kind === "blossom" ? LEAF.blossom : LEAF.broad;
  const th = 2.3 + r() * 0.9,
    lean = (r() - 0.5) * 0.5;
  const parts: BG[] = [trunk(th, 0.36, 0.2, 1.1, lean, seed, lod ? 5 : 11, 0x84614a, BARK2)];
  if (!lod) parts.push(...roots(r, 0.34, 0x6e5240, BARK));
  const tips: T.Vector3[] = [];
  const nb = 4 + floor(r() * 2);
  for (let i = 0; i <= nb; i++) {
    const a = (i / nb) * 2 * PI + r() * 0.8,
      up = i === nb; // central leader
    const t0 = up ? th * 0.97 : th * (0.62 + 0.38 * r());
    const from = new T.Vector3(lean * (t0 / th) ** 2, t0, 0);
    const dir = new T.Vector3(up ? 0 : cos(a), up ? 1 : 0.45 + r() * 0.5, up ? 0 : sin(a)).normalize();
    grow(parts, r, from, dir, 1.45 + r() * 0.7, up ? 0.17 : 0.14, 1, tips, lod ? 0 : 5, BARK, BARK2);
  }
  const core = new T.Vector3(lean, th + 1.7, 0);
  tips.forEach((p, i) => {
    if (lod) {
      if (i % 2 === 0) parts.push(leaves(r, p, 0.7, 3, 2.3, cell, c0, c1, core, 3.4));
    } else parts.push(leaves(r, p, 0.62, 8, 1.15, cell, c0, c1, core, 3.4));
  });
  parts.push(leaves(r, core, lod ? 1.1 : 1.5, lod ? 7 : 24, lod ? 2.2 : 1.25, cell, c0, c1, core, 3.4));
  return mergeGeometries(parts)!;
}

function birch(seed: number, lod: boolean): BG {
  const r = rng(seed * 331 + 5);
  const [c0, c1] = PAL.birch;
  const th = 4.8 + r() * 1.4,
    lean = (r() - 0.5) * 0.7;
  const parts: BG[] = [trunk(th, 0.2, 0.07, 0.7, lean, seed, lod ? 5 : 9, 0xdad4c4, 0xf1ede2)];
  if (!lod) parts.push(...roots(r, 0.17, 0x8d8678, 0xcfc8b8));
  const core = new T.Vector3(lean * 0.6, th * 0.78, 0);
  for (let i = 0; i < 9; i++) {
    const t = 0.48 + i * 0.058,
      a = i * 2.4 + r();
    const from = new T.Vector3(lean * t * t, th * t, 0);
    const to = from.clone().add(new T.Vector3(cos(a) * (1.15 - i * 0.05), 0.55 + r() * 0.4, sin(a) * (1.15 - i * 0.05)));
    if (!lod) parts.push(tube(from, to, 0.05, 0.015, 4, 0xbfb8a8, 0x6e5a40));
    if (lod) {
      if (i % 2 === 0) parts.push(leaves(r, to, 0.5, 3, 1.8, LEAF.small, c0, c1, core, 2.8));
    } else parts.push(leaves(r, to, 0.5, 7, 0.85, LEAF.small, c0, c1, core, 2.8));
  }
  parts.push(leaves(r, new T.Vector3(lean, th + 0.4, 0), 0.5, lod ? 3 : 10, lod ? 1.5 : 0.9, LEAF.small, c0, c1, core, 2.8));
  return mergeGeometries(parts)!;
}

function pine(seed: number, lod: boolean, snow: boolean): BG {
  const r = rng(seed * 719 + 31);
  const th = 1.4 + r() * 0.5,
    H = 6.5 + r() * 2.5;
  const parts: BG[] = [trunk(H * 0.9, 0.3, 0.05, 0.8, (r() - 0.5) * 0.2, seed, lod ? 5 : 9, 0x4b3427, 0x6b4a36)];
  if (!lod) parts.push(...roots(r, 0.27, 0x3f2b20, 0x5a3e2c));
  const c0 = snow ? 0x2c5c4a : 0x1f5434,
    c1 = snow ? 0xe8f4ff : 0x66b060;
  const tiers = lod ? 4 : 9;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1),
      y = th + f * (H - th - 0.7),
      rad = (2.2 - 1.75 * f) * (0.9 + r() * 0.2);
    const n = lod ? 3 : 6;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 2 * PI + i * 0.9 + r() * 0.5;
      const at = new T.Vector3(cos(a) * rad * 0.55, y - rad * 0.12, sin(a) * rad * 0.55);
      parts.push(leaves(r, at, rad * 0.2, lod ? 2 : 3, rad * (lod ? 1.5 : 1.05), LEAF.needle, c0, c1, new T.Vector3(0, y - 0.6, 0), 1.9));
    }
  }
  parts.push(leaves(r, new T.Vector3(0, H - 0.35, 0), 0.18, 5, 0.9, LEAF.needle, c0, c1, new T.Vector3(0, H - 1, 0), 1));
  return mergeGeometries(parts)!;
}

function dead(seed: number, lod: boolean): BG {
  const r = rng(seed * 113 + 7);
  const th = 3.4 + r() * 1.1;
  const parts: BG[] = [trunk(th, 0.34, 0.14, 1.0, (r() - 0.5) * 0.9, seed, lod ? 5 : 9, 0x2e2420, 0x54453b)];
  if (!lod) parts.push(...roots(r, 0.3, 0x241c19, 0x3a2e28));
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + r();
    grow(parts, r, new T.Vector3(0, th * (0.55 + 0.15 * i), 0), new T.Vector3(cos(a), 0.7, sin(a)).normalize(), 1.2 + r() * 0.7, 0.11, lod ? 1 : 2, [], lod ? 3 : 4, 0x3a2e28, 0x5a4a40);
  }
  return mergeGeometries(parts)!;
}

export function makeTreeVariants(): TreeVariant[] {
  const v: TreeVariant[] = [];
  const add = (kind: TreeKind, _seed: number, th: number, tr: number, build: (lod: boolean) => BG) =>
    v.push({ kind, hi: build(false), lo: build(true), tr, th });
  for (let i = 0; i < 2; i++) add("oak", i + 1, 2.8, 0.38, (l) => broadleaf("oak", i + 1, l));
  add("oak2", 20, 2.8, 0.38, (l) => broadleaf("oak2", 20, l));
  add("autumn", 40, 2.8, 0.38, (l) => broadleaf("autumn", 40, l));
  add("blossom", 60, 2.8, 0.38, (l) => broadleaf("blossom", 60, l));
  for (let i = 0; i < 2; i++) add("birch", i + 80, 4.5, 0.2, (l) => birch(i + 80, l));
  for (let i = 0; i < 2; i++) add("pine", i + 100, 6, 0.28, (l) => pine(i + 100, l, false));
  add("snowpine", 120, 6, 0.28, (l) => pine(120, l, true));
  add("dead", 140, 3.5, 0.3, (l) => dead(140, l));
  return v;
}

/** Ridged noise shared by the boulders and the floating island cliffs. */
export const ridge = (x: number, y: number, z: number, seed: number) =>
  1 - abs(sin(x * 3.1 + seed) * cos(z * 2.7 + seed * 1.3) + 0.5 * sin(y * 4.1 + seed * 0.7));

/** Natural boulders: noisy, ridged, flat-bottomed. */
function rockGeo(seed: number, sx: number, sy: number, sz: number, lod: boolean, tint: number): BG {
  let g: BG = new T.IcosahedronGeometry(1, lod ? 1 : 2);
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const k = 0.72 + 0.2 * ridge(x, y, z, seed) + 0.1 * sin(x * 7 + y * 5 + z * 6 + seed * 3);
    let px = x * sx * k,
      py = y * sy * k,
      pz = z * sz * k;
    if (py < -0.4 * sy) py = -0.4 * sy + (py + 0.4 * sy) * 0.1;
    if (py > 0.55 * sy) py = 0.55 * sy + (py - 0.55 * sy) * 0.45;
    p.setXYZ(i, px, py, pz);
    uv[i * 2] = px * 0.6;
    uv[i * 2 + 1] = pz * 0.6 + py * 0.3;
  }
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const c = new T.Color(tint),
    tmp = new T.Color();
  paintColors(g, (x, y, z, _nx, ny) => {
    const strata = 0.82 + 0.18 * sin(y * 7 + seed + x * 0.8);
    tmp.copy(c).multiplyScalar(strata * (0.9 + 0.1 * sin(x * 13 + z * 11)));
    if (ny > 0.6) tmp.lerp(new T.Color(0x6f7d4a), (ny - 0.6) * 0.35);
    if (y < -0.2 * sy) tmp.multiplyScalar(0.7);
    return [tmp.r, tmp.g, tmp.b];
  });
  return finish(g);
}
export type RockVariant = { hi: BG; lo: BG; r: number; h: number; sy: number };
export function makeRockVariants(): RockVariant[] {
  const defs: [number, number, number, number][] = [
    [1, 1, 0.85, 0.95], // round boulder
    [2, 0.8, 1.35, 0.7], // tall slab
    [3, 1.3, 0.55, 1.1], // flat slab
    [4, 1, 0.75, 1.2], // wide mound
    [5, 0.7, 1.1, 0.75], // spire
    [6, 1.15, 0.9, 0.9],
  ];
  return defs.map(([s, x, y, z]) => ({
    hi: rockGeo(s * 5.3, x, y, z, false, 0x8c8a84),
    lo: rockGeo(s * 5.3, x, y, z, true, 0x8c8a84),
    r: max(x, z) * 0.78,
    h: y * 0.62,
    sy: y,
  }));
}

export function makeBushVariants() {
  return [0, 1, 2].map((i) => {
    const mk = (lod: boolean) => {
      const r = rng(i * 17 + 3);
      const core = new T.Vector3(0, 0.3, 0);
      const parts: BG[] = [];
      for (let k = 0; k < 5; k++) {
        const at = new T.Vector3((r() - 0.5) * 0.9, 0.3 + r() * 0.35, (r() - 0.5) * 0.9);
        parts.push(leaves(r, at, 0.28, lod ? 3 : 9, lod ? 0.95 : 0.6, i === 2 ? LEAF.small : LEAF.broad, 0x28561c, 0x8cc442, core, 1.1));
      }
      return mergeGeometries(parts)!;
    };
    return { hi: mk(false), lo: mk(true) };
  });
}

export function makeGrassGeo(): BG {
  const r = rng(99);
  const pos: number[] = [],
    col: number[] = [],
    nor: number[] = [];
  const base = new T.Color(0x2a4a12),
    tip = new T.Color(0xb4d850);
  const blades = 5;
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * 2 * PI + r(),
      d = 0.05 + r() * 0.16,
      h = 0.32 + r() * 0.34,
      w = 0.045 + r() * 0.025,
      bend = 0.08 + r() * 0.12;
    const cx = cos(a) * d,
      cz = sin(a) * d,
      dx = -sin(a) * w,
      dz = cos(a) * w,
      fx = cos(a + 0.5) * bend,
      fz = sin(a + 0.5) * bend;
    const v = [
      [cx - dx, 0, cz - dz, 0],
      [cx + dx, 0, cz + dz, 0],
      [cx - dx * 0.7 + fx * 0.35, h * 0.5, cz - dz * 0.7 + fz * 0.35, 0.5],
      [cx + dx * 0.7 + fx * 0.35, h * 0.5, cz + dz * 0.7 + fz * 0.35, 0.5],
      [cx + fx, h, cz + fz, 1],
    ];
    for (const [i, j, k] of [
      [0, 1, 2],
      [1, 3, 2],
      [2, 3, 4],
    ]) {
      for (const q of [i, j, k]) {
        pos.push(v[q][0], v[q][1], v[q][2]);
        nor.push(0, 1, 0);
        const c = base.clone().lerp(tip, v[q][3]);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

export function makeFlowerGeo(): BG {
  const parts: BG[] = [];
  const stem = new T.CylinderGeometry(0.008, 0.01, 0.3, 3).translate(0, 0.15, 0);
  paintColors(stem.toNonIndexed(), () => [0.3, 0.5, 0.2]);
  const s = stem.toNonIndexed();
  paintColors(s, () => [0.24, 0.45, 0.18]);
  s.deleteAttribute("uv");
  parts.push(finish(s));
  const head = new T.DodecahedronGeometry(0.06, 0).scale(1, 0.55, 1).translate(0, 0.32, 0);
  head.deleteAttribute("uv");
  paintColors(head, () => [1, 1, 1]);
  parts.push(finish(head));
  return mergeGeometries(parts)!;
}

export function makeLogGeo(): BG {
  const g = new T.CylinderGeometry(0.34, 0.38, 3.4, 9, 3, false);
  g.rotateZ(PI / 2);
  g.translate(0, 0.34, 0);
  const n = g.toNonIndexed();
  const p = n.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 0.04 * sin(p.getX(i) * 3.1 + p.getZ(i) * 5));
  n.computeVertexNormals();
  paintColors(n, (x) => [0.42 + 0.06 * sin(x * 4), 0.3, 0.22]);
  const uv = n.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02 + uv.getX(i) * 0.46, uv.getY(i));
  return finish(n);
}

/* ------------------------------------------------------------------ */
/* Materials                                                          */
/* ------------------------------------------------------------------ */
export function natureMaterials() {
  const atlas = treeAtlas();
  const rockMap = rockTexture();
  atlas.anisotropy = 4;
  const bark = normalFrom(atlas, 2.4);
  const tree = new T.MeshStandardMaterial({ vertexColors: true, map: atlas, normalMap: bark, roughness: 0.92, alphaTest: 0.42, side: T.DoubleSide });
  const rock = new T.MeshStandardMaterial({ vertexColors: true, map: rockMap, normalMap: normalFrom(rockMap, 3), roughness: 0.85 });
  tree.normalScale.setScalar(0.3);
  rock.normalScale.setScalar(0.3);
  rock.color.setRGB(1.7, 1.65, 1.6);
  const bush = tree;
  // Leaves (right half of the atlas): uneven wind, soft bent normals on both faces,
  // no edge-on slivers, and light passing through them when seen against the sun.
  tree.onBeforeCompile = (s) => {
    s.uniforms.uTime = windTime;
    s.uniforms.uSunDir = sunDirection;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
        if (uv.x > 0.5) {
          vec2 ip = instanceMatrix[3].xz;
          float k = smoothstep(0.2, 5.0, position.y);
          float gust = 0.65 + 0.35 * sin(uTime * 0.37 + ip.x * 0.09 + ip.y * 0.13);
          transformed.x += (sin(uTime * 1.3 + ip.x * 0.7 + position.y * 0.9) * 0.09 + sin(uTime * 3.7 + position.z * 4.0 + ip.y) * 0.025) * k * gust;
          transformed.z += (sin(uTime * 1.1 + ip.y * 0.6 + position.x * 1.1) * 0.07 + sin(uTime * 4.3 + position.x * 5.0) * 0.022) * k * gust;
          transformed.y += sin(uTime * 2.6 + position.x * 3.0 + position.z * 2.0) * 0.022 * k;
        }
        #endif`,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSunDir;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        if (vMapUv.x > 0.5) {
          vec2 tx = vMapUv * vec2(1024.0, 512.0);
          float mip = 0.5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx))));
          diffuseColor.a *= 1.0 + max(0.0, mip) * 0.28; // keep distant crowns full
          vec3 face = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
          diffuseColor.a *= smoothstep(0.05, 0.3, abs(dot(face, normalize(vViewPosition))));
        }`,
      )
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n if (vMapUv.x > 0.5) normal *= faceDirection;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (vMapUv.x > 0.5) {
          vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
          float through = pow(max(0.0, dot(-normalize(vViewPosition), sunV)), 4.0) * step(0.0, uSunDir.y);
          totalEmissiveRadiance += diffuseColor.rgb * (0.07 + through * vec3(0.85, 0.75, 0.3));
        }`,
      );
  };
  const grass = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  grass.onBeforeCompile = (s) => {
    s.uniforms.uTime = windTime;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 ip = instanceMatrix[3].xz;
        #else
          vec2 ip = vec2(0.0);
        #endif
        float sw = sin(uTime * 1.7 + ip.x * 0.55 + ip.y * 0.41) * 0.16 + sin(uTime * 3.1 + ip.x * 1.3) * 0.04;
        transformed.x += sw * position.y;
        transformed.z += sw * 0.6 * position.y;`,
      );
  };
  const flower = new T.MeshLambertMaterial({ vertexColors: true });
  return { tree, rock, bush, grass, flower, atlas, rockMap };
}

/* ------------------------------------------------------------------ */
/* Chunked instancing with distance LOD                               */
/* ------------------------------------------------------------------ */
type Item = { m: T.Matrix4; c: T.Color | null };
type Chunk = { x0: number; z0: number; items: Map<number, Item[]>; hi: T.InstancedMesh[]; lo: T.InstancedMesh[]; hiSrc: Source[]; loSrc: Source[]; near?: boolean };

export class Scatter {
  chunks = new Map<string, Chunk>();
  private q = new T.Quaternion();
  private e = new T.Euler();
  private batches = new BatchSet();
  constructor(
    private scene: T.Object3D,
    private mat: T.Material,
    private variants: { hi: BG; lo?: BG }[],
    public o: { chunk: number; hiDist: number; farDist: number; shadow: boolean },
  ) {}
  add(v: number, x: number, y: number, z: number, ry: number, sx: number, sy = sx, sz = sx, color?: T.Color | number, rx = 0, rz = 0) {
    const cs = this.o.chunk;
    const kx = floor(x / cs),
      kz = floor(z / cs),
      key = kx + "," + kz;
    let ch = this.chunks.get(key);
    if (!ch) this.chunks.set(key, (ch = { x0: kx * cs, z0: kz * cs, items: new Map(), hi: [], lo: [], hiSrc: [], loSrc: [] }));
    const m = new T.Matrix4().compose(
      new T.Vector3(x, y, z),
      this.q.setFromEuler(this.e.set(rx, ry, rz)).clone(),
      new T.Vector3(sx, sy, sz),
    );
    const list = ch.items.get(v) ?? [];
    ch.items.set(v, list);
    list.push({ m, c: color === undefined ? null : new T.Color(color) });
  }
  build() {
    this.chunks.forEach((ch) => {
      ch.items.forEach((list, v) => {
        const mk = (geo: BG, cast: boolean) => {
          const im = new T.InstancedMesh(geo, this.mat, list.length);
          list.forEach((it, i) => {
            im.setMatrixAt(i, it.m);
            if (it.c) im.setColorAt(i, it.c);
          });
          im.castShadow = cast && this.o.shadow;
          im.receiveShadow = true;
          im.matrixAutoUpdate = false;
          im.userData.tiny = this.o.farDist === 0 && !this.o.shadow; // grass and flowers
          this.scene.add(im);
          return im;
        };
        ch.hi.push(mk(this.variants[v].hi, true));
        const lo = this.variants[v].lo;
        if (lo) ch.lo.push(mk(lo, false));
      });
      ch.items.clear();
    });
    this.variants.forEach((variant) => {
      for (const lo of [false, true]) {
        const chunks: Chunk[] = [],
          meshes: T.InstancedMesh[] = [];
        this.chunks.forEach((ch) => {
          const m = (lo ? ch.lo : ch.hi).find((c) => c.geometry === (lo ? variant.lo : variant.hi));
          if (m) chunks.push(ch), meshes.push(m);
        });
        // far models never cast shadows
        this.batches.add(meshes, !lo && this.o.shadow).forEach((src, i) => (lo ? chunks[i].loSrc : chunks[i].hiSrc).push(src));
      }
    });
  }
  /** Picks what the camera and the shadow box see; see render/instbatch.ts. */
  gather(view: T.Frustum, light: T.Frustum | null, eye: T.Vector3) {
    this.batches.gather(view, light, eye);
  }
  split(on: boolean) {
    this.batches.split(on);
  }
  setDensity(k: number) {
    this.chunks.forEach((ch) => ch.hi.forEach((m) => {
      m.userData.full ??= m.count;
      m.count = floor(m.userData.full * k);
    }));
  }
  update(px: number, pz: number) {
    const cs = this.o.chunk;
    this.chunks.forEach((ch) => {
      const dx = max(0, abs(px - (ch.x0 + cs / 2)) - cs / 2),
        dz = max(0, abs(pz - (ch.z0 + cs / 2)) - cs / 2);
      const d = sqrt(dx * dx + dz * dz);
      const hasLo = ch.lo.length > 0;
      // 3 m of hysteresis: standing on a boundary must not flick between the two models
      const was = ch.near ?? d < this.o.hiDist;
      const hi = (ch.near = d < this.o.hiDist + (was ? 1.5 : -1.5)),
        lo = hasLo && !hi && d < this.o.farDist;
      for (let i = 0; i < ch.hiSrc.length; i++) ch.hiSrc[i].on = hi;
      for (let i = 0; i < ch.loSrc.length; i++) ch.loSrc[i].on = lo;
    });
  }
  dispose() {
    this.batches.dispose();
    this.chunks.forEach((ch) => [...ch.hi, ...ch.lo].forEach((m) => (m.dispose(), m.parent?.remove(m))));
    this.chunks.clear();
  }
  stats() {
    let n = 0;
    this.chunks.forEach((c) => (n += c.hi.length));
    return n;
  }
}

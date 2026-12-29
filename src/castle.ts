/**
 * Explorable multi-floor castles.
 * Every wall, slab, stair step, pillar, balcony, parapet and tower is built once
 * and emitted both as (merged) visual geometry and as a matching collider, so
 * what you see is what you collide with. Doors and the portcullis are animated
 * and toggle their colliders when open.
 */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Physics, type Collider } from "./physics";
import { CONFIG } from "./config";
import { normalFrom, roughFrom, stoneTextures, woodTexture } from "./textures";
import { realms, PI, sin, cos, hypot, abs, clamp } from "./world";

type BG = T.BufferGeometry;
type Mat = "stone" | "wood" | "glow";
let ironBand: T.MeshStandardMaterial | undefined; // one material for every door band
/** Window glass for lit keeps; its opacity follows the night (see biomes.ts). */
export const paneMaterial = new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.35, 0.45), transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide });
type Opening = { c: number; w: number; y0: number; y1: number; frame?: boolean };

let shared: { stone: T.MeshStandardMaterial; wood: T.MeshStandardMaterial; glow: T.MeshBasicMaterial; door: T.MeshStandardMaterial } | null = null;
export function castleMaterials() {
  if (!shared) {
    const st = stoneTextures(512);
    const wd = woodTexture(256);
    const sn = normalFrom(st.bump, 3),
      wn = normalFrom(wd, 1.5),
      wr = roughFrom(wd, 0.95, 0.35);
    shared = {
      stone: new T.MeshStandardMaterial({ map: st.map, normalMap: sn, roughnessMap: roughFrom(st.map, 1, 0.3), roughness: 1, vertexColors: true }),
      wood: new T.MeshStandardMaterial({ map: wd, normalMap: wn, roughnessMap: wr, roughness: 1, vertexColors: true }),
      glow: new T.MeshBasicMaterial({ vertexColors: true, color: new T.Color(1.9, 1.7, 1.5) }),
      door: new T.MeshStandardMaterial({ map: wd, normalMap: wn, roughnessMap: wr, color: 0xb98a5a }),
    };
  }
  return shared;
}

export class Door {
  open = 0;
  want = false;
  /** Half thickness of the surrounding wall: the opening range is measured from its face. */
  depth = 0;
  /** Set by the game so opening and closing are audible. */
  static onMove: (x: number, y: number, z: number) => void = () => {};
  constructor(
    public cx: number,
    public cy: number,
    public cz: number,
    public name: string,
    public col: Collider,
    private apply: (o: number) => void,
    private speed = 1.5,
  ) {}
  update(dt: number, px: number, py: number, pz: number) {
    // opens by itself; the gap between the open and close ranges stops fluttering,
    // and it can never close on the player because the doorway is inside that range
    const d = hypot(Math.max(0, abs(px - this.cx) - this.col.hx), Math.max(0, abs(pz - this.cz) - Math.max(this.col.hz, this.depth)));
    const want = d < CONFIG.doorRange + (this.want ? 0.5 : 0) && abs(py - this.cy) < 3.5;
    if (want !== this.want) {
      this.want = want;
      Door.onMove(this.cx, this.cy, this.cz);
    }
    this.open += clamp(Number(want) - this.open, -dt * this.speed, dt * this.speed);
    this.apply(this.open);
    this.col.on = this.open < 0.55;
  }
}

export class Chest {
  opened = false;
  constructor(public id: string, public x: number, public y: number, public z: number, public lid: T.Group) {}
  update(dt: number) {
    this.lid.rotation.x += ((this.opened ? -1.9 : 0) - this.lid.rotation.x) * Math.min(1, dt * 6);
  }
}

export type CastleOpts = {
  index: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  curtain: boolean;
  /** Warm glass in the window openings, lit at night. */
  panes?: boolean;
};

export type CastleResult = {
  group: T.Group;
  doors: Door[];
  chests: Chest[];
  origin: { x: number; y: number; z: number; s: number; curtain: boolean };
  torches: T.Vector3[];
  crates: { x: number; y: number; z: number }[];
  bounds: { x: number; z: number; r: number };
  gem: T.Vector3;
  update: (dt: number, px: number, py: number, pz: number) => void;
};

const LH = 5.2,
  SL = 0.4;


export function buildCastle(phys: Physics, o: CastleOpts): CastleResult {
  const mats = castleMaterials();
  const r = realms[o.index];
  const s = o.scale;
  const ox = o.x,
    oy = o.y + 0.03,
    oz = o.z;
  const parts: Record<Mat, BG[]> = { stone: [], wood: [], glow: [] };
  const group = new T.Group();
  const doors: Door[] = [];
  const chests: Chest[] = [];
  const torches: T.Vector3[] = [];
  const panes: BG[] = [];
  const crates: { x: number; y: number; z: number }[] = [];
  const X = (x: number) => ox + x * s,
    Y = (y: number) => oy + y * s,
    Z = (z: number) => oz + z * s;
  const wall = r.wall,
    shade = o.index === 2 ? 0x322339 : 0xc9ad91,
    inner = new T.Color(wall).multiplyScalar(0.88).getHex();
  const WOOD = 0x8d5f38,
    GOLD = 0xf1ae39,
    DARK = 0x2a2230;
  let seed = 7 + o.index * 31;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  function paint(g: BG, color: number, jitter = true) {
    const c = new T.Color(color);
    if (jitter) c.multiplyScalar(0.94 + rnd() * 0.1);
    const n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      a[i * 3] = c.r;
      a[i * 3 + 1] = c.g;
      a[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new T.BufferAttribute(a, 3));
  }
  function uvScale(g: BG, f: (u: number, v: number, i: number) => [number, number]) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const [u, v] = f(uv.getX(i), uv.getY(i), i);
      uv.setXY(i, u, v);
    }
  }
  /** Axis-aligned box from local bounds. */
  function B(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, m: Mat = "stone", col = true, tag?: string) {
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return null;
    const w = (x1 - x0) * s,
      h = (y1 - y0) * s,
      d = (z1 - z0) * s;
    const g = new T.BoxGeometry(w, h, d);
    const ou = rnd(),
      ov = rnd();
    const k = m === "stone" ? 0.25 : 0.5;
    uvScale(g, (u, v, i) => {
      const f = Math.floor(i / 4);
      if (f < 2) return [(u * d) * k + ou, v * h * k + ov];
      if (f < 4) return [(u * w) * k + ou, v * d * k + ov];
      return [(u * w) * k + ou, v * h * k + ov];
    });
    g.translate(X((x0 + x1) / 2), Y((y0 + y1) / 2), Z((z0 + z1) / 2));
    paint(g, color, m !== "glow");
    if (m !== "glow") {
      // baked ambient occlusion where walls meet floors
      const p = g.attributes.position,
        c = g.attributes.color;
      for (let i = 0; i < p.count; i++) {
        const ly = (p.getY(i) - oy) / s;
        const h = ((ly % LH) + LH) % LH;
        if (h < 0.5 || (h > LH - 0.6 && y1 - y0 > 1)) c.setXYZ(i, c.getX(i) * 0.74, c.getY(i) * 0.74, c.getZ(i) * 0.76);
      }
    }
    parts[m].push(g);
    if (!col) return null;
    return phys.box(X((x0 + x1) / 2), Z((z0 + z1) / 2), (w / 2), d / 2, 0, Y(y0), Y(y1), tag);
  }
  function C(cx: number, cz: number, rad: number, y0: number, y1: number, color: number, seg = 14, col = true, m: Mat = "stone") {
    const g = new T.CylinderGeometry(rad * s, rad * s, (y1 - y0) * s, seg);
    const circ = 2 * PI * rad * s,
      hh = (y1 - y0) * s;
    uvScale(g, (u, v) => [u * circ * 0.25, v * hh * 0.25]);
    g.translate(X(cx), Y((y0 + y1) / 2), Z(cz));
    paint(g, color);
    parts[m].push(g);
    if (col) phys.cyl(X(cx), Z(cz), rad * s, Y(y0), Y(y1));
  }
  function cone(cx: number, cz: number, rad: number, y0: number, h: number, color: number, seg = 14) {
    const g = new T.ConeGeometry(rad * s, h * s, seg);
    uvScale(g, (u, v) => [u * rad * 2 * s, v * h * s * 0.5]);
    g.translate(X(cx), Y(y0 + h / 2), Z(cz));
    paint(g, color);
    parts.stone.push(g);
  }
  /** Wall along X (axis 'x') or Z with openings. a0..a1 run, centre line `f`, thickness t. */
  function W(axis: "x" | "z", a0: number, a1: number, f: number, t: number, yb: number, yt: number, color: number, ops: Opening[] = [], m: Mat = "stone") {
    const seg = (p0: number, p1: number, y0: number, y1: number) => {
      if (p1 - p0 < 0.001 || y1 - y0 < 0.001) return;
      if (axis === "x") B(p0, p1, y0, y1, f - t / 2, f + t / 2, color, m);
      else B(f - t / 2, f + t / 2, y0, y1, p0, p1, color, m);
    };
    const pts = new Set<number>([a0, a1]);
    ops.forEach((o) => {
      pts.add(clamp(o.c - o.w / 2, a0, a1));
      pts.add(clamp(o.c + o.w / 2, a0, a1));
    });
    const xs = [...pts].sort((p, q) => p - q);
    for (let i = 0; i < xs.length - 1; i++) {
      const p0 = xs[i],
        p1 = xs[i + 1],
        mid = (p0 + p1) / 2;
      const holes = ops
        .filter((o) => mid > o.c - o.w / 2 && mid < o.c + o.w / 2)
        .map((o) => [o.y0, o.y1] as const)
        .sort((p, q) => p[0] - q[0]);
      let cy = yb;
      for (const [h0, h1] of holes) {
        if (h0 > cy) seg(p0, p1, cy, h0);
        cy = Math.max(cy, h1);
      }
      if (yt > cy) seg(p0, p1, cy, yt);
    }
    for (const op of ops) {
      const l = op.c - op.w / 2,
        rr = op.c + op.w / 2;
      if (op.frame && o.panes) {
        const w = (rr - l) * s,
          h = (op.y1 - op.y0) * s;
        const g = new T.PlaneGeometry(w, h);
        if (axis === "z") g.rotateY(PI / 2);
        const out = f < (axis === "x" ? -3 : 0) ? -t * 0.3 : t * 0.3;
        g.translate(X(axis === "x" ? op.c : f + out), Y((op.y0 + op.y1) / 2), Z(axis === "x" ? f + out : op.c));
        panes.push(g);
      }
      if (op.frame) {
        const ft = t + 0.16;
        const fw = 0.14;
        const sub = (p0: number, p1: number, y0: number, y1: number) => {
          if (axis === "x") B(p0, p1, y0, y1, f - ft / 2, f + ft / 2, WOOD, "wood", false);
          else B(f - ft / 2, f + ft / 2, y0, y1, p0, p1, WOOD, "wood", false);
        };
        // lap the frame slightly into the opening: faces flush with the stone reveal z-fought (flicker)
        const e = 0.015;
        sub(l - fw, l + e, op.y0 - fw, op.y1 + fw);
        sub(rr - e, rr + fw, op.y0 - fw, op.y1 + fw);
        sub(l + e, rr - e, op.y1 - e, op.y1 + fw);
        sub(l + e, rr - e, op.y0 - fw, op.y0 + e);
        sub(l + e, rr - e, op.y0 + (op.y1 - op.y0) / 2 - 0.04, op.y0 + (op.y1 - op.y0) / 2 + 0.04);
      }
    }
  }

  function slabHole(x0: number, x1: number, z0: number, z1: number, yTop: number, color: number, hole?: [number, number, number, number], m: Mat = "stone") {
    const y0 = yTop - SL;
    if (!hole) return void B(x0, x1, y0, yTop, z0, z1, color, m);
    const [hx0, hx1, hz0, hz1] = hole;
    B(x0, hx0, y0, yTop, z0, z1, color, m);
    B(hx1, x1, y0, yTop, z0, z1, color, m);
    B(hx0, hx1, y0, yTop, z0, hz0, color, m);
    B(hx0, hx1, y0, yTop, hz1, z1, color, m);
  }
  /**
   * Stair flight: visual steps over one smooth ramp collider, so it works both up
   * and down. Returns the z range to cut out of the floor above, chosen so the
   * headroom under the slab never drops below 1.3 x character height.
   */
  function stairs(x0: number, x1: number, zS: number, dir: 1 | -1, yBase: number, rise: number, len: number, color: number): [number, number] {
    const n = Math.round(rise / 0.37);
    for (let i = 0; i < n; i++) {
      const za = zS + (dir * i * len) / n,
        zb = zS + (dir * (i + 1) * len) / n;
      B(x0, x1, yBase - 0.05, yBase + ((i + 0.62) * rise) / n, Math.min(za, zb), Math.max(za, zb), color, "stone", false);
    }
    phys.ramp(X((x0 + x1) / 2), Z(zS + (dir * len) / 2), ((x1 - x0) * s) / 2, (len * s) / 2, dir, Y(yBase), Y(yBase + rise));
    const a = zS + dir * (1.3 / rise) * len,
      b = zS + dir * len;
    return [Math.min(a, b), Math.max(a, b)];
  }
  function merlons(x0: number, z0: number, x1: number, z1: number, y: number, color: number, step = 1.7) {
    const len = hypot(x1 - x0, z1 - z0),
      n = Math.max(1, Math.floor(len / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        x = x0 + (x1 - x0) * t,
        z = z0 + (z1 - z0) * t;
      B(x - 0.45, x + 0.45, y, y + 0.75, z - 0.45, z + 0.45, color, "stone", false);
    }
  }
  function torch(x: number, y: number, z: number, nx = 0, nz = 0) {
    B(x - 0.07 + nx * 0.15, x + 0.07 + nx * 0.15, y - 0.35, y + 0.0, z - 0.07 + nz * 0.15, z + 0.07 + nz * 0.15, WOOD, "wood", false);
    B(x - 0.11 + nx * 0.15, x + 0.11 + nx * 0.15, y, y + 0.34, z - 0.11 + nz * 0.15, z + 0.11 + nz * 0.15, 0xffa028, "glow", false);
    B(x - 0.05 + nx * 0.15, x + 0.05 + nx * 0.15, y + 0.28, y + 0.46, z - 0.05 + nz * 0.15, z + 0.05 + nz * 0.15, 0xffe27a, "glow", false);
    torches.push(new T.Vector3(X(x + nx * 0.4), Y(y + 0.4), Z(z + nz * 0.4)));
  }
  function banner(x: number, y: number, z: number, axis: "x" | "z", len = 3.4) {
    if (axis === "x") {
      B(x - 0.55, x + 0.55, y - len, y, z, z + 0.07, r.flag, "wood", false);
      B(x - 0.6, x + 0.6, y, y + 0.14, z - 0.02, z + 0.1, GOLD, "glow", false);
      B(x - 0.2, x + 0.2, y - len * 0.55, y - len * 0.55 + 0.4, z + 0.07, z + 0.11, GOLD, "glow", false);
    }
  }

  /* ----------------------------------------------------------------- */
  /* Base platform                                                      */
  /* ----------------------------------------------------------------- */
  const cur = o.curtain;
  const HX = 16,
    ZF = 16,
    ZB = -13,
    CT = 2.2,
    CH = 6.0;
  if (cur) B(-HX + 1, HX - 1, -0.8, 0, ZB + 1, ZF - 1, 0xb8aa98, "stone");
  else B(-11, 11, -0.8, 0, -11, 9, 0xb8aa98, "stone");

  /* ----------------------------------------------------------------- */
  /* Keep                                                               */
  /* ----------------------------------------------------------------- */
  const F1 = LH,
    F2 = 2 * LH,
    RF = 3 * LH;
  const KZ0 = -9,
    KZ1 = 3,
    KX = 9;
  const win = (c: number, fl: number, w = 1.3): Opening => ({ c, w, y0: fl + 1.7, y1: fl + 3.9, frame: true });
  const sideWins = (fl: number) => [-6, -3, 0].map((c) => win(c, fl));
  // front wall (z 2..3)
  W("x", -KX, KX, 2.5, 1, -0.6, RF, wall, [
    { c: 0, w: 3.4, y0: 0, y1: 4.2 },
    win(-6, 0), win(6, 0), win(-6, F1), win(6, F1), win(-3.2, F1), win(3.2, F1),
    { c: 0, w: 2.4, y0: F1, y1: F1 + 3.2 },
    win(-6, F2), win(6, F2), { c: 0, w: 2.2, y0: F2, y1: F2 + 3.1 },
  ]);
  // back wall (z -9..-8)
  W("x", -KX, KX, -8.5, 1, -0.6, RF, wall, [
    { c: 0, w: 2.4, y0: 0, y1: 3.4 },
    win(-5.5, 0), win(5.5, 0), win(-5.5, F1), win(0, F1), win(5.5, F1), win(-5.5, F2), win(0, F2), win(5.5, F2),
  ]);
  W("z", KZ0, KZ1, -8.5, 1, -0.6, RF, wall, [...sideWins(0), ...sideWins(F1), ...sideWins(F2)]);
  W("z", KZ0, KZ1, 8.5, 1, -0.6, RF, wall, [...sideWins(0), ...sideWins(F1), ...sideWins(F2)]);
  // string courses
  for (const y of [F1 - 0.2, F2 - 0.2, RF - 0.25]) {
    B(-KX - 0.2, KX + 0.2, y, y + 0.35, KZ1 - 0.1, KZ1 + 0.2, shade, "stone", false);
    B(-KX - 0.2, KX + 0.2, y, y + 0.35, KZ0 - 0.2, KZ0 + 0.1, shade, "stone", false);
    B(-KX - 0.2, -KX + 0.1, y, y + 0.35, KZ0, KZ1, shade, "stone", false);
    B(KX - 0.1, KX + 0.2, y, y + 0.35, KZ0, KZ1, shade, "stone", false);
  }
  // door arch frame
  B(-2.35, -1.75, 0, 4.9, 3.0, 3.35, shade, "stone", false);
  B(1.75, 2.35, 0, 4.9, 3.0, 3.35, shade, "stone", false);
  B(-2.35, 2.35, 4.2, 4.9, 3.0, 3.35, shade, "stone", false);

  // floors with stairwell holes
  const SX0 = -8,
    SX1 = -5.8,
    EX0 = 5.8,
    EX1 = 8;
  const run1 = stairs(SX0, SX1, 0.4, -1, 0, LH, 6.2, inner); // ground → F1, west, ascends north
  const run2 = stairs(EX0, EX1, -5.8, 1, F1, LH, 6.2, inner); // F1 → F2, east, ascends south
  const run3 = stairs(SX0, SX1, 0.4, -1, F2, LH, 6.2, inner); // F2 → roof, west
  slabHole(-8, 8, -8, 2, F1, 0xa89a88, [SX0, SX1, run1[0], run1[1]]);
  slabHole(-8, 8, -8, 2, F2, 0xa89a88, [EX0, EX1, run2[0], run2[1]]);
  slabHole(-8, 8, -8, 2, RF, 0xb0a290, [SX0, SX1, run3[0], run3[1]]);
  // wooden flooring layer (visual only)
  B(-7.9, 7.9, 0, 0.03, -7.9, 1.9, 0x8b6a4a, "wood", false);

  // pillars in the great hall
  // small keeps (Cloudfall) set the front pillars back, or the gap to the front wall is too tight to walk
  for (const px of [-3.6, 3.6])
    for (const pz of s < 1 ? [-2.8, -0.2] : [-2.4, 0.6]) {
      C(px, pz, 0.45, 0, LH - SL, shade, 12);
      B(px - 0.65, px + 0.65, LH - SL - 0.3, LH - SL, pz - 0.65, pz + 0.65, shade, "stone", false);
      B(px - 0.65, px + 0.65, 0, 0.3, pz - 0.65, pz + 0.65, shade, "stone", false);
    }
  // partitions: treasury (ground), east/west rooms (F1), library (F2)
  W("x", -5.5, 5.5, -5.5, 0.6, 0, LH - SL, inner, [{ c: 0, w: 2.4, y0: 0, y1: 3.3 }]);
  W("z", -8, 0.6, 0, 0.6, F1, F2 - SL, inner, [{ c: -4.9, w: 2.6, y0: F1, y1: F1 + 3.2 }]);
  W("x", -5.8, 5.8, -3, 0.6, F2, RF - SL, inner, [{ c: 0, w: 2.6, y0: F2, y1: F2 + 3.3 }]);
  // balcony F1 (with pillars) and F2
  B(-4.6, 4.6, F1 - SL, F1, 3, 6.3, 0xb0a290, "stone");
  B(-4.6, 4.6, F1, F1 + 1.15, 6.0, 6.3, shade, "stone");
  B(-4.6, -4.3, F1, F1 + 1.15, 3, 6.0, shade, "stone");
  B(4.3, 4.6, F1, F1 + 1.15, 3, 6.0, shade, "stone");
  for (const px of [-4.0, 4.0]) C(px, 5.7, 0.32, 0, F1 - SL, shade, 10);
  B(-3.6, 3.6, F2 - SL, F2, 3, 5.7, 0xb0a290, "stone");
  B(-3.6, 3.6, F2, F2 + 1.15, 5.4, 5.7, shade, "stone");
  B(-3.6, -3.3, F2, F2 + 1.15, 3, 5.4, shade, "stone");
  B(3.3, 3.6, F2, F2 + 1.15, 3, 5.4, shade, "stone");
  for (const px of [-3, 3]) B(px - 0.25, px + 0.25, F2 - 1.6, F2 - SL, 3, 3.6, shade, "stone", false);
  // roof parapet + merlons
  const PT = 0.6,
    PH = 1.7;
  B(-KX, KX, RF, RF + PH, KZ1 - PT, KZ1, wall, "stone");
  B(-KX, KX, RF, RF + PH, KZ0, KZ0 + PT, wall, "stone");
  B(-KX, -KX + PT, RF, RF + PH, KZ0, KZ1, wall, "stone");
  B(KX - PT, KX, RF, RF + PH, KZ0, KZ1, wall, "stone");
  merlons(-KX + 0.5, KZ1 - 0.3, KX - 0.5, KZ1 - 0.3, RF + PH, wall);
  merlons(-KX + 0.5, KZ0 + 0.3, KX - 0.5, KZ0 + 0.3, RF + PH, wall);
  merlons(-KX + 0.3, KZ0 + 1, -KX + 0.3, KZ1 - 1, RF + PH, wall, 1.9);
  merlons(KX - 0.3, KZ0 + 1, KX - 0.3, KZ1 - 1, RF + PH, wall, 1.9);
  // flag pole on the terrace
  C(0, -3, 0.12, RF, RF + 6.5, GOLD, 8);
  B(0.1, 2.4, RF + 4.8, RF + 6.3, -3.04, -2.96, r.flag, "wood", false);
  // corner turrets
  for (const [tx, tz] of [[-9.6, 3.6], [9.6, 3.6], [-9.6, -9.6], [9.6, -9.6]] as const) {
    C(tx, tz, 2.0, -0.6, RF + 4.2, wall, 16);
    C(tx, tz, 2.3, RF + 4.2, RF + 4.9, shade, 16, false);
    cone(tx, tz, 2.7, RF + 4.9, 5.4, r.roof, 16);
    C(tx, tz, 0.07, RF + 10.2, RF + 12, GOLD, 6, false, "glow");
  }

  function chest(tag: string, cx: number, cy: number, cz: number) {
    B(cx - 0.7, cx + 0.7, cy, cy + 0.6, cz - 0.45, cz + 0.45, 0x6f4a2a, "wood");
    B(cx - 0.72, cx + 0.72, cy + 0.38, cy + 0.48, cz + 0.45, cz + 0.48, GOLD, "glow", false);
    const lid = new T.Group();
    lid.position.set(X(cx), Y(cy + 0.6), Z(cz - 0.45));
    const m = new T.Mesh(new T.BoxGeometry(1.44 * s, 0.24 * s, 0.92 * s), mats.door);
    m.position.set(0, 0.12 * s, 0.46 * s);
    m.castShadow = true;
    lid.add(m);
    group.add(lid);
    chests.push(new Chest(`${o.index}:${Math.round(o.x)}:${tag}`, X(cx), Y(cy), Z(cz), lid));
  }
  // furniture (ground hall)
  B(-1.2, 1.2, 0, 1.0, -3.8, -0.9, 0x6f4a2a, "wood");
  for (const sx of [-1, 1]) B(sx * 1.55 - 0.3, sx * 1.55 + 0.3, 0, 0.55, -3.6, -1.1, 0x6f4a2a, "wood");
  B(-1.3, 1.3, 0.02, 0.05, -5.3, 1.9, 0xa51e2c, "wood", false);
  B(2.8, 4.6, 0, 2.2, -7.9, -7.55, 0x5a3a20, "wood"); // throne (beside the back door)
  B(3.0, 4.4, 0, 0.7, -7.55, -7.05, 0x7a1620, "wood");
  chest("a", 6.6, 0, -7.2);
  chest("b", -6.6, 0, -7.2);
  // F1: bedroom (east) & study (west)
  B(2.2, 4.0, F1, F1 + 0.7, -7.6, -5.0, 0x8a2a30, "wood");
  B(2.2, 4.0, F1, F1 + 1.6, -7.8, -7.5, 0x5a3a20, "wood");
  B(-5.0, -1.6, F1, F1 + 2.6, -7.9, -7.4, 0x4e3220, "wood"); // bookshelf on the north wall
  B(-5.5, -4.0, F1, F1 + 0.95, -3.3, -1.7, 0x6f4a2a, "wood");
  chest("c", 4.8, F1, 1.1);
  // F2 library
  B(-5.6, 5.6, F2, F2 + 2.8, -7.9, -7.4, 0x4e3220, "wood");
  B(-1.6, 1.6, F2, F2 + 0.95, -6, -4.6, 0x6f4a2a, "wood");
  B(-4.8, -3.6, F2, F2 + 0.9, -7.3, -6.3, 0x5a3a20, "wood");
  B(2.4, 4.4, F2, F2 + 0.95, -1.6, -0.2, 0x6f4a2a, "wood");

  // torches (x,z = wall surface, n = inward normal)
  torch(-8, 3, -1, 1, 0);
  torch(8, 3, -1, -1, 0);
  torch(-2.6, 3, -8, 0, 1);
  torch(2.6, 3, -8, 0, 1);
  torch(-3, 3, 2, 0, -1);
  torch(3, 3, 2, 0, -1);
  torch(-8, F1 + 3, -3, 1, 0);
  torch(8, F1 + 3, 0, -1, 0);
  torch(-3, F2 + 3, -3, 0, 1);
  torch(3, F2 + 3, -3, 0, -1);
  torch(-2.2, 3.1, 3, 0, 1);
  torch(2.2, 3.1, 3, 0, 1);
  banner(-5.5, 9.4, 3.02, "x");
  banner(5.5, 9.4, 3.02, "x");

  /* ----------------------------------------------------------------- */
  /* Keep door (double leaf) with collider                              */
  /* ----------------------------------------------------------------- */
  const leafGeo = (w: number, h: number) => new T.BoxGeometry(w * s, h * s, 0.22 * s);
  const leaves: T.Group[] = [];
  const doorCol = phys.box(X(0), Z(2.5), 1.7 * s, 0.35 * s, 0, Y(0), Y(4.2))!;
  for (const side of [-1, 1]) {
    const piv = new T.Group();
    piv.position.set(X(side * 1.7), Y(0), Z(2.5 + 0.2));
    const m = new T.Mesh(leafGeo(1.7, 4.2), mats.door);
    m.position.set((-side * 0.85) * s, 2.1 * s, 0);
    m.castShadow = m.receiveShadow = true;
    // iron bands
    const bands = [0.9, 3.2].map((by) => new T.BoxGeometry(1.72 * s, 0.14 * s, 0.26 * s).translate(0, (by - 2.1) * s, 0));
    m.add(new T.Mesh(mergeGeometries(bands)!, (ironBand ??= new T.MeshStandardMaterial({ color: 0x2c2c34, metalness: 0.7, roughness: 0.4 }))));
    piv.add(m);
    group.add(piv);
    leaves.push(piv);
  }
  doors.push(
    new Door(X(0), Y(0), Z(2.5), "keep door", doorCol, (v) => {
      leaves[0].rotation.y = v * 1.75;
      leaves[1].rotation.y = -v * 1.75;
    }),
  );

  /* ----------------------------------------------------------------- */
  /* Curtain wall, towers, gate with portcullis, wall-walk stairs       */
  /* ----------------------------------------------------------------- */
  if (cur) {
    const outer = HX + CT / 2;
    // side + back walls (solid), front wall with gate
    W("z", ZB - CT / 2, ZF + CT / 2, -HX, CT, -0.6, CH, wall);
    W("z", ZB - CT / 2, ZF + CT / 2, HX, CT, -0.6, CH, wall);
    W("x", -outer, outer, ZB, CT, -0.6, CH, wall);
    W("x", -outer, outer, ZF, CT, -0.6, CH, wall, [{ c: 0, w: 4.8, y0: 0, y1: 4.6 }]);
    // parapets on the outer edge + merlons
    const pz1 = ZF + CT / 2 - 0.3,
      pz0 = ZB - CT / 2 + 0.3,
      px1 = outer - 0.3;
    B(-outer, outer, CH, CH + 1.4, ZF + CT / 2 - 0.6, ZF + CT / 2, wall);
    B(-outer, outer, CH, CH + 1.4, ZB - CT / 2, ZB - CT / 2 + 0.6, wall);
    B(-outer, -outer + 0.6, CH, CH + 1.4, ZB, ZF, wall);
    B(outer - 0.6, outer, CH, CH + 1.4, ZB, ZF, wall);
    merlons(-outer + 3, pz1, outer - 3, pz1, CH + 1.4, wall, 2);
    merlons(-outer + 3, pz0, outer - 3, pz0, CH + 1.4, wall, 2);
    merlons(-px1, ZB + 3, -px1, ZF - 3, CH + 1.4, wall, 2);
    merlons(px1, ZB + 3, px1, ZF - 3, CH + 1.4, wall, 2);
    // corner towers
    for (const [tx, tz] of [[-16.5, 16.5], [16.5, 16.5], [-16.5, -13.5], [16.5, -13.5]] as const) {
      C(tx, tz, 3.4, -0.6, 11.5, wall, 18);
      C(tx, tz, 3.8, 11.5, 12.2, shade, 18, false);
      cone(tx, tz, 4.1, 12.2, 5.6, r.roof, 18);
      C(tx, tz, 0.07, 17.6, 19.4, GOLD, 6, false, "glow");
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * 2 * PI + 0.3;
        B(tx + cos(a) * 3.38 - 0.1, tx + cos(a) * 3.38 + 0.1, 6, 8, tz + sin(a) * 3.38 - 0.1, tz + sin(a) * 3.38 + 0.1, DARK, "stone", false);
      }
    }
    // gate towers
    for (const tx of [-5.4, 5.4]) {
      C(tx, 16.6, 2.3, -0.6, 9.5, wall, 16);
      C(tx, 16.6, 2.6, 9.5, 10.1, shade, 16, false);
      cone(tx, 16.6, 2.9, 10.1, 4.4, r.roof, 16);
    }
    B(-3.1, 3.1, 4.6, 6.0, ZF + CT / 2 - 0.05, ZF + CT / 2 + 0.2, shade, "stone", false);
    banner(-8.5, 6, ZF + CT / 2 + 0.05, "x", 3.4);
    banner(8.5, 6, ZF + CT / 2 + 0.05, "x", 3.4);
    // wall-walk stairs (inside the west & east walls)
    for (const [a, b] of [[-HX + CT / 2, -HX + CT / 2 + 2], [HX - CT / 2 - 2, HX - CT / 2]]) {
      stairs(a, b, 10, -1, 0, CH, 8.25, inner);
      B(a, b, CH - SL, CH, -0.5, 1.75, 0xb0a290);
    }
    // gallery behind the gate towers and decks inside the corner towers: one continuous wall-walk
    B(-7.9, 7.9, CH - SL, CH, 12.2, ZF - CT / 2 + 0.05, 0xb0a290);
    for (const px of [-7.4, -3.6, 3.6, 7.4]) C(px, 12.55, 0.24, 0, CH - SL, shade, 8);
    for (const sx of [-1, 1]) {
      const a = Math.min(sx * 11.2, sx * 15), b = Math.max(sx * 11.2, sx * 15);
      B(a, b, CH - SL, CH, 11.2, ZF - CT / 2 + 0.05, 0xb0a290);
      B(a, b, CH - SL, CH, ZB + CT / 2 - 0.05, -8.2, 0xb0a290);
      C(sx * 11.5, 11.5, 0.24, 0, CH - SL, shade, 8);
      C(sx * 11.5, -8.5, 0.24, 0, CH - SL, shade, 8);
    }
    // portcullis
    const pg = new T.Group();
    pg.position.set(X(0), Y(0), Z(ZF));
    const bars: BG[] = [];
    for (let i = -5; i <= 5; i++) {
      const b = new T.BoxGeometry(0.12 * s, 4.7 * s, 0.14 * s);
      b.translate(i * 0.44 * s, 2.35 * s, 0);
      paint(b, 0x3a3a44, false);
      bars.push(b);
    }
    for (let j = 0; j < 6; j++) {
      const b = new T.BoxGeometry(4.9 * s, 0.12 * s, 0.14 * s);
      b.translate(0, (0.5 + j * 0.85) * s, 0);
      paint(b, 0x3a3a44, false);
      bars.push(b);
    }
    const pm = new T.Mesh(mergeGeometries(bars)!, new T.MeshLambertMaterial({ vertexColors: true }));
    pm.castShadow = true;
    pg.add(pm);
    group.add(pg);
    const gcol = phys.box(X(0), Z(ZF), 2.5 * s, 0.4 * s, 0, Y(0), Y(4.7))!;
    doors.push(
      new Door(X(0), Y(0), Z(ZF), "gate", gcol, (v) => {
        pg.position.y = Y(0) + v * 4.5 * s;
      }, 1.1),
    );
    doors[doors.length - 1].depth = (CT / 2) * s;
    // courtyard well, stalls & torches
    C(-8, 9.5, 1.15, 0, 1.0, 0x8c8478, 14);
    C(-8, 9.5, 0.9, 0.85, 0.95, 0x1c3d52, 14, false, "glow");
    for (const px of [-9.0, -7.0]) B(px - 0.1, px + 0.1, 1.0, 3.1, 9.4, 9.6, WOOD, "wood", false);
    B(-9.3, -6.7, 3.1, 3.3, 9.2, 9.8, WOOD, "wood", false);
    B(-9.5, -6.5, 3.3, 3.4, 9.0, 10.0, r.roof, "stone", false);
    for (const [tx, tz] of [[-1, 12], [1, 12], [-1, -5], [1, -5], [-1, -9.5], [1, -9.5]] as const)
      torch(tx * (HX - CT / 2), 2.6, tz, -tx, 0);
    // crate spots
    for (const [cx, cz] of [[9.5, 10.5], [11.2, 9.0], [-11, 12.5], [11, -3.5], [-11.5, -7], [8, -9.5]] as const)
      crates.push({ x: X(cx), y: Y(0), z: Z(cz) });
  } else {
    crates.push({ x: X(5), y: Y(0), z: Z(6.5) }, { x: X(-5.5), y: Y(0), z: Z(6.3) });
  }

  // finish meshes
  const addMesh = (list: BG[], m: T.Material, cast = true) => {
    if (!list.length) return;
    const mesh = new T.Mesh(mergeGeometries(list)!, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  addMesh(parts.stone, mats.stone);
  addMesh(parts.wood, mats.wood);
  addMesh(parts.glow, mats.glow, false);
  if (panes.length) addMesh(panes, paneMaterial, false);

  const bounds = { x: X(0), z: Z(cur ? 1.5 : -3), r: (cur ? 24 : 13) * s };
  return {
    group,
    doors,
    chests,
    origin: { x: ox, y: oy, z: oz, s, curtain: cur },
    torches,
    crates,
    bounds,
    gem: new T.Vector3(X(0), Y(2.6), Z(0)),
    update(dt, px, py, pz) {
      for (const d of doors) d.update(dt, px, py, pz);
      for (const c of chests) c.update(dt);
    },
  };
}


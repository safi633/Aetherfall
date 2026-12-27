import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { batch, part } from "./models";
import { buildCastle, castleMaterials, type CastleResult } from "./castle";
import {
  Scatter, makeBushVariants, makeFlowerGeo, makeGrassGeo, makeLogGeo, makeRockVariants,
  makeTreeVariants, natureMaterials, windTime,
} from "./nature";
import { Physics, type Collider } from "./physics";
import { groundDetail, normalFrom, roughFrom, rng } from "./textures";
import { createWater } from "./water";
import { createShores } from "./shores";
import { SEA } from "./isle";
import { LAIR } from "./drake";
import { createWaterfall } from "./waterfall";
import {
  abs, FALL_KEEP, lavaK, riverDist, POND, SKY_Y, COAST, biome, castleBase, clamp, cos, ground, height, hypot, islands, PI, realms, road, sin, smooth, FLAT_R, LAKE,
} from "./world";
import { inGorge } from "./world";

export type Pad = {
  x: number; y: number; z: number;
  tx: number; ty: number; tz: number;
  ring: T.Mesh; disc: T.Mesh; cool: number;
};
export type Breakable = {
  kind: "crate" | "barrel";
  x: number; y: number; z: number;
  col: Collider; alive: boolean; idx: number;
};
export type Shard = { x: number; y: number; z: number; mesh: T.Mesh; taken: number };

export const SKY_ARRIVE = new T.Vector3(31, SKY_Y, -15.4);
export const GUARD_HOME: [number, number][] = [
  ...realms.slice(0, 4).map((r) => [r.x, r.z + 9] as [number, number]),
  [31, -18.6],
];

// small value noise for colouring
function h2(x: number, z: number) {
  const s = sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vn(x: number, z: number) {
  const xi = Math.floor(x),
    zi = Math.floor(z),
    fx = x - xi,
    fz = z - zi;
  const u = fx * fx * (3 - 2 * fx),
    v = fz * fz * (3 - 2 * fz);
  const a = h2(xi, zi),
    b = h2(xi + 1, zi),
    c = h2(xi, zi + 1),
    d = h2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export type Spot = { type: "campfire" | "sign"; id: string; x: number; y: number; z: number; name: string; text: string };

export type Land = {
  water: ReturnType<typeof createWater>;
  dock: { x: number; z: number; y: number };
  spots: Spot[];
  setDetail: (density: number, distance: number) => void;
  phys: Physics;
  castles: CastleResult[];
  scatters: Scatter[];
  pads: Pad[];
  breakables: Breakable[];
  shards: Shard[];
  update: (dt: number, t: number, px: number, py: number, pz: number) => void;
  breakAt: (i: number) => void;
  dispose: () => void;
};

export function landscape(scene: T.Scene, light: boolean): Land {
  const R = rng(452);
  const phys = new Physics();
  const root = new T.Group(); // static decor baked by batch()
  const disposables: { dispose: () => void }[] = [];

  /* ---------------- exclusion zones ---------------- */
  const zones: [number, number, number][] = [];
  realms.forEach((r, i) => i < 4 && zones.push([r.x, r.z + 1.5, 30]));
  const isIsland = (x: number, z: number, pad = 0) => islands.some((n) => hypot(x - n.x, z - n.z) < n.w + pad);
  const blocked = (x: number, z: number, extra = 0) =>
    inGorge(x, z, 2 + extra) ||
    (abs(x - road(z)) < 4 + extra && z > -21 && z < 60) || hypot(x - LAKE.x, z - LAKE.z) < 22 + extra || lavaK(x, z) > 0.02 || riverDist(x, z) < 8 || hypot(x - POND.x, z - POND.z) < POND.r + 3 + extra || hypot(x - LAIR.x, z - LAIR.z) < 17 + extra || Math.max(abs(x), abs(z)) > COAST - 2 ? true : zones.some(([a, b, c]) => hypot(x - a, z - b) < c + extra);

  /* ---------------- pads (computed first so scenery avoids them) ---------------- */
  const padDefs: { px: number; pz: number; tx: number; ty: number; tz: number; onStone?: boolean; py?: number }[] = [];
  const isl = (id: string) => islands.find((n) => n.id === id)!;
  const s1 = isl("s1"),
    s2 = isl("s2"),
    keep = isl("keep"),
    sky4 = isl("sky"),
    east = isl("east");
  const unit = (ax: number, az: number, bx: number, bz: number) => {
    const d = hypot(bx - ax, bz - az) || 1;
    return [(bx - ax) / d, (bz - az) / d] as const;
  };
  // Each arc peaks 3.4 m above its target, so pads sit far enough out that the
  // flight clears the rim of the destination isle instead of hitting its underside.
  const inset = (n: (typeof islands)[number], fromX: number, fromZ: number, f: number) => {
    const [ux, uz] = unit(n.x, n.z, fromX, fromZ);
    return { tx: n.x + ux * n.w * f, ty: n.y, tz: n.z + uz * n.w * f };
  };
  // chain A: ground -> s1 -> s2 -> keep island
  const g0 = { x: -10, z: 29 };
  padDefs.push({ px: g0.x, pz: g0.z, ...inset(s1, g0.x, g0.z, 0.4) });
  const d1 = unit(s1.x, s1.z, s2.x, s2.z),
    d2 = unit(s2.x, s2.z, keep.x, keep.z);
  padDefs.push({ px: s1.x + d1[0] * 1.9, pz: s1.z + d1[1] * 1.9, py: s1.y, ...inset(s2, s1.x, s1.z, 0.35) });
  padDefs.push({ px: s2.x + d2[0] * 1.8, pz: s2.z + d2[1] * 1.8, py: s2.y, tx: 0, ty: keep.y, tz: 0 });
  // chain B: ground -> sky island
  padDefs.push({ px: 25, pz: 4, tx: 30, ty: sky4.y, tz: -16.2 });
  // chain C: west shore of Mirrormere -> the waterfall isle
  padDefs.push({ px: 25, pz: 45.5, ...inset(east, 25, 45.5, 0.62) });
  padDefs.forEach((p) => zones.push([p.px, p.pz, 3.2]));

  /* ---------------- castles ---------------- */
  const castles: CastleResult[] = [];
  realms.forEach((r, i) => {
    if (i < 4) {
      castles.push(buildCastle(phys, { index: i, x: r.x, y: castleBase(i), z: r.z, scale: 1, curtain: true }));
    } else {
      castles.push(buildCastle(phys, { index: 4, x: 31, y: SKY_Y, z: -26.5, scale: 0.8, curtain: false }));
    }
  });
  castles.push(buildCastle(phys, { index: 1, x: keep.x, y: keep.y, z: keep.z + 1, scale: 0.8, curtain: false }));
  castles.push(buildCastle(phys, { index: 0, x: FALL_KEEP.x, y: FALL_KEEP.y, z: FALL_KEEP.z, scale: FALL_KEEP.s, curtain: false, panes: true }));
  castles.forEach((c) => scene.add(c.group));
  // distance detail with hysteresis: far keeps drop their shadows and chest lids
  const farKeep = castles.map(() => false);
  const castleDetail = (px: number, pz: number) =>
    castles.forEach((c, i) => {
      const d = hypot(px - c.bounds.x, pz - c.bounds.z) - c.bounds.r;
      const far = farKeep[i] ? d > 62 : d > 74;
      if (far === farKeep[i]) return;
      farKeep[i] = far;
      c.group.traverse((o) => ((o as T.Mesh).castShadow = !far && (o as T.Mesh).material !== castleMaterials().glow));
      for (const ch of c.chests) ch.lid.visible = !far;
    });
  // block scenery near island castles' footprints is unnecessary (islands are in the air)

  /* ---------------- terrain ---------------- */
  // fine grid over the original world, coarser over the island and seabed
  const axis: number[] = [];
  for (let v = 270; v > 230; v -= 8) axis.push(-v);
  for (let v = 230; v > 178; v -= 3) axis.push(-v);
  for (let v = 178; v > 99; v -= 2) axis.push(-v);
  for (let i = 0; i <= 170; i++) axis.push(-98 + (i * 196) / 170);
  for (let v = 100; v < 178; v += 2) axis.push(v);
  for (let v = 178; v <= 230; v += 3) axis.push(v);
  for (let v = 238; v <= 270; v += 8) axis.push(v);
  const na = axis.length;
  const grid = new Float32Array(na * na * 3);
  for (let j = 0; j < na; j++) for (let i = 0; i < na; i++) grid.set([axis[i], 0, axis[j]], (j * na + i) * 3);
  const plane = new T.BufferGeometry();
  plane.setAttribute("position", new T.BufferAttribute(grid, 3));
  const P = plane.attributes.position;
  const uvs = new Float32Array(na * na * 2);
  for (let j = 0; j < na; j++) for (let i = 0; i < na; i++) uvs.set([axis[i] / 540 + 0.5, 0.5 - axis[j] / 540], (j * na + i) * 2);
  plane.setAttribute("uv", new T.BufferAttribute(uvs, 2));
  const colArr = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) P.setY(i, height(P.getX(i), P.getZ(i)));
  const whole: number[] = [];
  for (let j = 0; j < na - 1; j++)
    for (let i = 0; i < na - 1; i++) {
      const a = j * na + i,
        b = a + na;
      whole.push(a, b, a + 1, b, b + 1, a + 1);
    }
  plane.setIndex(whole);
  plane.computeVertexNormals();

  /* ---------------- scenery placement ---------------- */
  const ao: { x: number; z: number; r: number; k: number }[] = [];
  const materials = natureMaterials();
  const treeVars = makeTreeVariants();
  const rockVars = makeRockVariants();
  const bushVars = makeBushVariants();
  const scTree = new Scatter(scene, materials.tree, treeVars, { chunk: 56, hiDist: 40, farDist: 145, shadow: true });
  const scRock = new Scatter(scene, materials.rock, rockVars, { chunk: 64, hiDist: 42, farDist: 145, shadow: true });
  const scBush = new Scatter(scene, materials.bush, bushVars, { chunk: 56, hiDist: 46, farDist: 120, shadow: false });
  const grassGeo = makeGrassGeo();
  const scGrass = new Scatter(scene, materials.grass, [{ hi: grassGeo }], { chunk: 32, hiDist: 38, farDist: 0, shadow: false });
  const flowerGeo = makeFlowerGeo();
  const scFlower = new Scatter(scene, materials.flower, [{ hi: flowerGeo }], { chunk: 48, hiDist: 32, farDist: 0, shadow: false });
  const logGeo = makeLogGeo();
  const scLog = new Scatter(scene, materials.tree, [{ hi: logGeo }], { chunk: 40, hiDist: 70, farDist: 0, shadow: true });
  disposables.push(scTree, scRock, scBush, scGrass, scFlower, scLog);

  const forest = (x: number, z: number) => vn(x * 0.045 + 3, z * 0.045 - 8) * 0.8 + vn(x * 0.13, z * 0.13) * 0.2;
  const TREE_IDX = {
    oak: [0, 1, 2],
    autumn: [3],
    blossom: [4],
    birch: [5, 6],
    pine: [7, 8],
    snow: [9],
    dead: [10],
  };
  const pick = (a: number[]) => a[Math.floor(R() * a.length)];
  // Poisson-disk style spacing: crowns keep their own room, so groves never bunch up
  const crowns: { x: number; z: number; s: number }[] = [];
  const roomFor = (x: number, z: number, s: number) => crowns.every((c) => hypot(x - c.x, z - c.z) > 2.9 * (s + c.s));
  function addTree(x: number, z: number, y: number, scale: number, b: number, forceKind?: keyof typeof TREE_IDX) {
    crowns.push({ x, z, s: scale });
    let kind: keyof typeof TREE_IDX;
    const r = R();
    if (forceKind) kind = forceKind;
    else if (b === 1) kind = r < 0.9 ? "snow" : "dead";
    else if (b === 2) kind = r < 0.9 ? "dead" : "autumn";
    else if (b === 3) kind = r < 0.7 ? "blossom" : "birch";
    else kind = r < 0.5 ? "oak" : r < 0.65 ? "birch" : r < 0.8 ? "pine" : r < 0.9 ? "autumn" : "oak";
    const v = pick(TREE_IDX[kind]);
    const tv = treeVars[v];
    const sy = scale * (0.9 + R() * 0.25);
    scTree.add(v, x, y - 0.12, z, R() * 6.28, scale, sy, scale, undefined, (R() - 0.5) * 0.06, (R() - 0.5) * 0.06);
    phys.cyl(x, z, tv.tr * scale * 1.08 + 0.04, y - 1.5, y + tv.th * sy);
    ao.push({ x, z, r: 2.6 * scale, k: 0.3 });
  }
  // trees
  const treeCount = 420;
  let placed = 0;
  for (let i = 0; i < treeCount * 5 && placed < treeCount; i++) {
    const x = (R() - 0.5) * 190,
      z = (R() - 0.5) * 190;
    if (blocked(x, z)) continue;
    if (R() > clamp(forest(x, z) * 1.5 - 0.15, 0.04, 0.95)) continue;
    if (vn(x * 0.038 + 20, z * 0.038 + 11) > 0.66) continue; // open clearings
    const b = biome(x, z);
    const size = 0.6 + Math.pow(R(), 1.5) * 1.05;
    if (!roomFor(x, z, size)) continue;
    addTree(x, z, height(x, z), size, b);
    placed++;
  }
  // hero trees along the road near the spawn
  for (const [x, z, k] of [[-12, 33, 1.5], [14, 30, 1.45], [-9, 22, 1.2], [8, 16, 1.1], [-13, 10, 1.3], [15, 5, 1.15], [-15, 40, 1.4], [16, 44, 1.3]] as const)
    addTree(x, z, height(x, z), k, 0, k > 1.2 ? "oak" : "pine");

  // rocks
  const rockColor = (b: number) => (b === 1 ? 0xe2ebf5 : b === 2 ? 0x6a5a62 : b === 3 ? 0xf2dce8 : 0xffffff);
  function addRock(x: number, z: number, s: number, collide = true, variant?: number) {
    const v = variant ?? Math.floor(R() * rockVars.length),
      rv = rockVars[v];
    const y = height(x, z);
    const b = biome(x, z);
    const sx = s * (0.85 + R() * 0.35),
      sz = s * (0.85 + R() * 0.35);
    scRock.add(v, x, y + 0.33 * rv.sy * s, z, R() * 6.28, sx, s, sz, rockColor(b), 0, 0);
    ao.push({ x, z, r: 1.6 * s * rv.r, k: 0.28 });
    if (collide && rv.sy * s >= 0.28) {
      const rr = rv.r * Math.max(sx, sz);
      phys.cyl(x, z, rr * 0.88, y - 0.6, y + 0.55 * rv.sy * s);
      phys.cyl(x, z, rr * 0.5, y - 0.6, y + 0.98 * rv.sy * s);
    }
  }
  const okRock = (x: number, z: number) => !blocked(x, z, 1) && !isIsland(x, z, 2);
  // formations
  const formations = 30;
  for (let f = 0, n = 0; f < 400 && n < formations; f++) {
    const cx = (R() - 0.5) * 180,
      cz = (R() - 0.5) * 180;
    if (!okRock(cx, cz) || hypot(cx, cz - 40) < 14) continue;
    n++;
    const big = 2.0 + R() * 1.7;
    addRock(cx, cz, big);
    const m = 3 + Math.floor(R() * 4);
    for (let k = 0; k < m; k++) {
      const a = R() * 6.28,
        d = big * (1.3 + R() * 1.6);
      const x = cx + cos(a) * d,
        z = cz + sin(a) * d;
      if (okRock(x, z)) addRock(x, z, 0.6 + R() * 1.0);
    }
    for (let k = 0; k < 5; k++) {
      const a = R() * 6.28,
        d = big * (2 + R() * 2.5);
      const x = cx + cos(a) * d,
        z = cz + sin(a) * d;
      if (okRock(x, z)) addRock(x, z, 0.22 + R() * 0.25);
    }
  }
  // scattered boulders and stones, spaced apart
  const rocksAt: [number, number][] = [];
  for (let i = 0, n = 0; i < 2000 && n < 220; i++) {
    const x = (R() - 0.5) * 190,
      z = (R() - 0.5) * 190;
    if (!okRock(x, z) || rocksAt.some(([a, c]) => hypot(x - a, z - c) < 3.2)) continue;
    n++;
    rocksAt.push([x, z]);
    const r = R();
    addRock(x, z, r < 0.25 ? 1.0 + R() * 1.3 : r < 0.6 ? 0.45 + R() * 0.5 : 0.14 + R() * 0.2);
  }
  // pebbles along the road
  for (let i = 0; i < 160; i++) {
    const z = R() * 70 - 10,
      x = road(z) + (R() - 0.5) * 5;
    if (z > -21) addRock(x, z, 0.1 + R() * 0.14, false);
  }
  // logs
  for (let i = 0, n = 0; i < 300 && n < 16; i++) {
    const x = (R() - 0.5) * 170,
      z = (R() - 0.5) * 170;
    if (blocked(x, z, 2) || isIsland(x, z, 2) || biome(x, z) === 2) continue;
    n++;
    const y = height(x, z),
      ry = R() * PI,
      s = 0.8 + R() * 0.6;
    scLog.add(0, x, y - 0.05, z, ry, s);
    phys.box(x, z, 1.7 * s, 0.4 * s, ry, y - 0.5, y + 0.75 * s);
  }
  // bushes
  const bushAt: [number, number][] = [];
  for (let i = 0, n = 0; i < 2000 && n < 200; i++) {
    const x = (R() - 0.5) * 190,
      z = (R() - 0.5) * 190;
    if (blocked(x, z, 1) || isIsland(x, z, 1)) continue;
    const b = biome(x, z);
    if (b === 2 && R() > 0.25) continue;
    if (bushAt.some(([a, c]) => hypot(x - a, z - c) < 3.4)) continue;
    bushAt.push([x, z]);
    n++;
    const s = 0.8 + R() * 0.9,
      y = height(x, z);
    const tint = b === 1 ? 0xbfd8d0 : b === 2 ? 0x7a5a48 : b === 3 ? 0xff9ec4 : 0xffffff;
    scBush.add(Math.floor(R() * 3), x, y - 0.05, z, R() * 6.28, s, s * (0.8 + R() * 0.4), s, tint);
    phys.cyl(x, z, 0.5 * s, y - 0.4, y + 0.85 * s);
    ao.push({ x, z, r: 1.3 * s, k: 0.2 });
  }
  // grass & flowers
  const grassN = light ? 9000 : 20000;
  for (let i = 0, n = 0; i < grassN * 3 && n < grassN; i++) {
    const close = n < grassN * 0.3;
    const x = (R() - 0.5) * (close ? 44 : 190),
      z = close ? R() * 50 + 10 : (R() - 0.5) * 190;
    const b = biome(x, z);
    if (b === 2 && R() > 0.06) continue;
    if (lavaK(x, z) > 0.02 || riverDist(x, z) < 5 || hypot(x - POND.x, z - POND.z) < POND.r + 1 || Math.max(abs(x), abs(z)) > COAST - 1) continue;
    if (abs(x - road(z)) < 1.9 && z > -21) continue;
    if (zones.some(([a, c, d]) => hypot(x - a, z - c) < d - 8)) continue;
    if (isIsland(x, z, 0) || hypot(x - LAKE.x, z - LAKE.z) < 18) continue;
    if (b === 1 && R() > 0.35) continue;
    if (vn(x * 0.09, z * 0.09) < 0.28 && R() > 0.3) continue; // bare patches
    n++;
    const y = height(x, z);
    const s = 0.45 + R() * 0.55;
    const tone = b === 0 ? [0xffffff, 0xe8ffb0, 0xd7f0a0][i % 3] : b === 1 ? 0xdff0ff : b === 3 ? 0x8fffd0 : 0xa08060;
    scGrass.add(0, x, y - 0.03, z, R() * 6.28, s, s * (0.8 + R() * 0.5), s, tone);
    if (b !== 1 && b !== 2 && R() < 0.07) {
      const c = [0xfff5d3, 0xffcd27, 0xc99bff, 0xff654b, 0xffffff][Math.floor(R() * 5)];
      scFlower.add(0, x + 0.12, y - 0.03, z + 0.1, R() * 6.28, 0.8 + R() * 0.6, 1, 1, c);
    }
  }

  /* ---------------- terrain vertex colours (with baked AO) ---------------- */
  const col = new T.Color(),
    tmp = new T.Color(),
    soil = new T.Color(0x7a5a38),
    rock = new T.Color(0x8d887e),
    stone = new T.Color(0xb7a98f);
  const cell = new Map<number, typeof ao>();
  ao.forEach((a) => {
    const k = Math.floor(a.x / 8) * 4096 + Math.floor(a.z / 8);
    (cell.get(k) ?? cell.set(k, []).get(k)!).push(a);
  });
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i),
      z = P.getZ(i),
      y = P.getY(i);
    col.setHex(ground(x, z));
    const b = biome(x, z);
    const n1 = vn(x * 0.07, z * 0.07),
      n2 = vn(x * 0.9, z * 0.9);
    col.multiplyScalar(0.82 + n1 * 0.3 + (n2 - 0.5) * 0.12);
    const onRoad = abs(x - road(z)) < 1.9 && z > -21;
    if (!onRoad && b !== 1 && b !== 2) {
      const patch = vn(x * 0.11 + 9, z * 0.11 - 4);
      if (patch > 0.64) col.lerp(soil, clamp((patch - 0.64) * 4, 0, 0.75));
      if (b === 0 && vn(x * 0.05 - 3, z * 0.05 + 7) > 0.7) col.lerp(tmp.setHex(0xb2a450), 0.35);
    }
    if (onRoad) col.multiplyScalar(0.92 + n2 * 0.14);
    const dx = height(x + 0.8, z) - y,
      dz = height(x, z + 0.8) - y;
    const slope = hypot(dx, dz) / 0.8;
    if (slope > 0.34) col.lerp(rock, clamp((slope - 0.34) * 2.2, 0, 0.8));
    // castle surroundings: path to gates and flagstones
    for (let r = 0; r < 4; r++) {
      const rr = realms[r];
      const d = hypot(x - rr.x, z - rr.z);
      if (d < FLAT_R + 1 && abs(x - rr.x) < 17 && z > rr.z - 14 && z < rr.z + 18) col.lerp(stone, 0.55 * (1 - smooth(FLAT_R - 3, FLAT_R + 1, d)));
      else if (abs(x - rr.x) < 2.2 && z > rr.z + 17 && z < rr.z + 44 && r > 0) col.lerp(stone, 0.6 * clamp(1 - Math.abs(x - rr.x) / 2.2));
    }
    // baked ambient occlusion under trees/rocks
    const cx = Math.floor(x / 8),
      cz = Math.floor(z / 8);
    let occ = 1;
    for (let a = -1; a <= 1; a++)
      for (let c = -1; c <= 1; c++) {
        const list = cell.get((cx + a) * 4096 + (cz + c));
        if (!list) continue;
        for (const o of list) {
          const d = hypot(x - o.x, z - o.z);
          if (d < o.r) occ *= 1 - o.k * (1 - d / o.r);
        }
      }
    col.multiplyScalar(occ);
    colArr[i * 3] = col.r;
    colArr[i * 3 + 1] = col.g;
    colArr[i * 3 + 2] = col.b;
  }
  plane.setAttribute("color", new T.BufferAttribute(colArr, 3));
  const detail = groundDetail(256);
  detail.repeat.set(540 / 3.2, 540 / 3.2);
  const landMat = new T.MeshStandardMaterial({
    vertexColors: true, map: detail, normalMap: normalFrom(detail, 2.2), roughnessMap: roughFrom(detail, 1, 0.18), roughness: 1,
  });
  const water = createWater();
  landMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = water.uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLandW;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLandW = transformed;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLandW;\nuniform float uTime;")
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
         vec4 dA = texture2D( map, vMapUv );
         vec4 dB = texture2D( map, vMapUv * 0.137 + vec2(0.31, 0.57) );
         diffuseColor.rgb *= (dA.rgb * 0.55 + dB.rgb * 0.65) * 1.12;
         // splatting: steep ground turns to layered rock, with a soft noisy border
         vec3 fn = normalize(cross(dFdx(vLandW), dFdy(vLandW)));
         float nz = texture2D( map, vLandW.xz * 0.045 ).r;
         float rock = smoothstep(0.16, 0.42, 1.0 - abs(fn.y) + (nz - 0.55) * 0.3);
         float strata = texture2D( map, vec2((vLandW.x + vLandW.z) * 0.07, vLandW.y * 0.32) ).r;
         float grain = texture2D( map, vec2((vLandW.x - vLandW.z) * 0.31, vLandW.y * 0.27) ).r;
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.22, 0.19) * (0.25 + strata * 1.1) * (0.55 + grain * 0.75), rock);
       #endif`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         float sd = ${SEA.toFixed(1)} - vLandW.y;
         if (sd > 0.05 && (abs(vLandW.x) > 99.0 || abs(vLandW.z) > 99.0)) {
           vec2 p = vLandW.xz * 1.2;
           p += vec2(sin(p.y * 0.9 + uTime * 1.1), cos(p.x * 0.8 - uTime * 0.9));
           float cs = pow(1.0 - abs(sin(p.x + uTime * 0.6) * sin(p.y - uTime * 0.5)), 6.0);
           totalEmissiveRadiance += vec3(0.16, 0.34, 0.3) * cs * smoothstep(0.05, 0.7, sd) * exp(-sd * 0.3);
         }
         float wd = ${LAKE.level.toFixed(3)} - vLandW.y;
         if (wd > 0.05 && distance(vLandW.xz, vec2(${LAKE.x.toFixed(1)}, ${LAKE.z.toFixed(1)})) < ${(LAKE.r + 1).toFixed(1)}) {
           vec2 q = vLandW.xz * 1.5;
           q += vec2(sin(q.y * 0.9 + uTime * 1.1), cos(q.x * 0.8 - uTime * 0.9));
           float c = pow(1.0 - abs(sin(q.x + uTime * 0.6) * sin(q.y - uTime * 0.5)), 6.0);
           totalEmissiveRadiance += vec3(0.25, 0.55, 0.5) * c * smoothstep(0.05, 0.6, wd) * exp(-wd * 0.3);
           diffuseColor.rgb *= mix(1.0, 0.7, smoothstep(0.0, 0.3, wd));
         }`,
      );
  };
  scene.add(water.mesh);
  // split the terrain into tiles (shared vertices) so hidden parts are culled
  const TILE = Math.ceil((na - 1) / 6);
  for (let tj = 0; tj < 6; tj++)
    for (let ti = 0; ti < 6; ti++) {
      const ind: number[] = [];
      const box = new T.Box3(),
        v = new T.Vector3();
      for (let j = tj * TILE; j < Math.min(na - 1, (tj + 1) * TILE); j++)
        for (let i = ti * TILE; i < Math.min(na - 1, (ti + 1) * TILE); i++) {
          const a = j * na + i,
            b = a + na;
          if ([a, a + 1, b, b + 1].every((k) => P.getY(k) < SEA - 9)) continue;
          ind.push(a, b, a + 1, b, b + 1, a + 1);
          for (const k of [a, b + 1]) box.expandByPoint(v.fromBufferAttribute(P as T.BufferAttribute, k));
        }
      if (!ind.length) continue;
      const tile = new T.BufferGeometry();
      for (const n of Object.keys(plane.attributes)) tile.setAttribute(n, plane.attributes[n]);
      tile.setIndex(ind);
      tile.boundingSphere = box.getBoundingSphere(new T.Sphere());
      tile.boundingSphere.radius += 6;
      const land = new T.Mesh(tile, landMat);
      land.receiveShadow = true;
      scene.add(land);
      disposables.push(tile);
    }
  disposables.push(landMat, detail);
  const shores = createShores(scene, phys);
  disposables.push(shores);

  // the sea itself is in ocean.ts

  /* ---------------- floating islands ---------------- */
  function islandMesh(w: number, seed: number) {
    const r = rng(seed);
    const parts: T.BufferGeometry[] = [];
    const paint = (g: T.BufferGeometry, fn: (x: number, y: number, z: number) => T.Color) => {
      const p = g.attributes.position,
        c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const k = fn(p.getX(i), p.getY(i), p.getZ(i));
        c[i * 3] = k.r;
        c[i * 3 + 1] = k.g;
        c[i * 3 + 2] = k.b;
      }
      g.setAttribute("color", new T.BufferAttribute(c, 3));
      g.deleteAttribute("uv");
      return g;
    };
    const top = new T.CylinderGeometry(w, w * 0.93, 1.1, 28, 1).translate(0, -0.55, 0).toNonIndexed();
    const pt = top.attributes.position;
    for (let i = 0; i < pt.count; i++) {
      const a = Math.atan2(pt.getZ(i), pt.getX(i));
      const k = 1 + 0.05 * sin(a * 5 + seed) + 0.03 * sin(a * 11);
      pt.setX(i, pt.getX(i) * k);
      pt.setZ(i, pt.getZ(i) * k);
    }
    top.computeVertexNormals();
    parts.push(paint(top, (_x, y) => (y > -0.05 ? new T.Color(0x6fae3c).multiplyScalar(0.95 + r() * 0.1) : new T.Color(0x5e432e))));
    const cone = new T.ConeGeometry(w * 0.94, w * 1.5, 16, 4, true).rotateX(PI).translate(0, -1.1 - w * 0.75, 0).toNonIndexed();
    const pc = cone.attributes.position;
    for (let i = 0; i < pc.count; i++) {
      const x = pc.getX(i),
        y = pc.getY(i),
        z = pc.getZ(i);
      const k = 1 + 0.22 * sin(x * 1.7 + y * 2.1 + seed) * cos(z * 1.3 - y * 1.4);
      pc.setXYZ(i, x * k, y + 0.25 * sin(x * 2.3 + z * 1.9), z * k);
    }
    cone.computeVertexNormals();
    parts.push(paint(cone, (_x, y) => new T.Color(0x7d6a78).lerp(new T.Color(0x4d3f58), clamp((-y - 1) / (w * 1.4)))));
    for (let i = 0; i < 6; i++) {
      const a = r() * 6.28,
        d = w * (0.5 + r() * 0.5);
      const s = w * (0.07 + r() * 0.07);
      const rk = new T.IcosahedronGeometry(s, 0).translate(cos(a) * d, -w * (0.5 + r() * 0.9), sin(a) * d).toNonIndexed();
      rk.computeVertexNormals();
      parts.push(paint(rk, () => new T.Color(0x8c7d88)));
    }
    return mergeGeometries(parts)!;
  }
  const islandMat = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  disposables.push(islandMat);
  islands.forEach((n, i) => {
    const g = islandMesh(n.w, 5 + i * 13);
    const m = new T.Mesh(g, islandMat);
    m.position.set(n.x, n.y, n.z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    disposables.push(g);
    // collision: walkable top + tapered underside
    phys.cyl(n.x, n.z, n.w * 0.985, n.y - 1.1, n.y, "island");
    phys.cyl(n.x, n.z, n.w * 0.7, n.y - 1.1 - n.w * 0.5, n.y - 1.1);
    phys.cyl(n.x, n.z, n.w * 0.42, n.y - 1.1 - n.w, n.y - 1.1 - n.w * 0.5);
    phys.cyl(n.x, n.z, n.w * 0.18, n.y - 1.1 - n.w * 1.45, n.y - 1.1 - n.w);
  });
  const falls = createWaterfall(scene, islands.find((n) => n.id === "east")!, LAKE.level);
  disposables.push(falls);
  // vegetation on the islands
  islands.forEach((n) => {
    const cnt = Math.floor(n.w * n.w * 1.6);
    for (let i = 0; i < cnt; i++) {
      const a = R() * 6.28,
        d = Math.sqrt(R()) * (n.w - 0.5);
      const x = n.x + cos(a) * d,
        z = n.z + sin(a) * d;
      if (castles.slice(4).some((c) => hypot(x - c.bounds.x, z - c.bounds.z) < c.bounds.r)) continue;
      if (n.id === "east" && ((abs(x - FALL_KEEP.x) < 7.5 && abs(z - FALL_KEEP.z) < 7) || hypot(x - 41.6, z - 45.7) < 2.8)) continue;
      const s = 0.8 + R() * 0.7;
      scGrass.add(0, x, n.y - 0.03, z, R() * 6.28, s, s, s, [0xffffff, 0xe8ffb0, 0xb8f0a0][i % 3]);
      if (R() < 0.08) scFlower.add(0, x, n.y - 0.03, z, R() * 6.28, 1, 1, 1, [0xfff5d3, 0xffcd27, 0xc99bff][i % 3]);
    }
  });
  addTree(east.x - 9, east.z - 5, east.y, 0.9, 0, "blossom");
  addTree(east.x + 10.5, east.z + 4.5, east.y, 0.7, 0, "birch");
  addTree(s1.x - 1.0, s1.z + 1.2, s1.y, 0.55, 0, "birch");
  addTree(sky4.x - 10.4, sky4.z + 2, sky4.y, 1.0, 0, "oak");
  addTree(sky4.x + 10.4, sky4.z + 2, sky4.y, 0.95, 0, "oak");
  addTree(keep.x - 9.6, keep.z + 3.5, keep.y, 0.9, 0, "birch");

  /* ---------------- bounce pads ---------------- */
  const pads: Pad[] = [];
  const padBaseMat = new T.MeshLambertMaterial({ color: 0x2a3548 });
  const padGlow = new T.MeshBasicMaterial({ color: 0x66ffcc });
  const ringGeo = new T.TorusGeometry(0.95, 0.07, 8, 28).rotateX(PI / 2);
  const discGeo = new T.CylinderGeometry(0.85, 0.85, 0.06, 24);
  const baseGeo = new T.CylinderGeometry(1.1, 1.25, 0.32, 20);
  const beaconGeo = new T.CylinderGeometry(0.16, 0.7, 8, 10, 1, true);
  const beaconMat = new T.MeshBasicMaterial({ color: 0x66ffcc, transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
  disposables.push(beaconGeo, beaconMat);
  function landingNear(n: (typeof islands)[number], ux: number, uz: number) {
    for (let f = 0.8; f > 0.25; f -= 0.06) {
      const x = n.x + ux * n.w * f,
        z = n.z + uz * n.w * f;
      let ok = true;
      for (const c of phys.near(x, z, 3)) {
        if (c.tag === "island" || !c.on) continue;
        if (c.y1 > n.y + 0.2 && c.y0 < n.y + 3 && phys.contains(c, x, z, 1.6)) ok = false;
      }
      if (ok) return [x, z] as const;
    }
    return [n.x + ux * n.w * 0.5, n.z + uz * n.w * 0.5] as const;
  }
  padDefs.forEach((d, idx) => {
    const y = d.py ?? height(d.px, d.pz);
    let tx = d.tx,
      tz = d.tz;
    if (idx === 2) {
      const [ux, uz] = unit(keep.x, keep.z, s2.x, s2.z);
      [tx, tz] = landingNear(keep, ux, uz);
    }
    const g = new T.Group();
    g.position.set(d.px, y, d.pz);
    const base = new T.Mesh(baseGeo, padBaseMat);
    base.position.y = 0.16;
    const disc = new T.Mesh(discGeo, padGlow);
    disc.position.y = 0.34;
    const ring = new T.Mesh(ringGeo, padGlow);
    ring.position.y = 0.45;
    const beacon = new T.Mesh(beaconGeo, beaconMat);
    beacon.position.y = 4.4;
    g.add(base, disc, ring, beacon);
    scene.add(g);
    phys.cyl(d.px, d.pz, 1.1, y - 1, y + 0.34, "pad");
    pads.push({ x: d.px, y: y + 0.34, z: d.pz, tx, ty: d.ty, tz, ring, disc, cool: 0 });
  });
  // pad targets that landed: chain A's second hop & others keep computed targets

  /* ---------------- fence along the road (collidable) ---------------- */
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const x = road(26 - i * 2) + s * 3.8,
        z = 26 - i * 2,
        y = height(x, z);
      part(root, "cyl", 0x895431, x, y + 0.45, z, 0.095, 1.3, 0.095);
      phys.cyl(x, z, 0.14, y - 0.3, y + 1.1);
      if (i < 7) {
        const end = road(z - 2) + s * 3.8;
        for (const k of [0.36, 0.86]) {
          const o = part(root, "box", 0xa8713b, (x + end) / 2, (y + height(end, z - 2)) / 2 + k, z - 1, 0.095, 0.13, hypot(x - end, 2));
          o.rotation.y = Math.atan((x - end) / 2);
          o.rotation.x = (height(end, z - 2) - y) / 2;
        }
        phys.box((x + end) / 2, z - 1, 0.06, hypot(x - end, 2) / 2, Math.atan((x - end) / 2), Math.min(y, height(end, z - 2)) - 0.2, Math.max(y, height(end, z - 2)) + 1.0);
      }
    }
  }
  /* ---------------- lake dock ---------------- */
  const dock = { x: 32.5, z: LAKE.z, y: LAKE.h0 + 0.08 };
  for (let i = 0; i < 16; i++) part(root, "box", i % 2 ? 0x9a6a3c : 0x86592f, 28.75 + i * 0.5, dock.y - 0.08, dock.z, 0.46, 0.14, 2.2);
  for (const x of [31, 33.7, 36.3]) for (const s of [-1, 1]) part(root, "cyl", 0x5e3f22, x, dock.y - 2.4, dock.z + s * 1.0, 0.13, 4.9, 0.13);
  phys.box(dock.x, dock.z, 4, 1.1, 0, dock.y - 0.22, dock.y);

  /* ---------------- campfires & signs ---------------- */
  const spots: Spot[] = [];
  const flameMat = new T.MeshBasicMaterial({ color: new T.Color(4, 1.5, 0.25) });
  const flameGeo = new T.ConeGeometry(0.24, 0.75, 7);
  const flames: T.Mesh[] = [];
  const campfire = (name: string, x: number, z: number, y = height(x, z)) => {
    for (let i = 0; i < 8; i++) part(root, "ball", 0x77716a, x + cos(i * 0.785) * 0.55, y + 0.1, z + sin(i * 0.785) * 0.55, 0.16, 0.14, 0.16);
    for (const a of [0.4, 1.9]) part(root, "box", 0x5a3a20, x, y + 0.14, z, 0.9, 0.14, 0.16).rotation.y = a;
    const f = new T.Mesh(flameGeo, flameMat);
    f.position.set(x, y + 0.55, z);
    scene.add(f);
    flames.push(f);
    phys.cyl(x, z, 0.6, y - 0.5, y + 0.42);
    spots.push({ type: "campfire", id: "fire:" + name, x, y, z, name, text: "" });
  };
  const sign = (name: string, x: number, z: number, text: string) => {
    const y = height(x, z);
    part(root, "cyl", 0x6b4424, x, y + 0.6, z, 0.08, 1.2, 0.08);
    part(root, "box", 0xb98a54, x, y + 1.25, z, 1.2, 0.62, 0.1);
    phys.box(x, z, 0.6, 0.1, 0, y - 0.5, y + 1.55);
    spots.push({ type: "sign", id: "sign:" + name, x, y, z, name, text });
  };
  campfire("Crossroads", -6, 43);
  campfire("Lakeside", 26.5, 43);
  realms.slice(0, 4).forEach((r) => campfire(r.name + " Gate", r.x + 8, r.z + 21));
  campfire("Skyreach", 25, -17.5, SKY_Y);
  campfire("Cloudkeep", -45, -18, 18);
  sign("Crossroads", 5, 38, "Roads lead to five keeps. Go where you like. Hold nothing back but your stamina.");
  sign("Mirrormere", 26, 33.5, "Mirrormere. Jump from the dock to swim. Hold Dive to see the bed. Wade out at any shore.");
  sign("Skyreach Launch", 29, 6, "Step on the launch pad to fly up to Skyreach. Step off any floating isle to glide down unharmed.");
  sign("Stepping Isles", -21, 13.5, "Ride the launch pad, and ride each pad in turn up to Cloudkeep.");
  const signText = ["Highcrest. Stairs climb the walls and every floor of the keep.", "Frosthold. The cold keep of the western peaks.", "Infernum. Beware the sentinel in the yard.", "Paradise. Rest a while among the blossoms."];
  realms.slice(0, 4).forEach((r, i) => sign(r.name, r.x - 8, r.z + 21, signText[i]));
  disposables.push(flameMat, flameGeo);
  batch(root, scene);

  /* ---------------- fake light shafts in the great halls ---------------- */
  const shaftMat = new T.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.07, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
  const shaftGeo = new T.CylinderGeometry(0.5, 1.1, 4.6, 10, 1, true);
  for (const c of castles.slice(0, 4))
    for (const x of [-5.6, 5.6]) {
      const m = new T.Mesh(shaftGeo, shaftMat);
      m.position.set(c.origin.x + x, c.origin.y + 2.2, c.origin.z - 2.6);
      m.rotation.z = x < 0 ? 0.5 : -0.5;
      scene.add(m);
    }
  disposables.push(shaftMat, shaftGeo);

  /* ---------------- breakable crates & barrels ---------------- */
  const crateGeo = new T.BoxGeometry(0.9, 0.9, 0.9).translate(0, 0.45, 0);
  const barrelGeo = new T.CylinderGeometry(0.38, 0.34, 1.0, 12).translate(0, 0.5, 0);
  const wood = castleMaterials().door;
  const crateSpots: { x: number; y: number; z: number }[] = [];
  castles.forEach((c) => crateSpots.push(...c.crates));
  for (const [x, z] of [[-4, 40], [5, 36], [-3, 30], [3.5, 24.5], [-5.5, 19], [7, 12], [0.6, 46]] as const) crateSpots.push({ x, y: height(x, z), z });
  const crateMesh = new T.InstancedMesh(crateGeo, wood, crateSpots.length * 2);
  const barrelMesh = new T.InstancedMesh(barrelGeo, wood, crateSpots.length * 2);
  crateMesh.castShadow = barrelMesh.castShadow = true;
  crateMesh.receiveShadow = barrelMesh.receiveShadow = true;
  crateMesh.count = barrelMesh.count = 0;
  const breakables: Breakable[] = [];
  const m4 = new T.Matrix4(),
    q = new T.Quaternion(),
    sc = new T.Vector3(1, 1, 1);
  const addBreak = (kind: "crate" | "barrel", x: number, y: number, z: number, ry: number, s = 1) => {
    const mesh = kind === "crate" ? crateMesh : barrelMesh;
    const idx = mesh.count++;
    m4.compose(new T.Vector3(x, y, z), q.setFromEuler(new T.Euler(0, ry, 0)), sc.set(s, s, s));
    mesh.setMatrixAt(idx, m4);
    const col =
      kind === "crate"
        ? phys.box(x, z, 0.45 * s, 0.45 * s, ry, y - 0.1, y + 0.9 * s, "crate")
        : phys.cyl(x, z, 0.38 * s, y - 0.1, y + 1.0 * s, "barrel");
    breakables.push({ kind, x, y, z, col, alive: true, idx });
  };
  crateSpots.forEach((s, i) => {
    const ry = R() * 3;
    addBreak(i % 2 ? "barrel" : "crate", s.x, s.y, s.z, ry);
    if (i % 3 === 0) addBreak("crate", s.x + 1.0, s.y, s.z + 0.2, ry + 0.5);
    if (i % 3 === 1) addBreak("barrel", s.x - 0.9, s.y, s.z + 0.3, 0);
  });
  scene.add(crateMesh, barrelMesh);
  disposables.push(crateGeo, barrelGeo);

  /* ---------------- aether shards (full heal) on remote islands ---------------- */
  const shardGeo = new T.OctahedronGeometry(0.42, 0).scale(1, 1.6, 1);
  const shardMat = new T.MeshBasicMaterial({ color: 0x7dffd8 });
  const shards: Shard[] = [];
  for (const [x, y, z] of [[FALL_KEEP.x, FALL_KEEP.y + 15.6 * FALL_KEEP.s + 1.4, FALL_KEEP.z - 2.5], [keep.x + 4, keep.y + 1.4, keep.z + 8], [s2.x, s2.y + 1.3, s2.z]] as const) {
    const mesh = new T.Mesh(shardGeo, shardMat);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    shards.push({ x, y, z, mesh, taken: 0 });
  }
  disposables.push(shardGeo, shardMat);

  /* ---------------- build + per-frame ---------------- */
  [scTree, scRock, scBush, scGrass, scFlower, scLog].forEach((s) => s.build());
  const scatters = [scTree, scRock, scBush, scGrass, scFlower, scLog];
  let lodT = 0;
  const hideM = new T.Matrix4().makeScale(0, 0, 0);
  const baseDist = scatters.map((s) => ({ hi: s.o.hiDist, far: s.o.farDist }));
  return {
    water,
    dock,
    spots,
    setDetail(density: number, distance: number) {
      scatters.forEach((s, i) => {
        s.o.hiDist = baseDist[i].hi * distance;
        s.o.farDist = baseDist[i].far * distance;
      });
      scGrass.setDensity(density);
      scFlower.setDensity(density);
      lodT = 0;
    },
    phys,
    scatters,
    castles,
    pads,
    breakables,
    shards,
    breakAt(i: number) {
      const b = breakables[i];
      if (!b.alive) return;
      b.alive = false;
      b.col.on = false;
      const mesh = b.kind === "crate" ? crateMesh : barrelMesh;
      mesh.setMatrixAt(b.idx, hideM);
      mesh.instanceMatrix.needsUpdate = true;
    },
    update(dt, t, px, py, pz) {
      windTime.value = t;
      flames.forEach((f, i) => f.scale.set(1 + 0.1 * sin(t * 13 + i), 1 + 0.22 * sin(t * 9 + i * 2), 1 + 0.1 * cos(t * 11 + i)));
      lodT -= dt;
      if (lodT <= 0) {
        lodT = 0.2;
        scatters.forEach((s) => s.update(px, pz));
        shores.cull(px, pz, scatters[0].o.hiDist / baseDist[0].hi);
      }
      for (const c of castles) if (hypot(px - c.bounds.x, pz - c.bounds.z) < c.bounds.r + 12) c.update(dt, px, py, pz);
      falls.update(t);
      castleDetail(px, pz);
      const pulse = 1 + 0.08 * sin(t * 4);
      for (const p of pads) {
        p.cool -= dt;
        p.ring.scale.setScalar(pulse);
        p.ring.position.y = 0.45 + 0.1 * sin(t * 3);
      }
      for (const s of shards) {
        s.mesh.visible = s.taken <= 0;
        s.taken -= dt;
        s.mesh.rotation.y = t * 2;
        s.mesh.position.y = s.y + 0.2 * sin(t * 2.4 + s.x);
      }
    },
    dispose() {
      scatters.forEach((s) => s.dispose());
      disposables.forEach((d) => d.dispose());
    },
  };
}

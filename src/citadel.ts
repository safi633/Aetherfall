/**
 * The Ivory Citadel: the supplied castle model (shape and colours unchanged) on
 * the southern headland. Its solid walls are derived from the model itself; the
 * gate passage is opened and fitted with automatic doors, and two furnished
 * halls with stairs stand in the courtyard.
 */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import data from "./assets/citadel.json";
import { loadModel } from "./glb";
import { Door, castleMaterials } from "./castle";
import type { Physics } from "./physics";
import { CITADEL } from "./isle";

const GRID = 40,
  FLOOR = 0.063; // courtyard floor, as a fraction of the model's height

export function createCitadel(scene: T.Scene, phys: Physics) {
  const { geometry, material } = loadModel(data);
  const S = CITADEL.scale,
    y0 = CITADEL.y;
  const ext = [0, 1, 2].map((c) => data.max[c] - data.min[c]);
  const floorM = data.min[1] + FLOOR * ext[1];
  const p = geometry.attributes.position;
  const nx = (v: number) => (p.getX(v) - data.min[0]) / ext[0],
    ny = (v: number) => (p.getY(v) - data.min[1]) / ext[1],
    nz = (v: number) => (p.getZ(v) - data.min[2]) / ext[2];
  const corridor = (u: number, w: number) => u > 0.68 && w > 0.478 && w < 0.572;

  // open the gate arch and sample solid heights from the model
  const src = geometry.index!.array,
    keep: number[] = [],
    H = new Float32Array(GRID * GRID);
  for (let t = 0; t < src.length; t += 3) {
    const v = [src[t], src[t + 1], src[t + 2]];
    const u = (nx(v[0]) + nx(v[1]) + nx(v[2])) / 3,
      h = (ny(v[0]) + ny(v[1]) + ny(v[2])) / 3,
      w = (nz(v[0]) + nz(v[1]) + nz(v[2])) / 3;
    const open = corridor(u, w) && h > FLOOR + 0.008 && h < FLOOR + 0.1;
    if (open) continue;
    keep.push(...v);
    for (let a = 0; a <= 3; a++)
      for (let b = 0; b <= 3 - a; b++) {
        const l = [a / 3, b / 3, 1 - (a + b) / 3];
        const at = (f: (i: number) => number) => l[0] * f(v[0]) + l[1] * f(v[1]) + l[2] * f(v[2]);
        const i = Math.min(GRID - 1, (at(nx) * GRID) | 0),
          k = Math.min(GRID - 1, (at(nz) * GRID) | 0);
        H[k * GRID + i] = Math.max(H[k * GRID + i], at(ny));
      }
  }
  geometry.setIndex(keep);
  geometry.computeBoundingSphere();
  const mesh = new T.Mesh(geometry, material);
  mesh.rotation.y = Math.PI / 2; // gate faces north, towards the old world
  mesh.scale.setScalar(S);
  mesh.position.set(CITADEL.x, y0 - floorM * S - 0.03, CITADEL.z);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  // model (x,z) -> world
  const WX = (mz: number) => CITADEL.x + mz * S,
    WZ = (mx: number) => CITADEL.z - mx * S;
  const halls = [
    { x0: -15, x1: -7, z0: 137, z1: 147, door: 1 },
    { x0: 6, x1: 14, z0: 134.5, z1: 141.5, door: -1 },
  ];

  /* ---- collision from the height grid (runs merged along each row) ---- */
  const cu = ext[0] / GRID,
    cw = ext[2] / GRID;
  const solid = (i: number, k: number) => {
    const h = H[k * GRID + i];
    const u = (i + 0.5) / GRID,
      w = (k + 0.5) / GRID;
    if (corridor(u, w)) return 0;
    const x = WX(data.min[2] + w * ext[2]),
      z = WZ(data.min[0] + u * ext[0]);
    if (halls.some((r) => x > r.x0 - 1.5 && x < r.x1 + 1.5 && z > r.z0 - 1.5 && z < r.z1 + 1.5)) return 0;
    return h > FLOOR + 0.05 ? Math.round((h - FLOOR) * ext[1] * S) : 0;
  };
  for (let k = 0; k < GRID; k++)
    for (let i = 0; i < GRID; ) {
      const h = solid(i, k);
      let j = i + 1;
      while (j < GRID && Math.abs(solid(j, k) - h) <= 1) j++;
      if (h > 1) {
        const za = WZ(data.min[0] + i * cu),
          zb = WZ(data.min[0] + j * cu);
        phys.box(WX(data.min[2] + (k + 0.5) * cw), (za + zb) / 2, (cw * S) / 2, Math.abs(za - zb) / 2, 0, y0 - 2, y0 + h);
      }
      i = j;
    }

  /* ---- gate, halls, stairs ---- */
  const mats = castleMaterials();
  const parts: Record<"stone" | "wood" | "glow", T.BufferGeometry[]> = { stone: [], wood: [], glow: [] };
  const lights: T.Vector3[] = [];
  const doors: Door[] = [];
  const box = (x0: number, x1: number, a: number, b: number, z0: number, z1: number, color: number, m: "stone" | "wood" | "glow" = "stone", col = true) => {
    const g = new T.BoxGeometry(x1 - x0, b - a, z1 - z0).translate((x0 + x1) / 2, (a + b) / 2, (z0 + z1) / 2);
    const c = new T.Color(color),
      n = g.attributes.position.count,
      arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new T.BufferAttribute(arr, 3));
    parts[m].push(g);
    if (col) phys.box((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, 0, a, b);
  };
  const leaf = (w: number, h: number, x: number, z: number, alongX: boolean, side: number) => {
    const g = new T.Group();
    g.position.set(x, y0, z);
    const m = new T.Mesh(new T.BoxGeometry(alongX ? w : 0.18, h, alongX ? 0.18 : w), mats.door);
    m.position.set(alongX ? side * w * 0.5 : 0, h / 2, alongX ? 0 : side * w * 0.5);
    m.castShadow = true;
    g.add(m);
    scene.add(g);
    return g;
  };
  // main gate
  const gx = WX(data.min[2] + 0.525 * ext[2]),
    gz = WZ(data.min[0] + 0.84 * ext[0]);
  const l = leaf(2.3, 4.4, gx - 2.3, gz, true, 1),
    r = leaf(2.3, 4.4, gx + 2.3, gz, true, -1);
  doors.push(new Door(gx, y0, gz, "Citadel Gate", phys.box(gx, gz, 2.4, 0.25, 0, y0, y0 + 4.4), (o) => { l.rotation.y = o * 1.6; r.rotation.y = -o * 1.6; }));
  lights.push(new T.Vector3(gx - 2.8, y0 + 3.2, gz - 0.8), new T.Vector3(gx + 2.8, y0 + 3.2, gz - 0.8));

  halls.forEach((h, n) => {
    const tall = n === 0 ? 7.4 : 4;
    const { x0, x1, z0, z1 } = h;
    const zm = (z0 + z1) / 2;
    const dx = h.door > 0 ? x1 : x0;
    box(x0 - 0.3, x1 + 0.3, y0 - 0.2, y0 + 0.02, z0 - 0.3, z1 + 0.3, 0x8d8272, "stone", false);
    box(x0 - 0.2, x1 + 0.2, y0, y0 + tall, z0 - 0.2, z0 + 0.2, 0xd8ccb2);
    box(x0 - 0.2, x1 + 0.2, y0, y0 + tall, z1 - 0.2, z1 + 0.2, 0xd8ccb2);
    const far = h.door > 0 ? x0 : x1;
    box(far - 0.2, far + 0.2, y0, y0 + tall, z0, z1, 0xd8ccb2);
    box(dx - 0.2, dx + 0.2, y0, y0 + tall, z0, zm - 1.1, 0xd8ccb2);
    box(dx - 0.2, dx + 0.2, y0, y0 + tall, zm + 1.1, z1, 0xd8ccb2);
    box(dx - 0.2, dx + 0.2, y0 + 3, y0 + tall, zm - 1.1, zm + 1.1, 0xd8ccb2);
    const d = leaf(2.2, 3, dx, zm - 1.1, false, 1);
    doors.push(new Door(dx, y0, zm, n ? "Armoury" : "Great Hall", phys.box(dx, zm, 0.2, 1.1, 0, y0, y0 + 3), (o) => (d.rotation.y = -h.door * o * 1.65)));
    for (const z of [z0 + 1.6, z1 - 1.6]) {
      box(dx + h.door * 0.21, dx + h.door * 0.26, y0 + 1.5, y0 + 2.8, z - 0.45, z + 0.45, 0xffb45a, "glow", false);
      lights.push(new T.Vector3(dx + h.door * 0.6, y0 + 2.2, z));
    }
    lights.push(new T.Vector3(dx + h.door * 0.6, y0 + 3.5, zm));
    for (let m = x0; m < x1; m += 1.6) for (const z of [z0, z1]) box(m, m + 0.8, y0 + tall, y0 + tall + 0.7, z - 0.2, z + 0.2, 0xc9bda2);
    box((x0 + x1) / 2 - 1.2, (x0 + x1) / 2 + 1.2, y0, y0 + 0.9, z0 + 1.2, z0 + 2.2, 0x8d5f38, "wood");
    if (n === 0) {
      // ten steps up the far wall, then an upper floor with a gallery
      for (let i = 0; i < 10; i++) box(x0 + 0.2, x0 + 2, y0, y0 + (i + 1) * 0.36, z1 - 2 - i * 0.6, z1 - 1.4 - i * 0.6, 0xb9ad94);
      box(x0 + 2, x1 - 0.2, y0 + 3.35, y0 + 3.6, z0 + 0.2, z1 - 0.2, 0x9a754a, "wood");
      box(x0 + 0.2, x0 + 2, y0 + 3.35, y0 + 3.6, z0 + 0.2, z1 - 7.4, 0x9a754a, "wood");
      box(x0 + 3, x0 + 4.4, y0 + 3.6, y0 + 4.3, z0 + 0.6, z0 + 1.6, 0x8d5f38, "wood");
    }
  });
  /* ---- windows on the outer walls, warm at night ---- */
  for (const sx of [-1, 1])
    for (const mx of [-0.3, -0.16, -0.02, 0.12, 0.26]) lights.push(new T.Vector3(WX(sx * 0.452), y0 + 3.4, WZ(mx)));
  for (const mz of [-0.28, -0.14, 0.18, 0.32]) lights.push(new T.Vector3(WX(mz), y0 + 3.4, WZ(0.385)), new T.Vector3(WX(mz), y0 + 3.4, WZ(-0.425)));
  for (const [mx, mz, h] of [[-0.26, 0.31, 22], [-0.26, 0.31, 29], [-0.33, -0.27, 14], [-0.1, -0.37, 16]]) lights.push(new T.Vector3(WX(mz + 0.06), y0 + h, WZ(mx)), new T.Vector3(WX(mz - 0.06), y0 + h, WZ(mx)));

  /* ---- biome props: lamp-lined road, hedges, red banners ---- */
  for (let z = 104; z < gz - 4; z += 7)
    for (const sx of [-4.2, 4.2]) {
      box(sx - 0.1, sx + 0.1, y0 - 3, y0 + 2.6, z - 0.1, z + 0.1, 0x3a3340, "wood", false);
      phys.cyl(sx, z, 0.15, y0 - 3, y0 + 2.6);
      box(sx - 0.22, sx + 0.22, y0 + 2.6, y0 + 3.05, z - 0.22, z + 0.22, 0xffb45a, "glow", false);
      lights.push(new T.Vector3(sx, y0 + 2.85, z));
    }
  for (let z = 122; z < 170; z += 3.2) for (const sx of [-31, 31]) box(sx - 0.7, sx + 0.7, y0 - 0.2, y0 + 1.1, z - 1.3, z + 1.3, 0x49702f);
  for (const sx of [-7, 7]) {
    box(sx - 0.09, sx + 0.09, y0, y0 + 6, gz - 3.1, gz - 2.9, 0x3a3340, "wood");
    box(sx - 0.8, sx + 0.8, y0 + 3.4, y0 + 5.8, gz - 3.14, gz - 3.1, 0x8f1f2c, "wood", false);
  }

  (["stone", "wood", "glow"] as const).forEach((k) => {
    const g = mergeGeometries(parts[k])!;
    const m = new T.Mesh(g, mats[k]);
    m.castShadow = k !== "glow";
    m.receiveShadow = true;
    scene.add(m);
    parts[k].forEach((q) => q.dispose());
  });

  return {
    mesh,
    doors,
    lights,
    gate: { x: gx, z: gz },
    update(dt: number, px: number, py: number, pz: number) {
      if (Math.hypot(px - CITADEL.x, pz - CITADEL.z) < 60) doors.forEach((d) => d.update(dt, px, py, pz));
    },
  };
}

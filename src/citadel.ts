/**
 * The Ivory Citadel: the supplied castle model (shape and colours unchanged) on
 * the southern headland. Its solid walls are derived from the model itself; the
 * gate passage is opened and fitted with automatic doors.
 */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import data from "./assets/citadel.json";
import { loadModel } from "./glb";
import { Door, castleMaterials } from "./castle";
import type { Physics } from "./physics";
import { CITADEL } from "./isle";

const GRID = 96,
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
  /* ---- collision from the height grid (runs merged along each row) ---- */
  const cu = ext[0] / GRID,
    cw = ext[2] / GRID;
  const solid = (i: number, k: number) => {
    const h = H[k * GRID + i];
    const u = (i + 0.5) / GRID,
      w = (k + 0.5) / GRID;
    if (corridor(u, w)) return 0;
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

  /* ---- gate ---- */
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
  // main gate
  const gx = WX(data.min[2] + 0.525 * ext[2]),
    gz = WZ(data.min[0] + 0.84 * ext[0]);
  lights.push(new T.Vector3(gx - 2.8, y0 + 3.2, gz - 0.8), new T.Vector3(gx + 2.8, y0 + 3.2, gz - 0.8));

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

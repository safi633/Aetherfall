import { riverDist } from "./world";
/** Instanced beach and headland scenery on the land added around the original square. */
import * as T from "three";
import { BatchSet, type Source } from "./render/instbatch";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Physics } from "./physics";
import { height } from "./world";
import { CITADEL, EDGE, SEA, shoreR } from "./isle";

const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

export function createShores(scene: T.Scene, phys: Physics) {
  const R = rng(9001);
  const paint = (g: T.BufferGeometry, hex: number) => {
    const c = new T.Color(hex),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new T.BufferAttribute(a, 3));
    g.deleteAttribute("uv");
    return g.index ? g.toNonIndexed() : g;
  };
  const palm = () => {
    const parts: T.BufferGeometry[] = [];
    let x = 0;
    for (let i = 0; i < 5; i++) {
      parts.push(paint(new T.CylinderGeometry(0.17 - i * 0.015, 0.21 - i * 0.015, 1.1, 7).rotateZ(-i * 0.05).translate(x, 0.55 + i * 1.05, 0), i % 2 ? 0x8a6a42 : 0x7a5a36));
      x += i * 0.055;
    }
    for (let k = 0; k < 7; k++) {
      const leaf = new T.ConeGeometry(0.62, 2.9, 4, 3).scale(1.5, 1, 0.22).translate(0, 1.45, 0);
      const p = leaf.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + (p.getY(i) / 2.9) ** 2 * 1.2);
      leaf.rotateX(1.25).rotateY((k / 7) * Math.PI * 2).translate(x, 5.35, 0);
      parts.push(paint(leaf, k % 2 ? 0x3f8f3a : 0x57a843));
    }
    for (let k = 0; k < 3; k++) parts.push(paint(new T.IcosahedronGeometry(0.17, 0).translate(x + Math.cos(k * 2) * 0.22, 5.15, Math.sin(k * 2) * 0.22), 0x5b3d22));
    return mergeGeometries(parts)!;
  };
  const tuft = () => {
    const parts: T.BufferGeometry[] = [];
    for (let k = 0; k < 6; k++) parts.push(paint(new T.ConeGeometry(0.05, 0.6, 3).translate(0, 0.3, 0).rotateZ((k - 2.5) * 0.22).rotateY(k * 1.1), 0x8ea84e));
    return mergeGeometries(parts)!;
  };
  const geos = {
    palm: palm(),
    rock: paint(new T.DodecahedronGeometry(1, 0), 0x8b8478),
    log: paint(new T.CylinderGeometry(0.16, 0.2, 2.4, 7).rotateZ(Math.PI / 2), 0x9a8468),
    shell: paint(new T.ConeGeometry(0.11, 0.09, 7).translate(0, 0.04, 0), 0xf6d9c4),
    tuft: tuft(),
  };
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: T.DoubleSide, flatShading: true });
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    e = new T.Euler(),
    sv = new T.Vector3(),
    pv = new T.Vector3();
  const sectors: { src: Source; x: number; z: number; far: number }[] = [];
  const batches = new BatchSet();
  const place = (kind: keyof typeof geos, count: number, far: number, lo: number, hi: number, scale: [number, number], collide: number) => {
    const buckets: T.Matrix4[][] = Array.from({ length: 12 }, () => []);
    let n = 0;
    for (let tries = 0; tries < count * 12 && n < count; tries++) {
      const a = R() * Math.PI * 2;
      const shore = shoreR(Math.cos(a), Math.sin(a));
      const r = shore - lo - R() * (hi - lo);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (Math.max(Math.abs(x), Math.abs(z)) < EDGE + 2) continue;
      if (Math.hypot(x - CITADEL.x, z - CITADEL.z) < CITADEL.r + 4 || (Math.abs(x) < 4 && z > 0 && z < CITADEL.z)) continue;
      const y = height(x, z);
      if (y < SEA - 0.2) continue;
      if (riverDist(x, z) < 8) continue; // the lava river runs to the sea here
      const s = scale[0] + R() * (scale[1] - scale[0]);
      e.set(kind === "rock" ? R() : 0, R() * 6.28, kind === "rock" ? R() : 0);
      m.compose(pv.set(x, y - (kind === "rock" ? s * 0.3 : 0.05), z), q.setFromEuler(e), sv.set(s, kind === "rock" ? s * 0.7 : s, s));
      buckets[Math.floor((a / (Math.PI * 2)) * 12) % 12].push(m.clone());
      if (collide) phys.cyl(x, z, collide * s, y - 1, y + (kind === "palm" ? 5 * s : s * 0.55));
      n++;
    }
    const meshes: T.InstancedMesh[] = [];
    for (const list of buckets) {
      if (!list.length) continue;
      const mesh = new T.InstancedMesh(geos[kind], mat, list.length);
      list.forEach((mm, i) => mesh.setMatrixAt(i, mm));
      mesh.computeBoundingSphere();
      mesh.castShadow = kind === "palm" || kind === "rock";
      mesh.receiveShadow = true;
      scene.add(mesh);
      meshes.push(mesh);
    }
    batches.add(meshes, kind === "palm" || kind === "rock").forEach((src) => {
      const c = src.m.boundingSphere!.center;
      sectors.push({ src, x: c.x, z: c.z, far });
    });
  };
  place("palm", 150, 210, 9, 34, [0.8, 1.35], 0.2);
  place("rock", 190, 190, -4, 60, [0.45, 1.7], 0.75);
  place("log", 60, 90, 3, 17, [0.7, 1.3], 0);
  place("shell", 360, 40, 2, 17, [0.7, 1.6], 0);
  place("tuft", 1800, 80, 18, 70, [0.7, 1.4], 0);
  return {
    /** Distance culling; `k` shortens the range on low quality. */
    cull(x: number, z: number, k: number) {
      for (let i = 0; i < sectors.length; i++) {
        const s = sectors[i];
        s.src.on = Math.hypot(x - s.x, z - s.z) < s.far * k + 40;
      }
    },
    batches,
    dispose() {
      batches.dispose();
      Object.values(geos).forEach((g) => g.dispose());
      mat.dispose();
    },
  };
}

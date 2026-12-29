/**
 * Chunk loading and unloading for scenery.
 *
 * A "chunk" is one scenery mesh covering one grid cell. Far chunks are hidden from every camera and their
 * GPU buffers are freed; three.js uploads them again when they are next drawn. Placement data stays in
 * memory, so loading is only an upload and collisions, saves and the map never depend on it.
 */
import * as T from "three";

export const STREAM = { load: 200, unload: 230, ahead: 24, loadsPerFrame: 6, unloadsPerFrame: 12, jump: 25 };

type Cell = { m: T.Mesh; x: number; z: number; r: number; on: boolean; own: boolean };

/** `roots`: direct scene children that may stream. `scene` is only read to find shared geometry. */
export function createStream(scene: T.Scene, roots: T.Object3D[]) {
  const uses = new Map<T.BufferGeometry, number>();
  scene.traverse((o) => {
    const g = (o as T.Mesh).geometry;
    if (g) uses.set(g, (uses.get(g) ?? 0) + 1);
  });
  // vertex data used by several geometries: the terrain tiles, which must always stay loaded
  const owners = new Map<unknown, number>();
  uses.forEach((_, g) => g.attributes.position && owners.set(g.attributes.position, (owners.get(g.attributes.position) ?? 0) + 1));
  const cells: Cell[] = [];
  for (const o of roots) {
    const m = o as T.Mesh;
    if (!m.isMesh || (m as T.SkinnedMesh).isSkinnedMesh || m.userData.dynamic) continue;
    const mat = m.material as T.Material;
    if ((owners.get(m.geometry.attributes.position) ?? 0) > 1) continue; // terrain
    // glows, flames, water and light shafts stay: they are tiny and visible from very far at night
    if (mat instanceof T.MeshBasicMaterial || mat instanceof T.ShaderMaterial || mat.transparent) continue;
    const inst = (m as T.InstancedMesh).isInstancedMesh ? (m as T.InstancedMesh) : null;
    if (inst) inst.computeBoundingSphere();
    else if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    m.updateWorldMatrix(true, false);
    const s = (inst ? inst.boundingSphere! : m.geometry.boundingSphere!).clone().applyMatrix4(m.matrixWorld);
    if (s.radius > 55) continue; // spread across the map (crates): always loaded
    // shared geometry must not be freed: other chunks are still using it
    cells.push({ m, x: s.center.x, z: s.center.z, r: s.radius, on: true, own: !inst && uses.get(m.geometry) === 1 });
  }
  const gap = (c: Cell, x: number, z: number) => Math.max(0, Math.hypot(c.x - x, c.z - z) - c.r);
  const free = (c: Cell) => {
    (c.m as T.InstancedMesh).isInstancedMesh && (c.m as T.InstancedMesh).dispose(); // instance buffers
    if (c.own) c.m.geometry.dispose();
  };
  const set = (c: Cell, on: boolean) => {
    c.on = on;
    if (on) c.m.layers.enable(0);
    else {
      c.m.layers.disableAll();
      free(c);
    }
  };
  let px = 1e9,
    pz = 1e9,
    vx = 0,
    vz = 0,
    loads = 0,
    unloads = 0;
  const wanted: { c: Cell; d: number }[] = [];

  return {
    /** Call once per drawn frame with the camera position. */
    update(dt: number, x: number, z: number) {
      const jumped = Math.hypot(x - px, z - pz) > STREAM.jump;
      if (jumped || dt <= 0) vx = vz = 0;
      else {
        const k = Math.min(1, dt * 3);
        vx += ((x - px) / dt - vx) * k;
        vz += ((z - pz) / dt - vz) * k;
      }
      px = x;
      pz = z;
      // centre the loading circle ahead of the movement
      const v = Math.hypot(vx, vz),
        lead = v > 0.5 ? Math.min(STREAM.ahead, v * 2) / v : 0,
        ax = x + vx * lead,
        az = z + vz * lead;
      let budget = jumped ? 1e9 : STREAM.unloadsPerFrame;
      wanted.length = 0;
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        // never unload what is near the camera itself, however far ahead the circle has moved
        const d = Math.min(gap(c, ax, az), gap(c, x, z));
        if (c.on) {
          if (d > STREAM.unload && budget > 0) {
            set(c, false);
            budget--;
            unloads++;
          }
        } else if (d < STREAM.load) wanted.push({ c, d });
      }
      if (!wanted.length) return;
      if (!jumped) wanted.sort((a, b) => a.d - b.d);
      const n = jumped ? wanted.length : Math.min(wanted.length, STREAM.loadsPerFrame);
      for (let i = 0; i < n; i++) set(wanted[i].c, true);
      loads += n;
    },
    /** For the map capture: everything loaded at once. Follow with `release`. */
    loadAll() {
      cells.forEach((c) => c.on || set(c, true));
    },
    /** Frees buffers that only a one-off pass needed (hidden source meshes of the draw batches). */
    release() {
      cells.forEach((c) => !c.m.visible && free(c));
      px = pz = 1e9; // next update re-evaluates everything at once
    },
    stats: () => ({ chunks: cells.length, loaded: cells.filter((c) => c.on).length, loads, unloads }),
  };
}

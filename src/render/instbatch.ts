/**
 * One draw per model for scenery that is instanced in chunks. The chunk meshes stay as the data (and are
 * what the water, pool and map passes draw); for the main and shadow passes the chunks in view are copied
 * into one buffer, rewritten only when that set changes. Same instances and triangles, far fewer draws.
 */
import * as T from "three";

export type Source = { m: T.InstancedMesh; on: boolean; d: number };

export class InstanceBatch {
  private mesh: T.InstancedMesh;
  private capacity = 0;
  private total: number;
  private color: boolean;
  private pick: Source[] = [];
  private sig = -1;
  private n = 0;
  private splitMode = false;
  /** `cast`: the shadow-only copy, for the chunks inside the light's box; the camera never draws it. */
  constructor(private src: Source[], readonly cast: boolean) {
    this.total = src.reduce((a, s) => a + s.m.count, 0);
    this.color = src.some((s) => !!s.m.instanceColor);
    this.mesh = this.make(Math.min(this.total, 64), src[0].m.parent!);
  }
  /** The draw buffer only holds what is in view, so it follows that size instead of the whole world's. */
  private make(capacity: number, parent: T.Object3D) {
    const first = this.src[0].m;
    const mesh = new T.InstancedMesh(first.geometry, first.material, capacity);
    this.capacity = capacity;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    if (this.color) mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3).setUsage(T.DynamicDrawUsage);
    mesh.frustumCulled = false; // gather() does the culling, chunk by chunk
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = !this.cast;
    mesh.userData.tiny = first.userData.tiny;
    mesh.count = 0;
    mesh.visible = false;
    if (this.cast) {
      mesh.castShadow = true;
      mesh.onBeforeShadow = () => void (mesh.count = this.n);
      mesh.onAfterShadow = () => void (mesh.count = 0);
    }
    parent.add(mesh);
    return mesh;
  }
  private fit(n: number) {
    if (n <= this.capacity && (this.capacity <= 256 || n > this.capacity * 0.35)) return;
    const old = this.mesh,
      parent = old.parent!;
    old.removeFromParent();
    old.dispose();
    this.mesh = this.make(Math.min(this.total, Math.max(64, Math.ceil((n * 1.3) / 64) * 64)), parent);
  }
  /** `view`: the camera's frustum, or the light's for a shadow copy (null = no shadow redraw this frame). */
  gather(view: T.Frustum | null, eye: T.Vector3) {
    if (!view) {
      this.mesh.visible = false;
      return;
    }
    const src = this.src,
      pick = this.pick;
    let n = 0,
      sig = 0,
      len = 0;
    for (let i = 0; i < src.length; i++) {
      const s = src[i];
      if (!s.on || !s.m.count || !view.intersectsSphere(s.m.boundingSphere!)) continue;
      pick[len++] = s;
      n += s.m.count;
      sig = (Math.imul(sig, 31) + (i + 1) * 4099 + s.m.count) | 0;
    }
    pick.length = len;
    const changed = sig !== this.sig || n !== this.n;
    if (changed) this.fit(n);
    const mesh = this.mesh;
    mesh.material = src[0].m.material; // follows the chunks (far trees swap to a dissolving material)
    if (changed) {
      this.sig = sig;
      this.n = n;
      this.fill(eye);
    }
    mesh.visible = n > 0 && !this.splitMode;
    if (!this.cast) mesh.count = n;
  }
  private fill(eye: T.Vector3) {
    const pick = this.pick;
    // nearest chunks first, so hidden pixels are rejected early (insertion sort: short, no garbage)
    for (let i = 0; i < pick.length; i++) pick[i].d = pick[i].m.boundingSphere!.center.distanceToSquared(eye);
    for (let i = 1; i < pick.length; i++) {
      const s = pick[i];
      let j = i - 1;
      for (; j >= 0 && pick[j].d > s.d; j--) pick[j + 1] = pick[j];
      pick[j + 1] = s;
    }
    const matrix = this.mesh.instanceMatrix,
      color = this.mesh.instanceColor;
    let off = 0;
    for (let i = 0; i < pick.length; i++) {
      const m = pick[i].m,
        count = m.count;
      (matrix.array as Float32Array).set((m.instanceMatrix.array as Float32Array).subarray(0, count * 16), off * 16);
      if (color) {
        if (m.instanceColor) (color.array as Float32Array).set((m.instanceColor.array as Float32Array).subarray(0, count * 3), off * 3);
        else (color.array as Float32Array).fill(1, off * 3, (off + count) * 3);
      }
      off += count;
    }
    for (const a of color ? [matrix, color] : [matrix]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, off * a.itemSize);
      a.needsUpdate = true;
    }
  }
  /** While on, the batch hides so the separate chunk meshes can be drawn instead. */
  split(on: boolean) {
    this.splitMode = on;
    this.mesh.visible = !on && this.n > 0;
  }
  dispose() {
    this.mesh.dispose();
    this.mesh.parent?.remove(this.mesh);
  }
}

/** A set of chunk meshes and the batches drawn in their place. */
export class BatchSet {
  private batches: InstanceBatch[] = [];
  private all: Source[] = [];
  /** `meshes` share one geometry and material; returns their sources, whose `on` flag the owner sets. */
  add(meshes: T.InstancedMesh[], shadow: boolean) {
    const src = meshes.map((m) => {
      m.visible = false;
      if (!m.boundingSphere) m.computeBoundingSphere();
      return { m, on: true, d: 0 }; // shown until the owner culls, like a new mesh
    });
    if (!src.length) return src;
    this.all.push(...src);
    this.batches.push(new InstanceBatch(src, false));
    if (shadow) this.batches.push(new InstanceBatch(src, true));
    return src;
  }
  gather(view: T.Frustum, light: T.Frustum | null, eye: T.Vector3) {
    for (let i = 0; i < this.batches.length; i++) this.batches[i].gather(this.batches[i].cast ? light : view, eye);
  }
  split(on: boolean) {
    for (let i = 0; i < this.all.length; i++) this.all[i].m.visible = on && this.all[i].on;
    for (let i = 0; i < this.batches.length; i++) this.batches[i].split(on);
  }
  dispose() {
    this.batches.forEach((b) => b.dispose());
  }
}

/** Hides what an off-screen water pass cannot show, without allocating per frame. */
import * as T from "three";

const sphere = new T.Sphere();
const hidden: T.Object3D[] = [];
let count = 0;

function walk(o: T.Object3D, keep: (s: T.Sphere, m: T.Mesh) => boolean) {
  if (!o.visible) return;
  const m = o as T.Mesh;
  if (m.isMesh && m.frustumCulled) {
    const own = (m as T.InstancedMesh).isInstancedMesh || (m as T.SkinnedMesh).isSkinnedMesh ? (m as T.InstancedMesh) : null;
    if (own && !own.boundingSphere) own.computeBoundingSphere();
    if (!own && !m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    sphere.copy((own ? own.boundingSphere : m.geometry.boundingSphere)!).applyMatrix4(m.matrixWorld);
    if (!keep(sphere, m)) {
      m.visible = false;
      hidden[count++] = m;
      return;
    }
  }
  const c = o.children;
  for (let i = 0; i < c.length; i++) walk(c[i], keep);
}
export function cullPass(scene: T.Scene, keep: (s: T.Sphere, m: T.Mesh) => boolean) {
  count = 0;
  walk(scene, keep);
}
export function restorePass() {
  for (let i = 0; i < count; i++) hidden[i].visible = true;
}

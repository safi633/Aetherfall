/**
 * Turns an articulated rig into a skeleton with skinned meshes. Every vertex stays
 * exactly where it was in the rest pose, so the look and proportions do not change.
 * One skinned mesh per material replaces a mesh per joint (far fewer draw calls).
 */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Rig } from "./models";

export function skinRig(rig: Rig, keepCape: boolean) {
  const swap = new Map<T.Object3D, T.Bone>();
  const toBone = (o: T.Object3D): T.Bone => {
    let b = swap.get(o);
    if (b) return b;
    b = new T.Bone();
    b.position.copy(o.position);
    b.quaternion.copy(o.quaternion);
    b.scale.copy(o.scale);
    const parent = o.parent!;
    for (const c of [...o.children]) b.add(c);
    parent.add(b);
    parent.remove(o);
    swap.set(o, b);
    return b;
  };
  const g = (o: T.Group) => toBone(o) as unknown as T.Group;
  rig.hips = g(rig.hips);
  rig.torso = g(rig.torso);
  rig.head = g(rig.head);
  if (!keepCape) rig.cape = g(rig.cape);
  for (const l of rig.legs) (l.hip = g(l.hip)), (l.knee = g(l.knee));
  for (const a of rig.arms) (a.sh = g(a.sh)), (a.el = g(a.el));
  rig.weapon = g(rig.weapon);
  if (rig.shield) rig.shield = g(rig.shield);
  if (rig.skirt) rig.skirt = rig.skirt.map(g);

  const body = rig.body;
  body.updateMatrixWorld(true);
  const toBody = body.matrixWorld.clone().invert();
  const bones = [...swap.values()];
  const soft = new Set<T.Object3D>([...rig.legs.map((l) => l.knee), ...rig.arms.map((a) => a.el)]);
  const byMat = new Map<T.Material, T.BufferGeometry[]>();
  const gone: T.Mesh[] = [];
  const m = new T.Matrix4(), v = new T.Vector3(), o0 = new T.Vector3();
  body.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    let p: T.Object3D | null = o.parent;
    while (p && !(p as T.Bone).isBone) {
      if (keepCape && p === rig.cape) return;
      p = p.parent;
    }
    if (!p) return;
    if (keepCape && p === rig.torso && o.parent === rig.cape) return;
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const n of Object.keys(src.attributes)) if (!["position", "normal", "color"].includes(n)) src.deleteAttribute(n);
    src.applyMatrix4(m.multiplyMatrices(toBody, o.matrixWorld));
    const n = src.attributes.position.count,
      idx = new Uint16Array(n * 4),
      wt = new Float32Array(n * 4),
      bi = bones.indexOf(p as T.Bone),
      pi = bones.indexOf(p.parent as T.Bone);
    o0.setFromMatrixPosition(m.multiplyMatrices(toBody, p.matrixWorld));
    for (let i = 0; i < n; i++) {
      // a little give around elbows and knees; everything else is rigid armour
      let w = 1;
      if (soft.has(p) && pi >= 0) w = Math.min(1, 0.5 + v.fromBufferAttribute(src.attributes.position as T.BufferAttribute, i).distanceTo(o0) / 0.16);
      idx[i * 4] = bi;
      wt[i * 4] = w;
      idx[i * 4 + 1] = Math.max(0, pi);
      wt[i * 4 + 1] = 1 - w;
    }
    const emblem = new Float32Array(n);
    if (p === rig.shield) emblem.fill(1);
    src.setAttribute("aEmblem", new T.BufferAttribute(emblem, 1));
    src.setAttribute("skinIndex", new T.BufferAttribute(idx, 4));
    src.setAttribute("skinWeight", new T.BufferAttribute(wt, 4));
    const mat = o.material as T.Material;
    (byMat.get(mat) ?? byMat.set(mat, []).get(mat)!).push(src);
    gone.push(o);
  });
  for (const o of gone) {
    o.removeFromParent();
  }
  const skeleton = new T.Skeleton(bones);
  const skins: T.SkinnedMesh[] = [];
  byMat.forEach((list, mat) => {
    const geo = mergeGeometries(list)!;
    list.forEach((q) => q.dispose());
    const mesh = new T.SkinnedMesh(geo, mat);
    mesh.name = "skin";
    mesh.castShadow = mesh.receiveShadow = true;
    // child of the hips (so hiding the hips hides the body), offset back to body space
    mesh.position.copy(rig.hips.position).negate();
    rig.hips.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(skeleton, mesh.matrixWorld);
    // generous fixed bounds: no per-frame recompute, and no popping when lying down
    mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 2.6);
    skins.push(mesh);
  });
  const dispose = rig.dispose;
  rig.dispose = () => {
    skeleton.dispose();
    dispose();
  };
  return rig;
}

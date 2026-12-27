import * as T from "three";
import { skinRig } from "./skin";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { cos, sin } from "./world";
export const geo = {
  box: new T.BoxGeometry(),
  ball: new T.DodecahedronGeometry(1),
  rock: new T.IcosahedronGeometry(1),
  cyl: new T.CylinderGeometry(1, 1, 1, 10),
  cone: new T.ConeGeometry(1, 1, 9),
  tip: new T.ConeGeometry(1, 1, 5),
  rim: new T.CylinderGeometry(1, 0.8, 1, 10),
};
export type Shape = keyof typeof geo;
export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const o = new T.Group();
  parent.add(o);
  o.position.set(x, y, z);
  return o;
}
const mats = new Map<number, T.MeshStandardMaterial>();
export function part(
  p: T.Object3D,
  s: Shape,
  c: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  rz = 0,
) {
  let mat = mats.get(c);
  if (!mat) {
    mat = new T.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.72 });
    mats.set(c, mat);
  }
  const o = new T.Mesh(geo[s], mat);
  o.position.set(x, y, z);
  o.scale.set(w, h, d);
  o.rotation.z = rz;
  o.castShadow = o.receiveShadow = true;
  p.add(o);
  return o;
}
/** Bake every static mesh below `root` into per-chunk InstancedMeshes (few draw calls). */
export function batch(root: T.Group, scene: T.Object3D, shadows = true, cell = 40) {
  root.updateMatrixWorld();
  const lists = new Map<string, T.Mesh[]>();
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      const e = o.matrixWorld.elements;
      const key = o.geometry.uuid + ":" + Math.floor(e[12] / cell) + ":" + Math.floor(e[14] / cell);
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key)!.push(o);
    }
  });
  const mat = new T.MeshLambertMaterial({ flatShading: true });
  lists.forEach((arr) => {
    const m = new T.InstancedMesh(arr[0].geometry, mat, arr.length);
    arr.forEach((o, i) => {
      m.setMatrixAt(i, o.matrixWorld);
      m.setColorAt(i, (o.material as T.MeshStandardMaterial).color);
    });
    m.castShadow = shadows;
    m.receiveShadow = true;
    scene.add(m);
  });
}

/* ------------------------------------------------------------------ */
/* Articulated knight rig (merged per-bone meshes: ~14 draw calls)     */
/* ------------------------------------------------------------------ */
type Spec = [Shape, number, number, number, number, number, number, number, number?, number?];
const _m = new T.Matrix4(),
  _q = new T.Quaternion(),
  _e = new T.Euler(),
  _p = new T.Vector3(),
  _s = new T.Vector3();
function bone(parent: T.Object3D, specs: Spec[], mat: T.Material, x = 0, y = 0, z = 0) {
  const gs = specs.map(([shape, color, px, py, pz, w, h, d, rz = 0, rx = 0]) => {
    const g0 = geo[shape];
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    g.deleteAttribute("uv");
    g.applyMatrix4(_m.compose(_p.set(px, py, pz), _q.setFromEuler(_e.set(rx, 0, rz)), _s.set(w, h, d)));
    const c = new T.Color(color),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      a[i * 3] = c.r;
      a[i * 3 + 1] = c.g;
      a[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new T.BufferAttribute(a, 3));
    return g;
  });
  const mesh = new T.Mesh(mergeGeometries(gs)!, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const gold = 0xf1ae39,
  steel = 0xb4c7de,
  light = 0xe5f4fc,
  dark = 0x273048,
  red = 0xb41427;

export type Rig = {
  body: T.Group;
  hips: T.Group;
  torso: T.Group;
  head: T.Group;
  cape: T.Group;
  legs: { hip: T.Group; knee: T.Group }[];
  arms: { sh: T.Group; el: T.Group }[];
  weapon: T.Group;
  base: T.Object3D;
  tip: T.Object3D;
  mat: T.MeshStandardMaterial;
  dispose: () => void;
  /** Extras carried by the reference heroes. */
  shield?: T.Group;
  skirt?: T.Group[];
  hero?: boolean;
};

export function knight(parent: T.Object3D, enemy = false, tint?: [number, number]): Rig {
  const mat = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.15 });
  const armor = tint?.[0] ?? (enemy ? 0x493953 : steel),
    trim = tint?.[1] ?? (enemy ? 0xff5030 : gold);
  const body = group(parent),
    hips = group(body, 0, 0.79, 0),
    torso = group(hips, 0, 0.11, 0);
  const legs: Rig["legs"] = [],
    arms: Rig["arms"] = [];
  for (const i of [-1, 1]) {
    const hip = group(hips, i * 0.146, 0);
    bone(hip, [["cyl", dark, 0, -0.21, 0, 0.127, 0.42, 0.126], ["rim", armor, 0, -0.17, 0, 0.145, 0.26, 0.145]], mat);
    const knee = group(hip, 0, -0.42);
    bone(knee, [
      ["ball", armor, 0, 0, -0.095, 0.143, 0.14, 0.085],
      ["cyl", dark, 0, -0.17, 0, 0.12, 0.34, 0.12],
      ["rim", armor, 0, -0.2, 0, 0.14, 0.3, 0.14],
      ["box", dark, 0, -0.28, -0.035, 0.25, 0.17, 0.34],
    ], mat);
    legs.push({ hip, knee });
    const sh = group(torso, i * 0.365, 1.34 - 0.9);
    sh.rotation.z = i * 0.22;
    bone(sh, [
      ["ball", armor, 0, -0.015, 0, 0.24, 0.22, 0.27],
      ["rim", trim, 0, -0.096, 0, 0.228, 0.047, 0.247],
      ["cyl", dark, 0, -0.17, 0, 0.105, 0.3, 0.11],
    ], mat);
    const el = group(sh, 0, -0.32);
    bone(el, [
      ["cyl", dark, 0, -0.14, 0, 0.1, 0.3, 0.105],
      ["rim", armor, 0, -0.16, 0, 0.131, 0.22, 0.145],
      ["ball", dark, 0, -0.29, 0, 0.12, 0.135, 0.13],
    ], mat);
    arms.push({ sh, el });
  }
  bone(torso, [
    ["rim", armor, 0, 1.08 - 0.9, 0, 0.37, 0.65, 0.25],
    ["cyl", 0x442633, 0, 0.865 - 0.9, 0, 0.335, 0.106, 0.24],
    ["rim", red, 0, 1.44 - 0.9, 0, 0.33, 0.13, 0.29],
  ], mat);
  bone(hips, [["cyl", 0x442633, 0, 0.06, 0, 0.3, 0.2, 0.22]], mat);
  const head = group(torso, 0, 1.715 - 0.9);
  const hs: Spec[] = [
    ["cyl", armor, 0, 0, 0, 0.249, 0.39, 0.249],
    ["ball", armor, 0, 0.15, 0, 0.255, 0.16, 0.255],
    ["cyl", dark, 0, 0.02, 0, 0.259, 0.078, 0.259],
    ["cyl", trim, 0, 0.085, 0, 0.262, 0.035, 0.262],
    ["box", trim, 0, 0.055, 0, 0.047, 0.38, 0.517],
    ["cyl", trim, 0, -0.166, 0, 0.256, 0.034, 0.256],
  ];
  if (enemy) for (const i of [-1, 1]) hs.push(["tip", trim, i * 0.235, 0.235, 0, 0.082, 0.36, 0.08, -i * 0.4]);
  else {
    hs.push(["ball", gold, 0, 0.3, 0, 0.084, 0.09, 0.084]);
    for (let i = 0; i < 9; i++) hs.push(["ball", red, 0, 0.387 + 0.086 * sin(i * 0.55), i * 0.048, 0.069, 0.104 - i * 0.006, 0.116]);
  }
  bone(head, hs, mat);
  const cape = group(torso, 0, 1.429 - 0.9, 0.215);
  cape.rotation.x = -0.21;
  const cs: Spec[] = [];
  for (let i = -4; i <= 4; i++) {
    const l = 0.975 - 0.012 * i * i;
    cs.push(["box", i % 2 ? 0xb61023 : 0xcc1628, i * 0.098, -l / 2, 0.02 * cos(i * 2), 0.121, l, 0.055, i * 0.05]);
    cs.push(["box", gold, i * 0.119, -l + 0.052, 0.049, 0.121, 0.025, 0.021]);
  }
  for (const i of [-1, 1]) {
    cs.push(["box", gold, i * 0.076, -0.344, 0.069, 0.036, 0.224, 0.02, i * 0.77]);
    cs.push(["box", gold, i * 0.076, -0.5, 0.069, 0.036, 0.224, 0.02, -i * 0.77]);
  }
  cs.push(["box", gold, 0, -0.426, 0.071, 0.033, 0.48, 0.022]);
  bone(cape, cs, mat);
  // sword: grip at the hand, blade along +Y
  const weapon = group(arms[1].el, 0, -0.27, 0);
  bone(weapon, [
    ["cyl", 0x552e22, 0, 0.045, 0, 0.04, 0.46, 0.04],
    ["ball", trim, 0, -0.2, 0, 0.074, 0.074, 0.074],
    ["box", trim, 0, 0.252, 0, 0.47, 0.074, 0.1],
    ["ball", trim, 0, 0.265, 0, 0.11, 0.105, 0.084],
    ["box", enemy ? 0xff7547 : light, 0, 0.795, 0, 0.132, 1.02, 0.052],
    ["box", armor, -0.033, 0.795, 0.028, 0.065, 1.02, 0.01],
    ["tip", light, 0, 1.39, 0, 0.089, 0.19, 0.042],
  ], mat);
  // round shield strapped to the left forearm (the player's knight only)
  let shield: T.Group | undefined;
  if (!enemy) {
    shield = group(arms[0].el, -0.12, -0.15, 0);
    const face = Math.PI / 2;
    const ss: Spec[] = [
      ["cyl", trim, 0, 0, -0.085, 0.34, 0.035, 0.34, 0, face],
      ["cyl", armor, 0, 0, -0.105, 0.295, 0.035, 0.295, 0, face],
      ["ball", trim, 0, 0, -0.13, 0.085, 0.085, 0.055],
      ["box", red, 0, 0, -0.127, 0.075, 0.46, 0.012],
      ["box", red, 0, 0, -0.127, 0.46, 0.075, 0.012],
      ["box", 0x442633, 0, 0, -0.045, 0.24, 0.05, 0.05],
    ];
    bone(shield, ss, mat);
  }
  const base = new T.Object3D(),
    tip = new T.Object3D();
  base.position.set(0, 0.32, 0);
  tip.position.set(0, 1.46, 0);
  weapon.add(base, tip);
  return skinRig({
    body, hips, torso, head, cape, legs, arms, weapon, base, tip, mat, shield, hero: !enemy,
    dispose() {
      body.traverse((o) => o instanceof T.Mesh && o.geometry.dispose());
      mat.dispose();
      body.removeFromParent();
    },
  }, !enemy);
}


/** The Storm Dragon: faceted model, procedural animation, combat AI and pooled storm effects. */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Particles, type Rings } from "./fx";
import { group } from "./models";
import type { Physics } from "./physics";
import type { Sfx } from "./audio";
import { CONFIG } from "./config";
import { abs, clamp, cos, height, islands, hypot, max, min, PI, sin } from "./world";

export const LAIR = { x: 24, z: 80 };
/** The isle above Mirrormere, which the dragon circles until it is disturbed. */
const ISLE = islands.find((n) => n.id === "east")!;
const ORBIT = ISLE.w + 8;

const DARK = 0x181b24,
  PLATE = 0x2a2d36,
  PURPLE = 0x4a156d,
  HORN = 0x3b4a78;
const CYAN = new T.Color(0x00e5ff).multiplyScalar(2.2);

function build(scene: T.Scene) {
  const mat = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.25, side: T.DoubleSide });
  const glow = new T.MeshBasicMaterial({ color: CYAN, transparent: true });
  type Piece = [T.BufferGeometry, number];
  const mesh = (parent: T.Object3D, pieces: Piece[], m: T.Material = mat) => {
    const gs = pieces.map(([g0, color]) => {
      const g = g0.index ? g0.toNonIndexed() : g0;
      g.deleteAttribute("uv");
      g.computeVertexNormals();
      const c = new T.Color(color),
        n = g.attributes.position.count,
        a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute("color", new T.BufferAttribute(a, 3));
      return g;
    });
    const out = new T.Mesh(mergeGeometries(gs)!, m);
    gs.forEach((g) => g.dispose());
    parent.add(out);
    return out;
  };
  const ball = (r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, d = 1) => new T.IcosahedronGeometry(r, d).scale(sx, sy, sz).translate(x, y, z);
  const spike = (r: number, h: number, x: number, y: number, z: number, rx = 0, rz = 0, seg = 4) =>
    new T.ConeGeometry(r, h, seg).translate(0, h / 2, 0).rotateX(rx).rotateZ(rz).translate(x, y, z);
  /** Tapered limb from a to b. */
  const limb = (a: number[], b: number[], r0: number, r1: number, seg = 6) => {
    const va = new T.Vector3(...(a as [number, number, number])),
      vb = new T.Vector3(...(b as [number, number, number]));
    const d = vb.clone().sub(va);
    const g = new T.CylinderGeometry(r1, r0, d.length(), seg, 2);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()));
    return g.translate((va.x + vb.x) / 2, (va.y + vb.y) / 2, (va.z + vb.z) / 2);
  };
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, rx = 0, ry = 0) =>
    new T.BoxGeometry(w, h, d).rotateZ(rz).rotateX(rx).rotateY(ry).translate(x, y, z);

  const root = group(scene),
    body = group(root, 0, 2.1, 0);
  mesh(body, [
    [ball(1, 0, 0.1, -0.5, 0.95, 1.05, 1.15, 2), DARK],
    [ball(1, 0, -0.1, 0.75, 0.78, 0.8, 1.15), DARK],
    [ball(0.7, 0, -0.42, -0.85, 0.9, 0.85, 0.9), PLATE],
    ...[-1.0, -0.45, 0.1, 0.65, 1.15].map((z, i) => [spike(0.16, 0.75 - i * 0.07, 0, 0.95 - abs(z) * 0.12 - i * 0.04, z, 0.55), HORN] as Piece),
    ...[-1, 1].flatMap((s) => [0, 1, 2, 3].map((k) => [ball(0.3, s * 0.72, 0.35 - k * 0.12, -0.9 + k * 0.55, 0.55, 0.8, 1), PLATE] as Piece)),
  ]);
  // glowing cracks: chest chevrons and flank veins
  const cracks: Piece[] = [];
  for (let k = 0; k < 4; k++)
    for (const s of [-1, 1]) cracks.push([bar(0.46 - k * 0.07, 0.05, 0.05, s * (0.2 - k * 0.025), 0.02 - k * 0.24, -1.57 + k * 0.05, s * 0.5), 0xffffff]);
  cracks.push([bar(0.05, 0.9, 0.05, 0, -0.3, -1.56, 0, -0.1), 0xffffff]);
  for (const s of [-1, 1])
    for (let k = 0; k < 5; k++) cracks.push([bar(0.035, 0.42, 0.06, s * (0.93 - abs(k - 2) * 0.05), -0.15 + (k % 2) * 0.2, -0.95 + k * 0.42, 0, 0.7 * (k % 2 ? 1 : -1)), 0xffffff]);
  mesh(body, cracks, glow);

  /* neck and head */
  const neck: T.Group[] = [];
  let parent: T.Object3D = body;
  for (let i = 0; i < 5; i++) {
    const g = group(parent, 0, i ? 0.34 : 0.55, i ? -0.36 : -1.25);
    const r = 0.48 - i * 0.045;
    mesh(g, [
      [limb([0, -0.05, 0.1], [0, 0.34, -0.36], r, r * 0.88, 8), DARK],
      [ball(r * 0.82, 0, -0.04, -0.12, 0.85, 0.9, 1), PLATE],
      [spike(0.1, 0.45 - i * 0.04, 0, r * 0.75, 0, 0.9), HORN],
    ]);
    mesh(g, [[bar(0.3 - i * 0.03, 0.05, 0.05, 0, 0.03, -r - 0.09, 0, -0.75), 0xffffff]], glow);
    neck.push(g);
    parent = g;
  }
  const head = group(parent, 0, 0.36, -0.4);
  mesh(head, [
    [ball(0.4, 0, 0.05, -0.05, 0.95, 0.85, 1.1), DARK],
    [limb([0, 0.05, -0.2], [0, -0.04, -1.08], 0.3, 0.14, 6), PLATE],
    [ball(0.15, 0, -0.03, -1.05, 1, 0.8, 1), DARK],
    ...[-1, 1].flatMap((s) => [
      [limb([s * 0.24, 0.26, 0.05], [s * 0.5, 0.62, 0.5], 0.12, 0.07), HORN] as Piece,
      [limb([s * 0.5, 0.62, 0.5], [s * 0.52, 0.98, 0.78], 0.07, 0.008), HORN] as Piece,
      [spike(0.08, 0.5, s * 0.3, 0.05, 0.1, 1.2, -s * 0.6), HORN] as Piece,
      [spike(0.06, 0.34, s * 0.3, -0.14, 0.05, 1.5, -s * 0.8), HORN] as Piece,
      [ball(0.13, s * 0.22, 0.22, -0.3, 0.8, 0.55, 1.3, 0), PLATE] as Piece,
      [spike(0.035, 0.17, s * 0.12, -0.1, -0.9, PI), 0xcfd8ee] as Piece,
      [spike(0.03, 0.14, s * 0.19, -0.1, -0.6, PI), 0xcfd8ee] as Piece,
    ]),
    ...[0, 1, 2].map((k) => [spike(0.07, 0.3 - k * 0.05, 0, 0.3 - k * 0.02, 0.1 - k * 0.3, 0.9), HORN] as Piece),
  ]);
  mesh(head, [-1, 1].flatMap((s) => [
    [ball(0.075, s * 0.27, 0.14, -0.4, 0.6, 0.65, 1.2, 0), 0xffffff] as Piece,
    [bar(0.025, 0.035, 0.6, s * 0.17, -0.1, -0.66, 0, 0, s * 0.12), 0xffffff] as Piece,
  ]), glow);
  const jaw = group(head, 0, -0.14, -0.1);
  mesh(jaw, [
    [limb([0, 0, 0], [0, -0.04, -0.9], 0.22, 0.08), DARK],
    ...[-1, 1].flatMap((s) => [-0.75, -0.5, -0.3].map((z) => [spike(0.028, 0.13, s * 0.12, 0.04, z), 0xcfd8ee] as Piece)),
  ]);
  mesh(jaw, [[bar(0.2, 0.03, 0.7, 0, 0.08, -0.42), 0xffffff]], glow);
  const mouth = new T.Object3D();
  mouth.position.set(0, -0.08, -1.05);
  head.add(mouth);

  /* wings: inner arm, then forearm with finger bones and torn membrane */
  const wings: { a: T.Group; b: T.Group }[] = [];
  const membrane = (pts: number[][], fan: number[][]) => {
    const pos: number[] = [];
    for (const [i, j, k] of fan) pos.push(...pts[i], ...pts[j], ...pts[k]);
    return new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  };
  for (const s of [-1, 1]) {
    const a = group(body, s * 0.6, 0.7, -0.6);
    const elbow = [s * 1.9, 0.95, -0.25];
    mesh(a, [
      [limb([0, 0, 0], elbow, 0.24, 0.13), DARK],
      [ball(0.17, ...(elbow as [number, number, number])), PLATE],
      [membrane([[0, 0, 0], elbow, [s * 1.7, 0.25, 1.35], [s * 0.9, 0, 1.0], [s * 0.1, -0.1, 1.7]], [[0, 1, 3], [1, 2, 3], [0, 3, 4]]), PURPLE],
    ]);
    const b = group(a, elbow[0], elbow[1], elbow[2]);
    const wrist = [s * 1.5, 0.75, -0.3];
    const tips = [[s * 4.1, 0.55, 0.3], [s * 3.4, -0.1, 1.8], [s * 2.0, -0.45, 2.3], [s * 0.5, -0.65, 2.0]];
    const dips = [[s * 3.1, 0.3, 0.75], [s * 2.3, -0.05, 1.3], [s * 1.2, -0.3, 1.4]];
    const pts = [wrist, ...tips, ...dips, [0, 0, 0], [-s * 0.2, -0.7, 1.6]];
    mesh(b, [
      [limb([0, 0, 0], wrist, 0.13, 0.09), DARK],
      ...tips.map((t) => [limb(wrist, t, 0.075, 0.012, 5), PLATE] as Piece),
      [spike(0.07, 0.6, wrist[0], wrist[1], wrist[2], -0.6, -s * 0.3), HORN],
      [membrane(pts, [[0, 1, 5], [0, 5, 2], [0, 2, 6], [0, 6, 3], [0, 3, 7], [0, 7, 4], [0, 4, 9], [0, 9, 8]]), PURPLE],
    ]);
    mesh(b, [[limb([wrist[0], wrist[1] - 0.09, wrist[2]], [dips[0][0], dips[0][1], dips[0][2]], 0.02, 0.004, 3), 0xffffff]], glow);
    wings.push({ a, b });
  }

  /* legs */
  const legs: { hip: T.Group; knee: T.Group }[] = [];
  for (const [x, z, front] of [[-0.72, -0.9, 1], [0.72, -0.9, 1], [-0.7, 0.95, 0], [0.7, 0.95, 0]]) {
    const hip = group(body, x, -0.35, z);
    const s = Math.sign(x);
    mesh(hip, [
      [ball(front ? 0.38 : 0.48, 0, 0, 0, 0.8, 1.1, 1), DARK],
      [limb([0, 0, 0], [s * 0.12, -0.82, front ? 0.18 : -0.3], front ? 0.24 : 0.3, 0.14), DARK],
      [spike(0.09, 0.4, s * 0.15, -0.7, front ? 0.25 : -0.25, 1.9), HORN],
    ]);
    const knee = group(hip, s * 0.12, -0.82, front ? 0.18 : -0.3);
    mesh(knee, [
      [limb([0, 0, 0], [0, -0.82, front ? -0.3 : 0.26], 0.15, 0.1), PLATE],
      [ball(0.19, 0, -0.84, front ? -0.36 : 0.18, 1.1, 0.6, 1.3, 0), DARK],
      ...[-0.13, 0, 0.13].map((o) => [spike(0.045, 0.32, o, -0.86, front ? -0.52 : 0.02, -1.75), 0xb7c4e0] as Piece),
    ]);
    legs.push({ hip, knee });
  }

  /* tail */
  const tail: T.Group[] = [];
  parent = body;
  for (let i = 0; i < 11; i++) {
    const g = group(parent, 0, i ? 0 : -0.15, i ? 0.46 : 1.6);
    const r = 0.46 - i * 0.037;
    mesh(g, [
      [limb([0, 0, -0.05], [0, 0, 0.5], r, r * 0.84, 7), i % 2 ? DARK : PLATE],
      [spike(0.09 - i * 0.005, 0.46 - i * 0.026, 0, r * 0.8, 0.2, 0.85), HORN],
      ...(i === 10 ? [[spike(0.2, 0.9, 0, 0, 0.45, PI / 2), HORN] as Piece, [spike(0.09, 0.6, 0, 0, 0.5, PI / 2, 1.1), HORN] as Piece, [spike(0.09, 0.6, 0, 0, 0.5, PI / 2, -1.1), HORN] as Piece] : []),
    ]);
    if (i < 8 && i % 2 === 0) mesh(g, [[bar(0.04, 0.04, 0.4, r * 0.95, 0, 0.2, 0, 0, 0.1), 0xffffff], [bar(0.04, 0.04, 0.4, -r * 0.95, 0, 0.2, 0, 0, -0.1), 0xffffff]], glow);
    tail.push(g);
    parent = g;
  }
  root.scale.setScalar(1.05);
  return { root, body, neck, head, jaw, mouth, wings, legs, tail, mat, glow };
}

type State = "roost" | "land" | "idle" | "walk" | "bite" | "tail" | "fire" | "lightning" | "takeoff" | "fly" | "hurt" | "dead";
type Strike = { x: number; y: number; z: number; t: number; on: boolean; warn: T.Mesh; fill: T.Mesh; bolt: T.LineSegments };

export type DrakeWorld = {
  phys: Physics;
  sfx: Sfx;
  rings: Rings;
  shake: (n: number) => void;
  hurt: (dmg: number, fx: number, fz: number) => void;
  slain: () => void;
  flash: (x: number, y: number, z: number) => void;
};

export function createDrake(scene: T.Scene, w: DrakeWorld) {
  const rig = build(scene);
  const fire = new Particles(scene, 420, true);
  const wisps = new Particles(scene, 90, true);

  const arcGeo = new T.BufferGeometry();
  const arcPos = new Float32Array(6 * 5 * 6);
  arcGeo.setAttribute("position", new T.BufferAttribute(arcPos, 3).setUsage(T.DynamicDrawUsage));
  const arcMat = new T.LineBasicMaterial({ color: CYAN, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false });
  const arcs = new T.LineSegments(arcGeo, arcMat);
  arcs.frustumCulled = false;
  scene.add(arcs);

  const warnGeo = new T.RingGeometry(1.45, 1.75, 32).rotateX(-PI / 2);
  const fillGeo = new T.CircleGeometry(1.45, 32).rotateX(-PI / 2);
  const warnMat = new T.MeshBasicMaterial({ color: new T.Color(2.4, 1.8, 0.3), transparent: true, opacity: 0.9, depthWrite: false });
  const fillMat = new T.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.28, depthWrite: false });
  const strikes: Strike[] = Array.from({ length: 5 }, () => {
    const warn = new T.Mesh(warnGeo, warnMat),
      fill = new T.Mesh(fillGeo, fillMat);
    const g = new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array(20 * 2 * 3), 3));
    const bolt = new T.LineSegments(g, arcMat);
    bolt.frustumCulled = false;
    warn.visible = fill.visible = bolt.visible = false;
    scene.add(warn, fill, bolt);
    return { x: 0, y: 0, z: 0, t: 0, on: false, warn, fill, bolt };
  });

  let hp = CONFIG.dragonHp;
  let state: State = "roost";
  let st = 0; // time in state
  let x = ISLE.x + ORBIT,
    z = ISLE.z,
    y = ISLE.y + 5,
    face = 0;
  let cool = 2,
    arcT = 0,
    tickT = 0,
    boltT = 0,
    didHit = false,
    attackN = 0,
    strafeCd = 16,
    hurtPool = 0,
    wing = 0;
  const V = new T.Vector3(),
    D = new T.Vector3(),
    A = new T.Vector3(),
    B = new T.Vector3();
  const go = (s: State) => {
    state = s;
    st = 0;
    didHit = false;
  };
  const turn = (to: number, k: number) => {
    let d = ((to - face + PI) % (2 * PI)) - PI;
    if (d < -PI) d += 2 * PI;
    face += clamp(d, -k, k);
    return abs(d);
  };

  function strikeAt(px: number, pz: number, delay: number) {
    const s = strikes.find((q) => !q.on);
    if (!s) return;
    s.on = true;
    s.t = -delay;
    s.x = px;
    s.z = pz;
    s.y = w.phys.groundAt(px, pz, height(px, pz) + 3, 0.5);
    s.warn.position.set(px, s.y + 0.12, pz);
    s.fill.position.set(px, s.y + 0.1, pz);
  }
  function zap(s: Strike, px: number, py: number, pz: number) {
    const roof = w.phys.ceilingAt(s.x, s.z, s.y, 1.8);
    const low = isFinite(roof) ? roof + 0.3 : s.y;
    const P = s.bolt.geometry.attributes.position as T.BufferAttribute;
    // fractal bolt: midpoint displacement (16 segments) plus four forked branches
    let pts: [number, number, number][] = [[s.x + 2, low + 22, s.z - 1], [s.x, low, s.z]];
    for (let level = 0, jit = 3; level < 4; level++, jit *= 0.55) {
      const next: [number, number, number][] = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const u = pts[i - 1],
          v = pts[i];
        next.push([(u[0] + v[0]) / 2 + (Math.random() - 0.5) * jit, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2 + (Math.random() - 0.5) * jit], v);
      }
      pts = next;
    }
    for (let i = 0; i < 16; i++) {
      P.setXYZ(i * 2, ...pts[i]);
      P.setXYZ(i * 2 + 1, ...pts[i + 1]);
    }
    for (let i = 0; i < 4; i++) {
      const from = pts[2 + i * 3];
      P.setXYZ(32 + i * 2, ...from);
      P.setXYZ(33 + i * 2, from[0] + (Math.random() - 0.5) * 5, from[1] - 1 - Math.random() * 2.5, from[2] + (Math.random() - 0.5) * 5);
    }
    P.needsUpdate = true;
    s.bolt.visible = true;
    w.sfx.thunder();
    w.flash(s.x, low + 1, s.z);
    w.rings.spawn(s.x, low + 0.15, s.z, 3.4, 0x00e5ff, 0.4);
    for (let i = 0; i < 26; i++) fire.emit(s.x, low + 0.2, s.z, (Math.random() - 0.5) * 9, Math.random() * 6, (Math.random() - 0.5) * 9, 0.45, 0.35, 0x00e5ff, 8, 1);
    // damage only where the bolt visibly lands, and never through a roof
    if (!isFinite(roof) && hypot(px - s.x, pz - s.z) < 1.75 && abs(py - s.y) < 2.5) w.hurt(18, s.x + 0.1, s.z);
  }

  function breathe(dt: number, px: number, py: number, pz: number) {
    rig.mouth.getWorldPosition(V);
    rig.mouth.getWorldQuaternion(Q);
    D.set(0, 0, -1).applyQuaternion(Q).normalize();
    const RANGE = 15;
    const free = w.phys.rayFree(V.x, V.y, V.z, V.x + D.x * RANGE, V.y + D.y * RANGE, V.z + D.z * RANGE, 0.3);
    let reach = max(0.6, RANGE * free);
    if (D.y < -0.02) reach = min(reach, max(1, (V.y - height(V.x + D.x * 6, V.z + D.z * 6)) / -D.y));
    for (let i = 0; i < 4; i++) {
      const sp = 15 + Math.random() * 3;
      const k = Math.random();
      fire.emit(V.x, V.y, V.z, (D.x + (Math.random() - 0.5) * 0.22) * sp, (D.y + (Math.random() - 0.5) * 0.16) * sp, (D.z + (Math.random() - 0.5) * 0.22) * sp,
        reach / 16.5, 0.55, k < 0.45 ? 0x2f7bff : k < 0.8 ? 0x8a35ff : 0x66eaff, 0, 0, 2.2);
    }
    tickT -= dt;
    if (tickT > 0) return;
    A.set(px - V.x, py + 1 - V.y, pz - V.z);
    const d = A.length();
    if (d < reach + 0.5 && A.normalize().angleTo(D) < 0.17 + 0.9 / max(d, 1) && w.phys.rayFree(V.x, V.y, V.z, px, py + 1, pz, 0.3) > 0.97) {
      tickT = 0.4;
      w.hurt(8, V.x, V.z);
    }
  }
  const Q = new T.Quaternion();

  /** Spheres that can be struck, in world space. */
  function hitSpheres() {
    rig.root.updateMatrixWorld(true);
    const out = [rig.body, rig.neck[2], rig.head, rig.tail[2]].map((o, i) => ({ p: o.getWorldPosition(new T.Vector3()), r: [1.5, 0.65, 0.75, 0.6][i] }));
    // chest and front legs, within sword reach
    out.push({ p: rig.body.localToWorld(new T.Vector3(0, -0.75, -1.2)), r: 0.95 });
    return out;
  }

  function pose(dt: number, t: number, lookPitch: number) {
    const airborne = state === "roost" || state === "fly" || state === "takeoff" || state === "land";
    const dead = state === "dead" ? min(1, st / 1.6) : 0;
    wing += dt * (airborne ? 5.2 : 1.6);
    const k = 1 - Math.exp(-10 * dt);
    const to = (o: T.Object3D, rx: number, ry = 0, rz = 0) => {
      o.rotation.x += (rx - o.rotation.x) * k;
      o.rotation.y += (ry - o.rotation.y) * k;
      o.rotation.z += (rz - o.rotation.z) * k;
    };
    const walking = state === "walk";
    const rear = state === "lightning" ? min(1, st * 3) : 0;
    const bite = state === "bite" ? (st < 0.55 ? -st / 0.55 : st < 0.75 ? 1 : max(0, 1 - (st - 0.75) * 3)) : 0;
    const breathing = state === "fire";
    const hurt = state === "hurt" ? sin(min(1, st / 0.4) * PI) : 0;
    to(rig.body, (airborne ? 0.08 : 0.16) + rear * 0.4 - max(0, bite) * 0.25 + hurt * 0.2, 0, dead * 1.35 + (airborne ? sin(t) * 0.06 : 0));
    rig.body.position.y += ((airborne ? 2.1 : 2.02 + sin(t * 1.6) * 0.05) - dead * 1.2 - rig.body.position.y) * k;
    rig.neck.forEach((n, i) => {
      // S-shaped neck: rises then levels out; breathing and biting straighten it towards the target
      const rest = [0.25, 0.14, 0.0, -0.16, -0.24][i] - (airborne ? 0.22 - i * 0.04 : 0);
      const aim = breathing || bite > 0 ? lookPitch / 6 - (i < 2 ? 0.14 : 0) : 0;
      to(n, rest * (breathing ? 0.4 : 1) + aim - max(0, bite) * 0.22 + (bite < 0 ? -bite * 0.1 : 0) + sin(t * 1.4 + i * 0.6) * 0.025 + hurt * 0.14 - dead * 0.3, sin(t * 0.8 + i) * 0.03, 0);
    });
    to(rig.head, -0.22 + (breathing ? lookPitch / 3 : 0) - max(0, bite) * 0.15 + rear * 0.35 - dead * 0.2);
    to(rig.jaw, breathing || rear ? -0.6 : bite < 0 ? bite * 0.7 : state === "bite" && st > 0.7 ? 0 : -0.1 - 0.04 * sin(t * 2) - dead * 0.3);
    rig.wings.forEach(({ a, b }, i) => {
      const s = i ? 1 : -1;
      const flap = sin(wing);
      const up = airborne ? flap * 0.75 : rear ? 0.55 : 0.18 + sin(t * 1.6) * 0.05;
      to(a, 0, s * (airborne ? -0.05 : 0.22), s * (up - dead * 0.6));
      to(b, 0, s * (airborne ? 0 : -0.2), s * (airborne ? sin(wing - 0.9) * 0.55 : rear ? 0.2 : -0.25 - dead * 0.5));
    });
    rig.legs.forEach(({ hip, knee }, i) => {
      const step = walking ? sin(t * 6 + (i === 0 || i === 3 ? 0 : PI)) : 0;
      to(hip, airborne && state !== "land" ? (i < 2 ? -0.5 : 0.8) : step * 0.4 - (i < 2 ? rear * 0.6 : 0) - (i < 2 ? 0.14 : 0.14), 0, dead * (i % 2 ? 0.5 : -0.5));
      to(knee, airborne && state !== "land" ? (i < 2 ? 0.9 : -0.6) : max(0, step) * 0.5);
    });
    const swipe = state === "tail" ? (st < 0.6 ? st / 0.6 * -0.7 : st < 0.95 ? -0.7 + ((st - 0.6) / 0.35) * 2 : max(0, 1.3 * (1 - (st - 0.95) * 2.5))) : 0;
    rig.tail.forEach((o, i) => to(o, (i < 4 ? 0.1 : -0.03) * (1 - dead) + (airborne ? sin(t * 2 - i * 0.5) * 0.06 : 0), sin(t * 1.3 - i * 0.45) * 0.07 * (1 - dead) + (i < 7 ? swipe * 0.3 : 0.08) + (airborne || state === "tail" ? 0 : 0.11)));
  }

  return {
    rig,
    get hp() { return hp; },
    get state() { return state; },
    get dead() { return state === "dead"; },
    get engaged() { return state !== "roost" && state !== "dead"; },
    get pos() { return { x, y, z }; },
    hitSpheres,
    /** Test builds only: jump straight to a state. */
    force: import.meta.env.MODE === "test" ? (s: State) => go(s) : undefined,
    damage(dmg: number) {
      if (state === "dead") return false;
      // a hit while it circles counts as a disturbance
      if (state === "roost") go("takeoff");
      hp = max(0, hp - dmg);
      hurtPool += dmg;
      w.sfx.hit();
      if (hp <= 0) {
        go("dead");
        w.sfx.roar(0.6);
        w.slain();
      } else if (hurtPool > 70 && (state === "idle" || state === "walk")) {
        hurtPool = 0;
        go("hurt");
        w.sfx.roar(1.3);
      }
      return true;
    },
    reset(slain = false) {
      hp = slain ? 0 : CONFIG.dragonHp;
      state = slain ? "dead" : "roost";
      st = slain ? 99 : 0;
      x = slain ? LAIR.x : ISLE.x + ORBIT;
      z = slain ? LAIR.z : ISLE.z;
      y = slain ? height(x, z) : ISLE.y + 5;
      cool = 2;
      strafeCd = 16;
      strikes.forEach((s) => (s.on = s.warn.visible = s.fill.visible = s.bolt.visible = false));
      rig.mat.opacity = 1;
    },
    /** `active` is false while the player cannot be targeted. */
    update(dt: number, t: number, px: number, py: number, pz: number, active: boolean) {
      st += dt;
      cool -= dt;
      strafeCd -= dt;
      const dx = px - x,
        dz = pz - z,
        d = hypot(dx, dz);
      const toPlayer = Math.atan2(dx, -dz);
      const fromLair = hypot(px - LAIR.x, pz - LAIR.z);
      const onIsle = active && py > ISLE.y - 3 && hypot(px - ISLE.x, pz - ISLE.z) < ISLE.w + 5;
      const near = onIsle || (active && fromLair < 26 && py - height(px, pz) < 8);
      const ground = height(x, z);
      let lookPitch = clamp(Math.atan2(py + 1 - (y + 3.6), max(3, d - 2)), -0.95, 0.4);

      if (state === "roost") {
        const a = t * 0.3;
        const nx = ISLE.x + sin(a) * ORBIT,
          nz = ISLE.z + cos(a) * ORBIT;
        turn(Math.atan2(nx - x, -(nz - z)), 2 * dt);
        x += clamp(nx - x, -9 * dt, 9 * dt);
        z += clamp(nz - z, -9 * dt, 9 * dt);
        y += (ISLE.y + 5 + sin(t * 0.7) * 2 - y) * min(1, dt);
        if (near) {
          // on its isle it fights from the air; at the ground lair it lands
          go(onIsle ? "takeoff" : "land");
          w.sfx.roar(1);
        }
      } else if (state === "land") {
        const k = min(1, dt * 1.6);
        x += (LAIR.x - x) * k;
        z += (LAIR.z - z) * k;
        y += (ground - y) * k;
        turn(toPlayer, 2 * dt);
        if (st > 2.2) {
          y = height(x, z);
          w.shake(0.5);
          w.rings.spawn(x, y + 0.2, z, 7, 0x8a35ff, 0.7);
          go("idle");
        }
      } else if (state === "idle" || state === "walk") {
        y = ground;
        const off = turn(toPlayer, 1.5 * dt);
        if (!active || fromLair > 42) go("takeoff");
        else if (cool <= 0) {
          attackN++;
          if (strafeCd <= 0) go("takeoff");
          else if (attackN % 4 === 3) {
            go("lightning");
            boltT = 0;
            w.sfx.roar(1.1);
          } else if (d < 9 && off > 1.7) go("tail");
          else if (d < 7 && off < 0.6) go("bite");
          else if (d < 17 && off < 0.5) {
            go("fire");
            w.sfx.fireBreath();
          } else if (attackN % 2) go("walk");
          cool = state === "idle" || state === "walk" ? 0.6 : 3.2;
        }
        const nx = x + sin(face) * 3 * dt,
          nz = z - cos(face) * 3 * dt;
        if ((state === "walk" || d > 12) && d > 6 && off < 0.6 && hypot(nx - LAIR.x, nz - LAIR.z) < 15) {
          if (state === "idle") state = "walk";
          x = nx;
          z = nz;
        } else if (state === "walk") state = "idle";
      } else if (state === "bite") {
        if (st < 0.5) turn(toPlayer, 1.4 * dt);
        if (!didHit && st > 0.6 && st < 0.8) {
          rig.head.getWorldPosition(B);
          const reach = hypot(px - B.x, pz - B.z);
          if ((reach < 2.6 || (d < 6.2 && turn(toPlayer, 0) < 0.45)) && abs(py - y) < 3 && w.phys.rayFree(x, y + 2, z, px, py + 1, pz, 0.3) > 0.95) {
            didHit = true;
            w.hurt(16, x, z);
          }
        }
        if (st > 1.25) go("idle");
      } else if (state === "tail") {
        if (!didHit && st > 0.68 && st < 0.95 && d < 8.5 && abs(py - y) < 2.2 && w.phys.rayFree(x, y + 1.5, z, px, py + 1, pz, 0.3) > 0.95) {
          didHit = true;
          w.hurt(14, x, z);
          w.shake(0.3);
        }
        if (st > 0.6 && st - dt <= 0.6) w.sfx.dash();
        if (st > 1.5) go("idle");
      } else if (state === "fire") {
        if (st < 0.55) turn(toPlayer, 2 * dt);
        else {
          turn(toPlayer, 0.55 * dt); // slow sweep: can be outrun
          breathe(dt, px, py, pz);
        }
        if (st > 2.5) go("idle");
      } else if (state === "lightning") {
        boltT -= dt;
        if (boltT <= 0 && st < 2) {
          boltT = 0.45;
          const spread = st < 0.3 ? 0 : 4.5;
          strikeAt(px + (Math.random() - 0.5) * spread, pz + (Math.random() - 0.5) * spread, 0);
        }
        if (st > 2.8) go("idle");
      } else if (state === "takeoff") {
        y += ((onIsle ? ISLE.y + 6 : ground + 8) - y) * min(1, 1.8 * dt);
        if (st > 1.4) {
          if (!near) go("roost");
          else {
            go("fly");
            w.sfx.fireBreath();
          }
        }
      } else if (state === "fly") {
        // strafing pass: circle the player and breathe fire downwards
        const a = Math.atan2(x - px, z - pz) + dt * 0.55;
        const nx = px + sin(a) * 9,
          nz = pz + cos(a) * 9;
        x += clamp(nx - x, -8 * dt, 8 * dt);
        z += clamp(nz - z, -8 * dt, 8 * dt);
        y += ((onIsle ? py : height(px, pz)) + 6 - y) * min(1, 2 * dt);
        turn(toPlayer, 3 * dt);
        lookPitch = clamp(Math.atan2(py + 1 - (y + 3.4), max(3, d - 2)), -0.95, 0.4);
        if (st > 1.2 && st < 3.4) breathe(dt, px, py, pz);
        if (st > 4) {
          strafeCd = 20;
          go(onIsle ? "takeoff" : "land");
        }
      } else if (state === "hurt") {
        if (st > 0.5) go("idle");
      } else if (state === "dead") {
        y += (height(x, z) - y) * min(1, 3 * dt);
        if (st > 1.2 && st - dt <= 1.2) {
          w.shake(0.6);
          w.rings.spawn(x, y + 0.2, z, 9, 0x00e5ff, 0.9);
        }
      }

      rig.root.position.set(x, y, z);
      rig.root.rotation.y = -face;
      // after the death animation: a short fade, then the body is removed
      const fade = state === "dead" ? clamp(1 - (st - 3.5) / 2) : 1;
      if (rig.mat.transparent !== fade < 1) {
        rig.mat.transparent = fade < 1;
        rig.mat.needsUpdate = true;
      }
      rig.mat.opacity = fade;
      rig.root.visible = fade > 0 && hypot(x - px, z - pz) < 110;
      pose(dt, t, lookPitch);
      rig.glow.opacity = state === "dead" ? max(0.05, 1 - st / 3) * fade : 0.85 + 0.15 * sin(t * 7);

      // pooled effects
      const alive = state !== "dead";
      arcs.visible = alive && hypot(x - px, z - pz) < 70;
      if (arcs.visible) {
        arcT -= dt;
        if (arcT <= 0) {
          arcT = 0.08;
          rig.root.updateMatrixWorld(true);
          const anchors = [rig.body, rig.neck[1], rig.neck[3], rig.tail[1], rig.tail[4], rig.wings[0].b, rig.wings[1].b, rig.head];
          let n = 0;
          for (let i = 0; i < 6; i++) {
            anchors[(Math.random() * anchors.length) | 0].getWorldPosition(A);
            A.x += (Math.random() - 0.5) * 1.6;
            A.y += Math.random() * 0.8;
            A.z += (Math.random() - 0.5) * 1.6;
            for (let j = 0; j < 5; j++) {
              B.set(A.x + (Math.random() - 0.5) * 0.7, A.y + (Math.random() - 0.5) * 0.7, A.z + (Math.random() - 0.5) * 0.7);
              arcPos.set([A.x, A.y, A.z, B.x, B.y, B.z], n);
              n += 6;
              A.copy(B);
            }
          }
          arcGeo.attributes.position.needsUpdate = true;
          anchors[(Math.random() * anchors.length) | 0].getWorldPosition(A);
          wisps.emit(A.x + (Math.random() - 0.5), A.y, A.z + (Math.random() - 0.5), (Math.random() - 0.5) * 0.6, 1 + Math.random(), (Math.random() - 0.5) * 0.6, 1.4, 0.9, 0x6a22b8, -0.4, 0.3, 0.5);
        }
      }
      for (const s of strikes) {
        if (!s.on) continue;
        s.t += dt;
        const warn = s.t >= 0 && s.t < 1.15;
        s.warn.visible = s.fill.visible = warn;
        if (warn) {
          s.fill.scale.setScalar(clamp(s.t / 1.15));
          s.warn.scale.setScalar(1 + 0.06 * sin(s.t * 22));
        }
        if (s.t >= 1.15 && !s.bolt.visible) zap(s, px, py, pz);
        if (s.t > 1.42) s.on = s.bolt.visible = false;
      }
      fire.update(dt);
      wisps.update(dt);
    },
    dispose() {
      fire.dispose();
      wisps.dispose();
      rig.root.traverse((o) => (o as T.Mesh).geometry?.dispose());
    },
  };
}
export type Drake = ReturnType<typeof createDrake>;

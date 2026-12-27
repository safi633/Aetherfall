/**
 * The two reference warriors, built procedurally on the same bone layout as the
 * original knight so every ability and animation works for all of them.
 * Front of a character is -Z, its right hand (sword) is +X.
 */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { group, knight, type Rig } from "./models";
import { skinRig } from "./skin";
import { PI, sin, cos } from "./world";

export type HeroId = "valkyrie" | "legion" | "knight";
export const HEROES: { id: HeroId; name: string; blurb: string }[] = [
  { id: "knight", name: "The Aether Knight", blurb: "The original champion of the five seals." },
  { id: "valkyrie", name: "Kyra, the Iron Maiden", blurb: "Silver cuirass, black crest, ornate round shield." },
  { id: "legion", name: "Cassius, the Sun Legionnaire", blurb: "Bronze and silver plate, red cape, sun shield." },
];

const C = {
  silver: 0xb9c2cc, silverD: 0x7d8793, silverL: 0xe2e8ee, bronze: 0xa8823f, bronzeD: 0x6e552c, gold: 0xd2aa55,
  leather: 0x5d3a22, leatherD: 0x3a2417, skin: 0xd9a17c, skinD: 0xb98061, hair: 0x3b2216, black: 0x14141a,
  red: 0xa81d22, redD: 0x6f1217, olive: 0x4f4434, steel: 0xdfe6ee, eye: 0x2a1a14,
};

/** Collects coloured primitives and merges them into one mesh per bone. */
class Part {
  private list: T.BufferGeometry[] = [];
  add(g0: T.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (g !== g0) g0.dispose();
    g.deleteAttribute("uv");
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz)));
    g.computeVertexNormals();
    const c = new T.Color(color),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new T.BufferAttribute(a, 3));
    this.list.push(g);
  }
  mesh(parent: T.Object3D, mat: T.Material) {
    const g = mergeGeometries(this.list)!;
    this.list.forEach((q) => q.dispose());
    const m = new T.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
}

export function heroRig(parent: T.Object3D, id: HeroId, detail = 1): Rig {
  if (id === "knight") return knight(parent);
  const f = id === "valkyrie";
  const n = (k: number) => Math.max(5, Math.round(k * (0.45 + 0.55 * detail) * (detail < 1 ? 0.8 : 0.74)));
  const ico = (r: number, d = 1) => new T.IcosahedronGeometry(r, detail < 1 ? 0 : d);
  const box = (w: number, h: number, d: number) => new T.BoxGeometry(w, h, d);
  const cyl = (a: number, b: number, h: number, s = 12, hs = 1) => new T.CylinderGeometry(a, b, h, n(s), detail < 1 ? 1 : hs);
  const tor = (r: number, t: number, s = 24) => new T.TorusGeometry(r, t, detail < 1 ? 3 : 5, n(s));
  const lathe = (pts: [number, number][], s = 16, start = 0, len = PI * 2) => new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), n(s), start, len);

  const mat = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.48, metalness: 0.28, side: T.DoubleSide });
  const body = group(parent),
    hips = group(body, 0, 0.79, 0),
    torso = group(hips, 0, 0.11, 0);
  const shoulder = f ? 0.285 : 0.35;
  const armor = f ? C.silver : C.bronze,
    plate = C.silver,
    trim = f ? C.silverL : C.gold;
  const legs: Rig["legs"] = [],
    arms: Rig["arms"] = [];

  for (const i of [-1, 1]) {
    /* ---- legs ---- */
    const hip = group(hips, i * (f ? 0.125 : 0.14), 0);
    let p = new Part();
    p.add(cyl(f ? 0.104 : 0.122, f ? 0.074 : 0.09, 0.44, 12, 4), C.skin, 0, -0.21, 0);
    if (!f) p.add(cyl(0.135, 0.118, 0.17, 12), C.red, 0, -0.08, 0);
    p.mesh(hip, mat);
    const knee = group(hip, 0, -0.42);
    p = new Part();
    p.add(cyl(f ? 0.072 : 0.09, f ? 0.052 : 0.062, 0.36, 12, 4), C.skinD, 0, -0.17, 0);
    const greave = f ? C.olive : C.bronze;
    p.add(lathe([[0.062, -0.34], [0.074, -0.24], [f ? 0.096 : 0.112, -0.1], [f ? 0.086 : 0.1, -0.02]], 16), greave);
    p.add(box(0.016, 0.2, 0.012), f ? C.silverD : trim, 0, -0.17, f ? -0.087 : -0.103, -0.09);
    for (const s of [-1, 1]) p.add(box(0.01, 0.18, 0.01), f ? C.bronzeD : trim, s * 0.04, -0.17, f ? -0.078 : -0.092, -0.09, 0, s * 0.12);
    p.add(ico(f ? 0.09 : 0.102, 1), f ? plate : C.bronze, 0, 0.0, -0.045, 0, 0, 0, 1, 1.15, 0.8);
    p.add(tor(f ? 0.066 : 0.076, 0.009, 16), trim, 0, 0.0, -0.11, 0, 0, 0, 1, 1.15, 1);
    for (const y of [-0.09, -0.29]) p.add(tor(y > -0.2 ? 0.096 : 0.074, 0.012, 18), C.leather, 0, y, 0, PI / 2);
    // foot: boot or sandal
    p.add(box(0.125, 0.07, 0.25), f ? C.leather : C.skinD, 0, -0.325, -0.045);
    p.add(ico(0.066, 1), f ? C.leather : C.skin, 0, -0.33, -0.165, 0, 0, 0, 0.95, 0.6, 1);
    p.add(box(0.14, 0.028, 0.29), C.leatherD, 0, -0.359, -0.05);
    if (!f) for (const z of [-0.14, -0.075, 0.0]) p.add(box(0.135, 0.018, 0.024), C.leather, 0, -0.288, z);
    else p.add(cyl(0.075, 0.072, 0.09, 10), C.leather, 0, -0.3, 0);
    p.mesh(knee, mat);
    legs.push({ hip, knee });

    /* ---- arms ---- */
    const sh = group(torso, i * shoulder, 0.44);
    sh.rotation.z = i * 0.22;
    p = new Part();
    p.add(ico(f ? 0.082 : 0.112, 2), C.skin);
    p.add(cyl(f ? 0.072 : 0.098, f ? 0.054 : 0.074, 0.33, 12, 4), C.skin, 0, -0.165, 0);
    if (f) {
      for (const y of [-0.12, -0.155]) p.add(tor(0.068 - (y < -0.14 ? 0.003 : 0), 0.005, 18), C.hair, 0, y, 0, PI / 2);
      p.add(box(0.07, 0.035, 0.15), C.leather, -i * 0.015, 0.075, 0);
    } else {
      p.add(cyl(0.112, 0.102, 0.13, 12), C.red, 0, -0.08, 0);
      for (let k = 0; k < 3; k++) {
        p.add(new T.SphereGeometry(0.16 - k * 0.012, n(14), 4, 0, PI * 2, 0, PI * 0.42), k % 2 ? C.silverD : plate, i * (0.012 + k * 0.022), -0.035 - k * 0.05, 0, 0, 0, -i * (0.2 + k * 0.16));
        p.add(tor(0.142 - k * 0.012, 0.01, 18), C.gold, i * (0.012 + k * 0.022), 0.006 - k * 0.052, 0, PI / 2, -i * (0.2 + k * 0.16));
      }
    }
    p.mesh(sh, mat);
    const el = group(sh, 0, -0.32);
    p = new Part();
    p.add(cyl(f ? 0.056 : 0.076, f ? 0.04 : 0.052, 0.27, 12, 3), C.skin, 0, -0.125, 0);
    p.add(lathe([[0.05, -0.24], [0.058, -0.19], [f ? 0.07 : 0.09, -0.07], [f ? 0.066 : 0.082, -0.04]], 14), f ? plate : C.bronze);
    for (const y of [-0.235, -0.052]) p.add(tor(y < -0.1 ? 0.052 : f ? 0.069 : 0.086, 0.011, 18), C.leather, 0, y, 0, PI / 2);
    p.add(box(0.022, 0.15, 0.015), trim, i * (f ? 0.066 : 0.08), -0.14, 0, 0, 0, i * 0.09);
    // closed fist around the grip (grip runs front to back through it)
    p.add(ico(0.054, 1), C.skin, 0, -0.29, 0, 0, 0, 0, 1, 1.05, 1.1);
    for (let k = 0; k < 4; k++) p.add(box(0.075, 0.022, 0.028), C.skinD, -i * 0.018, -0.318 + 0.002 * k, -0.045 + k * 0.03);
    p.add(box(0.028, 0.03, 0.07), C.skin, -i * 0.05, -0.265, -0.02, 0, 0, i * 0.4);
    p.mesh(el, mat);
    arms.push({ sh, el });
  }

  /* ---- torso ---- */
  let p = new Part();
  const prof: [number, number][] = f
    ? [[0.168, -0.05], [0.147, 0.06], [0.155, 0.16], [0.2, 0.27], [0.224, 0.37], [0.215, 0.44], [0.15, 0.51], [0.066, 0.55]]
    : [[0.208, -0.05], [0.198, 0.06], [0.222, 0.16], [0.29, 0.29], [0.318, 0.39], [0.29, 0.47], [0.19, 0.53], [0.09, 0.57]];
  p.add(lathe(prof, 20), armor, 0, 0, 0, 0, 0, 0, 1, 1, f ? 0.72 : 0.68);
  if (f) {
    for (const s of [-1, 1]) {
      p.add(ico(0.082, 1), plate, s * 0.078, 0.325, -0.1, 0, 0, 0, 1.05, 0.95, 0.68);
      p.add(box(0.012, 0.11, 0.012), C.silverL, s * 0.11, 0.43, -0.135, -0.45, 0, s * 0.55);
      p.add(box(0.012, 0.19, 0.012), C.silverL, s * 0.06, 0.14, -0.118, 0, 0, -s * 0.3);
      p.add(box(0.06, 0.15, 0.022), C.leather, s * 0.155, 0.48, -0.09, -0.55, 0, s * 0.12);
    }
    p.add(box(0.014, 0.2, 0.014), C.silverL, 0, 0.16, -0.12);
    for (let k = 0; k < 3; k++) p.add(tor(0.162 + k * 0.004, 0.011, 24), k % 2 ? C.silverD : plate, 0, 0.015 - k * 0.033, 0, PI / 2, 0, 0, 1, 0.74, 1);
  } else {
    // muscle cuirass: pectorals and abdomen facets
    for (const s of [-1, 1]) {
      p.add(ico(0.122, 1), C.bronze, s * 0.11, 0.355, -0.135, 0, 0, 0, 1.08, 0.78, 0.55);
      for (let k = 0; k < 3; k++) p.add(ico(0.052, 1), k % 2 ? C.bronze : C.bronzeD, s * 0.05, 0.225 - k * 0.072, -0.138 + k * 0.008, 0, 0, 0, 1.05, 0.72, 0.36);
      p.add(cyl(0.035, 0.035, 0.02, 10), C.gold, s * 0.19, 0.475, -0.163, PI / 2);
      p.add(box(0.075, 0.13, 0.03), C.silverD, s * 0.19, 0.5, -0.1, -0.5, 0, s * 0.1);
    }
    p.add(tor(0.215, 0.016, 28), C.gold, 0, -0.01, 0, PI / 2, 0, 0, 1, 0.7, 1);
    p.add(lathe([[0.1, 0.55], [0.24, 0.5], [0.22, 0.57], [0.12, 0.62]], 16), C.red, 0, 0, 0.01, 0, 0, 0, 1, 1, 0.8);
  }
  p.add(cyl(f ? 0.055 : 0.076, f ? 0.064 : 0.09, 0.16, 12), C.skin, 0, 0.6, 0);
  p.mesh(torso, mat);

  /* ---- belt and hips ---- */
  p = new Part();
  const bw = f ? 0.172 : 0.214;
  p.add(cyl(bw, bw * 1.06, 0.11, 20), C.leather, 0, 0.055, 0, 0, 0, 0, 1, 1, 0.74);
  p.add(cyl(bw * 0.96, bw * 1.08, 0.2, 16), f ? C.leatherD : C.redD, 0, -0.07, 0, 0, 0, 0, 1, 1, 0.74);
  p.add(tor(bw * 1.02, 0.012, 28), f ? C.leatherD : C.gold, 0, 0.105, 0, PI / 2, 0, 0, 1, 0.75, 1);
  p.add(box(0.1, 0.1, 0.02), f ? C.leatherD : C.gold, 0, 0.045, -bw * 0.79, 0, 0, PI / 4);
  p.add(cyl(0.028, 0.028, 0.02, 8), C.gold, 0, 0.045, -bw * 0.86, PI / 2);
  if (f) for (const s of [-1, 1]) p.add(box(0.035, 0.34, 0.02), C.leather, s * 0.07, 0.05, -0.135, 0, 0, s * 1.15);
  p.mesh(hips, mat);

  /* ---- skirt: front and back panels swing with the thighs ---- */
  const skirt: T.Group[] = [];
  const panels = [group(hips, 0, 0.0, 0), group(hips, 0, 0.0, 0), group(hips, 0, 0.0, 0)]; // front, back, sides
  panels.forEach((g, gi) => {
    const q = new Part();
    const angles = gi === 0 ? [-60, -36, -12, 12, 36, 60] : gi === 1 ? [120, 144, 168, 192, 216, 240] : [84, 100, 260, 276];
    angles.forEach((deg, k) => {
      const a = (deg * PI) / 180;
      const len = f ? 0.34 + 0.13 * Math.abs(sin(k * 2.7 + gi)) + (gi === 1 ? 0.08 : 0) : 0.33;
      const r = f ? 0.215 : 0.255;
      const x = sin(a) * r,
        z = -cos(a) * r * 0.8;
      const strip = (w: number, l: number, color: number, out: number, y: number) =>
        q.add(box(w, l, 0.018), color, x * out, y, z * out, gi === 1 ? -0.14 : gi === 0 ? 0.14 : 0, -a, 0);
      if (f) {
        strip(0.1, len, k % 2 ? C.olive : C.leather, 1, -len / 2);
        q.add(new T.ConeGeometry(0.05, 0.11, 3), k % 2 ? C.olive : C.leather, x * 1.04, -len - 0.05, z * 1.04, PI, -a, 0, 1, 1, 0.2);
        strip(0.062, 0.2, C.leatherD, 1.09, -0.1);
        for (let s = 0; s < 2; s++) q.add(ico(0.011, 0), C.bronze, x * 1.15, -0.04 - s * 0.12, z * 1.15);
      } else {
        strip(0.112, len, k % 2 ? C.red : C.redD, 0.92, -len / 2);
        strip(0.114, 0.03, C.silver, 0.94, -len - 0.005);
        strip(0.08, 0.25, C.leather, 1.07, -0.125);
        q.add(new T.ConeGeometry(0.046, 0.06, 4), C.leather, x * 1.09, -0.28, z * 1.09, PI, -a, 0, 1, 1, 0.3);
        for (let s = 0; s < 3; s++) q.add(ico(0.013, 0), C.gold, x * 1.12, -0.05 - s * 0.085, z * 1.12);
      }
    });
    q.mesh(g, mat);
    if (gi < 2) skirt.push(g);
  });

  /* ---- head and helmet ---- */
  const head = group(torso, 0, 0.815);
  p = new Part();
  p.add(ico(0.122, 2), C.skin, 0, -0.005, 0, 0, 0, 0, 0.93, 1.12, 0.98);
  for (const s of [-1, 1]) {
    p.add(box(0.03, 0.014, 0.012), C.silverL, s * 0.042, 0.015, -0.115);
    p.add(box(0.014, 0.014, 0.014), C.eye, s * 0.04, 0.015, -0.118);
    p.add(box(0.042, 0.011, 0.012), C.hair, s * 0.043, 0.04, -0.116, 0, 0, s * 0.12);
  }
  p.add(new T.ConeGeometry(0.018, 0.06, 4), C.skinD, 0, -0.012, -0.124, -0.15);
  p.add(box(0.045, f ? 0.014 : 0.01, 0.012), f ? 0x9a4a44 : C.skinD, 0, -0.06, -0.108);
  const helm = f ? C.silver : C.bronze,
    dome = f ? C.silver : C.silverD;
  p.add(new T.SphereGeometry(0.158, n(18), n(8), 0, PI * 2, 0, PI * 0.43), dome, 0, 0.02, 0.004, 0, 0, 0, 1, 1.12, 1.05);
  p.add(lathe([[0.17, -0.13], [0.15, -0.07], [0.158, 0.02], [0.156, 0.07]], 18, PI + 0.8, PI * 2 - 1.6), helm, 0, 0, 0.004);
  p.add(tor(0.155, 0.012, 28), trim, 0, 0.066, 0.004, PI / 2, 0, 0, 1, 1.05, 1);
  p.add(box(0.026, 0.11, 0.018), helm, 0, 0.022, -0.158);
  for (const s of [-1, 1]) {
    p.add(box(0.062, 0.022, 0.02), trim, s * 0.047, 0.058, -0.152, 0, -s * 0.25, s * 0.1);
    p.add(box(0.05, 0.135, 0.016), helm, s * 0.102, -0.06, -0.112, 0, -s * 0.72, s * 0.14);
    p.add(new T.ConeGeometry(0.025, 0.07, 3), helm, s * 0.084, -0.145, -0.112, PI, -s * 0.72, 0);
    p.add(box(0.008, 0.12, 0.012), trim, s * 0.077, -0.055, -0.14, 0, -s * 0.72, s * 0.14);
    p.add(ico(0.014, 0), trim, s * 0.158, 0.035, 0);
  }
  // crest: a fan of bristles from brow to nape
  const crest = f ? C.black : C.red;
  const tufts = n(22);
  for (let k = 0; k < tufts; k++) {
    const a = -0.95 + (2.85 * k) / (tufts - 1); // angle from straight up, + towards the back
    const h = 0.095 - 0.03 * Math.abs(a - 0.2);
    const r = 0.182 + h / 2;
    p.add(box(0.042, h + 0.02, 0.05), k % 2 ? crest : f ? 0x22222c : C.redD, 0, 0.025 + cos(a) * r * 1.08, sin(a) * r, a);
    p.add(box(0.05, 0.028, 0.045), trim, 0, 0.022 + cos(a) * 0.178 * 1.08, sin(a) * 0.178, a);
  }
  if (f) {
    // long brown hair down the back, and a braid over the shoulder
    for (let k = -4; k <= 4; k++) {
      const len = 0.33 + 0.07 * Math.abs(sin(k * 1.9));
      p.add(cyl(0.034, 0.008, len, 5), k % 2 ? C.hair : 0x4a2c1c, k * 0.031, -0.08 - len / 2, 0.14 + 0.016 * len * 4, -0.2, 0, k * 0.035);
      p.add(ico(0.045, 0), C.hair, k * 0.03, -0.085, 0.108);
    }
    for (let k = 0; k < 11; k++)
      p.add(ico(0.031 - k * 0.0012, 0), k % 2 ? C.hair : 0x55331f, 0.11 + 0.012 * (k % 2) + k * 0.002, -0.1 - k * 0.038, -0.07 - Math.min(k, 7) * 0.022, k, k, 0);
  } else {
    p.add(ico(0.075, 1), 0x6b4a35, 0, -0.07, -0.055, 0, 0, 0, 1.15, 0.6, 0.9);
    p.add(box(0.045, 0.012, 0.012), 0x9a5a4a, 0, -0.064, -0.124);
  }
  p.mesh(head, mat);

  /* ---- cape (legionnaire) ---- */
  const cape = group(torso, 0, 0.53, f ? 0.17 : 0.215);
  cape.rotation.x = -0.21;
  if (!f) {
    const w = detail < 1 ? 6 : 12,
      h = detail < 1 ? 6 : 14;
    const g = new T.PlaneGeometry(1, 1, w, h);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const u = P.getX(i),
        v = 0.5 - P.getY(i);
      const width = 0.48 + 0.34 * v;
      P.setXYZ(i, u * width, -v * 1.02 + (v > 0.99 ? 0.03 * sin(u * 25) : 0), 0.03 - 0.09 * u * u * (1 - v) * 4 * 0.6 + 0.028 * sin(u * 17) * v);
    }
    const q = new Part();
    q.add(g, C.red);
    q.mesh(cape, mat);
  }

  /* ---- shield on the left forearm; oriented by the animator ---- */
  const shield = group(arms[0].el, 0, -0.16, 0);
  p = new Part();
  const R = f ? 0.335 : 0.355,
    face = f ? 0x8b8267 : C.bronze,
    Z = -0.15;
  p.add(cyl(R, R, 0.035, 28), face, 0, 0, Z, PI / 2);
  p.add(new T.CircleGeometry(R * 0.97, n(28)), C.leather, 0, 0, Z + 0.02);
  p.add(tor(R, 0.028, 40), C.bronze, 0, 0, Z - 0.008);
  p.add(tor(R * 0.78, 0.011, 40), C.gold, 0, 0, Z - 0.024);
  p.add(tor(R * 0.3, 0.014, 24), C.gold, 0, 0, Z - 0.028);
  p.add(new T.SphereGeometry(R * 0.22, n(14), n(6), 0, PI * 2, 0, PI / 2), C.gold, 0, 0, Z - 0.015, -PI / 2);
  const spokes = f ? 12 : 8;
  for (let k = 0; k < spokes; k++) {
    const a = (k / spokes) * PI * 2;
    const ray = (r: number, len: number, w: number, color: number) =>
      p.add(new T.ConeGeometry(w, len, 4), color, -sin(a) * r, cos(a) * r, Z - 0.022, 0, PI / 4 * 0, a, 1, 1, 0.3);
    if (f) {
      ray(R * 0.5, R * 0.4, 0.028, C.gold);
      p.add(tor(R * 0.1, 0.008, 10), C.gold, -sin(a) * R * 0.66, cos(a) * R * 0.66, Z - 0.022);
    } else {
      ray(R * 0.5, R * 0.56, 0.042, C.gold);
      p.add(new T.ConeGeometry(0.02, R * 0.3, 4), C.bronzeD, -sin(a + PI / 8) * R * 0.42, cos(a + PI / 8) * R * 0.42, Z - 0.021, 0, 0, a + PI / 8, 1, 1, 0.3);
    }
  }
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * PI * 2;
    p.add(ico(0.016, 0), C.silverD, sin(a) * R * 0.89, cos(a) * R * 0.89, Z - 0.024);
  }
  for (const y of [-0.08, 0.08]) p.add(box(0.2, 0.035, 0.05), C.leatherD, 0, y, Z + 0.045);
  p.mesh(shield, mat);

  /* ---- sword: grip in the right fist, blade along +Y ---- */
  const weapon = group(arms[1].el, 0, -0.29, 0);
  p = new Part();
  p.add(cyl(0.022, 0.022, 0.17, 10, 3), C.leather, 0, 0.005, 0);
  for (let k = 0; k < 4; k++) p.add(tor(0.023, 0.004, 10), C.leatherD, 0, -0.055 + k * 0.038, 0, PI / 2);
  p.add(ico(0.038, 1), C.bronze, 0, -0.1, 0);
  p.add(box(0.21, 0.034, 0.05), C.bronze, 0, 0.105, 0);
  for (const s of [-1, 1]) p.add(ico(0.025, 1), C.gold, s * 0.112, 0.105, 0);
  p.add(ico(0.033, 0), C.gold, 0, 0.11, 0);
  const bl = f ? 0.6 : 0.52,
    bw2 = f ? 0.048 : 0.058;
  const blade = new T.Shape();
  blade.moveTo(-bw2 * 0.85, 0);
  blade.lineTo(-bw2, bl * 0.62);
  blade.lineTo(-bw2 * 0.8, bl * 0.82);
  blade.lineTo(0, bl + 0.14);
  blade.lineTo(bw2 * 0.8, bl * 0.82);
  blade.lineTo(bw2, bl * 0.62);
  blade.lineTo(bw2 * 0.85, 0);
  p.add(new T.ExtrudeGeometry(blade, { depth: 0.006, bevelThickness: 0.009, bevelSize: 0.008, bevelSegments: 1 }), C.steel, 0, 0.12, -0.003);
  p.add(box(0.012, bl * 0.9, 0.03), C.silverD, 0, 0.12 + bl * 0.45, 0);
  p.mesh(weapon, mat);
  const base = new T.Object3D(),
    tip = new T.Object3D();
  base.position.set(0, 0.2, 0);
  tip.position.set(0, 1.18, 0);
  weapon.add(base, tip);

  return skinRig({
    body, hips, torso, head, cape, legs, arms, weapon, base, tip, mat, shield, skirt, hero: true,
    dispose() {
      body.traverse((o) => o instanceof T.Mesh && o.geometry.dispose());
      mat.dispose();
      body.removeFromParent();
    },
  }, true);
}

export function countTris(o: T.Object3D) {
  let n = 0;
  o.traverse((m) => {
    const g = (m as T.Mesh).geometry;
    if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return Math.round(n);
}

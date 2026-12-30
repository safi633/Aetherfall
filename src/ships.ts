/**
 * Three original pirate ships that patrol off the coast: lofted hulls, Verlet
 * cloth sails and flags, lanterns, cannons, wave buoyancy, and a Voronoi
 * break-up when a kraken destroys one.
 */
import * as T from "three";
import { fastNormals } from "./render/normals";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Host, Beast } from "./beast";
import { SEA, shoreR, waveAt } from "./isle";
import { height } from "./world";
import { beam, blocked, findBeach, grounding, halfLength, keelDistance, navigate, PILOTS, turnTo, type Boat, type Solid } from "./shipnav";
import { wear, translucent, tornAlpha } from "./render/surfaces";

const { sin, cos, atan2, hypot, max, min, PI } = Math;
const R = Math.random;

const paint = (g: T.BufferGeometry, hex: number) => {
  const c = new T.Color(hex),
    n = g.attributes.position.count,
    a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = 0.9 + ((i * 37) % 11) / 55;
    a.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute("color", new T.BufferAttribute(a, 3));
  g.deleteAttribute("uv");
  return g.index ? g.toNonIndexed() : g;
};

/** Hull and fittings. +Z is the bow. */
function hullGeo() {
  const parts: T.BufferGeometry[] = [];
  const L = 9,
    NS = 24,
    NR = 10;
  const sec = (i: number, j: number): [number, number, number] => {
    const u = i / NS,
      z = -L + u * 2 * L;
    const beam = 3.1 * Math.pow(max(0, sin(PI * (0.14 + u * 0.86))), 0.62);
    const sheer = 1.5 + 1.5 * Math.pow(max(0, 0.34 - u) / 0.34, 1.3) + 1.0 * Math.pow(max(0, u - 0.76) / 0.24, 1.5);
    const v = j / NR; // -side .. keel .. +side
    const a = (v - 0.5) * PI;
    return [sin(a) * beam, sheer - (sheer + 1.5) * Math.pow(cos(a), 0.8), z];
  };
  const strip = (pts: number[], color: number) => {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    g.computeVertexNormals();
    parts.push(paint(g, color));
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d];
  for (let j = 0; j < NR; j++) {
    const pts: number[] = [];
    for (let i = 0; i < NS; i++) pts.push(...quad(sec(i, j), sec(i, j + 1), sec(i + 1, j + 1), sec(i + 1, j)));
    strip(pts, j === 0 || j === NR - 1 ? 0x8a6231 : j === 1 || j === NR - 2 ? 0x2a1c14 : j % 2 ? 0x4a2f1e : 0x553723);
  }
  const deck: number[] = [];
  for (let i = 0; i < NS; i++) {
    const a = sec(i, 0),
      b = sec(i + 1, 0),
      c = sec(i + 1, NR),
      d = sec(i, NR);
    const low = (p: number[]) => [p[0] * 0.96, p[1] - 0.55, p[2]];
    deck.push(...quad(low(a), low(b), low(c), low(d)));
  }
  strip(deck, 0x9a754a);
  const stern: number[] = [];
  for (let j = 0; j < NR; j++) stern.push(...[0, 3, -L], ...sec(0, j + 1), ...sec(0, j));
  strip(stern, 0x3d2719);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number) => parts.push(paint(new T.BoxGeometry(w, h, d).translate(x, y, z), c));
  box(4.6, 1.5, 3.8, 0, 2.9, -6.6, 0x5c3a24); // sterncastle
  box(5, 0.18, 4.1, 0, 3.75, -6.6, 0x9a754a);
  box(3.8, 0.16, 0.3, 0, 4.5, -8.6, 0xb8872f);
  for (const x of [-1.4, 0, 1.4]) box(0.7, 0.7, 0.12, x, 2.7, -9.05, 0xffc766);
  for (const x of [-2.2, 2.2]) for (let z = -8.3; z < -4.7; z += 0.7) box(0.12, 0.7, 0.12, x, 4.15, z, 0x3d2719);
  const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, c: number, rx = 0, rz = 0) =>
    parts.push(paint(new T.CylinderGeometry(r0, r1, h, 8).rotateX(rx).rotateZ(rz).translate(x, y, z), c));
  for (const [z, h] of [[-3.6, 11], [1, 13.5], [5.4, 10]]) {
    cyl(0.14, 0.26, h, 0, h / 2 + 0.8, z, 0x6e4a2a);
    for (const k of [0.45, 0.86]) cyl(0.08, 0.08, k > 0.5 ? 4.6 : 6.4, 0, h * k + 1, z, 0x5a3b22, 0, PI / 2);
    cyl(0.5, 0.42, 0.5, 0, h * 0.9 + 1.2, z, 0x4a2f1e);
  }
  cyl(0.08, 0.2, 6, 0, 2.9, 11, 0x6e4a2a, 1.15);
  for (const s of [-1, 1]) for (const z of [-3, -0.6, 1.8, 4.2]) {
    cyl(0.17, 0.24, 1.3, s * 2.85, 1.15, z, 0x1c1c22, 0, (s * PI) / 2);
    box(0.5, 0.35, 0.7, s * 2.45, 0.9, z, 0x3d2719);
  }
  return mergeGeometries(parts)!;
}

/** Verlet cloth: a grid with pinned points, pushed by gusting wind. */
function cloth(w: number, h: number, nx: number, ny: number, pin: (i: number, j: number) => boolean, mat: T.Material) {
  const geo = new T.PlaneGeometry(w, h, nx, ny);
  const p = geo.attributes.position as T.BufferAttribute;
  const prev = Float32Array.from(p.array as Float32Array);
  const rest = Float32Array.from(prev);
  const pinned: boolean[] = [];
  const links: [number, number, number][] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      pinned[k] = pin(i, j);
      if (i < nx) links.push([k, k + 1, w / nx]);
      if (j < ny) links.push([k, k + nx + 1, h / ny]);
    }
  const mesh = new T.Mesh(geo, mat);
  mesh.castShadow = true;
  // links as flat arrays: destructuring them inside 43 passes per step allocated hundreds of KB per frame
  const n = links.length,
    LI = Int32Array.from(links, (l) => l[0] * 3),
    LJ = Int32Array.from(links, (l) => l[1] * 3),
    LEN = Float64Array.from(links, (l) => l[2] * 1.02),
    WI = Float32Array.from(links, ([i, j]) => (pinned[i] ? 0 : pinned[j] ? 1 : 0.5)),
    WJ = Float32Array.from(links, ([, j], k) => (pinned[j] ? 0 : 1 - WI[k]));
  const relax = (a: Float32Array, onlyLong: boolean) => {
    for (let k = 0; k < n; k++) {
      const i = LI[k], j = LJ[k];
      const x = a[j] - a[i], y = a[j + 1] - a[i + 1], z = a[j + 2] - a[i + 2];
      const d = Math.sqrt(x * x + y * y + z * z) || 1;
      if (onlyLong && d <= LEN[k]) continue;
      const f = (d - LEN[k]) / d, wi = WI[k], wj = WJ[k];
      a[i] += x * f * wi; a[i + 1] += y * f * wi; a[i + 2] += z * f * wi;
      a[j] -= x * f * wj; a[j + 1] -= y * f * wj; a[j + 2] -= z * f * wj;
    }
  };
  let shared: Float32Array | null = null;
  const step = (dt: number, t: number) => {
    const a = shared ?? (p.array as Float32Array);
    for (let k = 0; k < p.count; k++) {
      if (pinned[k]) continue;
      const o = k * 3;
      for (let c = 0; c < 3; c++) {
        const v = (a[o + c] - prev[o + c]) * 0.97;
        prev[o + c] = a[o + c];
        a[o + c] += v;
      }
      a[o + 2] += (6.5 + 3 * sin(t * 2.3 + rest[o] * 1.7 + rest[o + 1])) * dt * dt;
      a[o + 1] -= 2 * dt * dt;
    }
    for (let it = 0; it < 3; it++) relax(a, false);
    // hard stretch limit: only ever pulls over-long threads back to 4% above rest
    for (let it = 0; it < 40; it++) relax(a, true);
    if (shared) return; // the ship uploads its sail sheet once, after all sails moved
    p.needsUpdate = true;
    geo.computeVertexNormals();
  };
  for (let i = 0; i < 40; i++) step(1 / 30, i / 30);
  return {
    mesh,
    step,
    /** Move into the shared sheet at the sail's place on the ship; the solver only uses differences. */
    attach(view: Float32Array) {
      const o = [mesh.position.x, mesh.position.y, mesh.position.z];
      const a = p.array as Float32Array;
      for (let i = 0; i < a.length; i++) {
        view[i] = a[i] + o[i % 3];
        prev[i] += o[i % 3];
      }
      shared = view;
    },
  };
}

/** One draw call for all of a ship's sails instead of one each. */
function sailSheet(sails: ReturnType<typeof cloth>[], mat: T.Material) {
  const geo = mergeGeometries(sails.map((c) => c.mesh.geometry))!;
  const pos = geo.attributes.position as T.BufferAttribute;
  let at = 0;
  for (const c of sails) {
    const n = c.mesh.geometry.attributes.position.count * 3;
    c.attach((pos.array as Float32Array).subarray(at, at + n));
    at += n;
    c.mesh.geometry.dispose();
  }
  pos.setUsage(T.DynamicDrawUsage);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += 1.5; // room for the billow
  const mesh = new T.Mesh(geo, mat);
  mesh.castShadow = true;
  return {
    mesh,
    update() {
      pos.needsUpdate = true;
      fastNormals(geo);
    },
  };
}

/** Voronoi partition of a surface: each triangle joins its nearest seed. */
function voronoi(geo: T.BufferGeometry, seeds: number) {
  const p = geo.attributes.position,
    c = geo.attributes.color;
  const S = Array.from({ length: seeds }, (_, i) => [(R() - 0.5) * 6, R() * 7 - 1, -9 + ((i + R()) / seeds) * 19]);
  const cells = S.map(() => ({ p: [] as number[], c: [] as number[] }));
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3,
      y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3,
      z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    let best = 0,
      bd = 1e9;
    S.forEach((s, k) => {
      const d = (s[0] - x) ** 2 + (s[1] - y) ** 2 * 0.4 + (s[2] - z) ** 2;
      if (d < bd) { bd = d; best = k; }
    });
    for (let k = i; k < i + 3; k++) {
      cells[best].p.push(p.getX(k), p.getY(k), p.getZ(k));
      cells[best].c.push(c.getX(k), c.getY(k), c.getZ(k));
    }
  }
  return cells.filter((q) => q.p.length).map((q) => {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(q.p, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(q.c, 3));
    g.computeBoundingBox();
    const mid = g.boundingBox!.getCenter(new T.Vector3());
    g.translate(-mid.x, -mid.y, -mid.z);
    g.computeVertexNormals();
    return { g, mid };
  });
}

/** One boat in a save: x, z, yaw, hp, pilot, route angle, lane, timer, beach, seconds since sinking. */
export type BoatSave = number[];

export function createShips(scene: T.Scene, host: Host, solid: Solid = () => false) {
  const hull = hullGeo();
  const wood = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: T.DoubleSide });
  const sailMat = new T.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.95, side: T.DoubleSide, emissive: 0x2a2418 });
  const darkSail = new T.MeshStandardMaterial({ color: 0x2b2428, roughness: 0.95, side: T.DoubleSide });
  const redFlag = new T.MeshStandardMaterial({ color: 0x8f1620, roughness: 0.9, side: T.DoubleSide });
  wear(wood);
  [sailMat, redFlag].forEach((m) => translucent(m));
  translucent(darkSail, 0x9a7a90);
  darkSail.alphaMap = tornAlpha();
  darkSail.alphaTest = 0.5;
  const lanternMat = new T.MeshBasicMaterial({ color: new T.Color(3.2, 1.8, 0.6) });
  const lanterns = mergeGeometries([[-2.3, 4.9, -8.5], [2.3, 4.9, -8.5], [0, 3, 9], [0, 3.4, -4.2]].map(([x, y, z]) => new T.SphereGeometry(0.22, 8, 6).translate(x, y, z)))!;
  const ballGeo = new T.SphereGeometry(0.3, 8, 6);
  const ballMat = new T.MeshStandardMaterial({ color: 0x17171c, emissive: 0xff5a10, emissiveIntensity: 0.6 });
  const lamp = new T.PointLight(0xffa040, 0, 22, 1.4);
  scene.add(lamp);

  // five large and five small ships on autopilot, three small boats moored off the beach for the player
  const FLEET: [number, number, number, boolean][] = [
    [0.45, 1, 30, false], [2.55, 1, 30, false], [4.3, 1, 30, false], [1.35, 1, 46, false], [5.45, 1, 46, false],
    [0.0, 0.46, 17, false], [1.9, 0.46, 17, false], [3.3, 0.46, 17, false], [4.0, 0.46, 19, false], [5.9, 0.46, 17, false],
    [1.2, 0.42, -2.5, true], [2.9, 0.42, -2.5, true], [5.05, 0.42, -2.5, true],
  ];
  const ships = FLEET.map(([angle, size, off, beached], n) => {
    const root = new T.Group();
    const body = new T.Group();
    const hullMesh = new T.Mesh(hull, wood);
    hullMesh.castShadow = true;
    body.add(hullMesh);
    const cloths: ReturnType<typeof cloth>[] = [];
    const sail = (w: number, h: number, y: number, z: number) => {
      const c = cloth(w, h, 8, 6, (i, j) => j === 0 || (j === 6 && (i === 0 || i === 8)), n === 1 ? darkSail : sailMat);
      c.mesh.position.set(0, y, z + 0.25);
      cloths.push(c);
    };
    let mast = 0;
    for (const [z, h] of [[-3.6, 11], [1, 13.5], [5.4, 10]]) {
      sail(5.8, h * 0.34, h * 0.45 + 1 - h * 0.17, z);
      if (size === 1) sail(4.2, h * 0.3, h * 0.86 + 1 - h * 0.15, z);
      mast++;
    }
    const sheet = sailSheet(cloths, n === 1 ? darkSail : sailMat);
    body.add(sheet.mesh);
    const flag = cloth(3, 1.5, 9, 4, (i) => i === 0, n === 1 ? redFlag : darkSail);
    flag.mesh.rotation.y = -PI / 2;
    flag.mesh.position.set(0, 15.4, 2.5);
    body.add(flag.mesh);
    cloths.push(flag);
    body.add(new T.Mesh(lanterns, lanternMat));
    root.add(body);
    root.scale.setScalar(size);
    scene.add(root);
    const rad0 = shoreR(cos(angle), sin(angle)) + off;
    const s = { root, body, cloths, sheet, angle, size, off, auto: !beached, speed: 0, max: size === 1 ? 100 : 60, hp: size === 1 ? 100 : 60, sunk: 0, fire: 3 + (n % 5) * 1.3,
      pieces: [] as { m: T.Mesh; v: T.Vector3; s: T.Vector3 }[], x: cos(angle) * rad0, z: sin(angle) * rad0, yaw: atan2(cos(angle), sin(angle)), y: SEA,
      pilot: (beached ? "moored" : "route") as Boat["pilot"], lane: 0, timer: 0, stuck: 0, cool: 0, spot: 0, spots: [] as Boat["spots"] };
    if (beached) {
      // moor parallel to the shore, as close in as the whole hull still floats
      s.yaw = atan2(-sin(angle), cos(angle));
      let r = shoreR(cos(angle), sin(angle)) - 4;
      while (grounding({ x: cos(angle) * r, z: sin(angle) * r, yaw: s.yaw }, size, solid) > 0 && r < 400) r += 0.5;
      s.x = cos(angle) * (r + 0.3);
      s.z = sin(angle) * (r + 0.3);
    } else {
      // two beaches on each lap; the first is just ahead
      s.spots = [findBeach(angle + 0.12 + (n % 3) * 0.04, size, off, solid), findBeach(angle + PI + 0.12, size, off, solid)];
    }
    return s;
  });
  type Ship = (typeof ships)[number];
  let driven = -1;
  const home = ships.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw, angle: s.angle }));
  /** Back to where the boat started, fit to sail. */
  const rehome = (i: number) => {
    const s = ships[i];
    Object.assign(s, home[i], { pilot: s.auto ? "route" : "moored", lane: 0, timer: 0, stuck: 0, cool: 0, spot: 0, speed: 0 });
  };
  const mend = (s: Ship) => {
    s.pieces.forEach((q) => { s.root.remove(q.m); q.m.geometry.dispose(); });
    s.pieces.length = 0;
    s.body.visible = true;
    s.sunk = 0;
    s.hp = s.max;
  };

  /* harpoon: a heavy bolt on a visible line */
  const harpoon = new T.Mesh(new T.ConeGeometry(0.14, 1.6, 6).rotateX(PI / 2), new T.MeshStandardMaterial({ color: 0xc8ccd4, metalness: 0.8, roughness: 0.3 }));
  const lineGeo = new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]);
  const line = new T.Line(lineGeo, new T.LineBasicMaterial({ color: 0x8a7050 }));
  line.frustumCulled = false;
  harpoon.visible = line.visible = false;
  scene.add(harpoon, line);
  const hv = new T.Vector3();
  let hlife = 0, cannonCool = 0, harpoonCool = 0;

  const balls = Array.from({ length: 16 }, () => {
    const m = new T.Mesh(ballGeo, ballMat);
    m.visible = false;
    scene.add(m);
    return { m, v: new T.Vector3(), life: 0 };
  });
  const flash = new T.Mesh(new T.SphereGeometry(0.9, 8, 6), new T.MeshBasicMaterial({ color: new T.Color(5, 2.6, 0.8), transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false }));
  flash.visible = false;
  scene.add(flash);
  let flashT = 0,
    clothAcc = 0;

  function place(s: Ship, t: number) {
    const L = 7 * s.size;
    // buoyancy from the four ends of the hull
    const fx = sin(s.yaw),
      fz = cos(s.yaw);
    const bow = waveAt(s.x + fx * L, s.z + fz * L, t),
      aft = waveAt(s.x - fx * L, s.z - fz * L, t),
      port = waveAt(s.x + fz * 2.5, s.z - fx * 2.5, t),
      star = waveAt(s.x - fz * 2.5, s.z + fx * 2.5, t);
    s.y = SEA + (bow + aft + port + star) / 4;
    s.root.position.set(s.x, s.y + 0.35 * s.size, s.z);
    s.root.rotation.y = s.yaw;
    s.body.rotation.set(-atan2(bow - aft, 2 * L) * 0.35, 0, atan2(port - star, 5 * s.size) * 0.28);
  }

  function breakUp(s: Ship, quiet = false) {
    s.sunk = 0.001;
    s.body.visible = false;
    if (!quiet) {
      host.sfx.crate();
      host.sfx.slam();
    }
    for (const { g, mid } of voronoi(hull, 16)) {
      const m = new T.Mesh(g, wood);
      m.position.copy(mid);
      s.root.add(m);
      s.pieces.push({ m, v: new T.Vector3(mid.x * 0.6 + (R() - 0.5) * 3, 2 + R() * 4, mid.z * 0.25 + (R() - 0.5) * 3), s: new T.Vector3(R() - 0.5, R() - 0.5, R() - 0.5) });
    }
  }

  function shootBall(from: T.Vector3, tx: number, ty: number, tz: number, time: number) {
    const b = balls.find((q) => q.life <= 0);
    if (!b) return false;
    b.m.position.copy(from);
    b.v.set((tx - from.x) / time, (ty - from.y) / time + 4.9 * time, (tz - from.z) / time);
    b.life = time + 1;
    b.m.visible = true;
    flash.position.copy(from);
    flashT = 0.12;
    host.sfx.tone(70, 0.5, "sawtooth", 0.18, 0.3);
    host.sfx.loud(); // own cannon
    return true;
  }
  const muzzle = new T.Vector3();

  return {
    ships,
    get driven() { return driven; },
    /** Index of the boat whose hull is within reach of (x, y, z), or -1. */
    boardable(x: number, y: number, z: number) {
      let best = -1,
        near = 3.4;
      for (let i = 0; i < ships.length; i++) {
        const s = ships[i];
        if (s.sunk || y > s.y + 2.5 + 3 * s.size) continue;
        const d = keelDistance(x, z, s, halfLength(s)) - beam(s);
        if (d < near) (near = d), (best = i);
      }
      return best;
    },
    board(i: number) {
      driven = i;
      ships[i].speed = 0;
      ships[i].pilot = "helm";
    },
    /** An autopilot boat goes back to its route; a player boat stays where it was left. */
    leave() {
      const s = ships[driven];
      if (s) {
        s.speed = 0;
        s.stuck = 0;
        s.pilot = s.auto ? "back" : "moored";
      }
      driven = -1;
    },
    /** False far out, where the current would sweep a swimmer away. */
    canLeave(i: number) {
      const s = ships[i];
      return hypot(s.x, s.z) - shoreR(s.x, s.z) < 50;
    },
    /** Where the helmsman stands. */
    helm(i: number): [number, number, number] {
      const s = ships[i];
      const back = s.size === 1 ? 6.4 : 1.6;
      return [s.x - sin(s.yaw) * back, s.y + (s.size === 1 ? 4.2 : 0.95), s.z - cos(s.yaw) * back];
    },
    /** A safe place to step off: the nearest dry ground beside the hull, else the water alongside. */
    exitSpot(i: number): [number, number, boolean] {
      const s = ships[i],
        fx = sin(s.yaw), fz = cos(s.yaw), B = beam(s), L = halfLength(s);
      const free = (x: number, z: number) =>
        !solid(x, z, 0.6) && ships.every((o) => o.sunk || keelDistance(x, z, o, halfLength(o)) > beam(o) + 0.4);
      for (const dry of [true, false])
        for (let out = 0.9; out < (dry ? 7.5 : 14); out += 0.9)
          for (const along of [0, 0.5, -0.5, 1, -1, 1.45, -1.45])
            for (const side of [1, -1]) {
              const d = Math.abs(along) > 1 ? side * (out - 0.9) : side * (B + out);
              const x = s.x + fx * along * L + fz * d, z = s.z + fz * along * L - fx * d, h = height(x, z);
              if (dry ? h > SEA - 0.55 && h < SEA + 3.5 && free(x, z) : h <= SEA - 0.55 && free(x, z)) return [x, z, dry];
            }
      return [s.x + fz * (B + 2), s.z - fx * (B + 2), false];
    },
    /** Throttle and rudder. No part of the hull can be driven onto land or into another ship. */
    steer(dt: number, throttle: number, turn: number) {
      const s = ships[driven];
      if (!s) return;
      s.speed += (throttle * (throttle > 0 ? (s.size === 1 ? 9 : 13) : 5) - s.speed) * min(1, dt * 0.9);
      const yaw = s.yaw - turn * dt * (s.size === 1 ? 0.7 : 1.1);
      const dx = sin(yaw) * s.speed * dt, dz = cos(yaw) * s.speed * dt;
      const pen = grounding(s, s.size, solid);
      const ok = (p: { x: number; z: number; yaw: number }) => grounding(p, s.size, solid) <= pen + 1e-6 && !blocked(s, p, ships);
      const full = { x: s.x + dx, z: s.z + dz, yaw };
      if (ok(full)) Object.assign(s, full);
      else {
        const straight = { x: s.x + sin(s.yaw) * s.speed * dt, z: s.z + cos(s.yaw) * s.speed * dt, yaw: s.yaw };
        const spin = { x: s.x, z: s.z, yaw };
        // turning against a bank or hull also eases away from it, so a boat can always work itself free
        const ease = [1, -1].map((k) => ({ x: s.x + cos(s.yaw) * k * dt * 1.5 * Math.abs(turn), z: s.z - sin(s.yaw) * k * dt * 1.5 * Math.abs(turn), yaw }));
        if (ok(straight)) Object.assign(s, straight);
        else {
          s.speed = 0;
          if (ok(spin)) s.yaw = yaw;
          else if (turn) Object.assign(s, ease.find(ok) ?? {});
        }
      }
      const r = hypot(s.x, s.z), lim = shoreR(s.x, s.z) + 75;
      if (r > lim) {
        s.x *= lim / r;
        s.z *= lim / r;
        host.say("The current will not let you sail further", 1.5);
      }
    },
    snapshot(): BoatSave[] {
      const n = (v: number) => Math.round(v * 100) / 100;
      return ships.map((s) => [n(s.x), n(s.z), n(turnTo(0, s.yaw, PI)), n(s.hp), PILOTS.indexOf(s.pilot), n(turnTo(0, s.angle, PI)), n(s.lane), n(s.timer), s.spot, n(s.sunk)]);
    },
    restore(data: BoatSave[]) {
      data.slice(0, ships.length).forEach((d, i) => {
        const s = ships[i];
        const [x, z, yaw, hp, pilot, angle, lane, timer, spot, sunk] = d;
        let p = PILOTS[pilot] ?? s.pilot;
        if (p === "held" || (p === "helm" && i !== driven)) p = s.auto ? "back" : "moored";
        if (!s.auto && p !== "moored" && p !== "helm") p = "moored";
        Object.assign(s, { x, z, yaw, angle, lane, timer, pilot: p, spot: s.spots[spot] ? spot : 0, hp: min(s.max, hp), stuck: 0, cool: 15 });
        if (sunk > 0) {
          breakUp(s, true);
          s.sunk = min(59, sunk);
        }
      });
    },
    /** Player weapons, aimed along (dx, dz); nearby monsters in that direction are tracked. */
    /** Menu cinematic: hold one ship beside a kraken, then put everything back. */
    stage(i: number, x: number, z: number) {
      const s = ships[i];
      if (s.sunk) return;
      s.pilot = "held";
      s.x = x;
      s.z = z;
      s.hp = 52;
    },
    unstage(i: number) {
      mend(ships[i]);
      rehome(i);
    },
    fireWeapon(kind: "cannon" | "harpoon", dx: number, dz: number, targets: Beast[]) {
      const s = ships[driven];
      if (!s) return;
      let aim: T.Vector3 | null = null, best = 0.82;
      for (const k of targets) {
        if (k.dead) continue;
        for (const q of k.hitSpheres()) {
          const ex = q.p.x - s.x, ez = q.p.z - s.z, d = hypot(ex, ez);
          const dot = (ex * dx + ez * dz) / (d || 1);
          if (d < 70 && dot > best) { best = dot; aim = q.p.clone(); }
        }
      }
      muzzle.set(s.x + dx * 2, s.y + 2.2, s.z + dz * 2);
      const p = aim ?? new T.Vector3(s.x + dx * 40, SEA, s.z + dz * 40);
      if (kind === "cannon") {
        if (cannonCool > 0) return;
        cannonCool = 1.1;
        shootBall(muzzle, p.x, p.y, p.z, max(0.6, muzzle.distanceTo(p) / 34));
      } else {
        if (harpoonCool > 0) return;
        harpoonCool = 2.4;
        harpoon.position.copy(muzzle);
        hv.subVectors(p, muzzle).normalize().multiplyScalar(48);
        hlife = 1.3;
        harpoon.lookAt(p);
        host.sfx.tone(220, 0.25, "square", 0.14, 0.4);
      }
    },
    damage(i: number, d: number) {
      const s = ships[i];
      if (s.sunk) return;
      s.hp = max(0, s.hp - d);
      if (s.hp <= 0) {
        breakUp(s);
        host.say("A ship breaks apart!", 3);
      }
    },
    /** Pushes a swimmer out of a hull. Returns the corrected position or null. */
    push(x: number, y: number, z: number): [number, number] | null {
      for (const s of ships) {
        if (s.sunk || y > s.y + 2.5 * s.size || hypot(x - s.x, z - s.z) > 12 * s.size) continue;
        const fx = sin(s.yaw),
          fz = cos(s.yaw);
        const half = 7.6 * s.size, beam = 3.1 * s.size;
        const along = max(-half, min(half, (x - s.x) * fx + (z - s.z) * fz));
        const cx = s.x + fx * along,
          cz = s.z + fz * along,
          d = hypot(x - cx, z - cz);
        if (d < beam && d > 0.001) return [cx + ((x - cx) / d) * beam, cz + ((z - cz) / d) * beam];
      }
      return null;
    },
    update(dt: number, t: number, px: number, pz: number, night: number, targets: Beast[]) {
      lanternMat.color.setRGB(1, 0.56, 0.19).multiplyScalar(0.7 + 3 * night);
      clothAcc += dt;
      const simulate = clothAcc >= 1 / 30 - 1e-6; // fixed 30 Hz step at any frame rate
      let best: Ship | null = null,
        bd = 70;
      cannonCool -= dt;
      harpoonCool -= dt;
      if (hlife > 0) {
        hlife -= dt;
        harpoon.position.addScaledVector(hv, dt);
        for (const k of targets)
          if (!k.dead && hlife > 0 && k.hitSpheres().some((q) => q.p.distanceTo(harpoon.position) < q.r + 0.8)) {
            k.damage(34);
            hlife = 0;
          }
        const s = ships[driven];
        const p = lineGeo.attributes.position;
        if (s) p.setXYZ(0, s.x, s.y + 2, s.z);
        p.setXYZ(1, harpoon.position.x, harpoon.position.y, harpoon.position.z);
        p.needsUpdate = true;
      }
      harpoon.visible = line.visible = hlife > 0;
      for (let i = 0; i < ships.length; i++) {
        const s = ships[i];
        if (s.sunk) {
          s.sunk += dt;
          for (const q of s.pieces) {
            q.v.y -= 7 * dt;
            if (q.m.position.y < 0) q.v.multiplyScalar(1 - 1.8 * dt);
            q.m.position.addScaledVector(q.v, dt);
            q.m.rotation.x += q.s.x * dt * 2;
            q.m.rotation.z += q.s.z * dt * 2;
          }
          if (s.sunk > 60) {
            mend(s);
            rehome(i);
          }
          continue;
        }
        navigate(s, min(dt, 0.1), ships, solid);
        place(s, t);
        const d = hypot(px - s.x, pz - s.z);
        s.root.visible = d < 260; // distance culling
        if (d < bd) { bd = d; best = s; }
        if (simulate && d < (i === driven ? Infinity : !s.auto ? 90 : 110)) {
          for (let k = 0; k < s.cloths.length; k++) s.cloths[k].step(1 / 30, t + i);
          s.sheet.update();
        }
        if (i === driven || !s.auto) continue;
        s.fire -= dt;
        const foe = targets.find((k) => !k.dead && k.engaged && hypot(k.pos.x - s.x, k.pos.z - s.z) < 55);
        const b = balls.find((q) => q.life <= 0);
        if (foe && b && s.fire <= 0) {
          s.fire = 4 + R() * 2;
          const T1 = 1.3;
          b.m.position.set(s.x, s.y + 2, s.z);
          b.v.set((foe.pos.x + (R() - 0.5) * 6 - s.x) / T1, (foe.pos.y + 2 - s.y - 2) / T1 + 4.9 * T1, (foe.pos.z + (R() - 0.5) * 6 - s.z) / T1);
          b.life = 2.4;
          b.m.visible = true;
          flash.position.copy(b.m.position);
          flashT = 0.12;
          if (d < 90) host.sfx.tone(70, 0.5, "sawtooth", 0.18 * (1 - d / 100), 0.3);
        }
      }
      if (simulate) clothAcc = Math.min(1 / 30, clothAcc - 1 / 30); // keep the remainder, never spiral
      for (const b of balls) {
        if (b.life <= 0) continue;
        b.life -= dt;
        b.v.y -= 9.8 * dt;
        b.m.position.addScaledVector(b.v, dt);
        for (const k of targets)
          if (!k.dead && b.life > 0 && k.hitSpheres().some((s) => s.p.distanceTo(b.m.position) < s.r + 1)) {
            k.damage(8);
            b.life = 0;
            flash.position.copy(b.m.position);
            flashT = 0.2;
          }
        if (b.m.position.y < SEA - 0.5) b.life = 0;
        b.m.visible = b.life > 0;
      }
      flashT -= dt;
      flash.visible = flashT > 0;
      lamp.intensity = best ? 18 * night : 0;
      if (best) lamp.position.set(best.x, best.y + 6, best.z);
    },
    reset() {
      driven = -1;
      ships.forEach((s, i) => {
        mend(s);
        rehome(i);
      });
    },
    dispose() {
      hull.dispose();
      [wood, sailMat, darkSail, redFlag, lanternMat, ballMat].forEach((m) => m.dispose());
    },
  };
}

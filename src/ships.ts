/**
 * Three original pirate ships that patrol off the coast: lofted hulls, Verlet
 * cloth sails and flags, lanterns, cannons, wave buoyancy, and a Voronoi
 * break-up when a kraken destroys one.
 */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Host, Beast } from "./beast";
import { SEA, shoreR, waveAt } from "./isle";
import { height } from "./world";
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
  const step = (dt: number, t: number) => {
    const a = p.array as Float32Array;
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
    for (let it = 0; it < 3; it++)
      for (const [i, j, len] of links) {
        const x = a[j * 3] - a[i * 3],
          y = a[j * 3 + 1] - a[i * 3 + 1],
          z = a[j * 3 + 2] - a[i * 3 + 2];
        const d = Math.sqrt(x * x + y * y + z * z) || 1;
        const f = (d - len * 1.02) / d;
        const wi = pinned[i] ? 0 : pinned[j] ? 1 : 0.5,
          wj = pinned[j] ? 0 : 1 - wi;
        a[i * 3] += x * f * wi; a[i * 3 + 1] += y * f * wi; a[i * 3 + 2] += z * f * wi;
        a[j * 3] -= x * f * wj; a[j * 3 + 1] -= y * f * wj; a[j * 3 + 2] -= z * f * wj;
      }
    // hard stretch limit: only ever pulls over-long threads back to 4% above rest
    for (let it = 0; it < 40; it++)
      for (const [i, j, len] of links) {
        const x = a[j * 3] - a[i * 3],
          y = a[j * 3 + 1] - a[i * 3 + 1],
          z = a[j * 3 + 2] - a[i * 3 + 2];
        const d = Math.sqrt(x * x + y * y + z * z);
        if (d <= len * 1.02) continue;
        const f = (d - len * 1.02) / d;
        const wi = pinned[i] ? 0 : pinned[j] ? 1 : 0.5,
          wj = pinned[j] ? 0 : 1 - wi;
        a[i * 3] += x * f * wi; a[i * 3 + 1] += y * f * wi; a[i * 3 + 2] += z * f * wi;
        a[j * 3] -= x * f * wj; a[j * 3 + 1] -= y * f * wj; a[j * 3 + 2] -= z * f * wj;
      }
    p.needsUpdate = true;
    geo.computeVertexNormals();
  };
  for (let i = 0; i < 40; i++) step(1 / 30, i / 30);
  return { mesh, step };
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

export function createShips(scene: T.Scene, host: Host) {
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

  // five large and five small ships on autopilot, three small boats beached for the player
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
      body.add(c.mesh);
      cloths.push(c);
    };
    let mast = 0;
    for (const [z, h] of [[-3.6, 11], [1, 13.5], [5.4, 10]]) {
      sail(5.8, h * 0.34, h * 0.45 + 1 - h * 0.17, z);
      if (size === 1) sail(4.2, h * 0.3, h * 0.86 + 1 - h * 0.15, z);
      mast++;
    }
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
    return { root, body, cloths, angle, size, off, beached, speed: 0, max: size === 1 ? 100 : 60, hp: size === 1 ? 100 : 60, sunk: 0, fire: 3 + (n % 5) * 1.3,
      pieces: [] as { m: T.Mesh; v: T.Vector3; s: T.Vector3 }[], x: cos(angle) * rad0, z: sin(angle) * rad0, yaw: atan2(cos(angle), sin(angle)), y: SEA };
  });
  type Ship = (typeof ships)[number];
  let driven = -1;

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

  function place(s: Ship, t: number, dt: number, idx: number) {
    if (!s.beached && idx !== driven) {
      const dx = cos(s.angle), dz = sin(s.angle);
      const rad = shoreR(dx, dz) + s.off;
      s.angle += (dt * (s.size === 1 ? 2.2 : 3.4)) / rad;
      s.x = dx * rad;
      s.z = dz * rad;
      const rn = shoreR(cos(s.angle + 0.02), sin(s.angle + 0.02)) + s.off;
      s.yaw = atan2(cos(s.angle + 0.02) * rn - s.x, sin(s.angle + 0.02) * rn - s.z);
    }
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
    s.body.rotation.set(-atan2(bow - aft, 2 * L), 0, atan2(port - star, 5 * s.size) * 0.8);
  }

  function breakUp(s: Ship) {
    s.sunk = 0.001;
    s.body.visible = false;
    host.sfx.crate();
    host.sfx.slam();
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
    /** Index of a boardable beached boat within reach, or -1. */
    boardable(x: number, z: number) {
      return ships.findIndex((s) => s.beached && !s.sunk && hypot(x - s.x, z - s.z) < 6.5);
    },
    board(i: number) {
      driven = i;
      ships[i].speed = 0;
    },
    leave() {
      if (driven >= 0) ships[driven].speed = 0;
      driven = -1;
    },
    /** Throttle and rudder. The hull stops in shallows and the sea current turns it back. */
    steer(dt: number, throttle: number, turn: number) {
      const s = ships[driven];
      if (!s) return;
      s.speed += (throttle * (throttle > 0 ? 13 : 5) - s.speed) * min(1, dt * 0.9);
      s.yaw -= turn * dt * 1.1;
      const nx = s.x + sin(s.yaw) * s.speed * dt, nz = s.z + cos(s.yaw) * s.speed * dt;
      const ahead = s.speed >= 0 ? 3.5 : -3.5;
      const depth = SEA - height(nx + sin(s.yaw) * ahead, nz + cos(s.yaw) * ahead);
      if (depth > 0.35 || depth > SEA - height(s.x + sin(s.yaw) * ahead, s.z + cos(s.yaw) * ahead)) {
        s.x = nx;
        s.z = nz;
      } else s.speed = 0;
      const r = hypot(s.x, s.z), lim = shoreR(s.x, s.z) + 75;
      if (r > lim) {
        s.x *= lim / r;
        s.z *= lim / r;
        host.say("The current will not let you sail further", 1.5);
      }
    },
    /** Player weapons, aimed along (dx, dz); nearby monsters in that direction are tracked. */
    /** Menu cinematic: hold one ship beside a kraken, then put everything back. */
    stage(i: number, x: number, z: number) {
      const s = ships[i];
      if (s.sunk) return;
      s.beached = true;
      s.x = x;
      s.z = z;
      s.hp = 52;
    },
    unstage(i: number) {
      const s = ships[i];
      s.beached = false;
      s.pieces.forEach((q) => { s.root.remove(q.m); q.m.geometry.dispose(); });
      s.pieces.length = 0;
      s.body.visible = true;
      s.sunk = 0;
      s.hp = s.max;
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
            s.pieces.forEach((q) => { s.root.remove(q.m); q.m.geometry.dispose(); });
            s.pieces.length = 0;
            s.body.visible = true;
            s.sunk = 0;
            s.hp = s.max;
            if (s.beached) {
              const r = shoreR(cos(s.angle), sin(s.angle)) + s.off;
              s.x = cos(s.angle) * r;
              s.z = sin(s.angle) * r;
              s.yaw = atan2(cos(s.angle), sin(s.angle));
            }
          }
          continue;
        }
        place(s, t, dt, i);
        const d = hypot(px - s.x, pz - s.z);
        s.root.visible = d < 260; // distance culling
        if (d < bd) { bd = d; best = s; }
        if (i === driven || s.beached) { if (i === driven || d < 90) s.cloths.forEach((c) => simulate && c.step(1 / 30, t + i)); continue; }
        if (simulate && d < 110) s.cloths.forEach((c) => c.step(1 / 30, t + i));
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
      ships.forEach((s) => (s.sunk ? (s.sunk = 61) : (s.hp = s.max)));
    },
    dispose() {
      hull.dispose();
      [wood, sailMat, darkSail, redFlag, lanternMat, ballMat].forEach((m) => m.dispose());
    },
  };
}

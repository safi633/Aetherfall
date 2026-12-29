/**
 * The hero's verlet cloth cape (moved here from extras.ts and repaired).
 * - top row pinned to the shoulders in the torso's own frame, so it follows lean, twist and roll
 * - fixed 1/120 s steps, anchor interpolated between frames: same motion at 30, 60 or 120 FPS
 * - hard stretch limit after relaxation, damping, particle speed cap
 * - carried with the character (translation and turning); reset on teleport and hero change
 * - back, hips, legs and shield colliders that always push towards the back
 */
import * as T from "three";
import { fastNormals } from "./normals";
import type { Rig } from "../models";

export const CAPE_STEP = 1 / 120;
const W = 6, H = 9, REST = 0.108, N = (W + 1) * (H + 1), MID = W >> 1;
const widthAt = (j: number) => (0.5 + 0.22 * (j / H)) / W;
const STRETCH = 1.025, SPEED_CAP = 5, CARRY = 0.86;

function texture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 192;
  const d = c.getContext("2d")!;
  d.fillStyle = "#7d1420";
  d.fillRect(0, 0, 128, 192);
  for (let i = 0; i < 2500; i++) {
    d.fillStyle = Math.random() > 0.5 ? "rgba(255,120,110,0.07)" : "rgba(30,0,0,0.12)";
    d.fillRect(Math.random() * 128, Math.random() * 192, 2, 5);
  }
  d.strokeStyle = "#d9a93c";
  d.lineWidth = 6;
  d.strokeRect(5, -8, 118, 195);
  d.translate(64, 80);
  d.rotate(Math.PI / 4);
  d.strokeRect(-19, -19, 38, 38);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

export type CapeEnv = { grounded: boolean; swimming: boolean; wind: number };

type Capsule = { a: T.Vector3; b: T.Vector3; r: number };

export function createCape(scene: T.Scene) {
  const geo = new T.PlaneGeometry(1, 1, W, H);
  const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ map: texture(), roughness: 0.9, side: T.DoubleSide, emissive: 0x1a0204 }));
  mesh.name = "cape";
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);

  const vecs = (n: number) => Array.from({ length: n }, () => new T.Vector3());
  const P = vecs(N), prev = vecs(N);
  const pin = vecs(W + 1), pinPrev = vecs(W + 1), pinNow = vecs(W + 1);
  const caps: Capsule[] = Array.from({ length: 8 }, () => ({ a: new T.Vector3(), b: new T.Vector3(), r: 0.1 }));
  const shield = { on: false, c: new T.Vector3(), n: new T.Vector3(), r: 0.33 };
  const back = new T.Vector3(), up = new T.Vector3(), flat = new T.Vector3();
  const shift = new T.Vector3(), moved = new T.Vector3(), v = new T.Vector3(), w = new T.Vector3(), rel = new T.Vector3();
  let ready = false, acc = 0, yawPrev = 0, clock = 0;

  /** Read the shoulders and colliders from the posed skeleton. */
  function sample(rig: Rig) {
    rig.body.updateWorldMatrix(true, true);
    const tm = rig.torso.matrixWorld;
    const o = rig.cape.position;
    for (let i = 0; i <= W; i++) {
      const across = (i / W - 0.5) * 0.5;
      pinNow[i].set(across, o.y - Math.abs(across) * 0.08, o.z + 0.015 - across * across * 0.35).applyMatrix4(tm);
    }
    back.setFromMatrixColumn(tm, 2).normalize();
    up.setFromMatrixColumn(tm, 1).normalize();
    flat.copy(back).setY(0);
    if (flat.lengthSq() < 1e-4) flat.set(0, 0, 1);
    flat.normalize();
    let c = 0;
    const cap = (m: T.Matrix4, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) => {
      const k = caps[c++];
      k.a.set(ax, ay, az).applyMatrix4(m);
      k.b.set(bx, by, bz).applyMatrix4(m);
      k.r = r;
    };
    const depth = Math.max(0.11, o.z - 0.055);
    for (const s of [-1, 1]) cap(tm, s * 0.11, 0.04, 0, s * 0.13, 0.46, 0, depth); // back
    cap(rig.hips.matrixWorld, -0.1, -0.02, 0, 0.1, -0.02, 0, 0.17); // pelvis
    cap(rig.hips.matrixWorld, -0.1, 0.12, 0, 0.1, 0.12, 0, 0.15);
    for (const l of rig.legs) {
      const hm = l.hip.matrixWorld, km = l.knee.matrixWorld;
      const k = caps[c++];
      k.a.setFromMatrixPosition(hm);
      k.b.setFromMatrixPosition(km);
      k.r = 0.125;
      cap(km, 0, 0, 0, 0, -0.4, -0.02, 0.11);
    }
    const s = rig.shield; // on the arm, or slung on the back while swimming
    shield.on = !!s;
    if (s) {
      shield.c.setFromMatrixPosition(s.matrixWorld);
      shield.n.setFromMatrixColumn(s.matrixWorld, 2).normalize();
      // the face sits forward of the strap point
      if (s.parent !== rig.torso) shield.c.addScaledVector(shield.n, -0.1);
      if (shield.n.dot(back) < 0) shield.n.negate();
    }
  }

  function collide(friction: boolean) {
    for (let k = W + 1; k < N; k++) {
      const p = P[k];
      for (const c of caps) {
        v.subVectors(c.b, c.a);
        w.copy(p).sub(c.a);
        const h = Math.max(0, Math.min(1, w.dot(v) / (v.lengthSq() || 1)));
        rel.copy(w).addScaledVector(v, -h);
        const d2 = rel.lengthSq();
        if (d2 >= c.r * c.r) continue;
        const rb = rel.dot(back);
        const s = -rb + Math.sqrt(Math.max(0, rb * rb + c.r * c.r - d2));
        p.addScaledVector(back, s);
        if (friction) prev[k].addScaledVector(back, s * 0.9);
      }
      if (shield.on) {
        w.copy(p).sub(shield.c);
        const axial = w.dot(shield.n);
        if (axial > -0.14 && axial < 0.05 && w.lengthSq() - axial * axial < shield.r * shield.r) {
          p.addScaledVector(shield.n, 0.05 - axial);
          if (friction) prev[k].addScaledVector(shield.n, 0.05 - axial);
        }
      }
      // never wraps round to the chest or flips over the head: stay behind and below the shoulders
      if (up.y > 0.6) {
        const top = pin[MID].y - Math.floor(k / (W + 1)) * REST * 0.22;
        if (p.y > top) p.y = top;
        const behind = (p.x - pin[MID].x) * flat.x + (p.z - pin[MID].z) * flat.z;
        const need = 0.01 + 0.05 * Math.min(1, k / N);
        if (behind < need) p.addScaledVector(flat, need - behind);
      }
    }
  }

  function link(a: number, b: number, rest: number, stiff: number) {
    v.subVectors(P[b], P[a]);
    const l = v.length() || 1e-6;
    v.multiplyScalar(((l - rest) / l) * stiff);
    if (a <= W) P[b].sub(v);
    else P[a].addScaledVector(v, 0.5), P[b].addScaledVector(v, -0.5);
  }

  /** Move `k` so that it is no further than `max` from `from`. */
  function limit(from: number, k: number, max: number) {
    v.subVectors(P[k], P[from]);
    const l = v.length();
    if (l > max) P[k].copy(P[from]).addScaledVector(v, max / l);
  }
  function clampAll() {
    for (let j = 1; j <= H; j++) {
      const row = j * (W + 1), m = widthAt(j) * STRETCH;
      for (let i = 0; i <= W; i++) limit(row + i - W - 1, row + i, REST * STRETCH);
      for (let i = MID + 1; i <= W; i++) limit(row + i - 1, row + i, m);
      for (let i = MID - 1; i >= 0; i--) limit(row + i + 1, row + i, m);
      for (let i = 0; i <= W; i++) limit(row + i - W - 1, row + i, REST * STRETCH);
    }
  }

  function step(env: CapeEnv) {
    const h = CAPE_STEP;
    clock += h;
    const g = env.swimming ? 1.6 : 9.8;
    const damp = Math.max(0, 1 - (env.swimming ? 7 : 3) * h);
    const cap = SPEED_CAP * h;
    // air drag towards the wind, as seen from the moving character
    const drag = Math.min(1, (env.swimming ? 3.5 : 1.15) * h);
    const ax = (flat.x * env.wind * 0.6) * h - shift.x, ay = -shift.y * 0.35, az = (flat.z * env.wind * 0.6) * h - shift.z;
    for (let j = 1; j <= H; j++)
      for (let i = 0; i <= W; i++) {
        const k = j * (W + 1) + i, p = P[k];
        v.subVectors(p, prev[k]).multiplyScalar(damp);
        v.x += (ax - v.x) * drag;
        v.y += (ay - v.y) * drag;
        v.z += (az - v.z) * drag;
        const s = v.length();
        if (s > cap) v.multiplyScalar(cap / s);
        prev[k].copy(p);
        p.add(v);
        p.y -= g * h * h;
        const flutter = 0.7 + Math.sin(clock * 3.2 + i * 0.9 + j * 0.55) * (0.5 + env.wind * 0.35) + Math.sin(clock * 7 + j) * 0.12 * env.wind;
        // falling: the rising air lifts it out behind instead of straight up
        p.addScaledVector(flat, (flutter + Math.max(0, -shift.y / h) * 0.9) * h * h);
      }
  }

  function solve(env: CapeEnv, floor: number) {
    for (let i = 0; i <= W; i++) P[i].copy(pin[i]), prev[i].copy(pin[i]);
    for (let it = 0; it < 5; it++)
      for (let j = 0; j <= H; j++)
        for (let i = 0; i <= W; i++) {
          const k = j * (W + 1) + i;
          if (j > 0 && i < W) link(k, k + 1, widthAt(j), 0.9);
          if (j < H) link(k, k + W + 1, REST, 1);
          // bend resistance keeps the shape: no crumpling or folding into a rope
          if (j > 0 && i < W - 1) link(k, k + 2, widthAt(j) * 2, 0.15);
          if (j < H - 1) link(k, k + 2 * (W + 1), REST * 2, 0.08);
          if (j > 0 && i === 0) link(k, k + W, widthAt(j) * W, 0.08);
        }
    collide(true);
    clampAll();
    collide(false);
    clampAll();
    if (env.grounded) for (let k = W + 1; k < N; k++) if (P[k].y < floor) P[k].y = floor;
  }

  /** Hang straight down behind the shoulders and settle, so nothing snaps into view. */
  function reset(env: CapeEnv, floor: number) {
    for (let i = 0; i <= W; i++) pin[i].copy(pinNow[i]), pinPrev[i].copy(pinNow[i]);
    for (let j = 0; j <= H; j++)
      for (let i = 0; i <= W; i++) {
        const k = j * (W + 1) + i;
        P[k].copy(pinNow[i]).addScaledVector(flat, j * 0.022);
        P[k].x += (pinNow[i].x - pinNow[MID].x) * 0.44 * (j / H);
        P[k].z += (pinNow[i].z - pinNow[MID].z) * 0.44 * (j / H);
        P[k].y -= j * REST * 0.97;
        prev[k].copy(P[k]);
      }
    shift.set(0, 0, 0);
    for (let n = 0; n < 40; n++) {
      step(env);
      solve(env, floor);
    }
    for (let k = 0; k < N; k++) prev[k].copy(P[k]);
    acc = 0;
    yawPrev = Math.atan2(flat.x, flat.z);
    ready = true;
  }

  function write() {
    const a = geo.attributes.position;
    for (let k = 0; k < N; k++) a.setXYZ(k, P[k].x, P[k].y, P[k].z);
    a.needsUpdate = true;
    fastNormals(geo);
  }

  return {
    mesh,
    /** Call after teleports, respawns and hero changes. */
    reset() {
      ready = false;
    },
    update(rig: Rig, dt: number, env: CapeEnv) {
      rig.cape.visible = false; // the rigid stand-in is never drawn for the hero
      if (rig.cape.children.length === 0) {
        mesh.visible = ready = false;
        return;
      }
      mesh.visible = rig.body.visible; // hidden while blinking, but it keeps simulating
      sample(rig);
      const floor = rig.body.position.y + 0.03;
      if (!ready || pinNow[MID].distanceToSquared(pinPrev[MID]) > 2.25) {
        reset(env, floor);
        write();
        return;
      }
      acc += Math.min(dt, 0.1);
      const n = Math.floor(acc / CAPE_STEP + 1e-4);
      if (n <= 0) return;
      acc = Math.max(0, acc - n * CAPE_STEP);
      const yaw = Math.atan2(flat.x, flat.z);
      let turn = yaw - yawPrev;
      turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
      yawPrev = yaw;
      moved.subVectors(pinNow[MID], pinPrev[MID]);
      // carry the cloth along and round with the character, once, so it agrees with the colliders
      const cos = Math.cos(turn * CARRY), sin = Math.sin(turn * CARRY);
      const from = pinPrev[MID], to = pinNow[MID];
      for (let k = W + 1; k < N; k++)
        for (const q of [P[k], prev[k]]) {
          const x = q.x - from.x, z = q.z - from.z;
          q.x = to.x + x * cos + z * sin - moved.x * (1 - CARRY);
          q.z = to.z - x * sin + z * cos - moved.z * (1 - CARRY);
          q.y += moved.y * CARRY;
        }
      for (let i = 0; i <= W; i++) pin[i].copy(pinNow[i]);
      shift.copy(moved).divideScalar(n);
      for (let s = 0; s < n; s++) {
        step(env);
        solve(env, floor);
      }
      for (let i = 0; i <= W; i++) pinPrev[i].copy(pinNow[i]);
      write();
    },
    /** Shape check used by the tests. */
    stats() {
      let stretch = 0, minColumn = 9, maxColumn = 0, minSpan = 9, minWidth = 9, inside = 0, deepest = 0;
      for (let j = 0; j <= H; j++)
        for (let i = 0; i <= W; i++) {
          const k = j * (W + 1) + i;
          if (i < W) stretch = Math.max(stretch, P[k].distanceTo(P[k + 1]) / widthAt(j));
          if (j < H) stretch = Math.max(stretch, P[k].distanceTo(P[k + W + 1]) / REST);
        }
      for (let i = 0; i <= W; i++) {
        let len = 0;
        for (let j = 0; j < H; j++) len += P[j * (W + 1) + i].distanceTo(P[(j + 1) * (W + 1) + i]);
        minColumn = Math.min(minColumn, len / (H * REST));
        maxColumn = Math.max(maxColumn, len / (H * REST));
        minSpan = Math.min(minSpan, P[i].distanceTo(P[H * (W + 1) + i]) / (H * REST));
      }
      for (let j = 1; j <= H; j++) minWidth = Math.min(minWidth, P[j * (W + 1)].distanceTo(P[j * (W + 1) + W]) / (widthAt(j) * W));
      for (let k = W + 1; k < N; k++)
        for (const c of caps) {
          v.subVectors(c.b, c.a);
          w.copy(P[k]).sub(c.a);
          const h = Math.max(0, Math.min(1, w.dot(v) / (v.lengthSq() || 1)));
          const depth = c.r - w.addScaledVector(v, -h).length();
          if (depth > 0.04) inside++;
          deepest = Math.max(deepest, depth);
        }
      return { ready, visible: mesh.visible, stretch, minColumn, maxColumn, minSpan, minWidth, inside, deepest, pinned: ready ? P[MID].distanceTo(pinNow[MID]) : 0 };
    },
    /** Points for drawing a side view in the tests: [back distance, height] per grid point. */
    profile() {
      return P.map((p) => [(p.x - P[MID].x) * flat.x + (p.z - P[MID].z) * flat.z, p.y - P[MID].y, (p.x - P[MID].x) * flat.z - (p.z - P[MID].z) * flat.x]);
    },
  };
}

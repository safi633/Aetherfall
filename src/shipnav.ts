/**
 * Where boats may go: route following, beach visits, return to route, and keeping hulls off land and
 * off each other. Pure logic (no rendering), so it can be tested by stepping it.
 */
import { SEA, shoreR } from "./isle";
import { height } from "./world";

const { sin, cos, atan2, hypot, max, min, abs, PI } = Math;

/** route: patrolling · in / wait / turn / out: a beach visit · back: rejoining the route · moored: stays put ·
 *  helm: the player is steering · held: posed by the menu cinematic. */
export const PILOTS = ["route", "in", "wait", "turn", "out", "back", "moored", "helm", "held"] as const;
export type Pilot = (typeof PILOTS)[number];
export type Pose = { x: number; z: number; yaw: number };
export type Boat = Pose & {
  size: number;
  off: number;
  auto: boolean;
  sunk: number;
  angle: number;
  lane: number;
  pilot: Pilot;
  timer: number;
  stuck: number;
  cool: number;
  spot: number;
  spots: { a: number; r: number }[];
};
export type Solid = (x: number, z: number, r: number) => boolean;

export const DRAFT = 0.35;
export const BEACH_WAIT = 8;
const CLEAR = 1.0;
export const halfLength = (s: { size: number }) => 7.6 * s.size;
export const beam = (s: { size: number }) => 3.1 * s.size;
const cruise = (s: Boat) => (s.size === 1 ? 2.2 : 3.4);
export const turnTo = (a: number, b: number, k: number) => {
  let d = ((b - a + PI) % (2 * PI)) - PI;
  if (d < -PI) d += 2 * PI;
  return a + max(-k, min(k, d));
};
const angleGap = (a: number, b: number) => abs(turnTo(0, b - a, PI));

/** Distance from a point to the keel line of a hull at `p`. */
export function keelDistance(x: number, z: number, p: Pose, half: number) {
  const fx = sin(p.yaw),
    fz = cos(p.yaw);
  const t = max(-half, min(half, (x - p.x) * fx + (z - p.z) * fz));
  return hypot(x - p.x - fx * t, z - p.z - fz * t);
}
/** Open water between two hulls (negative = overlapping). */
export function hullGap(p: Pose, size: number, o: Boat) {
  const ha = 7.6 * size,
    hb = halfLength(o);
  let d = 1e9;
  for (let i = -2; i <= 2; i++) {
    d = min(d, keelDistance(p.x + sin(p.yaw) * ha * i * 0.5, p.z + cos(p.yaw) * ha * i * 0.5, o, hb));
    d = min(d, keelDistance(o.x + sin(o.yaw) * hb * i * 0.5, o.z + cos(o.yaw) * hb * i * 0.5, p, ha));
  }
  return d - 3.1 * size - beam(o);
}

// bow, stern, quarters and sides of the hull, in hull lengths and beams
const SAMPLES: [number, number][] = [[0, 1.18], [0, -1.18], [0.7, 0.75], [-0.7, 0.75], [1, 0], [-1, 0], [0.85, -0.7], [-0.85, -0.7], [0, 0]];
/** 0 when the whole hull floats clear; larger the further it is into land or rock. */
export function grounding(p: Pose, size: number, solid: Solid) {
  const fx = sin(p.yaw),
    fz = cos(p.yaw),
    L = 7.6 * size,
    B = 3.1 * size;
  let pen = 0;
  for (const [side, along] of SAMPLES) {
    const x = p.x + fx * along * L + fz * side * B,
      z = p.z + fz * along * L - fx * side * B;
    pen += max(0, DRAFT - (SEA - height(x, z)));
    if (solid(x, z, 0.3)) pen += 1;
  }
  return pen;
}

/** True if moving `s` to `p` would bring it into (or further into) another hull. */
export function blocked(s: Boat, p: Pose, fleet: Boat[]) {
  for (const o of fleet) {
    if (o === s || o.sunk || hypot(o.x - p.x, o.z - p.z) > 28) continue;
    const g = hullGap(p, s.size, o);
    if (g < CLEAR && g < hullGap(s, s.size, o) - 1e-4) return true;
  }
  return false;
}

const ringRadius = (s: Boat, a: number) => shoreR(cos(a), sin(a)) + s.off;
const onRing = (s: Boat, a: number, lane: number): Pose => {
  const r = ringRadius(s, a) + lane,
    r2 = ringRadius(s, a + 0.02) + lane;
  return { x: cos(a) * r, z: sin(a) * r, yaw: atan2(cos(a + 0.02) * r2 - cos(a) * r, sin(a + 0.02) * r2 - sin(a) * r) };
};

/** Nearest the shore a ship can come, bow first, along bearing `a` (distance of its centre from the middle). */
function beachRadius(a: number, size: number, off: number, solid: Solid) {
  const dx = cos(a),
    dz = sin(a),
    yaw = atan2(-dx, -dz);
  let r = shoreR(dx, dz) + off,
    best = 0;
  for (; r > 40; r -= 0.5) {
    // the ship turns round here, so the hull must clear the bottom at every heading
    let clear = true;
    for (let k = 0; k < 16 && clear; k++) clear = grounding({ x: dx * r, z: dz * r, yaw: yaw + (k * PI) / 8 }, size * 1.04, solid) === 0;
    if (!clear) break;
    best = r;
  }
  return best;
}
/** A good beach near bearing `a`: the one where the bow gets closest to the sand. */
export function findBeach(a: number, size: number, off: number, solid: Solid) {
  let pick = { a, r: 0 },
    score = 1e9;
  for (let k = 0; k < 15; k++) {
    const b = a + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.035;
    const r = beachRadius(b, size, off, solid);
    const gap = r - shoreR(cos(b), sin(b)) - 9 * size;
    if (r && gap + k * 0.15 < score) (score = gap + k * 0.15), (pick = { a: b, r });
  }
  return pick;
}

const busy = (s: Boat) => s.pilot === "in" || s.pilot === "wait" || s.pilot === "turn" || s.pilot === "out";

/** Is a hull at `p` in the water a visiting ship `c` needs: from its route to its beach, with room to turn? */
function inZone(p: Pose, size: number, c: Boat) {
  const spot = c.spots[c.spot],
    dx = cos(spot.a),
    dz = sin(spot.a),
    far = ringRadius(c, spot.a),
    keep = 9 * c.size + 3.1 * size + 1.5;
  for (let i = -1; i <= 1; i++) {
    const x = p.x + sin(p.yaw) * 7.6 * size * i,
      z = p.z + cos(p.yaw) * 7.6 * size * i,
      t = max(spot.r, min(far, x * dx + z * dz));
    if (hypot(x - dx * t, z - dz * t) < keep) return true;
  }
  return false;
}
/** Others may not move into a visitor's water (those already inside move on out of it). */
const reserved = (s: Boat, p: Pose, fleet: Boat[]) =>
  fleet.some((c) => c !== s && busy(c) && hypot(c.x - p.x, c.z - p.z) < 75 && inZone(p, s.size, c) && !inZone(s, s.size, c));

/** Autopilot for one boat. The position is only ever changed to a pose that does not overlap another hull. */
export function navigate(s: Boat, dt: number, fleet: Boat[], solid: Solid) {
  if (s.sunk || s.pilot === "moored" || s.pilot === "helm" || s.pilot === "held") return;
  const v = cruise(s);
  const go = (p: Pose) => {
    if (blocked(s, p, fleet)) return false;
    s.x = p.x;
    s.z = p.z;
    s.yaw = p.yaw;
    return true;
  };

  if (s.pilot === "route") {
    s.cool -= dt;
    const step = (dir: number, lane: number) => {
      const a = s.angle + (dir * dt * v) / ringRadius(s, s.angle);
      const q = onRing(s, a, lane);
      if (reserved(s, q, fleet) || !go({ x: q.x, z: q.z, yaw: turnTo(s.yaw, q.yaw, dt * 0.9) })) return false;
      s.angle = a;
      s.lane = lane;
      return true;
    };
    // beach visit: start when passing the bearing, once no other ship is in the water it needs
    for (let i = 0; i < s.spots.length; i++) {
      const spot = s.spots[i];
      if (s.cool > 0 || !spot.r || abs(s.lane) > 0.5 || angleGap(s.angle, spot.a) > (1.5 * dt * v) / ringRadius(s, s.angle) + 0.004) continue;
      const me = { ...s, spot: i };
      const free = fleet.every((o) => o === s || o.sunk || (!(busy(o) && angleGap(o.spots[o.spot].a, spot.a) < 0.45) && !inZone(o, o.size, me)));
      if (free) (s.pilot = "in"), (s.spot = i), (s.stuck = 0), (s.timer = 0);
      else if ((s.timer += dt) < 25) return; // heave to for a moment
      else (s.cool = 30), (s.timer = 0);
      return;
    }
    // drift back to the usual lane when there is room
    const home = s.lane > 0 ? max(0, s.lane - dt * 0.5) : min(0, s.lane + dt * 0.5);
    if (step(1, home) || step(1, s.lane)) s.stuck = 0;
    else {
      s.stuck += dt;
      // something is parked on the route: go round it outside, or back off so that it can pass
      if (s.stuck > 4 && !step(1, min(18, s.lane + dt * 2)) && !step(0, min(18, s.lane + dt * 2)) && s.stuck > 8) step(-1, s.lane);
      if (s.stuck > 30) s.stuck = 4;
    }
    return;
  }

  if (s.pilot === "back") {
    const a = atan2(s.z, s.x),
      r = hypot(s.x, s.z),
      ring = ringRadius(s, a);
    if (abs(r - ring) < 2.5) {
      s.pilot = "route";
      s.angle = a;
      s.lane = r - ring;
      s.stuck = 0;
      s.cool = 20;
      return;
    }
    // inshore: head straight out to sea first; far out: head in; then join the ring ahead
    const ta = abs(r - ring) > 10 ? a : a + 0.12,
      tr = ringRadius(s, ta);
    let want = atan2(cos(ta) * tr - s.x, sin(ta) * tr - s.z);
    if (s.stuck > 3) want += (s.stuck % 16 < 8 ? 1 : -1) * 1.4;
    const yaw = turnTo(s.yaw, want, dt * 0.7),
      speed = v * max(0.25, cos(turnTo(0, want - yaw, PI))),
      pen = grounding(s, s.size, solid);
    const tries: Pose[] = [
      { x: s.x + sin(yaw) * speed * dt, z: s.z + cos(yaw) * speed * dt, yaw },
      { x: s.x, z: s.z, yaw },
      { x: s.x - sin(s.yaw) * v * 0.6 * dt, z: s.z - cos(s.yaw) * v * 0.6 * dt, yaw: s.yaw },
      // last resort, straight out to sea
      { x: s.x + cos(a) * v * 0.6 * dt, z: s.z + sin(a) * v * 0.6 * dt, yaw: s.yaw },
    ];
    let moved = -1;
    for (let i = 0; i < tries.length && moved < 0; i++)
      if ((i < 2 || s.stuck > 2) && grounding(tries[i], s.size, solid) <= pen + 1e-6 && go(tries[i])) moved = i;
    if (moved === 0) s.stuck = max(0, s.stuck - dt * 0.5);
    else s.stuck += dt;
    return;
  }

  // the beach visit, along one bearing
  const spot = s.spots[s.spot],
    dx = cos(spot.a),
    dz = sin(spot.a),
    r = hypot(s.x, s.z),
    inward = atan2(-dx, -dz);
  if (s.pilot === "in") {
    const yaw = turnTo(s.yaw, inward, dt * 0.8);
    const facing = max(0, cos(turnTo(0, inward - yaw, PI)));
    const next = max(spot.r, r - v * facing * max(0.25, min(1, (r - spot.r) / 8)) * dt);
    if (go({ x: dx * next, z: dz * next, yaw })) s.stuck = 0;
    else s.stuck += dt;
    if (next - spot.r < 0.05 && abs(turnTo(0, inward - yaw, PI)) < 0.05) (s.pilot = "wait"), (s.timer = BEACH_WAIT), (s.stuck = 0);
    else if (s.stuck > 12) (s.pilot = "back"), (s.stuck = 0); // way blocked (a parked boat): give up on this visit
  } else if (s.pilot === "wait") {
    if ((s.timer -= dt) <= 0) s.pilot = "turn";
  } else if (s.pilot === "turn") {
    const out = inward + PI;
    if (go({ x: s.x, z: s.z, yaw: turnTo(s.yaw, out, dt * 0.6) })) s.stuck = 0;
    else if ((s.stuck += dt) > 12) (s.pilot = "back"), (s.stuck = 0);
    if (abs(turnTo(0, out - s.yaw, PI)) < 0.02) s.pilot = "out";
  } else {
    const ring = ringRadius(s, spot.a),
      left = ring - r;
    const q = onRing(s, spot.a, 0);
    // swing onto the route's heading over the last few metres
    const yaw = turnTo(s.yaw, left < 6 ? q.yaw : inward + PI, dt * 0.7);
    // never slower than a creep: where the coast bends, the route heading can point well off the bearing
    const next = min(ring, r + v * max(0.3, cos(turnTo(0, inward + PI - yaw, PI)) * 0.7 + 0.3) * dt);
    if (go({ x: dx * next, z: dz * next, yaw })) s.stuck = 0;
    else if ((s.stuck += dt) > 12) (s.pilot = "back"), (s.stuck = 0);
    if (ring - next < 0.05) (s.pilot = "route"), (s.angle = spot.a), (s.lane = 0), (s.cool = 40), (s.stuck = 0);
  }
}

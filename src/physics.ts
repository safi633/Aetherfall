/**
 * Lightweight kinematic collision world.
 *
 * Solids are vertical cylinders (trees, rocks, towers, pillars) and
 * yaw-rotated boxes (walls, floors, stairs, platforms). A uniform grid keeps
 * queries cheap. The terrain is an analytic height-field. Anything whose top is
 * within `step` of the character's feet is a walkable surface, anything higher
 * is a wall – which gives stairs, ledges, platforms and ceilings for free.
 */
import { height, hypot, abs, min, sin, cos, clamp } from "./world";

export type Collider = {
  t: 0 | 1 | 2;
  /** ramps only: surface height at the low end and ascent direction along z */
  lo?: number;
  dir?: 1 | -1;
  x: number;
  z: number;
  r: number;
  hx: number;
  hz: number;
  c: number;
  s: number;
  y0: number;
  y1: number;
  on: boolean;
  br: number;
  stamp: number;
  tag?: string;
  ref?: unknown;
};

const CELL = 8;
const key = (ix: number, iz: number) => (ix + 512) * 1024 + (iz + 512);

export class Physics {
  grid = new Map<number, Collider[]>();
  count = 0;
  private stamp = 0;
  private list: Collider[] = [];
  px = 0;
  pz = 0;

  cyl(x: number, z: number, r: number, y0: number, y1: number, tag?: string) {
    return this.insert({
      t: 0, x, z, r, hx: 0, hz: 0, c: 1, s: 0, y0, y1, on: true, br: r, stamp: 0, tag,
    });
  }
  /** Box centred at x,z with half sizes hx,hz. `yaw` is a three.js rotation.y. */
  box(x: number, z: number, hx: number, hz: number, yaw: number, y0: number, y1: number, tag?: string) {
    const a = -yaw;
    return this.insert({
      t: 1, x, z, r: 0, hx, hz, c: cos(a), s: sin(a), y0, y1, on: true,
      br: hypot(hx, hz), stamp: 0, tag,
    });
  }
  /** Solid wedge: a smooth walkable slope from `y0` rising to `y1` along z. */
  ramp(x: number, z: number, hx: number, hz: number, dir: 1 | -1, y0: number, y1: number) {
    return this.insert({ t: 2, x, z, r: 0, hx, hz, c: 1, s: 0, y0: y0 - 0.05, y1, lo: y0, dir, on: true, br: hypot(hx, hz), stamp: 0 });
  }
  /** Height of a collider's top surface at (x,z). */
  top(c: Collider, _x: number, z: number) {
    if (c.t !== 2) return c.y1;
    const k = clamp(((z - c.z) * c.dir! + c.hz) / (2 * c.hz));
    return c.lo! + (c.y1 - c.lo!) * k;
  }
  private insert(c: Collider) {
    const x0 = Math.floor((c.x - c.br) / CELL),
      x1 = Math.floor((c.x + c.br) / CELL),
      z0 = Math.floor((c.z - c.br) / CELL),
      z1 = Math.floor((c.z + c.br) / CELL);
    for (let i = x0; i <= x1; i++)
      for (let j = z0; j <= z1; j++) {
        const k = key(i, j);
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(c);
      }
    this.count++;
    return c;
  }
  /** Switch every collider with this tag on or off (shattered boulders). */
  setTag(tag: string, on: boolean) {
    this.grid.forEach((a) => a.forEach((c) => c.tag === tag && (c.on = on)));
  }
  near(x: number, z: number, r: number) {
    const out = this.list;
    out.length = 0;
    const st = ++this.stamp;
    const x0 = Math.floor((x - r) / CELL),
      x1 = Math.floor((x + r) / CELL),
      z0 = Math.floor((z - r) / CELL),
      z1 = Math.floor((z + r) / CELL);
    for (let i = x0; i <= x1; i++)
      for (let j = z0; j <= z1; j++) {
        const a = this.grid.get(key(i, j));
        if (!a) continue;
        for (let n = 0; n < a.length; n++) {
          const c = a[n];
          if (c.stamp !== st) {
            c.stamp = st;
            out.push(c);
          }
        }
      }
    return out;
  }
  contains(c: Collider, x: number, z: number, m: number) {
    const dx = x - c.x,
      dz = z - c.z;
    if (c.t === 0) return dx * dx + dz * dz <= (c.r + m) * (c.r + m);
    const lx = dx * c.c + dz * c.s,
      lz = -dx * c.s + dz * c.c;
    return abs(lx) <= c.hx + m && abs(lz) <= c.hz + m;
  }
  /** Push circle (x,z,r) out of collider. Result in px/pz. */
  private push(c: Collider, x: number, z: number, r: number) {
    const dx = x - c.x,
      dz = z - c.z;
    if (c.t === 0) {
      const d = hypot(dx, dz),
        m = c.r + r;
      if (d >= m) return false;
      if (d < 1e-6) {
        this.px = c.x + m;
        this.pz = c.z;
      } else {
        this.px = c.x + (dx / d) * m;
        this.pz = c.z + (dz / d) * m;
      }
      return true;
    }
    const lx = dx * c.c + dz * c.s,
      lz = -dx * c.s + dz * c.c;
    const cx = clamp(lx, -c.hx, c.hx),
      cz = clamp(lz, -c.hz, c.hz);
    const ex = lx - cx,
      ez = lz - cz,
      d2 = ex * ex + ez * ez;
    if (d2 >= r * r) return false;
    let nx: number, nz: number;
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2);
      nx = cx + (ex / d) * r;
      nz = cz + (ez / d) * r;
    } else {
      const penx = c.hx - abs(lx),
        penz = c.hz - abs(lz);
      if (penx < penz) {
        nx = (lx < 0 ? -1 : 1) * (c.hx + r);
        nz = lz;
      } else {
        nx = lx;
        nz = (lz < 0 ? -1 : 1) * (c.hz + r);
      }
    }
    this.px = c.x + nx * c.c - nz * c.s;
    this.pz = c.z + nx * c.s + nz * c.c;
    return true;
  }
  /** Is a body at (x,z) with given feet height overlapping any wall? */
  overlaps(x: number, z: number, r: number, feet: number, head: number, step: number, tol = 0.03) {
    const l = this.near(x, z, r + 0.2);
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (!c.on || this.top(c, x, z) <= feet + step || c.y0 >= feet + head) continue;
      if (this.push(c, x, z, r - tol)) return true;
    }
    return false;
  }
  /** Move a circle from (ox,oz) to (nx,nz) sliding along walls. */
  slide(ox: number, oz: number, nx: number, nz: number, r: number, feet: number, head: number, step: number, out: { x: number; z: number; hit: boolean }) {
    let x = nx,
      z = nz,
      hit = false;
    for (let it = 0; it < 4; it++) {
      let moved = false;
      const l = this.near(x, z, r + 0.1);
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (!c.on || this.top(c, x, z) <= feet + step || c.y0 >= feet + head) continue;
        if (this.push(c, x, z, r)) {
          x = this.px;
          z = this.pz;
          moved = hit = true;
        }
      }
      if (!moved) break;
    }
    if (hit && this.overlaps(x, z, r, feet, head, step, 0.06) && !this.overlaps(ox, oz, r, feet, head, step, 0.06)) {
      x = ox;
      z = oz;
    }
    out.x = x;
    out.z = z;
    out.hit = hit;
  }
  /** Highest support below/near the feet. */
  groundAt(x: number, z: number, feet: number, step: number) {
    let g = height(x, z);
    const l = this.near(x, z, 0.4);
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (!c.on) continue;
      const y = this.top(c, x, z);
      if (y > feet + step || y <= g) continue;
      if (this.contains(c, x, z, c.t === 2 ? 0.02 : 0.1)) g = y;
    }
    return g;
  }
  /** Lowest solid underside above the head. */
  ceilingAt(x: number, z: number, feet: number, head: number) {
    let ce = Infinity;
    const l = this.near(x, z, 0.4);
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (!c.on || c.y0 < feet + head - 0.08 || c.y0 >= ce) continue;
      if (this.contains(c, x, z, 0.22)) ce = c.y0;
    }
    return ce;
  }
  solidAt(x: number, y: number, z: number) {
    if (y < height(x, z)) return true;
    const l = this.near(x, z, 0.1);
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c.on && y > c.y0 && y < this.top(c, x, z) && this.contains(c, x, z, 0)) return true;
    }
    return false;
  }
  /** Returns fraction [0,1] of the segment that is free (1 = clear). */
  rayFree(ax: number, ay: number, az: number, bx: number, by: number, bz: number, stepLen = 0.3) {
    const len = hypot(bx - ax, by - ay, bz - az);
    const n = Math.max(1, Math.ceil(len / stepLen));
    // gather the nearby colliders once for the whole segment, then test each sample against them
    const l = this.near((ax + bx) / 2, (az + bz) / 2, Math.max(Math.abs(bx - ax), Math.abs(bz - az)) / 2 + 0.1);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
      if (y < height(x, z)) return (i - 1) / n;
      for (let k = 0; k < l.length; k++) {
        const c = l[k];
        if (c.on && y > c.y0 && this.contains(c, x, z, 0) && y < this.top(c, x, z)) return (i - 1) / n;
      }
    }
    return 1;
  }
  /** Nearest enabled collider containing point (for breakables etc.) */
  inRange(x: number, z: number, r: number) {
    return this.near(x, z, r);
  }
}

export type MoverCfg = {
  r: number;
  head: number;
  step: number;
  gravity: number;
  accGround: number;
  accAir: number;
};
export const PLAYER_CFG: MoverCfg = { r: 0.38, head: 1.8, step: 0.5, gravity: 19, accGround: 16, accAir: 3.2 };

/** Kinematic character: gravity, jumping, slopes, stairs, wall sliding. */
export class Mover {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  grounded = false;
  airTime = 0;
  coyote = 0;
  noSnap = 0;
  impact = 0; // set on the frame of landing (downward speed)
  bumped = false;
  private o = { x: 0, z: 0, hit: false };
  constructor(public cfg: MoverCfg = PLAYER_CFG) {}
  place(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = this.vy = this.vz = 0;
    this.grounded = false;
    this.airTime = 0;
  }
  jump(v: number) {
    this.vy = v;
    this.grounded = false;
    this.noSnap = 0.12;
    this.coyote = 0;
  }
  update(w: Physics, dt: number, tvx: number, tvz: number, accelScale = 1) {
    const c = this.cfg;
    this.impact = 0;
    const a = (this.grounded ? c.accGround : c.accAir) * accelScale;
    const k = min(1, a * dt);
    this.vx += (tvx - this.vx) * k;
    this.vz += (tvz - this.vz) * k;
    // horizontal, sub-stepped so thin walls can't be tunnelled
    const dist = hypot(this.vx, this.vz) * dt;
    const n = Math.max(1, Math.ceil(dist / 0.22));
    const sx = this.x,
      sz = this.z;
    this.bumped = false;
    for (let i = 0; i < n; i++) {
      const ox = this.x,
        oz = this.z;
      w.slide(ox, oz, ox + (this.vx * dt) / n, oz + (this.vz * dt) / n, c.r, this.y, c.head, c.step, this.o);
      this.x = this.o.x;
      this.z = this.o.z;
      if (this.o.hit) this.bumped = true;
    }
    if (this.bumped && dt > 0) {
      // remove only the velocity component that points into the wall we were pushed out of
      const ex = this.x - sx - this.vx * dt,
        ez = this.z - sz - this.vz * dt,
        el = hypot(ex, ez);
      if (el > 1e-5) {
        const nx = ex / el,
          nz = ez / el,
          dot = this.vx * nx + this.vz * nz;
        if (dot < 0) {
          this.vx -= dot * nx;
          this.vz -= dot * nz;
        }
      }
    }
    // vertical
    this.noSnap -= dt;
    this.vy = Math.max(-48, this.vy - c.gravity * dt);
    const g = w.groundAt(this.x, this.z, this.y, c.step);
    let ny = this.y + this.vy * dt;
    if (this.vy > 0) {
      const ce = w.ceilingAt(this.x, this.z, this.y, c.head);
      if (ny + c.head > ce) {
        ny = ce - c.head;
        this.vy = 0;
      }
    }
    if (ny <= g && this.vy <= 0) {
      if (!this.grounded) this.impact = -this.vy;
      ny = g;
      this.vy = 0;
      this.grounded = true;
    } else if (this.grounded && this.vy <= 0 && this.y - g <= 0.5 && this.noSnap <= 0) {
      ny = g;
      this.vy = 0;
    } else {
      this.grounded = false;
    }
    this.y = ny;
    if (this.grounded) {
      this.airTime = 0;
      this.coyote = 0.1;
    } else {
      this.airTime += dt;
      this.coyote -= dt;
    }
  }
}

/**
 * Procedural animation for the articulated knight rig.
 * One Animator per character; the game feeds it a small state description and
 * it blends smoothly between idle / walk / run / jump / fall / land / attack
 * combos / block / hit / cast / spring / death.
 */
import * as T from "three";
import { type Rig } from "./models";
import { PI, sin, cos, max, min, clamp } from "./world";

type Pose = {
  tx: number; ty: number; tz: number; // torso
  hx: number; hy: number; // head
  lh0: number; lk0: number; lh1: number; lk1: number; // legs (hip, knee flexion)
  a0x: number; a0z: number; e0: number; // left arm
  a1x: number; a1z: number; e1: number; // right (sword) arm
  sw: number; swz: number; swy: number; // absolute sword pitch, roll, and in-hand twist
  rz: number; rx: number; rootY: number; hipZ: number; // root
};
type K = keyof Pose;

const IDLE: Pose = {
  tx: 0.03, ty: 0, tz: 0, hx: 0, hy: 0,
  lh0: 0.07, lk0: 0.1, lh1: -0.07, lk1: 0.1,
  a0x: 0.12, a0z: 0.08, e0: 0.45,
  a1x: 0.62, a1z: 0.05, e1: 1.05,
  sw: -0.78, swz: -0.08, swy: 0,
  rz: 0, rx: 0, rootY: 0, hipZ: 0,
};
const KEYS = Object.keys(IDLE) as K[];
const P = (o: Partial<Pose>): Pose => ({ ...IDLE, ...o });

/** Attack keyframes [u, pose]. Strike window is ~[0.38,0.62] of each swing. */
const COMBOS: [number, Pose][][] = [
  [
    [0, P({})],
    [0.3, P({ ty: -0.95, tx: 0.0, a1x: 1.3, a1z: 0.85, e1: 0.9, sw: -1.25, lh0: 0.4, lh1: -0.3, a0x: 0.4, a0z: -0.4 })],
    [0.5, P({ ty: 1.0, tx: 0.16, a1x: 1.5, a1z: 0.12, e1: 0.2, sw: -1.55, lh0: -0.3, lh1: 0.5, lk1: 0.35, a0x: 0.2, a0z: -0.8 })],
    [0.72, P({ ty: 0.8, tx: 0.12, a1x: 1.45, a1z: 0.1, e1: 0.3, sw: -1.5, lh0: -0.2, lh1: 0.4, a0z: -0.6 })],
    [1, P({})],
  ],
  [
    [0, P({})],
    [0.28, P({ ty: 0.95, tx: 0.1, a1x: 1.2, a1z: -0.4, e1: 0.8, sw: -1.5, lh1: 0.45, lh0: -0.3, a0x: 0.4, a0z: -0.2 })],
    [0.48, P({ ty: -1.05, tx: 0.22, a1x: 1.55, a1z: 0.9, e1: 0.15, sw: -1.55, lh0: 0.45, lh1: -0.3, lk0: 0.3, a0x: 0.3, a0z: -0.2 })],
    [0.72, P({ ty: -0.85, tx: 0.2, a1x: 1.5, a1z: 0.8, e1: 0.2, sw: -1.5, lh0: 0.4, lh1: -0.25 })],
    [1, P({})],
  ],
  [
    [0, P({})],
    [0.34, P({ tx: -0.28, ty: -0.2, a1x: 2.85, a1z: 0.2, e1: 0.7, sw: 0.55, a0x: 2.4, e0: 0.6, a0z: -0.3, lh0: -0.2, lh1: 0.35, lk1: 0.3 })],
    [0.52, P({ tx: 0.5, ty: 0.25, a1x: 1.15, a1z: 0.05, e1: 0.1, sw: -1.95, a0x: 1.2, e0: 0.2, a0z: -0.1, lh0: 0.75, lk0: 0.45, lh1: -0.55, lk1: 0.3 })],
    [0.8, P({ tx: 0.42, ty: 0.2, a1x: 1.15, a1z: 0.05, e1: 0.15, sw: -1.95, a0x: 1.1, e0: 0.25, lh0: 0.7, lk0: 0.45, lh1: -0.5, lk1: 0.3 })],
    [1, P({})],
  ],
];
// about 25% faster than the original [0.5, 0.5, 0.78]
export const SWING_TIME = [0.4, 0.4, 0.62];
export const HIT_WINDOW: [number, number][] = [
  [0.36, 0.64],
  [0.34, 0.62],
  [0.46, 0.68],
];

const ease = (t: number) => t * t * (3 - 2 * t);
const _q = new T.Quaternion(),
  _d = new T.Quaternion(),
  _e = new T.Euler();

function sample(frames: [number, Pose][], u: number): Pose {
  for (let i = 1; i < frames.length; i++) {
    if (u <= frames[i][0]) {
      const [t0, a] = frames[i - 1],
        [t1, b] = frames[i];
      const k = ease(clamp((u - t0) / (t1 - t0)));
      const out = {} as Pose;
      for (const key of KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
      return out;
    }
  }
  return frames[frames.length - 1][1];
}

export type AnimState = {
  speed: number; // horizontal m/s
  sprint: boolean;
  dash: boolean;
  grounded: boolean;
  vy: number;
  attack: { combo: number; u: number } | null;
  block: boolean;
  hit: number; // 0..1
  dead: number; // seconds since death, <0 alive
  cast: number; // 0..1 or <0
  spring: number; // 0..1 or <0
  land: number; // 0..1 (landing squash)
  swim?: number; // <0 or undefined: not swimming, else 0..1 how fast
  swimF?: number; // local forward (+) / backward (-) while swimming
  swimS?: number; // local right (+) / left (-)
  swimV?: number; // +1 surfacing, -1 diving
  slam?: boolean; // leap descent
};
export const calm = (): AnimState => ({
  speed: 0, sprint: false, dash: false, grounded: true, vy: 0, attack: null, block: false,
  hit: 0, dead: -1, cast: -1, spring: -1, land: 0,
});

const L1 = 0.42,
  L2 = 0.42;

export class Animator {
  cur: Pose = { ...IDLE };
  private tg: Pose = { ...IDLE }; // scratch target, reused so posing allocates nothing
  phase = 0;
  t = Math.random() * 10;
  capeX = -0.2;
  private shieldYaw = 1.15;
  private stowed = false;
  private home: { w: T.Vector3; s?: T.Vector3; wp: T.Object3D; sp?: T.Object3D };
  constructor(public rig: Rig) {
    rig.body.rotation.order = "YXZ"; // yaw first, so pitch and roll follow the character's heading
    this.home = { w: rig.weapon.position.clone(), s: rig.shield?.position.clone(), wp: rig.weapon.parent!, sp: rig.shield?.parent ?? undefined };
  }
  /** Sword and shield go onto the back while swimming. */
  private stow(on: boolean) {
    if (on === this.stowed) return;
    this.stowed = on;
    const r = this.rig;
    if (on) {
      r.torso.add(r.weapon);
      r.weapon.position.set(-0.2, 0.55, 0.27);
      r.weapon.rotation.set(0, 0, PI + 0.6);
      if (r.shield) {
        r.torso.add(r.shield);
        r.shield.position.set(0, 0.24, 0.14);
        r.shield.rotation.set(0, PI, 0);
      }
    } else {
      this.home.wp.add(r.weapon);
      r.weapon.position.copy(this.home.w);
      r.weapon.rotation.set(0, 0, 0);
      if (r.shield) {
        this.home.sp!.add(r.shield);
        r.shield.position.copy(this.home.s!);
      }
    }
  }
  update(dt: number, s: AnimState) {
    this.t += dt;
    const t = this.t;
    const hero = !!this.rig.hero;
    let tg: Pose = Object.assign(this.tg, IDLE);
    let rate = 14;
    const sp = s.speed;
    // locomotion (base layer)
    const walk = clamp(sp / 5.5),
      run = clamp((sp - 5.2) / 3.8);
    // Carry the sword forward and raised so its point stays clear of the ground.
    const heroSwordGuard = -0.95 - run * 0.22;
    const swordHandTwist = (80 * PI) / 180;
    // stride length follows the leg swing, so planted feet keep pace with the ground
    const swing = (0.72 + 0.28 * run) * Math.sqrt(walk) * (1 + run * 0.15);
    const stride = 2 * (L1 + L2) * sin(Math.max(0.18, swing)) * (1 + 0.35 * run);
    this.phase += (dt * sp * PI) / stride;
    const ph = this.phase,
      sn = sin(ph),
      cs = cos(ph);
    const breathe = sin(t * 1.9);
    // Models face local -Z, so a NEGATIVE torso pitch leans forward.
    const sprinting = s.sprint ? run : 0;
    tg.tx = 0.018 * breathe - walk * 0.15 - run * 0.2 - sprinting * 0.08;
    tg.hx = walk * 0.04 + run * 0.16 + sprinting * 0.05; // chin up, eyes ahead
    tg.ty = sn * 0.1 * walk;
    tg.lh0 = 0.07 * (1 - walk) + sn * swing;
    tg.lh1 = -0.07 * (1 - walk) - sn * swing;
    tg.lk0 = 0.1 + walk * (0.15 + (0.65 + run * 0.7) * max(0, cs));
    tg.lk1 = 0.1 + walk * (0.15 + (0.65 + run * 0.7) * max(0, -cs));
    tg.a0x = 0.12 - sn * 0.55 * walk - run * 0.2 + 0.0;
    tg.e0 = 0.45 + run * 0.9 + walk * 0.2;
    tg.a0z = 0.08 + run * 0.1;
    tg.a1x = 0.62 - run * 0.3 + sin(ph * 2) * 0.04 * walk;
    tg.e1 = 1.05 + run * 0.2;
    tg.sw = -0.78 - run * 0.35 + 0.04 * sin(ph * 2) * walk;
    tg.rootY = 0;
    if (hero) {
      // Shared ready stance for all playable heroes: a bent arm with the blade
      // angled forward and up instead of trailing into the ground.
      tg.a1x = 0.14 + run * 0.35 - sn * 0.12 * walk;
      tg.e1 = 0.48 + run * 0.35;
      tg.a1z = 0.04 + run * 0.12;
      tg.sw = heroSwordGuard + 0.03 * sin(ph * 2) * walk;
      tg.a0x = 0.14 - sn * 0.22 * walk;
      tg.e0 = 0.55 + run * 0.4;
      tg.a0z = -0.04;
    }
    // airborne
    if (!s.grounded) {
      rate = 12;
      if (s.vy > 0.5) {
        Object.assign(tg, { lh0: 0.65, lk0: 1.05, lh1: -0.15, lk1: 0.4, a0x: 1.0, a0z: -0.5, e0: 0.6, a1x: 1.25, e1: 0.5, a1z: 0.5, sw: -0.4, tx: 0.08, hx: -0.15 });
      } else {
        Object.assign(tg, { lh0: 0.3, lk0: 0.35, lh1: -0.2, lk1: 0.3, a0x: 0.5, a0z: -1.25, e0: 0.3, a1x: 0.5, a1z: 1.25, e1: 0.3, sw: -0.7, tx: -0.05, hx: -0.12 });
      }
    } else if (s.land > 0) {
      const k = ease(s.land);
      tg.lh0 += 0.6 * k;
      tg.lh1 += 0.6 * k;
      tg.lk0 += 1.1 * k;
      tg.lk1 += 1.1 * k;
      tg.tx += 0.28 * k;
      tg.a0x += 0.3 * k;
      rate = 22;
    }
    const swimming = s.swim !== undefined && s.swim >= 0;
    this.stow(swimming);
    if (swimming) {
      // blend of tread, forward, backward, strafe, fast, dive and surface
      const fw = s.swimF ?? s.swim!,
        side = s.swimS ?? 0,
        vert = s.swimV ?? 0;
      const fwd = max(0, fw),
        back = max(0, -fw),
        str = Math.abs(side),
        fast = clamp(s.swim! - 1),
        dive = max(0, -vert),
        rise = max(0, vert);
      const tread = clamp(1 - fwd - back - str - dive - rise);
      const a = this.t * (3.2 + 2.6 * Math.min(1, s.swim!) + 4 * fast);
      const stroke = sin(a),
        kick = sin(a * (1.7 + fast));
      const flat = clamp(fwd + dive * 0.8);
      Object.assign(tg, IDLE, {
        tx: 0.1 + 0.2 * fwd - 0.15 * back + 0.15 * dive,
        hx: -0.2 - 0.55 * flat,
        rx: -1.05 * fwd - 0.2 * fast + 0.6 * back - 1.5 * dive + 0.1 * rise,
        rz: -0.55 * side,
        rootY: 1.4 * fwd + 0.6 * dive,
        lh0: kick * (0.3 + 0.3 * flat) + tread * 0.25,
        lh1: -kick * (0.3 + 0.3 * flat) + tread * 0.25,
        lk0: 0.4 + tread * 0.5 * max(0, kick) + back * 0.4,
        lk1: 0.4 + tread * 0.5 * max(0, -kick) + back * 0.4,
        a0x: 1.3 + flat * (stroke * 1.4 + 0.3) + back * stroke * 0.6 + rise * (1.4 + stroke * 0.4),
        a0z: -0.65 - cos(a) * 0.4 - str * (0.5 + 0.4 * stroke) * (side < 0 ? 1 : 0.2),
        e0: 0.55 + tread * 0.5 - flat * 0.3,
        a1x: 1.3 - flat * (stroke * 1.4 - 0.3) + back * stroke * 0.6 + rise * (1.4 - stroke * 0.4),
        a1z: 0.65 + cos(a) * 0.4 + str * (0.5 - 0.4 * stroke) * (side > 0 ? 1 : 0.2),
        e1: 0.55 + tread * 0.5 - flat * 0.3,
        sw: -2.4,
      });
      rate = 9;
    }
    if (s.slam) {
      Object.assign(tg, { tx: 0.45, hx: -0.2, lh0: 1.1, lk0: 1.5, lh1: -0.2, lk1: 0.9, a0x: 2.9, a1x: 2.9, e0: 0.5, e1: 0.5, a0z: 0.1, a1z: -0.2, sw: -2.3 });
      rate = 20;
    }
    if (s.dash) {
      tg.tx = -0.68;
      tg.hx = 0.42;
      tg.a0x = -0.7;
      tg.a1x = -0.3;
      tg.e1 = 0.9;
      tg.sw = -1.3;
      tg.lh0 = 0.9;
      tg.lk0 = 0.5;
      tg.lh1 = -0.9;
      tg.lk1 = 1.1;
      rate = 24;
    }
    if (s.block) {
      tg.a1x = hero ? 0.5 : 1.1;
      tg.e1 = hero ? 1.1 : 1.95;
      tg.a1z = hero ? 0.15 : -0.3;
      tg.sw = hero ? -1.5 : -0.12;
      tg.a0x = 1.0;
      tg.e0 = 1.7;
      tg.a0z = 0.1;
      tg.tx = 0.12;
      tg.ty = -0.25;
      tg.lh0 = 0.3;
      tg.lh1 = -0.3;
      tg.lk0 = 0.55;
      tg.lk1 = 0.55;
      rate = 20;
    }
    if (s.spring >= 0) {
      if (s.spring < 0.3) {
        const k = ease(s.spring / 0.3);
        Object.assign(tg, { lh0: 0.9 * k, lh1: 0.9 * k, lk0: 1.4 * k, lk1: 1.4 * k, tx: 0.45 * k, a0x: -0.7 * k, a1x: -0.5 * k, e1: 0.4, sw: -0.9 });
      } else {
        Object.assign(tg, { lh0: 0.1, lh1: -0.1, lk0: 0.1, lk1: 0.15, a0x: 2.9, a1x: 2.8, a0z: -0.4, a1z: 0.4, e0: 0.2, e1: 0.2, sw: -0.1, tx: -0.15, hx: -0.3 });
      }
      rate = 26;
    }
    if (s.cast >= 0) {
      const u = s.cast;
      if (u < 0.4) {
        const k = ease(u / 0.4);
        Object.assign(tg, { tx: -0.22 * k, a0x: 0.55 * k, e0: 2.0 * k, a1x: 0.6 * k, e1: 2.1 * k, sw: -0.4, lh0: -0.2 * k, lh1: 0.3 * k, lk0: 0.3 * k });
      } else {
        Object.assign(tg, { tx: 0.28, a0x: 1.55, e0: 0.08, a0z: 0.05, a1x: 1.55, e1: 0.08, a1z: -0.05, sw: -1.45, lh0: 0.6, lk0: 0.35, lh1: -0.45, lk1: 0.25 });
      }
      rate = 26;
    }
    if (s.attack) {
      tg = sample(COMBOS[s.attack.combo % 3], s.attack.u);
      if (hero) {
        // ease out of and back into the hero stance
        const edge = max(clamp(1 - s.attack.u / 0.25), clamp((s.attack.u - 0.75) / 0.25));
        tg.sw += (heroSwordGuard - tg.sw) * edge;
        tg.a1x += (0.14 - tg.a1x) * edge;
        tg.e1 += (0.38 - tg.e1) * edge;
      }
      rate = 40;
      // keep legs of locomotion when swinging while moving
      tg.lh0 += sn * 0.2 * walk;
      tg.lh1 -= sn * 0.2 * walk;
    }
    if (s.hit > 0) {
      const h = s.hit;
      tg.tx = tg.tx - 0.5 * h;
      tg.hx = -0.45 * h;
      tg.a0z -= 0.6 * h;
      tg.a1z += 0.5 * h;
      tg.lk0 += 0.3 * h;
      tg.lk1 += 0.3 * h;
      tg.rz = 0.12 * sin(h * 14);
      rate = 28;
    }
    if (s.dead >= 0) {
      const d = s.dead;
      const buckle = ease(clamp(d / 0.45)),
        fall = ease(clamp((d - 0.3) / 0.75));
      Object.assign(tg, IDLE, {
        tx: -0.35 * buckle,
        hx: -0.5 * buckle,
        lh0: 0.8 * buckle - 0.5 * fall,
        lh1: 0.5 * buckle - 0.1 * fall,
        lk0: 1.5 * buckle * (1 - fall * 0.7),
        lk1: 1.2 * buckle * (1 - fall * 0.7),
        a0x: 0.3 + 0.6 * fall,
        a0z: -0.4 - 0.9 * fall,
        e0: 0.5,
        a1x: 0.4 + 0.5 * fall,
        a1z: 0.4 + 0.7 * fall,
        e1: 0.6,
        sw: -0.6,
        swz: -0.4,
        rx: (PI / 2) * fall,
        rootY: 0.17 * fall,
        hipZ: -0.22 * fall, 
      });
      rate = 60;
    }
    // Match the playable character's in-hand sword rotation on every rig.
    tg.swy = swordHandTwist;
    // smooth towards target
    const k = 1 - Math.exp(-rate * dt);
    const c = this.cur;
    for (const key of KEYS) c[key] += (tg[key] - c[key]) * k;
    const sy = s.block ? 0.12 : s.attack ? 1.45 : 1.15;
    this.shieldYaw += (sy - this.shieldYaw) * k;
    this.apply(sp);
  }
  private apply(speed: number) {
    const r = this.rig,
      c = this.cur;
    const e0 = L1 * cos(c.lh0) + L2 * cos(c.lh0 - c.lk0),
      e1 = L1 * cos(c.lh1) + L2 * cos(c.lh1 - c.lk1);
    r.hips.position.y = 0.79 + (max(e0, e1) - (L1 + L2)) + c.rootY;
    r.hips.position.z = c.hipZ;
    r.body.rotation.z = c.rz;
    r.body.rotation.x = c.rx;
    r.torso.rotation.set(c.tx, c.ty, c.tz);
    r.head.rotation.set(c.hx, -c.ty * 0.35, 0);
    r.legs[0].hip.rotation.x = c.lh0;
    r.legs[0].knee.rotation.x = -c.lk0;
    r.legs[1].hip.rotation.x = c.lh1;
    r.legs[1].knee.rotation.x = -c.lk1;
    r.arms[0].sh.rotation.set(c.a0x, 0, -0.22 + c.a0z);
    r.arms[0].el.rotation.x = c.e0;
    r.arms[1].sh.rotation.set(c.a1x, 0, 0.22 + c.a1z);
    r.arms[1].el.rotation.x = c.e1;
    if (!this.stowed) {
      r.weapon.rotation.set(c.sw - (c.a1x + c.e1), 0, c.swz);
      r.weapon.rotateY(c.swy);
      if (r.shield) {
        // keep the shield upright and facing outward whatever the arm does
        _q.copy(r.torso.quaternion).multiply(r.arms[0].sh.quaternion).multiply(r.arms[0].el.quaternion).invert();
        r.shield.quaternion.copy(_q).multiply(_d.setFromEuler(_e.set(0, this.shieldYaw, 0)));
      }
    }
    const back = min(c.lh0, c.lh1, 0);
    const target = min(-0.2 - min(speed, 9) * 0.05 + 0.04 * sin(this.t * 4), back - 0.12);
    this.capeX += (target - this.capeX) * 0.2;
    r.cape.rotation.x = this.capeX;
    if (r.skirt) {
      r.skirt[0].rotation.x = max(c.lh0, c.lh1, 0) * 0.9;
      r.skirt[1].rotation.x = back * 0.9;
    }
  }
}

export const swingDuration = (combo: number) => SWING_TIME[combo % 3];

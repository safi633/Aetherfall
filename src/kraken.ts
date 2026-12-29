/**
 * Krakens lurking in two bays. Each tentacle is a FABRIK inverse-kinematic
 * chain. Every slam is warned by a red ring; the tentacle then rests where it
 * landed, which is the moment to strike it.
 */
import * as T from "three";
import { fastNormals } from "./render/normals";
import type { Beast, Host } from "./beast";
import { SEA, shoreR } from "./isle";
import { height } from "./world";

const { sin, cos, hypot, max, min, PI } = Math;
const SEG = 12,
  LEN = 1.9,
  SIDES = 8,
  ARMS = 6;

type Arm = {
  pts: T.Vector3[];
  base: T.Vector3;
  tip: T.Vector3;
  goal: T.Vector3;
  state: "idle" | "windup" | "slam" | "rest" | "back";
  t: number;
  ang: number;
  ship: number;
  geo: T.BufferGeometry;
  mesh: T.Mesh;
  ring: T.Mesh;
};

/** FABRIK: keep segment lengths while pulling the tip to the target. */
function solve(pts: T.Vector3[], base: T.Vector3, target: T.Vector3) {
  const d = new T.Vector3();
  for (let it = 0; it < 4; it++) {
    pts[SEG].copy(target);
    for (let i = SEG - 1; i >= 0; i--) pts[i].copy(d.subVectors(pts[i], pts[i + 1]).setLength(LEN).add(pts[i + 1]));
    pts[0].copy(base);
    for (let i = 1; i <= SEG; i++) pts[i].copy(d.subVectors(pts[i], pts[i - 1]).setLength(LEN).add(pts[i - 1]));
  }
}

export function createKraken(scene: T.Scene, host: Host, angle: number, name: string, ships: { x: number; z: number; sunk: number }[], damageShip: (i: number, d: number) => void) {
  const skin = new T.MeshStandardMaterial({ color: 0x6b2a48, roughness: 0.42, metalness: 0.05, emissive: 0x1a0612 });
  // wet-skin rim light (subsurface look)
  skin.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(0.35,0.06,0.16) * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);");
  };
  skin.customProgramCacheKey = () => "kraken";
  const eyeMat = new T.MeshBasicMaterial({ color: new T.Color(3.5, 2.2, 0.2) });
  const rad = shoreR(cos(angle), sin(angle)) + 7;
  const home = new T.Vector3(cos(angle) * rad, SEA, sin(angle) * rad);
  const root = new T.Group();
  root.position.copy(home);
  const head = new T.Group();
  const dome = new T.Mesh(new T.SphereGeometry(3.2, 20, 16), skin);
  dome.scale.set(1, 1.45, 1.1);
  dome.castShadow = true;
  head.add(dome);
  for (const s of [-1, 1]) {
    const eye = new T.Mesh(new T.SphereGeometry(0.55, 10, 8), eyeMat);
    eye.position.set(s * 1.55, 0.3, 2.95);
    const pupil = new T.Mesh(new T.SphereGeometry(0.24, 8, 6), new T.MeshBasicMaterial({ color: 0x0a0205 }));
    pupil.position.z = 0.45;
    pupil.scale.set(0.5, 1.4, 1);
    eye.add(pupil);
    head.add(eye);
  }
  head.rotation.y = Math.atan2(-home.x, -home.z);
  root.add(head);
  scene.add(root);

  const ringGeo = new T.RingGeometry(1.7, 2.3, 32).rotateX(-PI / 2);
  const arms: Arm[] = Array.from({ length: ARMS }, (_, n) => {
    const ang = (n / ARMS) * PI * 2 + 0.3;
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(new Float32Array((SEG + 1) * (SIDES + 1) * 3), 3));
    const idx: number[] = [];
    for (let i = 0; i < SEG; i++)
      for (let j = 0; j < SIDES; j++) {
        const a = i * (SIDES + 1) + j,
          b = a + SIDES + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    geo.setIndex(idx);
    const mesh = new T.Mesh(geo, skin);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    scene.add(mesh);
    const ring = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ color: new T.Color(3, 0.25, 0.15), transparent: true, opacity: 0.85, depthWrite: false }));
    ring.visible = false;
    scene.add(ring);
    const base = new T.Vector3(home.x + cos(ang) * 3, SEA - 2.5, home.z + sin(ang) * 3);
    const pts = Array.from({ length: SEG + 1 }, (_, i) => new T.Vector3(base.x + cos(ang) * i * 0.8, base.y + i * 0.5, base.z + sin(ang) * i * 0.8));
    return { pts, base, tip: pts[SEG].clone(), goal: new T.Vector3(), state: "idle", t: 0, ang, ship: -1, geo, mesh, ring };
  });

  let hp = 240,
    engaged = false,
    cool = 2,
    deadT = 0,
    rise = 0,
    flash = 0;

  const tube = (a: Arm, t = 0) => {
    const p = a.geo.attributes.position as T.BufferAttribute;
    const dir = new T.Vector3(),
      u = new T.Vector3(),
      v = new T.Vector3(),
      up = new T.Vector3(0.13, 1, 0.07);
    for (let i = 0; i <= SEG; i++) {
      dir.subVectors(a.pts[min(SEG, i + 1)], a.pts[max(0, i - 1)]).normalize();
      u.crossVectors(dir, up).normalize();
      v.crossVectors(u, dir);
      const r = 1.25 * (1 - i / (SEG + 0.6)) + 0.09 + 0.07 * (i % 2) * (1 - i / SEG); // ringed muscle
      // writhing offset on the drawn skin only; fades out at the root and the striking tip
      const k = sin((i / SEG) * PI) * (a.state === "slam" || a.state === "rest" ? 0.35 : 1.15);
      const ox = u.x * sin(i * 0.85 - t * 2.6 + a.ang * 4) * k,
        oz = u.z * sin(i * 0.85 - t * 2.6 + a.ang * 4) * k,
        oy = cos(i * 0.7 - t * 2 + a.ang) * k * 0.6;
      for (let j = 0; j <= SIDES; j++) {
        const th = (j / SIDES) * PI * 2,
          c = cos(th) * r,
          s = sin(th) * r;
        p.setXYZ(i * (SIDES + 1) + j, a.pts[i].x + ox + u.x * c + v.x * s, a.pts[i].y + oy + u.y * c + v.y * s, a.pts[i].z + oz + u.z * c + v.z * s);
      }
    }
    p.needsUpdate = true;
    fastNormals(a.geo);
  };
  arms.forEach((a) => tube(a));

  const spheres: { p: T.Vector3; r: number }[] = [];
  const beast: Beast = {
    name,
    max: 240,
    get hp() { return hp; },
    get dead() { return hp <= 0; },
    get engaged() { return engaged && hp > 0; },
    pos: home.clone(),
    hitSpheres() {
      let n = 0;
      const put = (x: number, y: number, z: number, r: number) => {
        const s = (spheres[n++] ??= { p: new T.Vector3(), r });
        s.p.set(x, y, z);
      };
      put(home.x, root.position.y + 1.5, home.z, 3.6);
      for (const a of arms) for (let i = 7; i <= SEG; i += 2) put(a.pts[i].x, a.pts[i].y, a.pts[i].z, 0.9);
      return spheres;
    },
    damage(d: number) {
      if (hp <= 0) return false;
      hp = max(0, hp - d);
      flash = 0.15;
      if (hp <= 0) {
        host.say(name + " sinks into the deep", 4);
        host.sfx.roar(0.5);
        arms.forEach((a) => (a.ring.visible = false));
      }
      return true;
    },
  };

  const want = new T.Vector3();
  return {
    beast,
    arms,
    reset() {
      hp = 240;
      deadT = 0;
      cool = 2;
      engaged = false;
      arms.forEach((a) => { a.state = "idle"; a.ring.visible = false; });
    },
    update(dt: number, t: number, px: number, py: number, pz: number, alive: boolean) {
      const near = hypot(px - home.x, pz - home.z);
      const visible = near < 190 && deadT < 6;
      root.visible = visible;
      arms.forEach((a) => (a.mesh.visible = visible));
      if (hp <= 0) deadT += dt;
      if (!visible) {
        engaged = false;
        return;
      }
      const player = alive && near < 26 && py < 8;
      const ship = ships.findIndex((s) => !s.sunk && hypot(s.x - home.x, s.z - home.z) < 27);
      const was = engaged;
      engaged = hp > 0 && (player || ship >= 0);
      if (engaged && !was && player) {
        host.say(name + " stirs! Watch the red rings, then strike the arm", 4);
        host.sfx.roar(0.7);
      }
      rise += ((engaged ? 1 : 0) - rise) * min(1, dt * 1.2);
      root.position.y = SEA - 3.2 + rise * 3.6 + sin(t * 1.3) * 0.25 - min(12, deadT * 2.5);
      beast.pos.set(home.x, max(SEA, root.position.y), home.z);
      flash = max(0, flash - dt);
      skin.emissive.setHex(flash > 0 ? 0x992233 : 0x1a0612);
      cool -= dt;
      if (engaged && cool <= 0) {
        const tx = player ? px : ships[ship].x,
          tz = player ? pz : ships[ship].z;
        let arm: Arm | null = null,
          bd = 1e9;
        for (const a of arms) {
          const d = hypot(a.base.x - tx, a.base.z - tz);
          if (a.state === "idle" && d < bd) { bd = d; arm = a; }
        }
        if (arm && bd < SEG * LEN - 1) {
          arm.state = "windup";
          arm.t = 0;
          arm.ship = player ? -1 : ship;
          const gy = player ? max(SEA - 0.4, height(px, pz)) : SEA + 2.5;
          arm.goal.set(tx, gy + 0.35, tz);
          arm.ring.position.set(tx, max(SEA + 0.35, gy + 0.2), tz);
          arm.ring.visible = player;
          cool = hp < 110 ? 1.7 : 2.8;
        }
      }
      for (const a of arms) {
        a.t += dt;
        const wave = t * 1.1 + a.ang * 3;
        want.set(home.x + cos(a.ang) * (8 + sin(wave) * 2), SEA + (rise > 0.3 ? 4 + sin(wave * 1.3) * 2 : -1.5) - deadT * 3, home.z + sin(a.ang) * (8 + cos(wave) * 2));
        let speed = 3;
        if (a.state === "windup") {
          want.lerpVectors(a.base, a.goal, 0.55).y = a.goal.y + 11;
          speed = 6;
          a.ring.scale.setScalar(0.6 + 0.4 * min(1, a.t / 1.3));
          if (a.t > 1.3) { a.state = "slam"; a.t = 0; host.sfx.enemySwing(); }
        } else if (a.state === "slam") {
          want.copy(a.goal);
          speed = 22;
          if (a.t > 0.24) {
            a.state = "rest";
            a.t = 0;
            a.ring.visible = false;
            host.sfx.slam();
            if (a.ship >= 0) damageShip(a.ship, 26);
            else if (hypot(px - a.goal.x, pz - a.goal.z) < 2.4 && py < a.goal.y + 3) host.hurt(18, home.x, home.z);
            if (near < 40) host.shake(0.35);
          }
        } else if (a.state === "rest") {
          want.copy(a.goal);
          speed = 12;
          if (a.t > 2.4 || hp <= 0) { a.state = "back"; a.t = 0; }
        } else if (a.state === "back" && a.t > 1) a.state = "idle";
        a.tip.lerp(want, min(1, dt * speed));
        // bias joints upward so the chain arches instead of crossing under the sea bed
        for (let i = 1; i < SEG; i++) a.pts[i].y += dt * (a.state === "rest" ? 1 : 5) * sin((i / SEG) * PI);
        solve(a.pts, a.base, a.tip);
        tube(a, t);
      }
    },
    dispose() {
      skin.dispose();
      eyeMat.dispose();
      ringGeo.dispose();
      arms.forEach((a) => a.geo.dispose());
    },
  };
}

/**
 * The Ember Wyrm: the supplied dragon model (shape and colours unchanged), skinned
 * in code to a new skeleton. It patrols the floating isles, attacks only when
 * disturbed, then returns to its round. Fire breath uses GPU particles.
 */
import * as T from "three";
import data from "./assets/wyrm.json";
import { loadModel } from "./glb";
import type { Beast, Host } from "./beast";
import type { Physics } from "./physics";
import { islands, height } from "./world";

const { sin, cos, atan2, hypot, max, min, abs, PI } = Math;
const S = 17,
  MAX = 360;
const clamp = (v: number) => max(0, min(1, v));
const ORIGIN = new T.Vector3(0.14, -0.02, 0);

type BoneDef = [name: string, parent: string, x: number, y: number, z: number];
const BONES: BoneDef[] = [
  ["root", "", 0.14, -0.02, 0],
  ["neck1", "root", 0.29, 0.0, 0], ["neck2", "neck1", 0.34, 0.05, 0], ["head", "neck2", 0.385, 0.095, 0],
  ["tail1", "root", 0.04, -0.06, 0], ["tail2", "tail1", -0.08, -0.09, -0.02], ["tail3", "tail2", -0.18, -0.1, -0.07], ["tail4", "tail3", -0.27, -0.1, -0.16],
  ["wingL", "root", 0.24, 0.02, 0.05], ["tipL", "wingL", 0.2, 0.07, 0.17],
  ["wingR", "root", 0.24, 0.02, -0.05], ["tipR", "wingR", 0.2, 0.07, -0.17],
  ["legFL", "root", 0.27, -0.05, 0.055], ["legFR", "root", 0.27, -0.05, -0.055],
  ["legBL", "root", 0.08, -0.06, 0.055], ["legBR", "root", 0.08, -0.06, -0.055],
];
const TAIL: [number, number][] = [[0.11, 0], [-0.03, -0.008], [-0.15, -0.038], [-0.24, -0.118], [-0.31, -0.224], [-0.4, -0.29]];

/** Which two bones move a model-space vertex, and how much the second one does. */
function influence(x: number, y: number, z: number): [string, string, number] {
  // distance to the curved tail and how far along it
  let best = 1e9,
    along = 0;
  for (let i = 0; i < TAIL.length - 1; i++) {
    const [ax, az] = TAIL[i],
      [bx, bz] = TAIL[i + 1];
    const t = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2));
    const d = hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    if (d < best) { best = d; along = i + t; }
  }
  if (x < 0.06 && y < -0.02 && best < 0.06) {
    const names = ["root", "tail1", "tail2", "tail3", "tail4", "tail4"];
    const i = Math.floor(along);
    return [names[i], names[min(5, i + 1)], along - i];
  }
  if (y > -0.065 && abs(z) > 0.048 && x < 0.355) {
    const s = z > 0 ? "L" : "R";
    if (abs(z) < 0.11) return ["root", "wing" + s, clamp((abs(z) - 0.048) / 0.05)];
    return ["wing" + s, "tip" + s, clamp((abs(z) - 0.15) / 0.05)];
  }
  if (y < -0.07 && abs(z) > 0.022 && x > -0.02) {
    const leg = (x > 0.19 ? "legF" : "legB") + (z > 0 ? "L" : "R");
    return ["root", leg, clamp((-0.07 - y) / 0.04)];
  }
  if (x > 0.265 && y > -0.035) {
    const t = (x - 0.29) * 0.72 + y * 0.69; // along the raised neck
    if (t < 0.03) return ["root", "neck1", clamp((t + 0.02) / 0.05)];
    if (t < 0.075) return ["neck1", "neck2", clamp((t - 0.03) / 0.045)];
    return ["neck2", "head", clamp((t - 0.075) / 0.035)];
  }
  return ["root", "root", 0];
}

function fireFx(scene: T.Scene) {
  const N = 420;
  const seed = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) seed[i] = Math.random();
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(N * 3), 3));
  g.setAttribute("seed", new T.BufferAttribute(seed, 4));
  const uniforms = { uO: { value: new T.Vector3() }, uD: { value: new T.Vector3(1, 0, 0) }, uT: { value: 0 }, uOn: { value: 0 }, uScale: { value: 500 } };
  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `attribute vec4 seed; uniform vec3 uO, uD; uniform float uT, uScale; varying float vA;
      void main(){ float a = fract(seed.x + uT * 1.7); vec3 sp = vec3(seed.y, seed.z, seed.w) - 0.5;
        vec3 p = uO + uD * a * 17.0 + sp * a * 4.6 + vec3(0.0, a * a * 1.4, 0.0);
        vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = uScale * (0.25 + a * 1.5) / -mv.z; vA = a; }`,
    fragmentShader: `uniform float uOn; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
        vec3 c = mix(vec3(3.0, 1.6, 0.6), vec3(1.6, 0.05, 0.35), smoothstep(0.0, 0.7, vA));
        gl_FragColor = vec4(c, (1.0 - d) * (1.0 - vA) * uOn);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const pts = new T.Points(g, mat);
  pts.frustumCulled = false;
  pts.visible = false;
  scene.add(pts);
  return { pts, uniforms, g, mat };
}

export function createWyrm(scene: T.Scene, host: Host, phys: Physics, onSlain: () => void) {
  const { geometry, material } = loadModel(data);
  material.emissiveMap = material.map;
  material.emissive = new T.Color(0x333333); // keeps the ember colours visible at night
  const p = geometry.attributes.position;
  const bones = new Map<string, T.Bone>(),
    list: T.Bone[] = [];
  const at = new Map<string, T.Vector3>();
  for (const [name, parent, x, y, z] of BONES) {
    const b = new T.Bone();
    b.name = name;
    const w = new T.Vector3(x, y, z).sub(ORIGIN);
    at.set(name, w);
    b.position.copy(w);
    if (parent) {
      b.position.sub(at.get(parent)!);
      bones.get(parent)!.add(b);
    }
    bones.set(name, b);
    list.push(b);
  }
  const index = new Map(list.map((b, i) => [b.name, i]));
  const si = new Uint16Array(p.count * 4),
    sw = new Float32Array(p.count * 4);
  for (let v = 0; v < p.count; v++) {
    const [a, b, k] = influence(p.getX(v), p.getY(v), p.getZ(v));
    si.set([index.get(a)!, index.get(b)!], v * 4);
    sw.set([1 - k, k], v * 4);
  }
  geometry.translate(-ORIGIN.x, -ORIGIN.y, -ORIGIN.z);
  geometry.setAttribute("skinIndex", new T.BufferAttribute(si, 4));
  geometry.setAttribute("skinWeight", new T.BufferAttribute(sw, 4));
  const mesh = new T.SkinnedMesh(geometry, material);
  mesh.add(bones.get("root")!);
  mesh.bind(new T.Skeleton(list));
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  const body = new T.Group(); // yaw and pitch; the model's nose is +X
  mesh.scale.setScalar(S);
  body.add(mesh);
  scene.add(body);
  const fire = fireFx(scene);

  const route = ["sky", "keep", "s2", "s1"].map((id) => {
    const n = islands.find((q) => q.id === id)!;
    return new T.Vector3(n.x + -4, n.y + 12, n.z - 10);
  });
  let state: "patrol" | "attack" | "return" | "dead" = "patrol";
  let hp = MAX,
    wp = 0,
    st = 0,
    calm = 0,
    breathT = 3,
    breathing = 0,
    tick = 0,
    flap = 0,
    flash = 0;
  const pos = new T.Vector3().copy(route[0]),
    goal = new T.Vector3(),
    mouth = new T.Vector3(),
    dir = new T.Vector3(),
    vel = new T.Vector3(1, 0, 0);
  let yaw = 0;

  const disturb = () => {
    calm = 0;
    if (state === "attack" || state === "dead") return;
    state = "attack";
    breathT = 1.6;
    host.sfx.roar(1.1);
    host.say("The Ember Wyrm has been disturbed!", 3);
  };
  const B = (n: string) => bones.get(n)!;

  const SPHERES = [["root", 2.4], ["head", 1.3], ["neck1", 1.3], ["tail1", 1.2], ["legFL", 1.1], ["legFR", 1.1]] as const;
  const spheres = SPHERES.map(([, r]) => ({ p: new T.Vector3(), r }));
  const beast: Beast = {
    name: "Ember Wyrm",
    max: MAX,
    get hp() { return hp; },
    get dead() { return state === "dead"; },
    get engaged() { return state === "attack"; },
    pos,
    hitSpheres() {
      body.updateMatrixWorld(true);
      for (let i = 0; i < SPHERES.length; i++) B(SPHERES[i][0]).getWorldPosition(spheres[i].p);
      return spheres;
    },
    damage(d: number) {
      if (state === "dead") return false;
      hp = max(0, hp - d);
      flash = 0.12;
      disturb();
      if (hp <= 0) {
        state = "dead";
        st = 0;
        host.sfx.roar(0.55);
        onSlain();
      }
      return true;
    },
  };

  return {
    beast,
    body,
    get state() { return state; },
    reset(slain = false) {
      hp = slain ? 0 : MAX;
      state = slain ? "dead" : "patrol";
      st = slain ? 99 : 0;
      pos.copy(route[0]);
      wp = 1;
      breathing = 0;
      body.visible = !slain;
      fire.pts.visible = false;
    },
    update(dt: number, t: number, px: number, py: number, pz: number, alive: boolean, scale: number) {
      st += dt;
      flash = max(0, flash - dt);
      material.emissive.setHex(flash > 0 ? 0xffffff : 0x333333);
      const dp = hypot(px - pos.x, pz - pos.z);
      if (state === "dead") {
        const floor = max(height(pos.x, pos.z), -2) + 1.6;
        pos.y = max(floor, pos.y - dt * min(14, 3 + st * 6));
        body.position.copy(pos);
        body.rotation.set(min(1.35, st * 0.8), yaw, -min(0.3, st * 0.2), "YXZ");
        B("wingL").rotation.x += (0.5 - B("wingL").rotation.x) * min(1, dt * 2);
        B("wingR").rotation.x += (-0.5 - B("wingR").rotation.x) * min(1, dt * 2);
        B("neck1").rotation.z += (-0.5 - B("neck1").rotation.z) * min(1, dt * 2);
        body.visible = st < 9;
        fire.pts.visible = false;
        return;
      }
      // disturbed only by trespass on its isles (or by being struck)
      if (alive && py > 7 && hypot(dp, py - pos.y) < 20) disturb();
      let speed = 8,
        face: number | null = null;
      if (state === "attack") {
        calm += alive && dp < 30 && py > -1 ? -calm : dt;
        if (!alive || dp > 55 || calm > 8 || hypot(px - route[wp].x, pz - route[wp].z) > 110) state = "return";
        const around = atan2(pos.z - pz, pos.x - px) + dt * 0.5;
        goal.set(px + cos(around) * 11, py + 2.6 + sin(t * 0.9) * 0.8, pz + sin(around) * 11);
        face = atan2(-(pz - pos.z), px - pos.x);
        speed = 11;
        breathT -= dt;
        if (breathT <= 0 && breathing <= 0 && dp < 17) {
          breathing = 2.6;
          breathT = 6;
          host.say("Fire incoming: move aside!", 1.6);
          host.sfx.roar(1.3);
        }
      } else {
        goal.copy(route[wp]);
        if (pos.distanceTo(goal) < 3) {
          wp = (wp + 1) % route.length;
          if (state === "return") state = "patrol";
        }
        hp = min(MAX, hp + dt * 4);
      }
      dir.subVectors(goal, pos);
      const d = dir.length() || 1;
      vel.lerp(dir.multiplyScalar(min(speed, d * 1.5) / d), min(1, dt * 1.6));
      if (breathing > 0) vel.multiplyScalar(1 - min(1, dt * 3));
      pos.addScaledVector(vel, dt);
      const want = face ?? atan2(-vel.z, vel.x);
      let turn = ((want - yaw + 3 * PI) % (2 * PI)) - PI;
      turn *= min(1, dt * 2.4);
      yaw += turn;
      body.visible = dp < 190; // distance culling
      body.position.copy(pos);
      body.rotation.set(max(-0.4, min(0.4, turn * 8)), yaw, state === "attack" ? 0.12 : max(-0.3, min(0.3, vel.y * 0.04)), "YXZ");

      /* animation: wings, tail, neck, legs */
      flap += dt * (state === "attack" ? 5.6 : 3.8);
      const w = sin(flap),
        w2 = sin(flap - 0.9);
      B("wingL").rotation.x = -w * 0.55;
      B("wingR").rotation.x = w * 0.55;
      B("tipL").rotation.x = -w2 * 0.45;
      B("tipR").rotation.x = w2 * 0.45;
      body.position.y += -w * 0.35;
      for (let i = 1; i <= 4; i++) {
        B("tail" + i).rotation.y = sin(t * 2 - i * 0.8) * 0.14;
        B("tail" + i).rotation.z = sin(flap - i * 0.7) * 0.07;
      }
      const spit = breathing > 0 && breathing < 1.7;
      const rear = breathing >= 1.7; // warned wind-up: head draws back
      const nz = rear ? 0.45 : spit ? -0.32 : sin(t * 1.4) * 0.07;
      B("neck1").rotation.z += (nz - B("neck1").rotation.z) * min(1, dt * 7);
      B("neck2").rotation.z = B("neck1").rotation.z * 0.7;
      B("head").rotation.z = spit ? -0.15 : -B("neck1").rotation.z * 0.5;
      B("head").rotation.y = sin(t * 0.8) * 0.12;
      for (const n of ["legFL", "legFR"]) B(n).rotation.z = -0.5 + sin(flap) * 0.08;
      for (const n of ["legBL", "legBR"]) B(n).rotation.z = -0.7 + sin(flap + 1) * 0.08;

      if (breathing > 0) breathing -= dt;
      body.updateMatrixWorld(true);
      B("head").localToWorld(mouth.set(0.09, -0.025, 0));
      const aim = dir.set(px - mouth.x, py + 1 - mouth.y, pz - mouth.z).normalize();
      fire.uniforms.uO.value.copy(mouth);
      fire.uniforms.uT.value = t;
      fire.uniforms.uScale.value = scale;
      if (spit) fire.uniforms.uD.value.lerp(aim, min(1, dt * 1.8)).normalize(); // the stream lags, so it can be dodged
      else fire.uniforms.uD.value.copy(aim);
      fire.uniforms.uOn.value = spit ? 1 : 0;
      fire.pts.visible = spit;
      tick -= dt;
      if (spit && alive && tick <= 0) {
        const tx = px - mouth.x,
          ty = py + 1 - mouth.y,
          tz = pz - mouth.z,
          len = hypot(tx, ty, tz) || 1;
        const D = fire.uniforms.uD.value;
        if (len < 17 && (tx * D.x + ty * D.y + tz * D.z) / len > 0.95 && phys.rayFree(mouth.x, mouth.y, mouth.z, px, py + 1, pz, 0.5) > 0.9) {
          tick = 0.5;
          host.hurt(9, pos.x, pos.z);
        }
      }
      if (spit && breathing > 1.6 - dt) host.sfx.fireBreath();
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      fire.g.dispose();
      fire.mat.dispose();
    },
  };
}

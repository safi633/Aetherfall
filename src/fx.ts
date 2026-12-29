/** Lightweight GPU-friendly effects: pooled particles, sword trails, shockwaves, energy orbs. */
import * as T from "three";
import { glowTexture } from "./textures";

const VS = /* glsl */ `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uScale; varying float vA; varying vec3 vC;
void main(){
  vC = aColor; vA = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = max(1.0, aSize * uScale / max(0.1, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const FS = /* glsl */ `
uniform sampler2D uMap; varying float vA; varying vec3 vC;
void main(){
  vec4 t = texture2D(uMap, gl_PointCoord);
  gl_FragColor = vec4(vC, t.a * vA);
  if (gl_FragColor.a < 0.01) discard;
}`;

export const pointScale = { value: 500 };

export class Particles {
  readonly points: T.Points;
  private n: number;
  private head = 0;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private base: Float32Array;
  private grav: Float32Array;
  private grow: Float32Array;
  private baseSize: Float32Array;
  private drag: Float32Array;
  private geo = new T.BufferGeometry();
  private c = new T.Color();
  constructor(scene: T.Object3D, count: number, additive: boolean, tex = glowTexture()) {
    const n = (this.n = count);
    this.pos = new Float32Array(n * 3).fill(0);
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -9999;
    this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n).fill(1);
    this.base = new Float32Array(n * 3);
    this.grav = new Float32Array(n);
    this.grow = new Float32Array(n);
    this.baseSize = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.geo.setAttribute("position", new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute("aColor", new T.BufferAttribute(this.col, 3).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute("aSize", new T.BufferAttribute(this.size, 1).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute("aAlpha", new T.BufferAttribute(this.alpha, 1).setUsage(T.DynamicDrawUsage));
    const mat = new T.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: FS,
      uniforms: { uScale: pointScale, uMap: { value: tex } },
      transparent: true,
      depthWrite: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    this.points = new T.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.visible = false; // an empty system costs no draw call
    scene.add(this.points);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: number, grav = 0, drag = 0, grow = 0) {
    const i = this.head++ % this.n;
    this.points.visible = true;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.grow[i] = grow;
    this.c.set(color);
    this.base.set([this.c.r, this.c.g, this.c.b], i * 3);
  }
  /** Radial burst helper. */
  burst(x: number, y: number, z: number, count: number, speed: number, life: number, size: number, color: number, grav = 6, up = 0.4) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * 6.283,
        b = Math.random() * 2 - 1,
        r = Math.sqrt(1 - b * b),
        s = speed * (0.35 + Math.random() * 0.65);
      this.emit(x, y, z, Math.cos(a) * r * s, b * s * 0.8 + up * s, Math.sin(a) * r * s, life * (0.6 + Math.random() * 0.4), size * (0.6 + Math.random() * 0.8), color, grav, 0.6);
    }
  }
  update(dt: number) {
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.pos[j + 1] = -9999;
        this.alpha[i] = 0;
        continue;
      }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[j] *= d;
      this.vel[j + 1] = this.vel[j + 1] * d - this.grav[i] * dt;
      this.vel[j + 2] *= d;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, f * 1.6);
      this.size[i] = this.baseSize[i] * (1 + this.grow[i] * (1 - f)) * (0.4 + 0.6 * f);
      this.col[j] = this.base[j];
      this.col[j + 1] = this.base[j + 1];
      this.col[j + 2] = this.base[j + 2];
    }
    this.points.visible = any;
    if (any || this.dirty) {
      this.dirty = any;
      for (const k of ["position", "aColor", "aSize", "aAlpha"]) (this.geo.attributes[k] as T.BufferAttribute).needsUpdate = true;
    }
  }
  private dirty = true;
  dispose() {
    this.geo.dispose();
    (this.points.material as T.Material).dispose();
    this.points.removeFromParent();
  }
}

/** Ribbon that follows a sword blade. */
export class Trail {
  readonly mesh: T.Mesh;
  private max = 22;
  private pts: { a: T.Vector3; b: T.Vector3; age: number }[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private geo = new T.BufferGeometry();
  private rgb: T.Color;
  constructor(scene: T.Object3D, color = 0xbfe8ff) {
    this.rgb = new T.Color(color);
    this.pos = new Float32Array(this.max * 2 * 3);
    this.col = new Float32Array(this.max * 2 * 3);
    this.geo.setAttribute("position", new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage));
    this.geo.setAttribute("color", new T.BufferAttribute(this.col, 3).setUsage(T.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < this.max - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.mesh = new T.Mesh(
      this.geo,
      new T.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  update(dt: number, active: boolean, a: T.Vector3, b: T.Vector3) {
    for (const p of this.pts) p.age += dt;
    while (this.pts.length && this.pts[this.pts.length - 1].age > 0.2) this.pts.pop();
    if (active) {
      this.pts.unshift({ a: a.clone(), b: b.clone(), age: 0 });
      if (this.pts.length > this.max) this.pts.pop();
    }
    const n = this.pts.length;
    this.mesh.visible = n > 1;
    if (n < 2) return;
    for (let i = 0; i < this.max; i++) {
      const p = this.pts[Math.min(i, n - 1)];
      const f = i < n ? Math.max(0, 1 - p.age / 0.2) : 0;
      this.pos.set([p.a.x, p.a.y, p.a.z, p.b.x, p.b.y, p.b.z], i * 6);
      const c = f * f * 0.9;
      this.col.set([this.rgb.r * c * 0.4, this.rgb.g * c * 0.4, this.rgb.b * c * 0.4, this.rgb.r * c, this.rgb.g * c, this.rgb.b * c], i * 6);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
  dispose() {
    this.geo.dispose();
    (this.mesh.material as T.Material).dispose();
    this.mesh.removeFromParent();
  }
}

/** Expanding shockwave rings (pooled). */
export class Rings {
  private items: { m: T.Mesh; t: number; dur: number; r: number; on: boolean }[] = [];
  private geo = new T.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
  constructor(scene: T.Object3D, count = 6) {
    for (let i = 0; i < count; i++) {
      const m = new T.Mesh(
        this.geo,
        new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
      );
      m.visible = false;
      m.renderOrder = 4;
      scene.add(m);
      this.items.push({ m, t: 0, dur: 1, r: 1, on: false });
    }
  }
  spawn(x: number, y: number, z: number, radius: number, color: number, dur = 0.6) {
    const it = this.items.find((i) => !i.on) ?? this.items[0];
    it.on = true;
    it.t = 0;
    it.dur = dur;
    it.r = radius;
    it.m.position.set(x, y, z);
    (it.m.material as T.MeshBasicMaterial).color.set(color);
    it.m.visible = true;
  }
  update(dt: number) {
    for (const it of this.items) {
      if (!it.on) continue;
      it.t += dt;
      const f = it.t / it.dur;
      if (f >= 1) {
        it.on = false;
        it.m.visible = false;
        continue;
      }
      const s = 0.2 + it.r * (1 - (1 - f) * (1 - f));
      it.m.scale.set(s, 1, s);
      (it.m.material as T.MeshBasicMaterial).opacity = (1 - f) * 0.9;
    }
  }
  dispose() {
    this.geo.dispose();
    this.items.forEach((i) => ((i.m.material as T.Material).dispose(), i.m.removeFromParent()));
  }
}

export function createOrb(color = 0x66ddff) {
  const g = new T.Group();
  const core = new T.Mesh(new T.SphereGeometry(0.26, 14, 10), new T.MeshBasicMaterial({ color: 0xffffff }));
  const shell = new T.Mesh(
    new T.SphereGeometry(0.5, 14, 10),
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false }),
  );
  const glow = new T.Sprite(
    new T.SpriteMaterial({ map: glowTexture(), color, blending: T.AdditiveBlending, transparent: true, depthWrite: false }),
  );
  glow.scale.setScalar(3.4);
  g.add(core, shell, glow);
  g.visible = false;
  return { group: g, shell, glow };
}

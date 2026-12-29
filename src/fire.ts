/**
 * One fire system for every campfire: flame billboards, embers and smoke, animated entirely in shaders
 * (no per-particle work on the CPU). All fires share the geometry and materials; each only owns a position.
 * Detail drops with distance and very far fires are not drawn or animated at all.
 */
import * as T from "three";
import type { Settings } from "./settings";

/** Distances (metres from the camera): full detail, flames only, then nothing. Scaled per quality. */
export const FIRE_LOD = { near: 32, mid: 110 };
const QUALITY: Record<Settings["quality"], { reach: number; flames: number; embers: number; smoke: number }> = {
  low: { reach: 0.75, flames: 4, embers: 10, smoke: 4 },
  medium: { reach: 0.9, flames: 5, embers: 18, smoke: 6 },
  high: { reach: 1, flames: 6, embers: 26, smoke: 8 },
};

// hash without sin(): the sine version loses precision on phone GPUs after long play
const NOISE = `
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
const FOG = `float fogFade(float d){ return exp(-uFog * uFog * d * d); }`;
// every fire gets its own phase from its world position
const PHASE = `float phase = fract(modelMatrix[3].x * 0.137 + modelMatrix[3].z * 0.291) * 40.0;`;

/** `aSeed`: x, z offset from the centre, a random number, a size. */
function quads(count: number, seed: (i: number) => [number, number, number, number]) {
  const base = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const g = new T.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute("position", base.attributes.position);
  g.setAttribute("uv", base.attributes.uv);
  g.setAttribute("aSeed", new T.InstancedBufferAttribute(new Float32Array(Array.from({ length: count }, (_, i) => seed(i)).flat()), 4));
  g.instanceCount = count;
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 2, 0), 4.5);
  return g;
}
const rnd = (i: number, k: number) => ((((i + 1) * (k + 3) * 0.618034) % 1) + 1) % 1;

export function createFires(scene: T.Scene, spots: { x: number; y: number; z: number }[]) {
  const uniforms = { uTime: { value: 0 }, uNight: { value: 0 }, uFog: { value: 0 }, uScale: { value: 400 } };
  const material = (p: T.ShaderMaterialParameters) => new T.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, ...p });

  // premultiplied blending: solid enough to read against a bright day sky, glowing at night
  const flameMat = material({
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    side: T.DoubleSide,
    vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform float uFog; varying vec2 vUv; varying float vSeed; varying float vFade; ${FOG}
      void main(){ ${PHASE}
        vec3 c = (modelMatrix * vec4(aSeed.x, 0.0, aSeed.y, 1.0)).xyz;
        vec3 to = cameraPosition - c;
        vec3 side = normalize(vec3(to.z, 0.0, -to.x) + vec3(1e-4, 0.0, 0.0));
        float beat = 1.0 + 0.16 * sin(uTime * (7.0 + aSeed.z * 5.0) + aSeed.z * 20.0 + phase) + 0.09 * sin(uTime * 17.0 + aSeed.z * 9.0);
        vec3 w = c + side * position.x * 0.62 * aSeed.w;
        w.y += position.y * 1.15 * aSeed.w * beat;
        w.xz += normalize(to.xz + vec2(1e-4)) * 0.02 * aSeed.z;
        w += side * sin(uTime * 3.0 + aSeed.z * 30.0 + position.y * 2.0 + phase) * 0.07 * position.y * position.y;
        vUv = uv; vSeed = aSeed.z * 17.0 + phase; vFade = fogFade(length(to));
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: `uniform float uTime; uniform float uNight; varying vec2 vUv; varying float vSeed; varying float vFade; ${NOISE}
      void main(){
        vec2 p = vec2(vUv.x - 0.5, vUv.y);
        float t = mod(uTime, 512.0);
        float n = noise(vec2(p.x * 5.0 + vSeed, p.y * 3.2 - t * 2.6)) * 0.65 + noise(vec2(p.x * 11.0 - vSeed, p.y * 7.0 - t * 4.4)) * 0.35;
        p.x += (n - 0.5) * 0.34 * p.y;
        float width = 0.42 * (1.0 - p.y * p.y) * smoothstep(0.0, 0.16, p.y + 0.02);
        float m = smoothstep(width, width * 0.25, abs(p.x)) * smoothstep(1.0, 0.35, p.y + (0.5 - n) * 0.85);
        if (m < 0.02) discard;
        float heat = clamp(m * (1.25 - p.y * 1.3), 0.0, 1.0);
        vec3 col = mix(vec3(0.95, 0.12, 0.01), vec3(1.0, 0.46, 0.03), smoothstep(0.05, 0.42, heat));
        col = mix(col, vec3(1.0, 0.86, 0.36), smoothstep(0.5, 0.9, heat));
        float glow = mix(1.25, 1.9, uNight);
        gl_FragColor = vec4(col * m * glow * vFade * 0.8, m * 0.5 * vFade); }`,
  });
  const smokeMat = material({
    vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform float uFog; varying vec2 vUv; varying float vLife; varying float vSeed; varying float vFade; ${FOG}
      void main(){ ${PHASE}
        float life = fract(uTime * (0.16 + aSeed.z * 0.05) + aSeed.z + aSeed.w);
        vec3 c = (modelMatrix * vec4(aSeed.x * 0.5, 0.0, aSeed.y * 0.5, 1.0)).xyz;
        c.y += 0.9 + life * 3.6;
        c.x += life * life * 1.3 + sin(life * 5.0 + aSeed.z * 9.0 + phase) * 0.18;
        c.z += sin(life * 4.0 + aSeed.w * 7.0) * 0.22 + life * 0.3;
        float size = 0.35 + life * 1.25;
        vec4 mv = viewMatrix * vec4(c, 1.0);
        mv.xy += (position.xy - vec2(0.0, 0.5)) * size;
        vUv = uv; vLife = life; vSeed = aSeed.z * 31.0; vFade = fogFade(-mv.z) * smoothstep(0.4, 2.0, -mv.z);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uNight; varying vec2 vUv; varying float vLife; varying float vSeed; varying float vFade; ${NOISE}
      void main(){
        float d = length(vUv - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.2, d + (noise(vUv * 4.0 + vSeed + vLife * 2.0) - 0.5) * 0.7);
        a *= smoothstep(0.0, 0.18, vLife) * (1.0 - vLife) * 0.6 * vFade;
        if (a < 0.01) discard;
        vec3 day = mix(vec3(0.16, 0.14, 0.13), vec3(0.42, 0.41, 0.42), vLife);
        vec3 night = mix(vec3(0.09, 0.05, 0.035), vec3(0.04, 0.045, 0.065), vLife);
        gl_FragColor = vec4(mix(day, night, uNight), a); }`,
  });
  const emberMat = material({
    blending: T.AdditiveBlending,
    vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform float uFog; uniform float uScale; varying float vHeat; ${FOG}
      void main(){ ${PHASE}
        float life = fract(uTime * (0.35 + aSeed.z * 0.4) + aSeed.w);
        float swirl = uTime * 2.2 + aSeed.z * 40.0 + phase;
        vec3 p = vec3(aSeed.x + sin(swirl) * 0.28 * life + life * life * 0.5, 0.3 + life * (1.6 + aSeed.z * 1.8), aSeed.y + cos(swirl * 1.3) * 0.28 * life);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vHeat = (1.0 - life) * step(0.04, life) * fogFade(-mv.z);
        gl_PointSize = clamp((0.035 + aSeed.z * 0.035) * uScale / -mv.z, 1.0, 12.0);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uNight; varying float vHeat;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5 || vHeat < 0.02) discard;
        gl_FragColor = vec4(mix(vec3(1.0, 0.2, 0.02), vec3(1.0, 0.75, 0.25), vHeat) * mix(1.6, 3.0, uNight), vHeat * smoothstep(0.5, 0.2, d)); }`,
  });

  // one tall central tongue and a ring of smaller ones
  const flameSeed = (i: number): [number, number, number, number] =>
    i === 0 ? [0, 0, 0.13, 1.05] : [Math.cos(i * 2.4) * 0.2, Math.sin(i * 2.4) * 0.2, rnd(i, 1), 0.55 + rnd(i, 2) * 0.35];
  const scatterSeed = (r: number) => (i: number): [number, number, number, number] => [(rnd(i, 1) - 0.5) * r, (rnd(i, 4) - 0.5) * r, rnd(i, 2), rnd(i, 7)];
  const flameNear = quads(QUALITY.high.flames, flameSeed),
    flameFar = quads(2, flameSeed),
    smokeGeo = quads(QUALITY.high.smoke, (i) => [(rnd(i, 1) - 0.5) * 0.5, (rnd(i, 4) - 0.5) * 0.5, rnd(i, 2), i / QUALITY.high.smoke]),
    emberGeo = new T.BufferGeometry();
  emberGeo.setAttribute("position", new T.BufferAttribute(new Float32Array(QUALITY.high.embers * 3), 3));
  emberGeo.setAttribute("aSeed", new T.BufferAttribute(new Float32Array(Array.from({ length: QUALITY.high.embers }, (_, i) => scatterSeed(0.5)(i)).flat()), 4));
  emberGeo.boundingSphere = new T.Sphere(new T.Vector3(0, 2, 0), 4.5);

  const fires = spots.map((s) => {
    const group = new T.Group();
    group.position.set(s.x, s.y + 0.1, s.z);
    const flames = new T.Mesh(flameNear, flameMat),
      smoke = new T.Mesh(smokeGeo, smokeMat),
      embers = new T.Points(emberGeo, emberMat);
    smoke.renderOrder = 2;
    flames.renderOrder = 3;
    embers.renderOrder = 4;
    group.add(smoke, flames, embers);
    group.updateMatrixWorld(true);
    scene.add(group);
    return { group, flames, smoke, embers, tier: 0 };
  });
  let off = false;

  return {
    count: fires.length,
    /** `eye`: camera position; `scale`: pixels per metre at 1 m, for the embers. */
    update(t: number, eye: T.Vector3, night: number, fogDensity: number, scale: number, quality: Settings["quality"]) {
      const q = QUALITY[quality];
      uniforms.uTime.value = t % 3600;
      uniforms.uNight.value = night;
      uniforms.uFog.value = fogDensity;
      uniforms.uScale.value = scale;
      flameNear.instanceCount = q.flames;
      smokeGeo.instanceCount = q.smoke;
      emberGeo.setDrawRange(0, q.embers);
      for (let i = 0; i < fires.length; i++) {
        const f = fires[i],
          d = f.group.position.distanceTo(eye);
        // 2 m of hysteresis so a fire on a boundary does not flick between tiers
        const near = d < FIRE_LOD.near * q.reach + (f.tier === 2 ? 2 : 0),
          mid = d < FIRE_LOD.mid * q.reach + (f.tier > 0 ? 2 : 0);
        f.tier = off || !mid ? 0 : near ? 2 : 1;
        f.group.visible = f.tier > 0;
        f.flames.geometry = f.tier === 2 ? flameNear : flameFar;
        f.smoke.visible = f.embers.visible = f.tier === 2;
      }
    },
    /** Test hook: hide every fire to measure its cost. */
    setOff: (v: boolean) => (off = v),
    tiers: () => fires.map((f) => f.tier),
    dispose() {
      fires.forEach((f) => f.group.removeFromParent());
      [flameNear, flameFar, smokeGeo, emberGeo, flameMat, smokeMat, emberMat].forEach((r) => r.dispose());
    },
  };
}

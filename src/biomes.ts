/**
 * Coastline, lava, frozen pond, per-biome props and landmarks, weather,
 * footprints, hazards and night lighting.
 */
import * as T from "three";
import { paneMaterial } from "./castle";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Particles } from "./fx";
import { batch, part } from "./models";
import { castleMaterials } from "./castle";
import { createWater } from "./water";
import { rng } from "./textures";
import type { Physics } from "./physics";
import type { Spot } from "./land";
import { LAIR } from "./drake";
import {
  abs, biome, BRIDGES, clamp, COAST, cos, height, hypot, lavaSurface, max, min, PI, POND, POOLS, RIVER, riverZ, riverBed, LAVA_DEPTH, LAVA_MOUTH, SEA, road, sin, STONES_X,
} from "./world";

export type Hazards = { lava: boolean; thorns: boolean; pollen: boolean };

export function createBiomes(scene: T.Scene, phys: Physics, spots: Spot[]) {
  const R = rng(9177);
  const root = new T.Group();
  const emitters: { x: number; y: number; z: number; color: number; power: number; always?: boolean; fire?: boolean }[] = [];
  const thorns: [number, number, number][] = [],
    pollen: [number, number, number][] = [],
    vents: [number, number, number][] = [],
    fireflyHomes: [number, number][] = [];
  const at = (x: number, z: number) => height(x, z);
  const roadClear = (x: number, z: number) => !(abs(x - road(z)) < 4 && z > -21 && z < 60) && hypot(x - LAIR.x, z - LAIR.z) > 14 && lavaSurface(x, z) === null;
  /** Random clear point inside a biome. */
  function place(b: number, tries = 60): [number, number] | null {
    for (let i = 0; i < tries; i++) {
      const x = (R() - 0.5) * 184,
        z = (R() - 0.5) * 184;
      if (biome(x, z) !== b || !roadClear(x, z) || hypot(x, z - 42) < 9) continue;
      if ([[0, -20], [-68, -49], [74, -53], [-56, 56]].some(([a, c]) => hypot(x - a, z - c) < 26)) continue;
      // Keep the snow props clear of the ground directly beneath Cloudkeep's floating isle.
      if (b === 1 && hypot(x + 46, z + 32) < 22) continue;
      if (hypot(x - 46, z - 38) < 24 || hypot(x - POND.x, z - POND.z) < POND.r + 3) continue;
      return [x, z];
    }
    return null;
  }
  const scatter = (b: number, n: number, fn: (x: number, z: number, y: number) => void) => {
    for (let i = 0; i < n; i++) {
      const p = place(b);
      if (p) fn(p[0], p[1], at(p[0], p[1]));
    }
  };

  /* ---------------- glow materials (brighter at night) ---------------- */
  const lampMat = new T.MeshBasicMaterial({ color: 0xffb45a });
  const flameMat = new T.MeshBasicMaterial({ color: new T.Color(4, 1.4, 0.2) });
  const crystalMat = new T.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x2a9fd6, emissiveIntensity: 0.7, flatShading: true, roughness: 0.2 });
  const boxG = new T.BoxGeometry(),
    coneG = new T.ConeGeometry(1, 1, 6),
    octG = new T.OctahedronGeometry(1);
  // static emissive pieces are collected, then merged per material and area (few draw calls)
  const statics: T.Mesh[] = [];
  const glowMesh = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const o = new T.Mesh(g, m);
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    statics.push(o);
    return o;
  };
  const flame = (x: number, y: number, z: number, sx: number, sy: number) => {
    const o = new T.Mesh(coneG, flameMat);
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sx);
    o.userData.h = sy;
    scene.add(o);
    flames.push(o);
  };
  const mergeStatics = () => {
    const groups = new Map<string, T.Mesh[]>();
    for (const o of statics) {
      const key = (o.material as T.Material).uuid + ":" + Math.floor(o.position.x / 80) + ":" + Math.floor(o.position.z / 80);
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(o);
    }
    groups.forEach((list) => {
      const gs = list.map((o) => {
        o.updateMatrix();
        const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        g.deleteAttribute("uv");
        return g.applyMatrix4(o.matrix);
      });
      scene.add(new T.Mesh(mergeGeometries(gs)!, list[0].material));
      gs.forEach((g) => g.dispose());
    });
  };
  const flames: T.Mesh[] = [];
  const lantern = (x: number, z: number) => {
    const y = at(x, z);
    part(root, "cyl", 0x2b2a30, x, y + 1.0, z, 0.07, 2.0, 0.07);
    part(root, "box", 0x2b2a30, x, y + 2.32, z, 0.36, 0.08, 0.36);
    glowMesh(boxG, lampMat, x, y + 2.14, z, 0.22, 0.28, 0.22);
    phys.cyl(x, z, 0.12, y - 0.4, y + 2.3);
    emitters.push({ x, y: y + 2.1, z, color: 0xffa650, power: 16 });
  };
  const campfire = (name: string, x: number, z: number) => {
    const y = at(x, z);
    for (let i = 0; i < 8; i++) part(root, "ball", 0x77716a, x + cos(i * 0.785) * 0.55, y + 0.1, z + sin(i * 0.785) * 0.55, 0.16, 0.14, 0.16);
    phys.cyl(x, z, 0.6, y - 0.5, y + 0.42);
    spots.push({ type: "campfire", id: "fire:" + name, x, y, z, name, text: "" });
  };
  for (const z of [34, 22, 10, -2]) lantern(road(z) + (z % 24 === 10 ? -4.6 : 4.6), z);
  for (const [x, z] of [[-6, 45], [8, -3], [-30, 30], [-44, 42], [30, 58], [-50, -18], [56, -18]]) lantern(x, z);
  for (const [x, z] of [[0, -20], [-68, -49], [74, -53], [-56, 56]]) for (const s of [-3.6, 3.6]) lantern(x + s, z + 19.5);
  for (const s of spots) if (s.type === "campfire") emitters.push({ x: s.x, y: s.y + 1, z: s.z, color: 0xff8a30, power: 22, always: true, fire: true });

  /* ---------------- grassland: cottages, ruins, flower meadows, bramble ---------------- */
  const cottage = (x: number, z: number, ry: number) => {
    const y = at(x, z);
    const g = new T.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    root.add(g);
    part(g, "box", 0xe8d2a8, 0, 1.3, 0, 4.2, 2.8, 3.4);
    for (const s of [-1, 1]) {
      part(g, "box", 0x8a3f33, s * 1.17, 3.3, 0, 2.9, 0.22, 4.0, -s * 0.66);
      for (const zz of [-1.72, 1.72]) part(g, "box", 0x6b4424, s * 2.05, 1.3, zz, 0.18, 2.8, 0.08);
    }
    part(g, "box", 0x7a6a5a, 1.2, 3.6, -0.9, 0.55, 1.5, 0.55);
    part(g, "box", 0x6b4424, 0, 0.8, 1.73, 0.9, 1.7, 0.08);
    g.updateMatrixWorld(true);
    for (const [wx, wz] of [[-1.35, 1.72], [1.35, 1.72], [-1.2, -1.72], [1.2, -1.72]]) {
      const p = g.localToWorld(new T.Vector3(wx, 1.45, wz));
      glowMesh(boxG, lampMat, p.x, p.y, p.z, 0.65, 0.65, 0.06).rotation.y = ry;
    }
    const p = g.localToWorld(new T.Vector3(0, 1.6, 2.6));
    emitters.push({ x: p.x, y: p.y, z: p.z, color: 0xffb060, power: 14 });
    phys.box(x, z, 2.15, 1.75, ry, y - 1, y + 3.4);
  };
  cottage(-20, 54, 0.6);
  cottage(16, 60, -0.5);
  cottage(-10, 68, 2.9);
  const column = (x: number, z: number, h: number) => {
    const y = at(x, z);
    part(root, "cyl", 0xb9b3a2, x, y + h / 2, z, 0.38, h, 0.38);
    part(root, "box", 0xa29c8c, x, y + 0.12, z, 1.1, 0.25, 1.1);
    if (h > 2.5) part(root, "box", 0xa29c8c, x, y + h + 0.12, z, 1.0, 0.25, 1.0);
    phys.cyl(x, z, 0.42, y - 0.5, y + h);
  };
  // landmark: broken amphitheatre
  for (let i = 0; i < 9; i++) column(-30 + cos(i * 0.7) * 6, 16 + sin(i * 0.7) * 6, 1.2 + R() * 2.6);
  scatter(0, 12, (x, z) => column(x, z, 0.7 + R() * 2.4));
  scatter(0, 60, (x, z) => {
    const c = [0xff5470, 0xffd23f, 0x8f7bff, 0xffffff][(R() * 4) | 0];
    for (let k = 0; k < 9; k++) {
      const px = x + (R() - 0.5) * 2.6,
        pz = z + (R() - 0.5) * 2.6,
        y = at(px, pz);
      part(root, "tip", 0x4f8a34, px, y + 0.2, pz, 0.03, 0.42, 0.03);
      part(root, "rock", c, px, y + 0.38, pz, 0.1, 0.06, 0.1);
    }
  });
  scatter(0, 16, (x, z, y) => {
    thorns.push([x, z, 1.3]);
    for (let k = 0; k < 22; k++) {
      const a = R() * 6.28,
        d = R() * 1.2;
      part(root, "tip", k % 3 ? 0x3d4a22 : 0x6b2d2d, x + cos(a) * d, y + 0.3, z + sin(a) * d, 0.09, 0.6 + R() * 0.4, 0.09, (R() - 0.5) * 1.6);
    }
  });

  /* ---------------- snow: snowmen, igloos, ice crystals, icicles, frozen pond ---------------- */
  scatter(1, 10, (x, z, y) => {
    const s = 0.8 + R() * 0.4;
    for (const [h, r] of [[0.45, 0.55], [1.2, 0.4], [1.72, 0.28]]) part(root, "ball", 0xf4f8ff, x, y + h * s, z, r * s, r * s, r * s);
    part(root, "tip", 0xff8a20, x, y + 1.72 * s, z + 0.36 * s, 0.06, 0.3, 0.06).rotation.x = PI / 2;
    part(root, "cyl", 0x23232c, x, y + 2.02 * s, z, 0.2 * s, 0.32 * s, 0.2 * s);
    for (const k of [-1, 1]) part(root, "cyl", 0x5a3a20, x + k * 0.6 * s, y + 1.3 * s, z, 0.03, 0.7 * s, 0.03, -k * 1.1);
    phys.cyl(x, z, 0.5 * s, y - 0.5, y + 1.6 * s);
  });
  const igloo = (x: number, z: number) => {
    const y = at(x, z);
    const dome = new T.Mesh(new T.SphereGeometry(2, 14, 6, 0, PI * 2, 0, PI / 2), new T.MeshStandardMaterial({ color: 0xdfeeff, flatShading: true }));
    dome.position.set(x, y - 0.1, z);
    dome.castShadow = dome.receiveShadow = true;
    scene.add(dome);
    part(root, "cyl", 0xc9def5, x, y + 0.45, z + 2, 0.75, 1.5, 0.75).rotation.x = PI / 2;
    glowMesh(boxG, lampMat, x, y + 0.45, z + 2.77, 0.7, 0.75, 0.04);
    phys.cyl(x, z, 1.9, y - 1, y + 1.5);
    emitters.push({ x, y: y + 0.8, z: z + 3.2, color: 0xffa040, power: 12 });
  };
  igloo(-52, -8);
  igloo(-47, -2);
  campfire("Frostfire Camp", -54, -2);
  campfire("Mirror Ice", POND.x + 13.5, POND.z + 3);
  scatter(1, 26, (x, z, y) => {
    for (let k = 0; k < 4; k++) {
      const h = 0.5 + R() * 1.4;
      const c = glowMesh(octG, crystalMat, x + (R() - 0.5), y + h * 0.3, z + (R() - 0.5), 0.18 + R() * 0.12, h * 0.6, 0.18);
      c.rotation.z = (R() - 0.5) * 0.7;
    }
    phys.cyl(x, z, 0.55, y - 0.5, y + 0.9);
  });
  // icicles under the island rims and Frosthold's parapets
  const icicle = (x: number, y: number, z: number) => {
    const h = 0.35 + R() * 0.9;
    const c = glowMesh(coneG, crystalMat, x, y - h / 2, z, 0.09, h, 0.09);
    c.rotation.x = PI;
  };
  for (let i = 0; i < 46; i++) {
    const x = -68 - 16 + i * 0.72;
    if (abs(x + 68) > 2.6) icicle(x, height(-68, -49) + 7.45, -49 + 17.55);
  }
  // frozen pond
  const ice = new T.Mesh(
    new T.RingGeometry(POND.hole, POND.r, 40, 3).rotateX(-PI / 2),
    new T.MeshStandardMaterial({ color: 0x9fd6f2, transparent: true, opacity: 0.86, roughness: 0.08, metalness: 0.35 }),
  );
  ice.position.set(POND.x, POND.level + 0.17, POND.z);
  ice.receiveShadow = true;
  scene.add(ice);
  const pondWater = createWater(POND, POND.hole + 0.5, 0.4);
  scene.add(pondWater.mesh);
  for (let i = 0; i < 12; i++) part(root, "ball", 0xe8f4ff, POND.x + cos(i * 0.52) * (POND.r + 0.6), POND.level + 0.2, POND.z + sin(i * 0.52) * (POND.r + 0.6), 0.6 + R() * 0.5, 0.35, 0.6);

  /* ---------------- ash: lava, crossings, obsidian, vents, bones, chains, braziers, gate ---------------- */
  const lavaUniforms = { uTime: { value: 0 } };
  const lavaMat = new T.ShaderMaterial({
    uniforms: lavaUniforms,
    vertexShader: `varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; varying vec2 vW;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 p = vW * 0.55 + vec2(uTime * 0.22, sin(uTime * 0.3) * 0.4);
        float a = n(p + n(p * 2.0 - uTime * 0.15)), b = n(p * 3.1 + uTime * 0.2);
        float crust = smoothstep(0.42, 0.7, a * 0.75 + b * 0.25);
        vec3 col = mix(vec3(2.6, 0.85, 0.08), vec3(0.22, 0.025, 0.01), crust);
        col += vec3(1.6, 1.0, 0.2) * pow(1.0 - abs(a - 0.45) * 2.0, 8.0) * (1.0 - crust);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // the river surface: a ribbon down the channel and over the lip. Flow-mapped, so the
  // crust drifts downstream and speeds up where the bed steepens and at the fall.
  {
    const along: { x: number; y: number; z: number; speed: number }[] = [];
    for (let x = RIVER.x0 + 0.5; x < RIVER.x1; x += 1) along.push({ x, y: riverBed(x) + LAVA_DEPTH, z: riverZ(x), speed: 0.7 + Math.min(1.4, (riverBed(x - 1) - riverBed(x + 1)) * 45) });
    const top = riverBed(RIVER.x1) + LAVA_DEPTH;
    for (let i = 0; i <= 14; i++) {
      const f = i / 14,
        x = RIVER.x1 + f * 2.8;
      along.push({ x, y: top - (top - SEA + 0.4) * f * f, z: riverZ(x), speed: 2.2 + f * 2.8 });
    }
    const ACROSS = 8,
      pos: number[] = [],
      uv: number[] = [],
      speed: number[] = [],
      index: number[] = [];
    let len = 0;
    along.forEach((p, i) => {
      const q = along[Math.max(0, i - 1)],
        n = along[Math.min(along.length - 1, i + 1)];
      len += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      const tx = n.x - q.x,
        tz = n.z - q.z,
        tl = Math.hypot(tx, tz) || 1;
      for (let k = 0; k <= ACROSS; k++) {
        const a = (k / ACROSS) * 2 - 1,
          w = (RIVER.half + 0.45) * (i < 3 ? 0.4 + i * 0.2 : p.x > RIVER.x1 ? 0.8 : 1);
        pos.push(p.x - (tz / tl) * a * w, p.y, p.z + (tx / tl) * a * w);
        uv.push(len, a);
        speed.push(p.speed);
        if (i && k) {
          const c = i * (ACROSS + 1) + k,
            d = c - ACROSS - 1;
          index.push(d - 1, d, c - 1, c - 1, d, c);
        }
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setAttribute("aSpeed", new T.Float32BufferAttribute(speed, 1));
    g.setIndex(index);
    const mat = new T.ShaderMaterial({
      uniforms: lavaUniforms,
      side: T.DoubleSide,
      vertexShader: `attribute float aSpeed; varying vec2 vUv; varying float vS; void main(){ vUv = uv; vS = aSpeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vS;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        vec2 plates(vec2 p){ float a = n(p * vec2(0.55, 0.9)) , b = n(p * 1.7 + 7.0); return vec2(a * 0.7 + b * 0.3, n(p * 1.15 + vec2(b, a) * 1.5)); }
        void main(){
          // two half-phased layers cross-faded: the flow-map technique of the gorge river
          float p0 = fract(uTime * 0.22), p1 = fract(uTime * 0.22 + 0.5);
          vec2 base = vec2(vUv.x, vUv.y * 2.9);
          vec2 flow = vec2(vS * (1.25 - 0.45 * vUv.y * vUv.y) * 4.5, 0.0);
          vec2 s = mix(plates(base - flow * p0), plates(base - flow * p1 + 3.7), abs(1.0 - 2.0 * p0));
          float crust = smoothstep(0.27, 0.46, s.x) * (1.0 - smoothstep(1.6, 3.2, vS));
          float crack = pow(1.0 - clamp(abs(s.y - 0.5) * 7.0, 0.0, 1.0), 2.0);
          vec3 hot = mix(vec3(1.7, 0.4, 0.03), vec3(2.6, 1.1, 0.16), smoothstep(0.42, 0.22, s.x));
          vec3 rock = vec3(0.075, 0.03, 0.028) + vec3(2.8, 0.75, 0.06) * crack;
          vec3 col = mix(hot, rock, crust);
          col = mix(col, vec3(1.7, 0.35, 0.02), smoothstep(0.75, 1.0, abs(vUv.y)) * 0.6);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const river = new T.Mesh(g, mat);
    river.name = "lava-river";
    scene.add(river);
    for (let x = 50; x < RIVER.x1; x += 9) emitters.push({ x, y: riverBed(x) + 2, z: riverZ(x), color: 0xff5a10, power: 18, always: true });
    // source vent, and black rock where the lava cools in the sea
    for (let i = 0; i < 9; i++) {
      const a = 0.9 + (i / 9) * PI * 1.45;
      part(root, "rock", 0x1b141a, RIVER.x0 + cos(a) * 3.4, riverBed(RIVER.x0) + 0.8, riverZ(RIVER.x0) + sin(a) * 3.4, 1.1, 1.3 + R() * 0.9, 1.1, R());
    }
    for (let i = 0; i < 16; i++) {
      const a = -1.5 + (i / 15) * 3,
        d = 2.2 + R() * 3.6,
        x = LAVA_MOUTH.x + cos(a) * d,
        z = LAVA_MOUTH.z + sin(a) * d,
        sc = 0.5 + R() * 1.1;
      part(root, "rock", i % 3 ? 0x141016 : 0x241b20, x, SEA - 0.25 + R() * 0.25, z, sc, sc * 0.6, sc, R());
      phys.cyl(x, z, sc * 0.8, SEA - 3, SEA - 0.25 + sc * 0.35);
    }
  }
  // embers, sparks, smoke and steam (pooled)
  const lavaGlow = new Particles(scene, 170, true),
    lavaHaze = new Particles(scene, 130, false);
  let lavaAcc = 0;
  const lavaWeather = (dt: number, px: number, pz: number, low: boolean) => {
    lavaGlow.update(dt);
    lavaHaze.update(dt);
    if (px < 15 || px > 210 || Math.abs(pz + 16) > 65) return;
    lavaAcc = Math.min(0.2, lavaAcc + dt * (low ? 0.5 : 1));
    while (lavaAcc > 0.05) {
      lavaAcc -= 0.05;
      const x = clamp(px + (Math.random() - 0.5) * 50, RIVER.x0 + 1, RIVER.x1),
        z = riverZ(x) + (Math.random() - 0.5) * RIVER.half * 1.6,
        y = riverBed(x) + LAVA_DEPTH + 0.1;
      lavaGlow.emit(x, y, z, (Math.random() - 0.5) * 0.7, 0.8 + Math.random() * 1.4, (Math.random() - 0.5) * 0.7, 2.4, 0.11, 0xff7a20, -0.15);
      if (Math.random() < 0.18) for (let i = 0; i < 5; i++) lavaGlow.emit(x, y, z, (Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3, 0.7, 0.08, 0xffd060, 7);
      if (Math.random() < 0.4) lavaHaze.emit(x, y + 0.3, z, 0.4, 1.1, 0.15, 3.2, 0.7, 0x3c2e32, 0, 0.2, 0.55);
      if (Math.hypot(px - LAVA_MOUTH.x, pz - LAVA_MOUTH.z) < 70)
        for (let i = 0; i < 2; i++) {
          const mx = LAVA_MOUTH.x + (Math.random() - 0.3) * 3,
            mz = LAVA_MOUTH.z + (Math.random() - 0.5) * 5;
          lavaHaze.emit(mx, SEA + 0.2, mz, 0.6 + Math.random(), 1.6 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8, 2.6, 0.9, 0xe8e2dc, -0.2, 0.3, 0.8);
          if (Math.random() < 0.3) lavaGlow.emit(mx, SEA + 0.3, mz, (Math.random() - 0.5) * 4, 3 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.8, 0.12, 0xffb040, 9);
        }
    }
  };
  for (const [px, pz, r] of POOLS) {
    const y = height(px, pz) + 0.65;
    glowMesh(new T.CircleGeometry(r + 0.15, 28).rotateX(-PI / 2), lavaMat, px, y, pz, 1, 1, 1);
    for (let i = 0; i < 14; i++) part(root, "rock", 0x221a22, px + cos(i * 0.45) * (r + 1), at(px + cos(i * 0.45) * (r + 1), pz + sin(i * 0.45) * (r + 1)), pz + sin(i * 0.45) * (r + 1), 0.5, 0.35, 0.5);
    emitters.push({ x: px, y: y + 1.5, z: pz, color: 0xff5a10, power: 18, always: true });
  }
  // stone bridges: a ramp deck from bank to bank, with parapets
  for (const bx of BRIDGES) {
    const cz = riverZ(bx),
      hz = bx > 100 ? 5.4 : 4.6;
    const y0 = at(bx, cz - hz) + 0.04,
      y1 = at(bx, cz + hz) + 0.04;
    phys.ramp(bx, cz, 2.2, hz, 1, y0, y1);
    const tilt = -Math.atan2(y1 - y0, hz * 2);
    const deck = part(root, "box", 0x5a4c58, bx, (y0 + y1) / 2 - 0.16, cz, 4.4, 0.34, hz * 2);
    deck.rotation.x = tilt;
    for (const s of [-1, 1]) {
      part(root, "box", 0x3a2f3c, bx + s * 2.05, (y0 + y1) / 2 + 0.35, cz, 0.3, 0.7, hz * 2).rotation.x = tilt;
      phys.box(bx + s * 2.05, cz, 0.16, hz - 0.6, 0, Math.min(y0, y1) - 0.5, Math.max(y0, y1) + 0.75);
      for (const e of [-1, 1]) part(root, "cyl", 0x2a2230, bx + s * 2.05, (e < 0 ? y0 : y1) + 0.6, cz + e * (hz - 0.3), 0.28, 1.3, 0.28);
    }
  }
  // stepping stones
  {
    const cz = riverZ(STONES_X);
    const y0 = at(STONES_X, cz - 4.2),
      y1 = at(STONES_X, cz + 4.2);
    for (let i = 0; i < 5; i++) {
      const z = cz - 3.2 + i * 1.6,
        x = STONES_X + (i % 2 ? 0.35 : -0.35),
        top = y0 + ((y1 - y0) * (i + 1)) / 6 + 0.06;
      part(root, "cyl", 0x4a3f4c, x, top - 0.75, z, 0.82, 1.5, 0.82);
      phys.cyl(x, z, 0.85, top - 1.5, top);
    }
  }
  scatter(2, 34, (x, z, y) => {
    for (let k = 0; k < 3; k++) part(root, "tip", 0x17121c, x + (R() - 0.5) * 1.4, y + 0.5, z + (R() - 0.5) * 1.4, 0.35 + R() * 0.3, 1 + R() * 2, 0.35, (R() - 0.5) * 0.7);
    phys.cyl(x, z, 0.8, y - 0.5, y + 1.2);
  });
  scatter(2, 9, (x, z, y) => {
    part(root, "rim", 0x2b1f28, x, y + 0.45, z, 0.6, -0.95, 0.6);
    glowMesh(new T.CircleGeometry(0.36, 10).rotateX(-PI / 2), lavaMat, x, y + 0.94, z, 1, 1, 1);
    phys.cyl(x, z, 0.85, y - 0.5, y + 0.9);
    vents.push([x, y + 1, z]);
  });
  scatter(2, 18, (x, z, y) => {
    for (let k = 0; k < 12; k++) part(root, "tip", 0xd8cfb8, x + (R() - 0.5) * 1.3, y + 0.08 + k * 0.012, z + (R() - 0.5) * 1.3, 0.05, 0.6, 0.05, PI / 2 + (R() - 0.5)).rotation.y = R() * 6;
    for (let k = 0; k < 3; k++) part(root, "ball", 0xe6dcc4, x + (R() - 0.5), y + 0.2, z + (R() - 0.5), 0.2, 0.18, 0.22);
  });
  scatter(2, 14, (x, z, y) => {
    // charred tree
    part(root, "rim", 0x161012, x, y + 1.4, z, 0.22, 2.8, 0.22);
    for (let k = 0; k < 4; k++) part(root, "tip", 0x1d1416, x + cos(k * 1.7) * 0.45, y + 1.9 + k * 0.25, z + sin(k * 1.7) * 0.45, 0.08, 1.3, 0.08, -cos(k * 1.7) * 1.1).rotation.x = sin(k * 1.7) * 1.1;
    phys.cyl(x, z, 0.28, y - 0.5, y + 2.8);
  });
  const brazier = (x: number, z: number) => {
    const y = at(x, z);
    part(root, "cyl", 0x26222a, x, y + 0.55, z, 0.12, 1.1, 0.12);
    part(root, "rim", 0x33303a, x, y + 1.2, z, 0.45, 0.3, 0.45);
    flame(x, y + 1.65, z, 0.3, 0.7);
    phys.cyl(x, z, 0.35, y - 0.5, y + 1.35);
    emitters.push({ x, y: y + 2, z, color: 0xff6a18, power: 20, always: true });
  };
  for (const x of [70, 78]) brazier(x, 0);
  for (const x of [52, 62]) brazier(x, -18);
  // landmark: the ruined dark gate, with hanging chains
  {
    const gx = 64,
      gz = -4;
    const y = at(gx, gz + 6);
    for (const s of [-1, 1]) {
      part(root, "box", 0x221a28, gx + s * 3.2, at(gx + s * 3.2, gz + 6) + 2.8, gz + 6, 1.5, 6.4, 1.5);
      phys.box(gx + s * 3.2, gz + 6, 0.75, 0.75, 0, y - 2, y + 6);
      part(root, "tip", 0x17121c, gx + s * 3.2, y + 6.7, gz + 6, 0.9, 1.8, 0.9);
      for (let k = 0; k < 9; k++) {
        const link = new T.Mesh(new T.TorusGeometry(0.17, 0.045, 5, 8), new T.MeshStandardMaterial({ color: 0x55505c, metalness: 0.7, roughness: 0.4 }));
        link.position.set(gx + s * 1.9, y + 5.4 - k * 0.26, gz + 6);
        link.rotation.y = k % 2 ? PI / 2 : 0;
        statics.push(link);
      }
    }
    part(root, "box", 0x221a28, gx - 0.8, y + 5.9, gz + 6, 6.2, 0.9, 1.3, 0.07);
  }

  /* ---------------- elysian gardens: marble arches, fountain, statues, sleep blooms ---------------- */
  const arch = (x: number, z: number, ry: number) => {
    const y = at(x, z),
      cx = cos(ry) * 1.5,
      cz = -sin(ry) * 1.5;
    for (const s of [-1, 1]) {
      part(root, "cyl", 0xf6efe4, x + s * cx, y + 1.5, z + s * cz, 0.22, 3, 0.22);
      phys.cyl(x + s * cx, z + s * cz, 0.26, y - 0.5, y + 3);
    }
    part(root, "box", 0xe8ddd0, x, y + 3.15, z, 3.7, 0.3, 0.55).rotation.y = ry;
    for (let k = 0; k < 7; k++) part(root, "ball", k % 2 ? 0xff9ec4 : 0x7fc96a, x + cx * (k / 3 - 1), y + 3.4, z + cz * (k / 3 - 1), 0.3, 0.22, 0.3);
  };
  scatter(3, 9, (x, z) => arch(x, z, R() * 3));
  {
    const x = -38,
      z = 34,
      y = at(x, z);
    part(root, "rim", 0xe8e2d6, x, y + 0.35, z, 2.4, 0.7, 2.4);
    glowMesh(new T.CircleGeometry(2.1, 24).rotateX(-PI / 2), crystalMat, x, y + 0.72, z, 1, 1, 1);
    part(root, "cyl", 0xf6efe4, x, y + 1.3, z, 0.25, 1.8, 0.25);
    part(root, "rim", 0xf6efe4, x, y + 2.25, z, 0.9, 0.25, 0.9);
    glowMesh(octG, crystalMat, x, y + 2.75, z, 0.25, 0.5, 0.25);
    phys.cyl(x, z, 2.4, y - 0.5, y + 0.7);
  }
  scatter(3, 6, (x, z, y) => {
    part(root, "box", 0xd9d2c6, x, y + 0.4, z, 1, 0.8, 1);
    part(root, "rim", 0xf6efe4, x, y + 1.5, z, 0.4, 1.4, 0.3);
    part(root, "ball", 0xf6efe4, x, y + 2.45, z, 0.27, 0.3, 0.27);
    for (const s of [-1, 1]) part(root, "tip", 0xf0e8da, x + s * 0.6, y + 2, z + 0.1, 0.22, 1.4, 0.08, -s * 0.9);
    phys.box(x, z, 0.5, 0.5, 0, y - 0.5, y + 2.6);
  });
  scatter(3, 14, (x, z, y) => {
    pollen.push([x, z, 1.5]);
    for (let k = 0; k < 7; k++) {
      const px = x + (R() - 0.5) * 2.2,
        pz = z + (R() - 0.5) * 2.2;
      part(root, "cyl", 0x3f7a4a, px, at(px, pz) + 0.3, pz, 0.03, 0.6, 0.03);
      part(root, "ball", 0xc060e0, px, at(px, pz) + 0.65, pz, 0.2, 0.14, 0.2);
      part(root, "ball", 0xffe070, px, at(px, pz) + 0.75, pz, 0.07, 0.07, 0.07);
    }
    void y;
  });
  // lair: storm-split rocks
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * PI * 2 + 0.3;
    const x = LAIR.x + cos(a) * 16.5,
      z = LAIR.z + sin(a) * 13,
      y = at(x, z);
    if (z > COAST - 3) continue;
    part(root, "tip", 0x3a3e4c, x, y + 1.3, z, 1.2, 3 + R() * 2, 1.2, (R() - 0.5) * 0.4);
    glowMesh(octG, crystalMat, x, y + 0.6, z + 1, 0.2, 0.55, 0.2);
    phys.cyl(x, z, 1, y - 1, y + 2);
  }

  batch(root, scene, true, 64);
  mergeStatics();

  /* ---------------- weather, fireflies, footprints ---------------- */
  const flakes = new Particles(scene, 700, false);
  const drift = new Particles(scene, 180, true);
  const printGeo = new T.CircleGeometry(0.11, 8).rotateX(-PI / 2).scale(1, 1, 1.6);
  const prints = Array.from({ length: 40 }, () => {
    const m = new T.Mesh(printGeo, new T.MeshBasicMaterial({ color: 0x5e7296, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    m.visible = false;
    scene.add(m);
    return { m, t: 0 };
  });
  let printI = 0;
  const lights = [0, 1, 2].map(() => {
    const l = new T.PointLight(0xffa24a, 0, 15, 1.5);
    scene.add(l);
    return l;
  });
  const flyHomesSrc = [[-12, 33], [14, 30], [-9, 22], [8, 16], [-13, 10], [15, 5], [-15, 40], [16, 44], [-38, 34], [-30, 16]] as const;
  flyHomesSrc.forEach(([x, z]) => fireflyHomes.push([x, z]));
  let lightT = 0,
    emitAcc = 0,
    gust = 0;
  let near: typeof emitters = [];

  return {
    pondWater,
    emitters,
    footprint(x: number, y: number, z: number, yaw: number, side: number) {
      const p = prints[printI++ % prints.length];
      p.m.position.set(x + cos(yaw) * side * 0.14, y + 0.04, z + sin(yaw) * side * 0.14);
      p.m.rotation.y = -yaw;
      p.m.visible = true;
      p.t = 14;
    },
    hazards(x: number, y: number, z: number): Hazards {
      const s = lavaSurface(x, z);
      const inside = (list: [number, number, number][]) => list.some(([a, b, r]) => hypot(x - a, z - b) < r && abs(y - height(a, b)) < 1);
      return { lava: s !== null && y < s + 0.22, thorns: inside(thorns), pollen: inside(pollen) };
    },
    update(dt: number, t: number, px: number, py: number, pz: number, night: number, low: boolean) {
      lavaUniforms.uTime.value = t;
      lavaWeather(dt, px, pz, low);
      pondWater.uniforms.uTime.value = t;
      lampMat.color.setRGB(1, 0.62, 0.28).multiplyScalar(0.55 + 2.4 * night);
      paneMaterial.opacity = night * 0.85;
      castleMaterials().glow.color.setRGB(1.9, 1.7, 1.5).multiplyScalar(0.8 + 0.75 * night);
      for (let i = 0; i < flames.length; i++) flames[i].scale.y = flames[i].userData.h * (1 + 0.22 * sin(t * 9 + i * 2));
      for (const p of prints)
        if (p.m.visible) {
          p.t -= dt;
          (p.m.material as T.MeshBasicMaterial).opacity = clamp(p.t / 6) * 0.5;
          if (p.t <= 0) p.m.visible = false;
        }
      // nearest light emitters share three real lights; everything else is emissive only
      lightT -= dt;
      if (lightT <= 0) {
        lightT = 0.3;
        near = emitters
          .filter((e) => (e.always || night > 0.15) && abs(e.y - py) < 9 && hypot(e.x - px, e.z - pz) < 30)
          .sort((a, b) => hypot(a.x - px, a.z - pz) - hypot(b.x - px, b.z - pz))
          .slice(0, low ? 2 : 3);
      }
      lights.forEach((l, i) => {
        const e = near[i];
        if (e) {
          l.position.set(e.x, e.y, e.z);
          l.color.setHex(e.color);
          // campfires flicker harder, each in its own rhythm, and the light wanders a little
          const ph = e.x * 1.7 + e.z,
            flicker = e.fire ? 0.13 * sin(t * 11 + ph) + 0.08 * sin(t * 23.7 + ph * 2) + 0.05 * sin(t * 4.3 + ph) : 0.07 * sin(t * 15 + i * 3);
          if (e.fire) l.position.x += 0.06 * sin(t * 13 + ph);
          l.intensity = e.power * (0.35 + 0.65 * night) * (1 + flicker);
        } else l.intensity = 0;
      });
      // weather follows the player and depends on the biome
      const b = biome(px, pz);
      emitAcc += dt * (low ? 0.45 : 1);
      gust = 1.6 + sin(t * 0.23) * 1.8;
      while (emitAcc > 0.02) {
        emitAcc -= 0.02;
        const rx = px + (Math.random() - 0.5) * 30,
          rz = pz + (Math.random() - 0.5) * 30;
        if (b === 1) for (let k = 0; k < 3; k++) flakes.emit(rx + (Math.random() - 0.5) * 8, py + 3 + Math.random() * 8, rz + (Math.random() - 0.5) * 8, gust, -1.8 - Math.random(), gust * 0.35, 4, 0.085, 0xffffff);
        else if (b === 2) {
          flakes.emit(rx, py + 3 + Math.random() * 6, rz, 0.5, -0.9, 0.2, 4, 0.08, 0x3a3238);
          drift.emit(rx, height(rx, rz) + 0.2, rz, (Math.random() - 0.5) * 0.6, 0.8 + Math.random(), (Math.random() - 0.5) * 0.6, 2.5, 0.09, 0xff7a20);
        } else if (b === 3 && Math.random() < 0.5) flakes.emit(rx, py + 3 + Math.random() * 4, rz, 0.9, -0.7, 0.4 * sin(t), 5, 0.12, Math.random() < 0.6 ? 0xff9ec4 : 0xffe0ee);
        else if (b === 0) {
          // passing showers, otherwise drifting pollen
          if (t % 260 > 205) for (let k = 0; k < 4; k++) flakes.emit(rx + k, py + 8 + Math.random() * 3, rz - k, 1, -13, 0, 0.75, 0.06, 0x9cc4e8);
          else if (Math.random() < 0.12) flakes.emit(rx, py + 0.5 + Math.random() * 3, rz, 0.7, 0.05, 0.3, 4, 0.04, 0xfff2b0);
        }
        for (const [vx, vy, vz] of vents) if (Math.random() < 0.05 && hypot(vx - px, vz - pz) < 30) {
          drift.emit(vx, vy, vz, (Math.random() - 0.5) * 1.5, 3 + Math.random() * 3, (Math.random() - 0.5) * 1.5, 1.2, 0.16, 0xff8020, 4);
          flakes.emit(vx, vy, vz, 0.4, 1.6, 0.2, 2.5, 0.7, 0x4a3c44, 0, 0.2, 0.5);
        }
        if (night > 0.6 && Math.random() < 0.25) {
          const [fx, fz] = fireflyHomes[(Math.random() * fireflyHomes.length) | 0];
          if (hypot(fx - px, fz - pz) < 40) drift.emit(fx + (Math.random() - 0.5) * 4, height(fx, fz) + 0.5 + Math.random() * 2, fz + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5, 3, 0.11, 0xd8ff70);
        }
      }
      flakes.update(dt);
      drift.update(dt);
      void max;
      void min;
    },
    dispose() {
      flakes.dispose();
      drift.dispose();
    },
  };
}

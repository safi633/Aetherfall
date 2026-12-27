/** The gorge river (flow-mapped water) and the rope bridge across it. */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GORGE, gorgeZ, height, SEA } from "./world";
import type { Physics } from "./physics";
import { woodTexture } from "./textures";
import { WEAR_GLSL, wear } from "./render/surfaces";
import { reflection, REFLECT_GLSL } from "./render/reflect";

export function createGorge(scene: T.Scene, phys: Physics) {
  /* ---- river: a ribbon whose per-vertex flow vector follows the channel ---- */
  const pos: number[] = [], flow: number[] = [], uv: number[] = [], idx: number[] = [];
  const N = 90;
  for (let i = 0; i <= N; i++) {
    const x = GORGE.x0 + 8 + (i / N) * 70;
    const dz = gorgeZ(x + 0.5) - gorgeZ(x - 0.5);
    const l = Math.hypot(1, dz);
    for (let j = 0; j <= 6; j++) {
      const v = j / 6;
      pos.push(x, SEA + 0.04, gorgeZ(x) + (v - 0.5) * 11);
      flow.push(1 / l, dz / l);
      uv.push(i / N, v);
    }
    if (i < N) for (let j = 0; j < 6; j++) {
      const a = i * 7 + j, b = a + 7;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const rg = new T.BufferGeometry();
  rg.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  rg.setAttribute("flow", new T.Float32BufferAttribute(flow, 2));
  rg.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  rg.setIndex(idx);
  const water = new T.ShaderMaterial({
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), uTime: { value: 0 }, uLight: { value: 1 }, ...reflection.uniforms },
    transparent: true, depthWrite: false, fog: true,
    vertexShader: `attribute vec2 flow; varying vec2 vFlow; varying vec2 vUv; varying vec3 vW; varying vec4 vClip;
      #include <fog_pars_vertex>
      void main(){ vFlow = flow; vUv = uv; vW = position; vec4 mvPosition = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition; vClip = gl_Position;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uTime, uLight; varying vec2 vFlow; varying vec2 vUv; varying vec3 vW; varying vec4 vClip;
      #include <fog_pars_fragment>
      ${REFLECT_GLSL}
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        // flow map: two phases advected along the flow vector, cross-faded so it never stretches
        float p0 = fract(uTime * 0.45), p1 = fract(uTime * 0.45 + 0.5), w = abs(1.0 - 2.0 * p0);
        vec2 q = vW.xz * 0.8;
        float a = n(q - vFlow * p0 * 3.4) * 0.65 + n(q * 2.7 - vFlow * p0 * 8.0) * 0.35;
        float b = n(q - vFlow * p1 * 3.4 + 7.3) * 0.65 + n(q * 2.7 - vFlow * p1 * 8.0 + 3.1) * 0.35;
        float s = mix(a, b, w);
        float bank = smoothstep(0.17, 0.3, abs(vUv.y - 0.5));
        float foam = smoothstep(0.62, 0.82, s + bank * 0.14);
        vec3 col = mix(vec3(0.03, 0.2, 0.24), vec3(0.12, 0.42, 0.45), s);
        col = mix(col, reflectionAt(vClip, vec2(s - 0.5) * 0.06), 0.22);
        col = mix(col, vec3(0.9, 0.96, 0.98), foam * 0.8) * uLight;
        gl_FragColor = vec4(col, 0.84 * smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.8, vUv.x));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const river = new T.Mesh(rg, water);
  scene.add(river);

  /* ---- rope bridge: sagging deck of chipped planks, posts and twisted ropes ---- */
  const bx = GORGE.bridge, cz = gorgeZ(bx), half = 8.2;
  const ya = height(bx, cz - half), yb = height(bx, cz + half);
  const deckY = (u: number) => ya + (yb - ya) * u - Math.sin(u * Math.PI) * 0.9;
  const planks: T.BufferGeometry[] = [], ropes: T.BufferGeometry[] = [];
  const count = 30, step = (half * 2) / count;
  let seed = 5;
  const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count, z = cz - half + u * half * 2, y = deckY(u);
    const g = new T.BoxGeometry(2.3 + R() * 0.25, 0.1, step * 0.86, 8, 1, 2);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      // chipped, uneven plank ends
      if (Math.abs(p.getX(k)) > 1) p.setX(k, p.getX(k) * (1 - R() * 0.07));
      p.setY(k, p.getY(k) + (R() - 0.5) * 0.02);
    }
    g.computeVertexNormals();
    g.rotateY((R() - 0.5) * 0.04);
    g.translate(bx, y - 0.05, z);
    planks.push(g);
    phys.box(bx, z, 1.2, step * 0.55, 0, y - 0.3, y, "bridge");
  }
  for (const side of [-1.25, 1.25]) {
    for (const h of [0.05, 1.05]) {
      const pts = Array.from({ length: 17 }, (_, i) => new T.Vector3(bx + side, deckY(i / 16) + h, cz - half + (i / 16) * half * 2));
      ropes.push(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 60, 0.055, 5));
    }
    for (let i = 1; i < 15; i++) {
      const u = i / 15, z = cz - half + u * half * 2;
      ropes.push(new T.CylinderGeometry(0.025, 0.03, 1, 4).translate(bx + side, deckY(u) + 0.55, z));
      // frayed strands hanging off the knots
      for (let k = 0; k < 2; k++) ropes.push(new T.CylinderGeometry(0.004, 0.012, 0.2, 3).rotateZ((R() - 0.5) * 1.6).translate(bx + side + (R() - 0.5) * 0.1, deckY(u) + 0.98, z));
    }
    for (const z of [cz - half, cz + half]) {
      planks.push(new T.CylinderGeometry(0.17, 0.22, 2.1, 8).translate(bx + side, height(bx, z) + 0.75, z));
      phys.cyl(bx + side, z, 0.2, height(bx, z) - 0.5, height(bx, z) + 1.7);
    }
    phys.box(bx + side + Math.sign(side) * 0.1, cz, 0.08, half, 0, Math.min(ya, yb) - 1, Math.min(ya, yb) + 0.2, "rail");
  }
  const tex = woodTexture();
  const wood = new T.MeshStandardMaterial({ map: tex, roughness: 0.85, color: 0xc8a071 });
  wear(wood, WEAR_GLSL);
  const rope = new T.MeshStandardMaterial({ color: 0x9a8058, roughness: 1 });
  const deck = new T.Mesh(mergeGeometries(planks)!, wood);
  const lines = new T.Mesh(mergeGeometries(ropes)!, rope);
  deck.castShadow = deck.receiveShadow = lines.castShadow = true;
  scene.add(deck, lines);

  return {
    mesh: river,
    update(t: number, night: number) {
      water.uniforms.uTime.value = t;
      water.uniforms.uLight.value = 1 - night * 0.7;
    },
  };
}

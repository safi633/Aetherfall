/**
 * The waterfall from the Eastwatch isle into Mirrormere: separate turbulent
 * strands whose texture flows downwards, a spring pool on the isle, GPU spray
 * and a foam ring where it lands.
 */
import * as T from "three";

const NOISE = /* glsl */ `
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
`;

export function createWaterfall(scene: T.Scene, isle: { x: number; y: number; z: number; w: number }, level: number) {
  const uniforms = T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 }, uScale: { value: 600 }, uLight: { value: 1 } }]);
  const root = new T.Group();
  const out = new T.Vector2(-0.5, 0.87).normalize(); // side of the isle it pours from
  const side = new T.Vector2(-out.y, out.x);
  const lipX = isle.x + out.x * isle.w * 0.99,
    lipZ = isle.z + out.y * isle.w * 0.99,
    drop = isle.y - level;
  const geos: T.BufferGeometry[] = [],
    mats: T.Material[] = [];
  const material = (vertexShader: string, fragmentShader: string, additive = false) => {
    const m = new T.ShaderMaterial({
      uniforms,
      vertexShader: `uniform float uTime; uniform float uScale;\n#include <fog_pars_vertex>\n${NOISE}\n${vertexShader}`,
      fragmentShader: `uniform float uTime; uniform float uLight;\n#include <fog_pars_fragment>\n${NOISE}\n${fragmentShader}`,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      fog: true,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    mats.push(m);
    return m;
  };

  /* strands: ribbons along a falling arc, each with its own phase */
  const strandMat = material(
    /* glsl */ `attribute float aPhase; varying vec2 vUv; varying float vPh;
    void main(){ vUv = uv; vPh = aPhase; vec3 p = position;
      float fall = 1.0 - uv.y;
      p.x += sin(uTime*3.1 + uv.y*17.0 + aPhase*6.0) * 0.22 * fall;
      p.z += cos(uTime*2.3 + uv.y*13.0 + aPhase*4.0) * 0.22 * fall;
      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    /* glsl */ `varying vec2 vUv; varying float vPh;
    void main(){
      // flow: the pattern travels from the lip (uv.y = 1) down to the lake
      float f = vUv.y * 14.0 + uTime * 6.5 + vPh * 9.0;
      float n = vn(vec2(vUv.x * 5.0 + vPh * 7.0, f)) * 0.65 + vn(vec2(vUv.x * 11.0, f * 2.3)) * 0.35;
      float edge = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
      float a = edge * smoothstep(0.22, 0.68, n + (vUv.y - 0.6) * 0.25) * 0.95;
      if (a < 0.02) discard;
      gl_FragColor = vec4(mix(vec3(0.34, 0.62, 0.78), vec3(0.96, 0.99, 1.0), n) * uLight, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  );
  const offsets = [-1.35, -0.7, -0.1, 0.55, 1.2];
  offsets.forEach((o, i) => {
    const g = new T.PlaneGeometry(1, 1, 3, 48);
    const p = g.attributes.position,
      uv = g.attributes.uv;
    const width = 0.62 + (i % 3) * 0.22;
    for (let k = 0; k < p.count; k++) {
      const u = uv.getX(k),
        d = 1 - uv.getY(k); // 0 at the lip
      const reach = Math.sqrt(d) * (1.9 + (i % 2) * 0.7); // ballistic arc
      const spread = (u - 0.5) * width * (1 + d * 1.6) + o * (1 + d * 0.5);
      p.setXYZ(k, lipX + out.x * reach + side.x * spread, isle.y - 0.1 - d * drop, lipZ + out.y * reach + side.y * spread);
    }
    g.setAttribute("aPhase", new T.BufferAttribute(new Float32Array(p.count).fill(i * 0.37), 1));
    g.computeBoundingSphere();
    geos.push(g);
    root.add(new T.Mesh(g, strandMat));
  });

  /* spring pool and the channel that feeds the lip */
  const poolMat = material(
    /* glsl */ `varying vec3 vW;
    void main(){ vW = (modelMatrix * vec4(position,1.0)).xyz; vec4 mvPosition = viewMatrix * vec4(vW,1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    /* glsl */ `varying vec3 vW;
    void main(){
      vec2 q = vW.xz - vec2(${out.x.toFixed(3)}, ${out.y.toFixed(3)}) * uTime * 1.4;
      float n = vn(q * 1.8) * 0.6 + vn(q * 4.0) * 0.4;
      gl_FragColor = vec4(mix(vec3(0.10, 0.42, 0.55), vec3(0.75, 0.93, 1.0), smoothstep(0.55, 0.85, n)) * uLight, 0.88);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  );
  // the source pool sits towards the lip, leaving the rest of the isle for the keep
  const srcX = isle.x + out.x * isle.w * 0.68,
    srcZ = isle.z + out.y * isle.w * 0.68;
  const pool = new T.CircleGeometry(2.3, 28).rotateX(-Math.PI / 2).translate(srcX, isle.y + 0.04, srcZ);
  const channel = new T.PlaneGeometry(2.4, isle.w * 0.32).rotateX(-Math.PI / 2).rotateY(Math.atan2(out.x, out.y));
  channel.translate(isle.x + out.x * isle.w * 0.84, isle.y + 0.05, isle.z + out.y * isle.w * 0.84);
  geos.push(pool, channel);
  root.add(new T.Mesh(pool, poolMat), new T.Mesh(channel, poolMat));

  /* GPU spray and mist: positions computed entirely in the vertex shader */
  const N = 520;
  const seeds = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) seeds[i] = Math.random();
  const spray = new T.BufferGeometry();
  spray.setAttribute("position", new T.BufferAttribute(seeds, 3));
  const reach = 2.3;
  const baseX = lipX + out.x * reach,
    baseZ = lipZ + out.y * reach;
  spray.boundingSphere = new T.Sphere(new T.Vector3(baseX, level + 3, baseZ), 14);
  geos.push(spray);
  const sprayMat = material(
    /* glsl */ `varying float vA;
    void main(){
      float life = fract(uTime * (0.35 + position.z * 0.4) + position.x);
      float a = position.y * 6.2831, r = 0.4 + life * (2.0 + position.x * 3.5);
      vec3 p = vec3(${baseX.toFixed(2)} + cos(a) * r, ${level.toFixed(2)} + sin(life * 3.1416) * (0.6 + position.z * 3.2), ${baseZ.toFixed(2)} + sin(a) * r);
      vA = sin(life * 3.1416) * 0.34;
      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
      gl_PointSize = min(90.0, uScale * (0.5 + life * 1.3) / max(1.0, -mvPosition.z));
      #include <fog_vertex>
    }`,
    /* glsl */ `varying float vA;
    void main(){
      float d = length(gl_PointCoord - 0.5) * 2.0;
      gl_FragColor = vec4(vec3(0.9, 0.97, 1.0) * uLight, vA * smoothstep(1.0, 0.2, d));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  );
  root.add(new T.Points(spray, sprayMat));

  const foam = new T.CircleGeometry(4.6, 36).rotateX(-Math.PI / 2).translate(baseX, level + 0.06, baseZ);
  geos.push(foam);
  const foamMat = material(
    /* glsl */ `varying vec2 vUv;
    void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    /* glsl */ `varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5; float r = length(c) * 2.0, a = atan(c.y, c.x);
      float n = vn(vec2(a * 6.0, r * 9.0 - uTime * 3.0)) * 0.6 + vn(vUv * 34.0 + uTime) * 0.4;
      float al = smoothstep(1.0, 0.15, r) * smoothstep(0.38, 0.72, n);
      if (al < 0.02) discard;
      gl_FragColor = vec4(vec3(0.95, 0.99, 1.0) * uLight, al * 0.85);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  );
  root.add(new T.Mesh(foam, foamMat));
  scene.add(root);

  return {
    update(t: number) {
      uniforms.uTime.value = t;
      // follow the sun so the water does not glow at night
      const bg = scene.fog?.color;
      if (bg) uniforms.uLight.value = Math.min(1, 0.3 + (bg.r + bg.g + bg.b) * 0.55);
      uniforms.uScale.value = innerHeight * Math.min(2, devicePixelRatio) * 0.8;
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      scene.remove(root);
    },
  };
}

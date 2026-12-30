/**
 * The waterfall from the Eastwatch isle into Mirrormere: separate turbulent
 * strands whose texture flows downwards, a spring pool on the isle, GPU spray
 * and a foam ring with splash rings where it lands. Everything here draws after
 * the lake (renderOrder), or the lake surface paints over foam and spray.
 */
import * as T from "three";
import { ENV } from "./env";
import { SKY_GLSL, skyUniforms } from "./sky";

// No sin() in the hash: phone GPUs lose its precision once game time grows, which can
// blank the water. The lattice repeats every 64 units, so time offsets can be wrapped.
const NOISE = /* glsl */ `
  float h21(vec2 p){ p = mod(p, 64.0); vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
`;
/** Half-strength scene fog, so the landmark stays readable from across the map. */
const HAZE = /* glsl */ `
  #ifdef USE_FOG
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, (1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth)) * 0.45);
  #endif
`;

export function createWaterfall(scene: T.Scene, isle: { x: number; y: number; z: number; w: number }, level: number) {
  const uniforms = T.UniformsUtils.merge([T.UniformsLib.fog, { uTime: { value: 0 }, uScale: { value: 600 }, uLight: { value: 1 }, uTint: { value: new T.Color(1, 1, 1) } }]);
  const root = new T.Group();
  const out = new T.Vector2(-0.5, 0.87).normalize(); // side of the isle it pours from
  const side = new T.Vector2(-out.y, out.x);
  // Match the Eastwatch turf rim's radial shaping (islandGeometry seed 57),
  // so the waterfall begins at the visible cliff edge instead of just beyond it.
  const rimAngle = Math.atan2(out.y, out.x),
    rimScale = 1 + 0.05 * Math.sin(rimAngle * 5 + 57) + 0.03 * Math.sin(rimAngle * 11),
    lipR = isle.w * rimScale + 0.4,
    lipX = isle.x + out.x * lipR,
    lipZ = isle.z + out.y * lipR,
    drop = isle.y - level;
  const geos: T.BufferGeometry[] = [],
    mats: T.Material[] = [];
  const material = (vertexShader: string, fragmentShader: string, additive = false) => {
    const m = new T.ShaderMaterial({
      uniforms,
      vertexShader: `uniform float uTime; uniform float uScale;\n#include <fog_pars_vertex>\n${NOISE}\n${vertexShader}`,
      fragmentShader: `uniform float uTime; uniform float uLight; uniform vec3 uTint;\n#include <fog_pars_fragment>\n${NOISE}\n${fragmentShader}`,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      fog: true,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    });
    mats.push(m);
    return m;
  };

  /* a continuous core sheet with faster strands over it, both along a falling arc.
     Ribbons widen with camera distance so the fall never thins to nothing. */
  const ribbonVert = /* glsl */ `attribute float aPhase; varying vec2 vUv; varying float vPh;
    void main(){ vUv = uv; vPh = aPhase; vec3 p = position;
      float fall = 1.0 - uv.y;
      p.x += sin(uTime*3.1 + uv.y*17.0 + aPhase*6.0) * 0.22 * fall;
      p.z += cos(uTime*2.3 + uv.y*13.0 + aPhase*4.0) * 0.22 * fall;
      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const ribbonMat = (core: boolean) =>
    material(
      ribbonVert,
      /* glsl */ `varying vec2 vUv; varying float vPh;
    void main(){
      // flow: the pattern travels from the lip (uv.y = 1) down to the lake, looping without a jump
      float f = vUv.y * ${core ? "9.0" : "14.0"} + mod(uTime * ${core ? "5.0" : "6.5"}, 64.0) + vPh * 9.0;
      float n = vn(vec2(vUv.x * ${core ? "7.0" : "5.0"} + vPh * 7.0, f)) * 0.65 + vn(vec2(vUv.x * 13.0, f * 2.0)) * 0.35;
      float edge = smoothstep(0.0, ${core ? "0.22" : "0.28"}, vUv.x) * smoothstep(1.0, ${core ? "0.78" : "0.72"}, vUv.x);
      float a = edge * ${core ? "(0.62 + 0.33 * smoothstep(0.3, 0.7, n))" : "smoothstep(0.22, 0.68, n + (vUv.y - 0.6) * 0.2) * 0.95"};
      // rounded off where it leaves the rock and where it meets the lake
      a *= smoothstep(1.0, 0.997, vUv.y) * smoothstep(0.0, 0.025, vUv.y);
      if (a < 0.02) discard;
      vec3 col = mix(vec3(0.09, 0.34, 0.56), vec3(0.9, 0.96, 1.0), smoothstep(0.28, 0.74, n));
      gl_FragColor = vec4(col * uTint * uLight, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      ${HAZE}
    }`,
    );
  const ribbon = (mat: T.ShaderMaterial, phase: number, width: number, offset: number, arc: number, order: number, lipExtra = 0) => {
    const g = new T.PlaneGeometry(1, 1, 4, 48);
    const p = g.attributes.position,
      uv = g.attributes.uv;
    for (let k = 0; k < p.count; k++) {
      const u = uv.getX(k),
        d = 1 - uv.getY(k); // 0 at the lip
      const reach = Math.sqrt(d) * arc; // ballistic arc
      const lipWidth = width + lipExtra * (1 - Math.min(1, d / 0.015));
      const spread = (u - 0.5) * lipWidth + offset;
      p.setXYZ(k, lipX + out.x * reach + side.x * spread, isle.y + 0.042 - d * drop, lipZ + out.y * reach + side.y * spread);
    }
    g.setAttribute("aPhase", new T.BufferAttribute(new Float32Array(p.count).fill(phase), 1));
    g.computeBoundingSphere();
    g.boundingSphere!.radius += 6; // room for the distance widening
    geos.push(g);
    const mesh = new T.Mesh(g, mat);
    mesh.renderOrder = order;
    root.add(mesh);
  };
  ribbon(ribbonMat(true), 0.11, 2.8, 0, 2.3, 2, 1.4);
  const strandMat = ribbonMat(false);
  [-1.35, -0.7, -0.1, 0.55, 1.2].forEach((o, i) => ribbon(strandMat, i * 0.37, 0.62 + (i % 3) * 0.22, o, 2.3, 2.1));

  /* spring pool and the channel that feeds the lip */
  // the source pool sits towards the lip, leaving the rest of the isle for the keep
  const srcR = isle.w * 0.68,
    srcX = isle.x + out.x * srcR,
    srcZ = isle.z + out.y * srcR,
    poolY = isle.y + 0.04;
  // its own small planar reflection (drawn by the game only when the camera is close)
  const reflect = {
    target: new T.WebGLRenderTarget(256, 144, { type: T.HalfFloatType }),
    matrix: new T.Matrix4(),
  };
  const poolMat = new T.ShaderMaterial({
    uniforms: { ...uniforms, ...skyUniforms, uTime: uniforms.uTime, uLight: uniforms.uLight, uTint: uniforms.uTint, uRefl: { value: reflect.target.texture }, uReflMat: { value: reflect.matrix }, uPlanar: { value: 0 } },
    defines: { SKY_OCTAVES: 3 },
    transparent: true,
    depthWrite: false,
    fog: true,
    vertexShader: /* glsl */ `varying vec3 vW;
    #include <fog_pars_vertex>
    void main(){ vW = (modelMatrix * vec4(position,1.0)).xyz; vec4 mvPosition = viewMatrix * vec4(vW,1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    fragmentShader: /* glsl */ `uniform float uLight, uPlanar; uniform vec3 uTint; uniform sampler2D uRefl; uniform mat4 uReflMat; varying vec3 vW;
    ${SKY_GLSL}
    #include <fog_pars_fragment>
    ${NOISE}
    void main(){
      vec2 dir = vec2(${out.x.toFixed(3)}, ${out.y.toFixed(3)});
      vec2 q = vW.xz - dir * uTime * 1.4;
      float n = vn(q * 1.8) * 0.6 + vn(q * 4.0) * 0.4;
      // shape: a round spring and the channel to the lip; h = water depth 0..1
      vec2 rel = vW.xz - vec2(${srcX.toFixed(3)}, ${srcZ.toFixed(3)});
      float along = dot(rel, dir), across = dot(rel, vec2(-dir.y, dir.x));
      float disc = 1.0 - length(rel) / 2.3;
      float run = along > 0.0 ? 1.0 - abs(across) / 1.2 : -1.0;
      float shore = max(disc, run);
      float h = max(clamp(disc * 1.7, 0.0, 1.0), clamp(run, 0.0, 1.0) * 0.45);
      // ripple normal travelling downstream
      vec2 slope = vec2(vn(q * 2.6 + vec2(0.3, 0.0)) - vn(q * 2.6 - vec2(0.3, 0.0)), vn(q * 2.6 + vec2(0.0, 0.3)) - vn(q * 2.6 - vec2(0.0, 0.3))) * 0.32;
      vec3 V = normalize(cameraPosition - vW);
      vec3 nn = normalize(vec3(-slope.x, 1.0, -slope.y));
      // refraction: the stone bed seen through the ripples, shifted by view angle and depth
      vec2 bed = vW.xz - V.xz / max(V.y, 0.25) * h * 0.55 + slope * h * 1.1;
      float peb = vn(bed * 3.2) * 0.65 + vn(bed * 8.0) * 0.35;
      vec3 floorCol = mix(vec3(0.10, 0.09, 0.07), vec3(0.46, 0.40, 0.29), smoothstep(0.3, 0.75, peb));
      vec2 c = bed * 2.4;
      c += vec2(sin(c.y * 0.9 + uTime * 1.1), cos(c.x * 0.8 - uTime * 0.9));
      float caustic = pow(1.0 - abs(sin(c.x + uTime * 0.6) * sin(c.y - uTime * 0.5)), 6.0);
      floorCol += vec3(0.25, 0.55, 0.5) * caustic * smoothstep(0.08, 0.4, h);
      // depth colour: clear at the edge, teal in the middle
      vec3 body = mix(vec3(0.02, 0.30, 0.32), vec3(0.002, 0.07, 0.13), smoothstep(0.35, 1.0, h));
      vec3 col = mix(floorCol, body, smoothstep(0.0, 0.75, h) * 0.9) * uLight;
      float fr = 0.03 + 0.97 * pow(1.0 - clamp(dot(nn, V), 0.0, 1.0), 4.0);
      vec3 r = reflect(-V, nn); r.y = abs(r.y);
      col = mix(col, skyColor(r) * 0.8, min(fr, 0.3));
      vec4 rc = uReflMat * vec4(vW, 1.0);
      vec3 mirror = texture2D(uRefl, clamp(rc.xy / max(rc.w, 0.001) + slope * 0.12, 0.001, 0.999)).rgb;
      col = mix(col, mirror, 0.22 * uPlanar * smoothstep(0.05, 0.4, h));
      // foam: along the banks, in streaks, and churning at the lip
      float edge = smoothstep(0.16, 0.0, shore + (n - 0.5) * 0.16);
      float lip = smoothstep(${(isle.w * 0.22).toFixed(2)}, ${(isle.w * 0.31).toFixed(2)}, along) * smoothstep(0.3, 0.65, n);
      float foam = clamp(edge * 0.7 + smoothstep(0.72, 0.95, n) * 0.35 + lip * 0.8, 0.0, 1.0);
      col = mix(col, vec3(0.75, 0.93, 1.0) * uTint * uLight, foam);
      gl_FragColor = vec4(col, 0.94 * smoothstep(-0.02, 0.1, shore + (n - 0.5) * 0.08));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  });
  mats.push(poolMat);
  const pool = new T.CircleGeometry(2.3, 28).rotateX(-Math.PI / 2).translate(srcX, poolY, srcZ);
  const run = lipR - srcR;
  const channel = new T.PlaneGeometry(2.8, run - 2.1).rotateX(-Math.PI / 2).rotateY(Math.atan2(out.x, out.y));
  channel.translate(srcX + out.x * (2.1 + run) * 0.5, poolY + 0.002, srcZ + out.y * (2.1 + run) * 0.5);
  geos.push(pool, channel);
  const poolMeshes = [new T.Mesh(pool, poolMat), new T.Mesh(channel, poolMat)];
  root.add(...poolMeshes);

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
      float a = position.y * 6.2831, r = 0.4 + life * (1.3 + position.x * 2.4);
      vec3 p = vec3(${baseX.toFixed(2)} + cos(a) * r, ${level.toFixed(2)} + sin(life * 3.1416) * (0.6 + position.z * 3.2), ${baseZ.toFixed(2)} + sin(a) * r);
      vA = sin(life * 3.1416) * 0.32;
      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
      gl_PointSize = min(90.0, uScale * (0.3 + life * 0.85) / max(1.0, -mvPosition.z));
      #include <fog_vertex>
    }`,
    /* glsl */ `varying float vA;
    void main(){
      float d = length(gl_PointCoord - 0.5) * 2.0;
      gl_FragColor = vec4(vec3(0.82, 0.92, 1.0) * uTint * uLight, vA * smoothstep(1.0, 0.2, d));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  );
  root.add(new T.Points(spray, sprayMat));

  // slow, large puffs that hang over the landing and make it visible from far away
  const M = 36;
  const mistSeeds = new Float32Array(M * 3);
  for (let i = 0; i < M * 3; i++) mistSeeds[i] = Math.random();
  const mist = new T.BufferGeometry();
  mist.setAttribute("position", new T.BufferAttribute(mistSeeds, 3));
  mist.boundingSphere = new T.Sphere(new T.Vector3(baseX, level + 2, baseZ), 12);
  geos.push(mist);
  const mistMat = material(
    /* glsl */ `varying float vA;
    void main(){
      float life = fract(uTime * (0.07 + position.z * 0.06) + position.x);
      float a = position.y * 6.2831, r = 0.3 + life * 4.2 * (0.4 + position.z);
      vec3 p = vec3(${baseX.toFixed(2)} + cos(a) * r, ${level.toFixed(2)} + 0.5 + life * (1.0 + position.x * 3.0), ${baseZ.toFixed(2)} + sin(a) * r);
      vA = sin(life * 3.1416) * 0.2;
      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
      gl_PointSize = min(220.0, uScale * (1.6 + life * 2.4) / max(1.0, -mvPosition.z));
      #include <fog_vertex>
    }`,
    /* glsl */ `varying float vA;
    void main(){
      float d = length(gl_PointCoord - 0.5) * 2.0;
      gl_FragColor = vec4(vec3(0.78, 0.88, 0.96) * uTint * uLight, vA * smoothstep(1.0, 0.0, d));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      ${HAZE}
    }`,
  );
  root.add(new T.Points(mist, mistMat));

  const foam = new T.CircleGeometry(4.6, 36).rotateX(-Math.PI / 2).translate(baseX, level + 0.09, baseZ);
  geos.push(foam);
  const foamMat = material(
    /* glsl */ `varying vec2 vUv;
    void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    /* glsl */ `varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5; float r = length(c) * 2.0, a = atan(c.y, c.x);
      float n = vn(vec2(a * 6.0, r * 9.0 - mod(uTime * 3.0, 64.0))) * 0.6 + vn(vUv * 34.0 + mod(uTime, 64.0)) * 0.4;
      float al = smoothstep(1.0, 0.15, r) * smoothstep(0.38, 0.72, n);
      // splash rings: three circles that keep widening and fading
      for (int i = 0; i < 3; i++) {
        float p = fract(uTime * 0.55 + float(i) / 3.0);
        float d = abs(r - (0.18 + p * 0.82) + (vn(vec2(a * 4.0, float(i))) - 0.5) * 0.05);
        al = max(al, smoothstep(0.055, 0.0, d) * (1.0 - p) * 0.9);
      }
      if (al < 0.02) discard;
      gl_FragColor = vec4(vec3(0.95, 0.99, 1.0) * uTint * uLight, al * 0.9);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`,
  );
  root.add(new T.Mesh(foam, foamMat));
  // after the lake (renderOrder 1): none of these write depth, so order decides what shows
  root.children.forEach((o) => (o.renderOrder ||= (o as T.Points).isPoints ? 3 : 2));
  scene.add(root);

  return {
    /** Where the pool is, for its reflection and for culling it. */
    pool: new T.Vector3(srcX, poolY, srcZ),
    lip: new T.Vector3(lipX, isle.y, lipZ),
    base: new T.Vector3(baseX, level, baseZ),
    poolMeshes,
    reflect,
    /** 1 when the planar reflection was drawn this frame. */
    setPlanar(on: boolean) {
      poolMat.uniforms.uPlanar.value = on ? 1 : 0;
    },
    update(t: number) {
      uniforms.uTime.value = t;
      // moonlit, not self-lit: dim and cool at night
      uniforms.uLight.value = 1 - ENV[1] * 0.87;
      uniforms.uTint.value.setRGB(1 - ENV[1] * 0.4, 1 - ENV[1] * 0.22, 1);
      uniforms.uScale.value = innerHeight * Math.min(2, devicePixelRatio) * 0.8;
    },
    dispose() {
      reflect.target.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      scene.remove(root);
    },
  };
}

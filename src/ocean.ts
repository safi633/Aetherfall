/**
 * Open sea: Gerstner waves, Jacobian and shore foam, depth absorption,
 * crest subsurface light, a weak wavy sky reflection and an underwater side.
 * Plain WebGL2 GLSL, so no WebGPU is needed. Low quality uses a coarser mesh.
 */
import * as T from "three";
import { SKY_GLSL, skyUniforms } from "./sky";
import { height } from "./world";
import { SEA, WAVE_GLSL } from "./isle";

export function createOcean(scene: T.Scene, detail: number) {
  const angles = Math.round(300 * detail);
  const radii: number[] = [];
  for (let r = 122; r < 252; r += 2.6 / detail) radii.push(r);
  for (let r = 252, s = 5; r < 620; s *= 1.3, r += s) radii.push(r);
  radii.push(640);
  const pos: number[] = [],
    dep: number[] = [],
    idx: number[] = [];
  for (const r of radii)
    for (let i = 0; i <= angles; i++) {
      const a = (i / angles) * Math.PI * 2;
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      pos.push(x, SEA, z);
      dep.push(r > 260 ? 12 : SEA - height(x, z));
    }
  const row = angles + 1;
  for (let j = 0; j < radii.length - 1; j++)
    for (let i = 0; i < angles; i++) {
      const a = j * row + i,
        b = a + row;
      if (dep[a] < -2 && dep[b] < -2 && dep[a + 1] < -2 && dep[b + 1] < -2) continue; // dry land
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("aDepth", new T.Float32BufferAttribute(dep, 1));
  g.setIndex(idx);
  const uniforms = { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...skyUniforms };
  const material = new T.ShaderMaterial({
    uniforms,
    defines: { SKY_OCTAVES: 2 },
    transparent: true,
    side: T.DoubleSide,
    fog: true,
    vertexShader: /* glsl */ `
      attribute float aDepth;
      uniform float uTime;
      varying vec3 vW; varying vec3 vN; varying float vD; varying float vJ; varying float vH;
      #include <fog_pars_vertex>
      void gw(vec2 d, float k, float a0, float q, vec2 p, float amp, inout vec3 off, inout vec3 tx, inout vec3 tz){
        float a = a0 * amp; float ph = k * dot(d, p) - sqrt(9.8 * k) * uTime;
        float s = sin(ph), c = cos(ph); float qa = q * a;
        off += vec3(d.x * qa * c, a * s, d.y * qa * c);
        tx += vec3(-d.x * d.x * qa * k * s, d.x * a * k * c, -d.x * d.y * qa * k * s);
        tz += vec3(-d.x * d.y * qa * k * s, d.y * a * k * c, -d.y * d.y * qa * k * s);
      }
      void main(){
        vec2 p = position.xz;
        float amp = smoothstep(0.0, 3.5, aDepth);
        vec3 off = vec3(0.0), tx = vec3(1,0,0), tz = vec3(0,0,1);
        ${WAVE_GLSL}
        // thin swash running up the beach
        off.y += sin(uTime * 1.1 + p.x * 0.09 + p.y * 0.07) * 0.09 * (1.0 - amp);
        vec3 w = position + off;
        vW = w; vD = aDepth; vH = off.y;
        vN = normalize(cross(tz, tx));
        vJ = tx.x * tz.z - tx.z * tz.x;
        vec4 mvPosition = viewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; varying vec3 vN; varying float vD; varying float vJ; varying float vH;
      ${SKY_GLSL}
      #include <fog_pars_fragment>
      void main(){
        vec2 q = vW.xz;
        float n1 = skNoise(vec3(q * 0.8 + uTime * 0.3, uTime * 0.2)), n2 = skNoise(vec3(q * 0.8 + 19.0, uTime * 0.25));
        vec3 n = normalize(vN + vec3(n1 - 0.5, 0.0, n2 - 0.5) * 0.45);
        vec3 V = normalize(cameraPosition - vW);
        if (!gl_FrontFacing) {
          float window = smoothstep(0.55, 0.8, dot(V, -n) * -1.0 + 0.0);
          window = smoothstep(0.55, 0.8, abs(dot(V, n)));
          vec3 sky = skyAbove(normalize(vec3(-V.x + n.x, max(-V.y, 0.1), -V.z + n.z)));
          gl_FragColor = vec4(mix(uUnderColor, mix(sky, uUnderColor, 0.2), window), 0.93);
        } else {
          float d = max(vD + vH, 0.0);
          float day = clamp(uSunDir.y * 1.6 + 0.25, 0.14, 1.0);
          vec3 absorb = exp(-d * vec3(0.75, 0.22, 0.16));
          vec3 body = mix(vec3(0.004, 0.05, 0.105), vec3(0.05, 0.42, 0.40), absorb.g) * day;
          body += vec3(0.02, 0.22, 0.17) * clamp(vH * 1.4, 0.0, 1.0) * day * (0.4 + 0.6 * pow(max(dot(-V, uSunDir), 0.0), 2.0)); // light through crests
          float fr = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 5.0);
          vec3 r = reflect(-V, n); r.y = abs(r.y) + 0.05;
          vec3 col = mix(body, skyColor(normalize(r)), min(fr, 0.3));
          col += vec3(1.4, 1.15, 0.8) * pow(max(dot(r, uSunDir), 0.0), 90.0) * 0.5 * day;
          float fn = skNoise(vec3(q * 1.9, uTime * 0.7)), fn2 = skNoise(vec3(q * 6.0, uTime));
          float crest = smoothstep(0.78, 0.52, vJ) * smoothstep(0.35, 0.7, fn);
          float edge = smoothstep(0.35, 0.0, d + (fn - 0.5) * 0.35);
          float lines = smoothstep(0.72, 1.0, sin(d * 6.5 + uTime * 1.6 + fn * 3.0)) * smoothstep(1.7, 0.2, d);
          float foam = clamp((crest + edge + lines * 0.75) * (0.45 + 0.75 * fn2), 0.0, 1.0);
          col = mix(col, vec3(0.86, 0.93, 0.96) * day, foam);
          float alpha = clamp(smoothstep(0.0, 0.25, d) * (0.35 + 0.65 * (1.0 - absorb.r)) + foam, 0.0, 1.0);
          gl_FragColor = vec4(col, alpha);
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new T.Mesh(g, material);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

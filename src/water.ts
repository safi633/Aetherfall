/**
 * The lake surface: moving waves, depth-tinted transparency, screen-space
 * refraction from a pre-pass of the scene, shore foam, partial sky reflection,
 * and a Snell-window underside when seen from below. The volume beneath it is
 * the carved terrain basin (see height() in world.ts).
 */
import * as T from "three";
import { reflection, REFLECT_GLSL } from "./render/reflect";
import { SKY_GLSL, skyUniforms } from "./sky";
import { LAKE, height } from "./world";

export function createWater(at: { x: number; z: number; level: number } = LAKE, radius = LAKE.r + 2.6, detail = 1) {
  const g = new T.RingGeometry(0.05, radius, Math.round(120 * detail), Math.round(52 * detail)).rotateX(-Math.PI / 2).translate(at.x, at.level, at.z);
  const p = g.attributes.position;
  const depth = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) depth[i] = at.level - height(p.getX(i), p.getZ(i));
  g.setAttribute("aDepth", new T.BufferAttribute(depth, 1));
  const uniforms = {
    ...T.UniformsUtils.clone(T.UniformsLib.fog),
    ...skyUniforms,
    uRefr: { value: null as T.Texture | null },
    uRes: { value: new T.Vector2(1, 1) },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    defines: { SKY_OCTAVES: 3 },
    transparent: true,
    side: T.DoubleSide,
    fog: true,
    vertexShader: /* glsl */ `
      attribute float aDepth;
      uniform float uTime;
      varying vec3 vW; varying float vD;
      #include <fog_pars_vertex>
      void main(){
        vec3 w = position;
        float a = smoothstep(0.0, 1.2, aDepth);
        w.y += a * (sin(w.x * 0.55 + uTime * 1.4) * 0.07 + sin(w.z * 0.83 - uTime * 1.9 + w.x * 0.2) * 0.05 + sin((w.x + w.z) * 1.7 + uTime * 2.7) * 0.022);
        vW = w; vD = aDepth;
        vec4 mvPosition = viewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; varying float vD;
      uniform sampler2D uRefr; uniform vec2 uRes;
      ${SKY_GLSL}
      #include <fog_pars_fragment>
      ${REFLECT_GLSL}
      vec2 slope(vec2 q){
        float e = 0.12;
        vec3 a = vec3(q * 0.9 + uTime * 0.35, uTime * 0.2), b = vec3(q * 2.3 - uTime * 0.5, uTime * 0.3);
        float c = skNoise(a) + 0.45 * skNoise(b);
        return vec2(skNoise(a + vec3(e,0,0)) + 0.45 * skNoise(b + vec3(e,0,0)) - c, skNoise(a + vec3(0,e,0)) + 0.45 * skNoise(b + vec3(0,e,0)) - c) / e;
      }
      void main(){
        vec2 s = slope(vW.xz) * 0.16
          + vec2(cos(vW.x * 0.55 + uTime * 1.4) * 0.04, cos(vW.z * 0.83 - uTime * 1.9 + vW.x * 0.2) * 0.04);
        vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
        vec3 V = normalize(cameraPosition - vW);
        vec2 uv = gl_FragCoord.xy / uRes;
        if (!gl_FrontFacing) {
          // surface seen from below: bright window overhead, mirrored depths outside it
          vec3 up = normalize(vec3(s.x * 1.6, 1.0, s.y * 1.6));
          float c = dot(-V, up);
          float window = smoothstep(0.55, 0.78, c);
          float glint = pow(skNoise(vec3(vW.xz * 2.4 + s * 6.0, uTime * 1.3)), 4.0);
          vec3 sky = skyAbove(normalize(vec3(-V.x * 1.4 + s.x, max(-V.y, 0.1), -V.z * 1.4 + s.y)));
          vec3 deep = uUnderColor * (0.8 + 0.5 * skNoise(vec3(vW.xz * 1.3 + s * 3.0, uTime)));
          gl_FragColor = vec4(mix(deep, mix(sky, uUnderColor, 0.18) * 1.15, window) + vec3(0.35, 0.75, 0.72) * glint, 0.94);
        } else {
          float d = max(vD, 0.0);
          vec2 off = s * 0.09 * clamp(d, 0.0, 1.0);
          vec3 refr = texture2D(uRefr, clamp(uv + off, 0.001, 0.999)).rgb;
          float path = d / max(V.y, 0.3);
          vec3 shallow = vec3(0.02, 0.30, 0.32), deep = vec3(0.002, 0.045, 0.095);
          vec3 body = mix(shallow, deep, smoothstep(0.6, 4.2, d));
          float clear = exp(-path * 0.42);
          vec3 col = mix(body, refr * vec3(0.72, 0.96, 0.98), clear);
          float fr = 0.03 + 0.97 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 4.0);
          vec3 r = reflect(-V, n); r.y = abs(r.y);
          col = mix(col, skyColor(r), min(fr, 0.42));
          col = mix(col, reflectionAt(vec4(0.0), s * 0.35), 0.18 * smoothstep(0.1, 0.6, d));
          col += vec3(3.0, 2.4, 1.6) * pow(max(dot(r, uSunDir), 0.0), 260.0);
          float fn = skNoise(vec3(vW.xz * 2.6, uTime * 0.8));
          float edge = smoothstep(0.16, 0.0, d + (fn - 0.5) * 0.22);
          float lines = smoothstep(0.75, 1.0, sin(d * 17.0 - uTime * 2.2 + fn * 3.0)) * smoothstep(0.5, 0.1, d);
          float foam = clamp(edge + lines * 0.7, 0.0, 1.0) * (0.55 + 0.45 * skNoise(vec3(vW.xz * 7.0, uTime)));
          col = mix(col, vec3(0.92, 0.97, 1.0), foam);
          gl_FragColor = vec4(col, smoothstep(-0.03, 0.12, vD));
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  Object.assign(uniforms, reflection.uniforms);
  const mesh = new T.Mesh(g, material);
  mesh.renderOrder = 1;
  return { mesh, material, uniforms };
}

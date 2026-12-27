/**
 * Procedural sky on a full sphere. It is centred on the camera (rotation only),
 * pinned to the far plane so it can never be clipped, ignores fog, and uses 3D
 * noise on the view direction so there is no seam and no pinching overhead.
 */
import * as T from "three";

export const SUN_DIR = new T.Vector3(-26, 22, -32).normalize();
export const UNDERWATER = new T.Color(0x14686b);

function noiseTexture(n = 32) {
  const data = new Uint8Array(n * n * n);
  let seed = 911;
  for (let i = 0; i < data.length; i++) data[i] = (seed = (seed * 16807) % 2147483647) % 256;
  const t = new T.Data3DTexture(data, n, n, n);
  t.format = T.RedFormat;
  t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

export const skyUniforms = {
  uNoise: { value: noiseTexture() },
  uTime: { value: 0 },
  uSunDir: { value: SUN_DIR },
  uMoonDir: { value: new T.Vector3(0.5, 0.6, -0.5).normalize() },
  uNight: { value: 0 },
  uZenith: { value: new T.Color(0x1d4fae) },
  uMid: { value: new T.Color(0x5c9be0) },
  uHorizon: { value: new T.Color(0xe9d3bd) },
  uUnder: { value: 0 },
  uUnderColor: { value: UNDERWATER },
  /** 1 = raymarched clouds (High quality), 0 = the cheaper layered version. */
  uMarch: { value: 0 },
};

export const SKY_GLSL = /* glsl */ `
uniform float uTime, uUnder, uNight, uMarch;
uniform vec3 uMoonDir, uSunDir, uZenith, uMid, uHorizon, uUnderColor;
uniform highp sampler3D uNoise;
// value noise from a baked 32^3 texture: one fetch instead of eight hashes per call
float skNoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return texture(uNoise, (i + f + 0.5) / 32.0).r;
}
float skFbm(vec3 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < SKY_OCTAVES; i++) { v += a * skNoise(p); p = p * 2.13 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return v / (1.0 - a * 2.0);
}
vec3 skyAbove(vec3 d){
  float y = d.y;
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, y));
  col = mix(col, uZenith, smoothstep(0.22, 0.95, y));
  // below the horizon: deepening haze, seen from the floating isles
  col = mix(col, mix(uHorizon, uZenith, 0.45) * 0.85, smoothstep(0.0, -0.6, y));
  float sunUp = smoothstep(-0.08, 0.05, uSunDir.y);
  float sd = max(dot(d, uSunDir), 0.0) * sunUp;
  col += vec3(1.0, 0.66, 0.34) * (pow(sd, 10.0) * 0.22 + pow(sd, 90.0) * 0.45);
  // stars and moon fade in with the night (drawn first so clouds cover them)
  if (uNight > 0.02 && y > 0.0) {
    vec3 sp = d * 170.0;
    float h = fract(sin(dot(floor(sp), vec3(12.99, 78.23, 37.72))) * 43758.5453);
    float star = step(0.992, h) * smoothstep(0.42, 0.1, length(fract(sp) - 0.5));
    col += vec3(1.1, 1.15, 1.3) * star * (0.7 + 0.3 * sin(uTime * 2.0 + h * 90.0)) * uNight * smoothstep(0.02, 0.2, y);
    float md = dot(d, uMoonDir);
    float disc = smoothstep(0.99955, 0.99972, md);
    col += (vec3(1.5, 1.6, 1.9) * disc * (0.8 + 0.3 * skNoise(d * 260.0)) + vec3(0.22, 0.3, 0.55) * pow(max(md, 0.0), 180.0)) * uNight;
  }
  vec3 cloudTone = mix(vec3(1.0), vec3(0.13, 0.17, 0.3), uNight);
  vec3 drift = vec3(uTime * 0.012, 0.0, uTime * 0.007);

  if (y > -0.02) {
    // thin high wisps (stretched noise)
    float w = skFbm(vec3(d.x * 2.0 + d.z * 0.7, d.y * 8.0, d.z * 8.5 - d.x * 1.2) + drift * 2.0);
    float wisp = smoothstep(0.52, 0.82, w) * smoothstep(0.12, 0.42, y);
    col = mix(col, vec3(0.96, 0.95, 0.98) * cloudTone, wisp * 0.55);
    if (uMarch > 0.5 && y > 0.04) {
      // raymarch a cloud slab with one light sample per step
      float t0 = 1.0 / (y + 0.12), t1 = 1.75 / (y + 0.12), stp = (t1 - t0) / 10.0;
      float jit = fract(sin(dot(d.xz, vec2(91.7, 47.3))) * 4375.85);
      float a = 0.0; vec3 acc = vec3(0.0);
      for (int i = 0; i < 10; i++) {
        float tt = t0 + stp * (float(i) + jit);
        vec3 p = d * tt * 2.1 + drift * 3.0;
        float h = (d.y * tt + 0.12 * tt - 1.0) / 0.75;
        float dens = smoothstep(0.55, 0.7, skNoise(p) * 0.6 + skNoise(p * 2.3) * 0.28 + skNoise(p * 5.1) * 0.12) * smoothstep(0.0, 0.2, h) * smoothstep(1.0, 0.45, h);
        if (dens > 0.001) {
          vec3 q = p + uSunDir * 0.35 + vec3(0.0, 0.25, 0.0);
          float shade = skNoise(q) * 0.6 + skNoise(q * 2.3) * 0.4;
          vec3 c = mix(vec3(1.1, 1.0, 0.9), vec3(0.36, 0.42, 0.6), smoothstep(0.42, 0.72, shade));
          float al = dens * 0.55 * (1.0 - a);
          acc += c * al; a += al;
        }
        if (a > 0.95) break;
      }
      col = mix(col, acc / max(a, 0.001) * cloudTone, a * smoothstep(0.04, 0.16, y));
    } else {
    // cumulus with lit tops and shaded bases
    vec3 p = d * vec3(3.0, 5.6, 3.0) + drift * 3.0;
    float n = skFbm(p);
    float cover = smoothstep(0.52, 0.62, n) * smoothstep(0.05, 0.17, y) * (1.0 - 0.35 * smoothstep(0.8, 1.0, y));
    if (cover > 0.001) {
      float above = skFbm(p + vec3(0.0, 0.32, 0.0) + uSunDir * 0.16);
      float lit = clamp(0.55 + (n - above) * 5.5, 0.0, 1.0);
      vec3 cloud = mix(vec3(0.34, 0.41, 0.58), vec3(1.08, 0.99, 0.90), lit);
      cloud += vec3(0.5, 0.35, 0.2) * pow(sd, 6.0) * (1.0 - cover);
      col = mix(col, cloud * cloudTone, cover * 0.96);
    }
    }
  }
  // distant cloud bank along the horizon
  if (y > -0.04 && y < 0.24) {
    float top = 0.035 + 0.15 * skFbm(vec3(d.x, 0.0, d.z) * 6.0 + drift);
    float puff = skFbm(d * vec3(17.0, 26.0, 17.0) + drift * 4.0);
    float bank = smoothstep(top + 0.012, top - 0.028, y + (0.5 - puff) * 0.09) * smoothstep(-0.04, 0.02, y);
    vec3 bc = mix(uHorizon * vec3(0.72, 0.74, 0.88), vec3(1.04, 0.95, 0.88), clamp(y / max(top, 0.01) + (puff - 0.5), 0.0, 1.0));
    col = mix(col, bc * mix(vec3(1.0), vec3(0.3, 0.36, 0.55), uNight), bank * 0.88);
  }
  // soft cloud sea far below
  if (y < -0.08) {
    float sea = smoothstep(0.5, 0.75, skFbm(d * vec3(5.0, 11.0, 5.0) + drift * 2.0));
    col = mix(col, uHorizon * 1.04, sea * 0.55 * smoothstep(-0.08, -0.25, y));
  }
  // sun disc
  col += vec3(9.0, 7.2, 4.6) * smoothstep(0.99945, 0.99975, sd) * sunUp;
  return col;
}
vec3 skyColor(vec3 d){ return mix(skyAbove(d), uUnderColor, uUnder); }
`;

export function createSky() {
  const mat = new T.ShaderMaterial({
    uniforms: skyUniforms,
    defines: { SKY_OCTAVES: 5 },
    side: T.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vDir;
      ${SKY_GLSL}
      void main(){ gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(new T.SphereGeometry(10, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000; // after opaque geometry, so hidden pixels are never shaded
  return { mesh, mat };
}

/** Adds distance + height fog to every built-in material. Call once before materials compile. */
export function installHeightFog() {
  const c = T.ShaderChunk;
  if (c.fog_pars_vertex.includes("vFogY")) return;
  c.fog_pars_vertex = `#ifdef USE_FOG\n varying float vFogDepth;\n varying float vFogY;\n#endif`;
  c.fog_vertex = `#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogY = (transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz)).y;\n#endif`;
  c.fog_pars_fragment = c.fog_pars_fragment.replace("varying float vFogDepth;", "varying float vFogDepth;\n varying float vFogY;");
  c.fog_fragment = c.fog_fragment.replace(
    "gl_FragColor.rgb = mix",
    "fogFactor = clamp( fogFactor * ( 1.0 + 0.55 * exp( - max( vFogY, 0.0 ) * 0.22 ) ) * mix( 1.0, 0.55, smoothstep( 9.0, 22.0, vFogY ) ), 0.0, 1.0 );\n gl_FragColor.rgb = mix",
  );
}

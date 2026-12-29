/** Material upgrades. Each is applied once to the materials that lacked it. */
import * as T from "three";
import { skyUniforms, createSky } from "../sky";
import { sunDirection } from "../nature";
import { ENV } from "../env";

const NOISE = `
// no sin(): on phone GPUs sin() of large world coordinates loses precision and the noise turns into blocks
float sfH(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float sfN(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(sfH(i),sfH(i+vec3(1,0,0)),f.x), mix(sfH(i+vec3(0,1,0)),sfH(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(sfH(i+vec3(0,0,1)),sfH(i+vec3(1,0,1)),f.x), mix(sfH(i+vec3(0,1,1)),sfH(i+vec3(1,1,1)),f.x), f.y), f.z); }`;

/** Adds object- and world-space varyings, then injects code after the given chunk. */
function patch(mat: T.Material, key: string, uniforms: Record<string, T.IUniform>, head: string, at: string, code: string) {
  const before = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const oldKey = prevKey();
  mat.onBeforeCompile = (sh, r) => {
    before.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    if (!sh.vertexShader.includes("varying vec3 vSfO;")) {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vSfO; varying vec3 vSfW; varying vec3 vSfN;")
        .replace("#include <fog_vertex>", `#include <fog_vertex>
          vSfO = transformed;
          vec4 sfw = vec4(transformed, 1.0); vec3 sfn = vec3(normal);
          #ifdef USE_INSTANCING
            sfw = instanceMatrix * sfw; sfn = mat3(instanceMatrix) * sfn;
          #endif
          vSfW = (modelMatrix * sfw).xyz; vSfN = normalize(mat3(modelMatrix) * sfn);`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vSfO; varying vec3 vSfW; varying vec3 vSfN;\n" + NOISE);
    }
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + head).replace(at, at + "\n" + code);
  };
  mat.customProgramCacheKey = () => oldKey + "|" + key;
  mat.needsUpdate = true;
}

/** Edge wear: chipped paint showing pale wood, plus grime. */
export const WEAR_GLSL = `{
  float chip = smoothstep(0.66, 0.74, sfN(vSfO * vec3(5.0, 9.0, 3.0)) * 0.7 + sfN(vSfO * 23.0) * 0.3);
  float grime = sfN(vSfO * 1.3);
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.78 + 0.35 * grime), vec3(0.55, 0.40, 0.24), chip * 0.75);
}`;
export const wear = (mat: T.Material, code = WEAR_GLSL) => patch(mat, "wear", {}, "", "#include <color_fragment>", code);

/** Moss grows on upward faces and damp bases of stone, with a soft noisy border. */
export const moss = (mat: T.Material) =>
  patch(mat, "moss", {}, "", "#include <color_fragment>", `{
    float n = sfN(vSfW * 0.55) * 0.65 + sfN(vSfW * 2.3) * 0.35;
    float up = smoothstep(0.5, 0.95, vSfN.y);
    float m = smoothstep(0.52, 0.72, n + up * 0.16 + 0.1 * smoothstep(0.6, 0.9, sfN(vSfW * 0.13)));
    // the finest speckle fades out before it becomes smaller than a pixel
    float speck = mix(0.5, sfN(vSfW * 6.0), clamp(1.5 - 6.0 * length(fwidth(vSfW)), 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.27, 0.07) * (0.8 + 0.5 * speck), m * 0.78);
  }`);

/** Armour and cloth get their own roughness/metalness from the vertex colour; gold gets holographic foil. */
export function heroSurfaces(mat: T.MeshStandardMaterial) {
  patch(mat, "pbr", {}, "", "#include <metalnessmap_fragment>", `
    float sfMax = max(vColor.r, max(vColor.g, vColor.b)), sfMin = min(vColor.r, min(vColor.g, vColor.b));
    float steel = step(sfMax - sfMin, 0.09) * step(0.16, sfMax);
    float gold = step(0.3, vColor.r) * step(vColor.b, vColor.r * 0.2) * step(vColor.r * 0.42, vColor.g);
    roughnessFactor = mix(0.86, 0.24 + 0.18 * sfN(vSfO * 38.0), max(steel, gold));
    metalnessFactor = max(steel * 0.82, gold * 0.9);
  `);
  // foil is for shield emblems only: the skinned mesh flags those vertices
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    before.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aEmblem; varying float vEmblem;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vEmblem = aEmblem;");
  };
  patch(mat, "foil", {}, "varying float vEmblem;", "#include <emissivemap_fragment>", `{
    float gold = step(0.3, vColor.r) * step(vColor.b, vColor.r * 0.2) * step(vColor.r * 0.42, vColor.g);
    float a = dot(normal, normalize(vViewPosition));
    vec3 hue = 0.5 + 0.5 * cos(6.2831 * (a * 2.2 + vSfO.y * 3.0 + vec3(0.0, 0.33, 0.67)));
    totalEmissiveRadiance += hue * gold * vEmblem * 0.16;
  }`);
}

/** Holographic foil for magic items (works on lit and unlit materials). */
export const foil = (mat: T.Material) => {
  if (mat.userData.foil) return; // shared materials must only be patched once
  mat.userData.foil = true;
  const glow = !!(mat as T.MeshStandardMaterial).emissive;
  // glowing items: the glow itself has to shimmer, or it washes the colours out
  if (glow)
    patch(mat, "itemfoilglow", { uFoilT: skyUniforms.uTime }, "uniform float uFoilT;", "#include <emissivemap_fragment>", `{
    vec3 v = normalize(cameraPosition - vSfW);
    float a = dot(normalize(vSfN), v);
    vec3 hue = 0.5 + 0.5 * cos(6.2831 * (a * 1.6 + vSfO.y * 0.9 + uFoilT * 0.12 + vec3(0.0, 0.33, 0.67)));
    totalEmissiveRadiance = mix(totalEmissiveRadiance, hue * dot(totalEmissiveRadiance, vec3(0.45)), 0.72);
  }`);
  // the uniform may only be declared once per shader, or the whole material fails to compile
  patch(mat, "itemfoil", { uFoilT: skyUniforms.uTime }, glow ? "" : "uniform float uFoilT;", "#include <color_fragment>", `{
    vec3 v = normalize(cameraPosition - vSfW);
    float a = dot(normalize(vSfN), v);
    vec3 hue = 0.5 + 0.5 * cos(6.2831 * (a * 1.6 + vSfO.y * 0.8 + uFoilT * 0.12 + vec3(0.0, 0.33, 0.67)));
    diffuseColor.rgb = mix(diffuseColor.rgb, hue * 1.4, 0.45);
  }`);
};

/** Faint sky-coloured rim by day; at night the shared moonlight rim (env.ts) takes over. */
export const fresnel = (mat: T.Material, color: number, strength: number) => {
  const uRimCol = { value: new T.Color(color) };
  mat.userData.rim = uRimCol;
  patch(mat, "rim", { uRimEnv: { value: ENV }, uRimCol }, "uniform vec4 uRimEnv; uniform vec3 uRimCol;", "#include <emissivemap_fragment>",
    `totalEmissiveRadiance += uRimCol * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0) * ${strength.toFixed(2)} * (1.0 - uRimEnv.y) * (1.0 - smoothstep(0.5, 0.9, vSfN.y));`); // not on flat turf
};

/** Thin cloth lights up when the sun is behind it. */
export const translucent = (mat: T.Material, color = 0xffc98a) =>
  patch(mat, "sss", { uSfSun: sunDirection, uSfCol: { value: new T.Color(color) } }, "uniform vec3 uSfSun; uniform vec3 uSfCol;", "#include <emissivemap_fragment>", `{
    vec3 v = normalize(vSfW - cameraPosition);
    float back = pow(max(dot(v, normalize(uSfSun)), 0.0), 3.0);
    totalEmissiveRadiance += diffuseColor.rgb * uSfCol * back * 1.3 * smoothstep(-0.05, 0.15, uSfSun.y);
  }`);

/** Ragged holes and a frayed hem cut out of a sail with an alpha mask. */
export function tornAlpha(seed = 3) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const d = c.getContext("2d")!;
  d.fillStyle = "#fff";
  d.fillRect(0, 0, 256, 256);
  d.fillStyle = "#000";
  let s = seed;
  const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const blob = (x: number, y: number, r: number) => {
    d.beginPath();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.283, k = r * (0.45 + R() * 0.9);
      d.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
    }
    d.fill();
  };
  for (let i = 0; i < 9; i++) blob(30 + R() * 200, 40 + R() * 170, 7 + R() * 15);
  for (let x = 0; x < 256; x += 9) {
    d.beginPath();
    d.moveTo(x, 256);
    d.lineTo(x + 4 + R() * 3, 222 + R() * 30);
    d.lineTo(x + 9, 256);
    d.fill();
  }
  return new T.CanvasTexture(c);
}

/** Environment map baked from the live sky, refreshed as the time of day moves. */
export function createEnvMap(renderer: T.WebGLRenderer) {
  const pmrem = new T.PMREMGenerator(renderer);
  const scene = new T.Scene();
  const sky = createSky();
  scene.add(sky.mesh);
  const ground = new T.Mesh(new T.CircleGeometry(60, 24).rotateX(-Math.PI / 2).translate(0, -2, 0), new T.MeshBasicMaterial({ color: 0x4a5a32 }));
  scene.add(ground);
  const users: T.MeshStandardMaterial[] = [];
  let rt: T.WebGLRenderTarget | null = null, last = -1e9;
  return {
    add(m: T.MeshStandardMaterial, intensity = 1) {
      m.envMapIntensity = intensity;
      if (rt) m.envMap = rt.texture;
      users.push(m);
      m.needsUpdate = true;
    },
    update(key: number, night: number) {
      if (Math.abs(key - last) < 0.04) return;
      last = key;
      ground.material.color.setHex(0x4a5a32).multiplyScalar(1 - night * 0.85);
      const next = pmrem.fromScene(scene, 0.02);
      users.forEach((m) => (m.envMap = next.texture));
      rt?.dispose();
      rt = next;
    },
  };
}

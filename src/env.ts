/**
 * Day/night cycle plus a small global shader patch: snow settling on upward faces
 * in the snow biome (ground, roofs, trees, castles) and a moonlight rim at night.
 */
import * as T from "three";
import { installHeightFog, skyUniforms, SUN_DIR } from "./sky";
import { clamp, cos, PI, POND, sin, smooth } from "./world";

/** [snow cover 0..1, night 0..1, unused, unused] — shared by reference with every built-in material. */
export const ENV = new Float32Array(4);

export function installEnvShading() {
  installHeightFog();
  const c = T.ShaderChunk;
  if (c.fog_pars_vertex.includes("vWP")) return;
  c.fog_pars_vertex = c.fog_pars_vertex.replace("varying float vFogY;", "varying float vFogY;\n varying vec3 vWP;");
  c.fog_vertex = c.fog_vertex.replace("#endif", " vWP = (transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz));\n#endif");
  c.fog_pars_fragment = c.fog_pars_fragment.replace("varying float vFogY;", "varying float vFogY;\n varying vec3 vWP;\n uniform vec4 uEnv;");
  c.fog_fragment = c.fog_fragment.replace(
    "#ifdef USE_FOG",
    `#ifdef USE_FOG
     if (uEnv.x > 0.001 || uEnv.y > 0.001) {
       vec3 nn = cross(dFdx(vWP), dFdy(vWP));
       float nl = length(nn);
       if (nl > 1e-12) {
         nn /= nl;
         float wob = sin(vWP.z * 0.24 + vWP.x * 0.11) * 3.0 + sin(vWP.x * 0.37) * 2.0;
         bool snowy = (vWP.x < -22.0 + wob && vWP.z < 3.0 + wob) || distance(vWP.xz, vec2(${POND.x.toFixed(1)}, ${POND.z.toFixed(1)})) < ${(POND.r + 5).toFixed(1)};
         if (snowy) {
           float grain = fract(sin(dot(floor(vWP.xz * 3.0), vec2(12.99, 78.23))) * 43758.5);
           float cover = smoothstep(1.0 - uEnv.x * 0.62, 1.0 - uEnv.x * 0.2, nn.y + (grain - 0.5) * 0.05);
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.74, 0.8, 0.9) * (1.0 - 0.82 * uEnv.y), cover * uEnv.x);
         }
         vec3 vd = normalize(cameraPosition - vWP);
         float rim = pow(1.0 - abs(dot(nn, vd)), 3.0);
         gl_FragColor.rgb += vec3(0.05, 0.09, 0.19) * rim * uEnv.y * step(0.6, vWP.y - 0.0 * nn.y);
       }
     }`,
  );
  for (const k of ["basic", "lambert", "standard", "phong", "physical"] as const) T.ShaderLib[k].uniforms.uEnv = { value: ENV };
}

type Key = [number, number, number, number]; // time, zenith, mid, horizon
const KEYS: Key[] = [
  [0.0, 0x030716, 0x08112b, 0x131d3a],
  [0.2, 0x07102a, 0x17224a, 0x2c2f55],
  [0.25, 0x2b4a8c, 0xc7789a, 0xffa25c],
  [0.32, 0x1f56b4, 0x6aa4e2, 0xf0d9bd],
  [0.5, 0x1c56c4, 0x5ea2ea, 0xd6e6f2],
  [0.68, 0x1d4fae, 0x5c9be0, 0xe9d3bd],
  [0.75, 0x2c3470, 0xd26a6e, 0xff8a42],
  [0.81, 0x0d1538, 0x2a2d5c, 0x4a3a62],
  [1.0, 0x030716, 0x08112b, 0x131d3a],
];
const ca = new T.Color(),
  cb = new T.Color();
function sample(time: number, i: 1 | 2 | 3, out: T.Color) {
  let k = 1;
  while (k < KEYS.length - 1 && time > KEYS[k][0]) k++;
  const a = KEYS[k - 1],
    b = KEYS[k];
  return out.copy(ca.setHex(a[i])).lerp(cb.setHex(b[i]), clamp((time - a[0]) / (b[0] - a[0] || 1)));
}

export const MOON_DIR = skyUniforms.uMoonDir.value;
const sunCol = new T.Color(),
  noonSun = new T.Color(0xfff0d8),
  lowSun = new T.Color(0xff8a3c),
  moonCol = new T.Color(0x93b4ff),
  horizon = new T.Color(),
  white = new T.Color(0xffffff),
  tint = new T.Color(),
  hemiDay = new T.Color(0xa9c6ff),
  hemiNight = new T.Color(0x6a86cc),
  groundDay = new T.Color(0x8a7458),
  groundNight = new T.Color(0x2a3050);

export type Sky = { night: number; day: number; horizon: T.Color; lightDir: T.Vector3; lightColor: T.Color; lightPower: number; hemiPower: number; hemi: T.Color; ground: T.Color };
const state: Sky = { night: 0, day: 1, horizon, lightDir: new T.Vector3(), lightColor: sunCol, lightPower: 3, hemiPower: 1.5, hemi: new T.Color(), ground: new T.Color() };

/** Evaluate the whole sky at `time` (0..1) with the biome's horizon climate colour. */
export function skyAt(time: number, climate: T.Color): Sky {
  const ang = (time - 0.25) * PI * 2; // 0 at sunrise in the east
  const elev = sin(ang);
  SUN_DIR.set(cos(ang) * 0.9, elev * 0.82, -0.34 - 0.2 * Math.max(0, elev)).normalize();
  MOON_DIR.set(-cos(ang) * 0.75, Math.max(0.12, -elev) * 0.85, -0.5).normalize();
  const day = smooth(-0.12, 0.22, elev);
  state.day = day;
  state.night = 1 - day;
  sample(time, 1, skyUniforms.uZenith.value);
  sample(time, 2, skyUniforms.uMid.value);
  sample(time, 3, horizon);
  // biome climate tints the haze, fading out at night
  tint.copy(climate);
  horizon.lerp(tint.multiply(ca.copy(horizon).lerp(white, 0.5)), 0.6 * day);
  skyUniforms.uNight.value = state.night;
  const useSun = elev > -0.04;
  state.lightDir.copy(useSun ? SUN_DIR : MOON_DIR);
  if (state.lightDir.y < 0.14) state.lightDir.setY(0.14).normalize();
  if (useSun) {
    sunCol.copy(lowSun).lerp(noonSun, smooth(0.05, 0.6, elev));
    state.lightPower = 3.1 * smooth(-0.04, 0.2, elev) + 0.05;
  } else {
    sunCol.copy(moonCol);
    state.lightPower = 1.05 * smooth(0.04, 0.3, -elev) + 0.05;
  }
  state.hemiPower = 1.45 + 0.05 * day + 0.5 * smooth(-0.14, 0.05, elev) * (1 - smooth(0.1, 0.45, elev));
  state.hemi.copy(hemiNight).lerp(hemiDay, day);
  state.ground.copy(groundNight).lerp(groundDay, day);
  return state;
}

export const clockLabel = (time: number) => {
  const m = Math.floor(time * 1440);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

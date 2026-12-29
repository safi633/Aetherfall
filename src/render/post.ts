/**
 * Screen-space atmosphere (ambient occlusion, tiled many-lamp lighting,
 * volumetric fog, light rays, water bounce light and refraction) plus the
 * per-biome colour grade. Needs the scene depth written by the render pass.
 */
import * as T from "three";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { SEA } from "../world";

const MAX_LAMPS = 48, TX = 16, TY = 9, PER = 8, NOISE = 32;
const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createAtmosPass(camera: T.PerspectiveCamera, lampSpots: T.Vector3[]) {
  const tiles = new Float32Array(TX * PER * TY).fill(-1);
  const tileTex = new T.DataTexture(tiles, TX * PER, TY, T.RedFormat, T.FloatType);
  const lamps = Array.from({ length: MAX_LAMPS }, () => new T.Vector4());
  const lattice = new Uint8Array(NOISE ** 3);
  for (let i = 0, seed = 1; i < lattice.length; i++) lattice[i] = (seed = (seed * 48271) % 2147483647) % 256;
  const noiseTex = new T.Data3DTexture(lattice, NOISE, NOISE, NOISE);
  noiseTex.format = T.RedFormat;
  noiseTex.minFilter = noiseTex.magFilter = T.LinearFilter;
  noiseTex.wrapS = noiseTex.wrapT = noiseTex.wrapR = T.RepeatWrapping;
  noiseTex.unpackAlignment = 1;
  noiseTex.needsUpdate = true;
  const uniforms = {
    tNoise: { value: noiseTex },
    tColor: { value: null as T.Texture | null },
    tDepth: { value: null as T.Texture | null },
    tRays: { value: null as T.Texture | null },
    uTiles: { value: tileTex },
    uLamps: { value: lamps },
    uInvProj: { value: new T.Matrix4() },
    uCamW: { value: new T.Matrix4() },
    uProj: { value: new T.Matrix4() },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uIndoor: { value: 0 },
    uUnder: { value: 0 },
    uFog: { value: new T.Color() },
    uDensity: { value: 0.004 },
    uFloor: { value: 0 },
    uSunDir: { value: new T.Vector3(0, 1, 0) },
    uSunCol: { value: new T.Color(1, 0.8, 0.55) },
    uSunUv: { value: new T.Vector3() },
    uTexel: { value: new T.Vector2() },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    defines: { FOG_STEPS: 8 },
    vertexShader: VERT,
    depthTest: false,
    depthWrite: false,
    fragmentShader: `
      uniform sampler2D tColor, tDepth, uTiles, tRays;
      uniform mediump sampler3D tNoise;
      uniform vec4 uLamps[${MAX_LAMPS}];
      uniform mat4 uInvProj, uCamW, uProj;
      uniform float uTime, uNight, uIndoor, uUnder, uDensity, uFloor;
      uniform vec3 uFog, uSunDir, uSunCol, uSunUv;
      uniform vec2 uTexel;
      varying vec2 vUv;
      vec3 viewPos(vec2 uv){
        vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
        return p.xyz / p.w;
      }
      float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      // value noise from a small repeating 3D texture: one filtered fetch instead of eight sin() hashes
      float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return texture(tNoise, (i + f + 0.5) / ${NOISE}.0).r; }
      void main(){
        float depth = texture2D(tDepth, vUv).x;
        bool sky = depth > 0.99999;
        vec3 V = viewPos(vUv);
        vec3 W = (uCamW * vec4(V, 1.0)).xyz;
        vec3 cam = uCamW[3].xyz;
        float dist = length(V);
        vec2 uv = vUv;
        // refraction: what is seen through the sea surface near the shore wobbles
        if (!sky && uUnder < 0.5 && abs(W.y - ${SEA.toFixed(1)}) < 0.7 && max(abs(W.x), abs(W.z)) > 99.0)
          uv += vec2(sin(W.x * 2.3 + uTime * 2.1 + W.z), cos(W.z * 2.7 - uTime * 1.7)) * min(0.004, 0.05 / dist);
        vec3 col = texture2D(tColor, uv).rgb;
        vec3 N = normalize(cross(dFdx(V), dFdy(V)));
        vec3 NW = normalize(mat3(uCamW) * N);
        float rnd = h3(vec3(gl_FragCoord.xy, 1.0));
        if (!sky) {
          // ambient occlusion: neighbours rising above the surface plane darken it
          if (dist < 45.0) {
            float occ = 0.0;
            float rad = clamp(0.55 * uProj[1][1] / -V.z * 0.5, 4.0 * uTexel.y, 0.09);
            for (int i = 0; i < 10; i++) {
              float a = (float(i) + rnd) * 2.39996;
              vec2 o = vec2(cos(a) * uTexel.x / uTexel.y, sin(a)) * rad * sqrt((float(i) + 0.5) / 10.0);
              vec3 d = viewPos(vUv + o) - V;
              float l = length(d);
              occ += max(0.0, dot(N, d / max(l, 0.001)) - 0.12) * smoothstep(1.3, 0.2, l);
            }
            col *= 1.0 - clamp(occ * 0.17, 0.0, 0.55) * smoothstep(45.0, 25.0, dist);
          }
          // one bounce off water onto the faces above it
          float bh = W.y - (${SEA.toFixed(1)});
          if (max(abs(W.x), abs(W.z)) > 99.0 && bh > 0.0 && bh < 5.0)
            col += col * vec3(0.12, 0.42, 0.46) * (1.0 - bh / 5.0) * max(0.0, 0.55 - NW.y) * (1.0 - uNight);
        }
        // tiled lamps
        ivec2 tile = ivec2(vUv * vec2(${TX}.0, ${TY}.0));
        float lampPower = max(uNight, uIndoor * 0.3);
        vec3 glow = vec3(0.0), lit = vec3(0.0);
        vec3 rd = (W - cam) / max(dist, 0.001);
        for (int i = 0; i < ${PER}; i++) {
          int id = int(texelFetch(uTiles, ivec2(tile.x * ${PER} + i, tile.y), 0).r);
          if (id < 0) break;
          vec4 L = uLamps[id];
          vec3 flick = vec3(1.0, 0.56, 0.22) * (0.92 + 0.08 * sin(uTime * 9.0 + float(id) * 2.1));
          if (!sky) {
            vec3 d = L.xyz - W;
            float l = length(d);
            float att = pow(max(0.0, 1.0 - l / L.w), 2.0);
            float ndl = 0.25 + 0.75 * max(0.0, dot(NW, d / max(l, 0.001)));
            lit += flick * att * ndl * lampPower;
          }
          // in-scattering: haze around the lamp catches its light
          float tc = clamp(dot(L.xyz - cam, rd), 0.0, sky ? 200.0 : dist);
          float miss = length(L.xyz - cam - rd * tc);
          glow += flick * exp(-miss * miss * 0.35) * 0.05 * lampPower;
        }
        // many lamps in one room add up: cap the total so walls never burn out
        col += col * min(lit * 4.0, vec3(1.25, 0.8, 0.45)) + min(lit * 0.025, vec3(0.04));
        glow *= 1.0 - 0.6 * uIndoor;
        // volumetric fog, thick low down and clear high up
        if (!sky && uUnder < 0.5) {
          float far = min(dist, 70.0), stp = far / float(FOG_STEPS), acc = 0.0;
          for (int i = 0; i < FOG_STEPS; i++) {
            vec3 p = cam + rd * stp * (float(i) + rnd);
            float dens = uDensity * exp(-max(p.y - uFloor, 0.0) * 0.17) * (0.35 + 1.3 * n3(p * 0.11 + vec3(uTime * 0.12, 0.0, uTime * 0.07)));
            acc += dens * stp;
          }
          float T = exp(-acc);
          float phase = pow(max(dot(rd, uSunDir), 0.0), 5.0);
          col = col * T + (uFog + uSunCol * phase * 0.9 * (1.0 - uNight)) * (1.0 - T);
        }
        col += glow;
        // light rays: march towards the sun; only open sky lets light through
        if (uSunUv.z > 0.0 && uUnder < 0.5)
          col += uSunCol * texture2D(tRays, vUv).r * 0.022 * uSunUv.z * smoothstep(0.75, 0.05, length((uSunUv.xy - vUv) * vec2(1.6, 1.0)) * 0.6);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const quad = new FullScreenQuad(material);
  // Light rays are a soft glow: marched at half resolution (a quarter of the pixels) and only near the sun
  const raysTarget = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false });
  uniforms.tRays.value = raysTarget.texture;
  const raysMaterial = new T.ShaderMaterial({
    uniforms: { tColor: uniforms.tColor, tDepth: uniforms.tDepth, uSunUv: uniforms.uSunUv },
    vertexShader: VERT,
    depthTest: false,
    depthWrite: false,
    fragmentShader: `uniform sampler2D tColor, tDepth; uniform vec3 uSunUv; varying vec2 vUv;
      void main(){
        float rays = 0.0;
        if (length((uSunUv.xy - vUv) * vec2(1.6, 1.0)) * 0.6 < 0.76) {
          vec2 p = vUv, step = (uSunUv.xy - vUv) / 28.0;
          p += step * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          float fall = 1.0;
          for (int i = 0; i < 28; i++) {
            if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0 && texture2D(tDepth, p).x > 0.99999)
              rays += fall * smoothstep(0.35, 1.6, dot(texture2D(tColor, p).rgb, vec3(0.3, 0.6, 0.1)));
            fall *= 0.95;
            p += step;
          }
        }
        gl_FragColor = vec4(rays, 0.0, 0.0, 1.0);
      }`,
  });
  const raysQuad = new FullScreenQuad(raysMaterial);
  const v = new T.Vector3(), seen: { p: T.Vector3; d: number }[] = lampSpots.map((p) => ({ p, d: 0 }));
  const counts = new Uint8Array(TX * TY);

  /** CPU binning: each screen tile gets only the lamps whose sphere touches it. */
  function bin() {
    const RADIUS = 11;
    for (const s of seen) s.d = s.p.distanceToSquared(camera.position);
    for (let i = 1; i < seen.length; i++) {
      const s = seen[i];
      let j = i - 1;
      for (; j >= 0 && seen[j].d > s.d; j--) seen[j + 1] = seen[j];
      seen[j + 1] = s;
    }
    tiles.fill(-1);
    counts.fill(0);
    let n = 0;
    for (const s of seen) {
      if (n >= MAX_LAMPS || s.d > 130 * 130) break;
      v.copy(s.p).applyMatrix4(camera.matrixWorldInverse);
      if (v.z > RADIUS) continue; // wholly behind the camera
      lamps[n].set(s.p.x, s.p.y, s.p.z, RADIUS);
      let x0 = 0, x1 = TX - 1, y0 = 0, y1 = TY - 1;
      if (v.z < -RADIUS) {
        const rx = (RADIUS / -v.z) * camera.projectionMatrix.elements[0], ry = (RADIUS / -v.z) * camera.projectionMatrix.elements[5];
        v.applyMatrix4(camera.projectionMatrix);
        x0 = Math.max(0, Math.floor(((v.x - rx) * 0.5 + 0.5) * TX));
        x1 = Math.min(TX - 1, Math.floor(((v.x + rx) * 0.5 + 0.5) * TX));
        y0 = Math.max(0, Math.floor(((v.y - ry) * 0.5 + 0.5) * TY));
        y1 = Math.min(TY - 1, Math.floor(((v.y + ry) * 0.5 + 0.5) * TY));
      }
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const k = y * TX + x;
          if (counts[k] < PER) tiles[y * TX * PER + x * PER + counts[k]++] = n;
        }
      n++;
    }
    tileTex.needsUpdate = true;
  }

  class Atmos extends Pass {
    render(renderer: T.WebGLRenderer, write: T.WebGLRenderTarget, read: T.WebGLRenderTarget) {
      uniforms.tColor.value = read.texture;
      uniforms.tDepth.value = read.depthTexture;
      uniforms.uTexel.value.set(1 / read.width, 1 / read.height);
      uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
      uniforms.uProj.value.copy(camera.projectionMatrix);
      uniforms.uCamW.value.copy(camera.matrixWorld);
      const s = uniforms.uSunDir.value;
      v.copy(s).multiplyScalar(100).add(camera.position).applyMatrix4(camera.matrixWorldInverse);
      const front = v.z < 0;
      v.applyMatrix4(camera.projectionMatrix);
      uniforms.uSunUv.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, front && s.y > 0.02 ? Math.min(1, s.y * 6) * (1 - uniforms.uNight.value) : 0);
      bin();
      if (uniforms.uSunUv.value.z > 0 && uniforms.uUnder.value < 0.5) {
        const w = Math.max(1, read.width >> 1), h = Math.max(1, read.height >> 1);
        if (raysTarget.width !== w || raysTarget.height !== h) raysTarget.setSize(w, h);
        renderer.setRenderTarget(raysTarget);
        raysQuad.render(renderer);
      }
      renderer.setRenderTarget(this.renderToScreen ? null : write);
      quad.render(renderer);
    }
    dispose() {
      material.dispose();
      tileTex.dispose();
      noiseTex.dispose();
      quad.dispose();
      raysTarget.dispose();
      raysMaterial.dispose();
      raysQuad.dispose();
    }
  }
  const setSteps = (n: number) => {
    if (material.defines.FOG_STEPS === n) return;
    material.defines.FOG_STEPS = n;
    material.needsUpdate = true;
  };
  return { pass: new Atmos(), uniforms, material, setSteps, lampCount: lampSpots.length };
}

export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new T.Vector3(1, 1, 1) },
    uSat: { value: 1 },
    uContrast: { value: 1 },
    uFlash: { value: 0 }, // one brief impact frame on a hit
    uHeat: { value: 0 }, // heat shimmer strength near lava
    uHeatY: { value: 0.3 }, // screen height of the nearest lava
    uHeatT: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 uTint; uniform float uSat, uContrast, uFlash, uHeat, uHeatY, uHeatT; varying vec2 vUv;
    void main(){
      vec2 uv = vUv;
      if (uHeat > 0.0) {
        float band = smoothstep(0.22, 0.0, abs(vUv.y - uHeatY - 0.07));
        uv.x += sin(vUv.y * 140.0 - uHeatT * 7.0 + sin(vUv.x * 31.0 + uHeatT * 2.0) * 2.0) * 0.0022 * uHeat * band;
      }
      vec3 c = texture2D(tDiffuse, uv).rgb * uTint;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(l), c, uSat), 0.0);
      // contrast around middle grey in linear light; tone mapping follows
      c = 0.18 * pow(c / 0.18, vec3(uContrast));
      c += uFlash * vec3(1.0, 0.95, 0.85);
      gl_FragColor = vec4(c, 1.0);
      // last pass on screen: tone mapping and sRGB here, instead of a separate full-screen pass
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

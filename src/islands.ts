/**
 * Floating island rock. Everything here reuses what the rest of the world already
 * has: the terrain's detail map and cliff splatting, the boulders' ridge
 * function and normal map, the edge-wear patch and the sky environment map.
 * Two levels of detail; the walkable top keeps its old outline.
 */
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ridge } from "./nature";
import { fresnel, wear } from "./render/surfaces";
import { rng, roughFrom } from "./textures";

const { sin, cos, atan2, abs, max, min, PI } = Math;
const clamp01 = (v: number) => max(0, min(1, v));
const step = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Camera distance at which the low-detail island takes over. */
export const ISLAND_LOD = 110;

type BG = T.BufferGeometry;

function paint(g: BG, fn: (x: number, y: number, z: number) => T.Color) {
  const p = g.attributes.position,
    c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = fn(p.getX(i), p.getY(i), p.getZ(i));
    c[i * 3] = k.r;
    c[i * 3 + 1] = k.g;
    c[i * 3 + 2] = k.b;
  }
  g.setAttribute("color", new T.BufferAttribute(c, 3));
  return g;
}

/** World-scaled box projection, one axis per triangle, so cliffs are never smeared. */
function boxUv(g: BG) {
  const p = g.attributes.position,
    uv = new Float32Array(p.count * 2);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3(), e = new T.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p as T.BufferAttribute, i);
    b.fromBufferAttribute(p as T.BufferAttribute, i + 1);
    c.fromBufferAttribute(p as T.BufferAttribute, i + 2);
    n.subVectors(c, b).cross(e.subVectors(a, b));
    const ax = abs(n.x), ay = abs(n.y), az = abs(n.z);
    [a, b, c].forEach((v, k) => {
      const [u, w] = ay >= ax && ay >= az ? [v.x, v.z] : ax >= az ? [v.z, v.y] : [v.x, v.y];
      uv.set([u / 3.2, w / 3.2], (i + k) * 2);
    });
  }
  g.setAttribute("uv", new T.BufferAttribute(uv, 2));
  return g;
}

function islandGeometry(w: number, seed: number, hi: boolean) {
  const r = rng(seed);
  const parts: BG[] = [];
  const done = (g: BG) => {
    g.computeVertexNormals();
    parts.push(boxUv(g));
  };

  /* ---- turf and the soil band under it (outline unchanged) ---- */
  const top = new T.CylinderGeometry(w, w * 0.93, 1.1, 28, hi ? 3 : 1).translate(0, -0.55, 0).toNonIndexed();
  const pt = top.attributes.position;
  for (let i = 0; i < pt.count; i++) {
    const a = atan2(pt.getZ(i), pt.getX(i)),
      y = pt.getY(i);
    let k = 1 + 0.05 * sin(a * 5 + seed) + 0.03 * sin(a * 11);
    // ledges in the soil band only; the rim you walk on is left alone
    if (y < -0.05 && y > -1.05) k += (ridge(cos(a) * 3, y * 2, sin(a) * 3, seed) - 0.55) * 0.07;
    pt.setX(i, pt.getX(i) * k);
    pt.setZ(i, pt.getZ(i) * k);
  }
  paint(top, (x, y, z) =>
    y > -0.05 ? new T.Color(0x60aa26).multiplyScalar(0.95 + r() * 0.1) : new T.Color(0x6e503a).multiplyScalar(0.8 + 0.4 * ridge(x * 0.9, y * 3, z * 0.9, seed)),
  );
  done(top);

  /* ---- hanging cliff: ridged displacement with baked occlusion and worn crests ---- */
  const h = w * 1.5,
    s = 3 / w;
  const cone = new T.ConeGeometry(w * 0.94, h, hi ? 44 : 18, hi ? 16 : 5, true).rotateX(PI).translate(0, -1.1 - h / 2, 0).toNonIndexed();
  const pc = cone.attributes.position,
    crest = new Map<string, number>();
  const key = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
  for (let i = 0; i < pc.count; i++) {
    const x = pc.getX(i),
      y = pc.getY(i),
      z = pc.getZ(i);
    const c = ridge(x * s, y * s, z * s, seed) * 0.7 + ridge(x * s * 2.3, y * s * 2.3, z * s * 2.3, seed + 4) * 0.3;
    const under = step(0, 1.6, -1.1 - y); // no gap against the soil band
    const k = 1 + under * ((c - 0.62) * 0.34);
    const ny = y + under * (c - 0.6) * 0.5;
    pc.setXYZ(i, x * k, ny, z * k);
    crest.set(key(x * k, ny, z * k), c);
  }
  paint(cone, (x, y, z) => {
    const c = crest.get(key(x, y, z)) ?? 0.6;
    const lip = 0.62 + 0.38 * step(0.1, 2.2, -1.1 - y); // shaded under the overhang
    const wornAo = 0.62 + 0.62 * step(0.3, 0.9, c); // dark crevices, pale worn ridges
    return new T.Color(0x8f7c8a).lerp(new T.Color(0x675674), clamp01((-y - 1) / (w * 1.4))).multiplyScalar(lip * wornAo);
  });
  done(cone);

  /* ---- loose rocks drifting round the underside ---- */
  for (let i = 0; i < 6; i++) {
    const a = r() * 6.28,
      d = w * (0.5 + r() * 0.5),
      size = w * (0.07 + r() * 0.07),
      y = -w * (0.5 + r() * 0.9);
    const rock = new T.IcosahedronGeometry(size, hi ? 2 : 0);
    const p = rock.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const q = 0.78 + 0.34 * ridge((p.getX(j) / size) * 2, (p.getY(j) / size) * 2, (p.getZ(j) / size) * 2, seed + i);
      p.setXYZ(j, p.getX(j) * q, p.getY(j) * q, p.getZ(j) * q);
    }
    const g = rock.index ? rock.toNonIndexed() : rock;
    g.translate(cos(a) * d, y, sin(a) * d);
    paint(g, (_x, gy) => new T.Color(0x9c8c98).multiplyScalar(0.8 + 0.3 * clamp01((gy - y) / size + 0.5)));
    done(g);
  }
  return mergeGeometries(parts)!;
}

/** Soil band chips: the existing edge-wear idea, limited to the steep band under the turf. */
const RIM_WEAR = `{
  float side = (1.0 - smoothstep(0.35, 0.7, abs(vSfN.y))) * smoothstep(-1.5, -1.0, vSfO.y);
  float chip = smoothstep(0.6, 0.72, sfN(vSfO * vec3(2.2, 5.0, 2.2)) * 0.7 + sfN(vSfO * 9.0) * 0.3);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.28, 0.21), chip * side * 0.8);
}`;

/** Same splatting as the terrain (land.ts), here also covering overhanging faces. */
function splat(sh: { vertexShader: string; fragmentShader: string }) {
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vIsleW;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvIsleW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vIsleW;")
    .replace(
      "#include <map_fragment>",
      `#ifdef USE_MAP
       vec4 dA = texture2D( map, vMapUv );
       vec4 dB = texture2D( map, vMapUv * 0.137 + vec2(0.31, 0.57) );
       diffuseColor.rgb *= (dA.rgb * 0.55 + dB.rgb * 0.65) * 1.12;
       vec3 fn = normalize(cross(dFdx(vIsleW), dFdy(vIsleW)));
       float nz = texture2D( map, vIsleW.xz * 0.045 ).r;
       float rock = smoothstep(0.16, 0.42, 1.0 - max(fn.y, 0.0) + (nz - 0.55) * 0.3);
       float strata = texture2D( map, vec2((vIsleW.x + vIsleW.z) * 0.07, vIsleW.y * 0.32) ).r;
       float grain = texture2D( map, vec2((vIsleW.x - vIsleW.z) * 0.31, vIsleW.y * 0.27) ).r;
       diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.5) * (0.25 + strata * 1.1) * (0.55 + grain * 0.75), rock);
     #endif`,
    );
}

export function createIslands(scene: T.Scene, islands: { x: number; y: number; z: number; w: number }[], detail: T.Texture, rockNormal: T.Texture) {
  const own = (t: T.Texture) => {
    const c = t.clone(); // shares the image; only the tiling differs
    c.repeat.set(1, 1);
    return c;
  };
  const map = own(detail),
    normalMap = own(rockNormal),
    roughnessMap = roughFrom(map, 1, 0.3);
  const material = new T.MeshStandardMaterial({ vertexColors: true, map, normalMap, roughnessMap, roughness: 1, flatShading: true });
  material.normalScale.setScalar(1.8); // stone is mostly lit by the sky, which flattens relief
  material.onBeforeCompile = splat;
  material.customProgramCacheKey = () => "island";
  wear(material, RIM_WEAR);
  fresnel(material, 0x9fc4ff, 0.22);

  const geos: BG[] = [];
  const lods = islands.map((n, i) => {
    const lod = new T.LOD();
    [true, false].forEach((hi) => {
      const g = islandGeometry(n.w, 5 + i * 13, hi);
      geos.push(g);
      const m = new T.Mesh(g, material);
      m.castShadow = m.receiveShadow = true;
      lod.addLevel(m, hi ? 0 : ISLAND_LOD, hi ? 0 : 0.06);
    });
    lod.position.set(n.x, n.y, n.z);
    scene.add(lod);
    return lod;
  });
  return {
    material,
    lods,
    dispose() {
      geos.forEach((g) => g.dispose());
      [material, map, normalMap, roughnessMap].forEach((d) => d.dispose());
      lods.forEach((l) => scene.remove(l));
    },
  };
}

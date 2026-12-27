/** Fracturing boulders, frost crystals, sky lightning, cloth cape, foot IK, tree impostors. */
import * as T from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { Physics } from "../physics";
import type { Rig } from "../models";
import type { Scatter } from "../nature";
import { height, POND } from "../world";

const { sin, cos, max, min, hypot, random: R } = Math;

/* ---------------- Voronoi-fracturing boulders ---------------- */
export function createBoulders(scene: T.Scene, phys: Physics, spots: [number, number, number][]) {
  const mat = new T.MeshStandardMaterial({ color: 0x8d8880, roughness: 0.95, flatShading: true, side: T.DoubleSide });
  const list = spots.map(([x, z, s], n) => {
    const g = mergeVertices(new T.IcosahedronGeometry(s, 3).deleteAttribute("uv").deleteAttribute("normal"));
    const p = g.attributes.position, v = new T.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p as T.BufferAttribute, i);
      // ridged multifractal: sharp creases at several scales
      let f = 0, amp = 0.3, fr = 1.7 / s;
      for (let o = 0; o < 4; o++, amp *= 0.5, fr *= 2.1) {
        const k = 1 - Math.abs(sin(v.x * fr + n) * cos(v.z * fr * 1.3 - n) + sin(v.y * fr * 0.9 + v.x * fr * 0.4) * 0.5);
        f += amp * max(0, k) ** 2;
      }
      v.multiplyScalar(0.8 + f);
      p.setXYZ(i, v.x, v.y * 0.85, v.z);
    }
    const geo = g.toNonIndexed();
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(x, height(x, z) + s * 0.45, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    const solid = () => phys.cyl(x, z, s * 0.85, height(x, z) - 1, height(x, z) + s * 1.3, "boulder" + n);
    solid();
    return { x, z, s, n, mesh, pieces: [] as { m: T.Mesh; v: T.Vector3 }[], t: 0 };
  });
  const enable = (n: number, on: boolean) => phys.setTag("boulder" + n, on);

  function fracture(b: (typeof list)[number], from: T.Vector3) {
    const p = b.mesh.geometry.attributes.position;
    const seeds = Array.from({ length: 11 }, () => new T.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(b.s * 1.6));
    const cells: number[][] = seeds.map(() => []);
    const c = new T.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      c.set((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3);
      let best = 0;
      seeds.forEach((s, k) => s.distanceToSquared(c) < seeds[best].distanceToSquared(c) && (best = k));
      for (let k = i; k < i + 3; k++) cells[best].push(p.getX(k), p.getY(k), p.getZ(k));
    }
    for (const cell of cells) {
      if (!cell.length) continue;
      // close each shard towards the core so it is a solid piece, not a shell
      const tris = cell.slice();
      for (let i = 0; i < cell.length; i += 9)
        for (const [a, d] of [[0, 3], [3, 6], [6, 0]]) tris.push(cell[i + d], cell[i + d + 1], cell[i + d + 2], cell[i + a], cell[i + a + 1], cell[i + a + 2], 0, 0, 0);
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(tris, 3));
      g.computeBoundingBox();
      const mid = g.boundingBox!.getCenter(new T.Vector3());
      g.translate(-mid.x, -mid.y, -mid.z);
      g.computeVertexNormals();
      const m = new T.Mesh(g, mat);
      m.position.copy(b.mesh.position).add(mid);
      m.castShadow = true;
      scene.add(m);
      const v = m.position.clone().sub(from).setY(0).normalize().multiplyScalar(2 + R() * 3).add(new T.Vector3(mid.x, 3 + R() * 3, mid.z));
      b.pieces.push({ m, v });
    }
    b.mesh.visible = false;
    b.t = 0.001;
    enable(b.n, false);
  }

  return {
    /** Shatters every boulder within `radius` of a blast or slam. */
    blast(x: number, y: number, z: number, radius: number) {
      let hit = false;
      for (const b of list)
        if (!b.t && hypot(b.x - x, b.z - z) < radius + b.s && Math.abs(b.mesh.position.y - y) < 4) {
          fracture(b, new T.Vector3(x, y, z));
          hit = true;
        }
      return hit;
    },
    get broken() { return list.filter((b) => b.t > 0).length; },
    update(dt: number) {
      for (const b of list) {
        if (!b.t) continue;
        b.t += dt;
        for (const q of b.pieces) {
          q.v.y -= 14 * dt;
          q.m.position.addScaledVector(q.v, dt);
          const floor = height(q.m.position.x, q.m.position.z) + 0.15;
          if (q.m.position.y < floor) {
            q.m.position.y = floor;
            q.v.multiplyScalar(0.55);
            q.v.y = Math.abs(q.v.y) * 0.4;
          } else {
            q.m.rotation.x += dt * q.v.z;
            q.m.rotation.z -= dt * q.v.x;
          }
        }
        if (b.t > 45) {
          b.pieces.forEach((q) => (scene.remove(q.m), q.m.geometry.dispose()));
          b.pieces.length = 0;
          b.t = 0;
          b.mesh.visible = true;
          enable(b.n, true);
        }
      }
    },
  };
}

/* ---------------- frost grown by diffusion-limited aggregation ---------------- */
export function createFrost(scene: T.Scene) {
  const N = 256, grid = new Uint8Array(N * N);
  let s = 12345;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const d = c.getContext("2d")!;
  // several seeds, random walkers stick where they first touch a crystal
  for (const [x, y] of [[64, 64], [190, 70], [128, 140], [60, 200], [200, 195]]) {
    grid[y * N + x] = 1;
    let reach = 2;
    for (let n = 0; n < 900 && reach < 56; n++) {
      const a = rnd() * 6.283;
      let px = (x + cos(a) * (reach + 3)) | 0, py = (y + sin(a) * (reach + 3)) | 0;
      for (let k = 0; k < 700; k++) {
        if (px < 1 || py < 1 || px >= N - 1 || py >= N - 1 || hypot(px - x, py - y) > reach + 14) break;
        const i = py * N + px;
        if (grid[i - 1] || grid[i + 1] || grid[i - N] || grid[i + N]) {
          grid[i] = 1;
          const r = hypot(px - x, py - y);
          reach = max(reach, r);
          d.fillStyle = `rgba(235,248,255,${max(0.7, 1 - r / 90)})`;
          d.fillRect(px - 1, py - 1, 3, 3);
          break;
        }
        const q = (rnd() * 4) | 0;
        px += q === 0 ? 1 : q === 1 ? -1 : 0;
        py += q === 2 ? 1 : q === 3 ? -1 : 0;
      }
    }
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(1.4, 1);
  const ring = new T.RingGeometry(POND.hole + 0.1, POND.r - 0.4, 72, 2);
  const uv = ring.attributes.uv, p = ring.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 7, p.getY(i) / 5);
  ring.rotateX(-Math.PI / 2);
  const q = ring.attributes.position;
  for (let i = 0; i < q.count; i++) q.setY(i, max(height(POND.x + q.getX(i), POND.z + q.getZ(i)), POND.level) + 0.09);
  const mesh = new T.Mesh(ring, new T.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.15, metalness: 0.2, emissive: 0x1a2a33, polygonOffset: true, polygonOffsetFactor: -3 }));
  mesh.position.set(POND.x, 0, POND.z);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

/* ---------------- branching sky lightning ---------------- */
export function createSkyBolts(scene: T.Scene, thunder: () => void, flash: (x: number, y: number, z: number) => void) {
  const SEGS = 90;
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(SEGS * 6), 3));
  const bolt = new T.LineSegments(g, new T.LineBasicMaterial({ color: new T.Color(5, 6, 9), fog: false }));
  bolt.visible = false;
  bolt.frustumCulled = false;
  scene.add(bolt);
  let next = 20, show = 0;
  const strike = (cx: number, cz: number, az = R() * 6.283) => {
    const x = cx + cos(az) * 130, z = cz + sin(az) * 130;
    const p = g.attributes.position as T.BufferAttribute;
    let n = 0;
    const branch = (a: T.Vector3, b: T.Vector3, depth: number, jit: number) => {
      if (depth === 0) {
        if (n < SEGS) {
          p.setXYZ(n * 2, a.x, a.y, a.z);
          p.setXYZ(n * 2 + 1, b.x, b.y, b.z);
          n++;
        }
        return;
      }
      const m = a.clone().lerp(b, 0.5).add(new T.Vector3((R() - 0.5) * jit, (R() - 0.5) * jit * 0.4, (R() - 0.5) * jit));
      branch(a, m, depth - 1, jit * 0.55);
      branch(m, b, depth - 1, jit * 0.55);
      if (depth > 2 && R() < 0.6) branch(m, m.clone().add(new T.Vector3((R() - 0.5) * 30, -8 - R() * 14, (R() - 0.5) * 30)), depth - 2, jit * 0.5);
    };
    branch(new T.Vector3(x + 8, 95, z - 6), new T.Vector3(x, 4, z), 5, 22);
    for (let i = n * 2; i < SEGS * 2; i++) p.setXYZ(i, x, 4, z);
    p.needsUpdate = true;
    show = 0.22;
    flash(x, 40, z);
    thunder();
  };
  return {
    strike,
    update(dt: number, cx: number, cz: number, storm: boolean) {
      next -= dt;
      show -= dt;
      bolt.visible = show > 0 && sin(show * 90) > -0.5;
      if (storm && next <= 0) {
        next = 18 + R() * 25;
        strike(cx, cz);
      }
    },
  };
}

/* ---------------- verlet cloth cape, kept behind the body ---------------- */
export function createCape(scene: T.Scene) {
  const W = 6, H = 9, rest = 0.108;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 192;
  const d = c.getContext("2d")!;
  d.fillStyle = "#7d1420";
  d.fillRect(0, 0, 128, 192);
  for (let i = 0; i < 2500; i++) {
    d.fillStyle = R() > 0.5 ? "rgba(255,120,110,0.07)" : "rgba(30,0,0,0.12)";
    d.fillRect(R() * 128, R() * 192, 2, 5);
  }
  d.strokeStyle = "#d9a93c";
  d.lineWidth = 6;
  d.strokeRect(5, -8, 118, 195);
  d.translate(64, 80);
  d.rotate(Math.PI / 4);
  d.strokeRect(-19, -19, 38, 38);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const geo = new T.PlaneGeometry(1, 1, W, H);
  const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ map, roughness: 0.9, side: T.DoubleSide, emissive: 0x1a0204 }));
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
  const P = Array.from({ length: (W + 1) * (H + 1) }, () => new T.Vector3());
  const prev = P.map(() => new T.Vector3());
  const top = new T.Vector3(), right = new T.Vector3(), back = new T.Vector3(), body = new T.Vector3(), tmp = new T.Vector3(), v = new T.Vector3();
  const q = new T.Quaternion();
  let ready = false;
  return {
    mesh,
    update(rig: Rig, dt: number, t: number) {
      mesh.visible = rig.body.visible && rig.cape.children.length > 0;
      rig.cape.visible = false;
      if (!mesh.visible) return (ready = false);
      rig.cape.updateWorldMatrix(true, false);
      rig.cape.getWorldPosition(top);
      rig.torso.getWorldQuaternion(q);
      right.set(1, 0, 0).applyQuaternion(q).setY(0).normalize();
      back.set(0, 0, 1).applyQuaternion(q).setY(0).normalize();
      rig.body.getWorldPosition(body);
      const jumped = ready && P[W >> 1].distanceTo(top) > 1.2;
      for (let j = 0; j <= H; j++)
        for (let i = 0; i <= W; i++) {
          const k = j * (W + 1) + i, p = P[k];
          const across = (i / W - 0.5) * (0.5 + 0.22 * (j / H));
          if (j === 0 || !ready || jumped) {
            p.copy(top).addScaledVector(right, across).addScaledVector(back, 0.05 + j * 0.012);
            p.y -= j * rest;
            prev[k].copy(p);
            continue;
          }
          v.subVectors(p, prev[k]).multiplyScalar(0.94);
          prev[k].copy(p);
          p.add(v);
          p.y -= 9 * dt * dt;
          p.addScaledVector(back, (1.2 + sin(t * 3 + i + j * 0.6)) * 1.1 * dt * dt);
        }
      for (let it = 0; it < 4; it++)
        for (let j = 0; j <= H; j++)
          for (let i = 0; i <= W; i++) {
            const k = j * (W + 1) + i;
            for (const [o, len, ok] of [[1, (0.5 + 0.22 * (j / H)) / W, i < W], [W + 1, rest, j < H]] as [number, number, boolean][]) {
              if (!ok) continue;
              tmp.subVectors(P[k + o], P[k]);
              const l = tmp.length() || 1;
              tmp.multiplyScalar((l - len) / l);
              if (j === 0) P[k + o].sub(tmp);
              else P[k].addScaledVector(tmp, 0.5), P[k + o].addScaledVector(tmp, -0.5);
            }
          }
      // no clipping: every free point stays behind the back plane and above the ground
      for (let k = W + 1; k < P.length; k++) {
        const behind = (P[k].x - top.x) * back.x + (P[k].z - top.z) * back.z;
        const need = 0.04 + 0.1 * min(1, k / P.length);
        if (behind < need) P[k].addScaledVector(back, need - behind);
        P[k].y = max(P[k].y, body.y + 0.05);
      }
      ready = true;
      const a = geo.attributes.position;
      P.forEach((p, k) => a.setXYZ(k, p.x, p.y, p.z));
      a.needsUpdate = true;
      geo.computeVertexNormals();
      return true;
    },
  };
}

/* ---------------- foot IK on slopes and stairs ---------------- */
const F = new T.Vector3();
export function plantFeet(rig: Rig, phys: Physics, y: number) {
  rig.body.updateMatrixWorld(true);
  const d = rig.legs.map(({ knee }) => {
    F.set(0, -0.36, -0.05).applyMatrix4(knee.matrixWorld);
    const g = phys.groundAt(F.x, F.z, y + 0.45, 0.1);
    return max(-0.32, min(0.36, g - y));
  });
  const drop = min(0, d[0], d[1]);
  rig.hips.position.y += drop;
  rig.legs.forEach(({ hip, knee }, i) => {
    const raise = d[i] - drop;
    if (raise < 0.02) return;
    const a = Math.acos(max(0.4, 1 - raise / 0.78));
    hip.rotation.x += a;
    knee.rotation.x -= 2 * a;
  });
}

/* ---------------- impostors for far forests ---------------- */
const FADE0 = 68, FADE1 = 84;
export const impostorFade = { value: 1 };
const DITHER = `float imd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));`;
export function createImpostors(renderer: T.WebGLRenderer, scene: T.Scene, forest: Scatter, atlas: T.Texture | null) {
  const stage = new T.Scene();
  const farDist = { value: 200 },
    tmp = new T.Matrix4();
  const flat = new T.MeshBasicMaterial({ vertexColors: true, map: atlas, alphaTest: 0.42, side: T.DoubleSide });
  const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  const cache = new Map<T.BufferGeometry, { geo: T.BufferGeometry; mat: T.Material }>();
  const oldClear = renderer.getClearColor(new T.Color()), oldAlpha = renderer.getClearAlpha();
  const bake = (lo: T.BufferGeometry) => {
    let hit = cache.get(lo);
    if (hit) return hit;
    lo.computeBoundingBox();
    const b = lo.boundingBox!, w = max(b.max.x, -b.min.x, b.max.z, -b.min.z), h = b.max.y - b.min.y;
    const rt = new T.WebGLRenderTarget(192, 256, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
    cam.left = -w; cam.right = w; cam.top = h / 2; cam.bottom = -h / 2;
    cam.position.set(0, b.min.y + h / 2, 30);
    cam.updateProjectionMatrix();
    const m = new T.Mesh(lo, flat);
    stage.add(m);
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x2f4a1c, 0);
    renderer.clear();
    renderer.render(stage, cam);
    stage.remove(m);
    const geo = new T.PlaneGeometry(w * 2, h).translate(0, b.min.y + h / 2, 0);
    const n = geo.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    const mat = new T.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.4, side: T.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uImOn = impostorFade;
      sh.uniforms.uImFar = farDist;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vImD; uniform float uImFar;").replace("#include <project_vertex>", `
        vec4 root = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 side = normalize(vec3(cameraPosition.z - root.z, 0.0, root.x - cameraPosition.x));
        float sc = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
        vec4 wp = vec4(root.xyz + side * position.x * sc + vec3(0.0, position.y * sy, 0.0), 1.0);
        vImD = distance(cameraPosition.xz, root.xz);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        if (vImD < ${FADE0 - 1}.0 || vImD > uImFar) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vImD; uniform float uImOn;")
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n ${DITHER} if (imd >= uImOn * smoothstep(${FADE0}.0, ${FADE1}.0, vImD)) discard;`);
    };
    mat.customProgramCacheKey = () => "impostor";
    hit = { geo, mat };
    cache.set(lo, hit);
    return hit;
  };
  // the mesh version of far trees dissolves with the complementary pattern, so nothing pops
  const treeMat = (forest as unknown as { mat: T.MeshStandardMaterial }).mat;
  const fadeMat = treeMat.clone();
  const base = treeMat.onBeforeCompile;
  fadeMat.onBeforeCompile = (sh, r) => {
    base.call(treeMat, sh, r);
    sh.uniforms.uImOn = impostorFade;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vImD;").replace("#include <fog_vertex>", "#include <fog_vertex>\n vImD = distance(cameraPosition.xz, (modelMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xz);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vImD; uniform float uImOn;")
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n ${DITHER} if (imd < uImOn * smoothstep(${FADE0}.0, ${FADE1}.0, vImD)) discard;`);
  };
  fadeMat.customProgramCacheKey = () => treeMat.customProgramCacheKey() + "fade";

  // one instanced draw per tree type for the whole forest; instances outside the band collapse
  const groups: { x: number; z: number; lo: T.InstancedMesh[] }[] = [];
  const size = forest.o.chunk;
  const lists = new Map<{ geo: T.BufferGeometry; mat: T.Material }, T.InstancedMesh[]>();
  forest.chunks.forEach((ch) => {
    for (const m of ch.lo) {
      const card = bake(m.geometry);
      m.material = fadeMat;
      (lists.get(card) ?? lists.set(card, []).get(card)!).push(m);
    }
    groups.push({ x: ch.x0 + size / 2, z: ch.z0 + size / 2, lo: ch.lo });
  });
  const cards: T.InstancedMesh[] = [];
  lists.forEach((meshes, { geo, mat }) => {
    const total = meshes.reduce((n, m) => n + m.count, 0);
    const im = new T.InstancedMesh(geo, mat, total);
    let k = 0;
    for (const m of meshes) for (let i = 0; i < m.count; i++) (m.getMatrixAt(i, tmp), im.setMatrixAt(k++, tmp));
    im.frustumCulled = false;
    scene.add(im);
    cards.push(im);
  });
  renderer.setRenderTarget(null);
  renderer.setClearColor(oldClear, oldAlpha);
  return {
    count: cache.size,
    off: false,
    /** Call after Scatter.update: cards take over beyond the fade band. */
    update(px: number, pz: number) {
      for (const m of cards) m.visible = !this.off;
      farDist.value = forest.o.farDist + size / 2;
      if (this.off) return;
      for (const g of groups) {
        const near = hypot(max(0, Math.abs(px - g.x) - size / 2), max(0, Math.abs(pz - g.z) - size / 2));
        if (near > FADE1) g.lo.forEach((m) => (m.visible = false));
      }
    },
  };
}

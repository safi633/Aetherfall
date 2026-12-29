/** One top-down render of the real world, reused by the minimap and the full map. */
import * as T from "three";
import type { Land } from "./land";
import { MAP_HALF } from "./isle";
import { UNDERWATER } from "./sky";
import { impostorFade } from "./render/extras";

export const MAP_RES = 1024; // covers -MAP_HALF..MAP_HALF world units

export function captureMap(renderer: T.WebGLRenderer, scene: T.Scene, land: Land, eye: T.Vector3, noon: () => void, hide: T.Object3D[]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = MAP_RES;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  noon();
  impostorFade.value = 0; // far trees draw solid in the top-down image
  const fog = scene.fog as T.FogExp2,
    density = fog.density;
  fog.density = 0;
  const hidden: T.Object3D[] = [];
  const conceal = (o: T.Object3D) => {
    if (o.visible) {
      o.visible = false;
      hidden.push(o);
    }
  };
  hide.forEach(conceal);
  scene.traverse((o) => {
    if ((o as T.Points).isPoints || (o as T.LineSegments).isLineSegments || (o as T.Sprite).isSprite) conceal(o);
  });
  land.setDetail(0.6, 1);
  land.scatters.forEach((s) => {
    // grass and flowers have no far model and are under a pixel wide at map scale: leave them out
    const tiny = s.o.farDist === 0 && !s.o.shadow;
    s.o.hiDist = s.o.farDist > 0 ? 1 : tiny ? -1 : 1e4;
    if (s.o.farDist > 0) s.o.farDist = 1e4;
    s.update(eye.x, eye.z);
  });

  const cam = new T.OrthographicCamera(-MAP_HALF, MAP_HALF, MAP_HALF, -MAP_HALF, 1, 500);
  cam.position.set(0, 250, 0);
  cam.up.set(0, 0, -1); // top of the image is north (-Z)
  cam.lookAt(0, 0, 0);
  // one pass: a 1024 target is small; the memory cost was in drawing every grass tuft
  const TILES = 1;
  land.batched.forEach((s) => s.split(true));
  const N = MAP_RES / TILES;
  const rt = new T.WebGLRenderTarget(N, N, { type: T.UnsignedByteType }); // linear, so the game reuses these shader programs
  renderer.shadowMap.needsUpdate = false;
  land.water.uniforms.uRes.value.set(N, N);
  const under = UNDERWATER.clone();
  const px = new Uint8Array(N * N * 4);
  const img = ctx.createImageData(N, N);
  // linear to sRGB with a gentle lift
  const lut = new Uint8ClampedArray(256).map((_, v) => 255 * Math.pow(Math.min(1, (v / 255) * 1.1), 1 / 2.2));
  for (let ty = 0; ty < TILES; ty++)
    for (let tx = 0; tx < TILES; tx++) {
      cam.setViewOffset(MAP_RES, MAP_RES, tx * N, ty * N, N, N);
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
      for (let y = 0; y < N; y++) {
        const src = (N - 1 - y) * N * 4,
          dst = y * N * 4;
        for (let i = 0; i < N * 4; i += 4) {
          img.data[dst + i] = lut[px[src + i]];
          img.data[dst + i + 1] = lut[px[src + i + 1]];
          img.data[dst + i + 2] = lut[px[src + i + 2]];
          img.data[dst + i + 3] = 255;
        }
      }
      ctx.putImageData(img, tx * N, ty * N);
    }
  renderer.setRenderTarget(null);
  land.batched.forEach((s) => s.split(false));
  rt.dispose();
  impostorFade.value = 1;
  UNDERWATER.copy(under);

  fog.density = density;
  hidden.forEach((o) => (o.visible = true));
  return canvas;
}

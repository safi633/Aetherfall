// Per-pass draws and triangles averaged over two frames (shadow + no-shadow).
// usage: node tests/passcount.mjs <dist-test dir>...
import { open, SPOTS } from "./bench-lib.mjs";
for (const dir of process.argv.slice(2)) {
  const { page, goSpot, close } = await open(dir);
  console.log(dir);
  for (const [n, s] of Object.entries(SPOTS)) {
    await goSpot(s);
    console.log(n.padEnd(7), await page.evaluate(() => {
      const d = window.__game.debug, R = d.renderer, orig = R.renderBufferDirect, c = {};
      d.redraw();
      R.renderBufferDirect = function (cam, sc, geo, mat, obj) {
        const count = obj.isInstancedMesh ? obj.count : 1;
        if (count) {
          const k = mat.isMeshDepthMaterial ? "shadow" : !sc?.isScene ? "post" : cam !== d.camera ? "refl" : "main+refr";
          const e = (c[k] ??= [0, 0, 0]); e[0]++;
          const t = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
          e[1] += t * count; if (obj.isInstancedMesh) e[2] += count;
        }
        return orig.apply(this, arguments);
      };
      d.redraw(); d.redraw();
      R.renderBufferDirect = orig;
      return Object.entries(c).map(([k, [n, t, i]]) => `${k}: ${n / 2} draws ${Math.round(t / 2000)}k tris ${i / 2} inst`).join(" | ");
    }));
  }
  await close();
}

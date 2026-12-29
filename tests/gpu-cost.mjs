// Relative cost of each effect at the phone's 1356x610. Software GL: shares of a frame, NOT phone FPS.
// usage: node tests/gpu-cost.mjs <dist-test dir> [spot] [case,case]
import { open, SPOTS } from "./bench-lib.mjs";
const [dir, spot = "start", only] = process.argv.slice(2);
const { page, goSpot, close } = await open(dir, { width: 904, height: 407, dsf: 1.5 });
await goSpot(SPOTS[spot]);
const cases = (only || "all,no-bloom,no-atmos,no-grade,no-shadows,no-sky,all").split(",");
for (const c of cases) {
  const r = await page.evaluate((c) => {
    const d = window.__game.debug, R = d.renderer, gl = R.getContext(), px = new Uint8Array(4);
    const passes = d.composer.passes;
    const atmos = passes.find((p) => p.constructor.name && p.material?.uniforms?.uTiles) ?? passes[1];
    const bloom = passes.find((p) => p.strength !== undefined);
    const grade = passes.find((p) => p.uniforms?.uSat);
    const sky = d.scene.children.find((o) => o.material?.isShaderMaterial && o.geometry?.type === "SphereGeometry") ?? d.scene.children[0];
    const off = [];
    const set = (o, k, v) => { if (!o) return; off.push([o, k, o[k]]); o[k] = v; };
    if (c === "no-bloom") set(bloom, "enabled", false);
    if (c === "no-atmos") { const a = passes[1]; set(a, "enabled", false); }
    if (c === "no-grade") set(grade, "enabled", false), set(grade, "renderToScreen", false);
    if (c === "no-shadows") set(R.shadowMap, "enabled", false);
    if (c === "no-sky") set(sky, "visible", false);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    d.redraw(); d.redraw(); sync();
    const t = [];
    for (let i = 0; i < 4; i++) { const a = performance.now(); d.redraw(); d.redraw(); sync(); t.push((performance.now() - a) / 2); }
    for (const [o, k, v] of off) o[k] = v;
    t.sort((a, b) => a - b);
    return { ms: Math.round((t[1] + t[2]) / 2), size: R.domElement.width + "x" + R.domElement.height, passes: passes.map((p) => p.constructor.name + (p.enabled ? "" : "(off)")).join() };
  }, c);
  console.log(c.padEnd(11), r.ms, "ms", c === cases[0] ? r.size + " " + r.passes : "");
}
await close();

// Lose and restore the WebGL context, then compare the frame with the one before.
// usage: node tests/context-loss.mjs <dist-test dir>
import { open, SPOTS } from "./bench-lib.mjs";
const { page, goSpot, close, errors } = await open(process.argv[2] || "dist-test", { width: 640, height: 290 });
await goSpot(SPOTS.start);
const frame = async (name) => { await page.evaluate(() => { const d = window.__game.debug; d.redraw(); d.redraw(); }); await page.waitForTimeout(300); return page.screenshot({ path: `shots/cmp/ctx-${name}.png`, timeout: 200000 }); };
await frame("before");
await page.evaluate(async () => {
  const gl = window.__game.debug.renderer.getContext(), ext = gl.getExtension("WEBGL_lose_context");
  window.__ext = ext; ext.loseContext();
});
await page.waitForTimeout(1500);
await page.evaluate(() => window.__ext.restoreContext());
await page.waitForTimeout(3000);
await frame("after");
console.log("context lost/restored; errors:", JSON.stringify(errors.slice(0, 4)));
errors.length = 0;
await close();

// The 60->30 step must undo itself after a heavy patch. Drawing is replaced by a busy wait.
// usage: node tests/fps-cap.mjs <dist-test dir>
import { open } from "./bench-lib.mjs";
const { page, close } = await open(process.argv[2] || "dist-test");
const cap = () => page.evaluate(() => window.__game.debug.memory().fpsCap);
const run = async (ms, secs) => {
  await page.evaluate((ms) => {
    const d = window.__game.debug;
    const busy = () => { const e = performance.now() + ms; while (performance.now() < e); };
    d.renderer.render = () => {}; d.composer.render = busy; d.setHeadless(false);
  }, ms);
  await page.waitForTimeout(secs * 1000);
  return cap();
};
const slow = await run(40, 14); // 25 fps
const back = await run(1, 27);
console.log("after heavy patch cap =", slow, "| after recovery cap =", back, slow === 30 && back === 240 ? "PASS" : "FAIL");
await close();

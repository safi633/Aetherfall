// Walk, with the W key, through both gaps between Cloudfall Keep's front pillars and the front wall.
// (The hero is placed at the start of each walk; the walk itself is real input.) usage: node tests/gap.mjs
import { open } from "./lib.mjs";
import { fileURLToPath } from "url";
const { browser, page, errors } = await open({ width: 320, height: 180 });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
const rows = await page.evaluate(() => {
  const d = window.__game.debug, b = window.bot, out = [];
  d.setPeaceful(true);
  const K = { x: 48, y: 36, z: 35, s: 0.63 };
  const z = K.z + 1.15 * K.s; // middle of the gap between pillar and front wall
  for (const side of [-1, 1])
    for (const dir of [-1, 1]) {
      const from = K.x + (side * 3.6 - dir * 1.7) * K.s, to = K.x + (side * 3.6 + dir * 1.7) * K.s;
      d.place(from, z, d.phys.groundAt(from, z, K.y + 1.5, 0.3)); b.step(20);
      const ok = b.walk(to, z, { tol: 0.35, max: 600 });
      const s = d.state();
      out.push({ side: side < 0 ? "west" : "east", dir: dir < 0 ? "westward" : "eastward", ok, end: `${s.x.toFixed(2)},${s.y.toFixed(2)},${s.z.toFixed(2)}` });
    }
  return out;
});
for (const r of rows) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.side} pillar gap, ${r.dir}, ended ${r.end}`);
console.log("errors", errors.slice(0, 2));
await browser.close();

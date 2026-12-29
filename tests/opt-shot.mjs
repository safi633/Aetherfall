// Fixed close-ups for before/after comparison. usage: node tests/opt-shot.mjs <dist-test dir> <label> [names]
import { open } from "./lib.mjs";
import fs from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
const dir = resolve(process.argv[2]), label = process.argv[3], only = process.argv[4]?.split(",");
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
page.setDefaultTimeout(250000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("file://" + dir + "/index.html");
await page.waitForSelector(".screen.title");
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(500);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2000); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.addStyleTag({ content: ".hud,.stats{display:none!important}" });
await page.evaluate(() => window.__game.debug.setPeaceful(true));
fs.mkdirSync("shots/opt", { recursive: true });
const views = {
  // a framed window of the first castle, seen obliquely so the reveal shows
  window: () => { const d = window.__game.debug; let p; d.scene.traverse((o) => { if (!p && o.isMesh && o.material.blending === 2 && o.material.color.r > 2) p = o.geometry.attributes.position; });
    const c = [0, 0, 0]; for (let i = 0; i < 4; i++) { c[0] += p.getX(i) / 4; c[1] += p.getY(i) / 4; c[2] += p.getZ(i) / 4; }
    const alongX = Math.abs(p.getX(0) - p.getX(1)) > 0.1;
    d.setTime(0.45); d.place(c[0], c[2] + 3, 20, 0); d.step(5);
    return { c, alongX }; },
};
const shoot = (name, from, to) => page.evaluate(([f, t]) => window.__game.debug.shoot(f, t), [from, to]).then(() => page.screenshot({ path: `shots/opt/${label}-${name}.png`, timeout: 250000 }));
const want = (n) => !only || only.includes(n);
if (want("window")) {
  const { c, alongX } = await page.evaluate(views.window);
  for (const sgn of [1, -1]) {
    const from = alongX ? [c[0] + 1.6, c[1] + 0.5, c[2] + sgn * 3] : [c[0] + sgn * 3, c[1] + 0.5, c[2] + 1.6];
    await shoot("window" + (sgn > 0 ? "A" : "B"), from, c);
  }
}
if (want("moss")) {
  await page.evaluate(() => { const d = window.__game.debug; d.setTime(0.45); d.place(0, 42, 3, 0); d.step(5); });
  const o = await page.evaluate(() => window.__game.debug.land.castles[0].origin);
  await shoot("moss", [o.x + 7 * o.s, o.y + 3, o.z + 13 * o.s], [o.x + 2 * o.s, o.y + 1, o.z + 4 * o.s]);
}
if (want("ship")) {
  const q = await page.evaluate(() => { const d = window.__game.debug; d.setTime(0.4); const q = d.ships.ships[0]; d.place(q.x * 0.6, q.z * 0.6, 12, 0); d.step(30); return { x: q.x, y: q.y, z: q.z }; });
  const k = 1 - 24 / Math.hypot(q.x, q.z);
  await shoot("ship", [q.x * k + 12, 14, q.z * k], [q.x, 7, q.z]);
}
if (want("vista")) {
  await page.evaluate(() => { const d = window.__game.debug; d.setTime(0.4); d.place(0, 42, 3, 0); d.step(30); });
  await shoot("vista", [6, 12, 62], [-6, 3, 0]);
}
if (want("sun")) {
  const to = await page.evaluate(() => { const d = window.__game.debug; d.setTime(0.3); d.place(0, 42, 3, 0); d.step(30); d.redraw(); const l = d.scene.children.find((o) => o.isDirectionalLight); const v = l.position.clone().sub(l.target.position).normalize(); return [v.x, v.y, v.z]; });
  await shoot("sun", [2, 9, 40], [2 + to[0] * 20, 9 + to[1] * 14, 40 + to[2] * 20]);
}
console.log("errors", errors.slice(0, 3));
await browser.close();

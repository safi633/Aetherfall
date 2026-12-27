// Draw calls, triangles and frame rate at the spawn point: node tests/perf.mjs [path/to/old/index.html]
import { chromium } from "playwright";
import { open } from "./lib.mjs";
const args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const old = process.argv[2];
if (old) {
  const b = await chromium.launch({ args });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } });
  await p.goto("file://" + old + "?debug");
  await p.waitForSelector("button.primary", { timeout: 120000 });
  await p.click("button.primary", { timeout: 120000 });
  await p.waitForTimeout(12000);
  console.log("BEFORE", await p.evaluate(async () => {
    const d = window.__dbg;
    d.sim(0.5);
    d.setYaw(0);
    d.setPitch(0.1);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let n = 0;
    const s = performance.now();
    await new Promise((res) => { const f = () => { n++; performance.now() - s > 8000 ? res() : requestAnimationFrame(f); }; requestAnimationFrame(f); });
    return { calls: d.renderer.info.render.calls, triangles: d.renderer.info.render.triangles, fps: +((n * 1000) / (performance.now() - s)).toFixed(2) };
  }));
  await b.close();
}
for (const quality of ["low", "medium", "high"]) {
  const { browser, page } = await open({ width: 640, height: 360, quality: "low" });
  await page.keyboard.press("Enter");
  await page.waitForSelector(".menu");
  await page.click('.menu .item:has-text("New Game")');
  await page.click('.selector .btn.primary');
  await page.waitForFunction(() => window.__game.debug.state().mode === "play");
  await page.evaluate((q) => window.__game.applySettings({ ...JSON.parse(localStorage.getItem("aetherfall.settings.v2")), blood: true, hero: "valkyrie", mapRotate: false, sens: 1, invertY: false, sprintToggle: false, shake: true, volume: 0.8, mute: false, bindings: {}, hud: { pc: {}, phone: {} }, fps: 60, quality: q }), quality);
  await page.waitForTimeout(3000);
  console.log("tris", await page.evaluate(() => { const count = (o) => { let n = 0; o.traverse((m) => { const g = m.geometry; if (g) n += (g.index ? g.index.count : g.attributes.position.count) / 3; }); return n; }; return { hero: window.__game.debug.heroTris(), dragon: count(window.__game.debug.drake.rig.root), memory: window.__game.debug.memory() }; }));
  console.log("AFTER", quality, await page.evaluate(async () => {
    window.__game.debug.setView(0, -0.1);
    let n = 0;
    const s = performance.now();
    await new Promise((res) => { const f = () => { n++; performance.now() - s > 8000 ? res() : requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const i = window.__game.info();
    return { calls: i.calls, triangles: i.triangles, fps: +((n * 1000) / (performance.now() - s)).toFixed(2) };
  }));
  await browser.close();
}

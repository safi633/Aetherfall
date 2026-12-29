// Same frozen pose rendered on Low, Medium and High (no simulation in between), then compared.
// node tests/chars.mjs <outDir>   (dist-test build)
import { chromium, devices } from "playwright";
import fs from "node:fs";
import { resolve } from "node:path";
const out = process.argv[2] || "shots/qa/chars";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent });
await ctx.addInitScript(() => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30 })));
const page = await ctx.newPage();
page.setDefaultTimeout(280000);
await page.goto("file://" + resolve("dist-test/index.html"));
await page.waitForSelector(".screen.title");
const res = await page.evaluate(() => {
  const g = window.__game, d = g.debug;
  d.setHeadless(true); g.newGame(); g.setMode("play"); d.setPeaceful(true);
  const e = d.enemies[0].rig.body.position;
  d.place(e.x + 2.2, e.z + 1.5, e.y + 0.5);
  d.step(90);
  const base = JSON.parse(localStorage.getItem("aetherfall.settings.v2"));
  const full = { sens: 1, invertY: false, sprintToggle: false, bindings: {}, fps: 30, shake: true, reduceFlash: false, blood: true, hero: "knight", mapRotate: false, volume: 0.5, mute: true, music: false, musicVolume: 0.5, saver: false, dynRes: false, stats: false, letterbox: false, hud: { phone: {}, pc: {} }, ...base };
  const r = {};
  for (const q of ["low", "medium", "high"]) {
    g.applySettings({ ...full, quality: q });
    const from = [e.x + 1, e.y + 2.2, e.z + 4.6], to = [e.x + 0.9, e.y + 0.9, e.z + 0.5];
    d.shoot(from, to);
    d.shoot(from, to);
    r[q] = d.renderer.domElement.toDataURL("image/png");
  }
  return r;
});
for (const q in res) fs.writeFileSync(`${out}/${q}.png`, Buffer.from(res[q].split(",")[1], "base64"));
await browser.close();

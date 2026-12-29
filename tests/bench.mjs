// Before/after counters. node tests/bench.mjs <dist-test dir> <quality>. Software GL: times are only
// comparable with each other on the same machine, they are not phone FPS.
import { chromium, devices } from "playwright";
import { resolve } from "node:path";
const [dir, q] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-precise-memory-info"] });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent });
await ctx.addInitScript((q) => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: q, fps: 30 })), q);
const page = await ctx.newPage();
page.setDefaultTimeout(250000);
await page.goto("file://" + resolve(dir, "index.html"));
await page.waitForSelector(".screen.title");
await page.evaluate(() => { const g = window.__game; g.debug.setHeadless(true); g.newGame(); g.setMode("play"); g.debug.setPeaceful(true); });
const out = await page.evaluate(() => {
  const d = window.__game.debug, gl = d.renderer.getContext(), px = new Uint8Array(4), r = {};
  for (const [name, x, z] of [["start", 0, 42], ["vista", 0, 20], ["falls", 24, 62]]) {
    d.place(x, z, 8);
    d.step(40);
    const times = [];
    for (let i = 0; i < 5; i++) {
      d.step(2);
      const t = performance.now();
      d.redraw();
      d.renderer.setRenderTarget(null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i > 1) times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    d.renderer.info.reset();
    d.redraw();
    const info = d.renderer.info.render;
    r[name] = { ms: Math.round(times[1]), draws: info.calls, tris: info.triangles };
  }
  d.place(0, 42, 3);
  d.step(300);
  const h0 = performance.memory.usedJSHeapSize, c0 = performance.now();
  d.step(600);
  r.sim = { cpuMsPerStep: +((performance.now() - c0) / 600).toFixed(2), allocKBPerStep: Math.round((performance.memory.usedJSHeapSize - h0) / 600 / 1024), heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576) };
  r.pixels = gl.drawingBufferWidth + "x" + gl.drawingBufferHeight;
  return r;
});
console.log(q, dir, JSON.stringify(out));
await browser.close();

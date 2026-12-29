// Numbers probe: load time, draw calls, triangles, live GPU buffer bytes, textures, JS heap, software FPS.
// usage: node tests/probe.mjs <dist-test dir> [spots|trips] [quality]
// Software rendering: FPS here says nothing about a phone; counts and bytes are real.
import { chromium, devices } from "playwright";
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { resolve, join, extname } from "node:path";

export async function start(dir, quality = "high", size = { width: 640, height: 290 }) {
  const types = { ".html": "text/html", ".mp3": "audio/mpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };
  const server = createServer((q, r) => {
    const f = join(resolve(dir), q.url === "/" ? "index.html" : q.url.split("?")[0]);
    try { r.writeHead(200, { "Content-Type": types[extname(f)] ?? "application/octet-stream", "Content-Length": statSync(f).size }); createReadStream(f).pipe(r); }
    catch { r.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-precise-memory-info"] });
  const ctx = await browser.newContext({ viewport: size, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent });
  await ctx.addInitScript((q) => {
    localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: q, fps: 30 }));
    const P = WebGL2RenderingContext.prototype, sizes = new Map(), bound = new Map(), tex = new Set();
    window.__gpu = () => { let b = 0; for (const v of sizes.values()) b += v; return { bufMB: +(b / 1048576).toFixed(2), buffers: sizes.size, textures: tex.size }; };
    const wrap = (n, f) => { const o = P[n]; P[n] = function (...a) { return f.call(this, o, a); }; };
    wrap("bindBuffer", function (o, a) { bound.set(a[0], a[1]); return o.apply(this, a); });
    wrap("bufferData", function (o, a) { const t = bound.get(a[0]); if (t) sizes.set(t, typeof a[1] === "number" ? a[1] : a[1].byteLength); return o.apply(this, a); });
    wrap("deleteBuffer", function (o, a) { sizes.delete(a[0]); return o.apply(this, a); });
    wrap("createTexture", function (o, a) { const t = o.apply(this, a); tex.add(t); return t; });
    wrap("deleteTexture", function (o, a) { tex.delete(a[0]); return o.apply(this, a); });
  }, quality);
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => (m.type() === "error" || /THREE\..*(error|warn)/i.test(m.text())) && !/parallel_shader/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  const t0 = Date.now();
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForSelector(".screen.title");
  const loadS = (Date.now() - t0) / 1000;
  const cdp = await ctx.newCDPSession(page);
  return { browser, ctx, page, errors, cdp, loadS, close: () => (server.close(), browser.close()) };
}
export async function newGame(page) {
  await page.evaluate(() => window.__game.debug.setHeadless(true));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
  await press("New Game"); await page.waitForTimeout(1500); await press("Select");
  await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 300 });
}
export const heapMB = async (cdp) => {
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize, backingStorageSize = 0 } = await cdp.send("Runtime.getHeapUsage");
  return +((usedSize + backingStorageSize) / 1048576).toFixed(1);
};
export const SPOTS = { start: [0, 42, 0], forest: [-18, 30, -0.6], castle: [-52, -40, -0.7], lava: [68, 2, 0.8], sea: [186, 20, 1.57], frost: [-54, 2, 0] };
/** Teleport, let streaming settle over a number of frames, draw, and read the counters. */
export const at = (page, [x, z, yaw], frames = 40) =>
  page.evaluate(([x, z, yaw, frames]) => {
    const d = window.__game.debug;
    d.place(x, z, Math.max(d.land.phys.groundAt(x, z, 40, 0.5), 0), yaw);
    d.setPeaceful(true);
    d.setView(yaw, -0.12);
    for (let i = 0; i < frames; i++) { d.step(1); d.redraw(); }
    const i = window.__game.info(), t0 = performance.now();
    for (let k = 0; k < 4; k++) { d.step(2); d.redraw(); }
    return { calls: i.calls, tris: i.triangles, frameMs: +((performance.now() - t0) / 4).toFixed(0), ...window.__gpu(), geometries: d.memory().geometries };
  }, [x, z, yaw, frames]);

if (process.argv[1].endsWith("probe.mjs")) {
  const [dir = "dist-test", what = "spots", q = "high"] = process.argv.slice(2);
  const s = await start(dir, q, what === "trips" ? { width: 160, height: 80 } : undefined);
  console.log("load s", s.loadS, "html bytes", statSync(join(dir, "index.html")).size);
  console.log("title", JSON.stringify(await s.page.evaluate(() => window.__gpu())), "heap MB", await heapMB(s.cdp));
  await newGame(s.page);
  if (what === "spots") {
    for (const [n, sp] of Object.entries(SPOTS)) console.log(n, JSON.stringify(await at(s.page, sp, 12)), "heap", await heapMB(s.cdp));
    // live frame loop (software renderer)
    await s.page.evaluate(() => { const d = window.__game.debug; d.place(0, 42, d.land.phys.groundAt(0, 42, 40, 0.5), 0); d.setHeadless(false); });
    await s.page.waitForTimeout(2000);
    const fps = await s.page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < 8000 ? requestAnimationFrame(f) : res({ rafFps: +(n / 8).toFixed(1), gameFps: +window.__game.info().fps.toFixed(1) }); }; requestAnimationFrame(f); }));
    console.log("software fps", JSON.stringify(fps));
  } else {
    // long round trips across the whole map, on foot-height and out to sea
    const route = [[0, 42], [-60, 20], [-130, -60], [-180, 0], [-60, 130], [20, 180], [140, 90], [190, 0], [90, -130], [0, -70], [40, -20], [0, 42]];
    // only buffers matter here: skip the screen effects so software rendering finishes in time
    await s.page.evaluate(() => window.__game.debug.composer.passes.slice(1, -2).forEach((p) => (p.enabled = false)));
    for (let trip = 1; trip <= 4; trip++) {
      const peak = await s.page.evaluate((route) => {
        const d = window.__game.debug;
        let peak = 0;
        for (let i = 1; i < route.length; i++) {
          const [ax, az] = route[i - 1], [bx, bz] = route[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 16);
          for (let k = 1; k <= n; k++) {
            const x = ax + ((bx - ax) * k) / n, z = az + ((bz - az) * k) / n;
            d.place(x, z, Math.max(d.land.phys.groundAt(x, z, 40, 0.5), 0), Math.atan2(bx - ax, -(bz - az)));
            d.step(1); d.redraw();
            peak = Math.max(peak, window.__gpu().bufMB);
          }
        }
        return peak;
      }, route);
      const r = await at(s.page, SPOTS.start, 30);
      console.log("trip", trip, "peakBufMB", peak, "end", JSON.stringify({ bufMB: r.bufMB, buffers: r.buffers, textures: r.textures, geometries: r.geometries }), "heap MB", await heapMB(s.cdp), "stream", JSON.stringify(await s.page.evaluate(() => window.__game.debug.stream?.() ?? null)));
    }
  }
  console.log("errors", s.errors.length, s.errors.slice(0, 5).join(" | "));
  await s.close();
}

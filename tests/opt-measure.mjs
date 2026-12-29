// Stage 1 profiler. usage: node tests/opt-measure.mjs <dist-test dir> <label> [alloc,passes,effects,shots]
// Software rendering: draw calls, triangles, memory and CPU/JS numbers are meaningful; GPU times are only relative.
import { chromium, devices } from "playwright";
import { createServer } from "node:http";
import { createReadStream, statSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join, extname } from "node:path";

const dir = resolve(process.argv[2] || "dist-test"), label = process.argv[3] || "run";
const what = new Set((process.argv[4] || "draws").split(","));
const types = { ".html": "text/html", ".mp3": "audio/mpeg", ".png": "image/png", ".js": "text/javascript" };
const server = createServer((q, r) => {
  const f = join(dir, q.url === "/" ? "index.html" : q.url.split("?")[0]);
  try { r.writeHead(200, { "Content-Type": types[extname(f)] ?? "application/octet-stream", "Content-Length": statSync(f).size }); createReadStream(f).pipe(r); }
  catch { r.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
export const SPOTS = { start: [0, 42, 0], forest: [-18, 30, -0.6], castle: [-52, -40, -0.7], gorge: [66, 72, 1.57], sea: [186, 20, 1.57], lava: [68, 2, 0.8] };

const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-precise-memory-info"] });
const small = !what.has("shots");
const ctx = await browser.newContext({ viewport: small ? { width: 452, height: 203 } : { width: 904, height: 407 }, deviceScaleFactor: small ? 1 : 1.5, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent });
const page = await ctx.newPage();
page.setDefaultTimeout(300000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => (m.type() === "error" || /THREE\..*(error|warn)/i.test(m.text())) && !/parallel_shader/.test(m.text()) && errors.push(m.text().slice(0, 300)));
const t0 = Date.now();
await page.goto(`http://localhost:${server.address().port}/`);
await page.waitForSelector(".screen.title");
const out = { label, loadS: (Date.now() - t0) / 1000, htmlBytes: statSync(join(dir, "index.html")).size, spots: {} };
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(600);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.waitForTimeout(1000);
const cdp = await ctx.newCDPSession(page);
const only = process.env.SPOTS?.split(",");
for (const [name, s] of Object.entries(SPOTS)) {
  if (only && !only.includes(name)) continue;
  const r = await page.evaluate(([s]) => {
    const d = window.__game.debug;
    d.setPeaceful(true); d.setTime(0.4);
    d.place(s[0], s[1], d.phys.groundAt(s[0], s[1], 30, 0.4), s[2]);
    d.setView(s[2], -0.05);
    d.step(40);
    const R = d.renderer, orig = R.renderBufferDirect, count = {};
    R.renderBufferDirect = function (cam, sc, geo, mat) {
      const rt = R.getRenderTarget();
      const key = mat.isMeshDepthMaterial || mat.isMeshDistanceMaterial ? "shadow" : !sc?.isScene ? "post" : cam !== d.camera ? "reflect" : rt && rt.samples === 0 && !rt.depthTexture ? "refract" : "main";
      count[key] = (count[key] || 0) + 1;
      return orig.apply(this, arguments);
    };
    d.redraw();
    const first = { ...count };
    for (const k in count) delete count[k];
    d.redraw();
    R.renderBufferDirect = orig;
    const i = window.__game.info(), m = d.memory();
    return { calls: i.calls, tris: i.triangles, passesEven: first, passesOdd: count, geo: m.geometries, tex: m.textures, prog: m.programs, heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576) };
  }, [s]);
  if (what.has("alloc")) {
    await page.evaluate(() => { const d = window.__game.debug, R = d.renderer, real = R.render; R.render = () => {}; d.input.held.add("forward"); for (let i = 0; i < 240; i++) { d.step(1); d.redraw(); } d.input.held.delete("forward"); R.render = real; });
    await cdp.send("HeapProfiler.enable");
    await cdp.send("HeapProfiler.startSampling", { samplingInterval: 1024, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    const N = 60;
    const cpu = await page.evaluate((N) => {
      const d = window.__game.debug;
      d.input.held.add("forward");
      const R = d.renderer, real = R.render;
      let sim = 0, all = 0;
      R.render = () => {}; // CPU work of the game itself, without GL submission
      for (let i = 0; i < N; i++) { const a = performance.now(); d.step(1); const b = performance.now(); d.redraw(); sim += b - a; all += performance.now() - a; }
      R.render = real;
      d.input.held.delete("forward");
      return { simMs: +(sim / N).toFixed(2), gameCpuMs: +(all / N).toFixed(2) };
    }, N);
    const { profile } = await cdp.send("HeapProfiler.stopSampling");
    const by = {};
    const walk = (n) => { const k = `${n.callFrame.functionName || "(anon)"}:${n.callFrame.lineNumber}:${n.callFrame.columnNumber}`; by[k] = (by[k] || 0) + n.selfSize; n.children.forEach(walk); };
    walk(profile.head);
    r.cpu = cpu;
    r.allocKBPerFrame = +(Object.values(by).reduce((a, b) => a + b, 0) / 1024 / N).toFixed(1);
    r.allocTop = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${(v / 1024 / N).toFixed(1)} ${k}`);
  }
  if (what.has("effects")) {
    r.effects = await page.evaluate(() => {
      const d = window.__game.debug, R = d.renderer, gl = R.getContext(), px = new Uint8Array(4);
      const time = () => { let best = 1e9; for (let i = 0; i < 3; i++) { const a = performance.now(); d.redraw(); R.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); best = Math.min(best, performance.now() - a); } return Math.round(best); };
      const passes = d.composer.passes, sun = d.scene.children.find((o) => o.isDirectionalLight), out = {};
      time();
      out.all = time();
      const off = (name, set) => { const undo = set(); out[name] = out.all - time(); undo(); };
      off("bloom", () => { passes[1].enabled = false; return () => (passes[1].enabled = true); });
      const atmos = passes.find((p) => p.constructor.name && p === d.atmos.pass);
      off("atmosPass(AO+fog+rays+lamps)", () => { atmos.enabled = false; return () => (atmos.enabled = true); });
      off("grade", () => { const g = passes.at(-1); g.enabled = false; return () => (g.enabled = true); });
      off("shadows", () => { sun.castShadow = false; return () => (sun.castShadow = true); });
      off("clouds", () => { const sky = d.scene.children.find((o) => o.material?.uniforms?.uMarch); if (!sky) return () => {}; sky.visible = false; return () => (sky.visible = true); });
      off("refraction+reflection", () => { const o = R.render.bind(R), main = d.composer.renderTarget2; R.render = (s, c) => { const t = R.getRenderTarget(); if (s.isScene && t !== main && t !== d.composer.renderTarget1) return; o(s, c); }; return () => (R.render = o); });
      return out;
    });
  }
  if (what.has("shots")) {
    mkdirSync("shots/opt", { recursive: true });
    await page.evaluate(() => window.__game.debug.drawOnly());
    await page.screenshot({ path: `shots/opt/${label}-${name}.jpg`, type: "jpeg", quality: 85, timeout: 300000 });
  }
  out.spots[name] = r;
  console.log(name, JSON.stringify(r));
}
console.log(JSON.stringify({ loadS: out.loadS, htmlBytes: out.htmlBytes, errors: errors.slice(0, 4) }));
mkdirSync("shots/opt", { recursive: true });
writeFileSync(`shots/opt/${label}.json`, JSON.stringify(out, null, 1));
await browser.close();
server.close();

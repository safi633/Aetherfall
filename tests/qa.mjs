// Screenshot + counters harness. node tests/qa.mjs <job.json> <outDir> [buildDir]
// job: { qualities:["low",..], shots:[{name, tod, hero:[x,z,y], from:[x,y,z], to:[x,y,z]}], sheetW, pre:"js run once in page" }
import { chromium, devices } from "playwright";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

const [jobFile, out = "shots/qa", build = "dist-test"] = process.argv.slice(2);
const job = JSON.parse(fs.readFileSync(jobFile, "utf8"));
fs.mkdirSync(out, { recursive: true });
const ARGS = ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ args: ARGS });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 }, deviceScaleFactor: job.dpr ?? 1.5, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent });
await ctx.addInitScript((q) => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: q, fps: 30 })), job.qualities[0]);
const page = await ctx.newPage();
page.setDefaultTimeout(300000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => (m.type() === "error" || /THREE\.|WebGL:/.test(m.text())) && errors.push(m.text().slice(0, 500)));
const t0 = Date.now();
await page.goto("file://" + path.resolve(build, "index.html"));
await page.waitForSelector(".screen.title");
console.log("title after", ((Date.now() - t0) / 1000).toFixed(1), "s");
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.evaluate(() => {
  window.__game.newGame();
  window.__game.setMode("play");
  window.__game.debug.setPeaceful(true);
});
if (job.pre) console.log("pre:", JSON.stringify(await page.evaluate(job.pre)));
const rows = [];
for (const q of job.qualities) {
  await page.evaluate((q) => window.__game.applySettings({ sens: 1, invertY: false, sprintToggle: false, bindings: {}, quality: q, fps: 30, shake: true, reduceFlash: false, blood: true, hero: "knight", mapRotate: false, volume: 0.5, mute: true, music: false, musicVolume: 0.5, saver: false, dynRes: false, stats: false, letterbox: false, hud: { phone: {}, pc: {} } }), q);
  const files = [];
  for (const s of job.shots) {
    const res = await page.evaluate((s) => {
      const d = window.__game.debug;
      if (s.pre) (0, eval)(s.pre);
      if (s.tod !== undefined) d.setTime(s.tod);
      if (s.hero) d.place(s.hero[0], s.hero[1], s.hero[2]);
      d.step(s.steps ?? 12);
      if (s.tod !== undefined) d.setTime(s.tod);
      let from = s.from, to = s.to;
      if (s.rel) {
        const a = s.rel === "enemy" ? d.enemies[s.i ?? 0].rig.body.position : d.mover;
        from = [a.x + from[0], a.y + from[1], a.z + from[2]];
        to = [a.x + to[0], a.y + to[1], a.z + to[2]];
      }
      // settle eased values (climate, grade, fog) before the kept frame
      for (let i = 0; i < 2; i++) { d.shoot(from, to); d.step(1); if (s.tod !== undefined) d.setTime(s.tod); }
      const info = d.renderer.info;
      info.reset();
      d.shoot(from, to);
      return { calls: info.render.calls, tris: info.render.triangles, data: d.renderer.domElement.toDataURL("image/png") };
    }, s);
    const file = `${out}/${q}-${s.name}.png`;
    fs.writeFileSync(file, Buffer.from(res.data.split(",")[1], "base64"));
    files.push(file);
    console.log(q, s.name, "draws", res.calls, "tris", res.tris);
  }
  rows.push({ q, files });
}
console.log("memory", JSON.stringify(await page.evaluate(() => window.__game.debug.memory())));
console.log("errors", errors.length, errors.slice(0, 4));
await browser.close();
// contact sheet: one row per shot, one column per quality
const files = job.shots.flatMap((_, i) => rows.map((r) => r.files[i]));
if (files.length) execFileSync("python3", [new URL("./sheet.py", import.meta.url).pathname, `${out}/sheet.jpg`, String(job.qualities.length), String(job.sheetW ?? 420), ...files]);

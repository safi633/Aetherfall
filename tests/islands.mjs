// Floating-island renders: node tests/islands.mjs <buildDir> <outDir> [filterRegex]
// Needs a test build: npx vite build --mode test --outDir dist-test
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const [build = "dist-test", out = "shots/islands", filter = "."] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });

// hero: where the player stands (drives LOD and the shadow box). cam: [from, to]
const ISLES = {
  sky: { c: [31, 44, -26], near: [[52, 50, -2], [31, 42, -26]], far: [[94, 22, 30], [31, 40, -26]] },
  keep: { c: [-46, 42, -32], near: [[-26, 48, -9], [-46, 40, -32]], far: [[-12, 20, 56], [-46, 38, -32]] },
  east: { c: [46, 36, 38], near: [[30, 41, 66], [45, 30, 42]], far: [[-22, 22, 84], [46, 24, 40]] },
  s1: { c: [-24, 17, 17], near: [[-17, 20, 25], [-24, 15, 17]], far: [[14, 10, 58], [-24, 17, 10]] },
  s2: { c: [-31, 29, -7], near: [[-24, 32, 1], [-31, 27, -7]], far: [[10, 18, 40], [-31, 29, -7]] },
};
const VIEWS = {};
for (const [id, v] of Object.entries(ISLES)) {
  for (const [when, time] of [["day", 0.42], ["night", 0.0]]) {
    VIEWS[`${id}-near-${when}`] = { hero: [v.c[0], v.c[2] + (id.length > 2 ? 7 : 0), v.c[1] + 0.5], cam: v.near, time };
    VIEWS[`${id}-far-${when}`] = { hero: [v.far[0][0], v.far[0][2], 30], cam: v.far, time };
  }
  // the underside, as seen from the ground: ridged rock and ambient occlusion
  VIEWS[`${id}-under-day`] = { hero: [v.c[0], v.c[2], 3], cam: id.length > 2 ? [[v.c[0] + 15, v.c[1] - 17, v.c[2] + 17], [v.c[0], v.c[1] - 6, v.c[2]]] : [[v.c[0] + 6, v.c[1] - 7, v.c[2] + 7], [v.c[0], v.c[1] - 2, v.c[2]]], time: 0.42 };
}
// backlit: the island between the camera and a low morning sun (light rays, rim, leaf glow)
const SUN = [0.79, 0.39, -0.45];
for (const [id, v] of Object.entries(ISLES)) {
  const k = id.length > 2 ? 40 : 13;
  VIEWS[`${id}-backlit`] = { hero: [v.c[0], v.c[2] + (id.length > 2 ? 7 : 0), v.c[1] + 0.5], cam: [v.c.map((x, i) => x - SUN[i] * k), [v.c[0], v.c[1] - 1, v.c[2]]], time: 0.33 };
}
VIEWS["pool-day"] = { hero: [49, 45, 37], cam: [[36.5, 39.6, 52], [42, 36, 45]], time: 0.42 };
VIEWS["pool-night"] = { hero: [49, 45, 37], cam: [[36.5, 39.6, 52], [42, 36, 45]], time: 0.0 };
VIEWS["splash-night"] = { hero: [28, 56, 8], cam: [[27, 6, 63], [38.5, -1, 51]], time: 0.0 };
VIEWS["seq-base"] = { hero: [28, 56, 8], cam: [[27, 6, 63], [38.5, -1, 51]], time: 0.42, seq: 4, gap: 9 };
VIEWS["seq-pool"] = { hero: [49, 45, 37], cam: [[38, 39, 50], [41.6, 36, 46]], time: 0.42, seq: 4, gap: 12 };
VIEWS["seq-rings"] = { hero: [28, 56, 8], cam: [[33, 9, 58], [38.6, -1.5, 51]], time: 0.42, seq: 4, gap: 11 };
// foam disc on its own (strands and spray hidden) to show the rings travelling
VIEWS["seq-rings-only"] = { hero: [28, 56, 8], cam: [[36, 11, 55], [38.6, -1.5, 51]], time: 0.42, seq: 4, gap: 11, solo: true };
for (const [id, v] of Object.entries(ISLES)) {
  const [x, y, z] = v.c, k = { sky: 11, keep: 10.5, east: 12, s1: 3.2, s2: 3 }[id];
  VIEWS[`seq-grass-${id}`] = { hero: [x, z + (id.length > 2 ? 7 : 0), y + 0.5], cam: [[x - 0.3 * k, y + 2.2, z + k + 2.5], [x - 0.2 * k, y + 0.3, z + k * 0.45]], time: 0.42, seq: 3, gap: 22 };
}
// the far level of detail against the near one, from just past the switch distance
for (const force of ["hi", "lo"]) VIEWS[`lod-${force}`] = { hero: [-10, 70, 30], cam: [[-20, 30, 78], [31, 40, -26]], time: 0.42, lod: force };
// motion: consecutive frames, `gap` fixed steps (1/60 s) apart
VIEWS["seq-falls"] = { hero: [46, 45, 37], cam: [[32, 38, 62], [41, 32, 49]], time: 0.42, seq: 4, gap: 7 };
VIEWS["seq-splash"] = { hero: [30, 60, 12], cam: [[30, 10, 62], [39, 5, 51]], time: 0.42, seq: 4, gap: 9 };
VIEWS["seq-wind"] = { hero: [46, 45, 37], cam: [[34, 39, 40], [37, 38, 33]], time: 0.42, seq: 4, gap: 22 };

const W = +(process.env.W || 640), H = +(process.env.H || 360);
const URL_ = "file://" + path.resolve(build, "index.html");
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, ...(process.env.PHONE ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2.5 } : {}) });
await ctx.addInitScript((q) => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: q, fps: 30 })), process.env.Q || "high");
const page = await ctx.newPage();
page.setDefaultTimeout(400000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => (m.type() === "error" || /shader|THREE\.|GL_INVALID|not compiled/i.test(m.text())) && errors.push(m.text().slice(0, 900)));
const t0 = Date.now();
await page.goto(URL_);
await page.waitForSelector(".screen.title");
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game");
await page.waitForTimeout(1500);
console.log("loaded", ((Date.now() - t0) / 1000).toFixed(0), "s");

const stats = {};
for (const [name, v] of Object.entries(VIEWS)) {
  if (!new RegExp(filter).test(name)) continue;
  const res = await page.evaluate(async (v) => {
    const d = window.__game.debug, frames = [];
    d.setHeadless(true);
    d.setPeaceful(true);
    d.heal();
    d.setTime(v.time);
    d.place(v.hero[0], v.hero[1], d.phys.groundAt(v.hero[0], v.hero[1], v.hero[2], 0.4), 0);
    d.step(30);
    const hidden = [];
    if (v.solo) d.scene.traverse((o) => { if (o.visible && ((o.isPoints && o.renderOrder === 3) || o.geometry?.attributes.aPhase)) { o.visible = false; hidden.push(o); } });
    if (v.lod) d.land.isles.lods.forEach((l) => { l.autoUpdate = false; l.levels.forEach((q, i) => (q.object.visible = i === (v.lod === "hi" ? 0 : 1))); });
    else d.land.isles.lods.forEach((l) => (l.autoUpdate = true));
    for (let f = 0; f < (v.seq || 1); f++) {
      if (f) d.step(v.gap);
      // twice: the first pass settles grading, fog density and level of detail
      d.shoot(v.cam[0], v.cam[1]);
      d.shoot(v.cam[0], v.cam[1]);
      frames.push(document.querySelector("canvas").toDataURL("image/jpeg", 0.9));
    }
    hidden.forEach((o) => (o.visible = true));
    return { frames, info: window.__game.info() };
  }, v);
  res.frames.forEach((u, i) => fs.writeFileSync(`${out}/${name}${v.seq ? "-" + i : ""}.jpg`, Buffer.from(u.split(",")[1], "base64")));
  stats[name] = { calls: res.info.calls, tris: res.info.triangles };
  console.log(name, res.info.calls, res.info.triangles, ((Date.now() - t0) / 1000).toFixed(0) + "s");
}
fs.writeFileSync(`${out}/stats.json`, JSON.stringify({ stats, errors: [...new Set(errors)] }, null, 1));
console.log("errors:", JSON.stringify([...new Set(errors)].slice(0, 5)));
await browser.close();

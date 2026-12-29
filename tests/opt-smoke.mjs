// Release-build smoke test: load, New Game, move, fight, map, settings, save, reload, Continue.
// usage: node tests/opt-smoke.mjs [pc|phone] [dist dir]
import { chromium, devices } from "playwright";
import { createServer } from "node:http";
import { createReadStream, statSync, mkdirSync } from "node:fs";
import { resolve, join, extname } from "node:path";

const phone = process.argv[2] === "phone", dir = resolve(process.argv[3] || "dist");
const types = { ".html": "text/html", ".mp3": "audio/mpeg", ".png": "image/png", ".js": "text/javascript", ".webmanifest": "application/manifest+json" };
const server = createServer((q, r) => {
  const f = join(dir, q.url === "/" ? "index.html" : q.url.split("?")[0]);
  try { r.writeHead(200, { "Content-Type": types[extname(f)] ?? "application/octet-stream", "Content-Length": statSync(f).size }); createReadStream(f).pipe(r); }
  catch { r.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext(phone ? { viewport: { width: 640, height: 290 }, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent } : { viewport: { width: 640, height: 360 } });
const page = await ctx.newPage();
page.setDefaultTimeout(200000);
const Q = process.env.Q || "high";
await ctx.addInitScript((q) => { if (!localStorage.getItem("aetherfall.settings.v2")) localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: q, fps: 30 })); }, Q);
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror " + e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
const url = `http://localhost:${server.address().port}/`;
const step = (s) => console.log("ok", s);
const press = async (t) => {
  await page.waitForFunction((t) => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === t && !b.disabled), t);
  await page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t).click(), t);
};
const label = (l) => page.evaluate((l) => document.querySelector(`[aria-label="${l}"]`)?.click(), l);
const wait = (ms) => page.waitForTimeout(ms);
const enter = async () => { await page.waitForSelector(".screen.title"); await page.keyboard.press("Enter"); await page.waitForSelector(".menu .item"); };
try {
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForSelector(".screen.title");
  console.log("load ms", Date.now() - t0);
  await enter(); step("load");
  await press("New Game"); await wait(2000); await press("Select");
  await page.waitForSelector('button[aria-label="Pause"], .minimap'); await wait(3000); step("new game");
  await page.keyboard.down("KeyW"); await wait(3000); await page.keyboard.up("KeyW"); step("move");
  for (let i = 0; i < 3; i++) { await page.keyboard.press("KeyQ"); await page.mouse.click(420, 180); await wait(700); } step("fight");
  if (phone) await label("Map"); else await page.keyboard.press("KeyM");
  await page.waitForSelector('[aria-label="Realm map"]'); await wait(1500); step("map");
  await press("Close"); await wait(500);
  if (phone) await label("Pause"); else await page.keyboard.press("KeyP");
  await press("Settings"); await wait(500); await press("Back"); await wait(300); step("settings");
  await press("Resume"); await wait(1000);
  if (phone) await label("Pause"); else await page.keyboard.press("KeyP");
  await press("Main Menu"); await wait(500); await press("Main Menu"); await wait(1500);
  const saved = await page.evaluate(() => Object.keys(localStorage).join());
  await page.reload(); await enter(); await press("Continue");
  await page.waitForSelector('button[aria-label="Pause"], .minimap'); await wait(3000); step("save + continue (" + saved + ")");
  console.log("JS heap MB", await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576)));
  mkdirSync("shots/opt", { recursive: true });
  await page.screenshot({ path: `shots/opt/smoke-${phone ? "phone" : "pc"}.jpg`, type: "jpeg", timeout: 200000 });
} catch (e) { errors.push("flow " + e.message.slice(0, 400)); }
console.log(phone ? "PHONE" : "PC", Q, errors.length ? "FAIL" : "PASS", JSON.stringify(errors.slice(0, 5)));
await browser.close();
server.close();

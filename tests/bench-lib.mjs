// Shared harness: serve a --mode test build, enter play, stage a fixed spot. Software GL (no GPU).
import { chromium, devices } from "playwright";
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { resolve, join, extname } from "node:path";

export const SPOTS = { start: [0, 42, 0], forest: [-18, 30, -0.6], castle: [-52, -40, -0.7], gorge: [66, 72, 1.57], sea: [186, 20, 1.57], lava: [68, 2, 0.8] };
const types = { ".html": "text/html", ".mp3": "audio/mpeg", ".png": "image/png", ".js": "text/javascript" };

export async function open(distDir, { width = 452, height = 203, dsf = 1 } = {}) {
  const dir = resolve(distDir);
  const server = createServer((q, r) => {
    const f = join(dir, q.url === "/" ? "index.html" : q.url.split("?")[0]);
    try { r.writeHead(200, { "Content-Type": types[extname(f)] ?? "application/octet-stream", "Content-Length": statSync(f).size }); createReadStream(f).pipe(r); }
    catch { r.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, isMobile: true, hasTouch: true, userAgent: devices["Pixel 7"].userAgent });
  const page = await ctx.newPage();
  page.setDefaultTimeout(300000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => (m.type() === "error" || /THREE\..*(error|warn)/i.test(m.text())) && !/parallel_shader/.test(m.text()) && errors.push(m.text().slice(0, m.text().startsWith("PROBE") ? 20000 : 400)));
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForSelector(".screen.title");
  await page.evaluate(() => window.__game.debug.setHeadless(true));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
  await press("New Game"); await page.waitForTimeout(2500); await press("Select");
  await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
  await page.waitForTimeout(1000);
  const goSpot = (s, tod = 0.4) => page.evaluate(([s, tod]) => {
    const d = window.__game.debug;
    d.setPeaceful(true); d.setTime(tod);
    d.place(s[0], s[1], d.phys.groundAt(s[0], s[1], 30, 0.4), s[2]);
    d.setView(s[2], -0.05);
    d.step(40);
    d.redraw();
  }, [s, tod]);
  const close = async () => { if (errors.length) console.log("ERRORS", errors.slice(0, 5)); await browser.close(); server.close(); };
  return { page, goSpot, close, errors };
}

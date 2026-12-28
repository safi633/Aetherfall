// Shared by the music tests: an HTTP preview server (media cannot be tested from file://) and a phone/PC page.
import { chromium, devices } from "playwright";
import { preview } from "vite";
export async function serve(outDir = "dist-test", port = 4199) {
  const server = await preview({ build: { outDir }, preview: { port, strictPort: true, host: "0.0.0.0" }, logLevel: "error" });
  return { url: `http://localhost:${port}/`, close: () => server.close() };
}
export async function open(url, { phone = false, init } = {}) {
  const browser = await chromium.launch({ args: ["--autoplay-policy=user-gesture-required", "--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext(phone ? { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: devices["Pixel 7"].userAgent } : { viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(150000);
  const errors = [], requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => (m.type() === "error" || /MediaElementAudioSource|Content Security/i.test(m.text())) && errors.push(m.text().slice(0, 300)));
  page.on("request", (r) => /\.mp3/.test(r.url()) && requests.push(r.url().split("/").pop()));
  await ctx.addInitScript(() => { if (!localStorage.getItem("aetherfall.settings.v2")) localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "low", fps: 30 })); });
  if (init) await ctx.addInitScript(init);
  await page.goto(url);
  await page.waitForSelector(".screen.title");
  return { browser, ctx, page, errors, requests };
}
export const music = (page) => page.evaluate(() => window.__game.debug.music.debug());
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Click or tap a button by its text or aria-label, as a user would. */
export async function press(page, name, phone) {
  const b = page.locator("button", { hasText: new RegExp("^" + name.replace(/[+−]/g, "\\$&") + "$") }).or(page.locator(`button[aria-label="${name}"]`)).first();
  if (phone) await b.tap();
  else await b.click();
}
/** Level of what reaches the speakers through the music bus (RMS, dBFS). */
export async function level(page, ms = 800) {
  return page.evaluate(async (ms) => {
    const m = window.__game.debug.music;
    if (!window.__an) { window.__an = m.ctx.createAnalyser(); window.__an.fftSize = 2048; m.bus.connect(window.__an); }
    const a = window.__an, buf = new Float32Array(a.fftSize);
    let sum = 0, n = 0;
    for (const end = performance.now() + ms; performance.now() < end; ) {
      await new Promise((r) => setTimeout(r, 40));
      a.getFloatTimeDomainData(buf);
      for (const v of buf) sum += v * v;
      n += buf.length;
    }
    return +(10 * Math.log10(sum / n + 1e-12)).toFixed(1);
  }, ms);
}
export let failed = 0;
export function ok(name, pass, info = "") {
  if (!pass) failed++;
  console.log(`${pass ? "PASS" : "FAIL"} ${name} ${info}`);
}
/** Title screen to standing in the world. */
export async function startGame(page, phone) {
  if (phone) await page.locator(".screen.title").tap();
  else await page.keyboard.press("Enter");
  await sleep(1500);
  await press(page, "New Game", phone);
  await sleep(2500);
  await press(page, "Select", phone);
  await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
  await page.evaluate(() => { window.__game.debug.setHeadless(true); window.__game.debug.setPeaceful(true); });
  await sleep(500);
}

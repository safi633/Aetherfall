// Shared helpers for the browser tests. Run `npm run build` first.
import { chromium, devices } from "playwright";
import { fileURLToPath } from "url";
export const URL_ = "file://" + fileURLToPath(new URL("../dist-test/index.html", import.meta.url)) + "";
export async function open({ phone = false, width = 1280, height = 720, quality, init, bypassCSP = false } = {}) {
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ bypassCSP, ...(phone ? { viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: devices["Pixel 7"].userAgent } : { viewport: { width, height } }) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(150000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // two messages come from the test machine itself: a missing GL extension, and no fetch() over file://
  page.on("console", (m) => !/KHR_parallel_shader_compile|URL scheme "file"/.test(m.text()) && (m.type() === "error" || /THREE\..*(error|warn)|WebGL/i.test(m.text())) && errors.push(m.text().slice(0, 600)));
  if (quality) await ctx.addInitScript((q) => { if (!localStorage.getItem("aetherfall.settings.v2")) localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: q, fps: 30 })); }, quality);
  if (init) await ctx.addInitScript(init);
  await page.goto(URL_);
  await page.waitForSelector(".screen.title", { timeout: 150000 });
  return { browser, ctx, page, errors };
}
export const shot = (page, path) => page.screenshot({ path, timeout: 150000 });

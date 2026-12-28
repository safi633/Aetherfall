// Browser memory while drawing many frames at one spot: a leak shows as steady growth.
// usage: node tests/memframes.mjs [frames]
import { open } from "./lib.mjs";
import { execSync } from "child_process";
const N = +(process.argv[2] || 16);
// RAM plus swap still free, so a machine with swap is measured correctly
const mem = () => { const m = execSync("cat /proc/meminfo").toString(), g = (k) => +m.match(new RegExp(k + ":\\s+(\\d+)"))[1]; return Math.round((g("MemAvailable") + g("SwapFree")) / 1024); };
const { browser, page, errors } = await open({ width: 360, height: 202, init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30 }))` });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
console.log("free MB after start", mem());
for (let i = 0; i < N; i++) {
  const info = await page.evaluate(() => { const d = window.__game.debug; d.step(2); d.redraw(); const gl = d.renderer.getContext(); d.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return d.memory(); });
  await page.waitForTimeout(300);
  console.log(i, "free MB", mem(), JSON.stringify(info));
  if (mem() < 150) break;
}
console.log("errors", errors.slice(0, 2));
await browser.close();

// Menu drone shots: one frame of each, camera clearance and smoothness along every path.
// usage: node tests/menu.mjs
import { open } from "./lib.mjs";
import fs from "fs";
const { browser, page, errors } = await open({ width: 480, height: 270, init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "medium", fps: 60 }))` });
await page.evaluate(() => window.__game.debug.setHeadless(true));
const sheet = [];
for (let n = 0; n < 6; n++) {
  const r = await page.evaluate((n) => {
    const d = window.__game.debug;
    const clear = d.menuCheck(n);
    d.menuShot(n * 10 + 4);
    const s = document.querySelector("canvas"), k = document.createElement("canvas");
    k.width = 480; k.height = 270; k.getContext("2d").drawImage(s, 0, 0, 480, 270);
    return { u: k.toDataURL("image/jpeg", 0.85), ...clear, calls: window.__game.info().calls };
  }, n);
  sheet.push(r.u);
  console.log(`shot ${n}: clearance ${r.clearance.toFixed(1)} largest step ${r.step.toFixed(2)} draws ${r.calls} ${r.clearance > 1 && r.step < 1 ? "PASS" : "FAIL"}`);
}
const out = await page.evaluate(async (list) => {
  const c = document.createElement("canvas");
  c.width = 960; c.height = 810;
  const x = c.getContext("2d");
  await Promise.all(list.map((u, i) => new Promise((ok) => { const im = new Image(); im.onload = () => { x.drawImage(im, (i % 2) * 480, Math.floor(i / 2) * 270); ok(); }; im.src = u; })));
  return c.toDataURL("image/jpeg", 0.88);
}, sheet);
fs.mkdirSync("shots", { recursive: true });
fs.writeFileSync("shots/menu-shots.jpg", Buffer.from(out.split(",")[1], "base64"));
console.log("errors", [...new Set(errors)].slice(0, 3));
await browser.close();

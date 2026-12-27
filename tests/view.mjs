// One view per browser: node tests/view.mjs <name>   (views are listed in tests/views.json)
import { open } from "./lib.mjs";
import fs from "fs";
const name = process.argv[2];
const v = JSON.parse(fs.readFileSync(new URL("./views.json", import.meta.url)))[name];
const { browser, page, errors } = await open({ width: v.w || 480, height: v.h || 270, phone: v.phone, init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "${v.q || "high"}", fps: 30, hero: "${v.hero || "knight"}" }))` });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.waitForTimeout(500);
const res = await page.evaluate((v) => {
  const d = window.__game.debug;
  d.setPeaceful(true);
  if (v.time !== undefined) d.setTime(v.time);
  if (v.at) d.place(v.at[0], v.at[1], d.phys.groundAt(v.at[0], v.at[1], v.at[2] ?? 30, 0.4), v.yaw ?? 0);
  if (v.run) new Function("d", v.run)(d);
  d.step(v.steps ?? 30);
  d.redraw(); d.redraw();
  if (v.from) d.shoot(v.from, v.to);
  return { u: document.querySelector("canvas").toDataURL("image/jpeg", 0.85), i: window.__game.info(), out: window.__out };
}, v);
fs.mkdirSync("shots", { recursive: true });
fs.writeFileSync(`shots/${name}.jpg`, Buffer.from(res.u.split(",")[1], "base64"));
console.log(name, "calls", res.i.calls, "tris", res.i.triangles, res.out ?? "", "errors", JSON.stringify([...new Set(errors)].slice(0, 3)).slice(0, 900));
await browser.close();

// Contact sheet: each hero front/side/back, then animation frames. node tests/sheet-heroes.mjs
import { open } from "./lib.mjs";
import fs from "fs";
const { browser, page, errors } = await open({ width: 240, height: 240, init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "medium", fps: 30 }))` });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
const part = process.argv[2] || "a";
await page.evaluate(() => {
  const g = window.__game, d = g.debug;
  d.setPeaceful(true);
  const W = 200, sheet = document.createElement("canvas");
  sheet.width = W * 6; sheet.height = W * 2;
  const ctx = sheet.getContext("2d"), src = document.querySelector("canvas");
  const base = { quality: "medium", fps: 30, shake: true, blood: true, volume: 0, mute: true, saver: false, reduceFlash: false, mapRotate: false, bindings: {}, hud: { pc: {}, phone: {} } };
  window.H = {
    d, sheet,
    hero: (hero) => { g.applySettings({ ...base, hero }); d.setTime(0.42); },
    spot: () => { d.place(0, 40, d.phys.groundAt(0, 40, 10, 0.4), 0); d.step(40); },
    snap: (dx, dz, label, col, row) => {
      const s = d.state();
      d.shoot([s.x + dx, s.y + 1.35, s.z + dz], [s.x, s.y + 0.95, s.z]);
      ctx.drawImage(src, src.width * 0.1, 0, src.width * 0.8, src.height, col * W, row * W, W, W);
      ctx.fillStyle = "#fff"; ctx.font = "13px serif"; ctx.fillText(label, col * W + 6, row * W + 15);
    },
  };
});
const run = async (code) => { await page.evaluate(code); await page.waitForTimeout(120); };
const snap = (dx, dz, label, col, row) => run(`H.snap(${dx}, ${dz}, "${label}", ${col}, ${row})`);
if (part === "a") {
  for (const [i, hero] of ["knight", "valkyrie", "legion"].entries()) {
    await run(`H.hero("${hero}"); H.spot()`);
    await snap(0, -2.7, hero + " front", i * 2, 0);
    await snap(2.7, 0, hero + " side", i * 2 + 1, 0);
    await snap(0.3, 2.7, hero + " back", i * 2, 1);
    await snap(-2, -2, hero + " 3/4", i * 2 + 1, 1);
  }
} else {
  await run(`H.hero("valkyrie"); H.spot(); H.d.input.held.add("forward"); H.d.step(40)`);
  for (let i = 0; i < 3; i++) { await run(`H.d.step(7)`); await snap(2.8, 0, "walk " + i, i, 0); }
  await run(`H.d.input.held.add("sprint"); H.d.step(30)`);
  for (let i = 0; i < 3; i++) { await run(`H.d.step(6)`); await snap(2.8, 0, "run " + i, i + 3, 0); }
  await run(`H.d.input.held.clear(); H.spot(); H.d.input.pressed.add("attack")`);
  for (const [i, k] of [5, 6, 7].entries()) { await run(`H.d.step(${k})`); await snap(1.8, -2.2, ["windup", "strike", "recover"][i], i, 1); }
  await run(`H.d.step(60); H.d.hurt(10); H.d.step(4)`); await snap(1.8, -2.2, "hit", 3, 1);
  await run(`H.d.heal(); H.d.step(60); H.d.input.held.add("block"); H.d.step(20)`); await snap(1.8, -2.2, "block", 4, 1);
  await run(`H.d.input.held.clear(); H.d.hurt(500); H.d.step(90)`); await snap(2.8, -1, "death", 5, 1);
}
const url = await page.evaluate(() => H.sheet.toDataURL("image/jpeg", 0.88));
fs.writeFileSync(`shots/heroes-${part}.jpg`, Buffer.from(url.split(",")[1], "base64"));
console.log("errors", [...new Set(errors)].slice(0, 3));
await browser.close();

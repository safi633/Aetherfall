// Round HUD: shape, rim, gaps, on-screen, old saved layouts; screenshots. usage: node tests/hud.mjs
import { open, shot } from "./lib.mjs";
import fs from "fs";
fs.mkdirSync("shots", { recursive: true });
let fails = 0;
const ok = (n, p, info = "") => { if (!p) fails++; console.log(`${p ? "PASS" : "FAIL"} ${n} ${info}`); };
const OLD = { quality: "medium", fps: 30, hud: { phone: { attack: { x: 0.9, y: 0.8, s: 1.2, o: 1 }, minimap: { x: 0.8, y: 0.2, s: 1, o: 0 }, gone: 5 }, pc: {} } };
for (const run of [
  { name: "poco", phone: true, width: 904, height: 407 },
  { name: "small-phone", phone: true, width: 740, height: 360 },
  { name: "old-layout", phone: true, width: 904, height: 407, settings: OLD },
  { name: "pc", phone: false, width: 1024, height: 576 },
].filter((r) => !process.argv[2] || process.argv[2].split(",").includes(r.name))) {
  const { browser, page, errors } = await open({ ...run, init: `localStorage.setItem("aetherfall.settings.v2", ${JSON.stringify(JSON.stringify(run.settings ?? { quality: "medium", fps: 30 }))})` });
  await page.evaluate(() => window.__game.debug.setHeadless(true));
  await page.evaluate(() => (document.querySelector(".screen.title")?.click()));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
  await press("New Game");
  await page.waitForTimeout(2500);
  await press("Select");
  await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
  await page.waitForTimeout(800);
  const els = await page.evaluate(() => [...document.querySelectorAll(".hud .tb, .hud .round, .hud .minimap, .hud .ability, .hud .stick:not(.ghost), .hud .bar, .hud .compass")].map((e) => {
    const r = e.getBoundingClientRect(), c = getComputedStyle(e);
    return { id: e.closest("[data-hud]")?.dataset.hud, cls: e.className, x: r.x, y: r.y, w: r.width, h: r.height, rad: c.borderTopLeftRadius, bw: parseFloat(c.borderTopWidth), bc: c.borderTopColor };
  }));
  const circles = els.filter((e) => /tb|round|minimap|ability|stick/.test(e.cls));
  ok(`${run.name}: round controls are circles`, circles.length > 0 && circles.every((e) => Math.abs(e.w - e.h) < 0.5 && e.rad === "50%"), `${circles.length} controls`);
  ok(`${run.name}: 1-1.5px rim everywhere`, els.every((e) => e.bw >= 0.9 && e.bw <= 1.5 && /255, 224, 160/.test(e.bc)), els.filter((e) => e.bw < 0.9 || e.bw > 1.5).map((e) => e.cls + " " + e.bw).join(","));
  ok(`${run.name}: everything on screen`, els.every((e) => e.x >= 0 && e.y >= 0 && e.x + e.w <= run.width + 0.5 && e.y + e.h <= run.height + 0.5), els.filter((e) => e.x < 0 || e.y < 0 || e.x + e.w > run.width + 0.5 || e.y + e.h > run.height + 0.5).map((e) => e.id).join(","));
  if (run.name !== "old-layout") {
    const touch = circles.filter((e) => e.id);
    let min = 999, pair = "";
    for (let i = 0; i < touch.length; i++) for (let j = i + 1; j < touch.length; j++) {
      const a = touch[i], b = touch[j], g = Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) - (a.w + b.w) / 2;
      if (g < min) (min = g), (pair = `${a.id}/${b.id}`);
    }
    if (run.phone) {
      ok(`${run.name}: gaps at least 12px`, min >= 11.5, `min ${min.toFixed(1)} ${pair}`);
      const at = touch.find((e) => e.id === "attack");
      ok(`${run.name}: attack is the largest button, bottom right`, touch.filter((e) => e.id !== "joystick" && e.id !== "minimap" && e.id !== "attack").every((e) => e.w < at.w) && at.x + at.w > run.width - 40 && at.y + at.h > run.height - 30);
    }
  } else {
    const at = els.find((e) => e.id === "attack");
    ok("old saved layout applied", Math.abs(at.x + at.w / 2 - 0.9 * run.width) < 2 && Math.abs(at.y + at.h / 2 - 0.8 * run.height) < 2 && Math.abs(at.w - 96) < 1, `attack w=${at.w}`);
  }
  // no HUD block may touch another (bars, compass, buttons, minimap)
  const boxes = await page.evaluate(() => [...document.querySelectorAll(".hud .hi")].map((e) => { const r = e.firstElementChild.getBoundingClientRect(); return [e.dataset.hud, r.x, r.y, r.right, r.bottom, getComputedStyle(e.firstElementChild).borderTopLeftRadius === "50%"]; }));
  const hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (!(a[5] && b[5]) && a[1] < b[3] && b[1] < a[3] && a[2] < b[4] && b[2] < a[4]) hits.push(a[0] + "/" + b[0]);
  }
  if (run.name !== "old-layout") ok(`${run.name}: no overlapping HUD blocks`, hits.length === 0, hits.join(","));
  await page.evaluate(() => { const d = window.__game.debug; d.shoot && d.redraw(); });
  await shot(page, `shots/hud-${run.name}.png`);
  ok(`${run.name}: no errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await browser.close();
}
console.log(`hud: ${fails} failed`);

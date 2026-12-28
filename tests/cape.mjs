// Cape shape in every movement case, at 30 / 60 / 120 FPS, driven with real key events.
// Teleports only set up each case. usage: node tests/cape.mjs [hero]  (knight | legion)
import { open } from "./lib.mjs";
import { fileURLToPath } from "url";
import fs from "fs";
const hero = process.argv[2] || "knight";
const { browser, page, errors } = await open({
  width: 320, height: 180,
  init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30, hero: "${hero}" }))`,
});
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(1000);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game");
await page.waitForTimeout(2500);
await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
const result = await page.evaluate(() => {
  const d = window.__game.debug, b = window.bot, rows = [];
  d.setPeaceful(true);
  const put = (x, z, y = 30, yaw = 0) => d.place(x, z, d.phys.groundAt(x, z, y, 0.4), yaw);
  for (const fps of [30, 60, 120]) {
    const dt = 1 / fps;
    let worst;
    const start = () => (worst = { stretch: 0, minColumn: 9, maxColumn: 0, minSpan: 9, minWidth: 9, inside: 0, deepest: 0, pinned: 0, frames: 0, ready: true, note: "" });
    const run = (seconds, each) => {
      for (let i = 0; i < Math.round(seconds * fps); i++) {
        each?.(i / fps);
        const s = d.capeFrame(dt);
        d.heal();
        if (!s.ready) { worst.ready = false; continue; }
        worst.frames++;
        for (const k of ["stretch", "maxColumn", "inside", "deepest", "pinned"]) worst[k] = Math.max(worst[k], s[k]);
        for (const k of ["minColumn", "minSpan", "minWidth"]) worst[k] = Math.min(worst[k], s[k]);
      }
    };
    const done = (name) => { b.releaseAll(); rows.push({ fps, name, ...worst }); };
    const test = (name, fn) => { b.releaseAll(); d.capeWind(null); d.heal(); start(); fn(); done(name); };
    const state = () => d.state();
    test("idle", () => { put(-6, 40); run(4); });
    test("walk", () => { put(-6, 40); b.key("KeyW", true); run(3); });
    test("sprint", () => { put(-6, 40); b.key("ShiftLeft", true); b.key("KeyW", true); run(3); });
    test("sharp turns", () => {
      put(-6, 40); b.key("ShiftLeft", true);
      const keys = ["KeyW", "KeyS", "KeyA", "KeyD", "KeyW", "KeyS"];
      let cur = -1;
      run(4.2, (t) => { const n = Math.floor(t / 0.7); if (n !== cur) { cur = n; b.releaseAll(); b.key("ShiftLeft", true); b.key(keys[n % 6], true); } });
    });
    test("camera spin while sprinting", () => { put(-6, 40); b.key("KeyW", true); b.key("ShiftLeft", true); run(3, () => (d.input.turn = 5 * dt)); });
    test("jump", () => { put(-6, 40); b.key("KeyW", true); run(3, (t) => b.key("Space", t % 1 < 0.2)); });
    test("long fall", () => {
      d.place(-6, 40, 70, 0, true); run(4);
      worst.note = `landed y=${state().y.toFixed(1)}`;
    });
    test("trampoline", () => {
      put(22, 46.5); let top = 0;
      run(5, (t) => { top = Math.max(top, state().y); if (t < 1) { d.input.turn = Math.atan2(25 - state().x, -(45.5 - state().z)) - state().yaw; b.key("KeyW", Math.hypot(25 - state().x, 45.5 - state().z) > 0.3); } else b.key("KeyW", false); });
      worst.note = `peak y=${top.toFixed(1)}`;
    });
    test("swimming", () => {
      d.place(186, 20, -0.5, Math.PI / 2); let swam = 0;
      run(5, (t) => { b.key("KeyW", t > 1); b.key("ShiftLeft", t > 3); if (state().swimming) swam++; });
      worst.note = `swimming ${(swam / fps).toFixed(1)}s`;
    });
    test("boat", () => {
      const boat = d.ships.ships[10];
      d.place(boat.x, boat.z, -0.5); run(0.3); b.tap("KeyE");
      b.key("KeyW", true);
      run(5, (t) => { b.key("KeyD", t > 2 && t < 3); });
      worst.note = `driven=${d.ships.driven}`;
      b.releaseAll(); if (d.ships.driven >= 0) b.tap("KeyE");
    });
    test("strong wind", () => { put(-6, 40); d.capeWind(14); run(2); b.key("KeyW", true); run(2); b.releaseAll(); b.key("KeyS", true); run(2); });
    test("app switch (0.4 s and 30 s gaps)", () => {
      put(-6, 40); b.key("KeyW", true); run(1);
      for (const gap of [0.4, 30]) { const s = d.capeFrame(Math.min(gap, 0.1)); worst.stretch = Math.max(worst.stretch, s.stretch); run(1); }
    });
    test("teleport", () => { put(-6, 40); run(0.5); put(60, 20); run(0.5); put(0, 42); run(0.5); });
  }
  d.capeWind(null);
  return rows;
});
let fail = 0;
for (const r of result) {
  const pass = r.ready && r.frames > 0 && r.stretch <= 1.05 && r.minColumn >= 0.92 && r.maxColumn <= 1.05 && r.minSpan >= 0.55 && r.minWidth >= 0.55 && r.deepest <= 0.085 && r.pinned < 0.001;
  if (!pass) fail++;
  console.log(`${pass ? "PASS" : "FAIL"} ${r.fps}fps ${r.name.padEnd(32)} stretch=${r.stretch.toFixed(3)} column=${r.minColumn.toFixed(2)}-${r.maxColumn.toFixed(2)} span=${r.minSpan.toFixed(2)} width=${r.minWidth.toFixed(2)} inside=${r.inside} deepest=${r.deepest.toFixed(3)} frames=${r.frames} ${r.note}`);
}
fs.mkdirSync("shots", { recursive: true });
fs.writeFileSync(`shots/cape-${hero}.json`, JSON.stringify(result, null, 1));
console.log(`cape ${hero}: ${result.length - fail}/${result.length} passed; errors`, [...new Set(errors)].slice(0, 4));
await browser.close();
process.exit(fail ? 1 : 0);

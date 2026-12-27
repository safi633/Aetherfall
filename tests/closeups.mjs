// Free-camera close-ups (test build only): node tests/closeups.mjs
import { open, shot } from "./lib.mjs";
const { browser, page, errors } = await open({ width: 640, height: 360, quality: "medium" });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.click(".selector .btn.primary");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
const png = [];
for (const name of ["dragon-front", "dragon-side", "dragon-back-night", "dragon-lightning", "dragon-fire", "swim-forward", "lava-crossing", "snow-early", "snow-built-up", "sword-run"]) {
  await page.evaluate((name) => {
    const d = window.__game.debug, k = d.drake, L = d.LAIR, gy = (x, z) => d.phys.groundAt(x, z, d.phys.groundAt(x, z, -20, 0) + 1.5, 0);
    window.__game.respawn(); d.enemies.forEach((e) => (e.state = "dead")); d.input.held.clear(); d.setTime(0.5); d.setPeaceful(true);
    const place = (x, z, yaw = 0) => d.place(x, z, gy(x, z), yaw);
    let from, to;
    if (name.startsWith("dragon")) {
      if (name === "dragon-back-night") d.setTime(0.9);
      place(L.x, L.z - 12, Math.PI); d.setPeaceful(false); d.step(240);
      d.setPeaceful(name !== "dragon-lightning" && name !== "dragon-fire");
      k.force(name === "dragon-lightning" ? "lightning" : name === "dragon-fire" ? "fire" : "idle");
      d.step(name === "dragon-lightning" ? 72 : name === "dragon-fire" ? 75 : 30);
      const p = k.pos, y = p.y;
      from = name === "dragon-side" || name === "dragon-fire" ? [p.x + 12, y + 4, p.z - (name === "dragon-fire" ? 4 : 0)] : name === "dragon-back-night" ? [p.x + 4, y + 5, p.z + 10] : [p.x + 3, y + 3.6, p.z - 11];
      to = [p.x, y + 2.3, p.z - (name === "dragon-fire" ? 3 : 0)];
    } else if (name === "swim-forward") {
      place(46, 40, -1.57); d.input.held.add("forward"); d.step(70); const s = d.state(); from = [s.x + 1, 2.4, s.z - 3.4]; to = [s.x, s.y + 1.2, s.z];
    } else if (name === "lava-crossing") {
      place(74, 4); d.step(30); from = [64, 9, 6]; to = [74, 0, -9];
    } else if (name.startsWith("snow")) {
      d.snow(name === "snow-early" ? 0.05 : 1); place(-52, -16); d.step(200); from = [-42, 16, 6]; to = [-68, 3, -36];
    } else {
      place(0, 36); d.input.held.add("forward"); d.input.held.add("sprint"); d.step(52); const s = d.state(); from = [s.x + 3.2, s.y + 1.4, s.z - 1.2]; to = [s.x, s.y + 1, s.z];
    }
    d.shoot(from, to); d.shoot(from, to);
  }, name);
  await page.waitForTimeout(150);
  png.push([name, (await page.locator("canvas.world").screenshot({ timeout: 150000, style: ".hud,.hurtfx,.warnline{display:none!important}" })).toString("base64")]);
}
const p = await browser.newPage({ viewport: { width: 1280, height: 1800 } });
await p.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:640px 640px;font:700 18px sans-serif;color:#fff">${png.map(([n, d]) => `<div style="position:relative;height:360px"><img src="data:image/png;base64,${d}"><b style="position:absolute;left:10px;bottom:8px;background:#000a;padding:2px 8px">${n}</b></div>`).join("")}</body>`);
await shot(p, "shots/closeups.png");
console.log("errors", errors.slice(0, 4));
await browser.close();

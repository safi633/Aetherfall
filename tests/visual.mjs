// Screenshot pass with the real renderer: node tests/visual.mjs a|b
import { open, shot } from "./lib.mjs";
const part = process.argv[2] ?? "a";
const { browser, page, errors } = await open({ width: 640, height: 360, quality: "medium" });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.click(".selector .btn.primary");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
const scenes = part === "a"
  ? [ // name, x, z, yaw, pitch, time, setup
    ["sunrise", 0, 40, 1.4, 0.12, 0.265], ["noon", 0, 40, 0, 0.05, 0.5], ["sunset", 0, 40, -1.4, 0.12, 0.745], ["night", 0, 40, 0, 0.12, 0.9],
    ["night-castle", -55, 87, 0, 0.12, 0.9], ["snow", -55, -8, -1.3, -0.12, 0.45, "snow"], ["lava", 64, 2, 0.15, -0.25, 0.55], ["elysian", -36, 46, -0.1, -0.12, 0.6],
  ]
  : [
    ["idle-front", 0, 36, 0, -0.1, 0.45, "front"], ["attack", 0, 36, 0.9, -0.15, 0.45, "attack"], ["block", 0, 36, 1.4, -0.15, 0.45, "block"], ["swim", 46, 40, 1.2, -0.45, 0.45, "swim"],
    ["dragon", 24, 63, 3.14159, 0.12, 0.72, "dragon"], ["dragon-fire", 14, 68, 2.4, 0.05, 0.85, "fire"], ["pond", -60, -4, -1.57, -0.3, 0.4], ["coast", -40, 90, 2.7, -0.15, 0.55],
  ];
const png = [];
for (const [name, x, z, yaw, pitch, time, setup] of scenes) {
  await page.evaluate(([x, z, yaw, pitch, time, setup]) => {
    const d = window.__game.debug;
    window.__game.respawn();
    d.setPeaceful(true);
    d.input.held.clear();
    d.setTime(time);
    d.snow(setup === "snow" ? 1 : 0.3);
    d.place(x, z, d.phys.groundAt(x, z, d.phys.groundAt(x, z, -20, 0) + 1.5, 0), setup === "front" ? yaw + Math.PI : yaw);
    d.step(setup === "snow" ? 420 : 100);
    d.setView(yaw, pitch);
    if (setup === "attack") { d.input.pressed.add("attack"); d.step(11); }
    else if (setup === "block") { d.input.held.add("block"); d.step(40); }
    else if (setup === "swim") { d.input.held.add("forward"); d.step(40); }
    else if (setup === "dragon" || setup === "fire") { d.setPeaceful(false); d.enemies.forEach((e) => (e.state = "dead")); d.step(200); d.drake.force(setup === "fire" ? "fire" : "idle"); d.step(setup === "fire" ? 80 : 20); d.setPeaceful(true); }
    else d.step(1);
    d.setView(yaw, pitch);
    d.redraw();
    d.redraw();
  }, [x, z, yaw, pitch, time, setup]);
  await page.waitForTimeout(150);
  png.push([name, (await page.screenshot({ timeout: 150000 })).toString("base64")]);
}
const p = await browser.newPage({ viewport: { width: 1280, height: 1440 } });
await p.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:640px 640px;font:700 18px sans-serif;color:#fff">${png.map(([n, d]) => `<div style="position:relative;height:360px"><img src="data:image/png;base64,${d}"><b style="position:absolute;left:10px;bottom:8px;background:#000a;padding:2px 8px">${n}</b></div>`).join("")}</body>`);
await shot(p, `shots/visual-${part}.png`);
console.log("errors", errors.slice(0, 4));
await browser.close();

// Stage 1 checks: forward lean (real keys), every trampoline reaches its isle, no teleporters,
// dragon circles the waterfall isle and attacks only when disturbed.
import { open, shot } from "./lib.mjs";
import { fileURLToPath } from "url";
import { mkdirSync } from "fs";
mkdirSync("test-shots", { recursive: true });
const { browser, page, errors } = await open({ width: 640, height: 360, quality: "low" });
await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
const check = (name, pass, note = "") => console.log(`${pass ? "PASS" : "FAIL"} | ${name}${note ? " | " + note : ""}`);
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.click(".selector .btn.primary");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");

const r = await page.evaluate(() => {
  const D = window.__game.debug, { bot } = window;
  D.setPeaceful(true);
  const out = { lean: {}, pads: [] };
  const tx = () => D.heroRig().torso.rotation.x;
  // lean while running and dashing in all four directions (negative = forward)
  for (const [dir, code] of [["forward", "KeyW"], ["back", "KeyS"], ["left", "KeyA"], ["right", "KeyD"]]) {
    D.place(118, 40, D.phys.groundAt(118, 40, -100, 0) + 0.3, 0);
    bot.step(90);
    bot.key(code, true);
    bot.step(30);
    const run = tx();
    bot.key("ShiftLeft", true);
    bot.step(30);
    const sprint = tx();
    bot.key("ShiftLeft", false);
    bot.tap("KeyR", 1);
    bot.step(6);
    out.lean[dir] = { run, sprint, dash: tx() };
    bot.releaseAll();
    bot.step(40);
  }
  // each trampoline: stand beside it, walk on with the movement keys, see where we land
  const names = ["s1", "s2", "keep", "sky", "east"];
  D.land.pads.forEach((p, i) => {
    const d = Math.hypot(p.tx - p.x, p.tz - p.z);
    D.place(p.x - ((p.tx - p.x) / d) * 2, p.z - ((p.tz - p.z) / d) * 2, p.y + 0.2, 0);
    bot.step(30);
    bot.walk(p.x, p.z, { tol: 0.6, max: 300 });
    let apex = 0;
    for (let n = 0; n < 60; n++) { bot.step(8); apex = Math.max(apex, bot.st().y); }
    const s = bot.st();
    out.pads.push({ to: names[i], want: p.ty, y: s.y, grounded: s.grounded, apex, off: Math.hypot(s.x - p.tx, s.z - p.tz), hp: s.hp });
  });
  // dragon: undisturbed it circles the isle over the lake
  D.setPeaceful(false);
  D.place(0, 42, 1, 0);
  const rs = [];
  for (let n = 0; n < 40; n++) { bot.step(30); const p = D.drake.pos; rs.push([Math.hypot(p.x - 46, p.z - 38), p.y]); }
  out.orbit = { min: Math.min(...rs.slice(10).map((q) => q[0])), max: Math.max(...rs.slice(10).map((q) => q[0])), y: rs.at(-1)[1], state: D.drake.state };
  D.place(46, 40, 36.2, 0);
  bot.step(150);
  out.disturbed = D.drake.state;
  const seen = new Set();
  for (let n = 0; n < 40; n++) { bot.step(20); seen.add(D.drake.state); }
  out.seen = [...seen];
  out.hpAfter = bot.st().hp;
  // step off the isle into the lake / ground: no fall damage
  D.setPeaceful(true);
  D.place(46, 36, 36.2, 0);
  bot.step(30);
  const hp0 = bot.st().hp;
  bot.key("KeyW", true);
  bot.step(150);
  bot.releaseAll();
  bot.step(120);
  out.fall = { hp0, hp1: bot.st().hp, y: bot.st().y };
  return out;
});
for (const [k, v] of Object.entries(r.lean)) check(`lean ${k}`, v.run < -0.1 && v.sprint <= v.run + 0.02 && v.dash < -0.45, `run ${v.run.toFixed(2)} sprint ${v.sprint.toFixed(2)} dash ${v.dash.toFixed(2)}`);
for (const p of r.pads) check(`trampoline -> ${p.to}`, Math.abs(p.y - p.want) < 1.2 && p.grounded, `y=${p.y.toFixed(1)} want ${p.want} apex ${p.apex.toFixed(1)} offset ${p.off.toFixed(1)}`);
check("dragon circles the waterfall isle", r.orbit.state === "roost" && r.orbit.min > 9 && r.orbit.max < 20, JSON.stringify(r.orbit));
check("dragon attacks when disturbed on the isle", r.disturbed !== "roost", `${r.disturbed} -> ${r.seen.join(",")} hp ${r.hpAfter}`);
check("step off isle without fall damage", r.fall.hp1 >= r.fall.hp0 && r.fall.y < 20, JSON.stringify(r.fall));

// screenshots
const view = async (name, from, to) => {
  await page.evaluate(([f, t]) => { const D = window.__game.debug; D.shoot(f, t); D.shoot(f, t); }, [from, to]);
  await shot(page, `test-shots/${name}.png`);
};
await page.addStyleTag({ content: ".hud{display:none}" });
await page.evaluate(() => { const D = window.__game.debug; D.setTime(0.45); D.place(14, 46, 4, 0); D.step(400); });
await view("s1-waterfall", [6, 20, 76], [44, 20, 40]);
await view("s1-isles", [10, 34, 118], [-4, 26, -10]);
console.log("errors", errors.slice(0, 5));
await browser.close();

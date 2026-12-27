// Stages 2-4: coast, swimming, current, ships, krakens, Ember Wyrm and citadel. node tests/island.mjs
import { readFileSync } from "fs";
import { open, shot } from "./lib.mjs";
const { browser, page, errors } = await open({ width: 960, height: 540, quality: "low" });
const check = (name, ok, extra = "") => console.log(ok ? "PASS" : "FAIL", "|", name, "|", extra);
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.click(".selector .btn.primary");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
await page.addScriptTag({ content: readFileSync(new URL("./bot-driver.js", import.meta.url), "utf8") });
const run = (fn) => page.evaluate(fn);
await run(() => window.__game.debug.setPeaceful(true));

// coast: walk from the old edge out over the beach into the sea
const coast = [];
for (const [x, z, tx, tz] of [[90, 30, 215, 72], [-90, -20, -215, -48], [20, -92, 45, -210], [-45, 92, -100, 205]]) {
  coast.push(await page.evaluate(([x, z, tx, tz]) => {
    const d = window.__game.debug;
    d.place(x, z, 40);
    d.step(60);
    const a = Math.hypot(x, z);
    window.bot.walk(tx, tz, { max: 4200, sprint: true, jumpOnStuck: true });
    const s = d.state();
    return { from: a | 0, to: Math.hypot(s.x, s.z) | 0, y: +s.y.toFixed(1), swim: s.swimming };
  }, [x, z, tx, tz]));
}
check("walk off the old map, over the beach and into the sea (4 directions)", coast.every((c) => c.to > 150 && c.swim), JSON.stringify(coast));
const cur = await run(() => {
  const d = window.__game.debug;
  d.place(230, 0, -2);
  d.step(400);
  const s = d.state();
  return Math.hypot(s.x, s.z) | 0;
});
check("far-out current turns swimmers back", cur < 228, "from 230 to " + cur);
const back = await run(() => {
  const d = window.__game.debug;
  window.bot.walk(120, 0, { max: 4200, sprint: true, jumpOnStuck: true });
  const s = d.state();
  return { x: s.x | 0, swim: s.swimming, y: +s.y.toFixed(1) };
});
check("can swim back and walk ashore", back.x < 135 && !back.swim, JSON.stringify(back));

// ships
const ship = await run(() => {
  const d = window.__game.debug, s = d.ships.ships[0];
  d.place(s.x * 0.85, s.z * 0.85, 2);
  const a = [s.x, s.y, s.z];
  const ys = [];
  for (let i = 0; i < 40; i++) { d.step(10); ys.push(s.y); }
  const moved = Math.hypot(s.x - a[0], s.z - a[2]);
  d.ships.damage(0, 999);
  d.step(90);
  return { moved, bob: Math.max(...ys) - Math.min(...ys), pieces: s.pieces.length, sunk: s.sunk > 0 };
});
check("ships sail, bob on the waves and break apart", ship.moved > 8 && ship.bob > 0.05 && ship.pieces > 8 && ship.sunk, JSON.stringify(ship));

// kraken: warned attack, damage, sword hit, death
const kr = await run(() => {
  const d = window.__game.debug, k = d.krakens[0], h = k.beast.pos;
  d.setPeaceful(false);
  const r = Math.hypot(h.x, h.z), x = (h.x * (r - 16)) / r, z = (h.z * (r - 16)) / r;
  d.place(x, z, 4);
  let warned = false, hp = d.state().hp, hurt = 0;
  for (let i = 0; i < 90 && !hurt; i++) {
    d.step(5);
    warned ||= k.arms.some((a) => a.ring.visible);
    hurt = hp - d.state().hp;
  }
  const lens = k.arms[0].pts.slice(1).map((p, i) => p.distanceTo(k.arms[0].pts[i]));
  d.setPeaceful(true);
  return { warned, hurt, engaged: k.beast.engaged, seg: [Math.min(...lens).toFixed(2), Math.max(...lens).toFixed(2)], at: [x, z] };
});
check("kraken warns, attacks and damages; IK keeps segment length", kr.warned && kr.hurt > 0 && Math.abs(kr.seg[0] - 1.9) < 0.05, JSON.stringify(kr));
const ks = await run(() => {
  const d = window.__game.debug, k = d.krakens[0];
  d.place(k.beast.pos.x * 0.9, k.beast.pos.z * 0.9, 4);
  d.setPeaceful(false);
  d.step(10);
  d.setPeaceful(true);
  let swings = 0;
  const before = k.beast.hp;
  for (; swings < 40 && k.beast.hp === before; swings++) {
    const arm = k.arms.find((a) => a.state === "rest");
    if (!arm) { d.setPeaceful(false); d.step(20); d.setPeaceful(true); continue; }
    const p = arm.pts[11];
    d.place(p.x - 1.2, p.z, p.y - 1, Math.PI / 2);
    const cv = document.querySelector("canvas.world") || document.querySelector("canvas");
    cv.dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true }));
    d.step(20);
    window.dispatchEvent(new MouseEvent("mouseup", { button: 0, bubbles: true }));
    d.step(20);
  }
  const hit = before - k.beast.hp;
  k.beast.damage(9999);
  d.step(120);
  return { hit, swings, dead: k.beast.dead };
});
check("sword hurts a resting tentacle; kraken can die", ks.hit > 0 && ks.dead, JSON.stringify(ks));

// wyrm
const wy = await run(() => {
  const d = window.__game.debug, w = d.wyrm;
  w.reset();
  d.place(0, 42, 3);
  d.step(400);
  const calm = w.state;
  d.place(31, -18, 19);
  d.setPeaceful(false);
  let lo = d.state().hp, st = "";
  for (let i = 0; i < 150; i++) { d.step(8); lo = Math.min(lo, d.state().hp); if (w.state === "attack") st = "attack"; if (lo < 100) break; }
  d.setPeaceful(true);
  d.place(0, 120, 4);
  d.step(700);
  const after = w.state;
  w.beast.damage(30);
  const provoked = w.state;
  const spheres = w.beast.hitSpheres().length;
  w.beast.damage(9999);
  d.step(300);
  return { calm, st, lost: 100 - lo, after, provoked, spheres, end: w.state, y: +w.beast.pos.y.toFixed(1) };
});
check("wyrm patrols, attacks only when disturbed, returns, dies", wy.calm === "patrol" && wy.st === "attack" && wy.lost > 0 && wy.after !== "attack" && wy.provoked === "attack" && wy.end === "dead", JSON.stringify(wy));

// citadel: gate, halls, stairs
const cit = await run(() => {
  const d = window.__game.debug, c = d.citadel, g = c.gate, out = {};
  d.place(g.x, g.z - 12, 6);
  d.step(60);
  out.gateClosed = c.doors[0].open < 0.05;
  out.gate = window.bot.walk(g.x, g.z + 6, { max: 1800 });
  out.gateOpen = c.doors[0].open;
  out.court = window.bot.walk(0, 138, { max: 1800 }) && window.bot.walk(-5.8, 139.5, { max: 900 });
  out.hall = window.bot.walk(-5.8, 142, { max: 900 }) && window.bot.walk(-9.5, 142, { max: 900 });
  out.foot = window.bot.walk(-11.8, 146, { max: 900 }) && window.bot.walk(-13.9, 146, { max: 900 });
  window.bot.walk(-13.9, 139.3, { max: 900, tol: 0.3 });
  out.upY = +(d.state().y - 3).toFixed(1);
  out.upper = window.bot.walk(-9.5, 142, { max: 900 });
  out.upperY = +(d.state().y - 3).toFixed(1);
  d.place(2, 138, 3);
  out.armoury = window.bot.walk(5, 138, { max: 900 }) && window.bot.walk(10, 138, { max: 900 });
  out.leave = window.bot.walk(3, 138, { max: 900 }) && window.bot.walk(g.x, g.z + 6, { max: 1800 }) && window.bot.walk(g.x, g.z - 8, { max: 1800 });
  return out;
});
check("citadel gate opens by itself and can be walked through both ways", cit.gateClosed && cit.gate && cit.leave, JSON.stringify(cit));
check("citadel courtyard, halls, stairs and upper floor reachable", cit.court && cit.hall && cit.upper && cit.upperY > 3 && cit.armoury, "upper floor height " + cit.upperY);

// pictures
const view = async (name, x, z, y, yaw, pitch, tod = 0.45) => {
  await page.evaluate(([x, z, y, yaw, pitch, tod]) => {
    const d = window.__game.debug;
    d.setTime(tod);
    d.place(x, z, y, yaw);
    d.step(40);
    d.setView(yaw, pitch);
    d.step(20);
    d.setHeadless(false);
  }, [x, z, y, yaw, pitch, tod]);
  await page.waitForTimeout(1500);
  await shot(page, `shots/${name}.png`);
  await run(() => window.__game.debug.setHeadless(true));
};
await view("beach-ship", 148, 62, 2, 1.9, 0.02);
await view("citadel-day", 3, 99, 4, Math.PI, 0.12);
await view("citadel-night", 3, 99, 4, Math.PI, 0.12, 0.93);
await run(() => { const d = window.__game.debug; d.krakens[0].reset(); d.setPeaceful(false); const h = d.krakens[0].beast.pos; d.place(h.x * 0.86, h.z * 0.86, 3); d.step(230); d.setPeaceful(true); });
await view("kraken", ...(await run(() => { const h = window.__game.debug.krakens[0].beast.pos; return [h.x * 0.84, h.z * 0.84, 3, Math.atan2(h.x, -h.z), 0.05]; })));
await run(() => { window.__game.debug.wyrm.reset(); window.__game.debug.step(200); });
await view("wyrm", ...(await run(() => { const w = window.__game.debug.wyrm.beast.pos; return [w.x - 2, w.z + 22, 12, 0, 0.3]; })));
const map = await run(() => window.__game.mapData().image.toDataURL());
(await import("fs")).writeFileSync("shots/map.png", Buffer.from(map.split(",")[1], "base64"));
check("no page errors", !errors.length, errors.slice(0, 4).join(" ; "));
await browser.close();

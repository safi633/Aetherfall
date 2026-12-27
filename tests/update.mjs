// Feature tests for the 3.0 update: node tests/update.mjs   (after `vite build --mode test --outDir dist-test`)
// Positions are staged with debug.place; movement, combat and hazards then run through the normal simulation.
import { open } from "./lib.mjs";
let pass = 0, fail = 0;
const check = (name, ok, note = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} | ${name}${note ? " | " + note : ""}`); };
const { browser, page, errors } = await open({ width: 640, height: 360, quality: "low" });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.click(".selector .btn.primary");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
await page.evaluate(() => {
  const d = window.__game.debug;
  window.T = {
    d,
    st: () => d.state(),
    place(x, z, y, yaw = 0) { d.input.held.clear(); d.place(x, z, y ?? d.phys.groundAt(x, z, 60, 0.5), yaw); d.setView(yaw, -0.1); d.step(30); },
    hold(keys, n) { keys.forEach((k) => d.input.held.add(k)); d.step(n); keys.forEach((k) => d.input.held.delete(k)); },
    heal() { window.__game.respawn(); },
  };
});
const run = (fn, a) => page.evaluate(fn, a);

let r = await run(() => {
  const { d } = T; d.setPeaceful(true);
  const door = d.land.castles[0].doors.find((q) => q.name === "keep door");
  T.place(door.cx, door.cz + 9, door.cy); const far = door.open;
  T.place(door.cx, door.cz + 2.4, door.cy); d.step(90); const near = door.open;
  d.step(400); const stays = door.open;
  T.place(door.cx, door.cz, door.cy); d.step(200); const inside = door.open;
  T.place(door.cx, door.cz + 12, door.cy); d.step(200);
  return { far, near, stays, inside, closed: door.open, all: d.land.castles.flatMap((c) => c.doors).map((q) => { T.place(q.cx, q.cz + (q.name === "gate" ? 3.8 : 2.8), q.cy); d.step(90); return q.open; }) };
});
check("door closed when far", r.far === 0);
check("door opens within 3 m with no button", r.near > 0.99);
check("door never closes on a player standing in it", r.stays > 0.99 && r.inside > 0.99);
check("door closes after leaving", r.closed === 0);
check("every castle door and gate opens on approach", r.all.every((v) => v > 0.95), `${r.all.length} doors`);

r = await run(() => [[0, 80, 0], [-80, 30, -Math.PI / 2], [80, 30, Math.PI / 2], [20, -80, 0]].map(([x, z], i) => {
  const yaw = [Math.PI, -Math.PI / 2, Math.PI / 2, 0][i];
  T.place(x, z, undefined, yaw); T.hold(["forward", "sprint"], 500);
  const s = T.st(); return { x: s.x, z: s.z, y: s.y };
}));
// v4: the square is now part of an island; nothing may fall out of the world (coast and current: tests/island.mjs)
check("no falling out of the world past the old border (4 sides, sprinting)", r.every((s) => Math.hypot(s.x, s.z) < 260 && s.y > -15), JSON.stringify(r.map((s) => [s.x | 0, s.z | 0])));

r = await run(() => {
  const { d } = T; T.place(0, 42);
  d.setTime(0.3); const a = d.time(); d.step(3600); return d.time() - a;
});
check("day length is 15 minutes", Math.abs(r - 1 / 15) < 0.002, `1 game minute = ${r.toFixed(4)} of a day`);

r = await run(() => {
  const { d } = T; d.setPeaceful(true); window.__game.respawn();
  T.place(68, -9); d.step(60); const s = T.st(); const hurt = 100 - s.hp;
  let dead = false, low = 100; for (let i = 0; i < 900 && !dead; i++) { d.step(1); const q = T.st(); dead = q.dead; low = Math.min(low, q.hp); } window.__game.respawn(); d.step(5);
  return { hurt, dead, low, back: T.st().hp, pos: [s.x, s.y, s.z] };
});
check("lava damages over time", r.hurt > 10, `-${r.hurt.toFixed(0)} hp`);
check("lava can kill, respawn works", r.dead && r.back === 100, JSON.stringify(r));

for (const [name, x] of [["bridge x=56", 56], ["bridge x=74", 74], ["stepping stones", 88]]) {
  r = await run((x) => {
    const { d } = T; window.__game.respawn();
    const cz = -9 + 2.4 * Math.sin(x * 0.13);
    T.place(x, cz + 6, undefined, 0);
    if (x === -1) {
      for (let i = 0; i < 5; i++) { /* hop stone to stone */
        const tz = cz + 3.2 - i * 1.6, tx = x + (i % 2 ? 0.35 : -0.35);
        const yaw = Math.atan2(tx - T.st().x, -(tz - T.st().z)); d.setView(yaw, -0.1);
        d.input.pressed.add("jump");
        for (let k = 0; k < 80; k++) { const s = T.st(); if (Math.hypot(tx - s.x, tz - s.z) > 0.2) d.input.held.add("forward"); else d.input.held.delete("forward"); d.step(1); if (k > 20 && T.st().grounded) break; }
        d.input.held.clear(); d.step(10);
      }
      d.setView(0, -0.1); d.input.pressed.add("jump"); T.hold(["forward"], 50); d.step(30);
    } else T.hold(["forward"], 150);
    const s = T.st(); return { hp: s.hp, passed: s.z < cz - 3.5, z: s.z, cz };
  }, x);
  check(`cross lava safely: ${name}`, r.passed && r.hp === 100, `hp=${r.hp.toFixed(0)} z=${r.z.toFixed(1)}`);
}

r = await run(() => {
  const { d } = T; window.__game.respawn();
  T.place(-72, -4); d.step(120); const s = T.st();
  const swim = s.swimming, lost = 100 - s.hp;
  d.setView(Math.PI / 2, -0.1); T.hold(["forward"], 90); d.input.pressed.add("jump"); d.input.held.add("forward"); d.input.held.add("jump"); d.step(90); d.input.held.clear(); d.step(60);
  return { swim, lost, out: !T.st().swimming, x: T.st().x };
});
check("freezing water drains health while swimming", r.swim && r.lost > 4, `-${r.lost.toFixed(0)} hp in 2.5s`);
check("can climb out of the freezing pond", r.out, `x=${r.x.toFixed(1)}`);

r = await run(() => {
  const slide = (x, z) => { window.__game.respawn(); T.place(x, z, undefined, 0); T.hold(["forward"], 50); const a = T.st(); T.d.step(45); const b = T.st(); return Math.hypot(a.x - b.x, a.z - b.z); };
  return { ice: slide(-64, -1), grass: slide(0, 36) };
});
check("frozen lake is slippery", r.ice > r.grass * 2, `glide ice=${r.ice.toFixed(2)}m grass=${r.grass.toFixed(2)}m`);

r = await run(() => {
  const { d } = T; window.__game.respawn(); const out = {};
  const hero = d.heroRig();
  for (const [name, keys] of [["tread", []], ["forward", ["forward"]], ["back", ["back"]], ["left", ["left"]], ["right", ["right"]], ["diagonal", ["forward", "right"]], ["fast", ["forward", "sprint"]], ["dive", ["dive"]], ["surface", ["jump"]]]) {
    T.place(46, 38); d.step(60);
    if (name === "surface") T.hold(["dive"], 70);
    const a = T.st(); T.hold(keys, 45); const b = T.st();
    out[name] = { rx: +hero.body.rotation.x.toFixed(2), rz: +hero.body.rotation.z.toFixed(2), dx: +(b.x - a.x).toFixed(1), dz: +(b.z - a.z).toFixed(1), dy: +(b.y - a.y).toFixed(1), swim: b.swimming, stowed: hero.weapon.parent === hero.torso && hero.shield.parent === hero.torso };
  }
  T.place(0, 36); d.step(30);
  out.drawn = hero.weapon.parent === hero.arms[1].el && hero.shield.parent === hero.arms[0].el;
  return out;
});
const sw = ["tread", "forward", "back", "left", "right", "diagonal", "fast", "dive", "surface"];
check("sword and shield stowed on the back in every swim state", sw.every((k) => r[k].swim && r[k].stowed));
check("sword and shield return to hands on land", r.drawn);
check("swim directions move correctly (strafe without turning)", r.forward.dz < -0.5 && r.back.dz > 0.5 && r.left.dx < -0.5 && r.right.dx > 0.5 && r.diagonal.dx > 0.3 && r.diagonal.dz < -0.3 && r.dive.dy < -0.5 && r.surface.dy > 0.5 && -r.fast.dz > -r.forward.dz);
check("body tilts to match the direction", r.forward.rx < -0.5 && r.back.rx > 0.2 && r.left.rz > 0.2 && r.right.rz < -0.2 && r.dive.rx < -0.6, JSON.stringify(Object.fromEntries(sw.map((k) => [k, [r[k].rx, r[k].rz]]))));

r = await run(() => {
  const { d } = T; window.__game.respawn(); const hero = d.heroRig(); const out = [];
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    T.place(46, 38, undefined, yaw); d.step(60); T.hold(["forward"], 45);
    hero.body.updateMatrixWorld(true);
    const h = hero.head.getWorldPosition(hero.head.position.clone()), p = hero.hips.getWorldPosition(hero.hips.position.clone());
    const dx = h.x - p.x, dz = h.z - p.z, len = Math.hypot(dx, dz);
    out.push({ along: (dx * Math.sin(yaw) - dz * Math.cos(yaw)) / len, len });
  }
  return out;
});
check("swim lean points the head forward at every heading", r.every((v) => v.along > 0.95 && v.len > 0.4), r.map((v) => v.along.toFixed(2)).join(" "));

/* ---- dragon ---- */
r = await run(() => {
  const { d } = T; const k = d.drake; window.__game.respawn(); d.setPeaceful(false); d.enemies.forEach((e) => (e.state = "dead"));
  T.place(0, 42); const roost = k.state;
  const L = d.LAIR; T.place(L.x, L.z - 12); d.step(200); const engaged = k.engaged;
  const seen = new Set(); let lost = 0, hp = T.st().hp;
  for (let i = 0; i < 60 * 50; i++) { d.step(1); seen.add(k.state); const s = T.st(); if (s.hp < hp) lost += hp - s.hp; hp = s.hp; if (s.hp < 40) { window.__game.respawn(); d.enemies.forEach((e) => (e.state = "dead")); T.place(L.x, L.z - 12); hp = 100; } }
  return { roost, engaged, seen: [...seen], lost };
});
check("dragon roosts in the air while far, lands to fight", r.roost === "roost" && r.engaged);
check("dragon uses its attacks and damages the player", r.lost > 20 && ["fire", "lightning"].every((s) => r.seen.includes(s)), r.seen.join(",") + ` lost=${r.lost.toFixed(0)}`);

r = await run(() => {
  const { d } = T; const k = d.drake, L = d.LAIR;
  const breath = (wall) => {
    window.__game.respawn(); d.enemies.forEach((e) => (e.state = "dead")); T.place(L.x, L.z - 9, undefined, Math.PI);
    d.setPeaceful(true); d.step(200); d.setPeaceful(false); k.force("idle"); d.step(5);
    let c;
    if (wall) { const p = k.pos; const s = T.st(); c = d.phys.box((p.x + s.x) / 2, s.z + 1.6, 7, 0.3, 0, s.y - 2, s.y + 9); }
    const hp = T.st().hp; k.force("fire"); d.step(150); if (c) c.on = false;
    return hp - T.st().hp;
  };
  return { open: breath(false), walled: breath(true) };
});
check("fire breath hits in the open", r.open > 0, `-${r.open.toFixed(0)}`);
check("a wall blocks fire breath", r.walled === 0, `-${r.walled.toFixed(0)}`);

r = await run(() => {
  const { d } = T; const k = d.drake, L = d.LAIR;
  const storm = (dodge) => {
    window.__game.respawn(); d.enemies.forEach((e) => (e.state = "dead")); d.setPeaceful(true); T.place(L.x, L.z - 13, undefined, Math.PI / 2); d.step(200); d.setPeaceful(false);
    k.force("lightning"); const hp = T.st().hp;
    if (dodge) T.hold(["forward", "sprint"], 175); else d.step(175);
    return hp - T.st().hp;
  };
  return { still: storm(false), moving: storm(true) };
});
check("lightning hits a player who stands still", r.still > 0, `-${r.still.toFixed(0)}`);
check("lightning can be dodged by moving after the warning", r.moving < r.still, `-${r.moving.toFixed(0)} vs -${r.still.toFixed(0)}`);

r = await run(() => {
  const { d } = T; const k = d.drake, L = d.LAIR; window.__game.respawn(); d.setPeaceful(false); d.enemies.forEach((e) => (e.state = "dead"));
  T.place(L.x, L.z - 7, undefined, Math.PI); d.step(250);
  const hp0 = k.hp; let swings = 0;
  for (let i = 0; i < 14 && k.hp === hp0; i++) {
    k.force("idle"); const p = k.hitSpheres()[4].p; T.d.place(p.x, p.z - 1.6 + (i % 5) * 0.3, d.phys.groundAt(p.x, p.z - 1.6, 60, 0.5), Math.PI); d.setView(Math.PI, -0.1); d.step(2); d.input.pressed.add("attack"); d.step(45); swings++;
  }
  const sword = hp0 - k.hp;
  k.damage(9999); d.step(200); window.__game.save();
  const saved = JSON.parse(localStorage.getItem("aetherfall.save.v2"));
  return { sword, swings, dead: k.dead, saved: saved.dragon };
});
check("sword hurts the dragon", r.sword > 0, `-${r.sword} after ${r.swings} swings`);
check("dragon dies and the death is saved", r.dead && r.saved === true);
check("dragon body fades and is removed", await run(() => (T.d.step(420), !T.d.drake.rig.root.visible)));

/* ---- combat feedback ---- */
r = await run(() => {
  const { d } = T; d.setPeaceful(true); window.__game.newGame(); d.step(10);
  const count = () => { let n = 0; d.scene.traverse((o) => { if (o.isSprite && o.visible) n++; }); return n; };
  const e = d.enemies.find((q) => !q.boss); T.place(e.mover.x, e.mover.z + 1.3, undefined, 0);
  const hp = e.hp; let dur = 0; d.input.pressed.add("attack"); d.step(1); while (T.st().atk && dur < 100) { d.step(1); dur++; }
  return { hit: hp - e.hp, numbers: count(), dur: dur / 60 };
});
check("hit lowers enemy health and shows a damage number", r.hit === 20 && r.numbers >= 1);
check("swing is faster than the original 0.50 s", r.dur < 0.5, `${r.dur.toFixed(2)} s including hit-stop`);

/* ---- save tampering ---- */
for (const [name, raw] of [["garbage", "{{{"], ["huge", "x".repeat(200000)], ["wrong types", JSON.stringify({ v: 2, x: 1e99, y: "a", z: null })], ["hostile", JSON.stringify({ v: 2, x: 9999, y: 1, z: 1, hp: -5, seals: "<img src=x onerror=alert(1)>", chests: {}, places: [["x"]], seen: 5, checkpoint: {}, __proto__: { a: 1 } })]]) {
  await page.evaluate((raw) => { localStorage.setItem("aetherfall.save.v2", raw); localStorage.setItem("aetherfall.settings.v2", raw); }, raw);
  await page.reload();
  await page.waitForSelector(".screen.title", { timeout: 120000 });
  await page.evaluate(() => window.__game.debug.setHeadless(true));
  await page.keyboard.press("Enter");
  await page.waitForSelector(".menu");
  const cont = await page.locator('.menu .item:has-text("Continue")').count();
  let note = "no Continue offered", ok = true;
  if (cont) {
    await page.click('.menu .item:has-text("Continue")');
    await page.waitForFunction(() => window.__game.debug.state().mode === "play");
    const s = await page.evaluate(() => (window.__game.debug.step(60), window.__game.debug.state()));
    ok = Math.abs(s.x) <= 250 && s.hp >= 1 && s.hp <= 100 && Number.isFinite(s.y);
    note = `clamped to x=${s.x.toFixed(0)} hp=${s.hp.toFixed(0)}`;
  }
  check(`tampered storage (${name}) never crashes`, ok, note);
}
check("no page or shader errors", errors.length === 0, errors[0] ?? "");
console.log(`\n${pass}/${pass + fail} passed`);
await browser.close();

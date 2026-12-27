// Gameplay bots: rooms, floors, stairs, doors, islands, water, combat, death, save and Continue.
import { open, shot } from "./lib.mjs";
import { fileURLToPath } from "url";
const driver = fileURLToPath(new URL("./bot-driver.js", import.meta.url));
const only = process.argv[2] ?? "";
const results = [];
const t0 = Date.now();
const check = (area, name, pass, note = "") => {
  results.push({ area, name, pass: !!pass, note });
  console.log(`${pass ? "PASS" : "FAIL"} | ${area} | ${name}${note ? " | " + note : ""}`);
};

const { browser, page, errors } = await open({ width: 640, height: 360, quality: "low" });
async function prepare() {
  await page.addScriptTag({ path: driver });
}
async function startGame(label) {
  await page.keyboard.press("Enter");
  await page.waitForSelector(".menu");
  await page.evaluate(() => window.__game.debug.setHeadless(true));
  await page.click(`.menu .item:has-text("${label}")`);
  if (label === "New Game") await page.click(".selector .btn.primary");
  await page.waitForFunction(() => window.__game.debug.state().mode === "play");
}
await prepare();
await startGame("New Game");
console.log("loaded", (Date.now() - t0) / 1000);
const run = (fn, arg) => page.evaluate(fn, arg);
page.on("console", (m) => m.text().startsWith("@") && console.log(m.text()));

/* ------------------------------------------------ castles ------------------------------------------------ */
// [local x, local z, expected floor height (local), label] — 'E' presses interact and waits
const gate = [[0, 19.6, 0, "gate front"], ["E", "gate"], [0, 13, 0, "courtyard"]];
const keep = [
  [0, 4.8, 0, "keep door front"], ["E", "keep door"], [0, 0.6, 0, "great hall"],
  [2.5, -0.5, 0, "hall"], [2.5, -4.6, 0, "hall north"], [0, -4.6, 0, "treasury door"], [0, -7, 0, "treasury"],
  [0, -10.6, 0, "back door (out)"], [0, -7, 0, "back door (in)"], [1.8, -6.5, 0, "treasury"], [5.2, -6.1, 0, "east chest"], ["E", "chest"],
  [2.0, -6.2, 0, "treasury"], [-5.2, -6.1, 0, "west chest"], ["E", "chest"],
  [-2, -6.2, 0, "treasury"], [0, -6.2, 0, "treasury door"], [0, -4.6, 0, "hall"], [-2.5, -4.6, 0, "hall west"], [-4.8, -3, 0, "hall west"], [-4.8, 1.3, 0, "stair 1 foot"], [-6.9, 1.3, 0, "stair 1 foot"],
  [-6.9, -7, 5.2, "UP stair 1 to floor 1"],
  [-4.2, -6.2, 5.2, "F1 west room"], [-2, -4.9, 5.2, "F1 partition door"], [1.5, -4.6, 5.2, "F1 east room"], [4.8, -4.4, 5.2, "F1 east"],
  [4.8, -0.2, 5.2, "F1 chest"], ["E", "chest"], [1.6, 0.9, 5.2, "F1 south"], [0.8, 1.2, 5.2, "F1 balcony door"], [0.8, 4.6, 5.2, "F1 balcony"], [-3, 4.6, 5.2, "F1 balcony west"], [0.8, 4.6, 5.2, "balcony"], [0.8, 1.0, 5.2, "back inside"],
  [2.5, -4.6, 5.2, "F1 east"], [5, -6.8, 5.2, "stair 2 foot"], [6.9, -6.8, 5.2, "stair 2 foot"],
  [6.9, 1.3, 10.4, "UP stair 2 to floor 2"],
  [4.8, 1.0, 10.4, "F2"], [0, 0.6, 10.4, "F2 south"], [0, 4.2, 10.4, "F2 balcony"], [0, 0.6, 10.4, "back inside"],
  [0, -1.8, 10.4, "F2 library door"], [0, -3.9, 10.4, "F2 library"], [-3.5, -5, 10.4, "library west"], [0, -3.9, 10.4, "library"], [0, -1.8, 10.4, "library door"],
  [-5.2, -0.6, 10.4, "F2 west"], [-5.2, 1.3, 10.4, "stair 3 foot"], [-6.9, 1.3, 10.4, "stair 3 foot"],
  [-6.9, -7, 15.6, "UP stair 3 to roof"],
  [-3, -6.5, 15.6, "roof"], [5, -6.5, 15.6, "roof east"], [5, 0, 15.6, "roof south"], [-3, -1, 15.6, "roof west"], [-4.8, -6.8, 15.6, "roof"],
  [-6.9, -7, 15.6, "stair 3 head"], [-6.9, 1.3, 10.4, "DOWN stair 3"],
  [-5.2, 0.6, 10.4, "F2"], [0, 0.6, 10.4, "F2"], [4.8, 1.3, 10.4, "F2"], [6.9, 1.3, 10.4, "stair 2 head"], [6.9, -7, 5.2, "DOWN stair 2"],
  [4.8, -4.5, 5.2, "F1"], [1.5, -4.6, 5.2, "F1"], [-2, -4.9, 5.2, "F1 door"], [-4.5, -6.8, 5.2, "F1 west"], [-6.9, -7, 5.2, "stair 1 head"],
  [-6.9, 1.3, 0, "DOWN stair 1"], [-4.8, 1.3, 0, "hall"], [0, 0.6, 0, "hall"], [0, 5.2, 0, "out of keep door"],
];
const walls = [
  [0, 11, 0, "courtyard"], [-13.9, 11.6, 0, "west wall stair foot"], [-13.9, 0.6, 6, "UP west wall stair"], [-15.7, 0.6, 6, "west wall walk"],
  [-15.7, 10.3, 6, "wall walk"], [-13, 12.6, 6, "NW deck"], [-12.4, 15.6, 6, "front wall"], [-8.6, 15.6, 6, "front wall"], [-6.8, 13, 6, "gate gallery"], [6.8, 13, 6, "gate gallery"], [8.6, 15.6, 6, "front wall"], [12.4, 15.6, 6, "front wall"], [13, 12.6, 6, "NE deck"], [15.7, 10.3, 6, "east wall walk"],
  [15.7, -7, 6, "east wall north"], [13, -10.4, 6, "back deck"], [11, -12.7, 6, "back wall"], [-11, -12.7, 6, "back wall"], [-13, -10.4, 6, "back deck"], [-15.7, -7, 6, "west wall"], [-15.7, 0.6, 6, "west wall"],
  [15.7, -7, 6, "skip"],
];
async function route(name, origin, pts) {
  const out = await run(({ origin, pts }) => {
    const { bot } = window;
    const bad = [];
    let n = 0, doors = 0, chests = 0;
    for (const p of pts) {
      if (p[0] === "E" && p[1] !== "chest") {
        // doors open by themselves: stand near and wait, press nothing
        bot.step(80);
        const s = bot.st();
        const open = window.__game.debug.land.castles.some((c) => c.doors.some((d) => d.open > 0.95 && Math.hypot(s.x - d.cx, s.z - d.cz) < 6 && Math.abs(s.y - d.cy) < 3.5));
        if (!open) bad.push(`${p[1]} did not open by itself at ${JSON.stringify(s, ["x", "y", "z"])}`);
        else doors++;
        continue;
      }
      if (p[0] === "E") {
        const before = window.__game.debug.land.castles.flatMap((c) => c.chests.filter((q) => q.opened)).length;
        bot.tap("KeyE");
        bot.step(p[1] === "chest" ? 20 : 80);
        const after = window.__game.debug.land.castles.flatMap((c) => c.chests.filter((q) => q.opened)).length;
        if (after !== before + 1) bad.push(`interact ${p[1]} did nothing at ${JSON.stringify(bot.st(), ["x", "y", "z"])}`);
        else p[1] === "chest" ? chests++ : doors++;
        continue;
      }
      const [lx, lz, ly, label] = p;
      const x = origin.x + lx * origin.s, z = origin.z + lz * origin.s, y = origin.y + ly * origin.s;
      const ok = bot.walk(x, z, { tol: 0.5 });
      const s = bot.st();
      n++;
      if (!ok || Math.abs(s.y - y) > 0.45) {
        bad.push(`${label}: wanted (${lx},${ly},${lz}) got (${((s.x - origin.x) / origin.s).toFixed(1)},${((s.y - origin.y) / origin.s).toFixed(1)},${((s.z - origin.z) / origin.s).toFixed(1)})`);
        break;
      }
    }
    return { bad, n, doors, chests };
  }, { origin, pts });
  check("Castle", name, out.bad.length === 0, out.bad[0] ?? `${out.n} waypoints, ${out.doors} doors, ${out.chests} chests`);
  return out.bad.length === 0;
}
const origins = await run(() => window.__game.debug.land.castles.map((c) => c.origin));
const names = ["Highcrest", "Frosthold", "Infernum", "Paradise", "Skyreach keep", "Cloudkeep"];
const gateSpot = (o) => [o.x, o.z + 19.6];

if (!only || only === "castles") {
  await run(() => window.__game.debug.setPeaceful(true));
  for (let i = 0; i < 4; i++) {
    const [gx, gz] = gateSpot(origins[i]);
    const got = await run(([x, z]) => window.bot.travel(x, z + 1.5), [gx, gz]);
    check("Travel", `walk overland to ${names[i]}`, got);
    if (!got) continue;
    await route(`${names[i]}: gate`, origins[i], gate);
    if (await route(`${names[i]}: keep, every floor/room, stairs up and down`, origins[i], keep)) await route(`${names[i]}: wall stairs, wall walk, gallery`, origins[i], walls.slice(0, -1));
    // walk down and leave through the gate
    await route(`${names[i]}: leave`, origins[i], [[-13.9, 0.6, 6, "stair head"], [-13.9, 11.6, 0, "DOWN west wall stair"], [-11, 10, 0, "past deck post"], [0, 13, 0, "courtyard"], [0, 20, 0, "out of gate"]]);
  }
  // east wall staircase on one castle, up and down
  await run(([x, z]) => window.bot.travel(x, z), gateSpot(origins[0]));
  await route("Highcrest: east wall stair up and down", origins[0], [[0, 13, 0, "courtyard"], [13.9, 11.6, 0, "foot"], [13.9, 0.6, 6, "UP east wall stair"], [13.9, 11.6, 0, "DOWN east wall stair"], [0, 13, 0, "courtyard"], [0, 20, 0, "out"]]);
}

/* ------------------------------------------- isles: pads, leap, portal ------------------------------------------- */
if (!only || only === "isles") {
  await run(() => window.__game.debug.setPeaceful(true));
  const ride = async (label, padIndex, wantY) => {
    const r = await run((i) => {
      const p = window.__game.debug.land.pads[i], { bot } = window;
      bot.step(90);
      const s = bot.st();
      const reached = Math.hypot(p.x - s.x, p.z - s.z) < 12 && s.y > 3 ? bot.walk(p.x, p.z, { tol: 0.8 }) : bot.travel(p.x, p.z);
      bot.step(220);
      return { reached, s: bot.st() };
    }, padIndex);
    check("Isles", label, Math.abs(r.s.y - wantY) < 1.2 && r.s.grounded, `y=${r.s.y.toFixed(1)}`);
    return Math.abs(r.s.y - wantY) < 1.2;
  };
  await ride("launch pad: ground → first stepping isle", 0, 9.5);
  await ride("launch pad: first → second stepping isle", 1, 13.5);
  if (await ride("launch pad: second isle → Cloudkeep", 2, 18)) {
    await route("Cloudkeep: every floor and room", origins[5], keep.filter((p) => !(p[0] === 0 && p[1] === -10.6)));
    const rest = await run(() => {
      const { bot } = window;
      bot.walk(-44, -18.5, { tol: 1.2 });
      bot.tap("KeyE");
      return JSON.parse(localStorage.getItem("aetherfall.save.v2")).checkpoint;
    });
    check("Interact", "rest at campfire sets checkpoint and saves", rest[1] > 17, `checkpoint y=${rest[1].toFixed(1)}`);
    await page.click('button:has-text("Carry on")');
    await page.waitForFunction(() => window.__game.debug.state().mode === "play");
    // step off the isle: fall from height and survive or respawn safely
    const fall = await run(() => {
      const { bot } = window;
      bot.walk(-52.5, -24, { tol: 0.6, max: 900 });
      bot.step(240);
      return bot.st();
    });
    check("Physics", "fall from a high isle lands on the terrain (no fall-through)", fall.y < 17 && fall.y > -1 && (fall.grounded || fall.dead), `y=${fall.y.toFixed(1)} hp=${fall.hp.toFixed(0)}`);
    if (fall.dead) await run(() => window.__game.respawn());
  }
  await run(() => { window.__game.newGame(); window.__game.debug.step(30); });
  const portal = await run(() => {
    const { bot } = window;
    const ok = bot.travel(31, -10);
    bot.walk(31, -14, { tol: 0.3, max: 300 });
    bot.step(60);
    return { ok, s: bot.st() };
  });
  const onSky = portal.s.y > 17 && Math.hypot(portal.s.x - 31, portal.s.z + 26) < 13;
  check("Isles", "walk through the ring to Skyreach", onSky, `y=${portal.s.y.toFixed(1)}`);
  if (onSky) {
    await route("Skyreach keep: every floor and room", origins[4], keep.filter((p) => !(p[0] === 0 && p[1] === -10.6)));
    const back = await run(() => {
      const { bot } = window;
      bot.walk(36.5, -19, { tol: 0.8 });
      bot.walk(36.5, -17, { tol: 0.3, max: 300 });
      bot.step(60);
      return bot.st();
    });
    check("Isles", "return ring back to the ground", back.y < 9, `y=${back.y.toFixed(1)}`);
  }
  await run(() => { window.__game.newGame(); window.__game.debug.step(30); });
  await ride("launch pad: ground → Eastwatch isle", 4, 21);
  // trample double leap: from the first stepping isle up to the second
  const leap = await run(() => {
    const { bot } = window;
    window.__game.debug.place(8, 30, 0); // staging point on open ground for the leap measurement
    bot.step(30);
    const y0 = bot.st().y;
    let top = y0;
    bot.tap("KeyF");
    for (let i = 0; i < 30; i++) { bot.step(1); top = Math.max(top, bot.st().y); }
    bot.tap("KeyF");
    for (let i = 0; i < 200; i++) { bot.step(1); top = Math.max(top, bot.st().y); }
    return { rise: top - y0, s: bot.st() };
  });
  check("Leap", "double trample leap rises high enough for the isles and lands", leap.rise > 15 && leap.s.grounded, `rise=${leap.rise.toFixed(1)}m, stamina=${leap.s.stamina.toFixed(0)}`);
}

/* ------------------------------------------------ water ------------------------------------------------ */
if (!only || only === "water") {
  await run(() => { window.__game.debug.setPeaceful(true); window.__game.respawn(); });
  const w = await run(() => {
    const { bot } = window, out = {};
    out.dockReached = bot.travel(27, 38);
    out.alongDock = bot.walk(35.5, 38, { tol: 0.5 });
    out.onDock = bot.st().y;
    bot.walk(42, 38, { tol: 0.6, max: 400 });
    bot.step(180);
    out.swim = bot.st();
    bot.key("KeyC", true); bot.step(150); out.dive = bot.st(); bot.key("KeyC", false);
    bot.step(240); out.float = bot.st();
    // back to the dock end and climb out
    bot.walk(37.4, 38, { tol: 0.6, max: 700 });
    for (let k = 0; k < 4 && bot.st().swimming; k++) { bot.faceTo(30, 38); bot.key("KeyW", true); bot.tap("Space"); bot.step(60); bot.key("KeyW", false); }
    bot.step(60); out.climbed = bot.st();
    bot.walk(33, 38, { tol: 0.6 });
    // dive in again and wade out at the far shore
    bot.walk(41, 38, { tol: 0.6, max: 600 }); bot.step(90); out.again = bot.st().swimming;
    out.waded = bot.walk(46, 16, { tol: 1.2, max: 1500 }); out.shore = bot.st();
    return out;
  });
  check("Water", "walk to the dock and along it", w.dockReached && w.alongDock);
  check("Water", "enter water and swim/float", w.swim.swimming, `feet y=${w.swim.y.toFixed(2)}`);
  check("Water", "dive to near the bed", w.dive.y < w.float.y - 1.2 && w.dive.swimming, `dived to ${w.dive.y.toFixed(2)}, floats at ${w.float.y.toFixed(2)}`);
  check("Water", "surface again when released", w.float.swimming && w.float.y > w.dive.y + 1.2);
  check("Water", "climb out onto the dock", !w.climbed.swimming && w.climbed.grounded && w.climbed.y > w.swim.y + 1, `y=${w.climbed.y.toFixed(2)}`);
  check("Water", "swim again and wade out at a shore", w.again && w.waded && !w.shore.swimming);
}

/* ------------------------------------------- combat, death, stamina ------------------------------------------- */
if (!only || only === "combat") {
  await run(() => { window.__game.newGame(); window.__game.debug.setPeaceful(true); });
  const c = await run(() => {
    const { bot } = window, D = window.__game.debug, out = {};
    const count = (pressAt, total) => {
      const seq = []; let prev = "";
      for (let i = 0; i < total; i++) {
        if (pressAt.includes(i)) D.input.pressed.add("attack");
        D.step(1);
        const s = D.state(), k = s.atk ? "c" + s.combo : "";
        if (k && k !== prev) seq.push(s.combo);
        prev = k;
      }
      return seq;
    };
    bot.step(30);
    out.one = count([0], 200);
    out.three = count([0, 12, 45], 260);
    out.spam = count(Array.from({ length: 6 }, (_, i) => i * 6), 300);
    // stamina: sprint until empty, then it stops; refills after a rest
    D.place(0, 30, 0);
    bot.key("ShiftLeft", true); bot.key("KeyS", true); bot.step(30); out.sprinting = bot.st().stamina;
    let min = 100;
    for (let i = 0; i < 12; i++) { bot.key("KeyS", i % 2 === 0); bot.key("KeyW", i % 2 === 1); bot.step(45); min = Math.min(min, bot.st().stamina); }
    out.min = min; bot.releaseAll(); bot.step(240); out.refilled = bot.st().stamina;
    return out;
  });
  console.log("swings", JSON.stringify(c));
  Object.assign(c, await run(() => {
    const { bot } = window, D = window.__game.debug, out = {};
    // fight a soldier with enemies active
    D.setPeaceful(false);
    const e = D.enemies.find((q) => !q.boss && q.state !== "dead");
    console.log("@travel to soldier", e.home[0], e.home[1]);
    bot.travel(e.home[0], e.home[1] + 3.5);
    console.log("@fight");
    let presses = 0, maxPerSwing = 0, last = e.hp;
    for (let i = 0; i < 900 && e.state !== "dead" && !bot.st().dead; i++) {
      const d = Math.hypot(e.mover.x - bot.st().x, e.mover.z - bot.st().z);
      bot.faceTo(e.mover.x, e.mover.z);
      bot.key("KeyW", d > 2);
      if (d < 2.4 && i % 12 === 0) { D.input.pressed.add("attack"); presses++; }
      D.step(3);
      maxPerSwing = Math.max(maxPerSwing, last - e.hp); last = e.hp;
    }
    console.log("@fought");
    bot.releaseAll();
    out.killed = e.state === "dead"; out.presses = presses; out.maxPerSwing = maxPerSwing;
    const at = [e.mover.x, e.mover.z];
    bot.step(360); out.deadStill = e.state === "dead" && Math.hypot(e.mover.x - at[0], e.mover.z - at[1]) < 1; out.removed = e.vis <= 0;
    // Power Blast and cooldown
    bot.tap("KeyQ"); out.cd = bot.st().blastCd; bot.step(60); bot.tap("KeyQ"); out.cd2 = bot.st().blastCd; bot.step(360); bot.tap("KeyQ"); out.cd3 = bot.st().blastCd;
    bot.step(120);
    return out;
  }));
  check("Combat", "one press = one swing", c.one.length === 1, JSON.stringify(c.one));
  check("Combat", "three presses chain a 3-hit combo and stop", JSON.stringify(c.three) === "[0,1,2]", JSON.stringify(c.three));
  check("Combat", "mashing never loops endlessly", c.spam.length <= 4, JSON.stringify(c.spam));
  check("Combat", "stamina drains when sprinting and refills", c.sprinting < 95 && c.min < 5 && c.refilled > 95, `min=${c.min.toFixed(0)} refilled=${c.refilled.toFixed(0)}`);
  check("Combat", "enemy dies from sword hits, damage once per swing", c.killed && c.maxPerSwing <= 34, `presses=${c.presses} maxStepDamage=${c.maxPerSwing}`);
  check("Combat", "dead enemy stays still and is removed", c.deadStill && c.removed);
  check("Combat", "Power Blast cooldown blocks recast then allows it", c.cd > 5.5 && c.cd2 < 5.5 && c.cd3 > 5.5);

  // death by a sentinel, game over screen, Respawn button
  await run(() => { window.__game.newGame(); window.__game.debug.setPeaceful(false); });
  const died = await run(() => {
    const { bot } = window, D = window.__game.debug;
    const o = D.land.castles[0].origin;
    bot.travel(o.x, o.z + 19.6); bot.tap("KeyE"); bot.step(90);
    bot.walk(o.x, o.z + 11, { max: 900 });
    for (let i = 0; i < 400 && !bot.st().dead; i++) bot.step(20);
    bot.step(150);
    return bot.st();
  });
  check("Death", "sentinel can kill the player", died.dead, `hp=${died.hp}`);
  if (died.dead) {
    await page.click('button:has-text("Respawn")');
    await page.waitForFunction(() => !window.__game.debug.state().dead);
    const s = await run(() => window.__game.debug.state());
    check("Death", "Respawn restores health and states", s.hp === 100 && s.stamina === 100 && !s.atk, `at (${s.x.toFixed(0)},${s.z.toFixed(0)})`);
  }
  // block reduces damage
  const blk = await run(() => {
    const { bot } = window, D = window.__game.debug;
    D.setPeaceful(true); bot.step(60);
    const face = D.state().face; void face;
    D.hurt(20); const plain = 100 - D.state().hp;
    bot.step(90);
    const before = D.state().hp, s0 = D.state();
    // turn so the blow (from +x) lands on the shield
    D.input.turn = Math.PI / 2 - s0.yaw; bot.step(2);
    D.input.held.add("block"); bot.step(30); D.hurt(20); const out = { plain, blocked: before - D.state().hp, stamina: D.state().stamina };
    D.input.held.delete("block");
    return out;
  });
  check("Combat", "block cuts damage and costs stamina", blk.blocked < blk.plain / 3 && blk.stamina < 90, `plain=${blk.plain} blocked=${blk.blocked.toFixed(1)}`);
}

/* ------------------------------------------- frame rate & signs ------------------------------------------- */
if (!only || only === "fps") {
  await run(() => window.__game.debug.setPeaceful(true));
  const r = await run(() => {
    const D = window.__game.debug;
    const walk = (fps) => {
      window.__game.newGame();
      D.step(30);
      D.input.held.add("forward");
      D.advance(Math.round(2 * fps), 1 / fps);
      D.input.held.delete("forward");
      return D.state().z;
    };
    return [30, 60, 90, 120].map(walk);
  });
  check("Physics", "same distance walked at 30, 60, 90 and 120 FPS", Math.max(...r) - Math.min(...r) < 0.16, r.map((v) => (42 - v).toFixed(2)).join(" / ") + " m");
  const sign = await run(() => {
    const { bot } = window;
    window.__game.newGame();
    bot.step(30);
    bot.travel(5, 39.6);
    bot.tap("KeyE");
    bot.step(10);
    return new Promise((res) => setTimeout(() => res(document.querySelector(".signtext")?.textContent ?? ""), 600));
  });
  check("Interact", "read a sign", sign.includes("five keeps"), sign.slice(0, 40));
}

/* ------------------------------------------------ save & continue ------------------------------------------------ */
if (!only || only === "save") {
  await run(() => { window.__game.newGame(); window.__game.debug.setPeaceful(true); });
  const before = await run(() => {
    const { bot } = window, D = window.__game.debug, o = D.land.castles[0].origin;
    bot.travel(o.x, o.z + 19.6); bot.tap("KeyE"); bot.step(90); bot.walk(o.x, o.z + 13); bot.walk(o.x, o.z + 5); bot.tap("KeyE"); bot.step(90);
    bot.walk(o.x + 2.5, o.z); bot.walk(o.x + 2.5, o.z - 4.6); bot.walk(o.x, o.z - 4.6); bot.walk(o.x, o.z - 6.2); bot.walk(o.x + 2, o.z - 6.2); bot.walk(o.x + 5.2, o.z - 6.1); bot.tap("KeyE"); bot.step(20);
    D.hurt(15);
    window.__game.save();
    return { s: D.state(), chests: JSON.parse(localStorage.getItem("aetherfall.save.v2")).chests };
  });
  await page.reload();
  await page.waitForSelector(".screen.title");
  await prepare();
  await startGame("Continue");
  const after = await run(() => ({ s: window.__game.debug.state(), open: window.__game.debug.land.castles.flatMap((c) => c.chests).filter((c) => c.opened).length }));
  const d = Math.hypot(after.s.x - before.s.x, after.s.z - before.s.z, after.s.y - before.s.y);
  check("Save", "Continue restores position, health and opened chest after reload", d < 0.6 && Math.abs(after.s.hp - before.s.hp) < 1 && after.open === 1 && before.chests.length === 1, `drift=${d.toFixed(2)}m hp=${after.s.hp.toFixed(0)}/${before.s.hp.toFixed(0)} chests=${after.open}/${JSON.stringify(before.chests)} at=${JSON.stringify([before.s.x, before.s.y, before.s.z].map(Math.round))}`);
}

check("General", "no page or shader errors", errors.length === 0, errors.slice(0, 2).join(" / "));
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} passed`);
await browser.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);

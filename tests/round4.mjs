// Stage 2-4 and 6 gameplay checks, driven with real key events (no drawing, so it is quick).
// usage: node tests/round4.mjs [name,name]
import { open } from "./lib.mjs";
import { fileURLToPath } from "url";
const { browser, page, errors } = await open({ width: 320, height: 180 });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(1000);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
page.on("console", (m) => m.text().startsWith("R ") && console.log(m.text()));
await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
await page.evaluate((only) => {
  const d = window.__game.debug, b = window.bot;
  const ok = (name, pass, info = "") => console.log(`R ${pass ? "PASS" : "FAIL"} ${name} ${info}`);
  const st = () => d.state();
  const run = (name, fn) => { if (only && !only.split(",").includes(name)) return; try { b.releaseAll(); d.setPeaceful(true); d.heal(); fn(); } catch (e) { ok(name, false, e.message); } };
  const put = (x, z, hint = 30, yaw = 0) => { d.place(x, z, d.phys.groundAt(x, z, hint, 0.4), yaw); b.step(10); };
  const climb = (label, ox, oy, oz, s) => {
    const W = (x, z) => [ox + x * s, oz + z * s], LH = 5.2 * s, reached = [];
    const go = (x, z) => b.walk(...W(x, z), { tol: 0.35, max: 900 });
    d.place(...W(0, 7), oy + 0.05, 0); b.step(30);
    go(0, 1.6); const inside = Math.abs(st().z - (oz + 1.6 * s)) < 0.6;
    go(0, -0.3); go(-5, -0.85); go(-6.9, 1.2); go(-6.9, -6.9); reached.push(st().y - oy);
    go(-4.5, -4.9); go(-1.4, -4.9); go(1.4, -4.9); go(4.8, -4.4); go(6.9, -6.6); go(6.9, 1.5); reached.push(st().y - oy);
    go(-6.9, 1.2); go(-6.9, -6.9); reached.push(st().y - oy);
    ok(`${label} door opens and lets you in`, inside, `z=${st().z.toFixed(1)}`);
    ok(`${label} stairs to floor 1, 2, roof`, reached.every((h, i) => Math.abs(h - LH * (i + 1)) < 0.35), reached.map((h) => h.toFixed(1)).join(" ") + ` of ${LH.toFixed(1)} each`);
  };
  run("castle", () => climb("Highcrest", 0, d.land.castles[0].origin.y, -20, 1));
  run("keep", () => climb("Cloudfall Keep", 48, 36.03, 35, 0.63));
  run("pad", () => {
    put(22, 46.5); b.walk(25, 45.5, { tol: 0.3, max: 400 }); b.step(260);
    const s = st();
    ok("trampoline reaches the waterfall isle", s.y > 35.5 && s.grounded, `x=${s.x.toFixed(1)} y=${s.y.toFixed(1)} z=${s.z.toFixed(1)} area=${s.area}`);
    const walked = b.walk(48, 40, { tol: 0.8, max: 700, jumpOnStuck: true });
    ok("walk from the landing to the keep door", walked && st().y > 35.5, `y=${st().y.toFixed(1)}`);
  });
  const rz = (x) => -9 + 2.4 * Math.sin(x * 0.13) - 22 * ((t) => t * t * (3 - 2 * t))(Math.max(0, Math.min(1, (x - 100) / 50)));
  run("lava", () => {
    const hits = [52, 66, 92, 112, 140, 154].map((x) => { d.heal(); d.place(x, rz(x), 12, 0); b.step(90); return Math.round(100 - st().hp); });
    ok("lava damages along the whole river", hits.every((h) => h > 5), hits.join(" "));
  });
  run("bridges", () => {
    for (const bx of [56, 74, 124]) {
      d.heal(); const cz = rz(bx);
      put(bx, cz - 8, 14);
      const a = b.walk(bx, cz - 4.5, { tol: 0.6, max: 600, jumpOnStuck: true }), c = b.walk(bx, cz + 4.8, { tol: 0.6, max: 600 });
      ok(`bridge x=${bx} crosses without burning`, a && c && st().hp >= 99, `hp=${st().hp.toFixed(0)} z=${st().z.toFixed(1)} want ${(cz + 4.8).toFixed(1)}`);
    }
    const bed = (x) => d.phys.groundAt(x, rz(x), 2.2, 0.01);
    let low = 99; for (let x = 47; x < 155; x += 1) if (![56, 74, 88, 124].some((v) => Math.abs(x - v) < 4)) low = Math.min(low, bed(x) - bed(x + 1));
    ok("river bed never climbs", low > -0.12, `worst step ${low.toFixed(2)}`);
  });
  const fight = (x, z, hint, seconds) => {
    d.drake.reset(); d.heal(); put(x, z, hint); d.setPeaceful(false); d.drake.damage(1);
    const seen = new Set(); let lost = 0, prev = st().hp;
    for (let i = 0; i < seconds * 10; i++) { b.step(6); seen.add(d.drake.state); const h = st().hp; if (h < prev) lost += prev - h; prev = h; if (h < 40) { d.heal(); prev = st().hp; } }
    d.setPeaceful(true);
    return { lost: Math.round(lost), seen: [...seen].join(",") };
  };
  run("dragonOpen", () => { const r = fight(24, 70, 20, 45); ok("dragon attacks a player in the open", r.lost > 0, `lost=${r.lost} states=${r.seen}`); });
  run("dragonCover", () => {
    const r = fight(48, 34, 37.5, 45);
    ok("no dragon damage inside Cloudfall Keep", r.lost === 0 && d.sheltered(), `lost=${r.lost} states=${r.seen}`);
  });
  const foe = (ex, ez, hy) => {
    const e = d.enemies[6]; e.hp = e.max = 400; e.state = "idle"; e.home = [ex, ez]; e.homeY = hy;
    e.mover.place(ex, d.phys.groundAt(ex, ez, hy + 0.5, 0.3), ez); return e;
  };
  const swing = () => { b.key("Mouse0", true); b.step(1); b.key("Mouse0", false); d.input.pressed.add("attack"); b.step(45); };
  run("combat", () => {
    put(10, 32);
    const e = foe(10, 30.7, d.state().y + 1); b.step(2);
    const h0 = e.hp; swing();
    ok("one swing damages once (minus idle regen)", h0 - e.hp > 17 && h0 - e.hp <= 20, `damage=${h0 - e.hp}`);
    b.step(60); foe(10, 30.7, st().y + 1); const h1 = e.hp;
    for (let i = 0; i < 3; i++) { d.input.pressed.add("attack"); b.step(16); } b.step(80);
    ok("buffered 3-hit combo (minus idle regen)", h1 - e.hp > 62 && h1 - e.hp <= 74, `damage=${h1 - e.hp}`);
    const y = d.land.castles[0].origin.y;
    d.place(-3, -24.75, y, 0); b.step(20);
    const w = foe(-3, -26.2, y + 0.3); b.step(2); const h2 = w.hp;
    swing(); b.step(20); swing();
    ok("no hits through a wall", w.hp === h2, `damage=${h2 - w.hp} gap=${Math.hypot(st().x - w.mover.x, st().z - w.mover.z).toFixed(2)}`);
  });
  run("rig", () => {
    const count = (o) => { let s = 0, m = 0, bones = 0; o.traverse((c) => { if (c.isSkinnedMesh) { s++; bones = c.skeleton.bones.length; } else if (c.isMesh) m++; }); return `skinned=${s} static=${m} bones=${bones}`; };
    const h = count(d.heroRig().body), e = count(d.enemies[0].rig.body);
    ok("hero and enemies are skeletal", /skinned=[1-9]/.test(h) && /skinned=[1-9]/.test(e), `hero ${h}; enemy ${e}`);
  });
}, process.argv[2] || "");
await page.waitForTimeout(500);
console.log("errors", [...new Set(errors)].slice(0, 4));
await browser.close();

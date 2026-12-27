// Gameplay checks for round 3, driven with real key events. No drawing, so it is quick.
import { open } from "./lib.mjs";
import { fileURLToPath } from "url";
const { browser, page, errors } = await open({ width: 480, height: 270 });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(1500);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game");
await page.waitForTimeout(6000);
await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.waitForTimeout(3000);
page.on("console", (m) => m.text().startsWith("R ") && console.log(m.text()));
await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
await page.evaluate((only) => {
  const d = window.__game.debug, b = window.bot, out = [];
  const ok = (name, pass, info = "") => console.log(`R ${pass ? "PASS" : "FAIL"} ${name} ${info}`);
  d.setPeaceful(true);
  const gz = (x) => 72 + 3 * Math.sin(x * 0.07);
  const st = () => d.state();
  const run = (fn, name) => { if (only && !only.split(",").includes(name)) return; console.log("R start " + name); try { b.releaseAll(); fn(); } catch (e) { ok(name, false, e.message); } };
  run(() => {
    d.place(92, gz(92) - 11, d.phys.groundAt(92, gz(92) - 11, 40, 0.4)); b.step(30);
    let low = 99;
    for (let i = 0; i < 8; i++) { b.walk(92, gz(92) - 11 + (i + 1) * 2.8, { tol: 0.6, max: 600 }); low = Math.min(low, st().y); }
    const s = st();
    ok("rope bridge crossing", s.z > gz(92) + 9 && low > 3, `z=${s.z.toFixed(1)} lowest=${low.toFixed(1)}`);
  }, "bridge");
  run(() => {
    d.place(62, gz(62), d.phys.groundAt(62, gz(62), 40, 0.4)); b.step(20);
    const down = b.walk(92, gz(92), { max: 2400 }), low = st().y;
    const up = b.walk(60, gz(60), { max: 2400, jumpOnStuck: true });
    ok("gorge walk in and out", down && up && low < 0, `down=${down} up=${up} floor=${low.toFixed(1)}`);
  }, "gorge");
  run(() => {
    const open = (d.place(20, 30, d.phys.groundAt(20, 30, 40, 0.4)), d.sheltered());
    d.place(0, -16, d.phys.groundAt(0, -16, 8, 0.4)); const castle = d.sheltered();
    ok("dragon shelter rule", !open && castle, `open=${open} castle=${castle}`);
  }, "shelter");
  run(() => {
    const before = d.boulders.broken;
    d.place(11, 31, d.phys.groundAt(11, 31, 30, 0.4), 0); d.setView(0, -0.1); b.step(10);
    const g = (z) => d.phys.groundAt(11, z, 30, 0.1).toFixed(2);
    b.tap("KeyQ"); b.step(100);
    ok("Power Blast shatters boulder", d.boulders.broken > before, `${before}->${d.boulders.broken} ground=${g(31)} rockTop=${g(26)}`);
  }, "boulder");
  run(() => {
    const S = d.ships, i = 10, boat = S.ships[i];
    d.place(boat.x, boat.z, -0.5); b.step(5);
    b.tap("KeyE"); b.step(10);
    ok("board beached boat (E)", S.driven === i, `driven=${S.driven}`);
    const x0 = boat.x, z0 = boat.z, y0 = boat.yaw;
    b.key("KeyW", true); b.step(240); b.key("KeyW", false);
    const moved = Math.hypot(boat.x - x0, boat.z - z0);
    ok("sail forward (W)", moved > 8, `moved=${moved.toFixed(1)}`);
    ok("hero rides deck", Math.hypot(st().x - boat.x, st().z - boat.z) < 3 && !st().swimming);
    b.key("KeyD", true); b.step(60); b.key("KeyD", false);
    ok("steer (D)", Math.abs(boat.yaw - y0) > 0.4);
    b.key("KeyW", true); b.step(2400); b.key("KeyW", false);
    ok("sea current limits sailing", Math.hypot(boat.x, boat.z) < 330, `r=${Math.hypot(boat.x, boat.z).toFixed(0)}`);
    const k = d.krakens[0], h = k.beast.pos;
    const l = Math.hypot(h.x, h.z);
    boat.x = h.x * (1 + 26 / l); boat.z = h.z * (1 + 26 / l); boat.speed = 0;
    const aim = () => { const s = st(); d.input.turn = Math.atan2(h.x - boat.x, -(h.z - boat.z)) - s.yaw; };
    b.step(20); aim(); b.step(3);
    let hp = k.beast.hp;
    b.tap("Mouse0"); d.input.pressed.add("attack"); b.step(100);
    ok("cannon damages kraken", k.beast.hp < hp, `${hp}->${k.beast.hp}`);
    hp = k.beast.hp;
    aim(); b.step(2); b.tap("KeyQ"); b.step(90);
    ok("harpoon damages kraken", k.beast.hp < hp, `${hp}->${k.beast.hp}`);
    for (let n = 0; n < 16 && !k.beast.dead && S.driven >= 0; n++) { boat.hp = 60; aim(); b.step(2); b.tap("KeyQ"); d.input.pressed.add("attack"); b.step(160); }
    ok("kraken can be killed from a boat", k.beast.dead, `hp=${k.beast.hp}`);
    if (S.driven < 0) return;
    b.tap("KeyE"); b.step(20);
    ok("leave helm (E)", S.driven < 0);
  }, "boat");
  run(() => {
    const k = d.krakens[1], h = k.beast.pos;
    d.ships.stage(3, h.x + 11, h.z);
    d.place(h.x + 45, h.z, -1); d.setPeaceful(true);
    for (let n = 0; n < 1800 && !d.ships.ships[3].sunk; n++) b.step(1);
    ok("kraken destroys a ship into pieces", d.ships.ships[3].pieces.length > 8, `pieces=${d.ships.ships[3].pieces.length}`);
  }, "wreck");
}, process.argv[2] || "");
await page.waitForTimeout(1000);
console.log("errors", [...new Set(errors)].slice(0, 4));
await browser.close();

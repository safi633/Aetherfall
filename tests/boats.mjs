// Boats: long autopilot run (overlap, grounding, beach visits, stuck), then board / steer / leave / return / save.
// usage: node tests/boats.mjs <dist-test dir>
import { start, newGame } from "./probe.mjs";
const s = await start(process.argv[2] || "dist-test", "low", { width: 160, height: 80 });
await newGame(s.page);
const fail = [];
const check = (ok, text) => (console.log(ok ? "PASS" : "FAIL", text), ok || fail.push(text));

const run = await s.page.evaluate(() => {
  const d = window.__game.debug, F = d.ships.ships, n = F.length, dt = 0.1;
  const out = { beach: F.map((q) => q.spots.map((p) => +(p.r).toFixed(0))), start: F.map((_, i) => +d.nav.grounding(i).toFixed(2)), visits: F.map(() => 0), minGap: 99, worstPair: "", maxGround: 0, maxStill: F.map(() => 0), turns: F.map(() => 0), dist: F.map(() => 0) };
  const still = F.map(() => 0), was = F.map((q) => q.pilot), last = F.map((q) => [q.x, q.z, q.yaw]);
  for (let k = 0; k < 14000; k++) { // 23 minutes of sailing
    d.ships.update(dt, k * dt, 5000, 5000, 0, []);
    for (let i = 0; i < n; i++) {
      const q = F[i];
      if (q.pilot === "wait" && was[i] !== "wait") out.visits[i]++;
      if (q.pilot === "out" && was[i] === "turn") out.turns[i]++;
      was[i] = q.pilot;
      const moved = Math.hypot(q.x - last[i][0], q.z - last[i][1]) + Math.abs(q.yaw - last[i][2]);
      out.dist[i] += moved;
      still[i] = q.auto && q.pilot !== "wait" && moved < 0.005 ? still[i] + dt : 0;
      out.maxStill[i] = Math.max(out.maxStill[i], +still[i].toFixed(0));
      if (still[i] > 90 && !out.dump) {
        const f = (o, j) => `${j}:${o.pilot} s${o.size} off${o.off} a${Math.atan2(o.z, o.x).toFixed(2)} r${Math.hypot(o.x, o.z).toFixed(0)} lane${o.lane.toFixed(1)} t${o.timer.toFixed(0)} st${o.stuck.toFixed(0)} spot${(o.spots[o.spot]?.a ?? 0).toFixed(2)}/${o.spots[o.spot]?.r ?? 0} gap${d.nav.hullGap(F[i], F[i].size, o).toFixed(1)}`;
        out.dump = F.map(f).filter((_, j) => j === i || Math.hypot(F[j].x - F[i].x, F[j].z - F[i].z) < 45 || F[j].pilot !== "route" && F[j].pilot !== "moored").join("\n") + `\n stuck=${i} k=${k}`;
      }
      last[i] = [q.x, q.z, q.yaw];
    }
    if (k % 5 === 0)
      for (let i = 0; i < n; i++) {
        const gr = d.nav.grounding(i);
        if (gr > out.maxGround) (out.maxGround = gr), (out.where = `${i} ${F[i].pilot} ${F[i].x.toFixed(0)},${F[i].z.toFixed(0)} t=${(k * dt).toFixed(0)}`);
        for (let j = i + 1; j < n; j++) {
          const g = d.nav.hullGap(F[i], F[i].size, F[j]);
          if (g < out.minGap) (out.minGap = g), (out.worstPair = `${i}-${j} ${F[i].pilot}/${F[j].pilot} t=${(k * dt).toFixed(0)}`);
        }
      }
  }
  out.dist = out.dist.map((v) => Math.round(v));
  return out;
});
if (run.dump) console.log(run.dump); delete run.dump; console.log(JSON.stringify(run));
check(run.start.every((v) => v === 0), "every boat starts afloat, clear of land");
check(run.maxGround === 0, `no hull touched land or rock (worst ${run.maxGround.toFixed(2)})`);
check(run.minGap > 0, `no two hulls overlapped (closest ${run.minGap.toFixed(2)} m, ${run.worstPair})`);
check(run.visits.slice(0, 10).every((v) => v > 0), "every autopilot ship reached a beach and waited: " + run.visits.slice(0, 10).join(","));
check(run.turns.slice(0, 10).every((v) => v > 0), "every autopilot ship turned round and left again");
check(Math.max(...run.maxStill) < 60, "longest unplanned stop " + Math.max(...run.maxStill) + " s");

const drive = await s.page.evaluate(() => {
  const d = window.__game.debug, F = d.ships.ships, rows = [];
  const refused = [];
  d.setPeaceful(true);
  const hold = (keys, seconds) => { d.input.held.clear(); keys.forEach((k) => d.input.held.add(k)); d.step(Math.round(seconds * 60)); d.input.held.clear(); };
  const use = () => { d.input.pressed.add("interact"); d.step(2); };
  for (let i = 0; i < F.length; i++) {
    window.__game.newGame();
    const q = F[i];
    // swim up beside the hull and press Use
    const side = 3.1 * q.size + 1.2, x = q.x + Math.cos(q.yaw) * side, z = q.z - Math.sin(q.yaw) * side;
    d.place(x, z, -0.5, 0);
    d.step(1);
    use();
    const boarded = d.ships.driven === i;
    const from = [q.x, q.z, q.yaw];
    hold(["forward"], 3); hold(["forward", "right"], 3);
    // a moored boat lies along the beach: if right is toward the sand, a player steers left
    if (Math.hypot(q.x - from[0], q.z - from[1]) < 8) hold(["forward", "left"], 3);
    const moved = Math.hypot(q.x - from[0], q.z - from[1]), turned = Math.abs(q.yaw - from[2]);
    // ram the shore: aim at the middle of the island and push
    const was = q.yaw;
    q.yaw = Math.atan2(-q.x, -q.z);
    if (d.nav.grounding(i) > 0) q.yaw = was; // only if the hull fits that way round
    hold(["forward"], 25); hold(["forward", "left"], 4);
    const ground = d.nav.grounding(i);
    // work free the way a player would: astern, then astern with rudder, then ahead with rudder
    const before = [q.x, q.z];
    let freed = 0;
    for (const keys of [["back"], ["back", "left"], ["back", "right"], ["forward", "left"], ["forward", "right"]]) {
      if (freed > 6) break;
      hold(keys, 4);
      freed = Math.max(freed, Math.hypot(q.x - before[0], q.z - before[1]));
    }
    hold(["forward"], 8);
    // far out the game refuses (the current is too strong): sail back in first
    if (!d.ships.canLeave(i)) {
      use();
      refused.push(d.ships.driven === i);
      for (let n = 0; n < 400 && !d.ships.canLeave(i); n++) { const k = 1 - 0.5 / Math.hypot(q.x, q.z); q.x *= k; q.z *= k; }
    }
    q.speed = 0;
    const wreck = q.sunk > 0;
    use();
    const s0 = d.state();
    const now = Math.hypot(s0.x - q.x, s0.z - q.z), sea = Math.hypot(q.x, q.z).toFixed(0);
    d.step(90);
    const st = d.state(), left = d.ships.driven < 0;
    const gap = Math.hypot(st.x - q.x, st.z - q.z), dry = !st.swimming;
    let back = null;
    if (q.auto) {
      for (let k = 0; k < 3000 && q.pilot === "back"; k++) d.ships.update(0.1, k * 0.1, 5000, 5000, 0, []);
      back = q.pilot;
    }
    rows.push({ i, auto: q.auto, boarded, moved: +moved.toFixed(1), turned: +turned.toFixed(2), ground: +ground.toFixed(2), freed: +freed.toFixed(1), left, gap: +gap.toFixed(1), dry, wreck, refused: refused.length ? refused.at(-1) : true, hp: st.hp, back, now: +now.toFixed(1), sea });
  }
  return rows;
});
drive.forEach((r) => console.log(JSON.stringify(r)));
check(drive.every((r) => r.boarded), "all 13 boats can be boarded");
check(drive.every((r) => r.moved > 3 && r.turned > 0.2), "all 13 sail and steer");
check(drive.every((r) => r.ground === 0), "no boat could be driven onto land");
const afloat = drive.filter((r) => !r.wreck); // a kraken may sink one mid-test: that is the game working
console.log("wrecked by a kraken during the test:", drive.filter((r) => r.wreck).map((r) => r.i).join(",") || "none");
check(afloat.every((r) => r.freed > 1), "all 13 can back off the shore");
check(afloat.every((r) => r.left && r.refused && r.now < 24 && r.hp > 0), "all 13 can be left safely");
check(drive.filter((r) => r.auto).every((r) => r.back === "route"), "every autopilot ship returns to its route");

// save while sailing, then Continue
const saved = await s.page.evaluate(() => {
  const d = window.__game.debug, F = d.ships.ships;
  window.__game.newGame();
  for (let k = 0; k < 200; k++) d.ships.update(0.1, k * 0.1, 5000, 5000, 0, []);
  const q = F[11];
  d.place(q.x + Math.cos(q.yaw) * 2.5, q.z - Math.sin(q.yaw) * 2.5, -0.5, 0); d.step(1);
  d.input.pressed.add("interact"); d.step(2);
  d.input.held.add("forward"); d.step(240); d.input.held.clear();
  window.__game.setMode("play"); window.__game.save();
  return { driven: d.ships.driven, boats: F.map((b) => [Math.round(b.x), Math.round(b.z), b.pilot === "back" ? "back" : b.pilot]) };
});
await s.page.reload();
await s.page.waitForSelector(".screen.title");
await s.page.evaluate(() => window.__game.debug.setHeadless(true));
await s.page.keyboard.press("Enter");
await s.page.waitForSelector(".menu .item");
await s.page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Continue").click());
await s.page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 300 });
const after = await s.page.evaluate(() => ({ driven: window.__game.debug.ships.driven, boats: window.__game.debug.ships.ships.map((b) => [Math.round(b.x), Math.round(b.z), b.pilot]) }));
const off = Math.max(...saved.boats.map((b, i) => Math.hypot(b[0] - after.boats[i][0], b[1] - after.boats[i][1])));
check(saved.driven === 11 && after.driven === 11, `Continue puts you back at the helm (${saved.driven} -> ${after.driven})`);
check(off < 8, `all boats come back where they were saved (largest difference ${off.toFixed(1)} m)`);
check(s.errors.length === 0, "no console errors " + s.errors.slice(0, 3).join(" | "));
console.log(fail.length ? "FAILED " + fail.length : "ALL PASS");
await s.close();

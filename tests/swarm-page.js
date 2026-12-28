// Runs inside the page (see swarm.mjs). Bots only use the player's controls: keys, mouse buttons,
// the look channel, the on-screen buttons and joystick, and the menus. No teleporting, no cheats.
window.swarm = async (type, seed) => {
  const d = window.__game.debug, b = window.bot, input = d.input;
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (l) => l[Math.floor(rnd() * l.length)];
  const nextFrame = () => new Promise((r) => setTimeout(r, 0));
  b.releaseAll();
  input.held.clear(); input.pressed.clear(); input.dx = input.dy = 0;
  /** Close whatever panel is open, the way a player would. */
  const dismiss = async () => {
    for (let i = 0; i < 8; i++) {
      const open = [...document.querySelectorAll(".screen:not(.title), .editor")];
      if (!open.length) return true;
      const q = [...document.querySelectorAll(".screen button, .editbar button")];
      const back = q.find((e) => /^(resume|back|close|cancel|no|return to fullscreen|respawn|select|continue|×)$/i.test(e.textContent.trim()) || e.getAttribute("aria-label") === "Close");
      if (back) back.click(); else window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", bubbles: true }));
      await new Promise((res) => setTimeout(res, 150));
    }
    return false;
  };
  if (!(await dismiss())) return { seed, type, problems: ["could not return to play: " + [...document.querySelectorAll(".screen")].map((e) => e.innerText.slice(0, 80)).join("/")] };
  window.__game.newGame();
  const problems = [], seen = new Set();
  const bad = (m) => { const k = m.split(" at ")[0]; if (!seen.has(k)) seen.add(k), problems.push(m); };
  let frames = 0, stretch = 0, deaths = 0, travelled = 0, last = d.state(), wasDead = false;
  /** One 30 FPS frame (two simulation steps plus the cape) with the invariants checked. */
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      // the cape is simulated and measured on every 4th seed (it costs more than the game step itself)
      let c = { ready: false };
      if (seed % 4 === 0) c = d.capeFrame(1 / 30);
      else d.step(2);
      frames++;
      if (c.ready) stretch = Math.max(stretch, c.stretch);
      if (frames % 3) continue;
      const s = d.state(), where = ` at ${s.x.toFixed(1)},${s.y.toFixed(1)},${s.z.toFixed(1)}`;
      if (![s.x, s.y, s.z, s.hp, s.stamina, s.yaw].every(Number.isFinite)) bad("not a number" + where);
      if (s.y < -14) bad("fell through the world" + where);
      if (s.y > 90) bad("launched too high" + where);
      if (Math.hypot(s.x, s.z) > 450) bad("left the map" + where);
      if (s.hp > 100.01 || s.stamina > 100.01 || s.stamina < -0.01) bad(`stat out of range hp=${s.hp} st=${s.stamina}`);
      if (c.ready && c.stretch > 1.08) bad(`cape stretch ${c.stretch.toFixed(2)}` + where);
      travelled += Math.min(3, Math.hypot(s.x - last.x, s.z - last.z));
      if (s.dead && !wasDead) deaths++;
      wasDead = s.dead;
      last = s;
    }
  };
  const revive = () => { if (d.state().dead) { step(75); window.__game.respawn(); step(3); } };
  const keys = ["KeyW", "KeyA", "KeyS", "KeyD"];
  const hold = (code, on) => b.key(code, on);
  const look = () => (input.turn = (rnd() - 0.5) * 1.4);
  const act = (name) => { input.pressed.add(name); };
  const landmarks = () => [[0, -14], [25, 45.5], [46, 30], [-40, 10], [40, -12], [66, 72], [92, 72], [-70, -20], [70, -40], [0, 80], [-20, 60], [120, 10], [30, 90], [-60, 60], ...d.land.pads.map((p) => [p.x, p.z]), ...d.ships.ships.slice(10).map((s) => [s.x, s.z])];
  /** Head for a point with the camera and W, jumping when blocked. */
  const goto = (x, z, seconds, onTick) => {
    let best = 1e9, since = 0;
    for (let f = 0; f < seconds * 30; f += 4) {
      const s = d.state(), dist = Math.hypot(x - s.x, z - s.z);
      if (dist < 1.2 || s.dead) break;
      if (dist < best - 0.3) (best = dist), (since = 0); else since += 4;
      b.faceTo(x, z);
      if (since > 45) { input.turn += rnd() < 0.5 ? 1.2 : -1.2; since = 0; act("jump"); }
      hold("KeyW", true); hold("ShiftLeft", s.stamina > 30);
      onTick?.(s);
      step(4);
    }
    b.releaseAll();
  };
  const random = async (seconds, actions) => {
    for (let f = 0; f < seconds * 30; ) {
      b.releaseAll();
      if (rnd() < 0.85) hold(pick(keys), true);
      if (rnd() < 0.3) hold(pick(keys), true);
      if (rnd() < 0.35) hold("ShiftLeft", true);
      if (rnd() < 0.5) look();
      if (rnd() < 0.55) act(pick(actions));
      if (rnd() < 0.12) input.held.add(pick(["block", "dive", "jump"])); else input.held.delete("block"), input.held.delete("dive"), input.held.delete("jump");
      const n = 4 + Math.floor(rnd() * 40);
      step(n); f += n;
      revive();
      if (document.querySelector(".screen, .editor")) await dismiss();
    }
    b.releaseAll(); input.held.clear();
  };
  const all = ["attack", "jump", "blast", "leap", "dash", "interact"];

  if (type === "newplayer") await random(25, ["jump", "attack", "interact"]);
  if (type === "explorer") for (let i = 0; i < 3; i++) { const [x, z] = pick(landmarks()); goto(x, z, 16, () => rnd() < 0.04 && act("interact")); step(4); revive(); }
  if (type === "fighter") {
    for (let i = 0; i < 130; i++) {
      const s = d.state();
      let e, best = 1e9;
      for (const q of d.enemies) { if (q.state === "dead") continue; const h = Math.hypot(q.mover.x - s.x, q.mover.z - s.z); if (h < best) (best = h), (e = q); }
      if (!e) break;
      b.faceTo(e.mover.x, e.mover.z);
      hold("KeyW", best > 2); hold("ShiftLeft", best > 8);
      if (best < 3.5) act(pick(["attack", "attack", "attack", "blast", "dash", "jump"]));
      if (rnd() < 0.08) input.held.add("block"); else input.held.delete("block");
      if (rnd() < 0.03) act("leap");
      step(6); revive();
    }
    b.releaseAll(); input.held.clear();
  }
  if (type === "sailor") {
    const boats = d.ships.ships.slice(10), s0 = d.state();
    const boat = boats.sort((p, q) => Math.hypot(p.x - s0.x, p.z - s0.z) - Math.hypot(q.x - s0.x, q.z - s0.z))[Math.floor(rnd() * 2)] || boats[0];
    goto(boat.x, boat.z, 30);
    act("interact"); step(6);
    const aboard = d.ships.driven >= 0;
    for (let i = 0; i < 20; i++) {
      b.releaseAll(); hold("KeyW", true);
      if (rnd() < 0.4) hold(pick(["KeyA", "KeyD"]), true);
      if (rnd() < 0.3) act(pick(["attack", "blast"]));
      if (rnd() < 0.03) act("interact");
      step(20); revive();
    }
    b.releaseAll(); await random(5, all);
    problems.info = aboard ? "boarded" : "no boat reached";
  }
  if (type === "wallbreaker") {
    const walls = [[0, -20], [6, -16], [-9, -10], [48, 35], [52, 40], [46, 38], [30, -40], [-45, 20], [92, 66], [92, 80], [22, 62], [11, 26], [-30, -24], [70, -9]];
    for (let i = 0; i < 4; i++) {
      const [x, z] = pick(walls);
      goto(x, z, 16);
      for (let j = 0; j < 8; j++) {
        b.releaseAll(); hold(pick(keys), true); hold("ShiftLeft", true); look();
        act(pick(["jump", "jump", "dash", "leap", "blast", "attack"]));
        step(10); revive();
      }
    }
    b.releaseAll();
  }
  if (type === "masher") {
    const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", bubbles: true }));
    for (let i = 0; i < 40; i++) {
      const buttons = [...document.querySelectorAll("button")].filter((q) => !/fullscreen|main menu|new game|credits/i.test(q.textContent));
      const r = rnd();
      if (r < 0.2) esc();
      else if (r < 0.3) window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyM", bubbles: true }));
      else if (r < 0.75 && buttons.length) pick(buttons).click();
      else await random(1.5, all);
      await new Promise((res) => setTimeout(res, 15));
      step(3); revive();
    }
    // the game must always be recoverable to play
    for (let i = 0; i < 8 && d.state().mode !== "play"; i++) {
      const back = [...document.querySelectorAll("button")].find((q) => /^(resume|back|close|cancel|no|return to fullscreen|respawn|select|continue)$/i.test(q.textContent.trim()) || q.getAttribute("aria-label") === "Close");
      if (back) back.click(); else esc();
      await new Promise((res) => setTimeout(res, 150));
    }
    if (d.state().mode !== "play") bad("menus left the game unplayable: " + [...document.querySelectorAll(".screen")].map((e) => e.innerText.slice(0, 60)).join("/"));
  }
  if (type === "phone") {
    const ev = (el, t, x, y, id) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: id, pointerType: "touch", isPrimary: id === 1 }));
    const zones = document.querySelector(".zones");
    if (!zones) bad("touch zones missing on the phone profile");
    // synthetic pointers cannot be captured
    Element.prototype.setPointerCapture = function () {};
    for (let i = 0; i < 45; i++) {
      const x = 120 + rnd() * 80, y = 250 + rnd() * 60, ang = rnd() * 7;
      ev(zones, "pointerdown", x, y, 1); ev(zones, "pointermove", x + Math.cos(ang) * 70, y + Math.sin(ang) * 70, 1);
      if (rnd() < 0.5) { ev(zones, "pointerdown", 600, 180, 2); ev(zones, "pointermove", 600 + (rnd() - 0.5) * 200, 180, 2); ev(zones, "pointerup", 600, 180, 2); }
      const tb = [...document.querySelectorAll(".hud .tb")];
      if (!tb.length) bad("no touch buttons");
      const btn = pick(tb);
      if (btn && rnd() < 0.8) ev(btn, "pointerdown", 0, 0, 3);
      step(8 + Math.floor(rnd() * 14));
      if (btn) ev(btn, "pointerup", 0, 0, 3);
      ev(zones, "pointerup", x, y, 1);
      if (input.dx || input.dy) bad("joystick stayed pushed after release");
      await nextFrame();
      revive();
    }
    input.held.clear();
  }
  if (type === "longsession") {
    for (let m = 0; m < 4; m++) {
      const [x, z] = pick(landmarks());
      goto(x, z, 20, () => rnd() < 0.1 && act(pick(all)));
      await random(12, all);
      await nextFrame();
    }
  }

  // trapped check: from wherever the session ended, the player can still move
  b.releaseAll(); input.held.clear(); revive();
  if (!(await dismiss())) bad("a panel could not be closed: " + [...document.querySelectorAll(".screen")].map((e) => e.innerText.slice(0, 80)).join("/"));
  if (d.state().mode === "play" && d.ships.driven < 0) {
    const s0 = d.state();
    let far = 0;
    for (let k = 0; k < 8 && far < 1.5; k++) {
      input.turn = 0.785; hold("KeyW", true); hold("ShiftLeft", true);
      for (let j = 0; j < 45; j++) { if (j % 15 === 0) act("jump"); step(1); const s = d.state(); far = Math.max(far, Math.hypot(s.x - s0.x, s.z - s0.z)); }
      b.releaseAll(); revive();
    }
    if (far < 1.5) bad(`trapped at ${s0.x.toFixed(1)},${s0.y.toFixed(1)},${s0.z.toFixed(1)} (moved ${far.toFixed(2)})`);
  }
  const m = d.memory();
  return { seed, type, problems, info: problems.info, gameSeconds: Math.round(frames / 30), travelled: Math.round(travelled), deaths, capeStretch: +stretch.toFixed(3), geometries: m.geometries, textures: m.textures, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576) };
};

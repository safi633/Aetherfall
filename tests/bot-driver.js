// Runs inside the page. Bots act only through the player's own controls: real keyboard events for actions,
// and the same look-delta channel the mouse writes to. Movement and collision are the game's own fixed step.
window.bot = (() => {
  const G = () => window.__game.debug;
  const down = new Set();
  const key = (code, on) => {
    if (on === down.has(code)) return;
    on ? down.add(code) : down.delete(code);
    window.dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code, bubbles: true, cancelable: true }));
  };
  const tap = (code, steps = 2) => { key(code, true); G().step(steps); key(code, false); G().step(1); };
  const releaseAll = () => [...down].forEach((c) => key(c, false));
  const st = () => G().state();
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const faceTo = (x, z) => { const s = st(); G().input.turn = wrap(Math.atan2(x - s.x, -(z - s.z)) - s.yaw); };
  function walk(x, z, { tol = 0.45, max = 2400, sprint = false, jumpOnStuck = false } = {}) {
    let best = Infinity, since = 0;
    for (let n = 0; n < max; n += 3) {
      const s = st(), d = Math.hypot(x - s.x, z - s.z);
      if (d < tol) { releaseAll(); G().step(8); return true; }
      if (s.dead) break;
      if (d < best - 0.15) { best = d; since = 0; } else since += 3;
      if (since > 240) break;
      if (jumpOnStuck && since === 60) tap("Space");
      faceTo(x, z);
      key("KeyW", true);
      key("ShiftLeft", sprint && d > 4);
      G().step(d < 1.2 ? 1 : 3);
    }
    releaseAll();
    return false;
  }
  /** Grid path over the ground layer using the game's own collision test. */
  function path(tx, tz) {
    const P = G().phys, N = 193, H = (x, z) => P.groundAt(x, z, -100, 0);
    const free = new Int8Array(N * N);
    const passable = (i, j) => {
      const k = j * N + i;
      if (!free[k]) {
        const x = i - 96, z = j - 96, g = P.groundAt(x, z, H(x, z) + 0.45, 0.45);
        free[k] = P.overlaps(x, z, 0.55, g, 1.8, 0.5) ? 2 : 1;
      }
      return free[k] === 1;
    };
    const s = st(), start = [Math.round(s.x) + 96, Math.round(s.z) + 96], goal = [Math.round(tx) + 96, Math.round(tz) + 96];
    const came = new Int32Array(N * N).fill(-1), cost = new Float64Array(N * N).fill(Infinity), closed = new Uint8Array(N * N);
    const sk = start[1] * N + start[0], gk = goal[1] * N + goal[0];
    cost[sk] = 0;
    const open = [[0, sk]];
    while (open.length) {
      let b = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[b][0]) b = i;
      const [, k] = open.splice(b, 1)[0];
      if (k === gk) break;
      if (closed[k]) continue;
      closed[k] = 1;
      const i = k % N, j = (k / N) | 0;
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++) {
          const a = i + di, c = j + dj;
          if ((!di && !dj) || a < 0 || c < 0 || a >= N || c >= N || !passable(a, c)) continue;
          if (di && dj && (!passable(a, j) || !passable(i, c))) continue;
          const nk = c * N + a, water = Math.hypot(a - 96 - 46, c - 96 - 38) < 20 ? 8 : 0;
          const nc = cost[k] + Math.hypot(di, dj) + water;
          if (nc < cost[nk]) { cost[nk] = nc; came[nk] = k; open.push([nc + Math.hypot(a - goal[0], c - goal[1]), nk]); }
        }
    }
    if (came[gk] < 0 && gk !== sk) return null;
    const out = [];
    for (let k = gk; k !== sk; k = came[k]) out.push([(k % N) - 96, ((k / N) | 0) - 96]);
    return out.reverse();
  }
  function travel(x, z) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const p = path(x, z);
      if (!p) return false;
      let ok = true;
      for (let i = 1; i < p.length; i += 2) if (!walk(p[i][0], p[i][1], { tol: 0.7, sprint: true, jumpOnStuck: true })) { ok = false; break; }
      if (ok && walk(x, z, { tol: 0.6, jumpOnStuck: true })) return true;
      // back off and re-plan
      key("KeyS", true); G().step(25); releaseAll();
    }
    return false;
  }
  return { key, tap, releaseAll, walk, travel, faceTo, st, step: (n) => G().step(n) };
})();

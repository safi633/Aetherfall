// Fire: day/night screenshots at a campfire on each quality, distance tiers and frame cost with fires on/off.
// usage: node tests/fire-check.mjs <dist-test dir> <out prefix> [quality]
import { writeFileSync } from "node:fs";
import { start, newGame } from "./probe.mjs";
const [dir = "dist-test", out = "shots/fire", q = "high"] = process.argv.slice(2);
const s = await start(dir, q, { width: 640, height: 290 });
await newGame(s.page);
for (const [name, tod] of [["day", 0.45], ["night", 0.93]]) {
  const r = await s.page.evaluate(([tod]) => {
    const d = window.__game.debug;
    d.setTime(tod);
    d.place(-6, 47.2, d.land.phys.groundAt(-6, 47.2, 40, 0.5), 0);
    d.setPeaceful(true);
    d.setView(0.25, -0.2);
    for (let i = 0; i < 40; i++) { d.step(1); if (i % 10 === 9) d.redraw(); }
    d.shoot([-3.6, 2.6 + d.land.phys.groundAt(-6, 43, 40, 0.5), 47], [-6, 1 + d.land.phys.groundAt(-6, 43, 40, 0.5), 43]);
    const img = document.querySelector("canvas").toDataURL("image/jpeg", 0.9);
    // frame cost, fires on and off, synced by reading a pixel back
    const gl = d.renderer.getContext(), px = new Uint8Array(4);
    const cost = (off) => {
      d.fires.setOff(off); d.redraw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t0 = performance.now();
      for (let i = 0; i < 2; i++) { d.redraw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      const info = window.__game.info();
      return { ms: Math.round((performance.now() - t0) / 2), calls: info.calls, tris: info.triangles };
    };
    const tiers = d.fires.tiers();
    const on = cost(false), off = cost(true), on2 = cost(false), off2 = cost(true);
    d.fires.setOff(false);
    return { img, count: d.fires.count, tiers: tiers.join(""), on, off, on2, off2 };
  }, [tod]);
  writeFileSync(`${out}-${q}-${name}.jpg`, Buffer.from(r.img.split(",")[1], "base64"));
  delete r.img;
  console.log(q, name, JSON.stringify(r));
}
console.log("errors", s.errors.length, s.errors.slice(0, 3).join(" | "));
await s.close();

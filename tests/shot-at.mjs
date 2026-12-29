// Screenshots at fixed places: node tests/shot-at.mjs <dist-test dir> <out prefix> [views.json]
import { readFileSync } from "node:fs";
import { start, newGame } from "./probe.mjs";
const [dir, out, list] = process.argv.slice(2);
const views = list ? JSON.parse(list.startsWith("[") ? list : readFileSync(list, "utf8")) : [];
const s = await start(dir, "high", { width: 640, height: 290 });
await newGame(s.page);
for (const [name, x, z, yaw, tod] of views) {
  const url = await s.page.evaluate(([x, z, yaw, tod]) => {
    const d = window.__game.debug;
    d.setTime(tod ?? 0.4);
    d.place(x, z, Math.max(d.land.phys.groundAt(x, z, 40, 0.5), 0), yaw);
    d.setPeaceful(true);
    d.setView(yaw, -0.1);
    for (let i = 0; i < 30; i++) { d.step(1); d.redraw(); }
    return document.querySelector("canvas").toDataURL("image/jpeg", 0.85);
  }, [x, z, yaw, tod]);
  const { writeFileSync } = await import("node:fs");
  writeFileSync(`${out}-${name}.jpg`, Buffer.from(url.split(",")[1], "base64"));
}
console.log("errors", s.errors.length, s.errors.slice(0, 3).join(" | "));
await s.close();

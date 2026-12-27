// Rendering checks, one browser per view: node tests/renders.mjs <view>
// Views with "seq" capture several frames plus an amplified difference panel (motion proof).
import { open } from "./lib.mjs";
import fs from "fs";
const name = process.argv[2];
const Y = "d.land.castles[0].origin.y";
const VIEWS = {
  start: { at: "[0,42]", cam: "[[4,8,52],[-2,3,24]]", time: 0.4 },
  gorge: { at: "[62,60]", cam: "[[108,17,57],[88,2,74]]", time: 0.42 },
  snow: { at: "[-60,-30]", cam: "[[-46,17,-24],[-68,6,-48]]", time: 0.42, run: "d.snow(1)" },
  frost: { at: "[-62,6]", cam: "[[-66,5,3],[-74,-0.5,-6]]", time: 0.45 },
  indoor: { at: "[0,-19]", hint: Y + "+0.5", cam: `[[-6.5,${Y}+2.8,-18.8],[4,${Y}+1.2,-25]]`, time: 0.42 },
  water: { at: "[20,50]", cam: "[[19,6,60],[46,3,42]]", time: 0.42, seq: 3, gap: 12 },
  sea: { at: "[160,40]", cam: "[[152,7,52],[180,-1,30]]", time: 0.4, seq: 3, gap: 30 },
  lavaflow: { at: "[84,0]", cam: "[[84,9,-1],[90,0,-12]]", time: 0.42, seq: 3, gap: 14 },
  wind: { at: "[0,42]", cam: "[[-9,3,38],[-13,4,31]]", time: 0.42, seq: 3, gap: 25 },
  cloth: { at: "[179,8]", run: "d.input.held.add('forward')", cam: "[[196,9,18],[186,4,0]]", time: 0.42, seq: 3, gap: 20 },
  dragon: { at: "[24,70]", run: "d.setPeaceful(false); d.drake.damage(1); for (let i=0;i<1500 && d.drake.state!=='lightning';i++){ d.step(1); d.heal(); }  d.step(40)", cam: "(()=>{const p=d.drake.pos;return [[p.x+9,p.y+5,p.z-10],[p.x,p.y+2,p.z]]})()", time: 0.0, seq: 2, gap: 8 },
  wreck: { at: "[30,60]", run: "const k=d.krakens[1], h=k.beast.pos; d.ships.stage(3,h.x+11,h.z); d.place(h.x+45,h.z,-1,0); for(let n=0;n<1800 && !d.ships.ships[3].sunk;n++) d.step(1); d.step(30)", cam: "(()=>{const s=d.ships.ships[3];return [[s.x+14,9,s.z+14],[s.x,0,s.z]]})()", time: 0.42 },
  far: { at: "[0,100]", cam: "[[0,22,108],[-25,5,30]]", time: 0.45 },
  dusk: { at: "[0,100]", cam: "[[0,22,108],[-25,5,30]]", time: 0.74 },
  closeup: { at: "[0,40]", cam: "[[1.2,1.9,37.9],[0,1.1,40]]", time: 0.3 },
  gem: { at: "[0,-10]", hint: Y + "+1", cam: `(()=>{const g=d.land.castles[0].gem;return [[g.x+1.6,g.y+0.4,g.z+2],[g.x,g.y,g.z]]})()`, time: 0.42 },
  slope: { at: "[60,70]", cam: "(()=>{const s=d.state();return [[s.x+1,s.y+1,s.z+2.6],[s.x,s.y+0.6,s.z]]})()", time: 0.42, run: "d.place(68,67.2,d.phys.groundAt(68,67.2,30,0.4),1.57); d.step(60)" },
};
const v = VIEWS[name];
const { browser, page, errors } = await open({ width: 360, height: 202, init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30 }))` });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
const info = await page.evaluate((v) => {
  const d = window.__game.debug;
  d.setPeaceful(true);
  d.setTime(v.time);
  const at = new Function("d", "return " + v.at)(d);
  d.place(at[0], at[1], d.phys.groundAt(at[0], at[1], v.hint ? new Function("d", "return " + v.hint)(d) : 30, 0.4), 0);
  if (v.run) new Function("d", v.run)(d);
  d.step(20);
  d.redraw();
  window.__frames = [];
  return window.__game.info();
}, v);
for (let f = 0; f < (v.seq || 1); f++) {
  await page.evaluate(([v, f]) => {
    const d = window.__game.debug;
    if (f) { d.step(v.gap); d.redraw(); }
    const c = new Function("d", "return " + v.cam)(d);
    d.shoot(c[0], c[1]);
    const k = document.createElement("canvas"), s = document.querySelector("canvas");
    k.width = s.width; k.height = s.height; k.getContext("2d").drawImage(s, 0, 0);
    window.__frames.push(k);
  }, [v, f]);
  await page.waitForTimeout(150);
}
const out = await page.evaluate(() => {
  const F = window.__frames, w = F[0].width, h = F[0].height, seq = F.length > 1;
  const sheet = document.createElement("canvas");
  sheet.width = seq ? w * 2 : w; sheet.height = seq ? h * 2 : h;
  const x = sheet.getContext("2d");
  F.forEach((f, i) => x.drawImage(f, (i % 2) * w, Math.floor(i / 2) * h));
  let moved = 0;
  if (seq) {
    const a = F[0].getContext("2d").getImageData(0, 0, w, h), b = F[F.length - 1].getContext("2d").getImageData(0, 0, w, h);
    for (let i = 0; i < a.data.length; i += 4) {
      const q = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
      if (q > 24) moved++;
      a.data[i] = a.data[i + 1] = a.data[i + 2] = Math.min(255, q * 3);
    }
    x.putImageData(a, (F.length % 2) * w, Math.floor(F.length / 2) * h);
  }
  return { u: sheet.toDataURL("image/jpeg", 0.85), moved: seq ? +((100 * moved) / (w * h)).toFixed(1) : null };
});
fs.mkdirSync("shots/r", { recursive: true });
fs.writeFileSync(`shots/r/${name}.jpg`, Buffer.from(out.u.split(",")[1], "base64"));
console.log(name, "calls", info.calls, "moved%", out.moved, "errors", JSON.stringify([...new Set(errors)].slice(0, 2)).slice(0, 500));
await browser.close();

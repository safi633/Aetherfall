// Draw calls, triangles, memory and load time at fixed spots. Teleports are for measurement only.
// usage: node tests/measure.mjs <label> [profile]
import { open } from "./lib.mjs";
import fs from "fs";
import { execSync } from "child_process";
const label = process.argv[2] || "run", profile = process.argv[3] === "profile", only = process.argv[4];
const rss = () => { try { return Math.round(execSync("ps -eo rss,comm").toString().split("\n").filter((l) => /headless|chrome/.test(l)).reduce((a, l) => a + +l.trim().split(/\s+/)[0], 0) / 1024); } catch { return 0; } };
let peakRss = 0; const sampler = setInterval(() => (peakRss = Math.max(peakRss, rss())), 250);
const t0 = Date.now();
const { browser, page, errors } = await open({ width: 480, height: 270, init: () => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30, hud: { pc: { minimap: { x: 0.9, y: 0.1, s: 1, o: 0, hidden: !window.name } } } })) });
const out = { label, loadS: (Date.now() - t0) / 1000, rssTitleMB: rss(), spots: {} };
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(1000);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(3000); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.waitForTimeout(1500);
out.rssPlayMB = rss();
clearInterval(sampler); out.rssPeakMB = peakRss;
const SPOTS = { start: [0, 42, 0], gorge: [66, 72, 1.57], forest: [-18, 30, -0.6], sea: [186, 20, 1.57], lava: [68, 2, 0.8], island: [41, 40, 1.57], fight: null };
for (const [name, s] of Object.entries(SPOTS)) {
  if (only && name !== only) continue;
  const r = await page.evaluate(([name, s, profile]) => {
    const d = window.__game.debug;
    d.setPeaceful(true);
    if (s) d.place(s[0], s[1], d.phys.groundAt(s[0], s[1], name === "island" ? 40 : 30, 0.4), s[2]);
    else { const k = d.krakens[0].beast.pos; d.place(k.x * 0.86, k.z * 0.86, 0, Math.atan2(k.x, -k.z)); }
    d.setView(s ? s[2] : d.state().yaw, -0.05);
    d.step(20);
    const count = {}, R = d.renderer, orig = R.renderBufferDirect;
    if (profile) R.renderBufferDirect = function (cam, sc, geo, mat, obj, grp) {
      const rt = R.getRenderTarget();
      const key = `${cam.isOrthographicCamera ? "ortho" : "persp"}${rt ? rt.width : ""}|${obj.type}|${mat.type}|${obj.name || obj.parent?.name || ""}|v${geo.attributes.position?.count}|${geo.type}|${mat.color?.getHexString()}|${obj.parent?.type}${obj.parent?.children.length}`;
      count[key] = (count[key] || 0) + 1;
      return orig.apply(this, arguments);
    };
    d.redraw(); d.redraw();
    R.renderBufferDirect = orig;
    const i = window.__game.info(), m = d.memory();
    return { calls: i.calls, tris: i.triangles, geo: m.geometries, tex: m.textures, prog: m.programs, heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576),
      top: profile ? Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 25) : undefined,
      n: profile ? Object.values(count).reduce((a, b) => a + b, 0) : undefined };
  }, [name, s, profile]);
  out.spots[name] = r;
  console.log(name, JSON.stringify({ ...r, top: undefined }));
  if (r.top) console.log(r.top.map(([k, v]) => v + " " + k).join("\n"));
}
if (!only || only === "map") {
const t1 = Date.now();
let peak = 0; const iv = setInterval(() => (peak = Math.max(peak, rss())), 250);
try { await page.evaluate(() => window.__game.mapData() && 1); out.mapS = (Date.now() - t1) / 1000; } catch { out.mapS = "crashed"; }
clearInterval(iv); out.rssMapPeakMB = peak;
}
console.log(JSON.stringify({ load: out.loadS, rssTitle: out.rssTitleMB, rssPlay: out.rssPlayMB, rssPeak: out.rssPeakMB, rssMapPeak: out.rssMapPeakMB, mapS: out.mapS }));
fs.mkdirSync("shots", { recursive: true });
fs.writeFileSync(`shots/measure-${label}${only ? "-" + only : ""}.json`, JSON.stringify(out, null, 1));
console.log("errors", [...new Set(errors)].slice(0, 4));
await browser.close();

// Environment inventory: instances, triangles, draw calls and geometry memory per kind.
// "placed" counts the whole map; "drawn" is what is switched on for a player at the start point
// (before camera frustum culling). usage: node tests/inventory.mjs
import { open } from "./lib.mjs";
import fs from "fs";
const { browser, page, errors } = await open({ width: 320, height: 180 });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
const rows = await page.evaluate(() => {
  const d = window.__game.debug;
  d.step(10);
  d.land.scatters.forEach((s) => s.update(0, 42));
  const names = ["trees", "rocks", "bushes", "grass", "flowers and ferns", "logs"];
  const owner = new Map();
  d.land.scatters.forEach((s, i) => s.chunks.forEach((c) => [...c.hi, ...c.lo].forEach((m) => owner.set(m, names[i]))));
  const rows = new Map(), seenGeo = new Set(), seenMat = new Map();
  const bytes = (g) => Object.values(g.attributes).reduce((n, a) => n + a.array.byteLength, g.index?.array.byteLength || 0);
  const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  d.scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return;
    let kind = owner.get(o);
    if (!kind) kind = o.isInstancedMesh ? "other instanced props and biome items" : o.isSkinnedMesh ? "characters" : o.isPoints ? "particles" : "merged and single meshes (terrain, castles, biome props, ships, water, sky)";
    let r = rows.get(kind);
    if (!r) rows.set(kind, (r = { kind, meshes: 0, placed: 0, drawnCalls: 0, drawnInstances: 0, drawnTris: 0, geoKB: 0, instKB: 0 }));
    const g = o.geometry, n = o.isInstancedMesh ? (o.userData.full ?? o.count) : 1;
    const tris = o.isMesh ? (g.index ? g.index.count : g.attributes.position.count) / 3 : 0;
    r.meshes++;
    r.placed += n;
    if (shown(o)) { r.drawnCalls += Array.isArray(o.material) ? o.material.length : 1; const k = o.isInstancedMesh ? o.count : 1; r.drawnInstances += k; r.drawnTris += Math.round(tris * k); }
    if (!seenGeo.has(g)) { seenGeo.add(g); r.geoKB += bytes(g) / 1024; }
    if (o.isInstancedMesh) r.instKB += (o.instanceMatrix.array.byteLength + (o.instanceColor?.array.byteLength || 0)) / 1024;
    for (const m of [].concat(o.material)) seenMat.set(m.uuid, m.type);
  });
  const out = [...rows.values()].map((r) => ({ ...r, geoKB: Math.round(r.geoKB), instKB: Math.round(r.instKB) }));
  return { rows: out, geometries: seenGeo.size, materials: seenMat.size };
});
console.log("| kind | meshes | placed | draws on | instances on | triangles on | geometry KB | instance KB |");
console.log("|-|-|-|-|-|-|-|-|");
for (const r of rows.rows) console.log(`| ${r.kind} | ${r.meshes} | ${r.placed} | ${r.drawnCalls} | ${r.drawnInstances} | ${r.drawnTris} | ${r.geoKB} | ${r.instKB} |`);
console.log(`unique geometries ${rows.geometries}, unique materials ${rows.materials}; errors`, errors.slice(0, 2));
fs.mkdirSync("shots", { recursive: true });
fs.writeFileSync("shots/inventory.json", JSON.stringify(rows, null, 1));
await browser.close();

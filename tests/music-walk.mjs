// Walks centre -> edge and across every biome border with the game's own keys and collision, logging volumes.
// Run: npx vite build --mode test --outDir dist-test && node tests/music-walk.mjs
import { fileURLToPath } from "url";
import fs from "fs";
import { build } from "esbuild";
import { serve, open, music, sleep, startGame, ok, failed } from "./music-lib.mjs";

// an independent, brute-force version of the volume rule (no grid), to check the game's numbers against
fs.mkdirSync("test-shots", { recursive: true });
await build({ stdin: { contents: `export { biome } from "./src/world"; export { shoreR, CITADEL } from "./src/isle";`, resolveDir: "." , loader: "ts" }, bundle: true, format: "esm", outfile: "test-shots/world.mjs", logLevel: "error" });
const W = await import(fileURLToPath(new URL("../test-shots/world.mjs", import.meta.url)));
const region = (x, z) => (Math.hypot(x, z) > W.shoreR(x, z) && Math.hypot(x - W.CITADEL.x, z - W.CITADEL.z) > W.CITADEL.r ? -1 : W.biome(x, z));
const CENTERS = [[0, -20], [-68, -49], [74, -53], [-56, 56]];
const NAMES = ["verdant", "snow", "ashen", "elysian"];
function expected(x, z) {
  const b = region(x, z);
  if (b < 0) return 0;
  let e = 0;
  search: for (let r = 0.25; r < 200; r += 0.25)
    for (let a = 0, n = Math.max(32, Math.ceil(r * 6)); a < n; a++)
      if (region(x + r * Math.cos((a / n) * 2 * Math.PI), z + r * Math.sin((a / n) * 2 * Math.PI)) !== b) { e = r; break search; }
  const c = Math.hypot(x - CENTERS[b][0], z - CENTERS[b][1]), t = e / (e + c || 1);
  return t * t * (3 - 2 * t);
}

const server = await serve();
const { browser, page, errors } = await open(server.url);
await startGame(page);
await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
const rows = [];
let maxSum = 0, maxErr = 0;
async function sample(label, wait = 1600) {
  await sleep(wait);
  const s = await page.evaluate(() => window.__game.debug.state());
  const m = await music(page);
  const [world, snow] = m.tracks.map((t) => t.gain);
  const exp = expected(s.x, s.z), snowRegion = region(s.x, s.z) === 1;
  const live = (m.active === "snow") === snowRegion ? m.falloff : 0;
  if ((m.active === "snow") === snowRegion) maxErr = Math.max(maxErr, Math.abs(live - exp));
  maxSum = Math.max(maxSum, world + snow);
  const row = { label, x: +s.x.toFixed(1), z: +s.z.toFixed(1), biome: NAMES[region(s.x, s.z)] ?? "sea", track: m.active, expected: +(exp * 80).toFixed(1), world: +(world * m.bus * 100).toFixed(1), snow: +(snow * m.bus * 100).toFixed(1), worldPos: +m.tracks[0].decks[m.tracks[0].cur].pos.toFixed(1), snowPos: +m.tracks[1].decks[m.tracks[1].cur].pos.toFixed(1), worldOn: m.tracks[0].playing, snowOn: m.tracks[1].playing };
  rows.push(row);
  console.log(`${label.padEnd(22)} (${String(row.x).padStart(6)},${String(row.z).padStart(6)}) ${row.biome.padEnd(8)} track=${row.track.padEnd(5)} rule=${String(row.expected).padStart(5)}%  world=${String(row.world).padStart(5)}%  snow=${String(row.snow).padStart(5)}%  pos w=${row.worldPos} s=${row.snowPos}`);
  return row;
}
const place = (x, z) => page.evaluate(([x, z]) => { const d = window.__game.debug; d.place(x, z, d.phys.groundAt(x, z, 40, 0.4)); }, [x, z]);
const walk = (x, z) => page.evaluate(([x, z]) => window.bot.walk(x, z, { jumpOnStuck: true, tol: 0.8 }) || window.bot.travel(x, z), [x, z]);

await place(...CENTERS[0]);
await sleep(8000); // let the first software-rendered frames finish
console.log("--- values are effective music volume in % of full scale (default 80% x distance) ---");
// centre of each biome
for (let b = 0; b < 4; b++) {
  await place(...CENTERS[b]);
  const r = await sample(`${NAMES[b]} centre`, 2600);
  ok(`${NAMES[b]} centre is the full chosen volume`, Math.abs((b === 1 ? r.snow : r.world) - 80) < 1.5, `${b === 1 ? r.snow : r.world}%`);
}
// real walking: from inside each biome, over its border, and on
const WALKS = [
  ["snow>verdant", [-52, -45], [-10, -45], 5],
  ["ashen>verdant", [51, -31], [27, -31], 4],
  ["elysian>verdant", [-40, 32], [-14, 32], 4],
  ["verdant>ashen", [18, -44], [56, -46], 5],
];
for (const [name, from, to, step] of WALKS) {
  console.log(`--- walking ${name} ---`);
  await place(...from);
  const first = await sample(`${name} start`, 2600);
  const n = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / step);
  const seen = [first];
  for (let i = 1; i <= n; i++) {
    const reached = await walk(from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n);
    seen.push(await sample(`${name} ${i}/${n}${reached ? "" : " (blocked)"}`));
  }
  const vol = (r) => (r.track === "snow" ? r.snow : r.world);
  ok(`${name}: walked into the other biome`, seen.at(-1).biome !== first.biome, `${first.biome} -> ${seen.at(-1).biome}`);
  ok(`${name}: quietest near the border`, Math.min(...seen.map(vol)) < 6 && vol(seen.at(-1)) > Math.min(...seen.map(vol)) + 5 && vol(first) > 12, `start ${vol(first)}% min ${Math.min(...seen.map(vol))}% end ${vol(seen.at(-1))}%`);
  if (name.startsWith("snow")) ok("snow -> world swaps tracks", first.track === "snow" && seen.at(-1).track === "world" && !seen.at(-1).snowOn && seen.at(-1).worldOn);
  else ok(`${name}: stays on world.mp3, position carries on`, seen.every((r) => r.track === "world") && seen.at(-1).worldPos > first.worldPos);
}
// full ray from centre to edge, in equal steps
console.log("--- centre to edge ---");
for (const [b, edge] of [[1, [-21, -49]], [2, [37, -53]], [3, [-24, 56]], [0, [40, -20]]]) {
  let edgeAt = 1;
  for (let k = 0; k <= 1; k += 0.005) if (region(CENTERS[b][0] + (edge[0] - CENTERS[b][0]) * k, CENTERS[b][1] + (edge[1] - CENTERS[b][1]) * k) !== b) { edgeAt = k; break; }
  const got = [];
  for (const f of [0, 0.25, 0.5, 0.75, 0.9, 0.99]) {
    await place(CENTERS[b][0] + (edge[0] - CENTERS[b][0]) * edgeAt * f, CENTERS[b][1] + (edge[1] - CENTERS[b][1]) * edgeAt * f);
    const r = await sample(`${NAMES[b]} ${Math.round(f * 100)}% to edge`, 2600);
    got.push(b === 1 ? r.snow : r.world);
  }
  ok(`${NAMES[b]}: fades from full to silent`, got.every((v, i) => !i || v <= got[i - 1] + 1) && got.at(-1) < 2, got.join(" > "));
}
// hysteresis: wobble across the snow border
console.log("--- hysteresis at the snow border ---");
let bx = -30;
while (region(bx, -45) === 1) bx += 0.1;
let switches = 0, last = null;
for (const [start] of [[bx + 10], [bx - 12]]) {
  await place(start, -45);
  last = (await sample("settle", 2000)).track;
  for (let i = 0; i < 6; i++) {
    await place(bx + (i % 2 ? 2 : -2), -45);
    const r = await sample(`wobble ${i % 2 ? "+2 m" : "-2 m"}`, 600);
    if (r.track !== last) switches++, (last = r.track);
  }
}
ok("no track flicker within 2 m of the border (both directions)", switches === 0, `switches=${switches}`);
await place(bx - 6, -45);
ok("switches once clearly past the border", (await sample("6 m into snow")).track === "snow");
await place(bx + 6, -45);
ok("and back once clearly out", (await sample("6 m out of snow")).track === "world");
// a long jump must cross-fade, never stack
await place(...CENTERS[0]);
await sample("verdant centre", 2500);
await place(...CENTERS[1]);
const fade = [];
for (let i = 0; i < 8; i++) { fade.push((await music(page)).tracks.map((t) => +t.gain.toFixed(2))); await sleep(120); }
ok("teleport: smooth crossfade", fade.some(([w, s]) => w > 0.02 && s > 0.02) && fade.every(([w, s]) => w + s <= 1.01), fade.map((f) => f.join("/")).join(" "));
ok("tracks never both at full", maxSum <= 1.01, `max world+snow gain ${maxSum.toFixed(2)}`);
ok("game volume matches the brute-force rule", maxErr < 0.06, `max difference ${(maxErr * 100).toFixed(1)} points of 100`);
ok("no page errors", !errors.length, errors.slice(0, 3).join(" | "));
fs.writeFileSync("test-shots/music-walk.json", JSON.stringify(rows, null, 1));
await browser.close();
await server.close();
console.log(failed ? `${failed} FAILED` : "ALL PASSED");

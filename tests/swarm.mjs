// Seeded bot swarm on the real simulation, no drawing, no teleporting: every session starts with a New Game.
// usage: node tests/swarm.mjs [sessions] [firstSeed] [only-type]
// Replay one failure: node tests/swarm.mjs 1 <seed>
import { open } from "./lib.mjs";
import { fileURLToPath } from "url";
import fs from "fs";
const TOTAL = +(process.argv[2] || 100), FIRST = +(process.argv[3] || 1000), ONLY = process.argv[4];
const TYPES = ["newplayer", "explorer", "fighter", "sailor", "phone", "wallbreaker", "masher", "longsession"];
const typeOf = (seed) => ONLY || TYPES[seed % TYPES.length];
const BATCH = 16;
fs.mkdirSync("shots", { recursive: true });
const LOG = "shots/bots.jsonl";
if (!process.env.APPEND) fs.writeFileSync(LOG, "");
// (APPEND=1 continues an earlier log)
let done = 0, bad = 0;
const t0 = Date.now();

async function start(phone) {
  const o = await open({ phone, width: phone ? 904 : 480, height: phone ? 407 : 270, init: () => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30 })) });
  const { page } = o;
  await page.evaluate(() => window.__game.debug.setHeadless(true));
  if (phone) await page.locator(".screen.title").tap(); else await page.keyboard.press("Enter");
  await page.waitForTimeout(700);
  const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
  await press("New Game");
  await page.waitForTimeout(1500);
  await press("Select");
  await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 300 });
  await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
  await page.addScriptTag({ path: fileURLToPath(new URL("./swarm-page.js", import.meta.url)) });
  return o;
}

for (let at = 0; at < TOTAL; at += BATCH) {
  const seeds = Array.from({ length: Math.min(BATCH, TOTAL - at) }, (_, i) => FIRST + at + i);
  for (const phone of [false, true]) {
    const mine = seeds.filter((s) => (typeOf(s) === "phone") === phone);
    if (!mine.length) continue;
    let o;
    for (const seed of mine) {
      try {
        o ??= await start(phone);
        o.errors.length = 0;
        const type = typeOf(seed);
        // a session that hangs the page counts as a crash
        let timer;
        const r = await Promise.race([
          o.page.evaluate(([type, seed]) => window.swarm(type, seed), [type, seed]),
          new Promise((_, no) => (timer = setTimeout(() => no(new Error("hang: session over 200 s")), 200000))),
        ]).finally(() => clearTimeout(timer));
        if (o.errors.length) r.problems.push("page error: " + o.errors[0].slice(0, 200));
        fs.appendFileSync(LOG, JSON.stringify(r) + "\n");
        done++;
        if (r.problems.length) bad++, console.log("BUG", JSON.stringify(r));
      } catch (e) {
        bad++;
        console.log("CRASH seed", seed, typeOf(seed), e.message.slice(0, 200));
        fs.appendFileSync(LOG, JSON.stringify({ seed, type: typeOf(seed), crash: e.message.slice(0, 300) }) + "\n");
        await o?.browser.close().catch(() => {});
        o = null;
      }
    }
    await o?.browser.close().catch(() => {});
  }
  console.log(`sessions ${done}/${TOTAL} with problems ${bad} (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
}
console.log(`SWARM DONE: ${done} sessions, ${bad} with problems`);

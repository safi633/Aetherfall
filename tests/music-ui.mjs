// Loop points, settings, saving, pause, fullscreen exit, app switching, unlock and lazy loading.
// Run: npx vite build --mode test --outDir dist-test && node tests/music-ui.mjs pc|phone
import fs from "fs";
import { serve, open, music, sleep, press, level, startGame, ok, failed } from "./music-lib.mjs";
const phone = process.argv[2] === "phone";
const tag = phone ? "[phone 844x390]" : "[pc 1280x720]";
const check = (n, p, i = "") => ok(`${tag} ${n}`, p, i);
const server = await serve();
const { browser, page, errors, requests } = await open(server.url, { phone });
const gains = () => page.evaluate(() => { const m = window.__game.debug.music; return { bus: m.bus?.gain.value ?? 0, sfx: window.__game.debug.sfx.master?.gain.value ?? null }; });
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("aetherfall.settings.v2")));
const deck = (m, i) => m.tracks[i].decks[m.tracks[i].cur];

/* ---- unlock and lazy loading ---- */
let m = await music(page);
check("before Tap to start: locked, no music downloaded", m.state === "locked" && !requests.length, `${m.state} requests=${requests}`);
// one tap on the title and nothing else: the music must start from that gesture alone
if (phone) await page.locator(".screen.title").tap(); else await page.keyboard.press("Enter");
await sleep(3000);
m = await music(page);
check("music starts from the title tap itself", m.state === "running" && !deck(m, 0).paused && deck(m, 0).pos > 0.5, `${m.state} paused=${deck(m, 0).paused} pos=${deck(m, 0).pos.toFixed(1)}`);
await page.reload();
await page.waitForSelector(".screen.title");
requests.length = 0;
await startGame(page, phone);
await sleep(2000);
check("snow.mp3 is not downloaded until the snow is reached", !requests.includes("snow.mp3"), `requested: ${[...new Set(requests)]}`);
// no gesture for longer than a browser remembers one, then arrive in the snow
await page.evaluate(() => setTimeout(() => { const d = window.__game.debug; d.place(-68, -49, d.phys.groundAt(-68, -49, 40, 0.4)); }, 7000));
await sleep(11000);
m = await music(page);
check("snow.mp3 starts later without another tap", m.active === "snow" && !deck(m, 1).paused && deck(m, 1).pos > 1, `${m.active} paused=${deck(m, 1).paused} pos=${deck(m, 1).pos.toFixed(1)}`);
await page.evaluate(() => { const d = window.__game.debug; d.place(0, -20, d.phys.groundAt(0, -20, 40, 0.4)); });
await sleep(4000);
m = await music(page);
check("tap unlocks audio and world.mp3 plays", m.state === "running" && !deck(m, 0).paused && deck(m, 0).pos > 1, `${m.state} pos=${deck(m, 0).pos.toFixed(1)}`);
check("sound really comes out of the Web Audio graph", (await level(page)) > -40, `${await level(page)} dBFS`);
const openPause = async () => {
  if (phone) await page.locator('button[aria-label="Pause"]').tap();
  else await page.keyboard.press("Escape");
  await page.waitForSelector("text=Resume");
};
const openAudio = async () => {
  await press(page, "Settings", phone);
  await press(page, "Audio", phone);
};

/* ---- pause ---- */
await openPause();
const g0 = await page.evaluate(() => window.__game.debug.state().t);
const p0 = deck(await music(page), 0).pos;
await sleep(2500);
m = await music(page);
const g1 = await page.evaluate(() => window.__game.debug.state().t);
check("pause: game frozen, music keeps playing so volume can be heard", g1 === g0 && deck(m, 0).pos > p0 + 1.5, `game t ${g0.toFixed(1)}->${g1.toFixed(1)}, music ${p0.toFixed(1)}->${deck(m, 0).pos.toFixed(1)}`);

/* ---- settings ---- */
await openAudio();
const rows = await page.evaluate(() => [...document.querySelectorAll(".tabbody .row label")].map((e) => e.textContent));
check("Audio tab has the four controls", rows.join() === "Music,Music volume,Action sound volume,Mute all", rows.join(", "));
const shown = () => page.evaluate(() => [...document.querySelectorAll(".tabbody output")].map((e) => e.textContent).join(" / "));
check("defaults: music 80%", (await shown()).startsWith("80%"), await shown());
const inside = await page.evaluate(() => [...document.querySelectorAll(".tabbody button")].every((b) => { b.scrollIntoView({ block: "nearest" }); const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
check("all audio buttons reachable on screen", inside);
await page.screenshot({ path: `test-shots/music-settings-${phone ? "phone" : "pc"}.png` });

await press(page, "Music volume down", phone);
await sleep(300);
check("volume down applies instantly and is saved", Math.abs((await gains()).bus - 0.7) < 0.02 && (await stored()).musicVolume === 0.7, `bus=${(await gains()).bus.toFixed(2)}`);
for (let i = 0; i < 7; i++) await press(page, "Music volume down", phone);
await sleep(600);
m = await music(page);
check("0% is silent", (await gains()).bus < 0.005 && (await level(page, 400)) < -80 && (await shown()).startsWith("0%"), `bus=${(await gains()).bus.toFixed(3)}`);
for (let i = 0; i < 10; i++) await press(page, "Music volume up", phone);
await sleep(600);
check("100% is full", Math.abs((await gains()).bus - 1) < 0.02 && (await stored()).musicVolume === 1, `bus=${(await gains()).bus.toFixed(2)}`);

const row = (label) => page.locator(".tabbody .row", { has: page.locator(`label:text-is("${label}")`) });
const pick = async (label, btn) => { const b = row(label).locator(`button:text-is("${btn}")`); phone ? await b.tap() : await b.click(); await sleep(600); };
await pick("Music", "Off");
m = await music(page);
const off = deck(m, 0).pos;
await sleep(1000);
check("Music Off: silent and paused at its position", (await gains()).bus < 0.005 && deck(m, 0).paused && deck(await music(page), 0).pos === off && (await stored()).music === false, `pos=${off.toFixed(2)}`);
check("Music Off leaves action sounds alone", Math.abs((await gains()).sfx - 0.8) < 0.01, `sfx=${(await gains()).sfx}`);
await pick("Music", "On");
m = await music(page);
check("Music On resumes from the same position", !deck(m, 0).paused && deck(m, 0).pos >= off && deck(m, 0).pos < off + 1.5, `${off.toFixed(2)} -> ${deck(m, 0).pos.toFixed(2)}`);

await press(page, "Volume down", phone);
await sleep(300);
check("action sound volume changes effects only", Math.abs((await gains()).sfx - 0.7) < 0.01 && Math.abs((await gains()).bus - 1) < 0.02, JSON.stringify(await gains()));
await pick("Mute all", "Muted");
let g = await gains();
check("Mute all silences music and effects", g.bus < 0.005 && g.sfx === 0 && (await level(page, 400)) < -80, JSON.stringify(g));
await pick("Mute all", "Sound on");
g = await gains();
check("unmute restores both", Math.abs(g.bus - 1) < 0.02 && Math.abs(g.sfx - 0.7) < 0.01 && !deck(await music(page), 0).paused);

/* ---- ducking ---- */
await press(page, "Back", phone);
await press(page, "Resume", phone);
await sleep(1500);
await page.evaluate(() => window.__game.debug.sfx.hit());
await sleep(350);
const d1 = (await music(page)).duck;
await sleep(4000);
const d2 = (await music(page)).duck;
check("loud combat ducks the music, then it recovers", d1 < 0.65 && d2 > 0.95, `during=${d1.toFixed(2)} after=${d2.toFixed(2)}`);
await page.evaluate(() => { window.__game.debug.sfx.step(); window.__game.debug.sfx.pickup(); });
await sleep(300);
check("footsteps and pickups do not duck", (await music(page)).duck > 0.95);

/* ---- loop points: record the output across each join ---- */
await page.evaluate(() => {
  const m = window.__game.debug.music, c = m.ctx;
  const rec = (window.__rec = { on: false, data: [] });
  const sp = c.createScriptProcessor(4096, 1, 1);
  sp.onaudioprocess = (e) => rec.on && rec.data.push(e.inputBuffer.getChannelData(0).slice());
  const mute = c.createGain(); mute.gain.value = 0;
  m.bus.connect(sp).connect(mute).connect(c.destination);
});
async function loopTest(i, name, spot) {
  await page.evaluate(([x, z]) => { const d = window.__game.debug; d.place(x, z, d.phys.groundAt(x, z, 40, 0.4)); }, spot);
  await sleep(4500);
  const before = await music(page);
  await page.evaluate((i) => window.__game.debug.music.seekNearEnd(i, 7), i);
  await sleep(1500);
  await page.evaluate(() => { window.__rec.data.length = 0; window.__rec.on = true; });
  await sleep(9000);
  const r = await page.evaluate(() => {
    window.__rec.on = false;
    const sr = window.__game.debug.music.ctx.sampleRate, all = window.__rec.data.flatMap((b) => Array.from(b));
    const w = Math.round(sr * 0.05), db = [];
    for (let s = 0; s + w <= all.length; s += w) { let q = 0; for (let k = s; k < s + w; k++) q += all[k] * all[k]; db.push(10 * Math.log10(q / w + 1e-12)); }
    let jump = 0, peak = 0;
    for (let k = 1; k < all.length; k++) { jump = Math.max(jump, Math.abs(all[k] - all[k - 1])); peak = Math.max(peak, Math.abs(all[k])); }
    // longest run of near-digital silence
    let run = 0, gap = 0;
    for (const v of all) { run = Math.abs(v) < 1e-4 ? run + 1 : 0; gap = Math.max(gap, run); }
    return { seconds: all.length / sr, min: Math.min(...db), jump, peak, gapMs: (gap / sr) * 1000 };
  });
  const after = await music(page);
  const t = after.tracks[i], old = t.decks[1 - t.cur];
  check(`${name} loops: new pass starts, old deck stops and rewinds`, t.loops === before.tracks[i].loops + 1 && !t.decks[t.cur].paused && t.decks[t.cur].pos < 12 && old.paused && old.pos < 0.1 && t.decks[t.cur].gain > 0.99, `loops=${t.loops} pos=${t.decks[t.cur].pos.toFixed(1)} length=${t.decks[t.cur].duration.toFixed(1)}`);
  check(`${name} join has no silent gap`, r.seconds > 7 && r.gapMs < 10 && r.min > -50, `recorded ${r.seconds.toFixed(1)}s, longest silence ${r.gapMs.toFixed(1)}ms, quietest 50ms ${r.min.toFixed(1)} dBFS, max sample step ${r.jump.toFixed(2)}, peak ${r.peak.toFixed(2)}`);
}
await loopTest(0, "world.mp3", [0, -20]);
await loopTest(1, "snow.mp3", [-68, -49]);
check("snow.mp3 downloaded once the snow was reached", requests.includes("snow.mp3"));

/* ---- app switching (page hidden, then shown) ---- */
const setHidden = (v) => page.evaluate((v) => { Object.defineProperty(document, "hidden", { configurable: true, get: () => v }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (v ? "hidden" : "visible") }); document.dispatchEvent(new Event("visibilitychange")); }, v);
await setHidden(true);
await sleep(600);
m = await music(page);
const h = deck(m, 1).pos;
await sleep(2500);
let m2 = await music(page);
check("app hidden: audio suspended and music paused", m2.state === "suspended" && m2.tracks.every((t) => t.decks.every((d) => d.paused)) && deck(m2, 1).pos === h, `${m2.state} pos=${h.toFixed(2)}`);
await setHidden(false);
await sleep(1500);
m2 = await music(page);
check("return: resumes from the same position", m2.state === "running" && !deck(m2, 1).paused && deck(m2, 1).pos > h && deck(m2, 1).pos < h + 3, `${h.toFixed(2)} -> ${deck(m2, 1).pos.toFixed(2)}`);
if (await page.locator("text=Resume").count()) await press(page, "Resume", phone);
// app switch in the middle of a loop overlap
await page.evaluate(() => window.__game.debug.music.seekNearEnd(1, 2));
await sleep(1100);
await setHidden(true); await sleep(1500); await setHidden(false); await sleep(3000);
m2 = await music(page);
check("app switch during a loop join recovers cleanly", !deck(m2, 1).paused && m2.tracks[1].decks[1 - m2.tracks[1].cur].paused && deck(m2, 1).gain > 0.99, `pos=${deck(m2, 1).pos.toFixed(1)}`);
if (await page.locator("text=Resume").count()) await press(page, "Resume", phone);

/* ---- fullscreen exit ---- */
const wasFull = await page.evaluate(() => !!document.fullscreenElement);
await page.evaluate(() => document.exitFullscreen().catch(() => {}));
await sleep(1500);
const cover = await page.locator("text=Return to fullscreen").count();
const f0 = deck(await music(page), 1).pos;
await sleep(2000);
const f1 = deck(await music(page), 1).pos;
check("fullscreen exit: cover shown, music keeps playing", wasFull && cover > 0 && f1 > f0 + 1, `cover=${cover} ${f0.toFixed(1)}->${f1.toFixed(1)}`);
await press(page, "Return to fullscreen", phone);
await sleep(1500);
check("back to fullscreen: still one track, still playing", await page.evaluate(() => !!document.fullscreenElement) && !deck(await music(page), 1).paused && deck(await music(page), 0).paused);

/* ---- saved across a reload ---- */
await page.evaluate(() => window.__game.save());
const want = await stored();
await page.reload();
await page.waitForSelector(".screen.title");
if (phone) await page.locator(".screen.title").tap(); else await page.keyboard.press("Enter");
await sleep(5000);
g = await gains();
await press(page, "Settings", phone);
await press(page, "Audio", phone);
check("settings survive a reload (UI and sound)", (await shown()) === "100% / 70%" && Math.abs(g.bus - 1) < 0.02 && want.musicVolume === 1, `${await shown()} bus=${g.bus.toFixed(2)}`);
await press(page, "Reset to default", phone);
await sleep(600);
check("reset to default returns music to on, 80%", (await shown()) === "80% / 80%" && (await stored()).music === true && Math.abs((await gains()).bus - 0.8) < 0.02);
check("no page errors", !errors.length, errors.slice(0, 3).join(" | "));
await browser.close();
await server.close();
console.log(failed ? `${failed} FAILED` : "ALL PASSED");

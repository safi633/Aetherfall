// A save and settings written by the build from before this change must load unchanged.
// Run: node tests/music-compat.mjs <folder with the old test build>   (then the new build in dist-test)
import { serve, open, music, sleep, press, startGame, ok, failed } from "./music-lib.mjs";
const read = (page) => page.evaluate(() => ({ save: localStorage.getItem("aetherfall.save.v2"), set: localStorage.getItem("aetherfall.settings.v2") }));

let server = await serve(process.argv[2]);
let { browser, page } = await open(server.url);
await startGame(page);
await page.evaluate(() => { const d = window.__game.debug; d.place(-50, -45, d.phys.groundAt(-50, -45, 40, 0.4)); });
await sleep(1500);
await page.evaluate(() => window.__game.save());
const old = await read(page);
old.set = JSON.stringify({ ...JSON.parse(old.set), quality: "low", fps: 30, volume: 0.4, sens: 1.7, invertY: true });
await browser.close();
await server.close();
ok("old build wrote a save and settings without music keys", !!old.save && !/music/.test(old.set), `save ${old.save?.length} chars`);

server = await serve("dist-test");
({ browser, page } = await open(server.url, { init: `if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("aetherfall.save.v2", ${JSON.stringify(old.save)}); localStorage.setItem("aetherfall.settings.v2", ${JSON.stringify(old.set)}); }` }));
await page.keyboard.press("Enter");
await sleep(1500);
await press(page, "Continue");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await sleep(5000);
const s = await page.evaluate(() => window.__game.debug.state()), was = JSON.parse(old.save), m = await music(page);
ok("old save continues at the saved place", Math.hypot(s.x - was.x, s.z - was.z) < 1, `saved (${was.x.toFixed(1)},${was.z.toFixed(1)}) loaded (${s.x.toFixed(1)},${s.z.toFixed(1)})`);
ok("loading a save in the snow plays snow.mp3", m.active === "snow" && m.tracks[1].gain > 0.1 && m.tracks[0].gain < 0.05, `${m.active} gain=${m.tracks[1].gain.toFixed(2)}`);
await page.keyboard.press("Escape");
await press(page, "Settings");
await press(page, "Audio");
const shown = await page.evaluate(() => [...document.querySelectorAll(".tabbody output")].map((e) => e.textContent).join(" / "));
ok("old settings keep their values; music defaults to 80%", shown === "80% / 40%", shown);
await press(page, "Music volume down");
const now = JSON.parse((await read(page)).set);
ok("and they are all saved together", now.sens === 1.7 && now.invertY === true && now.volume === 0.4 && now.music === true && now.musicVolume === 0.7, `sens=${now.sens} invertY=${now.invertY} volume=${now.volume} music=${now.music} musicVolume=${now.musicVolume}`);
await browser.close();

await server.close();
console.log(failed ? `${failed} FAILED` : "ALL PASSED");

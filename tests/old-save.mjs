// A save made by an older build (no boat data) must still Continue. usage: node tests/old-save.mjs <old dist-test> <new dist-test>
import { start, newGame } from "./probe.mjs";
const [oldDir, newDir] = process.argv.slice(2);
const a = await start(oldDir, "low", { width: 160, height: 80 });
await newGame(a.page);
const save = await a.page.evaluate(() => { const d = window.__game.debug; d.place(10, 20, 1, 0); d.step(30); window.__game.setMode("pause"); return localStorage.getItem("aetherfall.save.v2"); });
await a.close();
const b = await start(newDir, "low", { width: 160, height: 80 });
await b.page.evaluate((v) => localStorage.setItem("aetherfall.save.v2", v), save);
await b.page.reload();
await b.page.waitForSelector(".screen.title");
await b.page.evaluate(() => window.__game.debug.setHeadless(true));
await b.page.keyboard.press("Enter");
await b.page.waitForSelector(".menu .item");
await b.page.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Continue").click());
await b.page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 300 });
const s = await b.page.evaluate(() => ({ ...window.__game.debug.state(), driven: window.__game.debug.ships.driven }));
console.log(!save.includes("boats") && Math.hypot(s.x - 10, s.z - 20) < 3 && s.driven === -1 && !b.errors.length ? "PASS" : "FAIL", "old save continues at", s.x.toFixed(1), s.z.toFixed(1), b.errors.slice(0, 2).join(" | "));
await b.close();

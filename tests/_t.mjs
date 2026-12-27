// A hostile save and settings in a fresh browser: node tests/tamper.mjs
import { open } from "./lib.mjs";
const raw = JSON.stringify({ v: 2, x: 9999, y: 1, z: 1, hp: -5, seals: "<img src=x onerror=alert(1)>", chests: {}, places: [["x"]], seen: 5, checkpoint: {} });
const T0 = Date.now();
const { browser, page, errors } = await open({ width: 480, height: 270, init: `if(!sessionStorage.x){sessionStorage.x=1;localStorage.setItem("aetherfall.save.v2", ${JSON.stringify(raw)});localStorage.setItem("aetherfall.settings.v2", JSON.stringify({quality:"low",fps:30,hero:{},hud:"x",bindings:{jump:5},volume:1e9}));}` });
await page.evaluate(() => window.__game.debug.setHeadless(true)); console.log("t", (Date.now() - T0) / 1000);
await page.keyboard.press("Enter"); console.log("t", (Date.now() - T0) / 1000);
await page.click('.menu .item:has-text("Continue")'); console.log("t", (Date.now() - T0) / 1000);
await page.waitForFunction(() => window.__game.debug.state().mode === "play"); console.log("t", (Date.now() - T0) / 1000);
const s = await page.evaluate(() => (window.__game.debug.step(60), window.__game.debug.state()));
console.log("state", JSON.stringify(s), (Date.now() - T0) / 1000);
const ok = Math.abs(s.x) <= 250 && s.hp >= 1 && s.hp <= 100 && Number.isFinite(s.y) && errors.length === 0;
console.log(`${ok ? "PASS" : "FAIL"} | hostile save and settings never crash | x=${s.x.toFixed(0)} hp=${s.hp.toFixed(0)} errors=${errors.length}`);
await browser.close();

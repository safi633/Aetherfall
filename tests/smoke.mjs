// Quick load + screenshot pass: node tests/smoke.mjs
import { open, shot } from "./lib.mjs";
const t0 = Date.now();
const { browser, page, errors } = await open({ width: 960, height: 540, quality: "low" });
console.log("loaded s", (Date.now() - t0) / 1000);
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.waitForSelector(".selector");
await page.waitForTimeout(2500);
await shot(page, "shots/selector.png");
await page.click('.selector .btn.primary');
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
const info = await page.evaluate(() => {
  const d = window.__game.debug;
  d.setHeadless(false);
  return { tris: d.heroTris(), mem: d.memory(), map: window.__game.mapData().image.toDataURL() };
});
console.log("hero tris", info.tris, info.mem);
(await import("fs")).writeFileSync("shots/map.png", Buffer.from(info.map.split(",")[1], "base64"));
await page.waitForTimeout(4000);
await shot(page, "shots/start.png");
console.log(await page.evaluate(() => window.__game.info()));
console.log("errors", errors.slice(0, 6));
await browser.close();

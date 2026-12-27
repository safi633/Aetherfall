// Front / side / back renders of every hero through the real selector: node tests/turnaround.mjs
import { open, shot } from "./lib.mjs";
const { browser, page, errors } = await open({ width: 960, height: 600, quality: "low" });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("Character")');
await page.waitForSelector(".selector");
const png = [];
for (const name of ["valkyrie", "legion"]) {
  for (const [view, a] of [["front", 0], ["side", 1.5708], ["back", 3.1416], ["three", -0.65]]) {
    await page.evaluate((a) => { window.__spin.angle = a; window.__spin.drag = 0; }, a);
    await page.waitForTimeout(900);
    png.push((await page.locator(".selector .preview").screenshot({ timeout: 100000 })).toString("base64"));
  }
  await page.click('button[aria-label="Next character"]');
}
const p = await browser.newPage({ viewport: { width: 1480, height: 880 } });
await p.setContent(`<body style="margin:0;background:#444;display:grid;grid-template-columns:repeat(4,370px)">${png.map((d) => `<img width=370 src="data:image/png;base64,${d}">`).join("")}</body>`);
await shot(p, "shots/turnaround.png");
console.log("errors", errors.slice(0, 4));
await browser.close();

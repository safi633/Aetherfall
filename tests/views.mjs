// Screenshot staging (free camera). usage: node tests/views.mjs name fromx,y,z tox,y,z [tod] ...
import { open, shot } from "./lib.mjs";
import { mkdirSync } from "fs";
mkdirSync("test-shots", { recursive: true });
const list = JSON.parse(process.argv[2]);
const { browser, page, errors } = await open({ width: 640, height: 360, quality: process.env.Q || "low" });
console.log("loaded");
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.click(".selector .btn.primary, .selector .primary");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
await page.addStyleTag({ content: ".hud,.touch{display:none}" });
for (const [name, from, to, tod = 0.42, hero] of list) {
  const info = await page.evaluate(([from, to, tod, hero]) => {
    const D = window.__game.debug;
    D.setPeaceful(true);
    D.setTime(tod);
    const [hx, hz] = hero ?? [from[0], from[2]];
    D.place(hx, hz, D.phys.groundAt(hx, hz, -100, 0) + 0.2, 0);
    D.step(30);
    D.shoot(from, to);
    D.shoot(from, to);
    return window.__game.info();
  }, [from, to, tod, hero]);
  await shot(page, `test-shots/${name}.png`);
  console.log(name, "calls", info.calls, "tris", info.triangles);
}
console.log("errors", errors.slice(0, 4));
await browser.close();

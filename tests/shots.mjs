// Screenshot pass: sky in all directions, water, underwater, interiors and presets, with draw-call counts.
import { open, shot } from "./lib.mjs";
import { mkdirSync } from "fs";
mkdirSync("test-shots", { recursive: true });
const set = process.argv[2] ?? "sky";
const { browser, page, errors } = await open({ width: 480, height: 270, quality: set === "low" ? "low" : "medium" });
await page.keyboard.press("Enter");
await page.waitForSelector(".menu");
await page.click('.menu .item:has-text("New Game")');
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
await page.evaluate(() => { window.__game.debug.setPeaceful(true); window.__game.debug.setHeadless(true); });
await page.addStyleTag({ content: ".hud{display:none}" });
const take = async (name, [x, z, y], yaw, pitch) => {
  const info = await page.evaluate(([x, z, y, yaw, pitch]) => {
    const D = window.__game.debug;
    D.place(x, z, y, yaw);
    D.step(40);
    D.setView(yaw, pitch);
    D.redraw();
    D.redraw();
    return window.__game.info();
  }, [x, z, y, yaw, pitch]);
  await shot(page, `test-shots/${name}.png`);
  console.log(name, "draw calls", info.calls, "triangles", info.triangles);
};
if (set === "sky" || set === "low") {
  const edge = [31, -14.4, 18]; // south edge of the Skyreach isle
  for (let i = 0; i < (set === "low" ? 1 : 8); i++) await take(`${set}-dir${i * 45}`, [0, 42, 0], (i * Math.PI) / 4, 0.12);
  await take(`${set}-up`, [0, 42, 0], 0, 1.48);
  await take(`${set}-down-off-isle`, edge, Math.PI, -1.39);
  if (set === "low") {
    await take("low-water", [24, 38, 0], Math.PI / 2, -0.2);
    await take("low-under-up", [44, 38, -5], 1.5, 1.1);
  }
} else {
  await take("start", [0, 42, 0], 0, -0.1);
  await take("water-shore", [25, 34, 0], 1.75, -0.22);
  await take("water-surface", [44, 36, -3], 0.4, -0.05);
  await take("underwater", [44, 38, -6], 1.5, 0.35);
  await take("hall", [2.6, -18.5, 6], -0.5, 0.0);
  await take("stairs", [-5, -19.5, 6], -0.7, 0.15);
}
console.log("errors", errors.slice(0, 3));
await browser.close();

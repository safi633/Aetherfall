// One browser at a time: node tests/r3.mjs <scenario...>
import { open, shot } from "./lib.mjs";
const want = process.argv.slice(2);
const t0 = Date.now();
const { browser, page, errors } = await open({ width: 480, height: 270, quality: process.env.Q });
const loadS = (Date.now() - t0) / 1000;
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(3000);
const press = (text) => page.evaluate((text) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === text)?.click(), text);
await press("New Game");
await page.waitForTimeout(6000);
await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
console.log("load s", loadS);
await page.waitForTimeout(5000);
const out = {};
/** Stage a view, draw it once with the real pipeline, save the canvas. */
globalThis.view = async (name, from, to, setup) => {
  const url = await page.evaluate(([from, to, setup]) => {
    const d = window.__game.debug;
    if (setup) new Function("d", setup)(d);
    d.step(2);
    d.shoot(from, to);
    return { u: document.querySelector("canvas").toDataURL("image/jpeg", 0.85), i: window.__game.info() };
  }, [from, to, setup]);
  (await import("fs")).writeFileSync(`shots/${name}.jpg`, Buffer.from(url.u.split(",")[1], "base64"));
  if (errors.length) console.log([...new Set(errors)].slice(0, 4).join("\n").slice(0, 2500));
  console.log((Date.now() - t0) / 1000, name, "calls", url.i.calls, "tris", url.i.triangles, "errors", errors.length);
};
for (const s of want) await (await import(`./scen/${s}.mjs`)).default({ page, shot, errors, view: globalThis.view });
console.log("errors", [...new Set(errors)].slice(0, 5));
await browser.close();

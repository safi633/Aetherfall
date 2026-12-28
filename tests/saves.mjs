// Damaged and hostile save data must never stop the game from starting. usage: node tests/saves.mjs
import { open } from "./lib.mjs";
const CASES = {
  "not JSON": "{{{{",
  "truncated": '{"v":2,"x":1,"y":',
  "null": "null",
  "array": "[1,2,3]",
  "huge": '{"v":2,"seen":"' + "1".repeat(200000) + '"}',
  "wrong types": JSON.stringify({ v: 2, x: "a", y: null, z: {}, hp: "NaN", seals: 7, chests: "x", places: {}, seen: [], checkpoint: 3 }),
  "out of range": JSON.stringify({ v: 2, x: 1e308, y: -1e308, z: 1e9, hp: -1e9, stamina: 1e9, seals: [99, -1], checkpoint: { x: 1e9, y: 1e9, z: 1e9 } }),
  "markup and prototype keys": '{"v":2,"__proto__":{"polluted":1},"constructor":{"x":1},"places":["<img src=x onerror=alert(1)>"],"seals":["__proto__"]}',
};
const { browser, page, errors } = await open({ width: 320, height: 180 });
let fails = 0;
for (const [name, raw] of Object.entries(CASES)) {
  errors.length = 0;
  let ok = false, info = "";
  try {
    await page.evaluate((raw) => { localStorage.setItem("aetherfall.save.v2", raw); localStorage.setItem("aetherfall.settings.v2", raw); }, raw);
    await page.reload();
    await page.waitForSelector(".screen.title", { timeout: 150000 });
    await page.evaluate(() => window.__game.debug.setHeadless(true));
    await page.keyboard.press("Enter"); await page.waitForTimeout(600);
    const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Continue" && !b.disabled) || [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "New Game"); b?.click(); return b?.textContent.trim(); });
    if (clicked === "New Game") { await page.waitForTimeout(1500); await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Select")?.click()); }
    await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 300, timeout: 30000 });
    const s = await page.evaluate(() => (window.__game.debug.step(60), { ...window.__game.debug.state(), polluted: {}.polluted }));
    ok = [s.x, s.y, s.z, s.hp].every(Number.isFinite) && Math.abs(s.x) <= 260 && s.hp >= 0 && s.hp <= 100 && !s.polluted && errors.length === 0;
    info = `via ${clicked}, hp=${s.hp.toFixed(0)} at ${s.x.toFixed(0)},${s.z.toFixed(0)} ${errors[0]?.slice(0, 120) ?? ""}`;
  } catch (e) {
    info = e.message.slice(0, 200);
  }
  if (!ok) fails++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${info}`);
}
console.log(`saves: ${fails} failed`);
await browser.close();

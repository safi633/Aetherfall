// Side-view frame sequences of the cape (rendered). usage: node tests/cape-shots.mjs [hero] [out]
import { open } from "./lib.mjs";
import { fileURLToPath } from "url";
import fs from "fs";
const hero = process.argv[2] || "knight", out = process.argv[3] || `shots/cape-${hero}.jpg`;
const { browser, page, errors } = await open({
  width: 640, height: 360,
  init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "medium", fps: 30, hero: "${hero}" }))`,
});
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(1000);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game");
await page.waitForTimeout(2500);
await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.addScriptTag({ path: fileURLToPath(new URL("./bot-driver.js", import.meta.url)) });
await page.addStyleTag({ content: "#root > * > :not(canvas) { visibility: hidden !important }" });
const CASES = {
  idle: { at: [2, 52], every: 0.5 },
  sprint: { at: [2, 52], keys: ["ShiftLeft", "KeyW"], every: 0.25 },
  "turn back": { at: [2, 52], keys: ["ShiftLeft", "KeyW"], every: 0.12, lead: 1, then: ["ShiftLeft", "KeyS"] },
  "long fall": { at: [2, 52], y: 70, every: 0.45 },
  swim: { at: [186, 20], y: -0.5, keys: ["KeyW"], every: 0.3, lead: 2 },
};
const rows = [];
for (const [name, c] of Object.entries(CASES)) {
  const shots = [];
  await page.evaluate((c) => {
    const d = window.__game.debug, b = window.bot;
    b.releaseAll(); d.setPeaceful(true);
    d.place(c.at[0], c.at[1], c.y ?? d.phys.groundAt(c.at[0], c.at[1], 30, 0.4), 0);
    (c.keys || []).forEach((k) => b.key(k, true));
    for (let i = 0; i < 60 * (c.lead ?? 0.4); i++) d.capeFrame(1 / 60);
    if (c.then) { b.releaseAll(); c.then.forEach((k) => b.key(k, true)); }
  }, c);
  for (let n = 0; n < 4; n++) {
    await page.evaluate((c) => {
      const d = window.__game.debug;
      for (let i = 0; i < Math.round(60 * c.every); i++) d.capeFrame(1 / 60);
      const s = d.state(), rx = Math.cos(s.face), rz = Math.sin(s.face);
      const bx = -Math.sin(s.face), bz = Math.cos(s.face);
      d.shoot([s.x + rx * 1.9 + bx * 2.3, s.y + (s.swimming ? 3.2 : 1.9), s.z + rz * 1.9 + bz * 2.3], [s.x, s.y + (s.swimming ? 0.6 : 0.85), s.z]);
    }, c);
    shots.push((await page.screenshot({ clip: { x: 170, y: 30, width: 300, height: 320 }, timeout: 150000 })).toString("base64"));
  }
  rows.push({ name, shots });
  console.log("shot", name);
}
const data = await page.evaluate(async (rows) => {
  const c = document.createElement("canvas");
  c.width = 4 * 225; c.height = rows.length * 240;
  const g = c.getContext("2d");
  for (let r = 0; r < rows.length; r++) {
    for (let i = 0; i < 4; i++) {
      const im = new Image(); im.src = "data:image/png;base64," + rows[r].shots[i]; await im.decode();
      g.drawImage(im, i * 225, r * 240, 225, 240);
    }
    g.fillStyle = "#fff"; g.font = "16px sans-serif"; g.fillText(rows[r].name, 6, r * 240 + 18);
  }
  return c.toDataURL("image/jpeg", 0.8);
}, rows);
fs.mkdirSync("shots", { recursive: true });
fs.writeFileSync(out, Buffer.from(data.split(",")[1], "base64"));
console.log(out, "errors", [...new Set(errors)].slice(0, 3));
await browser.close();

// Title, menu, fullscreen cover, settings and Edit HUD with mouse (PC) or touch (phone).
// usage: node tests/stage2ui.mjs pc|phone
import { open } from "./lib.mjs";
const phone = process.argv[2] === "phone";
const { browser, page, errors, ctx } = await open({ phone, width: phone ? 740 : 800, height: phone ? 360 : 450, init: () => localStorage.getItem("aetherfall.settings.v2") || localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "low", fps: 30 })) });
const ok = (n, p, i = "") => console.log(`R ${p ? "PASS" : "FAIL"} ${phone ? "phone" : "pc"}: ${n} ${i}`);
const wait = (ms) => page.waitForTimeout(ms);
await page.evaluate(() => window.__game.debug.setHeadless(true));
const tap = async (text) => { const el = page.locator("button", { hasText: new RegExp(`^${text}$`) }).first(); if (phone) await el.tap(); else await el.click(); await wait(500); };
ok("title says Tap to start", /tap to start|press any key|click to start/i.test(await page.evaluate(() => document.body.innerText)));
if (phone) await page.locator(".screen.title").tap(); else await page.keyboard.press("Enter");
await wait(900);
ok("goes fullscreen", await page.evaluate(() => !!document.fullscreenElement));
const items = await page.evaluate(() => [...document.querySelectorAll(".menu .item")].map((e) => e.textContent.trim()));
ok("menu entries", ["New Game", "Character", "Settings", "Controls"].every((t) => items.includes(t)), items.join(" | "));
await page.evaluate(() => document.exitFullscreen()); await page.waitForSelector(".cover", { timeout: 10000 }).catch(() => {});
ok("Return to fullscreen cover", /return to fullscreen/i.test(await page.evaluate(() => document.body.innerText)));
await tap("Return to Fullscreen").catch(async () => { await page.locator("button", { hasText: /fullscreen/i }).first().click(); await wait(500); });
await tap("New Game"); await wait(1500); await tap("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await wait(800);
if (phone) await page.locator('button[aria-label="Pause"]').tap(); else await page.keyboard.press("Escape");
await wait(900);
await tap("Settings");
const tabs = await page.evaluate(() => [...document.querySelectorAll(".tabs button")].map((e) => e.textContent.trim()));
ok("settings tabs", ["Controls", "HUD", "Graphics", "Audio"].every((t) => tabs.includes(t)), tabs.join(" "));
await tap("Graphics");
const gfx = await page.evaluate(() => document.querySelector("section").innerText.replace(/\s+/g, " "));
ok("quality, FPS, Battery Saver, shake, flashes", ["Low", "Medium", "High", "30 FPS", "60 FPS", "Battery Saver", "Camera shake", "Reduce flashes"].every((t) => gfx.includes(t)));
const styles = await page.evaluate(() => [...document.querySelectorAll("button")].map((b) => { const s = getComputedStyle(b), g = getComputedStyle(b, "::before"); return { u: s.textDecorationLine, bg: s.backgroundImage, glow: g.backgroundImage.includes("radial") }; }));
ok("buttons: no underline, light behind text", styles.every((s) => s.u === "none" && s.glow && s.bg === "none"), `${styles.length} buttons`);
if (!phone) await page.screenshot({ path: "shots/settings-pc.jpg" });
await tap("HUD"); await tap("Edit HUD");
const id = phone ? "attack" : "minimap";
const box = () => page.locator(`[data-hud="${id}"]`).boundingBox();
const b0 = await box();
const cdp = await ctx.newCDPSession(page);
const drag = async (x0, y0, x1, y1) => {
  if (phone) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0, id: 1 }] });
    for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + ((x1 - x0) * i) / 8, y: y0 + ((y1 - y0) * i) / 8, id: 1 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else { await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 8 }); await page.mouse.up(); }
  await wait(500);
};
const c = (b) => [b.x + b.width / 2, b.y + b.height / 2];
const [x, y] = c(b0), to = phone ? [x - 170, y - 90] : [x - 260, y + 120];
await drag(x, y, ...to);
const b1 = await box();
ok("drag moves an element", Math.hypot(b1.x - b0.x, b1.y - b0.y) > 80, `${b0.x.toFixed(0)},${b0.y.toFixed(0)} -> ${b1.x.toFixed(0)},${b1.y.toFixed(0)}`);
const h = await page.locator(`[data-hud="${id}"] .handle`).boundingBox();
await drag(...c(h), c(h)[0] + 30, c(h)[1] + 30);
const b2 = await box();
ok("corner handle resizes", b2.width > b1.width + 6, `${b1.width.toFixed(0)} -> ${b2.width.toFixed(0)}`);
await page.screenshot({ path: `shots/hud-edit-${phone ? "phone" : "pc"}.jpg` });
ok("no sliders", (await page.locator('.editor input[type="range"]').count()) === 0);
if (phone) ok("Attack is locked visible", await page.locator("button", { hasText: /^Hide$/ }).isDisabled());
else { await tap("Hide"); ok("hide toggles", await page.locator("button", { hasText: /^Show$/ }).count() === 1); await tap("Show"); }
await tap("Save");
const saved = await page.evaluate((id) => Object.values(JSON.parse(localStorage.getItem("aetherfall.settings.v2")).hud).map((l) => l[id]).find(Boolean), id);
ok("layout is saved", !!saved && saved.s > 1, JSON.stringify(saved));
console.log("errors", [...new Set(errors)].slice(0, 3));
await browser.close();

// UI bots: every button and setting, at a desktop and a phone size. Usage: node tests/ui.mjs [desktop|phone]
import { open, shot } from "./lib.mjs";
import { mkdirSync } from "fs";
const phone = process.argv[2] === "phone";
mkdirSync("test-shots", { recursive: true });
const results = [];
const check = (name, pass, note = "") => {
  results.push(!!pass);
  console.log(`${pass ? "PASS" : "FAIL"} | ${phone ? "phone" : "desktop"} | ${name}${note ? " | " + note : ""}`);
};
const { browser, ctx, page, errors } = await open(phone ? { phone, width: 844, height: 390, quality: "low" } : { width: 960, height: 540, quality: "low" });
page.setDefaultTimeout(9000);
const press = (sel) => (phone ? page.tap(sel) : page.click(sel));
const btn = (t) => press(`button:has-text("${t}")`);
const has = (sel) => page.locator(sel).count().then((n) => n > 0);
const title = () => page.evaluate(() => document.querySelector(".panel h2")?.textContent ?? "");
const state = () => page.evaluate(() => window.__game.debug.state());
const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem("aetherfall.settings.v2")));
const wait = (ms = 250) => page.waitForTimeout(ms);
const draw = async (name) => {
  await page.evaluate(() => window.__game.debug.setHeadless(false));
  await wait(700);
  await shot(page, `test-shots/${phone ? "phone" : "desktop"}-${name}.png`);
  await page.evaluate(() => window.__game.debug.setHeadless(true));
};
async function step(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(name, false, e.message.split("\n").slice(0, 3).join(" ").slice(0, 300));
  }
}

await step("title → fullscreen → menu", async () => {
  await draw("title");
  if (phone) await page.tap(".screen.title");
  else await page.keyboard.press("Enter");
  await page.waitForSelector(".menu");
  await page.waitForFunction(() => !!document.fullscreenElement);
  await page.waitForSelector(".cover", { state: "detached" }).catch(() => {});
  check("title press requests fullscreen and shows the menu", !(await has(".cover")));
  check("Continue hidden without a save; New Game highlighted", !(await has('.menu button:has-text("Continue")')) && (await page.locator(".menu .item.active").textContent()) === "New Game");
  await draw("menu");
  // software rendering is very slow: draw only for screenshots from here on
  await page.evaluate(() => window.__game.debug.setHeadless(true));
});
await step("menu keyboard", async () => {
  if (phone) return;
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  check("arrow keys move the menu selection", (await page.locator(".menu .item.active").textContent()) === "Settings");
  await page.keyboard.press("Enter");
  check("Enter activates the selection", (await title()) === "Settings");
  await page.keyboard.press("Escape");
  await page.waitForSelector(".menu");
  check("Esc goes back one level", true);
});
await step("menu buttons", async () => {
  await btn("Credits");
  check("Credits opens", (await title()) === "Credits");
  await press('[aria-label="Close"]');
  check("Credits close button", await has(".menu"));
  await btn("Controls");
  check("Controls opens", (await title()) === "Controls");
  await press('[aria-label="Back"]');
  check("Controls back button", await has(".menu"));
});
await step("character selector", async () => {
  await btn("Character");
  const name = () => page.locator(".selector output").getAttribute("data-hero");
  check("selector opens with the saved hero", (await name()) === "valkyrie");
  await press('[aria-label="Next character"]');
  check("next button changes hero", (await name()) === "legion");
  if (!phone) {
    await wait(200);
    await page.keyboard.press("ArrowRight");
    check("keyboard changes hero", (await name()) === "knight");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Enter");
  } else await press(".selector .btn.primary");
  await page.waitForSelector(".menu");
  check("Select saves the choice", (await settings()).hero === "legion");
  await btn("Character");
  await press('[aria-label="Next character"]');
  await press('.selector button:has-text("Back")');
  check("Back leaves the choice unchanged", (await settings()).hero === "legion" && (await has(".menu")));
});
await step("settings tabs", async () => {
  await btn("Settings");
  await btn("Controls");
  await press('[aria-label="Sensitivity up"]');
  check("sensitivity plus", (await settings()).sens === 1.1);
  await press('[aria-label="Sensitivity down"]');
  await press('[aria-label="Sensitivity down"]');
  check("sensitivity minus", (await settings()).sens === 0.9);
  await page.locator('.row:has-text("Invert vertical") button:has-text("On")').click();
  check("invert look", (await settings()).invertY === true);
  await page.locator('.row:has-text("Sprint") button:has-text("Toggle")').first().click();
  check("sprint toggle", (await settings()).sprintToggle === true);
  if (!phone) {
    await press('[data-bind="interact"]');
    await wait(150);
    await page.keyboard.press("KeyG");
    check("rebind a key", (await settings()).bindings.interact === "KeyG");
    await press('[data-bind="leap"]');
    await wait(150);
    await page.keyboard.press("Space");
    const b = (await settings()).bindings;
    check("rebinding onto a used key swaps them", b.leap === "Space" && b.jump === "KeyF");
  }
  await draw("settings");
  await btn("Graphics");
  for (const q of ["Medium", "High", "Low"]) {
    await btn(q);
    await wait(200);
    check(`quality ${q}`, (await settings()).quality === q.toLowerCase());
  }
  await btn("60 FPS");
  check("60 FPS", (await settings()).fps === 60);
  await btn("30 FPS");
  check("30 FPS", (await settings()).fps === 30);
  await page.locator('.row:has-text("Camera shake") button:has-text("Off")').click();
  check("camera shake off", (await settings()).shake === false);
  await page.locator('.row:has-text("Blood effects") button:has-text("Off")').click();
  check("blood toggle", (await settings()).blood === false);
  await page.locator('.row:has-text("Minimap rotation") button:has-text("Rotate")').click();
  check("minimap rotation toggle", (await settings()).mapRotate === true);
  await btn("Audio");
  await press('[aria-label="Volume down"]');
  check("volume", Math.abs((await settings()).volume - 0.7) < 0.01);
  await btn("Muted");
  check("mute", (await settings()).mute === true);
  await btn("Reset to default");
  const d = await settings();
  check("reset to default", d.sens === 1 && !d.mute && !d.invertY && d.bindings.interact === "KeyE" && d.fps === 60);
  await btn("Graphics");
  await btn("Low");
  await press('[aria-label="Back"]');
});
await step("new game", async () => {
  await page.evaluate(() => window.__game.debug.setHeadless(true));
  await btn("New Game");
  await press(".selector .btn.primary");
  await page.waitForFunction(() => window.__game.debug.state().mode === "play");
  await page.evaluate(() => window.__game.debug.setPeaceful(true));
  await wait(500);
  check("New Game starts play", await has(".hi-health"));
  await draw("hud");
});

if (!phone) {
  await step("pointer lock and Alt", async () => {
    await page.mouse.click(480, 260);
    await wait(300);
    check("click captures the mouse", await page.evaluate(() => !!document.pointerLockElement));
    await page.keyboard.down("Alt");
    await wait(200);
    check("holding Alt frees the cursor", await page.evaluate(() => !document.pointerLockElement) && (await title()) === "");
    await press("button.minimap");
    await page.keyboard.up("Alt");
    check("minimap click opens the full map", (await title()) === "Realm map");
  });
} else await step("minimap tap", async () => {
  await press("button.minimap");
  check("minimap tap opens the full map", (await title()) === "Realm map");
});
await step("map", async () => {
  const z0 = await page.getAttribute(".fullmap canvas", "data-zoom");
  await press('[aria-label="Zoom in"]');
  check("map zoom in", Number(await page.getAttribute(".fullmap canvas", "data-zoom")) > Number(z0));
  await press('[aria-label="Zoom out"]');
  const before = await page.locator(".fullmap canvas").screenshot();
  const box = await page.locator(".fullmap canvas").boundingBox();
  if (phone) {
    const cdp = await ctx.newCDPSession(page);
    const pt = (x, y) => [{ x, y, id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(box.x + 200, box.y + 100) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(box.x + 300, box.y + 150) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(box.x + 300, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 420, box.y + 260, { steps: 4 });
    await page.mouse.up();
  }
  await wait(200);
  check("map pans", !before.equals(await page.locator(".fullmap canvas").screenshot()));
  await press('[aria-label="Centre on player"]');
  await draw("map");
  await press('[aria-label="Close"]');
  check("map close returns to the game", (await title()) === "" && (await state()).mode === "play");
  await press('button.round[aria-label="Map"]').catch(async () => {
    await page.keyboard.down("Alt");
    await press('button.round[aria-label="Map"]');
    await page.keyboard.up("Alt");
  });
  check("map button", (await title()) === "Realm map");
  if (!phone) {
    await page.keyboard.press("KeyM");
    check("M closes the map", (await title()) === "");
    await page.keyboard.press("KeyM");
    check("M opens the map", (await title()) === "Realm map");
    await page.keyboard.press("Escape");
  } else await press('[aria-label="Close"]');
});
await step("pause", async () => {
  if (!phone) await page.keyboard.down("Alt");
  await press('button[aria-label="Pause"]');
  if (!phone) await page.keyboard.up("Alt");
  check("pause button", (await title()) === "Paused");
  await page.evaluate(() => window.__game.debug.setHeadless(false));
  const a = await state();
  await wait(1500);
  const b = await state();
  check("pause freezes time and cooldowns", a.mode === "pause" && a.t === b.t && a.blastCd === b.blastCd);
  await draw("pause");
  await btn("Resume");
  check("Resume", (await title()) === "" && (await state()).mode === "play");
  if (!phone) {
    await page.keyboard.press("Escape");
    check("Esc pauses", (await title()) === "Paused");
    await page.keyboard.press("Escape");
    check("Esc resumes", (await title()) === "");
    await page.keyboard.press("Escape");
  } else await press('button[aria-label="Pause"]');
  await btn("Map");
  check("pause → Map", (await title()) === "Realm map");
  await press('[aria-label="Close"]');
  if (!phone) await page.keyboard.press("Escape");
  else await press('button[aria-label="Pause"]');
  await btn("Settings");
  check("pause → Settings", (await title()) === "Settings");
  await press('[aria-label="Back"]');
  check("Settings back → pause", (await title()) === "Paused");
  await btn("Controls");
  check("pause → Controls", (await title()) === "Controls");
  await press('[aria-label="Back"]');
  await btn("Restart");
  check("Restart asks first", (await title()) === "Are you sure?");
  await btn("Cancel");
  check("Cancel returns to pause", (await title()) === "Paused");
});
await step("fullscreen loss", async () => {
  await btn("Resume");
  await page.evaluate(() => document.exitFullscreen());
  await page.waitForSelector(".cover");
  await wait(300);
  check("leaving fullscreen pauses and covers the game", (await state()).mode === "pause" && (await has('button:has-text("Return to fullscreen")')));
  await draw("cover");
  await btn("Return to fullscreen");
  await page.waitForSelector(".cover", { state: "detached" });
  check("Return to fullscreen restores, game stays paused", (await title()) === "Paused");
});
await step("edit HUD", async () => {
  await btn("Settings");
  await btn("HUD");
  await btn("Edit HUD");
  await page.waitForSelector(".editbar");
  const id = phone ? "leap" : "ability";
  const el = page.locator(`[data-hud="${id}"]`);
  const b0 = await el.boundingBox();
  const drag = async (x0, y0, x1, y1) => {
    if (phone) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0, id: 1 }] });
      for (let i = 1; i <= 4; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + ((x1 - x0) * i) / 4, y: y0 + ((y1 - y0) * i) / 4, id: 1 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      await page.mouse.move(x1, y1, { steps: 5 });
      await page.mouse.up();
    }
    await wait(200);
  };
  const tx = phone ? 520 : 700, ty = phone ? 80 : 300;
  await drag(b0.x + b0.width / 2, b0.y + b0.height / 2, tx, ty);
  const b1 = await el.boundingBox();
  check("drag moves a HUD element", Math.hypot(b1.x + b1.width / 2 - tx, b1.y + b1.height / 2 - ty) < 20);
  const h = await el.locator(".handle").boundingBox();
  await drag(h.x + 8, h.y + 8, h.x + 40, h.y + 40);
  const b2 = await el.boundingBox();
  check("corner handle resizes", b2.width > b1.width + 4, `${b1.width.toFixed(0)} → ${b2.width.toFixed(0)}`);
  await btn("Opacity");
  check("transparency level", (await el.evaluate((e) => Number(e.style.opacity))) === 0.7);
  await btn("Hide");
  check("hide an element", (await has('.editbar button:has-text("Show")')));
  await btn("Show");
  if (phone) {
    // drop one button on top of another: they must be pushed apart
    const a = await page.locator('[data-hud="attack"]').boundingBox();
    const j = await el.boundingBox();
    await drag(j.x + j.width / 2, j.y + j.height / 2, a.x + a.width / 2, a.y + a.height / 2);
    const j2 = await el.boundingBox();
    check("touch buttons cannot overlap", Math.hypot(j2.x + j2.width / 2 - a.x - a.width / 2, j2.y + j2.height / 2 - a.y - a.height / 2) >= (a.width + j2.width) / 2);
    await drag(j2.x + j2.width / 2, j2.y + j2.height / 2, 2000, -300);
    const j3 = await el.boundingBox();
    check("elements stay inside the screen", j3.x >= 0 && j3.y >= 0 && j3.x + j3.width <= 844 && j3.y + j3.height <= 390);
  }
  if (phone) {
    const cdp = await ctx.newCDPSession(page);
    const dash = page.locator('[data-hud="compass"]');
    const q = await dash.boundingBox();
    const cx = q.x + q.width / 2, cy = q.y + q.height / 2;
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ x: cx + 20, y: cy, id: 1 }]);
    await send("touchStart", [{ x: cx + 20, y: cy, id: 1 }, { x: cx - 50, y: cy + 90, id: 2 }]);
    await send("touchMove", [{ x: cx + 20, y: cy, id: 1 }, { x: cx - 90, y: cy + 160, id: 2 }]);
    await send("touchEnd", []);
    await wait(250);
    const q2 = await dash.boundingBox();
    check("pinch resizes a HUD element", q2.width > q.width + 6, `${q.width.toFixed(0)} → ${q2.width.toFixed(0)}`);
  }
  await draw("hud-editor");
  const health = page.locator('[data-hud="health"]');
  const hb = await health.boundingBox();
  await drag(hb.x + 30, hb.y + 20, hb.x + 30, hb.y + 20);
  check("health cannot be hidden", await page.locator('.editbar button:has-text("Hide")').isDisabled());
  await btn("Save");
  const key = phone ? "phone" : "pc";
  const saved = (await settings()).hud;
  check("Save stores this device's layout only", !!saved[key][id] && Object.keys(saved[phone ? "pc" : "phone"]).length === 0);
  await btn("Edit HUD");
  await btn("Reset");
  await btn("Cancel");
  check("Reset then Cancel keeps the saved layout", !!(await settings()).hud[key][id]);
  await btn("Edit HUD");
  await btn("Reset");
  await btn("Save");
  check("Reset then Save restores defaults", Object.keys((await settings()).hud[key]).length === 0);
  await press('[aria-label="Back"]');
});

if (phone) {
  await step("multi-touch", async () => {
    await btn("Resume");
    await page.evaluate(() => window.__game.debug.setHeadless(false));
    await wait(500);
    const cdp = await ctx.newCDPSession(page);
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    const c = async (sel) => {
      const b = await page.locator(sel).boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    const [ax, ay] = await c('[data-hud="attack"]');
    const s0 = await state();
    await send("touchStart", [{ x: 160, y: 250, id: 1 }]);
    await send("touchMove", [{ x: 160, y: 190, id: 1 }]);
    await send("touchStart", [{ x: 160, y: 190, id: 1 }, { x: 520, y: 120, id: 2 }]);
    await send("touchMove", [{ x: 160, y: 190, id: 1 }, { x: 590, y: 120, id: 2 }]);
    await wait(900);
    const s1 = await state();
    check("move and look at the same time", Math.hypot(s1.x - s0.x, s1.z - s0.z) > 0.3 && Math.abs(s1.yaw - s0.yaw) > 0.2, `moved ${Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(1)}m, turned ${(s1.yaw - s0.yaw).toFixed(2)}rad`);
    await send("touchStart", [{ x: 160, y: 190, id: 1 }, { x: 590, y: 120, id: 2 }, { x: ax, y: ay, id: 3 }]);
    let swung = false;
    for (let i = 0; i < 40 && !swung; i++) {
      swung = (await state()).atk;
      if (!swung) await wait(100);
    }
    await send("touchMove", [{ x: 160, y: 190, id: 1 }, { x: 590, y: 120, id: 2 }, { x: ax - 60, y: ay, id: 3 }]);
    await wait(300);
    const s2 = await state();
    check("attack button works while moving", swung);
    check("a finger that starts on a button never turns the camera", Math.abs(s2.yaw - s1.yaw) < 0.01);
    await send("touchEnd", []);
    await wait(400);
    const s3 = await state();
    await wait(600);
    const s4 = await state();
    check("releasing the stick stops the character", Math.hypot(s4.x - s3.x, s4.z - s3.z) < 0.4);
    check("page never scrolls or zooms", await page.evaluate(() => scrollX === 0 && scrollY === 0 && (visualViewport?.scale ?? 1) === 1));
    await page.evaluate(() => window.__game.debug.setHeadless(true));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForSelector(".cover");
    check("portrait shows the rotate message and pauses", (await page.locator(".cover").textContent()).includes("Rotate") && (await state()).mode === "pause");
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForSelector(".cover", { state: "detached" });
    await press('button[aria-label="Pause"]').catch(() => {});
  });
} else await step("resume", async () => {});

await step("main menu and continue", async () => {
  if ((await title()) !== "Paused") await press('button[aria-label="Pause"]');
  await btn("Main Menu");
  check("Main Menu asks first", (await title()) === "Are you sure?");
  await page.locator('.seg.end button:has-text("Main Menu")').click();
  await page.waitForSelector(".menu");
  check("Continue appears once a save exists", await has('.menu button:has-text("Continue")'));
  await btn("New Game");
  check("New Game confirms before erasing", (await title()) === "Are you sure?");
  await btn("Cancel");
  await btn("Continue");
  await page.waitForFunction(() => window.__game.debug.state().mode === "play");
  check("Continue resumes the game", true);
});
check("no page errors", errors.length === 0, errors.slice(0, 2).join(" / "));
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
await browser.close();

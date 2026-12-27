// 20 minutes of game time (72,000 fixed steps) with movement, travel, combat, dragon and drawing: node tests/soak.mjs
import { open } from "./lib.mjs";
const { browser, page, errors } = await open({ width: 480, height: 270, quality: "low" });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.click('.menu .item:has-text("New Game")');
await page.click(".selector .btn.primary");
await page.waitForFunction(() => window.__game.debug.state().mode === "play");
const cdp = await page.context().newCDPSession(page);
const spots = [[0, 42], [-52, -14], [66, -3], [24, 66], [46, 38], [-36, 44], [8, 14], [-72, -4]];
for (let minute = 1; minute <= 20; minute++) {
  await page.evaluate(([x, z, m]) => {
    const d = window.__game.debug;
    window.__game.respawn();
    d.place(x, z, d.phys.groundAt(x, z, d.phys.groundAt(x, z, -20, 0) + 1.5, 0), 0);
    for (let i = 0; i < 60; i++) {
      d.input.held.clear();
      d.input.held.add(["forward", "left", "back", "right"][i % 4]);
      if (i % 3 === 0) d.input.pressed.add("attack");
      if (i % 11 === 0) d.input.pressed.add("blast");
      if (i % 13 === 0) d.input.pressed.add("jump");
      d.step(60);
      if (d.state().dead) window.__game.respawn();
    }
    d.input.held.clear();
    d.redraw();
  }, [...spots[minute % spots.length], minute]);
  if (minute === 1 || minute % 4 === 0) {
    await cdp.send("HeapProfiler.collectGarbage");
    const s = await page.evaluate(() => ({ ...window.__game.debug.memory(), heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576) }));
    let nodes = await page.evaluate(() => { let n = 0; window.__game.debug.scene.traverse(() => n++); return n; });
    console.log("minute", minute, JSON.stringify({ ...s, sceneObjects: nodes }));
  }
}
console.log("errors", errors.slice(0, 4));
await browser.close();

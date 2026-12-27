// Before/after on the same machine: node tests/compare.mjs old/index.html new/index.html(test build)
import { chromium } from "playwright";
import fs from "fs";
for (const [label, file] of [["BEFORE", process.argv[2]], ["AFTER", process.argv[3]]]) {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-precise-memory-info"] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } });
  await p.addInitScript(() => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "low", fps: 30 })));
  const loads = [];
  for (let i = 0; i < 3; i++) {
    const fresh = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
    const q = await fresh.newPage({ viewport: { width: 640, height: 360 } });
    await q.addInitScript(() => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "low", fps: 30 })));
    const t = Date.now();
    await q.goto("file://" + file + "?debug");
    await q.waitForSelector(".screen.title", { timeout: 150000 });
    loads.push(Date.now() - t);
    await fresh.close();
  }
  await p.goto("file://" + file + "?debug");
  await p.waitForSelector(".screen.title", { timeout: 150000 });
  await p.keyboard.press("Enter");
  await p.evaluate(() => window.__game.debug.setHeadless(true));
  await p.click('.menu .item:has-text("New Game")');
  if (label === "AFTER") await p.click(".selector .btn.primary");
  await p.waitForFunction(() => window.__game.debug.state().mode === "play");
  const r = await p.evaluate(() => {
    const d = window.__game.debug;
    d.setPeaceful(true);
    d.step(300);
    const t = performance.now();
    d.step(3600);
    return { simMsPerStep: +((performance.now() - t) / 3600).toFixed(3), heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576) };
  });
  console.log(label, JSON.stringify({ sizeKB: Math.round(fs.statSync(file).size / 1024), loadMs: loads.sort((a, c) => a - c)[1], ...r }));
  await b.close();
}

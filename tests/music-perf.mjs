// CPU cost of the music code (software-rendered browser; this is not a phone FPS test).
import { serve, open, sleep, startGame } from "./music-lib.mjs";
const server = await serve();
const { browser, page } = await open(server.url);
await startGame(page);
await sleep(3000);
console.log(await page.evaluate(async () => {
  const m = window.__game.debug.music;
  const time = (n, f) => { const t = performance.now(); for (let i = 0; i < n; i++) f(i); return (performance.now() - t) / n; };
  const place = time(1e6, (i) => m.place(i % 50, -40));
  m.setMenu(false);
  const tickStill = time(20000, () => m.tick());
  const tickMoving = time(20000, (i) => { m.place(-60 + (i % 80), -45); m.tick(); });
  return `per frame: place() ${(place * 1e6).toFixed(1)} ns (stores two numbers)\nevery 100 ms: tick ${(tickStill * 1000).toFixed(2)} us standing, ${(tickMoving * 1000).toFixed(2)} us moving`;
}));
await browser.close();
await server.close();

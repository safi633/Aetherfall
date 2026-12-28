// The release build served by serve.mjs: no test hooks, music loads and advances, no CSP or page errors.
// Run: npm run build && node tests/music-release.mjs
import { spawn } from "child_process";
import { open, sleep, ok, failed } from "./music-lib.mjs";
const server = spawn("node", ["serve.mjs", "4198"], { stdio: "ignore" });
await sleep(800);
const spy = () => {
  const play = HTMLMediaElement.prototype.play;
  window.__els = new Set();
  HTMLMediaElement.prototype.play = function () { window.__els.add(this); return play.call(this); };
};
const { browser, page, errors } = await open("http://localhost:4198/", { init: spy });
await page.keyboard.press("Enter");
await sleep(8000);
const r = await page.evaluate(() => ({ hook: "__game" in window, els: [...window.__els].map((e) => ({ src: e.src.split("/").pop(), t: e.currentTime, paused: e.paused })) }));
ok("release build has no test hooks", !r.hook);
ok("release build plays audio/world.mp3 through serve.mjs", r.els.some((e) => e.src === "world.mp3" && !e.paused && e.t > 1), JSON.stringify(r.els));
const range = await fetch("http://localhost:4198/audio/snow.mp3", { headers: { Range: "bytes=0-99" } });
ok("server answers byte ranges", range.status === 206 && (await range.arrayBuffer()).byteLength === 100);
ok("server does not leave dist/", (await fetch("http://localhost:4198/..%2fpackage.json")).status === 404);
ok("no CSP or page errors", !errors.length, errors.slice(0, 3).join(" | "));
await browser.close();
server.kill();
console.log(failed ? `${failed} FAILED` : "ALL PASSED");

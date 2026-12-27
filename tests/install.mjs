// A browser without the Fullscreen API (iPhone Safari) must show install steps instead of the game.
import { chromium } from "playwright";
import { URL_ } from "./lib.mjs";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 844, height: 390 } });
await p.addInitScript(() => {
  delete Element.prototype.requestFullscreen;
  delete Element.prototype.webkitRequestFullscreen;
  delete HTMLElement.prototype.webkitRequestFullScreen;
});
await p.goto(URL_);
await p.waitForTimeout(2500);
const ok = (await p.textContent("body")).includes("Add to Home Screen") && !(await p.$(".screen.title")) && !(await p.$(".menu"));
console.log(`${ok ? "PASS" : "FAIL"} | phone | no fullscreen support shows install steps instead of the game`);
await b.close();

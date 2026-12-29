// Boat controls through real input events: PC keys, and the on-screen joystick and Use button on a phone.
// Also screenshots of a ship waiting at its beach and the view from a large and a small helm.
// usage: node tests/boat-ui.mjs <dist-test dir> <out prefix>
import { writeFileSync } from "node:fs";
import { start, newGame } from "./probe.mjs";
const [dir = "dist-test", out = "shots/boat"] = process.argv.slice(2);
const s = await start(dir, "low", { width: 640, height: 290 });
await newGame(s.page);
const page = s.page;
const ev = (f, a) => page.evaluate(f, a);
const frames = (n) => ev((n) => { const d = window.__game.debug; for (let i = 0; i < n; i++) d.step(1); d.redraw(); }, n);
const beside = (i) => ev((i) => {
  const d = window.__game.debug, q = d.ships.ships[i], side = 3.1 * q.size + 1.2;
  d.setPeaceful(true);
  d.place(q.x + Math.cos(q.yaw) * side, q.z - Math.sin(q.yaw) * side, -0.5, 0);
  d.step(1); d.redraw();
}, i);
const boat = (i) => ev((i) => { const d = window.__game.debug, q = d.ships.ships[i]; return [q.x, q.z, q.yaw, d.ships.driven]; }, i);
const shot = async (name) => {
  const url = await ev(() => { window.__game.debug.redraw(); return document.querySelector("canvas").toDataURL("image/jpeg", 0.85); });
  writeFileSync(`${out}-${name}.jpg`, Buffer.from(url.split(",")[1], "base64"));
};
const ok = (v, t) => console.log(v ? "PASS" : "FAIL", t);

// phone: tap Use, drag the joystick, tap Use again
await beside(11);
await page.waitForSelector('button[aria-label="Use"]');
const tap = async (label) => {
  const b = await page.locator(`button[aria-label="${label}"]`).boundingBox();
  const cdp = s.cdp;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
  await frames(3);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await frames(3);
};
await tap("Use");
ok((await boat(11))[3] === 11, "phone: Use boards");
const a = await boat(11);
await s.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 90, y: 200 }] });
await s.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 120, y: 140 }] });
await frames(180);
await s.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
let b = await boat(11);
if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 3) { // that side was the beach: steer the other way
  await s.cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 90, y: 200 }] });
  await s.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 60, y: 140 }] });
  await frames(180);
  await s.cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  b = await boat(11);
}
ok(Math.hypot(b[0] - a[0], b[1] - a[1]) > 3 && Math.abs(b[2] - a[2]) > 0.1, "phone: joystick sails and steers");
await frames(30);
await shot("helm-small");
await page.waitForSelector('button[aria-label="Use"]');
await tap("Use");
ok((await boat(11))[3] === -1, "phone: Use leaves");

// PC keys
await beside(1);
const key = async (k, n) => { await page.keyboard.down(k); await frames(n); await page.keyboard.up(k); await frames(2); };
await key("e", 2);
ok((await boat(1))[3] === 1, "PC: E boards a large autopilot ship");
const c = await boat(1);
await key("w", 150);
await key("a", 60);
const d2 = await boat(1);
ok(Math.hypot(d2[0] - c[0], d2[1] - c[1]) > 3 && Math.abs(d2[2] - c[2]) > 0.1, "PC: W and A sail and steer");
await frames(30);
await shot("helm-large");
await key("e", 2);
ok((await boat(1))[3] === -1, "PC: E leaves");

// a ship waiting at its beach, seen from the shore
const found = await ev(() => {
  const d = window.__game.debug, F = d.ships.ships;
  window.__game.newGame();
  for (let k = 0; k < 6000; k++) {
    d.ships.update(0.1, k * 0.1, 5000, 5000, 0, []);
    const i = F.findIndex((q) => q.pilot === "wait" && q.size === 1);
    if (i >= 0) {
      const q = F[i], a = Math.atan2(q.z, q.x), r = Math.hypot(q.x, q.z) - 17;
      d.setTime(0.45);
      d.place(Math.cos(a + 0.09) * r, Math.sin(a + 0.09) * r, Math.max(0, d.land.phys.groundAt(Math.cos(a + 0.09) * r, Math.sin(a + 0.09) * r, 40, 0.5)), 0);
      d.step(2); d.redraw();
      d.shoot([Math.cos(a + 0.16) * (r - 6), 9, Math.sin(a + 0.16) * (r - 6)], [q.x, 3, q.z]);
      return { i, url: document.querySelector("canvas").toDataURL("image/jpeg", 0.85) };
    }
  }
});
if (found) writeFileSync(`${out}-beach.jpg`, Buffer.from(found.url.split(",")[1], "base64"));
ok(!!found, "a large ship was photographed waiting at its beach");
console.log("errors", s.errors.length, s.errors.slice(0, 3).join(" | "));
await s.close();

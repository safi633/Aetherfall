// Stands the hero in front of each large body with the camera behind it, then asks: is the camera inside?
// usage: node tests/opt-camera.mjs <dist-test dir>
import { chromium } from "playwright";
import { resolve } from "node:path";
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
page.setDefaultTimeout(250000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto("file://" + resolve(process.argv[2]) + "/index.html");
await page.waitForSelector(".screen.title");
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(500);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2000); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
const out = await page.evaluate(() => {
  const d = window.__game.debug, res = {};
  d.setPeaceful(true);
  const real = d.renderer.render; d.renderer.render = () => {};
  const inside = (list) => list.some((s) => Math.hypot(d.camera.position.x - s.p.x, d.camera.position.y - s.p.y, d.camera.position.z - s.p.z) < s.r);
  const run = (name, spheres) => {
    let bad = 0, n = 0;
    const c = spheres()[0].p;
    // hero on a ring round the body, looking away from it, so the camera boom reaches back into it
    for (let k = 0; k < 16; k++) for (const dist of [3, 4.5, 6]) {
      const a = (k / 16) * Math.PI * 2;
      const body = spheres(), m = body[0], x = m.p.x + Math.cos(a) * (m.r + dist), z = m.p.z + Math.sin(a) * (m.r + dist);
      const y = Math.max(d.phys.groundAt(x, z, m.p.y, 0.5), m.p.y - 1.5);
      const yaw = Math.atan2(x - m.p.x, -(z - m.p.z));
      d.place(x, z, y, yaw); d.setView(yaw, -0.05);
      for (let f = 0; f < 6; f++) { d.step(1); d.redraw(); }
      const s = spheres();
      if (inside(s)) bad++;
      n++;
    }
    res[name] = `camera inside body in ${bad}/${n} poses`;
  };
  run("drake", () => d.drake.hitSpheres().map((s) => ({ p: s.p.clone(), r: s.r })));
  run("wyrm", () => d.wyrm.beast.hitSpheres().map((s) => ({ p: s.p.clone(), r: s.r })));
  run("kraken", () => d.krakens[0].beast.hitSpheres().map((s) => ({ p: s.p.clone(), r: s.r })));
  let bad = 0, n = 0;
  for (const [bx, bz, s] of [[11, 26, 1.9], [-14, 12, 2.1], [22, 62, 2.3], [-30, -24, 2]]) for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, x = bx + Math.cos(a) * (s + 2), z = bz + Math.sin(a) * (s + 2), yaw = Math.atan2(x - bx, -(z - bz));
    d.place(x, z, d.phys.groundAt(x, z, 20, 0.4), yaw); d.setView(yaw, -0.05);
    for (let f = 0; f < 6; f++) { d.step(1); d.redraw(); }
    let mesh; d.scene.traverse((o) => { if (o.isMesh && Math.abs(o.position.x - bx) < 0.01 && Math.abs(o.position.z - bz) < 0.01) mesh = o; });
    n++;
    if (mesh && d.camera.position.distanceTo(mesh.position) < s * 1.1) bad++;
  }
  res.boulders = `camera inside boulder in ${bad}/${n} poses`;
  d.renderer.render = real;
  return res;
});
console.log(JSON.stringify(out), "errors", errors.slice(0, 3));
await browser.close();

// Stretch of ship sails and flags after many steps of the game's own cloth.
import { open } from "./lib.mjs";
const { browser, page, errors } = await open({ width: 320, height: 180 });
await page.evaluate(() => window.__game.debug.setHeadless(true));
const r = await page.evaluate(() => {
  const d = window.__game.debug, out = [];
  d.ships.ships.forEach((s, si) => {
    if (si > 3) return;
    s.cloths.forEach((c, ci) => {
      const { width, height, widthSegments: nx, heightSegments: ny } = c.mesh.geometry.parameters;
      let worst = 0;
      for (const dt of [1 / 30, 1 / 20]) {
        for (let n = 0; n < 300; n++) {
          c.step(dt, n * dt);
          if (n % 10) continue;
          const a = c.mesh.geometry.attributes.position.array, len = (p, q) => Math.hypot(a[p * 3] - a[q * 3], a[p * 3 + 1] - a[q * 3 + 1], a[p * 3 + 2] - a[q * 3 + 2]);
          for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
            const k = j * (nx + 1) + i;
            if (i < nx) worst = Math.max(worst, len(k, k + 1) / (width / nx));
            if (j < ny) worst = Math.max(worst, len(k, k + nx + 1) / (height / ny));
          }
        }
      }
      out.push({ ship: si, cloth: ci, kind: width === 3 ? "flag" : "sail", stretch: +worst.toFixed(3) });
    });
  });
  return out;
});
const bad = r.filter((c) => c.stretch > 1.06);
console.log(JSON.stringify(r));
console.log(`sails: ${r.length - bad.length}/${r.length} within 6%, worst ${Math.max(...r.map((c) => c.stretch))}; errors`, errors.slice(0, 3));
await browser.close();

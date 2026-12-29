// Screenshot the fixed spots in two test builds and report pixel differences.
// usage: node tests/shots-compare.mjs <buildA> <buildB> [out dir] [spots]
import { open, SPOTS } from "./bench-lib.mjs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const [a, b, out = "shots/cmp", only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const names = only ? only.split(",") : Object.keys(SPOTS);
let diffs = {};
for (const [tag, dir] of [["a", a], ["b", b]]) {
  const { page, goSpot, close } = await open(dir, { width: 640, height: 290 });
  for (const n of names) {
    // the same pseudo-random sequence in both builds, so particles and patrols match
    await page.evaluate(() => { let s = 7; Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; });
    await goSpot(SPOTS[n]);
    await page.evaluate(() => { const d = window.__game.debug; d.redraw(); d.redraw(); });
    await page.screenshot({ path: `${out}/${n}-${tag}.png`, timeout: 200000 });
  }
  if (tag === "b") {
    for (const n of names) {
      const url = (t) => "data:image/png;base64," + readFileSync(`${out}/${n}-${t}.png`).toString("base64");
      const r = await page.evaluate(async ([ua, ub]) => {
        const load = async (u) => createImageBitmap(await (await (async () => { const bin = atob(u.split(",")[1]); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); return new Response(new Blob([arr], { type: "image/png" })); })()).blob());
        const [ia, ib] = [await load(ua), await load(ub)];
        const c = document.createElement("canvas"); c.width = ia.width; c.height = ia.height * 3;
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(ia, 0, 0); x.drawImage(ib, 0, ia.height);
        const A = x.getImageData(0, 0, ia.width, ia.height).data, B = x.getImageData(0, ia.height, ia.width, ia.height).data;
        const D = x.createImageData(ia.width, ia.height);
        let sum = 0, big = 0;
        for (let i = 0; i < A.length; i += 4) {
          const d = (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2])) / 3;
          sum += d; if (d > 24) big++;
          D.data[i] = D.data[i + 1] = D.data[i + 2] = Math.min(255, d * 6); D.data[i + 3] = 255;
        }
        x.putImageData(D, 0, ia.height * 2);
        return { mean: +(sum / (A.length / 4)).toFixed(2), bigPct: +((big * 400) / A.length).toFixed(2), sheet: c.toDataURL("image/jpeg", 0.85) };
      }, [url("a"), url("b")]).catch((e) => ({ err: e.message }));
      if (r.sheet) writeFileSync(`${out}/${n}-sheet.jpg`, Buffer.from(r.sheet.split(",")[1], "base64"));
      delete r.sheet;
      diffs[n] = r;
    }
  }
  await close();
}
console.log(JSON.stringify(diffs));

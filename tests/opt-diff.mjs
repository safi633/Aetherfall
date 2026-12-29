// Side by side before/after sheet. usage: node tests/opt-diff.mjs out.jpg a1 b1 [a2 b2 ...]
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const [out, ...f] = process.argv.slice(2);
const uri = (p) => `data:image/${p.endsWith("png") ? "png" : "jpeg"};base64,` + readFileSync(p).toString("base64");
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote"] });
const page = await browser.newPage({ viewport: { width: 1284, height: 10 } });
let h = "<body style='margin:0;background:#f0f;display:grid;grid-template-columns:640px 640px;gap:4px'>";
for (const p of f) h += `<img src="${uri(p)}" style="width:640px">`;
await page.setContent(h);
await page.screenshot({ path: out, fullPage: true, type: "jpeg", quality: 90 });
await browser.close();

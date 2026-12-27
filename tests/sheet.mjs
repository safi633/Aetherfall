// Compose screenshots into one contact sheet: node tests/sheet.mjs out.png a.png b.png …
import { chromium } from "playwright";
import { readFileSync } from "fs";
const [out, ...files] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 960, height: Math.ceil(files.length / 2) * 270 } });
await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:480px 480px;font:14px sans-serif;color:#fff">${files
  .map((f) => `<div style="position:relative;height:270px;outline:1px solid #000"><img width=480 height=270 src="data:image/png;base64,${readFileSync(f).toString("base64")}"><b style="position:absolute;left:4px;top:4px;background:#000a;padding:2px 6px">${f.split("/").pop()}</b></div>`)
  .join("")}</body>`);
await p.screenshot({ path: out });
await b.close();

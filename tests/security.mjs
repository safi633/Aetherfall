// Release-build checks: node tests/security.mjs  (after `npm run build`)
import fs from "fs";
import { chromium } from "playwright";
import { fileURLToPath } from "url";
let fail = 0;
const check = (n, ok, note = "") => { if (!ok) fail++; console.log(`${ok ? "PASS" : "FAIL"} | ${n}${note ? " | " + note : ""}`); };
const root = fileURLToPath(new URL("..", import.meta.url));
const files = fs.readdirSync(root + "src", { recursive: true }).filter((f) => /\.tsx?$/.test(f));
const src = files.map((f) => fs.readFileSync(root + "src/" + f, "utf8")).join("\n");
check("no eval / new Function / innerHTML in game source", !/\beval\(|new Function\(|innerHTML|dangerouslySetInnerHTML|document\.write/.test(src));
check("no secrets or keys in game source", !/(api[_-]?key|secret|password|bearer |sk-[A-Za-z0-9]{16})/i.test(src));
const html = fs.readFileSync(root + "dist/index.html", "utf8");
check("release has no test hooks", !/__game\b|__spin\b|setPeaceful|heroTris/.test(html));
check("no third-party scripts or tracking tags", !/<script[^>]+src=["']https?:|<link[^>]+href=["']https?:|google-analytics|gtag\(/.test(html));
fs.copyFileSync(root + "dist/index.html", root + "dist/hardened.html");
const { execFileSync } = await import("child_process");
execFileSync("node", [root + "scripts/harden.mjs", root + "dist/hardened.html"]);
for (const name of ["index.html", "hardened.html"]) {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } });
  await p.addInitScript(() => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "low", fps: 30 })));
  const bad = [];
  p.on("pageerror", (e) => bad.push(e.message));
  p.on("console", (m) => /Content Security Policy|error/i.test(m.text()) && m.type() === "error" && bad.push(m.text().slice(0, 200)));
  await p.addInitScript(() => addEventListener("securitypolicyviolation", (e) => console.error("Content Security Policy violation " + e.violatedDirective + " " + e.blockedURI)));
  await p.goto("file://" + root + "dist/" + name + "?debug");
  await p.waitForSelector(".screen.title", { timeout: 120000 });
  await p.keyboard.press("Enter");
  await p.click('.menu .item:has-text("New Game")', { timeout: 120000 });
  await p.click(".selector .btn.primary", { timeout: 120000 });
  await p.waitForTimeout(4000);
  check(`${name}: runs under its Content Security Policy with no violations`, bad.length === 0, bad[0] ?? "");
  check(`${name}: ?debug exposes nothing`, await p.evaluate(() => !("__game" in window)));
  await b.close();
}
fs.unlinkSync(root + "dist/hardened.html");
process.exit(fail ? 1 : 0);

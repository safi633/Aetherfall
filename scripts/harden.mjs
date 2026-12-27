// Optional release step, run after `npm run build`: node scripts/harden.mjs
// Replaces script-src 'unsafe-inline' with SHA-256 hashes of the exact inlined scripts.
import fs from "fs";
import crypto from "crypto";
const file = process.argv[2] ?? "dist/index.html";
let html = fs.readFileSync(file, "utf8");
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter(Boolean);
if (!scripts.length) throw new Error("no inline scripts found");
const hashes = scripts.map((s) => `'sha256-${crypto.createHash("sha256").update(s).digest("base64")}'`).join(" ");
const before = "script-src 'self' 'unsafe-inline';";
if (!html.includes(before)) throw new Error("CSP already hardened or missing");
html = html.replace(before, () => `script-src ${hashes};`);
fs.writeFileSync(file, html);
console.log(`hardened ${file}: ${scripts.length} script hash(es)`);

// Serves the built game from dist/ on this computer. No packages needed: node serve.mjs [port]
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("./dist", import.meta.url)));
const port = Number(process.argv[2]) || 8080;
const types = { ".html": "text/html; charset=utf-8", ".mp3": "audio/mpeg", ".png": "image/png", ".webmanifest": "application/manifest+json" };

createServer((req, res) => {
  let file, size;
  try {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    file = join(root, path === "/" ? "index.html" : path);
    if (!file.startsWith(root + sep)) throw new Error("outside dist");
    const info = statSync(file);
    if (!info.isFile()) throw new Error("not a file");
    size = info.size;
  } catch {
    res.writeHead(404).end("Not found");
    return;
  }
  const head = { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Accept-Ranges": "bytes" };
  // audio elements ask for byte ranges
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  let start = 0, end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else start = Math.max(0, size - Number(range[2]));
    if (start > end) return void res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
    res.writeHead(206, { ...head, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
  } else res.writeHead(200, { ...head, "Content-Length": size });
  createReadStream(file, { start, end }).pipe(res);
}).listen(port, "127.0.0.1", () => console.log(`Aetherfall: open http://localhost:${port}/`));

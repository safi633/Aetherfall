/** Map drawn from the real world data: terrain heights, biomes, water, castles, isles, landmarks and discovery fog. */
import { useEffect, useRef, useState } from "react";
import { FALL_KEEP, LAVA_MOUTH, islands, LAKE, realms, type Status } from "../world";
import type { Game } from "../game";
import { CITADEL, MAP_HALF, SEEN_CELL, SEEN_N } from "../isle";

export type MapData = ReturnType<Game["mapData"]>;
const LANDMARKS: [number, number, string][] = [[-30, 16, "Broken Amphitheatre"], [-72, -4, "Frozen Pond"], [64, 2, "Dark Gate"], [-38, 34, "Moon Fountain"], [24, 80, "Storm Lair"]];

let fog: HTMLCanvasElement | null = null,
  fogCount = -1;
function fogLayer(seen: Uint8Array) {
  let count = 0,
    sum = 0;
  for (let i = 0; i < seen.length; i++) if (seen[i]) count++, (sum = (sum + i) % 100003);
  const key = count * 100003 + sum;
  if (fog && key === fogCount) return fog;
  fogCount = key;
  fog ??= Object.assign(document.createElement("canvas"), { width: SEEN_N, height: SEEN_N });
  const c = fog.getContext("2d")!;
  c.clearRect(0, 0, SEEN_N, SEEN_N);
  c.fillStyle = "rgba(18,20,31,0.62)";
  for (let j = 0; j < SEEN_N; j++) for (let i = 0; i < SEEN_N; i++) if (!seen[j * SEEN_N + i]) c.fillRect(i, j, 1, 1);
  return fog;
}

/** Draws the world into ctx; `k` is screen pixels per world unit, centred on (cx,cz). */
function drawMap(ctx: CanvasRenderingContext2D, data: MapData, w: number, h: number, cx: number, cz: number, k: number, full: boolean, turn = 0) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(turn);
  ctx.translate(-cx * k, -cz * k);
  // the minimap only ever shows a small disc: copy just that part of the baked image
  const view = full ? Infinity : Math.hypot(w, h) / 2 / k;
  const off = (x: number, z: number, pad = 3) => Math.abs(x - cx) > view + pad || Math.abs(z - cz) > view + pad;
  if (full) ctx.drawImage(data.image, -MAP_HALF * k, -MAP_HALF * k, MAP_HALF * 2 * k, MAP_HALF * 2 * k);
  else {
    const px = data.image.width / (MAP_HALF * 2);
    ctx.drawImage(data.image, (cx - view + MAP_HALF) * px, (cz - view + MAP_HALF) * px, view * 2 * px, view * 2 * px, (cx - view) * k, (cz - view) * k, view * 2 * k, view * 2 * k);
  }
  // fog of war over undiscovered cells: one tiny cached image, rebuilt only when something is discovered
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(fogLayer(data.seen), -MAP_HALF * k, -MAP_HALF * k, SEEN_N * SEEN_CELL * k, SEEN_N * SEEN_CELL * k);
  ctx.imageSmoothingEnabled = smooth;
  const dot = (x: number, z: number, r: number, fill: string, shape: "o" | "s" | "d" | "t" = "o") => {
    if (off(x, z)) return;
    ctx.beginPath();
    const X = x * k, Z = z * k;
    if (shape === "o") ctx.arc(X, Z, r, 0, 7);
    else if (shape === "s") ctx.rect(X - r, Z - r, r * 2, r * 2);
    else if (shape === "d") { ctx.moveTo(X, Z - r); ctx.lineTo(X + r, Z); ctx.lineTo(X, Z + r); ctx.lineTo(X - r, Z); ctx.closePath(); }
    else { ctx.moveTo(X, Z - r); ctx.lineTo(X + r, Z + r); ctx.lineTo(X - r, Z + r); ctx.closePath(); }
    ctx.fillStyle = fill;
    ctx.strokeStyle = "#12141F";
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
  };
  const label = (x: number, z: number, text: string, dy: number) => {
    if (!full) return;
    ctx.font = "600 12px Cinzel, Georgia, serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#12141Fcc";
    ctx.strokeText(text, x * k, z * k + dy);
    ctx.fillStyle = "#F4EFE6";
    ctx.fillText(text, x * k, z * k + dy);
  };
  for (const n of islands) {
    if (off(n.x, n.z, n.w)) continue;
    ctx.beginPath();
    ctx.arc(n.x * k, n.z * k, n.w * k, 0, 7);
    ctx.fillStyle = "rgba(143,190,110,0.75)";
    ctx.strokeStyle = "#F4EFE6";
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    if ((n.id === "sky" && data.places.includes("Skyreach")) || (n.id === "keep" && data.places.includes("Cloudkeep"))) label(n.x, n.z, n.id === "sky" ? "Skyreach" : "Cloudkeep", -n.w * k - 4);
  }
  realms.slice(0, 4).forEach((r, i) => {
    dot(r.x, r.z, full ? 8 : 4, data.seals.includes(i) ? "#6BBF59" : "#E8B75A", "s");
    label(r.x, r.z, data.places.includes(r.name) ? r.name : "Unknown keep", 22);
  });
  const known = (x: number, z: number) => data.seen[Math.floor((z + MAP_HALF) / SEEN_CELL) * SEEN_N + Math.floor((x + MAP_HALF) / SEEN_CELL)] === 1;
  if (data.places.includes("Mirrormere")) label(LAKE.x, LAKE.z, "Mirrormere", 4);
  for (const [x, z, name] of LANDMARKS)
    if (known(x, z)) {
      dot(x, z, full ? 5 : 3.5, "#d9b8ff", "d");
      label(x, z, name, 16);
    }
  if (full) {
    for (const s of data.spots) if (known(s.x, s.z)) dot(s.x, s.z, 4, s.type === "campfire" ? "#ff8a3c" : "#c9a176", s.type === "campfire" ? "t" : "d");
    for (const p of data.pads) if (known(p.x, p.z)) dot(p.x, p.z, 4, "#66ffcc");
    if (known(31, -14)) dot(31, -14, 5, "#4FC3F7", "d");
  }
  dot(FALL_KEEP.x, FALL_KEEP.z, full ? 7 : 4, "#9ad8ff", "s");
  label(FALL_KEEP.x, FALL_KEEP.z, "Cloudfall Keep", -14);
  dot(LAVA_MOUTH.x, LAVA_MOUTH.z, full ? 5 : 3, "#ff7a18", "t");
  label(LAVA_MOUTH.x, LAVA_MOUTH.z, "Lava Falls", 18);
  dot(CITADEL.x, CITADEL.z, full ? 9 : 5, "#f3e6c4", "s");
  label(CITADEL.x, CITADEL.z, "Ivory Citadel", 24);
  if (data.wyrm) {
    dot(data.wyrm[0], data.wyrm[1], full ? 8 : 6, "#ff2d78", "d");
    label(data.wyrm[0], data.wyrm[1], "Ember Wyrm", -12);
  }
  for (const [x, z] of data.foes) dot(x, z, full ? 4 : 3, "#e0443a");
  if (data.drake) {
    dot(data.drake[0], data.drake[1], full ? 8 : 6, "#00e5ff", "d");
    label(data.drake[0], data.drake[1], "Storm Dragon", -12);
  }
  // player position and facing
  ctx.save();
  ctx.translate(data.x * k, data.z * k);
  ctx.rotate(data.face);
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(6, 7);
  ctx.lineTo(0, 3.5);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#D9534F";
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function MiniMap({ get, status, rotate }: { get: () => MapData; status: Status; rotate?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef(0);
  // the map image is reused; only the markers are redrawn, at most 10 times a second
  useEffect(() => {
    const now = performance.now();
    if (now - last.current < 95) return;
    last.current = now;
    const c = ref.current!;
    const data = get();
    drawMap(c.getContext("2d")!, data, c.width, c.height, data.x, data.z, 2.6, false, rotate ? -data.yaw : 0);
  }, [status, rotate]);
  return <canvas ref={ref} width={180} height={180} />;
}

export function FullMap({ get, onTravel }: { get: () => MapData; onTravel: (i: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const data = useRef(get());
  const view = useRef({ x: data.current.x, z: data.current.z, k: 4 });
  const pts = useRef(new Map<number, [number, number]>());
  const [, set] = useState(0);
  const redraw = () => {
    const c = ref.current;
    if (!c) return;
    c.width = c.clientWidth;
    c.height = c.clientHeight;
    const v = view.current;
    drawMap(c.getContext("2d")!, data.current, c.width, c.height, v.x, v.z, v.k, true);
  };
  const zoom = (f: number) => {
    view.current.k = Math.max(0.7, Math.min(14, view.current.k * f));
    redraw();
    set((n) => n + 1);
  };
  useEffect(() => {
    redraw();
    addEventListener("resize", redraw);
    return () => removeEventListener("resize", redraw);
  }, []);
  const up = (e: React.PointerEvent) => pts.current.delete(e.pointerId);
  return (
    <div className="fullmap">
      <canvas ref={ref} data-zoom={view.current.k.toFixed(2)}
        onWheel={(e) => zoom(e.deltaY > 0 ? 0.85 : 1.18)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pts.current.set(e.pointerId, [e.clientX, e.clientY]);
        }}
        onPointerMove={(e) => {
          const old = pts.current.get(e.pointerId);
          if (!old) return;
          const other = [...pts.current].find(([id]) => id !== e.pointerId)?.[1];
          pts.current.set(e.pointerId, [e.clientX, e.clientY]);
          if (other) {
            const a = Math.hypot(old[0] - other[0], old[1] - other[1]), b = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
            if (a > 10) zoom(b / a);
            return;
          }
          const v = view.current;
          v.x = Math.max(-MAP_HALF, Math.min(MAP_HALF, v.x - (e.clientX - old[0]) / v.k));
          v.z = Math.max(-MAP_HALF, Math.min(MAP_HALF, v.z - (e.clientY - old[1]) / v.k));
          redraw();
        }}
        onPointerUp={up} onPointerCancel={up} />
      <div className="mapzoom">
        <button className="btn" aria-label="Zoom in" onClick={() => zoom(1.3)}>+</button>
        <button className="btn" aria-label="Zoom out" onClick={() => zoom(0.77)}>−</button>
        <button className="btn small" aria-label="Centre on player" onClick={() => {
          view.current.x = data.current.x;
          view.current.z = data.current.z;
          redraw();
        }}>Centre</button>
      </div>
      <div className="maplegend">
        {data.current.seals.length
          ? data.current.seals.filter((i) => i !== 4).map((i) => <button key={i} className="btn small" onClick={() => onTravel(i)}>Travel to {realms[i].name}</button>)
          : <span>Keeps whose sentinel you have defeated can be travelled to from here.</span>}
      </div>
    </div>
  );
}

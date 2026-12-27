/** Procedural, tileable textures (no external downloads, tiny memory footprint). */
import * as T from "three";

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Tileable fractal value noise. get(u,v) with u,v in [0,1) (wraps). */
export class Noise {
  private lat: Float32Array[] = [];
  private sizes: number[] = [];
  constructor(
    base: number,
    private oct: number,
    seed: number,
  ) {
    const r = rng(seed);
    for (let o = 0; o < oct; o++) {
      const n = base << o;
      const a = new Float32Array(n * n);
      for (let i = 0; i < a.length; i++) a[i] = r();
      this.lat.push(a);
      this.sizes.push(n);
    }
  }
  get(u: number, v: number) {
    let sum = 0,
      amp = 1,
      tot = 0;
    for (let o = 0; o < this.oct; o++) {
      const n = this.sizes[o],
        a = this.lat[o];
      const x = u * n,
        y = v * n;
      const xi = Math.floor(x),
        yi = Math.floor(y);
      let fx = x - xi,
        fy = y - yi;
      fx = fx * fx * (3 - 2 * fx);
      fy = fy * fy * (3 - 2 * fy);
      const x0 = ((xi % n) + n) % n,
        y0 = ((yi % n) + n) % n,
        x1 = (x0 + 1) % n,
        y1 = (y0 + 1) % n;
      const top = a[y0 * n + x0] * (1 - fx) + a[y0 * n + x1] * fx;
      const bot = a[y1 * n + x0] * (1 - fx) + a[y1 * n + x1] * fx;
      sum += (top * (1 - fy) + bot * fy) * amp;
      tot += amp;
      amp *= 0.5;
    }
    return sum / tot;
  }
}

function canvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function tex(c: HTMLCanvasElement, srgb = true, rep = true) {
  const t = new T.CanvasTexture(c);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  if (rep) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function paint(size: number, fn: (x: number, y: number) => [number, number, number]) {
  const c = canvas(size),
    d = c.getContext("2d")!,
    img = d.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b] = fn(x, y),
        i = (y * size + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  d.putImageData(img, 0, 0);
  return c;
}

/** Cut-stone masonry: returns colour map + bump map (one texture tile = 4 m). */
export function stoneTextures(size = 512) {
  const n = new Noise(8, 4, 11),
    n2 = new Noise(32, 2, 5),
    r = rng(77);
  const rows = 8,
    rh = size / rows;
  const shade: number[][] = [];
  const edges: number[][] = [];
  for (let j = 0; j < rows; j++) {
    const cuts: number[] = [];
    let x = -r() * 90;
    const s: number[] = [];
    while (x < size) {
      const w = 70 + r() * 80;
      cuts.push(x);
      s.push(0.78 + r() * 0.22);
      x += w;
    }
    cuts.push(x);
    edges.push(cuts);
    shade.push(s);
  }
  const info = (x: number, y: number) => {
    const j = Math.min(rows - 1, Math.floor(y / rh)),
      cuts = edges[j];
    let k = 0;
    while (k < cuts.length - 2 && x >= cuts[k + 1]) k++;
    const dx = Math.min(x - cuts[k], cuts[k + 1] - x),
      dy = Math.min(y - j * rh, (j + 1) * rh - y);
    return { dm: Math.min(dx, dy), s: shade[j][Math.min(k, shade[j].length - 1)] };
  };
  const map = paint(size, (x, y) => {
    const { dm, s } = info(x, y);
    const u = x / size,
      v = y / size;
    const nn = 0.72 + 0.28 * n.get(u, v) + (n2.get(u, v) - 0.5) * 0.2;
    let L = 215 * s * nn;
    if (dm < 2.5) L *= 0.42 + 0.1 * dm;
    else if (dm < 5) L *= 0.88 + 0.03 * dm;
    return [L, L * 0.985, L * 0.96];
  });
  const bump = paint(size, (x, y) => {
    const { dm } = info(x, y);
    const u = x / size,
      v = y / size;
    let L = 150 + 90 * n2.get(u, v) + 30 * n.get(u, v);
    if (dm < 3) L *= 0.35;
    else if (dm < 6) L *= 0.7 + 0.05 * dm;
    return [L, L, L];
  });
  const m = tex(map),
    b = tex(bump, false);
  return { map: m, bump: b };
}

export function woodTexture(size = 256) {
  const n = new Noise(4, 3, 31),
    r = rng(8);
  const pw = size / 8;
  const tones = Array.from({ length: 8 }, () => 0.75 + r() * 0.25);
  return tex(
    paint(size, (x, y) => {
      const p = Math.floor(x / pw),
        d = x - p * pw;
      const g = n.get(x / size / 8 + p * 0.13, (y / size) * 0.6 + 0.2) * 0.5 + 0.5;
      let L = 200 * tones[p] * (0.7 + 0.45 * g);
      if (d < 1.5) L *= 0.4;
      return [L, L * 0.74, L * 0.52];
    }),
  );
}

/** Atlas: left half bark, right half leaves (grey-green, tinted by vertex colours). */
/**
 * Tree atlas, 1024 x 512. Left half: opaque bark. Right half: four alpha-cut
 * leaf clusters (broad, small pointed, blossom, pine needles), painted in grey
 * so vertex colours choose the species and season.
 */
export function treeAtlas() {
  const c = canvas(1024, 512),
    d = c.getContext("2d")!;
  const img = d.createImageData(512, 512);
  const bark = new Noise(4, 4, 91),
    fine = new Noise(16, 3, 52);
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 512; x++) {
      const u = x / 512,
        v = y / 512;
      const f = bark.get(u * 0.5, v * 0.04 + 0.1),
        g = fine.get(u, v * 0.3);
      let L = 165 * (0.55 + 0.55 * f) * (0.7 + 0.5 * g);
      if (f < 0.37) L *= 0.55; // deep furrows
      const i = (y * 512 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = L;
      img.data[i + 3] = 255;
    }
  d.putImageData(img, 0, 0);
  let seed = 7;
  const R = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const grey = (v: number) => `rgb(${v | 0},${v | 0},${v | 0})`;
  const leaf = (x: number, y: number, len: number, wid: number, a: number, L: number) => {
    d.save();
    d.translate(x, y);
    d.rotate(a);
    d.fillStyle = grey(L);
    d.beginPath();
    d.moveTo(-len / 2, 0);
    d.quadraticCurveTo(-len * 0.1, -wid, len / 2, 0);
    d.quadraticCurveTo(-len * 0.1, wid, -len / 2, 0);
    d.fill();
    d.strokeStyle = grey(Math.min(255, L + 45));
    d.lineWidth = 1.2;
    d.beginPath();
    d.moveTo(-len / 2, 0);
    d.lineTo(len * 0.42, 0);
    d.stroke();
    d.restore();
  };
  // a random point in a ragged disc, so cluster outlines stay irregular
  const spot = (cx: number, cy: number) => {
    const a = R() * 6.283,
      r = Math.sqrt(R()) * (92 + 22 * Math.sin(a * 5 + cx) + 8 * Math.sin(a * 11));
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, a] as const;
  };
  const twigs = (cx: number, cy: number) => {
    d.strokeStyle = grey(95);
    d.lineWidth = 3;
    for (let i = 0; i < 7; i++) {
      const [x, y] = spot(cx, cy);
      d.beginPath();
      d.moveTo(cx, cy);
      d.quadraticCurveTo((cx + x) / 2 + (R() - 0.5) * 30, (cy + y) / 2, x, y);
      d.stroke();
    }
  };
  // cell centres: (640,128) broad, (896,128) pointed, (640,384) blossom, (896,384) needles
  twigs(640, 128);
  for (let i = 0; i < 120; i++) {
    const [x, y, a] = spot(640, 128);
    leaf(x, y, 34 + R() * 14, 13 + R() * 5, a + (R() - 0.5) * 1.6, 150 + i * 0.6 + R() * 35);
  }
  twigs(896, 128);
  for (let i = 0; i < 190; i++) {
    const [x, y, a] = spot(896, 128);
    leaf(x, y, 24 + R() * 10, 7 + R() * 3, a + (R() - 0.5) * 2, 150 + i * 0.35 + R() * 40);
  }
  twigs(640, 384);
  for (let i = 0; i < 70; i++) {
    const [x, y, a] = spot(640, 384);
    leaf(x, y, 24, 9, a + R(), 120 + R() * 40);
  }
  for (let i = 0; i < 80; i++) {
    const [x, y] = spot(640, 384);
    d.fillStyle = grey(212 + R() * 43);
    for (let p = 0; p < 5; p++) {
      d.beginPath();
      d.ellipse(x + Math.cos(p * 1.257) * 6, y + Math.sin(p * 1.257) * 6, 6.5, 4.5, p * 1.257, 0, 6.29);
      d.fill();
    }
    d.fillStyle = grey(140);
    d.fillRect(x - 2, y - 2, 4, 4);
  }
  // pine spray: a stem with needled side shoots
  d.lineCap = "round";
  const needle = (x0: number, y0: number, x1: number, y1: number, L: number, w: number) => {
    d.strokeStyle = grey(L);
    d.lineWidth = w;
    d.beginPath();
    d.moveTo(x0, y0);
    d.lineTo(x1, y1);
    d.stroke();
  };
  for (let s = -3; s <= 3; s++) {
    const a = s * 0.33,
      len = 112 - Math.abs(s) * 12;
    const ox = 778 + Math.abs(s) * 14,
      ex = ox + Math.cos(a) * len * 2,
      ey = 384 + Math.sin(a) * len;
    needle(778, 384, ex, ey, 100, 4);
    for (let k = 0; k < 34; k++) {
      const t = k / 34,
        x = 778 + (ex - 778) * t,
        y = 384 + (ey - 384) * t;
      for (const q of [-1, 1]) needle(x, y, x + 13 + R() * 6, y + q * (14 + R() * 8) * (1 - t * 0.5), 140 + R() * 100, 2.6);
    }
  }
  return tex(c);
}

export function rockTexture(size = 256) {
  const n = new Noise(4, 5, 13),
    n2 = new Noise(16, 3, 17);
  return tex(
    paint(size, (x, y) => {
      const u = x / size,
        v = y / size;
      const a = n.get(u, v),
        b = n2.get(u, v);
      let L = 120 + 120 * a + 40 * b;
      const crack = Math.abs(n2.get(u * 1, v * 1) - 0.5);
      if (crack < 0.018) L *= 0.45;
      return [L, L, L];
    }),
  );
}

/** Soil/grass micro detail multiplied over vertex colours (two scales are mixed in the shader). */
export function groundDetail(size = 256) {
  const n = new Noise(8, 5, 3),
    n2 = new Noise(32, 2, 23);
  return tex(
    paint(size, (x, y) => {
      const u = x / size,
        v = y / size;
      let L = 150 + 105 * n.get(u, v);
      L *= 0.85 + 0.3 * n2.get(u, v);
      L = Math.min(255, L);
      return [L, L, L];
    }),
  );
}

export function glowTexture() {
  const c = canvas(64),
    d = c.getContext("2d")!;
  const g = d.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  d.fillStyle = g;
  d.fillRect(0, 0, 64, 64);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

/** Derive a normal map from the luminance of a canvas texture. */
export function normalFrom(src: T.Texture, strength = 2) {
  const img = src.image as HTMLCanvasElement;
  const w = img.width, h = img.height;
  const d = img.getContext("2d")!.getImageData(0, 0, w, h).data;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  const out = ctx.createImageData(w, h);
  const L = (x: number, y: number) => d[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (L(x - 1, y) - L(x + 1, y)) * strength,
        dy = (L(x, y + 1) - L(x, y - 1)) * strength,
        l = Math.hypot(dx, dy, 1),
        i = (y * w + x) * 4;
      out.data[i] = 127.5 + (dx / l) * 127.5;
      out.data[i + 1] = 127.5 + (dy / l) * 127.5;
      out.data[i + 2] = 127.5 + (1 / l) * 127.5;
      out.data[i + 3] = 255;
    }
  ctx.putImageData(out, 0, 0);
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.copy(src.repeat);
  t.anisotropy = 4;
  return t;
}

/** Roughness map from luminance: darker (joints, grooves) = rougher, bright faces = smoother. */
export function roughFrom(src: T.Texture, base = 0.95, range = 0.3) {
  const img = src.image as HTMLCanvasElement;
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = (base - (data.data[i] / 255) * range) * 255;
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
  }
  ctx.putImageData(data, 0, 0);
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.copy(src.repeat);
  return t;
}

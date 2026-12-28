// On/off proof for each island effect: the same frame with one effect disabled, and the share
// of pixels that changed. node tests/island-proof.mjs <buildDir> <outDir>   (test build)
import { chromium } from "playwright";
import fs from "fs";
import path from "path";

// part: sky | keep | east | s1 | s2 | water (one browser each: the recompiles add up)
const [build = "dist-test", out = "shots/islands", part = "sky"] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-zygote", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: +(process.env.W || 480), height: +(process.env.H || 270) } });
await ctx.addInitScript(() => localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30 })));
const page = await ctx.newPage();
page.setDefaultTimeout(400000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => (m.type() === "error" || /shader|GL_INVALID|not compiled/i.test(m.text())) && !/parallel_shader/.test(m.text()) && errors.push(m.text().slice(0, 600)));
await page.goto("file://" + path.resolve(build, "index.html"));
await page.waitForSelector(".screen.title");
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter");
await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game");
await page.waitForTimeout(1500);

const ISLES = { sky: [31, 44, -26, 12], keep: [-46, 42, -32, 11], east: [46, 36, 38, 13], s1: [-24, 17, 17, 3.4], s2: [-31, 29, -7, 3.2] };
const result = await page.evaluate(async ([ISLES, part]) => {
  const d = window.__game.debug, T_ = {};
  d.setPeaceful(true);
  const canvas = document.querySelector("canvas");
  const grab = () => {
    const c = document.createElement("canvas");
    c.width = canvas.width;
    c.height = canvas.height;
    c.getContext("2d").drawImage(canvas, 0, 0);
    return c;
  };
  const changed = (a, b) => {
    const x = a.getContext("2d").getImageData(0, 0, a.width, a.height).data,
      y = b.getContext("2d").getImageData(0, 0, b.width, b.height).data;
    let n = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 9) n++;
    return +((100 * n) / (a.width * a.height)).toFixed(2);
  };
  let view;
  const look = (hero, cam, time) => {
    d.setTime(time);
    d.place(hero[0], hero[1], d.phys.groundAt(hero[0], hero[1], hero[2], 0.4), 0);
    d.step(30);
    view = cam;
    for (let i = 0; i < 9; i++) draw(); // let grade and fog finish easing in
  };
  const draw = () => d.shoot(view[0], view[1]);
  const meshes = (pred) => {
    const list = [];
    d.scene.traverse((o) => o.material && pred(o) && list.push(o));
    return list;
  };
  /** Swap shader text on a material, returning the undo. */
  const patchShader = (mat, from, to) => {
    const before = mat.onBeforeCompile, key = mat.customProgramCacheKey;
    if (mat.isShaderMaterial) {
      const f = mat.fragmentShader, v = mat.vertexShader;
      if (!f.includes(from) && !v.includes(from)) throw new Error("not found: " + from);
      mat.fragmentShader = f.replace(from, to);
      mat.vertexShader = v.replace(from, to);
      mat.needsUpdate = true;
      return () => ((mat.fragmentShader = f), (mat.vertexShader = v), (mat.needsUpdate = true));
    }
    const k = key.call(mat);
    mat.onBeforeCompile = (sh, r) => {
      before.call(mat, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace(from, to);
      sh.vertexShader = sh.vertexShader.replace(from, to);
    };
    mat.customProgramCacheKey = () => k + "off" + from;
    mat.needsUpdate = true;
    return () => ((mat.onBeforeCompile = before), (mat.customProgramCacheKey = key), (mat.needsUpdate = true));
  };
  const rows = [], sheets = {};
  const test = (island, effect, off) => {
    if (island === "lod") d.land.isles.lods.forEach((l) => ((l.autoUpdate = false), l.levels.forEach((q, n) => (q.object.visible = n === 0))));
    draw();
    const a = grab();
    const undo = off();
    draw();
    draw();
    const b = grab();
    undo();
    draw();
    const pct = changed(a, b);
    rows.push({ island, effect, changedPct: pct });
    (sheets[island] ??= []).push({ effect, pct, a: a.toDataURL("image/jpeg", 0.85), b: b.toDataURL("image/jpeg", 0.85) });
  };
  const passes = d.composer.passes;
  const bloom = passes.find((p) => p.strength !== undefined);
  const grade = passes.find((p) => p.uniforms?.uTint);
  const rock = d.land.isles.material;
  const castleStone = () => meshes((o) => o.material.isMeshStandardMaterial && o.material.normalMap && o.material.roughnessMap && o.material.vertexColors && o.material !== rock && d.land.castles.some((c) => o.parent === c.group))[0]?.material;
  const swap = (obj, key, val, recompile) => () => {
    const old = obj[key];
    obj[key] = val;
    if (recompile) obj.needsUpdate = true;
    return () => ((obj[key] = old), recompile && (obj.needsUpdate = true));
  };
  const atmos = d.atmos.material;

  for (const [id, [x, y, z, w]] of Object.entries(ISLES).filter(([k]) => k === part)) {
    const big = w > 5, hero = [x, z + (big ? 7 : 0), y + 0.5];
    const near = [[x + w * 1.3 + 4, y + 3, z + w * 1.6 + 5], [x, y - w * 0.35, z]];
    look(hero, near, 0.42);
    test(id, "control (nothing disabled)", () => () => {});
    test(id, "PBR texture + noise + splatting", swap(rock, "map", null, true));
    test(id, "normal map", () => {
      const s = rock.normalScale.clone();
      rock.normalScale.set(0, 0);
      return () => rock.normalScale.copy(s);
    });
    test(id, "roughness map", swap(rock, "roughnessMap", null, true));
    test(id, "edge wear", () => patchShader(rock, "chip * side * 0.8", "0.0"));
    test(id, "Fresnel rim", () => {
      const c = rock.userData.rim.value, k = c.clone();
      c.setRGB(0, 0, 0);
      return () => c.copy(k);
    });
    test(id, "sky/ground bounce (GI)", swap(rock, "envMapIntensity", 0));
    test(id, "height fog + aerial perspective", swap(rock, "fog", false, true));
    test(id, "ambient occlusion (screen space)", () => patchShader(atmos, "occ * 0.17", "occ * 0.0"));
    test(id, "volumetric fog", () => patchShader(atmos, "float dens = uDensity", "float dens = 0.0 * uDensity"));
    test(id, "soft shadows", () => {
      const list = meshes((o) => o.isMesh && o.receiveShadow);
      list.forEach((o) => ((o.receiveShadow = false), (o.material.needsUpdate = true)));
      return () => list.forEach((o) => ((o.receiveShadow = true), (o.material.needsUpdate = true)));
    });
    test(id, "ACES tone mapping", swap(d.renderer, "toneMapping", 0));
    test(id, "time-of-day grade", swap(grade, "enabled", false));
    if (big) {
      const stone = castleStone();
      if (stone) test(id, "castle stone normal map", () => {
        const s = stone.normalScale.clone();
        stone.normalScale.set(0, 0);
        return () => stone.normalScale.copy(s);
      });
      look(hero, near, 0.0);
      test(id, "window bloom (night)", swap(bloom, "enabled", false));
    }
    // backlit: a low sun behind the island
    const k = big ? 40 : 13;
    look(hero, [[x - 0.79 * k, y - 0.39 * k, z + 0.45 * k], [x, y - 1, z]], 0.33);
    test(id, "light rays (backlit)", () => patchShader(atmos, "rays * 0.022", "rays * 0.0"));
  }

  if (part === "close") {
    // sunlit cliff face from a few metres: surface maps only
    for (const [id, [x, y, z, w]] of Object.entries(ISLES)) {
      const k = w * 0.75;
      look([x, z - 8, y - 4], [[x + 1.5, y - w * 0.45 + 1, z - k - 4.5], [x, y - w * 0.55, z - k * 0.5]], 0.42);
      test("close", `${id}: normal map`, () => {
        const s = rock.normalScale.clone();
        rock.normalScale.set(0, 0);
        return () => rock.normalScale.copy(s);
      });
      test("close", `${id}: roughness map`, swap(rock, "roughnessMap", null, true));
    }
  }

  if (part === "lod") {
    // same frozen frame from just past the switch distance, near mesh against far mesh
    for (const [id, [x, y, z]] of Object.entries(ISLES)) {
      look([x + 40, z + 100, 30], [[x + 40, y - 14, z + 105], [x, y - 4, z]], 0.42);
      test("lod", `${id}: far mesh instead of near mesh`, () => {
        const i = ["sky", "keep", "s1", "s2", "east"].indexOf(id);
        const node = d.land.isles.lods[i];
        node.autoUpdate = false;
        const show = (k) => node.levels.forEach((q, n) => (q.object.visible = n === k));
        show(1);
        return () => d.land.isles.lods.forEach((q) => (q.autoUpdate = true));
      });
    }
  }

  let lod = {}, sound = {};
  if (part === "water") {
  /* ---- foliage on the islands ---- */
  look([46, 45, 37], [[34, 39, 40], [37, 38, 33]], 0.33);
  const tree = meshes((o) => o.isInstancedMesh && o.material.alphaTest > 0.4 && o.material.normalMap)[0].material;
  test("east", "leaf light-through (subsurface)", () => patchShader(tree, "through * vec3(0.85, 0.75, 0.3)", "vec3(0.0)"));
  test("east", "alpha-cut foliage", swap(tree, "alphaTest", 0, true));
  /* ---- water on the waterfall isle ---- */
  look([49, 45, 37], [[37, 39.6, 51], [42, 36, 45]], 0.42);
  const pool = d.land.falls.poolMeshes[0].material;
  test("east", "pool: refracted bed", () => patchShader(pool, "+ slope * h * 1.1", "+ slope * 0.0"));
  test("east", "pool: caustics", () => patchShader(pool, "caustic * smoothstep", "0.0 * smoothstep"));
  test("east", "pool: depth colour", () => patchShader(pool, "smoothstep(0.0, 0.75, h) * 0.9", "0.0"));
  test("east", "pool: planar reflection", () => patchShader(pool, "0.22 * uPlanar", "0.0 * uPlanar"));
  test("east", "pool: foam", () => patchShader(pool, "col = mix(col, vec3(0.75, 0.93, 1.0) * uLight, foam);", ""));
  look([28, 56, 8], [[36, 11, 55], [38.6, -1.5, 51]], 0.42);
  const fallsRoot = d.land.falls.poolMeshes[0].parent;
  const hide = (pred) => () => {
    const list = fallsRoot.children.filter(pred);
    list.forEach((o) => (o.visible = false));
    return () => list.forEach((o) => (o.visible = true));
  };
  test("east", "spray + mist particles", hide((o) => o.isPoints));
  test("east", "waterfall strands", hide((o) => o.geometry.attributes.aPhase));
  const foam = fallsRoot.children[fallsRoot.children.length - 1];
  test("east", "foam + splash rings", () => ((foam.visible = false), () => (foam.visible = true)));
  test("east", "draw-order fix (old order restored)", () => {
    const old = fallsRoot.children.map((o) => o.renderOrder);
    fallsRoot.children.forEach((o) => (o.renderOrder = 0));
    return () => fallsRoot.children.forEach((o, i) => (o.renderOrder = old[i]));
  });

  /* ---- level of detail and culling ---- */
  for (const [name, hero, cam] of [["near", [46, 45, 37], [[30, 41, 66], [45, 30, 42]]], ["far", [-90, 100, 30], [[-90, 22, 100], [46, 24, 40]]]]) {
    look(hero, cam, 0.42);
    lod[name] = {
      islandLevels: d.land.isles.lods.map((l) => l.getCurrentLevel()),
      islandTris: d.land.isles.lods.map((l) => l.levels[l.getCurrentLevel()].object.geometry.attributes.position.count / 3),
      castleShadows: d.land.castles.slice(4).map((c) => c.group.children.some((o) => o.castShadow)),
      visibleGrassChunksOnIsles: d.land.scatters[3].chunks.size && [...d.land.scatters[3].chunks.values()].filter((c) => c.hi[0]?.visible).length,
    };
  }

  /* ---- waterfall sound: real output level from the audio graph ---- */
  const sfx = d.sfx;
  sfx.setVolume(1, false);
  sfx.unlock();
  const an = sfx.ctx.createAnalyser();
  sfx.master.connect(an);
  const rms = async (level) => {
    sfx.falls(level);
    await new Promise((r) => setTimeout(r, 1500));
    const a = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(a);
    return +Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length).toFixed(4);
  };
  const at = (cam) => (look([46, 45, 37], cam, 0.42), +d.fallsLoudness().toFixed(3));
  const loud = { atSplash: at([[36, 2, 55], [38, -1, 51]]), at25m: at([[38, 3, 76], [38, -1, 51]]), atCrossroads: at([[0, 8, 45], [38, -1, 51]]) };
  for (const [k, v] of Object.entries(loud)) sound[k] = { level: v, rms: await rms(v) };

  }

  /* ---- composite proof sheets ---- */
  const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; });
  const images = {};
  for (const [id, list] of Object.entries(sheets)) {
    const W = 320, H = 180, cols = 3;
    const s = document.createElement("canvas");
    s.width = cols * (2 * W + 8);
    s.height = Math.ceil(list.length / cols) * (H + 18);
    const g = s.getContext("2d");
    g.fillStyle = "#222";
    g.fillRect(0, 0, s.width, s.height);
    g.font = "12px sans-serif";
    for (let i = 0; i < list.length; i++) {
      const X = (i % cols) * (2 * W + 8), Y = Math.floor(i / cols) * (H + 18);
      g.drawImage(await load(list[i].a), X, Y + 18, W, H);
      g.drawImage(await load(list[i].b), X + W, Y + 18, W, H);
      g.fillStyle = "#fff";
      g.fillText(`${list[i].effect}: ON | OFF  (${list[i].pct}% of pixels differ)`, X + 4, Y + 13);
    }
    images[id] = s.toDataURL("image/jpeg", 0.82);
  }
  return { rows, lod, sound, images };
}, [ISLES, part]);

for (const [id, u] of Object.entries(result.images)) fs.writeFileSync(`${out}/proof-${part === "water" ? "water" : id}.jpg`, Buffer.from(u.split(",")[1], "base64"));
delete result.images;
result.errors = [...new Set(errors)];
fs.writeFileSync(`${out}/proof-${part}.json`, JSON.stringify(result, null, 1));
const byEffect = {};
for (const r of result.rows) (byEffect[r.effect] ??= {})[r.island] = r.changedPct;
for (const [e, v] of Object.entries(byEffect)) console.log(e.padEnd(38), Object.entries(v).map(([k, p]) => `${k}:${p}`).join("  "));
console.log(JSON.stringify(result.lod), JSON.stringify(result.sound), "errors", JSON.stringify(result.errors.slice(0, 3)));
await browser.close();

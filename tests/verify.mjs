// On/off rendering proof: each effect is shot with it on and off (or at two times) and the changed
// pixels are counted. One browser, one view at a time. usage: node tests/verify.mjs [ids]
import { open } from "./lib.mjs";
import fs from "fs";
const only = process.argv[2]?.split(",");
const { browser, page, errors } = await open({ width: 360, height: 202, bypassCSP: true, init: `localStorage.setItem("aetherfall.settings.v2", JSON.stringify({ quality: "high", fps: 30 }))` });
await page.evaluate(() => window.__game.debug.setHeadless(true));
await page.keyboard.press("Enter"); await page.waitForTimeout(800);
const press = (t) => page.evaluate((t) => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === t)?.click(), t);
await press("New Game"); await page.waitForTimeout(2500); await press("Select");
await page.waitForFunction(() => window.__game.debug.state().mode === "play", null, { polling: 500 });
await page.evaluate(() => {
  const d = window.__game.debug;
  d.setPeaceful(true);
  const mats = () => { const s = new Set(); d.scene.traverse((o) => [].concat(o.material || []).forEach((m) => s.add(m))); return [...s]; };
  const grab = () => { const c = document.createElement("canvas"), s = document.querySelector("canvas"); c.width = s.width; c.height = s.height; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(s, 0, 0); return c; };
  const undo = [];
  /** Rewrite a piece of fragment shader in every material that contains it. */
  const shader = (list, from, to) => {
    let hits = 0;
    for (const m of list) {
      const orig = m.onBeforeCompile, key = m.customProgramCacheKey;
      let probe = m.fragmentShader?.includes(from);
      const wrap = function (sh, r) { orig.call(this, sh, r); if (sh.fragmentShader.includes(from)) hits++; sh.fragmentShader = sh.fragmentShader.split(from).join(to); };
      m.onBeforeCompile = wrap; const tag = "v" + Math.random(); m.customProgramCacheKey = () => key.call(m) + tag; m.needsUpdate = true;
      undo.push(() => { m.onBeforeCompile = orig; m.customProgramCacheKey = key; m.needsUpdate = true; });
    }
    return () => hits;
  };
  const prop = (list, k, v) => { for (const m of list) { const old = m[k]; if (old == null) continue; m[k] = v(old); m.needsUpdate = true; undo.push(() => { m[k] = old; m.needsUpdate = true; }); } };
  const pass = () => d.atmos.material;
  // one frame at a time: wait for it to finish before queuing the next, or frames pile up in memory
  const flush = async () => { const gl = d.renderer.getContext(); d.renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); await new Promise((r) => setTimeout(r, 200)); };
  window.V = { d, flush, mats, grab, shader, prop, pass, undo,
    compare(a, b) {
      const w = a.width, h = a.height, A = a.getContext("2d").getImageData(0, 0, w, h).data, B = b.getContext("2d").getImageData(0, 0, w, h).data;
      let n = 0; for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 12) n++;
      return (100 * n) / (w * h);
    } };
});
const Y = "d.land.castles[0].origin.y";
const lake = { at: [46, 62], cam: "[[46,4.5,62],[46,-1.5,40]]", time: 0.42 };
const start = { at: [0, 42], cam: "[[4,8,52],[-2,3,24]]", time: 0.4 };
const CHECKS = {
  R31_refraction: { ...lake, off: "V.shader(V.mats().filter((m) => m.uniforms?.uRefr), 's * 0.09 * clamp(d, 0.0, 1.0)', 'vec2(0.0)')" },
  R32_caustics: { ...lake, off: "V.shader(V.mats().filter((m) => m.isMeshStandardMaterial && m.vertexColors && m.map && m.normalMap && m.roughnessMap), 'vec3(0.25, 0.55, 0.5) * c *', 'vec3(0.0) * c *')" },
  R33_reflection: { ...lake, off: "V.shader(V.mats().filter((m) => m.uniforms?.uRefr), '0.18 * smoothstep(0.1, 0.6, d)', '0.0')" },
  R2_normal_maps: { ...start, off: "for (const m of V.mats()) if (m.normalMap) { const s = m.normalScale.clone(); m.normalScale.set(0, 0); V.undo.push(() => m.normalScale.copy(s)); }" },
  R3_roughness_maps: { ...start, off: "V.prop(V.mats(), 'roughnessMap', () => null)" },
  R13_env_map: { ...start, off: "V.prop(V.mats(), 'envMapIntensity', () => 0)" },
  R15_ambient_occlusion: { ...start, off: "V.shader([V.pass()], 'occ * 0.17', 'occ * 0.0')" },
  R17_subsurface: { at: [179, 8], cam: "[[196,9,18],[186,4,0]]", time: 0.3, off: "V.shader(V.mats().filter((m) => m.customProgramCacheKey().includes('sss')), '* back * 1.3', '* back * 0.0')" },
  R18_fresnel_rim: { at: [0, 40], cam: "[[1.2,1.9,37.9],[0,1.1,40]]", time: 0.3, off: "V.shader([d.heroRig().mat], 'totalEmissiveRadiance += uRim', 'totalEmissiveRadiance += 0.0 * uRim')" },
  R24_light_rays: { at: [0, 100], cam: "(()=>{const p=V.d.atmos.uniforms.uSunDir.value; return [[0,14,60],[p.x*40,14+p.y*40,60+p.z*40]]})()", time: 0.3, off: "V.shader([V.pass()], 'rays * 0.022', 'rays * 0.0')" },
  R35_waterfall: { at: [20, 70], cam: "[[25,14,68],[40,16,49]]", time: 0.42, later: 8 },
  R34_gorge_river: { at: [88, 62], cam: "[[90,14,58],[96,0,73]]", time: 0.42, later: 8 },
  R34_lava_river: { at: [84, 0], cam: "[[84,9,-1],[90,0,-12]]", time: 0.42, later: 8 },
  R40_lightning: { at: [0, 42], cam: "[[0,8,52],[0,45,-80]]", time: 0.0, off: null, on: "d.bolts.strike(0, 42, -1.57); d.bolts.update(0.01, 0, 42, false)" },
  R8_ridged_rock: { at: [62, 60], cam: "[[108,17,57],[88,2,74]]", time: 0.42 },
  R12_seal_gem: { at: [0, -10], y: Y + "+1", cam: "(()=>{const g=d.land.castles[0].gem;return [[g.x+1.6,g.y+0.4,g.z+2],[g.x,g.y,g.z]]})()", time: 0.42, later: 45 },
};
fs.mkdirSync("shots/verify", { recursive: true });
for (const [id, c] of Object.entries(CHECKS)) {
  if (only && !only.some((o) => id.startsWith(o + "_") || id === o)) continue;
  try {
    const r = await page.evaluate(async (c) => {
      const V = window.V, d = V.d;
      d.setTime(c.time);
      d.place(c.at[0], c.at[1], d.phys.groundAt(c.at[0], c.at[1], c.y ? new Function("d", "return " + c.y)(d) : 30, 0.4), 0);
      d.step(20);
      let aimed = false;
      // aim once, then redraw the frozen frame so nothing but the toggled effect can change
      const shoot = async (again) => { if (!aimed || again) { const k = new Function("d", "V", "return " + c.cam)(d, V); d.shoot(k[0], k[1]); } else d.drawOnly(); const g = V.grab(); await V.flush(); return g; };
      for (let i = 0; i < 4; i++) await shoot(true);
      aimed = true;
      if (c.on) new Function("d", "V", c.on)(d, V);
      const a = await shoot();
      let b = null, pct = null, noise = null;
      if (c.off) {
        noise = V.compare(a, await shoot());
        new Function("d", "V", c.off)(d, V);
        await shoot(); b = await shoot(); pct = V.compare(a, b);
        V.undo.splice(0).forEach((f) => f());
      } else if (c.later) { d.step(c.later); b = await shoot(true); pct = V.compare(a, b); }
      else if (c.on) { d.bolts.update(1, 0, 42, false); b = await shoot(); pct = V.compare(a, b); }
      const sheet = document.createElement("canvas");
      sheet.width = a.width * (b ? 2 : 1); sheet.height = a.height;
      const x = sheet.getContext("2d"); x.drawImage(a, 0, 0); if (b) x.drawImage(b, a.width, 0);
      return { u: sheet.toDataURL("image/jpeg", 0.85), pct, noise, calls: window.__game.info().calls };
    }, c);
    fs.writeFileSync(`shots/verify/${id}.jpg`, Buffer.from(r.u.split(",")[1], "base64"));
    console.log(`${id}: changed ${r.pct?.toFixed(2) ?? "-"}% (idle noise ${r.noise?.toFixed(2) ?? "-"}%) draws ${r.calls}`);
  } catch (e) { console.log(id, "ERROR", e.message.slice(0, 200)); }
}
console.log("errors", [...new Set(errors)].slice(0, 3).map((e) => e.slice(0, 300)));
await browser.close();

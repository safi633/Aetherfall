import * as T from "three";
import { Animator, HIT_WINDOW, calm, swingDuration } from "./anim";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Sfx } from "./audio";
import { Music } from "./music";
import { createOcean } from "./ocean";
import { createShips } from "./ships";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { createAtmosPass, GradeShader } from "./render/post";
import { createEnvMap, heroSurfaces, moss, foil } from "./render/surfaces";
import { renderReflection } from "./render/reflect";
import { createBoulders, createFrost, createSkyBolts, plantFeet, createImpostors } from "./render/extras";
import { createGorge } from "./gorge";
import { cullPass, restorePass } from "./render/passcull";
import { inGorge } from "./world";
import { SEA, waveAt } from "./isle";
import { createKraken } from "./kraken";
import { createCitadel } from "./citadel";
import { createWyrm } from "./wyrm";
import { sunDirection } from "./nature";
import { createHalos } from "./halos";
import { castleMaterials, paneMaterial } from "./castle";
import type { Beast, Host } from "./beast";
import { CITADEL } from "./isle";
import { CURRENT, SEEN_CELL, SEEN_N, MAP_HALF, shoreR } from "./isle";
import { createSky, skyUniforms, UNDERWATER } from "./sky";
import { CONFIG } from "./config";
import { Door } from "./castle";
import { ENV, installEnvShading, skyAt, clockLabel } from "./env";
import { createDrake, LAIR } from "./drake";
import { createBiomes } from "./biomes";
import { createGore } from "./gore";
import { compactStatic } from "./render/compact";
import { createStream } from "./stream";
import { createFires } from "./fire";
import { grounding, hullGap } from "./shipnav";
import { createCamBlock } from "./camblock";
import { countTris, heroRig, type HeroId } from "./heroes";
import { captureMap } from "./mapcapture";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { SaveData, Settings } from "./settings";
import { Particles, Rings, Trail, createOrb, pointScale } from "./fx";
import { GUARD_HOME, landscape } from "./land";
import { createCape } from "./render/cape";
import { knight, type Rig } from "./models";
import { Mover, PLAYER_CFG, type MoverCfg } from "./physics";
import {
  abs, biome, castleBase, clamp, cos, height, hypot, initial, islands, LAKE, max, min, PI, realms, sin, smooth,
  waterDepth, waterLevel, FALL_KEEP, SKY_Y, isIce, lavaSurface, POND, RIVER, riverZ, riverBed, LAVA_MOUTH, type EnemyInfo, type Input, type Status,
} from "./world";

export const STEP = 1 / 60;
const DEG = PI / 180;
const BLAST_CD = 6,
  SPRING_V = 21,
  SPRING_CD = 0.5,
  GRAV = 20;
const DMG = [20, 20, 34];
const lerpAngle = (a: number, b: number, k: number) => {
  let d = ((b - a + PI) % (2 * PI)) - PI;
  if (d < -PI) d += 2 * PI;
  return a + d * k;
};

type Enemy = {
  id: number;
  name: string;
  boss: boolean;
  idx: number;
  rig: Rig;
  anim: Animator;
  mover: Mover;
  scale: number;
  hp: number;
  max: number;
  home: [number, number];
  homeY: number;
  state: "idle" | "chase" | "windup" | "strike" | "recover" | "stagger" | "dead";
  t: number;
  face: number;
  dmg: number;
  speed: number;
  aggro: number;
  cool: number;
  struck: boolean;
  flash: number;
  hitAnim: number;
  deadT: number;
  respawn: number;
  knx: number;
  knz: number;
  vis: number;
  px: number;
  py: number;
  pz: number;
  lod?: T.Mesh;
};

export type Mode = "menu" | "play" | "pause";
export type Hooks = { status: (s: Status) => void; save: (s: SaveData) => void; rest?: () => void };

/** Grass and flower density, and scenery draw distance, per quality preset. */
const DETAIL: Record<Settings["quality"], [density: number, distance: number]> = { low: [0.65, 0.8], medium: [0.85, 0.95], high: [1, 1.1] };

export function createGame(canvas: HTMLCanvasElement, input: Input, hooks: Hooks, initialSettings: Settings) {
  installEnvShading();
  let settings = initialSettings;
  const coarse = matchMedia("(pointer: coarse)").matches; // phones and tablets
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.info.autoReset = false;
  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0xe9d3bd, 0.0075);
  const camera = new T.PerspectiveCamera(58, 1, 0.08, 420);
  const skyBox = createSky();
  scene.add(skyBox.mesh);

  /* ---------------- post processing ---------------- */
  const target = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4, depthTexture: new T.DepthTexture(4, 4) });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new T.Vector2(256, 256), 0.32, 0.45, 1.25);
  composer.addPass(bloom);
  // bloom is a soft glow: smaller buffers look the same and cost far less fill
  let bloomScale = coarse ? 0.65 : 1;
  const bloomFull = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => bloomFull(Math.round(w * bloomScale), Math.round(h * bloomScale));
  const output = new OutputPass(); // only needed when the grade pass (which tone maps too) is off
  composer.addPass(output);
  const refraction = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType });
  // Quality is never lowered behind the player's back. A device that cannot hold
  // the chosen rate steps the frame rate down (to 30) instead; resolution only
  // changes when the player turns Battery Saver on.
  let fpsCap = 240,
    slow = 0,
    capHeld = 0,
    capWait = 20;
  let refrScale = 0.5,
    dirty = true;
  const bufSize = new T.Vector2();
  // Optional, off by default: resolution dips in heavy moments and recovers afterwards
  let dynScale = 1,
    dynT = 0,
    dynGood = 0;
  const dynamicRes = (dt: number, fps: number, target: number) => {
    if ((dynT += dt) < 1) return;
    dynT = 0;
    dynGood = fps > target * 0.95 ? dynGood + 1 : 0;
    const next = fps < target * 0.85 ? Math.max(0.7, dynScale - 0.1) : dynGood >= 4 ? Math.min(1, dynScale + 0.1) : dynScale;
    if (Math.abs(next - dynScale) < 0.01) return;
    dynScale = next;
    dynGood = 0;
    resize();
  };
  const resize = () => {
    const w = canvas.clientWidth || innerWidth,
      h = canvas.clientHeight || innerHeight;
    // phones have far more pixels than the eye can separate at arm's length: High caps at 1.5x (compared by screenshot)
    // every preset draws the scene at the same resolution, so characters look the same on all of
    // them; Low and Medium save on effects and far detail instead
    const cap = coarse ? 1.5 : 2;
    const pr = (settings.saver ? 0.75 : 1) * (settings.dynRes ? dynScale : 1) * min(devicePixelRatio, cap, Math.sqrt(3200000 / (w * h)));
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    renderer.getDrawingBufferSize(bufSize);
    refraction.setSize(max(4, Math.round(bufSize.x * refrScale)), max(4, Math.round(bufSize.y * refrScale)));
    camera.aspect = w / h;
    camera.fov = w < h ? 72 : 58;
    camera.updateProjectionMatrix();
    pointScale.value = h / (2 * Math.tan((camera.fov * PI) / 360));
    dirty = true;
  };
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", resize);
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  /* ---------------- lights ---------------- */
  const sun = new T.DirectionalLight(0xffdcab, 3.1);
  sun.shadow.mapSize.setScalar(2048);
  const SH = 30;
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 130 });
  sun.shadow.normalBias = 0.05;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 3;
  const hemi = new T.HemisphereLight(0xa9c6ff, 0x8a7458, 1.5);
  const torchLight = new T.PointLight(0xffa24a, 0, 16, 1.6);
  const fxLight = new T.PointLight(0x66ddff, 0, 24, 1.5);
  scene.add(sun, sun.target, hemi, torchLight, fxLight);

  /* ---------------- world ---------------- */
  // scenery built through this gets 16-bit normals and colours (creatures and cloth are left alone);
  // the packing itself waits until everything that merges these geometries has run
  const scenery: T.Object3D[] = [];
  const packed = <R,>(make: () => R) => {
    const from = scene.children.length;
    const made = make();
    scenery.push(...scene.children.slice(from));
    return made;
  };
  // direct scene children made by the builders below that chunk loading may unload (see stream.ts)
  const streamable: T.Object3D[] = [];
  const streamed = <R,>(make: () => R) => {
    const from = scene.children.length;
    const made = make();
    streamable.push(...scene.children.slice(from));
    return made;
  };
  const land = streamed(() => packed(() => landscape(scene, false)));
  const panePoints: T.Vector3[] = [];
  for (const castle of land.castles) {
    castle.group.updateWorldMatrix(true, true);
    castle.group.traverse((o) => {
      if (!(o instanceof T.Mesh) || o.material !== paneMaterial) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) panePoints.push(o.localToWorld(new T.Vector3(p.getX(i), p.getY(i), p.getZ(i))));
    });
  }
  const gorge = packed(() => createGorge(scene, land.phys));
  const phys = land.phys;
  land.water.uniforms.uRefr.value = refraction.texture;
  createOcean(scene, initialSettings.quality === "low" ? 0.75 : 1);
  const sfx = new Sfx();
  const music = new Music(() => sfx.context(), initialSettings);
  sfx.onLoud = () => music.duck();
  let heroId: HeroId = settings.hero;
  let hero = heroRig(scene, heroId, 1);
  const cape = createCape(scene);
  let capeGust: number | null = null; // test override
  const capeEnv = () => ({
    grounded: heroMover.grounded,
    swimming,
    wind: capeGust ?? (area.includes("Frost") ? 3.2 : ships.driven >= 0 ? 2.2 : 0.7 + 0.5 * sin(t * 0.31)),
  });
  let heroAnim = new Animator(hero);
  // Fresnel rim light so characters read clearly against the world
  function rim(mat: T.MeshStandardMaterial, color: T.Color, strength = 0.55) {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uRim = { value: color };
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>\n totalEmissiveRadiance += uRim * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0) * ${strength.toFixed(2)};`,
        );
    };
    mat.customProgramCacheKey = () => "rim" + strength;
  }
  const heroRim = new T.Color(0x9fc4ff);
  rim(hero.mat, heroRim);
  const env = createEnvMap(renderer);
  const dress = (mat: T.MeshStandardMaterial, strength: number) => {
    heroSurfaces(mat);
    env.add(mat, strength);
  };
  dress(hero.mat, 1);
  moss(castleMaterials().stone);
  env.add(land.isles.material, 0.4); // sky and ground bounce on the island cliffs
  // the waterfall isle's pool: a second, small reflection drawn only when close
  const poolView = new T.Sphere(land.falls.pool, 4),
    poolNear = new T.Vector3(land.falls.pool.x, land.falls.pool.y, land.falls.pool.z);

  const motes = new T.Points(new T.BufferGeometry(), new T.PointsMaterial({ size: 0.075, transparent: true, opacity: 0.85 }));
  const moteData = new T.BufferAttribute(new Float32Array(600), 3);
  motes.geometry.setAttribute("position", moteData);
  motes.frustumCulled = false;
  scene.add(motes);
  const gore = createGore(scene);
  const biomes = streamed(() => packed(() => createBiomes(scene, phys, land.spots)));
  biomes.pondWater.uniforms.uRefr.value = refraction.texture;
  let tod = CONFIG.startTime,
    snowCover = 0.25,
    burnT = 0,
    burning = false,
    freezing = false,
    hazardSfx = 0,
    bubbleT = 0,
    stepSide = 1;
  Door.onMove = (dx, dy, dz) => {
    if (mode === "play" && hypot(dx - heroMover.x, dz - heroMover.z) < 14 && abs(dy - heroMover.y) < 6) sfx.door();
  };
  const drake = createDrake(scene, {
    phys, sfx,
    get rings() { return rings; },
    shake: (n) => (shake = max(shake, n)),
    hurt: (d, fx, fz) => hurtPlayer(d, fx, fz),
    flash: (fx, fy, fz) => {
      fxLight.position.set(fx, fy, fz);
      flashL = 1;
      fxLightT = 1;
    },
    slain: () => {
      sfx.seal();
      say("The Storm Dragon has fallen", 4.5);
      hitstop = max(hitstop, 0.15);
      save();
    },
  });
  // window and doorway positions of the original castles, clustered from their glowing geometry
  const glowAt = new Map<string, T.Vector3>();
  scene.traverse((o) => {
    const mm = o as T.Mesh;
    if (!mm.isMesh || mm.material !== castleMaterials().glow) return;
    const a = mm.geometry.attributes.position;
    for (let i = 0; i < a.count; i += 4) {
      const v = new T.Vector3().fromBufferAttribute(a as T.BufferAttribute, i).applyMatrix4(mm.matrixWorld);
      glowAt.set(`${Math.round(v.x / 3)},${Math.round(v.y / 3)},${Math.round(v.z / 3)}`, v);
    }
  });
  const citadel = packed(() => createCitadel(scene, phys));
  const halos = createHalos(scene, [...glowAt.values(), ...citadel.lights]);
  const host: Host = { sfx, shake: (n) => (shake = max(shake, n)), hurt: (d, fx, fz) => hurtPlayer(d, fx, fz), say: (s, d) => say(s, d) };
  const ships = createShips(scene, host, (x, z, r) => phys.overlaps(x, z, r, SEA - 0.3, 2.5, 0));
  const krakens = [
    createKraken(scene, host, 0.3, "Reef Kraken", ships.ships, ships.damage),
    createKraken(scene, host, 3.5, "Black Kraken", ships.ships, ships.damage),
  ];
  const wyrm = createWyrm(scene, host, phys, () => {
    sfx.seal();
    say("The Ember Wyrm has fallen", 4.5);
    save();
  });
  const beasts: Beast[] = [wyrm.beast, ...krakens.map((k) => k.beast)];
  const climates = [0xe6d2bf, 0xd3e3f6, 0xe39a78, 0xefcdd8, 0xe6d2bf, 0xd8dfea].map((c) => new T.Color(c));

  const sparks = new Particles(scene, 420, true); // pooled
  const smoke = new Particles(scene, 160, false);
  const rings = new Rings(scene, 6);
  const trail = new Trail(scene);
  const orbs = [0, 1, 2].map(() => {
    const o = createOrb();
    scene.add(o.group);
    return { ...o, pos: new T.Vector3(), dir: new T.Vector3(), life: 0, on: false };
  });
  const scorchGeo = new T.CircleGeometry(1, 20).rotateX(-PI / 2);
  const scorches = [0, 1, 2, 3, 4].map(() => {
    const m = new T.Mesh(scorchGeo, new T.MeshBasicMaterial({ color: 0x120c08, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.visible = false;
    scene.add(m);
    return { m, t: 0 };
  });
  let scorchI = 0;

  /* ---------------- seals / gems / guards ---------------- */
  const gemMat = new T.MeshStandardMaterial({ color: 0xffbd2e, emissive: 0xff9300, emissiveIntensity: 2.4, flatShading: true });
  const gemGeo = new T.OctahedronGeometry(0.42, 0).scale(1, 1.7, 1);
  const gems = realms.map((_, i) => {
    const g = new T.Mesh(gemGeo, gemMat);
    g.position.copy(land.castles[i].gem);
    scene.add(g);
    return g;
  });

  const enemies: Enemy[] = [];
  let enemyId = 0;
  const ecfg = (s: number): MoverCfg => ({ r: 0.5 * s, head: 1.9 * s, step: 0.45, gravity: GRAV, accGround: 9, accAir: 2 });
  function freeSpot(x: number, z: number, y: number, r: number): [number, number] {
    for (let k = 0; k < 40; k++) {
      const a = k * 2.4,
        d = k * 0.45;
      const px = x + cos(a) * d,
        pz = z + sin(a) * d;
      const gy = phys.groundAt(px, pz, y + 2, 0.5);
      if (!phys.overlaps(px, pz, r + 0.3, gy, 1.9, 0.45)) return [px, pz];
    }
    return [x, z];
  }
  function spawnEnemy(name: string, boss: boolean, idx: number, hx: number, hz: number, hy: number) {
    const scale = boss ? 1.15 : 1.0;
    const [fx, fz] = freeSpot(hx, hz, hy, 0.6 * scale);
    // each biome has its own kind of foe
    const kinds: [string, [number, number]][] = [["Shade Soldier", [0x493953, 0xff5030]], ["Frost Wraith", [0x8fc4e0, 0xe8fbff]], ["Cinder Revenant", [0x2b1a1c, 0xff8a10]], ["Thorn Warden", [0x3f6b4a, 0xff8ac0]]];
    const home = biome(hx, hz);
    if (!boss) name = kinds[home][0];
    const rig = knight(scene, true, boss ? undefined : kinds[home][1]);
    const rimColor = new T.Color(0x552233);
    rim(rig.mat, rimColor, 0.9);
    rig.mat.userData.rim = rimColor;
    dress(rig.mat, 0.6);
    rig.body.scale.setScalar(scale);
    const mover = new Mover(ecfg(scale));
    mover.place(fx, phys.groundAt(fx, fz, hy + 2, 0.5), fz);
    const e: Enemy = {
      id: enemyId++, name, boss, idx, rig, anim: new Animator(rig), mover, scale,
      hp: boss ? 60 : 40, max: boss ? 60 : 40, home: [fx, fz], homeY: mover.y, state: "idle", t: 0, face: PI,
      dmg: boss ? 14 : 8, speed: boss ? 2.7 : 3.4, aggro: boss ? 11 : 13, cool: 0, struck: false, flash: 0,
      hitAnim: 0, deadT: -1, respawn: 0, knx: 0, knz: 0, vis: 1, px: fx, py: mover.y, pz: fz,
    };
    e.lod = lodFor(rig, boss ? "boss" : name);
    enemies.push(e);
    return e;
  }
  // distance LOD geometry: the knight merged at its rest pose
  const lodCache = new Map<string, T.BufferGeometry>();
  const lodFor = (rig: Rig, key: string) => {
    let lodGeo = lodCache.get(key);
    if (!lodGeo) {
      const keepP = rig.body.position.clone(),
        keepS = rig.body.scale.clone();
      rig.body.position.set(0, 0, 0);
      rig.body.scale.setScalar(1);
      rig.body.updateMatrixWorld(true);
      const gs: T.BufferGeometry[] = [];
      rig.body.traverse((o) => o instanceof T.Mesh && gs.push(o.geometry.clone().applyMatrix4(o.matrixWorld)));
      lodGeo = mergeGeometries(gs)!;
      lodCache.set(key, lodGeo);
      gs.forEach((g) => g.dispose());
      rig.body.position.copy(keepP);
      rig.body.scale.copy(keepS);
    }
    const mesh = new T.Mesh(lodGeo, rig.mat);
    mesh.visible = false;
    rig.body.add(mesh);
    return mesh;
  };
  realms.forEach((r, i) => spawnEnemy(r.name + " Sentinel", true, i, GUARD_HOME[i][0], GUARD_HOME[i][1], i === 4 ? SKY_Y : castleBase(i)));
  const minionHomes: [number, number][] = [
    [8, 12], [-9, 3], [13, -8], [-14, 24], [-61, -22], [-77, -26], [66, -26], [82, -29],
    [-48, 80], [-67, 78], [20, 52], [-30, 36], [50, -8], [5, -52],
  ];
  minionHomes.forEach(([x, z]) => spawnEnemy("Shade Soldier", false, -1, x, z, height(x, z)));
  const heroMover = new Mover({ ...PLAYER_CFG, gravity: GRAV });

  /* ---------------- state ---------------- */
  let x = 0, z = 42, yaw = 0, pitch = -0.1, face = 0, t = 0;
  let hp = 100, stamina = 100, visY = 0;
  let notify = "", until = 0, signText = "";
  let hitstop = 0, shake = 0, flashL = 0, fxLightT = 0, impactT = 0;
  let hurtT = 0, hurtAnim = 0, deadT = -1, landT = 0, stepT = 0, fromIsle = false;
  let dashT = 0, iframes = 0, jumpBuf = 0, flight = 0, staminaIdle = 9, exhausted = false;
  let blastCd = 0, castT = -1, castFired = false, springCd = 0, springAnimT = -1, charges = 2, trample = false;
  let comboReset = 0, lastCombo = 2, atkCool = 0, atkBuffer = 0;
  let swimming = false, jumpOut = 0, strokeT = 0, under = false;
  let camDist = 6, softDist = 6, camY = 0, indoor = 0;
  let targetInfoT = 0, targetEnemy: Enemy | null = null;
  let atk = { active: false, combo: 0, t: 0, dur: 0.5, queued: false, hit: new Set<number>() };
  let mode: Mode = "menu";
  let peaceful = false;
  const seals: number[] = [];
  const places = new Set<string>();
  const seen = new Uint8Array(SEEN_N * SEEN_N);
  let area = "", areaSeq = 0, autoSave = 8;
  let checkpoint: [number, number, number] = [-4.5, height(-4.5, 44), 44];
  const lastSafe = new T.Vector3(0, height(0, 42), 42);
  const heroPrev = new T.Vector3();
  const orbsHp: { m: T.Mesh; x: number; y: number; z: number; life: number }[] = [];
  const hpOrbGeo = new T.SphereGeometry(0.2, 10, 8);
  const hpOrbMat = new T.MeshBasicMaterial({ color: new T.Color(3, 0.5, 0.7) });

  function say(text: string, duration = 2.6) {
    notify = text;
    until = t + duration;
  }
  function die() {
    deadT = 0;
    sfx.death();
    atk.active = false;
    castT = -1;
    springAnimT = -1;
  }
  /** Damage over time from lava, thorns and freezing water. */
  function drain(amount: number) {
    if (hp <= 0) return;
    hp = max(0, hp - amount);
    hurtT = max(hurtT, 0); // no passive healing while a hazard is draining
    if (hp <= 0) die();
  }
  function teleport(nx: number, nz: number, yHint: number, newYaw = 0, exact = false) {
    x = nx;
    z = nz;
    yaw = newYaw;
    pitch = -0.1;
    face = newYaw;
    const gy = exact ? max(yHint, phys.groundAt(nx, nz, yHint + 0.3, 0.3)) : phys.groundAt(nx, nz, yHint + 0.5, 0.5);
    heroMover.place(nx, gy, nz);
    heroMover.grounded = !exact || gy - yHint < 0.3;
    visY = camY = gy;
    heroPrev.set(nx, gy, nz);
    lastSafe.set(nx, gy, nz);
    flight = 0;
    atk.active = false;
    trample = swimming = false;
    camDist = 6;
    softDist = 6;
    input.held.clear();
    input.pressed.clear();
    cape.reset();
  }
  const isSky = () => heroMover.y > SKY_Y - 6 && hypot(heroMover.x - 31, heroMover.z + 26) < 13.5;
  function spend(n: number) {
    stamina = max(0, stamina - n);
    staminaIdle = 0;
  }

  /* ---------------- helpers ---------------- */
  const _a = new T.Vector3(),
    _b = new T.Vector3();
  function enemyCenterDist(e: Enemy, px: number, py: number, pz: number) {
    const m = e.mover;
    const dy = py < m.y ? m.y - py : py > m.y + 1.9 * e.scale ? py - (m.y + 1.9 * e.scale) : 0;
    return hypot(hypot(px - m.x, pz - m.z), dy);
  }
  function hurtPlayer(dmg: number, fx: number, fz: number) {
    if (hp <= 0 || iframes > 0 || dashT > 0 || peaceful) return;
    const toX = fx - heroMover.x,
      toZ = fz - heroMover.z,
      d = hypot(toX, toZ) || 1;
    const fwdX = sin(face),
      fwdZ = -cos(face);
    const blocking = input.held.has("block") && stamina > 0 && !atk.active && castT < 0 && springAnimT < 0 && !swimming;
    if (blocking && (toX * fwdX + toZ * fwdZ) / d > 0.1) {
      spend(15);
      dmg *= 0.15;
      sfx.clang();
      _a.set(heroMover.x + fwdX * 0.7, heroMover.y + 1.3, heroMover.z + fwdZ * 0.7);
      sparks.burst(_a.x, _a.y, _a.z, 14, 5, 0.35, 0.18, 0xfff0b0, 8);
      heroMover.vx -= (toX / d) * 3;
      heroMover.vz -= (toZ / d) * 3;
      shake = max(shake, 0.12);
      iframes = 0.25;
    } else {
      hurtT = 0.65;
      hurtAnim = 1;
      iframes = 0.7;
      heroMover.vx -= (toX / d) * 5;
      heroMover.vz -= (toZ / d) * 5;
      sfx.hurt();
      shake = max(shake, 0.3);
      impact(0.04);
      atk.active = false;
      atk.queued = false;
      castT = -1;
    }
    hp = max(0, hp - dmg);
    if (hp <= 0) {
      deadT = 0;
      sfx.death();
      atk.active = false;
      castT = -1;
      springAnimT = -1;
      trail.update(0, false, _a, _b);
    }
  }
  function killEnemy(e: Enemy) {
    e.state = "dead";
    e.deadT = 0;
    e.hp = 0;
    e.respawn = e.boss ? 1e9 : 35;
    const kx = e.mover.x - heroMover.x,
      kz = e.mover.z - heroMover.z,
      kd = hypot(kx, kz) || 1;
    gore.spray(e.mover.x, e.mover.y + 1.1, e.mover.z, kx / kd, kz / kd, true);
    gore.stain(e.mover.x, phys.groundAt(e.mover.x, e.mover.z, e.mover.y + 0.5, 0.3), e.mover.z, 0.9);
    impact(0.12);
    if (e.boss) {
      seals.push(e.idx);
      sfx.seal();
      say(
        seals.length === 5
          ? "All five seals restored"
          : realms[e.idx].name + " seal restored" + (e.idx === 4 ? " • Step off the isle to glide home" : ""),
        4.5,
      );
      save();
      smoke.burst(e.mover.x, e.mover.y + 1, e.mover.z, 25, 3, 1.5, 1.0, 0xfff0c0, -0.5, 0.4);
    } else if (Math.random() < 0.55) dropOrb(e.mover.x, e.mover.y + 0.4, e.mover.z);
  }
  function dropOrb(ox: number, oy: number, oz: number) {
    const m = new T.Mesh(hpOrbGeo, hpOrbMat);
    m.position.set(ox, oy, oz);
    scene.add(m);
    orbsHp.push({ m, x: ox, y: oy, z: oz, life: 40 });
    if (orbsHp.length > 14) {
      const o = orbsHp.shift()!;
      o.m.removeFromParent();
    }
  }
  function damageEnemy(e: Enemy, dmg: number, dx: number, dz: number, knock: number, px: number, py: number, pz: number, stagger = true, attackImpact = false) {
    if (e.state === "dead") return;
    e.hp = max(0, e.hp - dmg);
    e.flash = 1;
    gore.number(e.mover.x, e.mover.y + 2.2 * e.scale, e.mover.z, dmg, dmg >= 30);
    gore.spray(px, py, pz, dx, dz, false);
    if (dmg >= 30) gore.stain(e.mover.x + dx * 0.5, phys.groundAt(e.mover.x, e.mover.z, e.mover.y + 0.5, 0.3), e.mover.z + dz * 0.5, 0.35);
    e.knx = dx * knock;
    e.knz = dz * knock;
    sparks.burst(px, py, pz, 16, 6, 0.4, 0.2, 0xffe8a0, 9);
    if (attackImpact) sfx.hit();
    shake = max(shake, 0.18);
    impact(dmg >= 30 ? 0.09 : 0.045);
    targetEnemy = e;
    targetInfoT = 4;
    if (e.hp <= 0) return killEnemy(e);
    if (stagger && (!e.boss || dmg >= 30)) {
      e.state = "stagger";
      e.t = 0;
      e.hitAnim = 1;
    } else e.hitAnim = 0.6;
    if (e.state === "idle") e.state = "chase";
  }

  /* ---------------- combat actions ---------------- */
  function startSwing(c: number) {
    atk = { active: true, combo: c, t: 0, dur: swingDuration(c), queued: false, hit: new Set() };
    bladeReady = false;
    sfx.swing(c);
    // lunge toward facing
    const k = c === 2 ? 6.5 : 4.2;
    heroMover.vx += sin(face) * k;
    heroMover.vz += -cos(face) * k;
  }
  function tryAttack() {
    if (hp <= 0 || dashT > 0 || castT >= 0 || springAnimT >= 0 || hurtT > 0.4) return;
    if (atk.active) {
      // one buffered follow-up at most, never past the third hit
      if (atk.t > atk.dur * 0.12 && atk.combo < 2) atk.queued = true;
      return;
    }
    if (atkCool > 0) {
      atkBuffer = 0.2;
      return;
    }
    atkBuffer = 0;
    // aim assist: snap to a nearby enemy inside the camera's front arc
    const tgt = nearestEnemy(3.8, 0.35, sin(yaw), -cos(yaw));
    const dp = drake.pos;
    if (!tgt && !drake.dead && drake.engaged && hypot(dp.x - heroMover.x, dp.z - heroMover.z) < 7) face = Math.atan2(dp.x - heroMover.x, -(dp.z - heroMover.z));
    else if (tgt) face = Math.atan2(tgt.mover.x - heroMover.x, -(tgt.mover.z - heroMover.z));
    else face = yaw;
    startSwing(comboReset > 0 ? (lastCombo + 1) % 3 : 0);
  }
  function nearestEnemy(range: number, cone: number, fx: number, fz: number, from = heroMover) {
    let best: Enemy | null = null,
      bd = range;
    for (const e of enemies) {
      if (e.state === "dead") continue;
      const dx = e.mover.x - from.x,
        dz = e.mover.z - from.z,
        d = hypot(dx, dz);
      if (d > bd || abs(e.mover.y - from.y) > 3.5) continue;
      if ((dx * fx + dz * fz) / (d || 1) < cone) continue;
      best = e;
      bd = d;
    }
    return best;
  }
  // swept hit detection: rays run from where each point of the blade was to where it is now
  const PTS = 6;
  const bladeNow = Array.from({ length: PTS }, () => new T.Vector3()),
    bladeWas = Array.from({ length: PTS }, () => new T.Vector3());
  let bladeReady = false;
  /** A wall between the swinger's chest and the contact point stops the hit. */
  const reachable = (px: number, py: number, pz: number) =>
    phys.rayFree(heroMover.x, heroMover.y + 1.25, heroMover.z, px, py, pz, 0.04) > 0.9;
  function swordHits() {
    const u = atk.t / atk.dur;
    const [w0, w1] = HIT_WINDOW[atk.combo];
    hero.body.updateMatrixWorld(true);
    hero.base.getWorldPosition(_a);
    hero.tip.getWorldPosition(_b);
    for (let k = 0; k < PTS; k++) bladeNow[k].lerpVectors(_a, _b, k / (PTS - 1));
    if (!bladeReady) for (let k = 0; k < PTS; k++) bladeWas[k].copy(bladeNow[k]);
    bladeReady = true;
    if (u >= w0 && u <= w1)
      for (let k = 0; k < PTS; k++) {
        const from = bladeWas[k],
          to = bladeNow[k];
        const steps = max(1, Math.ceil(from.distanceTo(to) / 0.15));
        for (let n = 1; n <= steps; n++) {
          const f = n / steps;
          bladePoint(from.x + (to.x - from.x) * f, from.y + (to.y - from.y) * f, from.z + (to.z - from.z) * f);
        }
      }
    for (let k = 0; k < PTS; k++) bladeWas[k].copy(bladeNow[k]);
  }
  function bladePoint(px: number, py: number, pz: number) {
    for (const e of enemies) {
      if (e.state === "dead" || atk.hit.has(e.id)) continue;
      const m = e.mover;
      if (py < m.y - 0.2 || py > m.y + 2.0 * e.scale) continue;
      if (hypot(px - m.x, pz - m.z) > 0.62 * e.scale + 0.12) continue;
      if (!reachable(px, py, pz)) continue;
      atk.hit.add(e.id);
      const dx = m.x - heroMover.x,
        dz = m.z - heroMover.z,
        d = hypot(dx, dz) || 1;
      damageEnemy(e, DMG[atk.combo], dx / d, dz / d, atk.combo === 2 ? 8 : 4.5, px, py, pz, true, true);
      stamina = min(100, stamina + 3);
    }
    if (!atk.hit.has(-1) && !drake.dead && drake.engaged)
      for (const s of drake.hitSpheres()) {
        if (hypot(hypot(px - s.p.x, pz - s.p.z), py - s.p.y) > s.r + 0.2 || !reachable(px, py, pz)) continue;
        atk.hit.add(-1);
        hitDrake(DMG[atk.combo], px, py, pz, true);
        break;
      }
    for (let n = 0; n < beasts.length; n++) {
      const b = beasts[n];
      if (atk.hit.has(-2 - n) || b.dead || hypot(px - b.pos.x, pz - b.pos.z) > 30) continue;
      if (b.hitSpheres().some((s) => hypot(hypot(px - s.p.x, pz - s.p.z), py - s.p.y) <= s.r + 0.35) && reachable(px, py, pz)) {
        atk.hit.add(-2 - n);
        hitBeast(b, DMG[atk.combo], px, py, pz, true);
      }
    }
    for (let i = 0; i < land.breakables.length; i++) {
      const b = land.breakables[i];
      if (!b.alive) continue;
      if (py > b.y + 1.2 || hypot(px - b.x, pz - b.z) > 0.85) continue;
      breakCrate(i);
    }
  }
  /** Freeze time briefly (40-120 ms by strength) and flash one impact frame. */
  function impact(strength: number) {
    hitstop = max(hitstop, strength);
    if (!settings.reduceFlash) impactT = max(impactT, 0.05);
  }
  function hitDrake(dmg: number, px: number, py: number, pz: number, attackImpact = false) {
    if (!drake.damage(dmg)) return;
    if (attackImpact) sfx.hit();
    gore.number(px, py + 0.6, pz, dmg, dmg >= 30);
    gore.spray(px, py, pz, sin(face) * -0.5, -cos(face) * -0.5, drake.hp <= 0);
    sparks.burst(px, py, pz, 14, 6, 0.4, 0.2, 0x66eaff, 9);
    shake = max(shake, 0.2);
    impact(dmg >= 30 ? 0.09 : 0.05);
    stamina = min(100, stamina + 3);
  }
  function hitBeast(b: Beast, dmg: number, px: number, py: number, pz: number, attackImpact = false) {
    if (!b.damage(dmg)) return;
    if (attackImpact) sfx.hit();
    gore.number(px, py + 0.6, pz, dmg, dmg >= 30);
    gore.spray(px, py, pz, sin(face) * -0.5, -cos(face) * -0.5, b.dead);
    sparks.burst(px, py, pz, 14, 6, 0.4, 0.2, 0xff5aa0, 9);
    shake = max(shake, 0.2);
    impact(dmg >= 30 ? 0.09 : 0.05);
    stamina = min(100, stamina + 3);
  }
  function breakCrate(i: number) {
    const b = land.breakables[i];
    if (!b.alive) return;
    land.breakAt(i);
    sfx.crate();
    sparks.burst(b.x, b.y + 0.5, b.z, 10, 4, 0.5, 0.16, 0xc99a5a, 10);
    smoke.burst(b.x, b.y + 0.4, b.z, 6, 1.4, 1.0, 0.6, 0xb59a7a, -0.3, 0.3);
    if (Math.random() < 0.4) dropOrb(b.x, b.y + 0.35, b.z);
  }
  function fireBlast() {
    const o = orbs.find((q) => !q.on);
    if (!o) return;
    let dx = sin(face),
      dz = -cos(face),
      dy = 0;
    const tgt = nearestEnemy(32, 0.82, dx, dz);
    const sx = heroMover.x + dx * 0.9,
      sy = heroMover.y + 1.3,
      sz = heroMover.z + dz * 0.9;
    if (tgt) {
      const ex = tgt.mover.x - sx,
        ez = tgt.mover.z - sz,
        ey = tgt.mover.y + 1.0 * tgt.scale - sy,
        d = hypot(ex, ey, ez);
      dx = ex / d;
      dy = ey / d;
      dz = ez / d;
    }
    o.pos.set(sx, sy, sz);
    o.dir.set(dx, dy, dz).normalize();
    o.life = 1.5;
    o.on = true;
    o.group.visible = true;
    sfx.blastCast();
    sparks.burst(sx, sy, sz, 18, 4, 0.4, 0.3, 0x88eeff, 0, 0);
    rings.spawn(sx, sy, sz, 1.6, 0x66ddff, 0.35);
    shake = max(shake, 0.15);
  }
  function explode(ex: number, ey: number, ez: number) {
    sfx.explode();
    shake = max(shake, 0.55);
    flashL = 1;
    fxLight.position.set(ex, ey + 0.5, ez);
    sparks.burst(ex, ey, ez, 80, 13, 1.0, 0.5, 0x66ddff, 4, 0.3);
    sparks.burst(ex, ey, ez, 36, 7, 1.2, 0.8, 0xffffff, 2, 0.2);
    smoke.burst(ex, ey, ez, 20, 3.5, 1.5, 1.4, 0x8a8090, -0.6, 0.2);
    const gy = height(ex, ez);
    const base = ey - gy < 3 ? max(gy, ey - 1) : ey;
    rings.spawn(ex, base + 0.1, ez, 7, 0x66ddff, 0.65);
    rings.spawn(ex, base + 0.1, ez, 4.2, 0xffffff, 0.4);
    if (ey - gy < 2.5) {
      const s = scorches[scorchI++ % scorches.length];
      s.m.position.set(ex, gy + 0.06, ez);
      s.m.scale.setScalar(2 + Math.random() * 0.6);
      s.m.visible = true;
      s.t = 9;
    }
    const R = 5;
    boulders.blast(ex, ey, ez, R - 1.5);
    if (!drake.dead && drake.engaged && drake.hitSpheres().some((s) => hypot(hypot(ex - s.p.x, ez - s.p.z), ey - s.p.y) < R - 1.5 + s.r)) hitDrake(34, ex, ey, ez);
    for (const b of beasts) if (!b.dead && b.hitSpheres().some((s) => hypot(hypot(ex - s.p.x, ez - s.p.z), ey - s.p.y) < R - 1.5 + s.r)) hitBeast(b, 34, ex, ey, ez);
    for (const e of enemies) {
      if (e.state === "dead") continue;
      const d = enemyCenterDist(e, ex, ey, ez);
      if (d > R) continue;
      const dx = e.mover.x - ex,
        dz = e.mover.z - ez,
        dd = hypot(dx, dz) || 1;
      damageEnemy(e, 42 * (1 - d / R * 0.45), dx / dd, dz / dd, 11, e.mover.x, e.mover.y + 1.1, e.mover.z);
    }
    land.breakables.forEach((b, i) => b.alive && hypot(b.x - ex, b.z - ez) < R && abs(b.y - ey) < 4 && breakCrate(i));
  }
  function startSpring() {
    if (hp <= 0 || charges <= 0 || springCd > 0 || stamina < 15 || castT >= 0 || swimming) return;
    charges--;
    spend(15);
    springCd = SPRING_CD;
    springAnimT = 0;
    trample = true;
    heroMover.jump(SPRING_V);
    flight = 0;
    sfx.spring();
    rings.spawn(heroMover.x, heroMover.y + 0.1, heroMover.z, 3.2, 0x7dffb0, 0.5);
    sparks.burst(heroMover.x, heroMover.y + 0.2, heroMover.z, 26, 5, 0.7, 0.28, 0x7dffb0, -2, 0.1);
    atk.active = false;
    shake = max(shake, 0.12);
  }
  /** Landing impact of the trample leap. */
  function trampleImpact() {
    const { x: hx, y: hy, z: hz } = heroMover;
    sfx.slam();
    shake = max(shake, 0.4);
    rings.spawn(hx, hy + 0.12, hz, 4.4, 0xffd58a, 0.55);
    rings.spawn(hx, hy + 0.12, hz, 2.4, 0x7dffb0, 0.35);
    smoke.burst(hx, hy + 0.15, hz, 18, 3.4, 1.0, 0.8, 0xc4ae8a, -0.2, 0.15);
    boulders.blast(hx, hy, hz, 2.2);
    for (const e of enemies) {
      if (e.state === "dead" || abs(e.mover.y - hy) > 2.5) continue;
      const dx = e.mover.x - hx,
        dz = e.mover.z - hz,
        d = hypot(dx, dz) || 1;
      if (d < 3.8) damageEnemy(e, 22, dx / d, dz / d, 10, e.mover.x, e.mover.y + 0.8, e.mover.z);
    }
    const dp = drake.pos;
    if (!drake.dead && drake.engaged && hypot(dp.x - hx, dp.z - hz) < 4.5 && abs(dp.y - hy) < 3) hitDrake(22, dp.x, dp.y + 2, dp.z);
    land.breakables.forEach((b, i) => b.alive && hypot(b.x - hx, b.z - hz) < 2.8 && abs(b.y - hy) < 2 && breakCrate(i));
  }
  function respawnAll(resetBosses: boolean) {
    for (const e of enemies) {
      if (e.boss && !resetBosses && e.state === "dead") continue;
      e.hp = e.max;
      e.state = "idle";
      e.deadT = -1;
      e.rig.body.visible = true;
      e.vis = 1;
      e.rig.mat.opacity = 1;
      e.rig.mat.transparent = false;
      e.mover.place(e.home[0], e.homeY, e.home[1]);
      e.mover.y = phys.groundAt(e.home[0], e.home[1], e.homeY + 2, 0.5);
      e.px = e.mover.x;
      e.py = e.mover.y;
      e.pz = e.mover.z;
    }
    if (resetBosses || !drake.dead) drake.reset();
  }

  /* ---------------- interactions, discovery, saving ---------------- */
  type Near = { d: number; label: string; run: () => void };
  function nearest(): Near | null {
    let best: Near | null = null;
    const hx = heroMover.x, hy = heroMover.y, hz = heroMover.z;
    if (ships.driven >= 0) return { d: 0, label: "Leave the helm", run: () => {} };
    const offer = (d: number, range: number, label: string, run: () => void) => {
      if (d < range && (!best || d < best.d)) best = { d, label, run };
    };
    const boat = ships.boardable(hx, hy, hz);
    if (boat >= 0)
      offer(0.5, 1, "Sail this boat", () => {
        ships.board(boat);
        cape.reset();
        say("Move to sail and steer. Attack fires the cannon, Blast throws the harpoon.", 5);
      });
    for (const c of land.castles) {
      for (const ch of c.chests)
        if (!ch.opened && abs(hy - ch.y) < 1.5)
          offer(hypot(hx - ch.x, hz - ch.z), 2.1, "Open chest", () => {
            ch.opened = true;
            hp = min(100, hp + 40);
            stamina = 100;
            sfx.door();
            sfx.pickup();
            sparks.burst(ch.x, ch.y + 0.9, ch.z, 24, 3, 0.8, 0.22, 0xffd36a, -1, 0.3);
            say("The chest restores your strength");
            save();
          });
    }
    for (const s of land.spots)
      if (abs(hy - s.y) < 1.8)
        offer(hypot(hx - s.x, hz - s.z), 2.3, s.type === "campfire" ? "Rest at campfire" : "Read sign", () => {
          if (s.type === "sign") {
            signText = signText ? "" : s.text;
            return;
          }
          hp = stamina = 100;
          checkpoint = [hx, hy, hz];
          sfx.pickup();
          say(`Rested at ${s.name}. Game saved.`);
          save();
          hooks.rest?.();
        });
    return best;
  }
  function areaName() {
    const { x: hx, y: hy, z: hz } = heroMover;
    if (hy > FALL_KEEP.y - 1.5 && hypot(hx - FALL_KEEP.x, hz - FALL_KEEP.z) < 8) return "Cloudfall Keep";
    for (const n of islands)
      if (hy > n.y - 1.5 && hypot(hx - n.x, hz - n.z) < n.w + 0.5)
        return n.id === "sky" ? "Skyreach" : n.id === "keep" ? "Cloudkeep" : n.id === "east" ? "Eastwatch Isle" : "Stepping Isles";
    for (let i = 0; i < 4; i++) if (hypot(hx - realms[i].x, hz - realms[i].z - 1.5) < 23) return realms[i].name;
    if (hypot(hx - CITADEL.x, hz - CITADEL.z) < CITADEL.r + 6) return "Ivory Citadel";
    if (max(abs(hx), abs(hz)) > 98) {
      const out = hypot(hx, hz) - shoreR(hx, hz);
      if (out > 2) return "Open Sea";
      if (out > -22) return "Golden Shore";
    }
    if (hypot(hx - LAKE.x, hz - LAKE.z) < 22) return "Mirrormere";
    if (hypot(hx, hz - 42) < 13) return "The Crossroads";
    return ["Verdant Reach", "Frostveil Peaks", "Ashen Wastes", "Elysian Gardens"][biome(hx, hz)];
  }
  function reveal() {
    const cx = Math.floor((heroMover.x + MAP_HALF) / SEEN_CELL),
      cz = Math.floor((heroMover.z + MAP_HALF) / SEEN_CELL);
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++)
        if (i * i + j * j <= 5 && cx + i >= 0 && cx + i < SEEN_N && cz + j >= 0 && cz + j < SEEN_N) seen[(cz + j) * SEEN_N + cx + i] = 1;
  }
  function snapshot(): SaveData {
    const safe = heroMover.grounded || swimming;
    return {
      v: 2,
      x: safe ? heroMover.x : lastSafe.x,
      y: safe ? heroMover.y : lastSafe.y,
      z: safe ? heroMover.z : lastSafe.z,
      yaw,
      hp: max(1, hp),
      stamina,
      checkpoint,
      seals: [...seals],
      chests: land.castles.flatMap((c) => c.chests.filter((q) => q.opened).map((q) => q.id)),
      places: [...places],
      seen: seen.join(""),
      tod,
      dragon: drake.dead,
      wyrm: wyrm.beast.dead,
      boats: ships.snapshot(),
      helm: ships.driven,
    };
  }
  function save() {
    if (hp > 0) hooks.save(snapshot());
  }
  function resetWorld() {
    ships.leave();
    cape.reset();
    respawnAll(true);
    for (const c of land.castles) {
      for (const d of c.doors) {
        d.open = 0;
        d.update(0, 1e4, 0, 1e4);
      }
      for (const q of c.chests) {
        q.opened = false;
        q.lid.rotation.x = 0;
      }
    }
    for (const o of orbsHp) o.m.removeFromParent();
    orbsHp.length = 0;
    gore.clear();
  }
  function calmState() {
    hp = stamina = 100;
    deadT = -1;
    hurtT = iframes = hurtAnim = 0;
    charges = 2;
    blastCd = springCd = atkCool = atkBuffer = 0;
    atk.active = false;
    castT = springAnimT = -1;
    until = 0;
    signText = "";
    heroAnim.cur.rx = 0;
    burnT = 0;
    burning = freezing = false;
  }

  /** Under a roof or inside castle walls: dragons will not attack. */
  /** Sailing replaces on-foot control while the player is at a helm. */
  function sail(dt: number) {
    const i = ships.driven, boat = ships.ships[i];
    const key = (a: Parameters<typeof input.held.has>[0]) => Number(input.held.has(a));
    const hit = (a: Parameters<typeof input.pressed.has>[0]) => input.pressed.delete(a);
    ships.steer(dt, clamp(key("forward") - key("back") - input.dy, -1, 1), clamp(key("right") - key("left") + input.dx, -1, 1));
    const beasts2 = beasts;
    if (hit("attack")) ships.fireWeapon("cannon", sin(yaw), -cos(yaw), beasts2);
    if (hit("blast")) ships.fireWeapon("harpoon", sin(yaw), -cos(yaw), beasts2);
    const wreck = boat.sunk > 0;
    let off = hit("interact");
    if (off && !ships.canLeave(i)) {
      say("Too far out to swim. Sail closer to the shore", 2.5);
      off = false;
    }
    if (off || wreck || hp <= 0) {
      // step off beside the hull: onto dry ground if there is any in reach
      const [nx, nz] = ships.exitSpot(i);
      ships.leave();
      cape.reset();
      heroMover.place(nx, max(height(nx, nz), SEA - 0.9), nz);
      lastSafe.set(nx, heroMover.y, nz); // a save made now resumes here, not where you boarded
      say(wreck ? "Your boat is wrecked! Swim for shore" : "You leave the helm", 2.5);
      save();
    } else {
      // stand at the helm, riding the deck
      heroMover.place(...ships.helm(i));
      face = Math.atan2(sin(boat.yaw), -cos(boat.yaw));
    }
    x = heroMover.x;
    z = heroMover.z;
    swimming = false;
    fromIsle = false;
    input.pressed.clear();
  }

  function sheltered() {
    const y = heroMover.y;
    if (phys.ceilingAt(heroMover.x, heroMover.z, y, 1.8) - y < 14) return true;
    for (let i = 0; i < 4; i++) if (abs(heroMover.x - realms[i].x) < 17 && abs(heroMover.z - realms[i].z) < 17 && abs(y - castleBase(i)) < 24) return true;
    const k = FALL_KEEP;
    if (abs(heroMover.x - k.x) < 12 * k.s && abs(heroMover.z - k.z) < 11 * k.s && y > k.y - 1 && y < k.y + 26 * k.s) return true;
    return hypot(heroMover.x - CITADEL.x, heroMover.z - CITADEL.z) < CITADEL.r - 6;
  }

  /* ---------------- added scenery and renderings ---------------- */
  foil(gemMat);
  if (land.shards[0]) foil(land.shards[0].mesh.material as T.Material);
  const boulders = createBoulders(scene, phys, [[11, 26, 1.9], [-14, 12, 2.1], [22, 62, 2.3], [-30, -24, 2], [58, 18, 1.9], [-12, 70, 2.2]]);
  createFrost(scene);
  const bolts = createSkyBolts(scene, () => sfx.thunder(), (fx, fy, fz) => {
    fxLight.position.set(fx, fy, fz);
    flashL = 1;
    fxLightT = 1;
  });
  const lampSpots = [...glowAt.values(), ...citadel.lights, ...land.castles.flatMap((c) => c.torches), ...land.spots.filter((s) => s.type === "campfire").map((s) => new T.Vector3(s.x, s.y + 0.8, s.z))];
  const atmos = createAtmosPass(camera, lampSpots);
  composer.insertPass(atmos.pass, 1);
  const grade = new ShaderPass(GradeShader);
  composer.insertPass(grade, composer.passes.length - 1);
  const forest = land.scatters[0];
  const impostors = createImpostors(renderer, scene, forest, (forest as unknown as { mat: T.MeshStandardMaterial }).mat.map);
  scenery.forEach(compactStatic);
  const stream = createStream(scene, streamable);
  const fires = createFires(scene, land.spots.filter((s) => s.type === "campfire")); // every campfire in the world
  const GRADES: [number, number, number, number, number][] = [
    [1.04, 1.01, 0.95, 1.06, 1.02], [0.94, 0.99, 1.08, 0.92, 1.02], [1.1, 0.95, 0.86, 1.02, 1.08],
    [1.04, 0.98, 1.05, 1.1, 1.0], [0.98, 1.0, 1.05, 1.04, 1.0], [1.0, 1.0, 1.03, 1.04, 1.0],
  ];
  const gradeNow = [1, 1, 1, 1, 1];
  const tmpV = new T.Vector3();
  const gorgeSpheres = [75, 95, 115, 135].map((gx) => new T.Sphere(new T.Vector3(gx, SEA, 72), 11));
  const reflectHide = [land.water.mesh, biomes.pondWater.mesh, gorge.mesh];

  /* ---------------- fixed-step simulation ---------------- */
  const st = calm();
  const stE = calm();
  function sim(rawDt: number) {
    heroPrev.set(heroMover.x, heroMover.y, heroMover.z);
    for (const e of enemies) {
      e.px = e.mover.x;
      e.py = e.mover.y;
      e.pz = e.mover.z;
    }
    hitstop -= rawDt;
    const dt = hitstop > 0 ? rawDt * 0.06 : rawDt;
    t += dt;
    tod = (tod + rawDt / (CONFIG.dayMinutes * 60)) % 1;
    const sailing = ships.driven >= 0;
    const key = (a: Parameters<typeof input.held.has>[0]) => Number(!sailing && input.held.has(a));
    const hit = (a: Parameters<typeof input.pressed.has>[0]) => !sailing && input.pressed.delete(a);

    /* ---- timers ---- */
    hurtT -= dt;
    iframes -= dt;
    hurtAnim = max(0, hurtAnim - dt * 2.6);
    landT = max(0, landT - dt * 4.5);
    atkCool -= dt;
    comboReset -= dt;
    blastCd -= dt;
    springCd -= dt;
    flight -= dt;
    jumpBuf -= dt;
    flashL = max(0, flashL - dt * 3);
    shake = max(0, shake - dt * 2.2);
    targetInfoT -= dt;
    const alive = hp > 0;
    if (!alive) deadT += dt;

    jumpOut -= dt;
    atkBuffer -= dt;
    staminaIdle += dt;
    autoSave -= dt;

    /* ---- input intents ---- */
    const jumpPressed = hit("jump");
    if (jumpPressed) jumpBuf = 0.14;
    if (hit("attack") || (atkBuffer > 0 && atkCool <= 0 && !atk.active)) {
      if (alive && !swimming) tryAttack();
    }
    if (hit("blast")) {
      if (alive && !swimming && blastCd <= 0 && castT < 0 && !atk.active && springAnimT < 0) {
        castT = 0;
        castFired = false;
        blastCd = BLAST_CD;
        face = yaw;
        const tg = nearestEnemy(32, 0.82, sin(yaw), -cos(yaw));
        if (tg) face = Math.atan2(tg.mover.x - heroMover.x, -(tg.mover.z - heroMover.z));
      }
    }
    if (hit("leap") && alive) startSpring();
    if (hit("interact") && alive) nearest()?.run();
    const side = sailing ? 0 : key("right") - key("left") + input.dx,
      fwd = sailing ? 0 : key("forward") - key("back") - input.dy;
    const len = hypot(side, fwd);
    const moving = len > 0.08 && alive;
    if (exhausted && (stamina > 20 || !key("sprint"))) exhausted = false;
    const wantSprint = !!key("sprint") && !exhausted && stamina > 0 && moving;
    if (hit("dash")) {
      if (alive && !swimming && stamina >= 18 && dashT <= 0 && castT < 0) {
        dashT = 0.28;
        spend(18);
        iframes = max(iframes, 0.3);
        sfx.dash();
        if (moving) face = yaw + Math.atan2(side, fwd);
        else face = atk.active ? face : yaw;
        atk.active = false;
        sparks.burst(heroMover.x, heroMover.y + 0.8, heroMover.z, 10, 3, 0.35, 0.2, 0xffffff, 0, 0);
      }
    }
    dashT -= dt;
    const blocking = alive && !swimming && !!key("block") && stamina > 0 && !atk.active && castT < 0 && springAnimT < 0 && dashT <= 0;
    if (wantSprint) {
      spend(18 * dt);
      if (stamina <= 0) exhausted = true;
    } else if (staminaIdle > 1) stamina = min(100, stamina + 32 * dt);

    /* ---- locomotion ---- */
    const busy = atk.active || castT >= 0;
    let speed = 0;
    const depth = waterDepth(heroMover.x, heroMover.z);
    if (alive) {
      if (swimming) face = lerpAngle(face, yaw, min(1, 8 * dt));
      if (moving) {
        const wish = yaw + Math.atan2(side, fwd);
        if (!busy && !blocking && !swimming) face = lerpAngle(face, wish, min(1, 16 * dt));
        speed = (wantSprint ? 9 : 5.45) * min(len, 1);
      }
      if ((blocking || busy) && castT < 0) face = lerpAngle(face, yaw, min(1, 10 * dt));
      if (blocking) speed *= 0.45;
      if (atk.active) speed *= 0.4;
      if (castT >= 0) speed *= 0.25;
      if (hurtT > 0.3) speed *= 0.4;
      if (depth > 0.45 && heroMover.y < waterLevel(heroMover.x, heroMover.z) - 0.3) speed *= swimming ? (wantSprint ? 0.55 : 0.62) : 0.7;
    }
    let dirx = moving ? sin(yaw + Math.atan2(side, fwd)) : 0,
      dirz = moving ? -cos(yaw + Math.atan2(side, fwd)) : 0;
    if (dashT > 0) {
      dirx = sin(face);
      dirz = -cos(face);
      speed = 15;
    }

    /* ---- water ---- */
    const wl = waterLevel(heroMover.x, heroMover.z);
    // swimmers ride the sea swell
    const floatY = wl - 1.3 + (max(abs(heroMover.x), abs(heroMover.z)) > 98 ? waveAt(heroMover.x, heroMover.z, t, SEA - height(heroMover.x, heroMover.z)) : 0);
    // ice: little grip
    heroMover.cfg.accGround = isIce(heroMover.x, heroMover.z) && heroMover.y < POND.level + 0.5 ? 1.5 : PLAYER_CFG.accGround;
    const wasSwimming = swimming;
    swimming = depth > 1.25 && heroMover.y < wl - 0.9 && !(jumpOut > 0 && heroMover.vy > 0);
    if (swimming && !wasSwimming) {
      sfx.splash();
      sparks.burst(heroMover.x, wl + 0.1, heroMover.z, 30, 5, 0.8, 0.22, 0xd8f6ff, 9, 0.6);
      rings.spawn(heroMover.x, wl + 0.05, heroMover.z, 3, 0xcff4ff, 0.7);
      atk.active = false;
      trample = false;
      springAnimT = -1;
      heroMover.vy = max(heroMover.vy * 0.35, -5);
    }
    if (swimming) {
      const m = heroMover,
        up = key("jump"),
        down = key("dive");
      const k = min(1, 5 * dt);
      m.vx += (dirx * speed - m.vx) * k;
      m.vz += (dirz * speed - m.vz) * k;
      const out = { x: 0, z: 0, hit: false };
      phys.slide(m.x, m.z, m.x + m.vx * dt, m.z + m.vz * dt, m.cfg.r, m.y, m.cfg.head, m.cfg.step, out);
      m.x = out.x;
      m.z = out.z;
      const wantVy = !alive ? -0.3 : down ? -2.6 : up ? 2.8 : clamp((floatY - m.y) * 2.4, -1.4, 1.4);
      m.vy += (wantVy - m.vy) * min(1, 6 * dt);
      const bed = phys.groundAt(m.x, m.z, m.y, 0.6);
      m.y = max(bed, m.y + m.vy * dt);
      if (m.y > floatY + 0.05 && m.vy > 0 && up) {
        m.y = floatY + 0.05;
        m.vy = 0;
      }
      m.grounded = false;
      m.coyote = 0;
      m.impact = 0;
      charges = 2;
      // climb out onto a ledge or the dock
      if (jumpPressed && alive && m.y > floatY - 0.3 && phys.groundAt(m.x + sin(face) * 1.1, m.z - cos(face) * 1.1, wl + 1, 0) > wl + 0.1) {
        m.jump(9.2);
        m.vx = sin(face) * 3.6;
        m.vz = -cos(face) * 3.6;
        jumpOut = 0.7;
        swimming = false;
        jumpBuf = 0;
        sfx.splash();
      }
      if (hypot(m.vx, m.vz) > 0.8 || up || down) {
        strokeT -= dt;
        if (strokeT <= 0) {
          strokeT = 0.6;
          sfx.stroke();
          if (m.y + 1.9 > wl) rings.spawn(m.x, wl + 0.04, m.z, 1.5, 0xbfeaf5, 0.8);
        }
      }
    } else {
      // jump (with coyote time + input buffer)
      if (alive && jumpBuf > 0 && heroMover.coyote > 0) {
        heroMover.jump(8.5);
        jumpBuf = 0;
        sfx.jump();
      }
      const accScale = flight > 0 ? 0 : dashT > 0 ? 3 : 1;
      heroMover.cfg.gravity = GRAV;
      heroMover.update(phys, dt, dirx * speed, dirz * speed, accScale);
    }
    {
      // the island has no walls: far out, a current drags swimmers back towards the shore
      const rr = hypot(heroMover.x, heroMover.z),
        over = rr - shoreR(heroMover.x, heroMover.z) - CURRENT;
      if (over > 0) {
        const pull = min(rr, over * 3 * dt + (over > 8 ? over - 8 : 0));
        heroMover.x -= (heroMover.x / rr) * pull;
        heroMover.z -= (heroMover.z / rr) * pull;
        if (notify === "" || t > until - 1) say("A strong current drags you back to shore", 2.5);
      }
    }
    x = heroMover.x;
    z = heroMover.z;
    // safety net: never fall out of the world
    if (heroMover.y < -25 || heroMover.y < height(x, z) - 1.5 || !Number.isFinite(heroMover.y)) {
      teleport(lastSafe.x, lastSafe.z, lastSafe.y, yaw);
      say("Returned to safe ground");
    } else if (heroMover.grounded) lastSafe.set(x, heroMover.y, z);
    if (heroMover.impact > 0) {
      if (heroMover.impact > 5) {
        landT = 1;
        sfx.land(min(1, heroMover.impact / 20));
        smoke.burst(x, heroMover.y + 0.1, z, 5, 1.6, 0.7, 0.5, 0xb8a888, -0.2, 0.1);
      }
      if (trample) {
        trample = false;
        if (alive && heroMover.impact > 6) trampleImpact();
      }
      // stepping off a floating isle is a safe glide down
      if (heroMover.impact > 27 && flight <= 0 && alive && !fromIsle) hurtPlayer((heroMover.impact - 27) * 3.5, x, z);
    }
    if (heroMover.grounded) {
      charges = 2;
      flight = min(flight, 0);
      fromIsle = heroMover.y > 14 && islands.some((n) => hypot(x - n.x, z - n.z) < n.w + 1 && abs(heroMover.y - n.y) < 8);
    }
    if (springAnimT >= 0) {
      springAnimT += dt / 0.5;
      if (springAnimT >= 1) springAnimT = -1;
    }
    if (heroMover.vy < -16 && !heroMover.grounded && alive && Math.random() < 0.3) smoke.emit(x, heroMover.y + 1, z, 0, 3, 0, 0.3, 0.3, 0xffffff, 0, 0);
    // footsteps
    const hs = hypot(heroMover.vx, heroMover.vz);
    if (heroMover.grounded && hs > 2.5) {
      stepT -= dt * (hs > 7 ? 1.7 : 1);
      if (stepT <= 0) {
        stepT = 0.38;
        sfx.step();
        if (biome(x, z) === 1 && abs(heroMover.y - height(x, z)) < 0.3 && !isIce(x, z)) biomes.footprint(x, heroMover.y, z, face, (stepSide = -stepSide));
        if (hs > 7) smoke.emit(x, heroMover.y + 0.05, z, (Math.random() - 0.5) * 0.5, 0.6, (Math.random() - 0.5) * 0.5, 0.5, 0.35, 0xb8a888, -0.1, 0.2, 1);
      }
    }

    /* ---- pads, portals, pickups ---- */
    for (const p of land.pads) {
      if (p.cool > 0 || !alive) continue;
      if (hypot(x - p.x, z - p.z) < 1.15 && abs(heroMover.y - p.y) < 1.1 && heroMover.vy <= 0.5) {
        const apex = max(heroMover.y, p.ty) + 3.4;
        const vy0 = Math.sqrt(2 * GRAV * (apex - heroMover.y));
        const T1 = vy0 / GRAV,
          T2 = Math.sqrt((2 * (apex - p.ty)) / GRAV),
          TT = T1 + T2;
        heroMover.jump(vy0);
        heroMover.vx = (p.tx - x) / TT;
        heroMover.vz = (p.tz - z) / TT;
        flight = TT;
        p.cool = 1.2;
        charges = 2;
        atk.active = false;
        trample = false;
        sfx.spring();
        rings.spawn(p.x, p.y + 0.1, p.z, 3.6, 0x66ffcc, 0.55);
        sparks.burst(p.x, p.y + 0.3, p.z, 30, 6, 0.8, 0.3, 0x66ffcc, -1, 0.2);
        say("Launch pad!", 1.2);
      }
    }
    for (const s of land.shards) {
      if (s.taken > 0 || !alive) continue;
      if (hypot(x - s.x, z - s.z) < 1.6 && abs(heroMover.y + 1 - s.y) < 2.4) {
        s.taken = 90;
        hp = 100;
        stamina = 100;
        sfx.pickup();
        say("Aether shard • fully restored");
        sparks.burst(s.x, s.y, s.z, 30, 5, 0.8, 0.3, 0x7dffd8, -1, 0.2);
      }
    }
    for (let i = orbsHp.length - 1; i >= 0; i--) {
      const o = orbsHp[i];
      o.life -= dt;
      o.m.position.y = o.y + 0.15 * sin(t * 4 + i);
      if ((alive && hypot(x - o.x, z - o.z) < 1.3 && abs(heroMover.y + 0.9 - o.y) < 2) || o.life <= 0) {
        if (o.life > 0) {
          hp = min(100, hp + 15);
          sfx.pickup();
        }
        o.m.removeFromParent();
        orbsHp.splice(i, 1);
      }
    }

    /* ---- sword combat state machine ---- */
    if (atk.active) {
      atk.t += dt;
      swordHits();
      if (atk.t >= atk.dur) {
        atk.active = false;
        lastCombo = atk.combo;
        comboReset = atk.combo === 2 ? 0 : 0.55;
        atkCool = atk.combo === 2 ? 0.35 : 0.02;
        if (atk.queued && alive) {
          atkCool = 0;
          tryAttack();
        }
      }
    }
    if (castT >= 0) {
      castT += dt / 0.55;
      if (!castFired && castT > 0.45) {
        castFired = true;
        fireBlast();
      }
      if (castT >= 1) castT = -1;
    }
    // blast projectiles
    for (const o of orbs) {
      if (!o.on) continue;
      const step = 34 * dt;
      const sub = Math.max(1, Math.ceil(step / 0.5));
      let boom = false;
      for (let s = 0; s < sub && !boom; s++) {
        o.pos.addScaledVector(o.dir, step / sub);
        if (phys.solidAt(o.pos.x, o.pos.y, o.pos.z)) boom = true;
        else
          for (const e of enemies) {
            if (e.state === "dead") continue;
            if (enemyCenterDist(e, o.pos.x, o.pos.y, o.pos.z) < 0.9 * e.scale + 0.3) boom = true;
          }
      }
      o.life -= dt;
      if (o.life <= 0) boom = true;
      o.group.position.copy(o.pos);
      const pulse = 1 + 0.2 * sin(t * 40);
      o.shell.scale.setScalar(pulse);
      o.glow.scale.setScalar(3.2 * pulse);
      sparks.emit(o.pos.x + (Math.random() - 0.5) * 0.3, o.pos.y + (Math.random() - 0.5) * 0.3, o.pos.z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, 0.45, 0.4, 0x4fd0ff, 0, 1, 0);
      fxLight.position.copy(o.pos);
      fxLightT = 1;
      if (boom) {
        o.on = false;
        o.group.visible = false;
        explode(o.pos.x, o.pos.y, o.pos.z);
      }
    }
    fxLight.intensity = (flashL * (settings.reduceFlash ? 2 : 9) + (orbs.some((q) => q.on) ? 3 : 0)) * (fxLightT > 0 ? 1 : 0);
    fxLightT = flashL > 0 || orbs.some((q) => q.on) ? 1 : 0;
    for (const s of scorches) {
      if (s.t > 0) {
        s.t -= dt;
        (s.m.material as T.MeshBasicMaterial).opacity = clamp(s.t / 3, 0, 1) * 0.55;
        if (s.t <= 0) s.m.visible = false;
      }
    }

    /* ---- enemies ---- */
    for (const e of enemies) updateEnemy(e, dt);
    const exposed = !sheltered();
    drake.update(dt, t, x, heroMover.y, z, hp > 0 && !peaceful && !swimming && exposed);
    wyrm.update(dt, t, x, heroMover.y, z, hp > 0 && !peaceful && exposed, pointScale.value * renderer.getPixelRatio());
    krakens.forEach((k) => k.update(dt, t, x, heroMover.y, z, hp > 0 && !peaceful));
    ships.update(dt, t, x, z, ENV[1], krakens.map((k) => k.beast));
    citadel.update(dt, x, heroMover.y, z);
    // level of detail: the citadel drops its normal map and shadow when far or on Low
    const detailed = hypot(x - CITADEL.x, z - CITADEL.z) < 90;
    citadel.mesh.castShadow = detailed;
    halos.update(ENV[1], pointScale.value * renderer.getPixelRatio());
    const shoved = ships.driven >= 0 ? null : ships.push(heroMover.x, heroMover.y, heroMover.z);
    if (shoved) {
      heroMover.x = x = shoved[0];
      heroMover.z = z = shoved[1];
    }
    {
      // the dragon's body is solid
      const dp = drake.pos;
      const ex = x - dp.x,
        ez = z - dp.z,
        ed = hypot(ex, ez);
      if (ed < 1.9 && ed > 0.001 && abs(dp.y - heroMover.y) < 2 && drake.state !== "roost" && !drake.dead) {
        const out = { x: 0, z: 0, hit: false };
        phys.slide(x, z, dp.x + (ex / ed) * 1.9, dp.z + (ez / ed) * 1.9, heroMover.cfg.r, heroMover.y, heroMover.cfg.head, heroMover.cfg.step, out);
        heroMover.x = x = out.x;
        heroMover.z = z = out.z;
      }
    }

    /* ---- biome hazards ---- */
    const hz = biomes.hazards(x, heroMover.y, z);
    hazardSfx -= dt;
    burning = false;
    if (alive && hz.lava) {
      if (burnT <= 0) say("Lava! Get to safe ground");
      burnT = 1.6;
      drain(CONFIG.lavaDps * dt);
      burning = true;
    } else if (burnT > 0 && alive) {
      drain(CONFIG.lavaDps * 0.25 * dt);
      burning = true;
    }
    burnT -= dt;
    if (burning) {
      if (hazardSfx <= 0) {
        hazardSfx = 0.45;
        sfx.sizzle();
      }
      sparks.emit(x + (Math.random() - 0.5) * 0.6, heroMover.y + Math.random() * 1.4, z + (Math.random() - 0.5) * 0.6, 0, 1.4, 0, 0.5, 0.28, 0xff7a18, -1);
    }
    const wasFreezing = freezing;
    freezing = alive && swimming && hypot(x - POND.x, z - POND.z) < POND.r;
    if (freezing) {
      if (!wasFreezing) say("Freezing water! Climb out before it drains you", 3.5);
      drain(CONFIG.freezeDps * dt);
      if (hazardSfx <= 0) {
        hazardSfx = 1.1;
        sfx.freeze();
      }
    }
    if (alive && hz.thorns && heroMover.grounded) {
      heroMover.vx *= 0.9;
      heroMover.vz *= 0.9;
      drain(3 * dt);
      if (hazardSfx <= 0) {
        hazardSfx = 0.8;
        sfx.stroke();
        say("Brambles slow and scratch you", 1.2);
      }
    }
    if (alive && hz.pollen) {
      stamina = max(0, stamina - 45 * dt);
      if (hazardSfx <= 0) {
        hazardSfx = 1.5;
        say("Sleep blooms sap your stamina", 1.4);
      }
    }
    // lava hisses where it meets the sea
    if (hazardSfx <= 0 && hypot(x - LAVA_MOUTH.x, z - LAVA_MOUTH.z) < 34) {
      hazardSfx = 0.7;
      sfx.sizzle();
    }
    bubbleT -= dt;
    if (bubbleT <= 0) {
      bubbleT = 0.5 + Math.random();
      if (lavaSurface(x + 4, z) !== null || lavaSurface(x - 4, z) !== null || lavaSurface(x, z + 4) !== null || lavaSurface(x, z - 4) !== null) sfx.bubble();
    }
    if (biome(x, z) === 1) snowCover = min(1, snowCover + dt / 120);
    gore.update(dt);

    if (sailing) {
      sail(dt);
      heroMover.vx = heroMover.vz = heroMover.vy = 0;
      heroMover.grounded = true;
    }
    boulders.update(dt);

    /* ---- player animation ---- */
    st.speed = sailing ? 0 : hs;
    st.sprint = wantSprint;
    st.dash = dashT > 0;
    st.grounded = heroMover.grounded || heroMover.airTime < 0.08;
    st.vy = heroMover.vy;
    st.attack = atk.active ? { combo: atk.combo, u: atk.t / atk.dur } : null;
    st.block = blocking;
    st.swim = swimming && alive ? (hs < 3.8 ? clamp(hs / 2.6) : 1 + clamp(hs - 3.8)) : -1;
    if (swimming && alive) {
      st.swimF = clamp((heroMover.vx * sin(face) - heroMover.vz * cos(face)) / 2.6, -1, 1);
      st.swimS = clamp((heroMover.vx * cos(face) + heroMover.vz * sin(face)) / 2.6, -1, 1);
      st.swimV = heroMover.y < floatY - 0.35 || key("dive") ? (key("dive") ? -1 : heroMover.vy > 0.5 ? 1 : 0) : 0;
    }
    st.slam = trample && heroMover.vy < -3 && !heroMover.grounded;
    st.hit = hurtAnim;
    st.dead = hp <= 0 ? deadT : -1;
    st.cast = castT;
    st.spring = springAnimT;
    st.land = landT;
    heroAnim.update(dt, st);
    if (abs(heroMover.y - visY) > 0.7) visY = heroMover.y;
    else visY += (heroMover.y - visY) * min(1, 22 * dt);
    hero.body.position.set(x, visY, z);
    hero.body.rotation.y = -face;
    if (!sailing && heroMover.grounded && !swimming && hp > 0 && dashT <= 0) plantFeet(hero, phys, heroMover.y);

    hero.body.updateMatrixWorld(true);
    hero.base.getWorldPosition(_a);
    hero.tip.getWorldPosition(_b);
    trail.update(dt, atk.active && atk.t / atk.dur > 0.2 && atk.t / atk.dur < 0.78, _a, _b);
    // regen
    if (hurtT < -4 && alive && hp > 0) hp = min(100, hp + dt * 2.5);

    /* ---- seals ---- */
    realms.forEach((_, i) => {
      gems[i].visible = !seals.includes(i);
      gems[i].rotation.y = t * 2;
      gems[i].position.y = land.castles[i].gem.y + 0.22 * sin(t * 3);
    });

    land.update(dt, t, x, heroMover.y, z);
    biomes.update(dt, t, x, heroMover.y, z, ENV[1], settings.quality === "low");
    sparks.update(dt);
    smoke.update(dt);
    rings.update(dt);

    /* ---- discovery & auto-save ---- */
    reveal();
    const here = areaName();
    if (here !== area) {
      area = here;
      areaSeq++;
      places.add(here);
    }
    if (autoSave <= 0 && alive && (heroMover.grounded || swimming)) {
      autoSave = 8;
      save();
    }
  }

  /* ---------------- camera, lighting and drawing ---------------- */
  const pivot = new T.Vector3(),
    dirV = new T.Vector3(),
    look = new T.Vector3();
  function applyLook() {
    yaw += input.turn;
    pitch = clamp(pitch - input.tilt, -80 * DEG, 85 * DEG);
    input.turn = input.tilt = 0;
  }
  const camBlock = createCamBlock();
  const blockSphere = (bx: number, by: number, bz: number, r: number) => camBlock.sphere(bx, by, bz, r);
  function softBlock(want: number) {
    camBlock.begin(pivot, -dirV.x, -dirV.y, -dirV.z, want);
    const reach = want + 12;
    const near = (p: { x: number; z: number }, extra: number) => abs(p.x - pivot.x) < reach + extra && abs(p.z - pivot.z) < reach + extra;
    for (const b of beasts)
      if (near(b.pos, 8))
        for (const s of b.hitSpheres()) camBlock.sphere(s.p.x, s.p.y, s.p.z, s.r + 0.35);
    if (near(drake.pos, 8)) for (const s of drake.hitSpheres()) camBlock.sphere(s.p.x, s.p.y, s.p.z, s.r + 0.35);
    for (const e of enemies)
      if (e.scale > 1.25 && e.state !== "dead" && near(e.mover, 0)) camBlock.sphere(e.mover.x, e.mover.y + e.scale, e.mover.z, 0.6 * e.scale);
    for (let i = 0; i < ships.ships.length; i++) {
      const q = ships.ships[i];
      if (i === ships.driven || !q.root.visible || q.sunk || !near(q, 12)) continue;
      const k = q.size;
      for (let n = -1; n <= 1; n++) camBlock.sphere(q.x + sin(q.yaw) * n * 6 * k, q.root.position.y + 1.6 * k, q.z + cos(q.yaw) * n * 6 * k, 3 * k);
    }
    boulders.camSpheres(blockSphere);
    for (let i = 0; i < land.canopies.length; i++) {
      const c = land.canopies[i];
      if (near(c, 0)) camBlock.sphere(c.x, c.y, c.z, c.r, true);
    }
    return camBlock.distance();
  }
  function updateCamera(dt: number, hx: number, hy: number, hz: number) {
    camY += (hy - camY) * (1 - Math.exp(-14 * dt));
    if (abs(hy - camY) > 2.5 || !heroMover.grounded) camY = hy;
    const up = smooth(0.2, 1.1, pitch);
    let ph = 1.7 + 0.75 * up;
    const ceil = phys.ceilingAt(hx, hz, hy, 1.8);
    if (isFinite(ceil)) ph = min(ph, ceil - hy - 0.25);
    pivot.set(hx, camY + ph, hz);
    dirV.set(sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch));
    const want = (camera.aspect < 1 ? 5.6 : 6.0) * (1 - 0.87 * up);
    // approximate sphere cast: centre ray plus four offset rays
    const rx = cos(yaw) * 0.24,
      rz = sin(yaw) * 0.24;
    let free = 1;
    for (let ray = 0; ray < 5; ray++) {
      const side = ray === 1 ? 1 : ray === 2 ? -1 : 0,
        ox = rx * side, oy = ray === 3 ? 0.22 : ray === 4 ? -0.22 : 0, oz = rz * side;
      const sx = pivot.x + ox, sy = pivot.y + oy, sz = pivot.z + oz;
      if (phys.solidAt(sx, sy, sz)) continue;
      free = min(free, phys.rayFree(sx, sy, sz, sx - dirV.x * want, sy - dirV.y * want, sz - dirV.z * want, 0.18));
    }
    const allowed = max(0.35, want * free - 0.15);
    camDist += (allowed - camDist) * (1 - Math.exp(-(allowed < camDist ? 30 : 4) * dt));
    // moving creatures and crowns ease in a little more gently, so a sweeping wing never snaps the view
    const soft = max(0.35, softBlock(want) - 0.15);
    softDist += (soft - softDist) * (1 - Math.exp(-(soft < softDist ? 14 : 4) * dt));
    camera.position.copy(pivot).addScaledVector(dirV, -min(camDist, softDist));
    camera.position.y = max(camera.position.y, height(camera.position.x, camera.position.z) + 0.22);
    look.copy(camera.position).add(dirV);
    camera.lookAt(look);
    if (shake > 0 && settings.shake) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.25;
      camera.position.y += (Math.random() - 0.5) * shake * 0.25;
    }
  }
  const underFog = UNDERWATER.clone(),
    warmSky = new T.Color(0xffdfc0),
    warmGround = new T.Color(0xb08a6a);
  const climate = new T.Color(0xe6d2bf);
  let paneCheck = 0, paneDistance = Infinity;
  function atmosphere(dt: number) {
    const inside = phys.ceilingAt(x, z, heroMover.y, 1.8) - heroMover.y < 8 ? 1 : 0;
    indoor += (inside - indoor) * min(1, 3 * dt);
    const sky = skyAt(tod, climate);
    paneCheck -= dt;
    if (paneCheck <= 0) {
      paneCheck = 0.18;
      paneDistance = Infinity;
      const eyeY = heroMover.y + 1.3;
      for (const p of panePoints) {
        const dx = p.x - x, dy = p.y - eyeY, dz = p.z - z;
        paneDistance = min(paneDistance, dx * dx + dy * dy + dz * dz);
      }
    }
    const paneDistanceFade = T.MathUtils.smoothstep(Math.sqrt(paneDistance), 0.8, 30);
    paneMaterial.opacity = sky.night * 0.85 * (1 - indoor) * paneDistanceFade;
    ENV[0] = snowCover;
    ENV[1] = sky.night;
    hemi.intensity = sky.hemiPower + indoor * 0.35; // bounce light indoors, warmed by the lanterns
    hemi.color.copy(sky.hemi).lerp(warmSky, indoor);
    hemi.groundColor.copy(sky.ground).lerp(warmGround, indoor);
    sun.color.copy(sky.lightColor);
    sun.intensity = max(0, sky.lightPower - indoor * 1.4);
    let best = Infinity;
    let tp: T.Vector3 | null = null;
    if (indoor > 0.05)
      for (const c of land.castles)
        for (const q of c.torches) {
          const d = (q.x - x) ** 2 + (q.z - z) ** 2 + (q.y - heroMover.y - 1.5) ** 2;
          if (d < best) {
            best = d;
            tp = q;
          }
        }
    if (tp) {
      torchLight.position.lerp(tp, min(1, 8 * dt));
      torchLight.intensity = (7 + sin(t * 17) * 0.6 + sin(t * 31) * 0.4) * indoor;
    } else torchLight.intensity *= 0.9;
    sun.position.set(x, heroMover.y, z).addScaledVector(sky.lightDir, 60);
    sunDirection.value.copy(sky.lightDir);
    sun.target.position.set(x, heroMover.y, z);
    const above = heroMover.y - height(x, z);
    const zone = isSky() ? 4 : above > 8 && heroMover.y < 40 && !inside ? 5 : biome(x, z);
    climate.lerp(climates[zone], min(1, dt * 1.4));
    skyUniforms.uHorizon.value.copy(sky.horizon);
    skyUniforms.uTime.value = t;
    skyUniforms.uMarch.value = settings.quality !== "low" ? 1 : 0;
    env.update(tod, sky.night);
    gorge.update(t, sky.night);
    bolts.update(dt, camera.position.x, camera.position.z, sky.night > 0.6 || zone === 2);
    const au = atmos.uniforms;
    au.uTime.value = t;
    au.uNight.value = sky.night;
    au.uIndoor.value = indoor;
    au.uFog.value.copy(sky.horizon).multiplyScalar(0.9);
    au.uSunDir.value.copy(sky.lightDir);
    au.uSunCol.value.copy(sky.lightColor);
    const thick = indoor > 0.5 ? 0.011 : [0.0036, 0.0058, 0.009, 0.0042, 0.0008, 0.0012][zone];
    au.uDensity.value += (thick - au.uDensity.value) * min(1, dt);
    au.uFloor.value += ((zone >= 4 ? 0 : height(x, z)) - au.uFloor.value) * min(1, dt * 2);
    const g = GRADES[zone];
    const dusk = max(0, 1 - abs(sky.night - 0.45) * 2.6);
    for (let i = 0; i < 5; i++) gradeNow[i] += (g[i] - gradeNow[i]) * min(1, dt * 1.5);
    grade.uniforms.uTint.value.set(gradeNow[0] * (1 - sky.night * 0.12 + dusk * 0.08), gradeNow[1] * (1 - sky.night * 0.04), gradeNow[2] * (1 + sky.night * 0.14 - dusk * 0.08));
    grade.uniforms.uSat.value = gradeNow[3];
    grade.uniforms.uContrast.value = gradeNow[4];
    const wasUnder = under;
    under = camera.position.y < waterLevel(camera.position.x, camera.position.z) + 0.02 && waterDepth(camera.position.x, camera.position.z) > 0.1;
    if (under !== wasUnder) sfx.setUnderwater(under);
    skyUniforms.uUnder.value = under ? 0.92 : 0;
    atmos.uniforms.uUnder.value = under ? 1 : 0;
    const fog = scene.fog as T.FogExp2;
    fog.color.copy(under ? underFog : skyUniforms.uHorizon.value);
    fog.density = under ? 0.085 : 0.0068;
    motes.visible = zone > 0 && zone < 4;
    if (motes.visible) {
      motes.material.color.setHex(zone === 1 ? 0xffffff : zone === 2 ? 0xffad36 : 0xffa9cf);
      motes.material.size = zone === 3 ? 0.11 : 0.066;
      for (let i = 0; i < moteData.count; i++) {
        const h = (i * 7.93 + t * 1.6) % 11;
        moteData.setXYZ(i, ((i * 13.733 + sin(i + t) * 0.6 + 1200 - x) % 24) + x - 12, heroMover.y + (zone === 2 ? h : 11 - h), ((i * 3.22 + 1200 - z) % 24) + z - 12);
      }
      moteData.needsUpdate = true;
    }
  }
  const lakeSphere = new T.Sphere(new T.Vector3(LAKE.x, LAKE.level, LAKE.z), LAKE.r + 1),
    frustum = new T.Frustum(),
    projView = new T.Matrix4();
  const splitScatter = (on: boolean) => {
    for (let i = 0; i < land.batched.length; i++) land.batched[i].split(on);
  };
  let frameNo = 0;
  let reflected = false;
  const drawnAt = new T.Vector3();
  const waters = [new T.Sphere(new T.Vector3(LAKE.x, LAKE.level - 2, LAKE.z), LAKE.r + 7), new T.Sphere(new T.Vector3(POND.x, POND.level - 1, POND.z), POND.r + 6)];
  const inWater = (s: T.Sphere) => waters[0].intersectsSphere(s) || waters[1].intersectsSphere(s);
  let streamAt = 0;
  function draw() {
    renderer.info.reset();
    skyBox.mesh.position.copy(camera.position);
    camera.updateMatrixWorld();
    // the menu's slow drone shots only need the shadow map every fourth frame
    const nth = frameNo++;
    const camJump = drawnAt.distanceToSquared(camera.position) > 4; // teleport or cut
    drawnAt.copy(camera.position);
    renderer.shadowMap.needsUpdate = mode === "menu" ? (nth & 3) === 0 : !coarse || (nth & 1) === 0 || mode !== "play";
    const reach = settings.quality === "low" ? 80 : 110;
    const lakeNear = hypot(camera.position.x - LAKE.x, camera.position.z - LAKE.z) < reach,
      pondNear = hypot(camera.position.x - POND.x, camera.position.z - POND.z) < reach * 0.6;
    if ((lakeNear || pondNear) && !under) {
      frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      if (frustum.intersectsSphere(lakeSphere) || pondNear) {
        land.water.mesh.visible = biomes.pondWater.mesh.visible = false;
        splitScatter(true);
        // only what lies in or beside the water can be seen through it
        cullPass(scene, inWater);
        // the shadow map is left for the main pass: drawn here it would lose every caster away from the water
        const shadows = renderer.shadowMap.needsUpdate;
        renderer.shadowMap.needsUpdate = false;
        renderer.setRenderTarget(refraction);
        renderer.render(scene, camera);
        renderer.shadowMap.needsUpdate = shadows;
        restorePass();
        splitScatter(false);
        renderer.setRenderTarget(null);
        land.water.mesh.visible = biomes.pondWater.mesh.visible = true;
      }
    }
    renderer.getDrawingBufferSize(land.water.uniforms.uRes.value);
    renderer.getDrawingBufferSize(biomes.pondWater.uniforms.uRes.value);
    const nearLake = hypot(camera.position.x - LAKE.x, camera.position.z - LAKE.z) < 55,
      nearGorge = inGorge(camera.position.x, camera.position.z, 30);
    frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const seesWater = nearGorge ? gorgeSpheres.some((q) => frustum.intersectsSphere(q)) : nearLake && frustum.intersectsSphere(lakeSphere);
    // phones: reflection and shadows take turns, so every frame costs about the same. The stored
    // reflection matrix keeps the one-frame-old image where it belongs.
    const reflectNow = !coarse || mode !== "play" || !renderer.shadowMap.needsUpdate || camJump;
    if (!under && seesWater && ((reflectNow && (settings.quality !== "low" || (nth & 3) === 1)) || !reflected)) {
      reflected = true;
      // specks do not survive a faint, rippled, low-resolution reflection
      splitScatter(true);
      cullPass(scene, (s, m) => !m.userData.tiny && s.radius > camera.position.distanceTo(s.center) * 0.025);
      renderReflection(renderer, scene, camera, nearGorge ? SEA : LAKE.level, reflectHide);
      restorePass();
      splitScatter(false);
    } else if (!seesWater) reflected = false;
    const fallsPool = land.falls.pool;
    const poolSeen = settings.quality === "high" && !under && camera.position.y > fallsPool.y + 0.3 &&
      camera.position.distanceTo(poolNear) < 24 && frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsSphere(poolView);
    if (poolSeen) {
      // only what stands on this isle can show in its pool
      splitScatter(true);
      cullPass(scene, (s, m) => !m.userData.tiny && s.radius < 20 && s.center.distanceTo(fallsPool) < 18);
      renderReflection(renderer, scene, camera, fallsPool.y, land.falls.poolMeshes, land.falls.reflect);
      restorePass();
      splitScatter(false);
    }
    land.falls.setPlanar(poolSeen);
    impostors.update(camera.position.x, camera.position.z);
    // The passes swap an odd number of times, so without this the scene would land in the
    // anti-aliased buffer on one frame and the plain one on the next: a visible shimmer.
    // scenery: one draw per model, filled with the chunks this camera and the shadow box can see
    frustum.setFromProjectionMatrix(projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let light: T.Frustum | null = null;
    if (renderer.shadowMap.needsUpdate) {
      sun.updateMatrixWorld();
      sun.target.updateMatrixWorld();
      sun.shadow.updateMatrices(sun);
      light = sun.shadow.getFrustum();
    }
    stream.update(min(0.1, (performance.now() - streamAt) / 1000), camera.position.x, camera.position.z);
    streamAt = performance.now();
    fires.update(t, camera.position, ENV[1], (scene.fog as T.FogExp2).density, pointScale.value * renderer.getPixelRatio(), settings.quality);
    for (const s of land.batched) s.gather(frustum, light, camera.position);
    composer.readBuffer = composer.renderTarget2;
    composer.writeBuffer = composer.renderTarget1;
    composer.render();
  }
  /** Visual positions are interpolated between the last two fixed steps. */
  function render(alpha: number, dt: number) {
    const hx = heroPrev.x + (heroMover.x - heroPrev.x) * alpha,
      hy = heroPrev.y + (heroMover.y - heroPrev.y) * alpha,
      hz = heroPrev.z + (heroMover.z - heroPrev.z) * alpha;
    if (abs(heroMover.y - visY) > 0.7 || !heroMover.grounded) visY = hy;
    else visY += (hy - visY) * min(1, 22 * dt);
    hero.body.position.set(hx, visY, hz);
    updateCamera(dt, hx, visY, hz);
    if (ships.driven >= 0) {
      const big = ships.ships[ships.driven].size === 1; // stand back far enough to see a large hull
      camera.position.addScaledVector(camera.getWorldDirection(tmpV), big ? -13 : -5);
      camera.position.y += big ? 3.5 : 1.6;
    }
    const closeUp = camDist < 1.35;
    hero.body.visible = !closeUp && (settings.reduceFlash || hurtT < 0.45 || hp <= 0 || sin(t * 44) > 0);
    cape.update(hero, dt, capeEnv());
    for (const e of enemies) {
      const m = e.mover,
        body = e.rig.body,
        d = hypot(m.x - hx, m.z - hz);
      body.visible = e.vis > 0 && d < 80;
      // distance LOD: one merged static mesh instead of a dozen articulated ones
      const distant = d > 30 && e.state !== "dead";
      e.rig.hips.visible = !distant;
      e.lod!.visible = distant;
      const casts = d < 20;
      if (body.userData.casts !== casts) {
        body.userData.casts = casts;
        body.traverse((o) => ((o as T.Mesh).castShadow = casts));
      }
      body.position.x = e.px + (m.x - e.px) * alpha;
      body.position.z = e.pz + (m.z - e.pz) * alpha;
      if (e.state !== "dead" || e.deadT <= 2) body.position.y = e.py + (m.y - e.py) * alpha;
      // Fresnel highlight on the targeted enemy
      (e.rig.mat.userData.rim as T.Color).setHex(e === targetEnemy && targetInfoT > 0 ? 0xff7a3a : 0x552233);
    }
    impactT = max(0, impactT - dt);
    grade.uniforms.uFlash.value = impactT > 0 ? 0.14 : 0;
    // heat shimmer above the nearest stretch of lava
    const lx = clamp(camera.position.x, RIVER.x0, RIVER.x1);
    tmpV.set(lx + sin(yaw) * 4, riverBed(lx) + 0.6, riverZ(lx));
    const heat = clamp(1 - hypot(camera.position.x - lx, camera.position.z - riverZ(lx)) / 34);
    tmpV.project(camera);
    grade.uniforms.uHeat.value = tmpV.z < 1 && Math.abs(tmpV.x) < 1.5 ? heat : 0;
    grade.uniforms.uHeatY.value = tmpV.y * 0.5 + 0.5;
    grade.uniforms.uHeatT.value = t;
    atmosphere(dt);
    draw();
  }

  /* ---------------- HUD state ---------------- */
  let hudT = 0,
    fpsAvg = 60;
  function emit() {
    let showE = targetInfoT > 0 ? targetEnemy : null;
    if (!showE || showE.state === "dead") {
      showE = null;
      let bd = 14;
      for (const e of enemies) {
        if (e.state === "dead" || (e.state === "idle" && !e.boss)) continue;
        const d = hypot(e.mover.x - x, e.mover.z - z);
        if (d < bd && abs(e.mover.y - heroMover.y) < 6) {
          bd = d;
          showE = e;
        }
      }
    }
    const big = beasts.find((b) => b.engaged && hypot(b.pos.x - x, b.pos.z - z) < 45);
    const info: EnemyInfo | null = big ? { name: big.name, hp: big.hp, max: big.max, boss: true } : !drake.dead && drake.engaged ? { name: "Storm Dragon", hp: drake.hp, max: CONFIG.dragonHp, boss: true } : showE ? { name: showE.name, hp: showE.hp, max: showE.max, boss: showE.boss } : null;
    const n = hp > 0 ? nearest() : null;
    if (!n) signText = "";
    hooks.status({
      ...initial,
      x: heroMover.x,
      y: heroMover.y,
      z: heroMover.z,
      yaw,
      hp,
      stamina,
      dead: hp <= 0 && deadT > 1.8,
      blast: clamp(blastCd / BLAST_CD),
      blastSec: Math.ceil(max(0, blastCd)),
      leaps: charges,
      enemy: info,
      area,
      areaSeq,
      message: t < until ? notify : "",
      prompt: n ? n.label : "",
      sign: signText,
      swimming,
      blocking: st.block,
      seals: [...seals],
      fps: Math.round(fpsAvg),
      burning,
      freezing,
      clock: clockLabel(tod),
    });
  }

  /* ---------------- main loop ---------------- */
  let raf = 0,
    last = performance.now(),
    lastFrame = 0,
    acc = 0,
    menuT = 0;
  function advance(dt: number) {
    endCinematic();
    if (fader.width > 1) {
      fader.getAnimations().forEach((a) => a.cancel());
      fader.width = 1;
    }
    applyLook();
    acc += dt;
    while (acc >= STEP - 1e-6) {
      sim(STEP);
      acc -= STEP;
    }
  }
  let scaleT = 0;
  /* The menu backdrop: drone shots on smooth splines of the castles, the lava river,
     the waterfall isle, a kraken sinking a ship and the Storm Dragon. */
  const SHOT = 10;
  const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
  const curve = (...p: T.Vector3[]) => new T.CatmullRomCurve3(p, false, "centripetal");
  type Drone = {
    tod: number;
    path: T.CatmullRomCurve3; // relative to the anchor
    look: T.CatmullRomCurve3;
    anchor?: () => T.Vector3Like;
    lift?: number; // raised once, so no point of the path is inside anything
    kraken?: boolean;
  };
  const fallIsle = islands.find((i) => i.id === "east")!;
  const lavaAt = (px: number, up: number, side: number) => V(px, riverBed(px) + up, riverZ(px) + side);
  const castleY = castleBase(0),
    hc = realms[0];
  const DRONES: Drone[] = [
    { tod: 0.8, path: curve(V(hc.x - 34, castleY + 18, hc.z + 38), V(hc.x, castleY + 22, hc.z + 48), V(hc.x + 34, castleY + 20, hc.z + 36)), look: curve(V(hc.x, castleY + 9, hc.z), V(hc.x, castleY + 11, hc.z)) },
    { tod: 0.76, path: curve(lavaAt(128, 14, 13), lavaAt(106, 11, 9), lavaAt(84, 13, 14)), look: curve(lavaAt(104, 1, 0), lavaAt(82, 2, 0), lavaAt(62, 4, -6)) },
    { tod: 0.7, path: curve(V(2, 20, 74), V(16, 27, 88), V(42, 40, 90)), look: curve(V(40, 14, 49), V(42, 22, 46), V(fallIsle.x, fallIsle.y, fallIsle.z)) },
    { tod: 0.72, kraken: true, anchor: () => krakens[0].beast.pos, path: curve(V(0, 0, 0), V(1, 0, 0)), look: curve(V(0, 2.5, 0), V(0, 3, 0)) },
    { tod: 0.7, anchor: () => drake.pos, path: curve(V(-15, 6, 9), V(-4, 5, 18), V(13, 4, 12)), look: curve(V(0, 1.2, 0), V(0, 1.4, 0)) },
    { tod: 0.8, path: curve(V(CITADEL.x + 66, CITADEL.y + 34, CITADEL.z + 24), V(CITADEL.x + 40, CITADEL.y + 30, CITADEL.z + 58), V(CITADEL.x - 6, CITADEL.y + 36, CITADEL.z + 68)), look: curve(V(CITADEL.x, CITADEL.y + 14, CITADEL.z), V(CITADEL.x, CITADEL.y + 16, CITADEL.z)) },
  ];
  const camAt = V(0, 0, 0),
    lookAim = V(0, 0, 0),
    lookNow = V(0, 0, 0);
  /** Camera and aim of shot `n` at progress `u` (0..1), eased but never quite stopping. */
  function dronePose(n: number, u: number) {
    const d = DRONES[n],
      e = u * 0.45 + u * u * (3 - 2 * u) * 0.55;
    if (d.kraken) {
      // the kraken circles the bay, so this arc is built around wherever it is
      const h = krakens[0].beast.pos,
        a = Math.atan2(h.x, h.z) + 0.7 - e * 0.55;
      camAt.set(h.x + sin(a) * 34, 13 - e * 4, h.z + cos(a) * 34);
      lookAim.set(h.x, 2.5, h.z);
      return;
    }
    d.path.getPoint(e, camAt);
    d.look.getPoint(e, lookAim);
    if (d.anchor) {
      const o = d.anchor();
      camAt.add(o);
      lookAim.add(o);
    }
    if (d.lift === undefined) {
      let lift = 0;
      if (!d.anchor) {
        const q = V(0, 0, 0);
        for (let i = 0; i <= 24; i++) {
          d.path.getPoint(i / 24, q);
          lift = max(lift, max(height(q.x, q.z), phys.groundAt(q.x, q.z, 200, 1.5)) + 3 - q.y);
        }
      }
      d.lift = lift;
    }
    camAt.y += d.lift;
    if (d.anchor) camAt.y = max(camAt.y, height(camAt.x, camAt.z) + 3);
  }
  // soft crossfade: the outgoing frame is copied to a half-size canvas that fades away
  const fader = document.createElement("canvas");
  fader.setAttribute("aria-hidden", "true");
  fader.className = "crossfade";
  Object.assign(fader.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", opacity: "0" });
  canvas.after(fader);
  const fadeCtx = fader.getContext("2d");
  const warm = new T.WebGLRenderTarget(64, 36, { type: T.HalfFloatType });
  let shot = -1,
    staged = false,
    warmed = -1,
    menuSlow = 0;
  function endCinematic() {
    if (!staged) return;
    staged = false;
    ships.unstage(0);
    krakens.forEach((k) => k.reset());
  }
  function menuFrame(dt: number) {
    menuT += dt;
    t += dt;
    const n = Math.floor(menuT / SHOT) % DRONES.length,
      at = menuT % SHOT,
      u = at / SHOT;
    const drone = DRONES[n],
      kr = krakens[0],
      kh = kr.beast.pos;
    const cut = n !== shot;
    if (cut) {
      shot = n;
      frameNo = 0; // fresh shadows on the first frame of the shot
      endCinematic();
      if (drone.kraken) {
        const l = hypot(kh.x, kh.z);
        ships.stage(0, kh.x - (kh.z / l) * 11, kh.z + (kh.x / l) * 11);
        staged = true;
      }
    }
    const c = camera.position;
    dronePose(n, u);
    c.copy(camAt);
    if (cut) lookNow.copy(lookAim);
    else lookNow.lerp(lookAim, 1 - Math.exp(-3.5 * dt));
    camera.lookAt(lookNow);
    hero.body.visible = false;
    cape.mesh.visible = false;
    heroPrev.set(heroMover.x, heroMover.y, heroMover.z);
    land.update(dt, t, c.x, c.y, c.z);
    biomes.update(dt, t, c.x, c.y, c.z, ENV[1], settings.quality === "low");
    drake.update(dt, t, x, heroMover.y, z, false);
    if (drone.kraken) {
      kr.update(dt, t, kh.x, 100, kh.z, false);
      ships.update(dt, t, kh.x, kh.z, ENV[1], []);
    }
    citadel.update(dt, c.x, c.y, c.z);
    for (const e of enemies) e.rig.body.visible = false;
    // dusk and night, so castle windows glow; the saved time of day is untouched
    const keep = tod;
    tod = drone.tod;
    atmosphere(dt);
    // shadows belong around what is filmed, not around the parked hero
    sun.target.position.copy(lookNow);
    sun.position.copy(lookNow).addScaledVector(sunDirection.value, 60);
    halos.update(ENV[1], pointScale.value * renderer.getPixelRatio());
    tod = keep;
    draw();
    if (fadeCtx && at + dt >= SHOT) {
      // last frame of this shot: keep it on top and let it melt into the next one
      fader.width = canvas.width >> 1;
      fader.height = canvas.height >> 1;
      fadeCtx.drawImage(canvas, 0, 0, fader.width, fader.height);
      fader.animate([{ opacity: 1 }, { opacity: 1, offset: 0.1 }, { opacity: 0 }], { duration: 1300, easing: "ease-in-out" });
    } else if (u > 0.8 && warmed !== n) {
      // preload: draw the next viewpoint into a tiny target so its buffers and shaders are ready
      warmed = n;
      const next = (n + 1) % DRONES.length;
      dronePose(next, 0);
      c.copy(camAt);
      camera.lookAt(lookAim);
      camera.updateMatrixWorld();
      land.update(0, t, c.x, c.y, c.z);
      renderer.setRenderTarget(warm);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    }
  }
  let headless = false; // tests drive the simulation themselves and skip drawing
  // A phone can take the GPU away (memory pressure, long background). three.js re-uploads its buffers;
  // the game waits, then redraws what was only rendered once.
  let lost = false;
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
  };
  const onRestored = () => {
    lost = false;
    impostors.rebake();
    dirty = true;
    last = performance.now();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  /** 0..1 by distance to the nearer of the waterfall's lip and splash point. */
  const fallsLoudness = () => {
    const d = min(camera.position.distanceTo(land.falls.lip), camera.position.distanceTo(land.falls.base));
    return clamp(1 - d / 48) ** 2;
  };
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    // the music follows the hero; a paused game keeps whatever it was doing
    if (mode !== "pause") music.setMenu(mode === "menu");
    music.place(heroMover.x, heroMover.z, heroMover.y);
    if (headless) {
      if (mode === "play" && now - hudT > 100) {
        hudT = now;
        emit();
      }
      return;
    }
    if (document.hidden || lost) return; // nothing is simulated or drawn while hidden or without a GPU context
    // the menu aims for 60 and only falls back to 30, never to an uneven rate like 24
    const target = min(mode === "menu" ? min(60, settings.fps) : settings.fps, mode === "menu" && menuSlow > 3 ? 30 : fpsCap, settings.saver ? 30 : 240);
    const interval = 1000 / target;
    const since = now - lastFrame;
    if (since < interval - 2) return;
    lastFrame = since > interval * 2 ? now : now - max(0, since - interval);
    const dt = min(0.1, max(0, (now - last) / 1000));
    last = now;
    // overloaded for two checks in a row: halve the rate, keep the quality
    scaleT += dt;
    if (mode === "play" && scaleT > 3) {
      scaleT = 0;
      slow = fpsAvg < target * 0.75 ? slow + 1 : 0;
      if (slow >= 2 && target > 30) fpsCap = 30;
      // a passing heavy patch must not hold 30 for good: try the chosen rate again, less often each time
      else if (fpsCap === 30 && (capHeld += 3) >= capWait) {
        fpsCap = 240;
        capHeld = slow = 0;
        capWait = min(320, capWait * 2);
        fpsAvg = settings.fps;
      }
    }
    if (dt > 0) fpsAvg += (min(240, 1 / dt) - fpsAvg) * 0.05;
    if (settings.dynRes && mode === "play") dynamicRes(dt, fpsAvg, target);
    sfx.falls(mode === "play" ? fallsLoudness() : 0);
    if (mode === "menu") {
      menuSlow = menuSlow > 3 ? menuSlow : max(0, menuSlow + (fpsAvg < 45 && menuT > 2 ? dt : -dt));
      menuFrame(dt);
    } else if (mode === "play") {
      advance(dt);
      render(clamp(acc / STEP), dt);
      if (now - hudT > 50) {
        hudT = now;
        emit();
      }
    } else if (dirty) {
      // paused: the world is frozen; redraw only after a resize or settings change
      dirty = false;
      input.turn = input.tilt = 0;
      draw();
    }
  }

  /* ---------------- enemy AI ---------------- */
  function updateEnemy(e: Enemy, dt: number) {
    const m = e.mover;
    e.flash = max(0, e.flash - dt * 5);
    e.hitAnim = max(0, e.hitAnim - dt * 2.8);
    e.cool -= dt;
    e.t += dt;
    const pdx = x - m.x,
      pdz = z - m.z,
      pd = hypot(pdx, pdz);
    const sameLevel = abs(heroMover.y - m.y) < 3.5;
    const alive = hp > 0 && !peaceful && !swimming;
    const far = pd > 60;
    let tvx = 0,
      tvz = 0;
    if (e.state === "dead") {
      e.deadT += dt;
      e.respawn -= dt;
      if (e.deadT > 2) {
        e.vis = max(0, e.vis - dt * 0.8);
        e.rig.mat.transparent = true;
        e.rig.mat.opacity = e.vis;
        e.rig.body.position.y = m.y - (1 - e.vis) * 0.6;
        if (e.vis <= 0) e.rig.body.visible = false;
      }
      if (!e.boss && e.respawn <= 0 && pd > 30) {
        e.rig.mat.opacity = 1;
        e.rig.mat.transparent = false;
        e.hp = e.max;
        e.state = "idle";
        e.deadT = -1;
        e.rig.body.visible = true;
        e.vis = 1;
        m.place(e.home[0], e.homeY, e.home[1]);
      }
    } else if (!far) {
      const toHx = e.home[0] - m.x,
        toHz = e.home[1] - m.z,
        homeD = hypot(toHx, toHz);
      const aggroNow = alive && sameLevel && pd < e.aggro && phys.rayFree(m.x, m.y + 1.5, m.z, x, heroMover.y + 1.4, z, 0.35) > 0.95;
      if (e.state === "idle") {
        if (aggroNow) {
          e.state = "chase";
          sfx.alert();
        }
        else {
          // patrol around the home post
          const leg = Math.floor((t + e.id * 2.7) / 5),
            a = leg * 2.4 + e.id,
            r = leg % 2 ? 0 : e.boss ? 2 : 3.5;
          const gx = toHx + cos(a) * r,
            gz = toHz + sin(a) * r,
            gd = hypot(gx, gz);
          if (gd > 0.5) {
            const k = homeD > 6 ? 0.8 : 0.3;
            tvx = (gx / gd) * e.speed * k;
            tvz = (gz / gd) * e.speed * k;
            e.face = lerpAngle(e.face, Math.atan2(gx, -gz), min(1, 6 * dt));
          }
          if (e.hp < e.max) e.hp = min(e.max, e.hp + dt * 6);
        }
      } else if (e.state === "chase") {
        if (!alive || pd > e.aggro + 8 || !sameLevel) e.state = "idle";
        else {
          e.face = lerpAngle(e.face, Math.atan2(pdx, -pdz), min(1, 9 * dt));
          const reach = 1.9 * e.scale;
          if (pd > reach * 0.85) {
            // simple obstacle steering: try to go around if the direct line is blocked
            let ang = Math.atan2(pdx, -pdz);
            if (phys.rayFree(m.x, m.y + 0.5, m.z, m.x + sin(ang) * 1.6, m.y + 0.5, m.z - cos(ang) * 1.6, 0.4) < 1) {
              const side = (e.id % 2 ? 1 : -1) * 1.0;
              ang += side;
            }
            tvx = sin(ang) * e.speed;
            tvz = -cos(ang) * e.speed;
          } else if (e.cool <= 0) {
            e.state = "windup";
            e.t = 0;
            e.struck = false;
          }
        }
      } else if (e.state === "windup") {
        e.face = lerpAngle(e.face, Math.atan2(pdx, -pdz), min(1, 5 * dt));
        if (e.t > (e.boss ? 0.62 : 0.5)) {
          e.state = "strike";
          e.t = 0;
          sfx.enemySwing();
        }
      } else if (e.state === "strike") {
        tvx = sin(e.face) * 3.2;
        tvz = -cos(e.face) * 3.2;
        if (!e.struck && e.t > 0.07) {
          e.struck = true;
          const fx = sin(e.face),
            fz = -cos(e.face);
          if (pd < 2.7 * e.scale && abs(heroMover.y - m.y) < 2.2 && (pdx * fx + pdz * fz) / (pd || 1) > 0.25) hurtPlayer(e.dmg, m.x, m.z);
        }
        if (e.t > 0.24) {
          e.state = "recover";
          e.t = 0;
        }
      } else if (e.state === "recover") {
        if (e.t > (e.boss ? 0.55 : 0.7)) {
          e.state = alive ? "chase" : "idle";
          e.cool = e.boss ? 0.9 : 1.3;
        }
      } else if (e.state === "stagger") {
        if (e.t > 0.38) {
          e.state = "chase";
          e.cool = 0.4;
        }
      }
    }
    if (e.state !== "dead" && !far) {
      // soft separation from other enemies
      for (const o of enemies) {
        if (o === e || o.state === "dead") continue;
        const dx = m.x - o.mover.x,
          dz = m.z - o.mover.z,
          d = hypot(dx, dz);
        if (d < 1.2 && d > 0.001) {
          tvx += (dx / d) * 1.8;
          tvz += (dz / d) * 1.8;
        }
      }
    }
    if (waterDepth(m.x + tvx * 0.4, m.z + tvz * 0.4) > 0.5) tvx = tvz = 0; // soldiers will not wade in
    if (lavaSurface(m.x + tvx * 0.4, m.z + tvz * 0.4) !== null) tvx = tvz = 0; // nor walk into lava
    // knockback decays
    if (!far || e.state === "dead") {
      m.vx += e.knx;
      m.vz += e.knz;
      e.knx = e.knz = 0;
      m.update(phys, dt, tvx, tvz, e.state === "dead" ? 2 : 1);
    }
    // pose (the body position is set here for hit tests and interpolated when drawn)
    const rig = e.rig;
    if (e.vis <= 0) return;
    rig.body.position.x = m.x;
    rig.body.position.z = m.z;
    if (e.state !== "dead" || e.deadT <= 2) rig.body.position.y = m.y;
    rig.body.rotation.y = -e.face;
    const s = stE;
    s.speed = hypot(m.vx, m.vz);
    s.grounded = m.grounded;
    s.vy = m.vy;
    s.hit = e.hitAnim;
    s.dead = e.state === "dead" ? e.deadT : -1;
    s.attack = null;
    if (e.state === "windup") s.attack = { combo: 2, u: clamp(e.t / (e.boss ? 0.62 : 0.5)) * 0.34 };
    else if (e.state === "strike") s.attack = { combo: 2, u: 0.34 + clamp(e.t / 0.24) * 0.26 };
    else if (e.state === "recover") s.attack = { combo: 2, u: 0.6 + clamp(e.t / (e.boss ? 0.55 : 0.7)) * 0.4 };
    e.anim.update(dt, s);
    const f = e.flash;
    rig.mat.emissive.setRGB(f * 0.9, f * 0.55, f * 0.3);
    if (e.state === "windup") rig.mat.emissive.setRGB(0.25 + 0.1 * sin(t * 30), 0.02, 0);
  }

  function setHero(id: HeroId) {
    if (id === heroId) return;
    heroId = id;
    const pos = hero.body.position.clone(),
      ry = hero.body.rotation.y;
    hero.dispose();
    hero = heroRig(scene, id, 1);
    cape.reset();
    heroAnim = new Animator(hero);
    rim(hero.mat, heroRim);
    dress(hero.mat, 1);
    hero.body.position.copy(pos);
    hero.body.rotation.y = ry;
  }

  function applySettings(next: Settings) {
    if (next.fps !== settings.fps) (fpsCap = 240), (capWait = 20), (capHeld = 0); // a new choice gets a fresh chance
    const qualityChanged = next.quality !== settings.quality || next.saver !== settings.saver || next.dynRes !== settings.dynRes || !applied;
    if (next.dynRes !== settings.dynRes) dynScale = 1;
    settings = next;
    sfx.setVolume(next.volume, next.mute);
    music.apply(next);
    gore.enabled = next.blood;
    if (!next.blood) gore.clear();
    setHero(next.hero);
    dirty = true;
    if (!qualityChanged) return;
    applied = true;
    const q = next.quality;
    const size = coarse ? 1536 : 2048;
    sun.castShadow = true;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.setScalar(size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    bloomScale = q === "low" ? 0.4 : q === "medium" ? 0.55 : coarse ? 0.65 : 1;
    atmos.setSteps(q === "low" ? 5 : 8);
    output.enabled = false;
    const samples = coarse ? 2 : 4;
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      // only the buffer the scene is drawn into needs anti-aliasing (draw() pins it to this one)
      rt.samples = rt === composer.renderTarget2 ? samples : 0;
      rt.dispose();
    }
    refrScale = q === "low" ? 0.4 : q === "medium" ? 0.48 : 0.55;
    skyBox.mat.defines.SKY_OCTAVES = q === "high" ? 5 : 4;
    skyBox.mat.needsUpdate = true;
    land.setDetail(...DETAIL[q]);
    resize();
  }
  let applied = false;
  applySettings(settings);
  calmState();
  teleport(0, 42, height(0, 42));
  // the real world rendered from above, once, when a map is first needed (keeps loading fast)
  let mapImage: HTMLCanvasElement | null = null;
  const worldMap = () => mapImage ?? (mapImage = renderMap());
  const renderMap = () => {
    stream.loadAll(); // the map shows the whole world
    const image = captureMap(renderer, scene, land, camera.position, () => {
    skyAt(0.45, climates[0]);
    hemi.intensity = 1.7;
    hemi.color.setHex(0xbdd4ff);
    hemi.groundColor.setHex(0x8a7458);
    sun.color.setHex(0xfff0d8);
    sun.intensity = 2.4;
    sun.position.set(-40, 80, -30);
    sun.target.position.set(0, 0, 0);
    ENV[0] = 0.6;
    ENV[1] = 0;
    }, [skyBox.mesh, hero.body, ...enemies.map((e) => e.rig.body), drake.rig.root, ...gems, wyrm.body, ...ships.ships.map((q) => q.root)]);
    stream.release();
    land.setDetail(...DETAIL[settings.quality]);
    dirty = true;
    return image;
  };

  const api = {
    applySettings,
    setMode(next: Mode) {
      if (next === mode) return;
      if (mode === "play" && next === "pause") save();
      mode = next;
      acc = 0;
      last = performance.now();
      input.held.delete("block");
      input.pressed.clear();
      dirty = true;
      if (next === "play") emit();
    },
    mode: () => mode,
    unlockAudio: () => {
      sfx.unlock();
      music.unlock();
    },
    newGame() {
      resetWorld();
      calmState();
      seals.length = 0;
      places.clear();
      seen.fill(0);
      checkpoint = [-4.5, height(-4.5, 44), 44];
      area = "";
      tod = CONFIG.startTime;
      snowCover = 0.25;
      drake.reset();
      wyrm.reset();
      krakens.forEach((k) => k.reset());
      ships.reset();
      teleport(0, 42, height(0, 42));
      save();
      emit();
    },
    load(data: SaveData) {
      resetWorld();
      calmState();
      seals.length = 0;
      seals.push(...data.seals);
      places.clear();
      data.places.forEach((p) => places.add(p));
      seen.fill(0);
      if (data.seen.length === seen.length) for (let i = 0; i < seen.length; i++) seen[i] = data.seen[i] === "1" ? 1 : 0;
      for (const c of land.castles) for (const q of c.chests) q.opened = data.chests.includes(q.id);
      for (const e of enemies)
        if (e.boss && seals.includes(e.idx)) {
          e.state = "dead";
          e.hp = 0;
          e.vis = 0;
          e.deadT = 9;
          e.rig.body.visible = false;
        }
      checkpoint = data.checkpoint;
      area = "";
      tod = data.tod ?? CONFIG.startTime;
      drake.reset(!!data.dragon);
      wyrm.reset(!!data.wyrm);
      krakens.forEach((k) => k.reset());
      ships.reset();
      teleport(data.x, data.z, data.y, data.yaw, true);
      if (data.helm !== undefined && data.helm >= 0) ships.board(data.helm);
      if (data.boats) ships.restore(data.boats);
      if (ships.driven >= 0) heroMover.place(...ships.helm(ships.driven));
      hp = data.hp;
      stamina = data.stamina;
      emit();
    },
    respawn() {
      respawnAll(false);
      calmState();
      teleport(checkpoint[0], checkpoint[2], checkpoint[1], 0, true);
      emit();
    },
    travel(i: number) {
      if (i === 4 || !seals.includes(i) || hp <= 0) return; // no teleport up to the isles
      ships.leave(); // otherwise the helm would pull you straight back to the boat
      teleport(realms[i].x, realms[i].z + 22, castleBase(i));
      sfx.portal();
    },
    restUntil(when: "morning" | "night") {
      tod = when === "morning" ? CONFIG.morning : CONFIG.night;
      save();
      emit();
    },
    /** Compile every shader up front (in parallel where the browser can), so turning round never stalls. */
    warmup: async () => {
      renderer.setRenderTarget(composer.renderTarget2); // program variants depend on the target
      const done = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      // never hold the loading screen hostage to a slow driver
      await Promise.race([done, new Promise((r) => setTimeout(r, 6000))]).catch(() => {});
    },
    prepareMap: () => void worldMap(),
    mapData: () => ({ image: worldMap(), seen, places: [...places], spots: land.spots,
      foes: enemies.filter((e) => e.state !== "dead" && hypot(e.mover.x - heroMover.x, e.mover.z - heroMover.z) < 40).map((e) => [e.mover.x, e.mover.z] as [number, number]),
      drake: drake.dead ? null : ([drake.pos.x, drake.pos.z] as [number, number]),
      wyrm: wyrm.beast.dead ? null : ([wyrm.beast.pos.x, wyrm.beast.pos.z] as [number, number]),
      face, pads: land.pads, x: heroMover.x, y: heroMover.y, z: heroMover.z, yaw, seals: [...seals] }),
    save,
    info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, fps: fpsAvg,
      width: renderer.domElement.width, height: renderer.domElement.height }),
    /** Test hooks: compiled only into `vite build --mode test`, never the release. */
    debug: import.meta.env.MODE !== "test" ? undefined : {
      drake, biomes, LAIR,
      heroTris: () => countTris(hero.body),
      heroRig: () => hero,
      setTime: (v: number) => (tod = v),
      time: () => tod,
      snow: (v: number) => (snowCover = v),
      stream: () => stream.stats(),
      fires,
      memory: () => ({ geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0, fpsCap }),
      setHeadless: (v: boolean) => {
        headless = v;
        sfx.setVolume(settings.volume, v || settings.mute);
        last = performance.now();
        dirty = true;
      },
      /** Smallest height above anything, and largest 1/60 s camera move, along shot `n`. */
      menuCheck: (n: number) => {
        let clearance = 1e9,
          step = 0;
        const prev = V(0, 0, 0);
        for (let i = 0; i <= SHOT * 60; i++) {
          dronePose(n, i / (SHOT * 60));
          clearance = min(clearance, camAt.y - max(height(camAt.x, camAt.z), phys.groundAt(camAt.x, camAt.z, camAt.y, 0.5)));
          if (i) step = max(step, camAt.distanceTo(prev));
          prev.copy(camAt);
        }
        return { clearance, step };
      },
      /** Play the menu cinematic up to `at` seconds and return the frame. */
      menuShot: (at: number) => {
        shot = -1;
        menuT = at - (at % SHOT);
        while (menuT < at - 0.45) {
          menuT += 0.4;
          const n = Math.floor(menuT / SHOT) % DRONES.length;
          if (!DRONES[n].kraken) continue;
          if (shot !== n) menuFrame(0.01);
          const h = krakens[0].beast.pos;
          t += 0.4;
          krakens[0].update(0.4, t, h.x, 100, h.z, false);
          ships.update(0.4, t, h.x, h.z, 1, []);
        }
        menuFrame(0.3);
        return canvas.toDataURL("image/jpeg", 0.85);
      },
      impostorOff: (off: boolean) => (impostors.off = off),
      sheltered,
      boulders,
      say: () => notify,
      fallsLoudness,
      composer,
      sfx,
      music,
      /** Free camera for screenshots. */
      shoot: (from: [number, number, number], to: [number, number, number]) => {
        camera.position.set(...from);
        camera.lookAt(...to);
        hero.body.visible = true;
        atmosphere(0.5);
        draw();
      },
      /** Feed the frame loop's accumulator with frames of a given length (tests frame-rate independence). */
      advance: (frames: number, dt: number) => {
        for (let i = 0; i < frames; i++) advance(dt);
      },
      STEP, input, enemies, land, phys, camera, renderer, mover: heroMover, scene,
      /** One rendered frame of `dt` seconds without drawing: simulation, hero placement and cape. */
      capeFrame: (dt: number) => {
        advance(dt);
        const a = clamp(acc / STEP);
        hero.body.position.set(heroPrev.x + (heroMover.x - heroPrev.x) * a, heroPrev.y + (heroMover.y - heroPrev.y) * a, heroPrev.z + (heroMover.z - heroPrev.z) * a);
        hero.body.visible = true;
        cape.update(hero, dt, capeEnv());
        return cape.stats();
      },
      capeProfile: () => cape.profile(),
      atmos,
      bolts,
      capeWind: (v: number | null) => (capeGust = v),
      /** Run fixed steps immediately (no drawing). The same simulation the frame loop runs. */
      step(n: number) {
        for (let i = 0; i < n; i++) {
          applyLook();
          sim(STEP);
        }
      },
      state: () => ({ t, x: heroMover.x, y: heroMover.y, z: heroMover.z, yaw, pitch, face, hp, stamina, dead: hp <= 0, deadT, swimming, under, grounded: heroMover.grounded, atk: atk.active, combo: atk.combo, blastCd, charges, seals: [...seals], camDist, mode, area }),
      setPeaceful: (v: boolean) => (peaceful = v),
      heal: () => calmState(),
      wyrm,
      krakens,
      ships,
      nav: { hullGap, grounding: (i: number) => grounding(ships.ships[i], ships.ships[i].size, (x, z, r) => phys.overlaps(x, z, r, SEA - 0.3, 2.5, 0)) },
      citadel,
      beasts,
      setView: (y: number, p: number) => {
        yaw = y;
        pitch = p;
        dirty = true;
      },
      /** Screenshot/test staging only; the bots' traversal never calls this. */
      place: (px: number, pz: number, py: number, pyaw = 0) => teleport(px, pz, py, pyaw, true),
      hurt: (d: number) => {
        iframes = 0;
        const was = peaceful;
        peaceful = false;
        hurtPlayer(d, heroMover.x + 1, heroMover.z);
        peaceful = was;
      },
      drawOnly: () => draw(),
      redraw: () => {
        if (mode !== "menu") render(1, 0.5);
      },
    },
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
      ro.disconnect();
      music.dispose();
      sfx.close();
      land.dispose();
      biomes.dispose();
      fires.dispose();
      drake.dispose();
      wyrm.dispose();
      ships.dispose();
      krakens.forEach((k) => k.dispose());
      halos.dispose();
      gore.dispose();
      sparks.dispose();
      smoke.dispose();
      rings.dispose();
      trail.dispose();
      enemies.forEach((e) => e.rig.dispose());
      hero.dispose();
      composer.dispose();
      refraction.dispose();
      warm.dispose();
      fader.remove();
      sun.shadow.dispose();
      renderer.dispose();
    },
  };
  raf = requestAnimationFrame(frame);
  return api;
}
export type Game = ReturnType<typeof createGame>;

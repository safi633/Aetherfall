# Pass 4 - chunks, cleanup, campfires, boats (all four done; see BUGS.md and FINAL_REPORT.md)
## NEXT STEP (resume here)
1. Phone test (list in FINAL_REPORT.md); tune `FIRE_LOD` (`src/fire.ts`), `STREAM` (`src/stream.ts`) and the helm
   camera from what you see.
2. Older open items: load time (map capture), bots.mjs / update.mjs expect an old layout, stage 8 playtests.
Checks: `npx vite build --mode test --outDir dist-test`, then one at a time: `tests/probe.mjs dist-test spots|trips`,
`tests/fire-check.mjs`, `tests/boats.mjs`, `tests/boat-ui.mjs`, `tests/shot-at.mjs`; release: `sh tests/smoke3.sh dist`.
Playable zips: `sh tests/pack.sh dist <name>` -> `releases/`.

---
# Pass 3 - waterfall, quality presets, cleanup (see FINAL_REPORT.md)
## NEXT STEP (resume here on "continue")
1. Phone feedback on Low/Medium frame rate (they now share High's resolution and character detail).
2. Task 3, chunk loading (not started). Start by separating scenery creation in `land.ts` / `biomes.ts` into
   per-cell builders, keeping colliders, map capture and enemy spawns global.
3. Precision-safe noise in `gorge.ts`, `biomes.ts` (lava); wyrm check in `tests/island.mjs`; RENDERINGS NV rows.
## Done
- Waterfall fix; identical resolution/AA/shadows/characters on all presets; unused files and 2 packages removed.
- Release smoke test (load, New Game, move, fight, map, settings, save, Continue): phone Low/Medium/High and PC
  Low pass with no console errors. PC Medium/High were not run.
- Tools: `tests/qa.mjs` (screenshots, needs Pillow), `tests/chars.mjs`, `tests/bench.mjs`,
  `Q=low node tests/opt-smoke.mjs phone dist`.

---
# Optimisation pass (Stages 1-10)
Resume here: **next step = Stage 6** (update this line after every stage).
Build = `npm run build` -> `dist/index.html`. Per-stage check: `node tests/opt-smoke.mjs pc|phone`.
No GPU on the test machine (SwiftShader): FPS / GPU ms below are NOT phone numbers.

## Stage 1 - baseline and profiling: completed
Build `dist/index.html` (3,656.58 kB, gzip 2,088 kB). features.mjs 14/14 pass. Smoke (PC) pass.
Load to title 26-31 s (software GL, includes shader compile). Phone-profile viewport, High:

| spot | draws | tris | alloc KB/frame (warm) | game CPU ms |
|---|---|---|---|---|
| start | 519 | 828k | 246 | 3.9 |
| forest | 411 | 698k | 223 | 4.5 |
| castle | 244 | 367k | 274 | 3.2 |
| gorge | 317 | 576k | 542 | 5.4 |
| sea | 80 | 117k | 336 | 2.8 |
| lava | 299 | 419k | 256 | 4.1 |

Shadow pass (up to 125 draws) ran every other frame on the phone. Effect cost as share of a software-GL
frame: refraction+reflection 4-15 %, shadows 6-9 %, atmosphere pass (AO, fog, rays, lamps) 1-7 %,
grade 0-4 %, clouds and bloom within noise. Performance display (item 58) already existed (Settings).
Allocation causes found: cloth solver array destructuring, `{...IDLE}` per character per frame,
`Math.hypot`, lamp `sort`, camera ray arrays. Fixed during profiling -> about 130 KB/frame.

## Stage 2 - visible problems: completed
- Window flicker: frame faces sat exactly on the stone reveal (z-fighting). Frames now lap 1.5 cm into the
  opening. Close-ups compared (tests/opt-shot.mjs); flicker itself needs a real GPU to confirm.
- Camera: new src/camblock.ts (dragon, wyrm, kraken, ships, big enemies, boulders, tree crowns).
  tests/opt-camera.mjs: camera inside a body/boulder in 114/192 poses before, 0/192 after.
- Moss/noise: replaced fract(sin()) hash (loses precision on phone GPUs), finest speckle fades with distance.
  Patch layout differs (new noise field), coverage and softness match. No separate moss mesh, so no z-fight.
- Stutter: allocation cut, sail cloth solver rewritten (flat arrays). Smoke pass.
## Stage 3 - culling: completed
- Frustum (three.js per chunk) and distance culling (scatter farDist, shores, ships, wyrm): already working.
- Tried horizon + tiny-object culling (amortised): only 0-11 of 216-450 draws. REVERTED.
- Occlusion: not built (castle spot is already the lightest, ~216 draws). Buried: only the wyrm's eyes.
- Fixed: 8 empty particle systems were drawn every frame.

## Stage 4 - geometry: completed
- Instancing, chunked merging, tree impostors, indexed terrain: already working.
- Added: each ship's 3-6 sails share one draw (cloth solver writes into one buffer); door bands and hall light
  shafts merged; 1.5 m hysteresis on chunk LOD; static scenery normals/colours packed to 16-bit (after all merges).
- Start spot: 394->364 draws (main 378->348); gorge 239->216. Screenshots ship/vista: no visible change.
- Unique geometry is only ~26 MB (chunks share buffers), so BatchedMesh, mesh simplification, terrain sinking LOD
  and more welding: not needed.

## Stage 5 - pixels and effects: completed
- Already working: capped resolution (phone High 1.5x = 1356x610), sky drawn last (no overdraw), alpha-test
  leaves/sails, no transmission materials.
- Added: tone mapping folded into the grade pass (one full-screen pass less); light rays marched at half
  resolution and only near the sun; on phones the water reflection updates on the frames without a shadow
  redraw; "Dynamic resolution" in Settings (off by default, floor 0.7x).
- Sun / ship / vista compared with the Stage 4 build: no visible change.
- Not done: half-res clouds/fog (sky already shades visible pixels only), temporal reprojection (ghosting),
  lower shader precision (cannot be checked for artifacts without a phone GPU).

---
# Earlier rounds
# Aetherfall - progress (round 4)
[x] verified this round · [c] code exists, not verified · [ ] not done

## Stage 1
- [x] backup (.backup/input.zip), baseline build, git · [x] existing features.mjs 14/14 before and after
- [x] draw calls / triangles / memory / load before · [ ] FPS (no graphics card here) · [x] audit (tables here and RENDERINGS.md)
## Stage 2 (requirement: status, result)
- [x] fullscreen, Return to fullscreen: kept, pass (pc+phone) · [c] Home Screen install steps: kept
- [x] Tap to start, menu entries: kept, pass · [c] loading bar, drone-shot menu: kept
- [x] Edit HUD mouse+touch, no sliders: kept, pass · [x] settings tabs/options: kept (+Reduce flashes), pass
- [c] rebinding, joystick, camera drag, multi-touch, action sounds, Battery Saver behaviour
- [x] warrior proportions and clothing: reviewed, kept; rainbow skin fixed
- [x] sword/shield hands: seen · [x] 3-hit combo, one hit per swing: pass · [c] death/respawn/stamina (death pose sinking fixed)
- [x] stairs and rooms (Highcrest, Cloudfall), stair shade: pass; other three castles share the code, not walked
- [x] dragon attacks in the open, not under cover: pass · [c] breath blocked by obstacles · [c] GLB dragon
- [c] island/beach/current (sailing current pass), biomes, footprints, 15-min day · [x] night window glow, snow
- [x] boats, cannon, harpoon, kraken kill, kraken breaks ship: pass · [c] autopilot ships
- [x] release build has no test hooks · [ ] security.mjs / tamper.mjs not run
## Stage 3 - Cloudfall Keep: added
- [x] collision, stairs to roof, auto door, night panes, pad landing, walk to door, shelter rule
- [x] minimap mark (code) and distance LOD (code, not visually verified); isle widened 7 -> 13, pool moved to the lip
## Stage 4 - lava river: extended
- [x] to the coast with sea fall, never climbs, damage along its length, 3 bridges, flow motion
- [c] sparks, shimmer, steam, hiss (sizzle sound), black rock, minimap
## Stage 5
- [x] no underlines, animated light on all buttons · [c] focus/disabled look, reduced motion
## Stage 6
- [x] skinned skeletons for heroes and humanoid enemies (13 bones) · [x] swept hits, walls block, combo buffering
- [c] stride matched to speed, hitstop 40-120 ms, impact frame, reduce flashes (trails, shake, knockback, sparks kept)
## Stage 7
- [x] map made once at loading; spike gone · [x] draw calls under 700 at all measured spots
- [x] impostors merged, water passes culled, characters skinned · [ ] web workers, texture/mesh compression
## Stage 8
- [ ] NOT DONE: player-role playtests without teleporting · [ ] improvement rounds
- Scripted checks only (tests/round4.mjs, stage2ui.mjs), which teleport to set up each case.

## Next ("continue")
1. Stage 8 role playtests with real controls. 2. NV rows in RENDERINGS.md (tests/renders.mjs, ~1.5 min per view).
3. Foil on seal gems. 4. Shorter load (map step is ~15 s of 22 s in software). 5. security/tamper suites.

---
# Earlier notes (not proof)
# Earlier notes (not proof)
# Aetherfall - progress (round 3)
Backup: .backup/original-drive.zip + git commit "baseline: Drive ZIP". Both GLB models present (assets/wyrm.json, assets/citadel.json).
Legend: [x] verified by a run or a rendered frame · [c] written, compiles, NOT verified · [ ] not done

## 1 Audit
- [x] Project opened from the Drive link, builds, type-checks
- [ ] Baseline FPS / memory / load time
## 2 Screen, UI, controls
- [c] Fullscreen only, Return to fullscreen, install steps, loading bar, Tap to start, menu (from earlier version)
- [x] Drone-shot menu: night castles, Storm Dragon, kraken attacking a ship (menu0-2 frames; break-up not seen)
- [c] Edit HUD drag/resize/hide (no sliders), settings tabs, FPS options, Battery Saver, PC/phone controls, sounds
## 3 Characters and combat
- [c] Aether Knight default, shared size/collision, sword/shield hands, 3-hit combo, death, respawn, stamina
- [c] Cloth cape, foot IK
- [ ] Warriors' realistic proportions and fitted clothing: not reviewed or changed
## 4 World
- [c] Island, beach, current, biomes, snowmen, footprints, lava bridges, 15-min day, doors, minimap (earlier version)
- [x] River gorge with rope bridge (rendered; bot crossed the bridge and walked in and out)
- [x] Night window glow (menu0 frame)
- [ ] Stair colour shade and every stair/room: not checked
## 5 Dragons, ships, krakens
- [c] No dragon attacks under cover or inside castle walls (shelter check tested; attacks themselves not)
- [x] Board, sail, steer, current limit, cannon, harpoon, leave helm; kraken killable; kraken breaks a ship (features.mjs)
- [c] 5 large + 5 small autopilot ships, 3 beached boats
## 6 Renderings
- [c] All 49 present; see RENDERINGS.md for which have been seen working
## 7 Optimise
- [c] High on phones, hidden = stopped, 60->30 FPS step, validated saves, test hooks only in test builds
- [ ] New draw-call cost not optimised
## 8 Beta
- [ ] Bot players, visual review of all 49, improvement rounds

## Decisions
- River gorge runs east of Mirrormere to the sea; nothing else moved.
- (Superseded in pass 3) Low keeps the screen effects and reflections.
- Boat controls reuse on-foot buttons: move = sail/steer, Attack = cannon, Blast = harpoon, Use = leave helm.

## Next ("continue")
1. Verify every "code" row in RENDERINGS.md (one browser per view: `N=<view> Q=medium node tests/r3.mjs g`).
2. Measure FPS/draw calls/memory/load before and after; reduce draw calls and the map-capture memory spike.
3. Warrior proportions and clothing, stairs and rooms, HUD editor gestures, older test suites.
4. Stage 8 bot players, BUGS.md loop, up to 3 improvement rounds.

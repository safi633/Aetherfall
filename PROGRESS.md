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
- Screen-space effects and planar reflection are off on the Low preset only.
- Boat controls reuse on-foot buttons: move = sail/steer, Attack = cannon, Blast = harpoon, Use = leave helm.

## Next ("continue")
1. Verify every "code" row in RENDERINGS.md (one browser per view: `N=<view> Q=medium node tests/r3.mjs g`).
2. Measure FPS/draw calls/memory/load before and after; reduce draw calls and the map-capture memory spike.
3. Warrior proportions and clothing, stairs and rooms, HUD editor gestures, older test suites.
4. Stage 8 bot players, BUGS.md loop, up to 3 improvement rounds.

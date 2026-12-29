# Current pass: chunks, cleanup, campfires, boats
| # | Task | Status |
|---|---|---|
| 1 | Chunk loading and unloading | DONE (software tests; phone FPS unconfirmed) |
| 2 | Cleanup of unused files, assets, code, packages | DONE |
| 3 | One shared fire system for all campfires | DONE (software tests; phone cost unconfirmed) |
| 4 | Boats: autopilot beach stops, every boat drivable, saved state | DONE (software tests; feel on a phone unconfirmed) |

## Checked at the start (docs against code)
- Enemy setup intact: 5 castle Sentinels (`GUARD_HOME`) + 14 minions (`minionHomes`) in `src/game.ts`.
- Docs say "three, beached" player boats and ten autopilot ships: matches `FLEET` in `src/ships.ts`.
- Chunk loading "not started": confirmed. All scenery was built and kept at load.
- Baseline (software renderer, 640x290, High): load 27.9 s, 51-261 draw calls, 77k-616k triangles,
  GPU buffers 34.9-38.6 MB, textures 65-81, JS heap 97-99 MB. FPS: not measurable without a GPU.

## Task 1 results
- Fixed: every terrain tile kept its own copy of normals and colours (about 18 MB of GPU buffers).
- GPU buffers at title 34.9 -> 14.9-16.0 MB; JS heap 97 -> 78 MB.
- 3 long round trips: GPU buffers 20.87 / 20.87 / 21.18 MB, heap 80.6 / 80.9 / 81.1 MB, loads = unloads.
- Screenshots at sea, north and Crossroads match the old build. Smoke test Low/Medium/High (phone profile): pass.
- Limit: castles, citadel, isles and terrain stay loaded on purpose. From the middle of the map everything is
  within 200 m, so unloading mainly happens near coasts and at sea.

## Task 2: what was removed, and why
| Removed | Size | Why it was unused |
|---|---|---|
| 6 PNGs in `shots/` | 4.4 MB | output of `tests/island.mjs`; git-ignored; nothing reads them |
| 24 PNG/JPG in `shots/opt/` | 6.3 MB | output of `tests/opt-shot.mjs` / `opt-smoke.mjs`; git-ignored; nothing reads them |
| `Biomes`, `Drake` exported types | 2 lines | never imported |
| `Scatter.matrixTmp()` and `tmpM` | 4 lines | never called |
| `Music.y` | 2 lines | written, never read (the one TypeScript error) |

Kept: all npm packages (each is imported or used by the build or type check), `shots/opt/*.json` (baseline numbers),
`proof/` (cited by FINAL_REPORT.md), all tests. `tests/bots.mjs` and `tests/update.mjs` are documented as expecting an
old layout; not re-run, so not deleted. The removed pictures are still in your original zip.

## Task 3 results
- 10 campfires (8 from `land.ts`, 2 from `biomes.ts`), previously static or stretching cones.
- Fixed: the 2 snow campfires registered their light twice, taking 2 of the 3 shared lights.
- Cost at the Crossroads fire (software renderer, High): fires on 4.57-4.89 s/frame, off 4.62-4.97 s/frame;
  no difference above the noise. About 12 extra draw calls at most. Phone GPU cost unconfirmed.

## Boats: 13 found, problems before the change
10 autopilot (5 large, 5 small) and 3 small player boats (`FLEET` in `src/ships.ts`).
1. Autopilot ships circle for ever and never visit a beach.
2. Only the 3 small "beached" boats can be boarded; the 10 autopilot ships cannot.
3. The 3 player boats start 2.5 m inland, their hulls in the sand.
4. Only one point (bow or stern) is tested against land, and turning is not tested at all: sides slide onto land.
5. No ship-to-ship collision: a driven boat sails through other ships.
6. Leaving puts you 2.2 m from the centre, which is inside a large hull.
7. Boats are not saved: Continue puts them all back.
8. A ship moved off its route would jump straight back to its old place on the circle.
9. Boarding is measured from the centre (6.5 m), unreachable from the bow or stern of a large ship.

All nine fixed. Also fixed: fast travel while at a helm pulled you back to the boat.

## Task 4 results (`tests/boats.mjs`, `tests/boat-ui.mjs`)
- 23 simulated minutes: 3-7 beach visits per autopilot ship, hulls never closer than 1.0 m, never touched land,
  longest unplanned stop 45 s.
- 13/13 board, sail, steer, cannot be driven ashore; every boat still afloat could back off and be left.
  A kraken wrecked one boat during the run (normal game behaviour).
- Continue restores all boats and the helm. Phone joystick/Use and PC keys tested with real input events.

## Open
- A parked player boat on a ship's route makes that ship sail round it, or skip that beach visit.
- A ship can pause up to about 45 s while another finishes its beach visit.
- Helm handling and camera distance need a feel check on a real phone.

---
# Bugs / open items (round 4)
## Fixed and re-checked
- Entering play spiked memory by ~900 MB (map render). Map is now made once at loading without grass.
- Holographic foil painted skin and armour rainbow.
- Castle interiors burnt out to white.
- Death pose sank the body into the ground.
- Feet slid while walking and running (stride now follows speed).
- Lake/isle wide view took ~1,130 draw calls; now 684.
## Open
- Load to title rose from ~7 s to ~23 s (software rendering): it now includes the map and shader compile.
- Foil on the seal gems is not visible through their glow.
- Cloudfall Keep: the gap between a front pillar and the wall is too narrow to pass (go behind the pillar).
- Older suites (bots.mjs, update.mjs) expect an old layout; not run.

---
# Earlier rounds
# Bugs / open items

## Fixed this round
- Unlit materials failed to compile after the new surface patch (`objectNormal`). Fixed, frame re-rendered with no errors.
- Gorge walls showed smeared grass: added grass-to-rock splatting (not re-rendered yet).
- Beach palms looked like bare poles at distance: fronds widened (not re-rendered yet).
- Menu kraken shot: ship sank before it could be seen.
- Starting a new game while at a helm would have kept the player on the boat.

- One-off minimap capture ran out of memory after the impostor change (would have affected phones). Fixed.
- Power Blast flew over the new boulders; boulders enlarged, check passes.

## Open
- Minimap capture still causes a short memory spike when the HUD first appears.
- Older suites (`tests/bots.mjs`, `tests/update.mjs`) expect the pre-round-2 isles and teleport ring; not run.
- FPS, memory and load-time comparison not measured. New passes raise draw calls (about 1,400 in a wide view,
  against 527 recorded for the earlier version), so phone frame rate is the main risk.
- Headless rendering needs one browser per view on this 2 GB machine.

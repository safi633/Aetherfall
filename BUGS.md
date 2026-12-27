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

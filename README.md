# Aetherfall — The Five Seals (v3.0)

## Run
    npm install
    npm run dev          # development
    npm run build        # release build in dist/
    npm run preview      # serve the release build locally
    node serve.mjs       # same, without installing anything (needs dist/)

## Chunk loading and unloading (plan and as built)
In simple words:
- **Chunk size:** the game's own scenery cells. Trees 56 m, rocks 64 m, bushes 56 m, grass 32 m, flowers 48 m,
  logs 40 m, built props 40-64 m (palms and shore plants use their own cells).
- **What goes in a chunk:** trees, rocks, bushes, grass, flowers, logs, shore plants and small built props.
- **Load distance:** 200 m from the camera, measured from a point up to 24 m *ahead* of where you or your boat
  are moving. **Unload distance:** 230 m. The 30 m gap stops a chunk from reloading again and again.
  Trees and rocks are only drawn within about 160 m (High), so they are loaded well before they can be seen.
- **Spread over frames:** at most 6 chunks load and 12 unload per frame, nearest first. After fast travel,
  respawn or Continue (a jump of 25 m or more) everything in range loads at once.
- **What "unload" frees:** the chunk's graphics-card buffers, and the draw buffers shrink to fit what is left.
  The small placement lists stay in normal memory, so reloading is instant and needs no rebuilding.
- **Always loaded:** terrain, sea, lakes, lava, gorge, castles, the citadel, floating islands, the waterfall,
  lights and glows, boats, enemies, bosses, the player, and all collision, save and map data.
- Code: `src/stream.ts`. Tunables at the top of that file. Check: `node tests/probe.mjs dist-test trips`.

## Campfires
All ten campfires share one system (`src/fire.ts`): shader flames, embers and smoke, plus a flickering warm light
from the three shared lamps. Full detail within 32 m, flames only to 110 m, then nothing is drawn (Low: 0.75x of
those distances and fewer particles). Braziers and torches are unchanged.

## Biome music
This replaces the earlier "action sounds only, no music" rule. All action sounds are unchanged.

| File | Where it plays |
|---|---|
| `public/audio/snow.mp3` ("Sia - Snowman", trimmed from 1.50 s to 159.0 s, not re-encoded) | snow biome |
| `public/audio/world.mp3` ("Golden Brown x Love Story", unchanged) | all other biomes and the menu |

- Volume = chosen volume (default 50%) x smoothstep(e / (e + c)): `e` = metres to the biome edge (border or
  coast), `c` = metres to the biome's castle. Full at the castle, silent at the edge and on the open sea.
- Tracks change 3 m past a border, with a smooth ramp. Each keeps its own position.
- Music dips to 60% of its level during loud combat. It pauses while the app is hidden.
- Tuning (hysteresis, ramps, ducking, loop overlap, centres): top of `src/music.ts`.
- **Music needs a web server.** Opened as a file (double-clicked `index.html`), the game runs without music.
- The game redirects plain `http` to `https` except on `localhost`, so host it over HTTPS for other devices.
- Tests: `npx vite build --mode test --outDir dist-test`, then `node tests/music-walk.mjs`,
  `node tests/music-ui.mjs pc`, `node tests/music-ui.mjs phone`, `node tests/music-perf.mjs`.
- The two songs are commercial music or built from it. Publishing the game needs a licence for them.

## Round 4
New: Cloudfall Keep on the waterfall isle; lava river to the sea; skinned characters; "Reduce flashes".
New files: `src/skin.ts`, `src/render/passcull.ts`, `tests/{round4,stage2ui,measure,renders,view,sheet-heroes}.mjs`, `tests/watch.sh`.
Checks: `npx vite build --mode test --outDir dist-test`, then `bash tests/watch.sh node tests/round4.mjs`
(also `features.mjs`, `stage2ui.mjs pc|phone`, `renders.mjs <view>`, `measure.mjs <label> x <spot>`). One at a time.

## Deploy
1. `npm run build`
2. Optional hardening: `node scripts/harden.mjs` (replaces `script-src 'unsafe-inline'` with script hashes).
3. Upload **everything** in `dist/` to an HTTPS static host (needed for Home Screen install). `_headers`
   is read by Netlify and Cloudflare Pages; on other hosts set the same headers in the server config.

## Test
    npx playwright install --with-deps chromium
    bash tests/all.sh                  # every suite, one at a time
    node tests/visual.mjs a|b          # screenshot sheets
    node tests/closeups.mjs            # dragon, swim, lava, snow, sword
    node tests/turnaround.mjs          # hero front / side / back
    node tests/compare.mjs <old index.html> <new dist-test/index.html>
Test hooks exist only in `vite build --mode test --outDir dist-test`; the release build has none.

## Controls
**PC** (rebindable except Esc and Alt): WASD move · mouse look · Space jump / swim up / surface · left click attack
(3-hit combo) · right click block · Shift sprint / fast swim · E interact · Q Power Blast · F trample leap ·
R dash · C dive · M map · Esc or P pause · hold Alt for the cursor.

**Phone** (landscape): left half joystick, right half camera. Attack, Jump/Rise, Blast, Sprint, Use, Block/Dive,
Leap, Dash, Map, Pause. Layout editable in Settings → HUD.

**Boats** (all 13 can be sailed). Stand or swim beside a hull. PC: E board/leave · W/S sail · A/D steer ·
left click = cannon · Q = harpoon. Phone: Use button to board/leave · joystick sails and steers · Attack = cannon ·
Blast = harpoon.
- You step off onto dry ground if it is within reach, else into the water beside the hull. More than 50 m from
  shore you cannot leave (the current would sweep you away).
- Ten ships are on autopilot: they circle the island, pull in at two beaches per lap, wait 8 s, turn and carry on.
  An autopilot ship you leave sails back to its route. The three small player boats stay where you leave them
  (they start moored just off the beach).
- Boats are saved: position, damage, state, and whether you were at a helm.
- Code: `src/shipnav.ts` (navigation), `src/ships.ts`. Checks: `node tests/boats.mjs dist-test`,
  `node tests/boat-ui.mjs dist-test shots/boat`.
**Gorge and rope bridge:** east of Mirrormere.

**Settings:** quality Low / Medium / High, frame rate, camera shake, blood effects, minimap rotation, sound.

## What is where
| Area | Where to find it |
|---|---|
| Storm Dragon lair | far south of the Crossroads (map marker). It circles until you come close |
| Frozen lake, igloos | far west, in the snow |
| Lava river, bridges, stepping stones | north of the east side, below Infernum |
| Day length and other tunables | `src/config.ts` |

## Items per biome
| Biome | Terrain and plants | Props and landmarks | Weather | Enemy / hazard |
|---|---|---|---|---|
| Verdant Reach | grass, oaks, birches, flower meadows | three lit cottages, ruined columns, broken amphitheatre | passing showers, drifting pollen | Shade Soldier; brambles slow and scratch |
| Frostveil Peaks | snow that builds up, snowy pines | snowmen, igloos, ice crystals, icicles, frozen lake, campfires | wind-blown snow, footprints | Frost Wraith; slippery ice, freezing water |
| Ashen Wastes | dark ash, charred trees | obsidian, vents, bone piles, braziers, chains, ruined dark gate | ash fall, rising embers | Cinder Revenant; lava river and pools |
| Elysian Gardens | teal grass, blossom trees | flower arches, moon fountain, winged statues | falling petals | Thorn Warden; sleep blooms drain stamina |

The game has no desert biome, so none was added.

## Changes in 3.0
New: `config.ts`, `env.ts` (day/night, snow and moonlight shading), `biomes.ts`, `heroes.ts`, `drake.ts`,
`gore.ts`, `mapcapture.ts`, `ui/Selector.tsx`, `scripts/harden.mjs`, `public/_headers`, and the tests
`update / security / soak / compare / visual / closeups / turnaround / smoke / all`.
Changed: `game.ts`, `anim.ts`, `world.ts`, `land.ts`, `castle.ts`, `models.ts` (old dragon removed), `sky.ts`,
`water.ts`, `audio.ts`, `settings.ts`, `App.tsx`, `main.tsx`, `index.css`, `index.html`, `ui/Hud.tsx`,
`ui/Menus.tsx`, `ui/MapView.tsx`, existing tests, `package.json` (vite 7.3.8, playwright 1.55.1, exact versions).

## Assumptions
- The pyramid mountains were replaced by sea and clifftops; the playable square and castle heights are unchanged.
- Doors and the portcullis are fully automatic, so their "Open/Close" prompt is gone.
- The dragon replaces the old ambient one. It is an optional boss and stays dead once killed (saved).
- The original knight is still selectable as a third hero. It has no shield model, as before.
- One lava river plus pools; "crossings on every river" means two bridges and one set of stepping stones.
- Night is deliberately brighter than realistic so it stays playable.

## Known limits
- **Not tested on real hardware.** All runs used headless Chromium with software rendering (no GPU), so the
  60 FPS / 30 FPS targets are unverified. Sounds were triggered but not heard.
- Characters and dragon are procedural (built in code), a low-poly interpretation of the references rather
  than sculpted copies. Arm tattoos and armour engraving are simplified to raised lines.
- Cape and skirt follow the legs with simple rules, not cloth physics; some poses may clip slightly.
- All quality presets use the same characters and render resolution; there is no distance-based hero or dragon LOD.
- No new fireplaces; fire light comes from torches, campfires, braziers and lit windows.
- Assets are generated in code, so there is no texture or model compression step, and no asset streaming
  (scenery is chunked and distance-culled).
- The default build keeps `'unsafe-inline'` scripts because it is one HTML file; run `scripts/harden.mjs`.
- A browser game's code and save data can be read and changed by players. Saves are validated so that edits
  cannot crash the game or run code, but cheating cannot be prevented.

## Check on your own phone
1. Frame rate in the snow, at night, and during the dragon fight (the pause menu shows FPS).
2. Rotate, fullscreen, "Return to fullscreen", and Home Screen install on iPhone.
3. Move, look and attack at the same time; the buttons stay clear of the notch and home bar.
4. Sound: doors, sword hits, roar, fire, thunder, lava.
5. Sword and shield in idle, run, block and swim for both new heroes.
6. Twenty minutes of play: heat, battery, stutters.

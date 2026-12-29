# Aetherfall - final report (this pass)

Test machine: 2 cores, about 2 GB RAM, **no GPU** (headless Chromium, SwiftShader). Nothing here proves phone FPS.

## Read this first
**Low and Medium now cost much more GPU time than before.** To keep characters identical on every setting, all
three presets use the same render resolution, anti-aliasing, shadow map, colour grade, fog/AO pass and character
detail. Low used to draw 669x309 on a phone-sized screen; it now draws 1338x618, the same as High. If Low does not
hold your frame rate, that is the reason. Dynamic resolution or Battery Saver (both off by default) help, but they
soften characters too.

## Status of the tasks
| Task | Status |
|---|---|
| 0 Find unfinished work | Done (list below); not every item could be completed |
| 1 Waterfall | Fixed, checked in screenshots on Low/Medium/High, day and night. Not tested on a phone |
| 2 Low / Medium graphics | Done, with the cost above |
| 3 Chunk loading | **Not done** |
| 4 Lossless optimisation | Very little gained |
| 5 Junk cleanup | Done for what was confirmed unused |

## Task 1 - waterfall
- Seen before the fix (software renderer): thin, washed into the haze by day, almost invisible from far, weak splash.
- **Likely** cause of "not showing" on the phone: its noise used `fract(sin())` with an input that grows with play
  time, which loses precision on phone GPUs and can leave every pixel transparent. Not reproduced (no phone GPU).
- Changes (`src/waterfall.ts`): sine-free looping noise, continuous core sheet, ribbons widen with distance, half
  fog on the water, dim blue moonlit colour at night, stronger spray plus a mist cloud at the landing.
- Proof: `proof/qa/after-low-medium-high.jpg` (day/night, near/far on each preset), `proof/qa/waterfall-high.jpg`
  (also lip and base). By day against a white horizon it is visible but pale.
- Flow in motion was not captured as frames; please watch it on the phone.

## Task 2 - quality presets
Cause of the difference: Low rendered at 0.75x, had no shadows, grade, bloom, fog pass, reflections or normal maps,
built the hero at 0.4 detail, swapped enemies to a static mesh at 18 m and hid them past 40 m (Medium 55 m, High 80 m).
Medium on phones had no anti-aliasing.

| | Low | Medium | High |
|---|---|---|---|
| Resolution, AA, shadows, grade, normal maps, characters | same | same | same |
| Grass density / scenery distance | 0.65 / 0.8 | 0.85 / 0.95 | 1 / 1.1 |
| Water reflection update | every 4th frame | as High | normal |
| Refraction scale | 0.4 | 0.48 | 0.55 |
| Fog steps / bloom buffer (phone) | 5 / 0.4 | 8 / 0.55 | 8 / 0.65 |
| Clouds | layered, 4 octaves | raymarched, 4 | raymarched, 5 |

Screenshots: `proof/qa/before-low-medium-high.jpg`, `proof/qa/after-low-medium-high.jpg`. (In the "before" sheet the
waterfall's day/night brightness is wrong because of a fault in my screenshot script, fixed before the "after" sheet.)
Characters: `proof/qa/characters-frozen-pose.jpg` renders one frozen pose on all three (whole-frame mean difference
from High: Low 0.12, Medium 0.03, out of 255). `proof/qa/characters-low-medium-high.jpg` has hero close-ups; its
enemy row was captured at different moments, so the pose differs there. Bosses and creatures were not captured
separately; no quality-dependent code for them was found.

## Task 0 - unfinished items found in the docs
| Item | Status | Proof |
|---|---|---|
| Final report | Done | this file |
| `tests/_t.mjs`, `tests/_t2.mjs` | **Do not exist** in the zip; nothing to check | file listing |
| Camera clipping | Verified | `opt-camera.mjs`: 0 of 192 poses inside a body or boulder |
| Island tests | 8 checks pass, wyrm check fails | same numbers on the untouched build, so it predates this pass; cause not found |
| "No page errors" / tamper failures | Test noise (file:// audio, headless GL warning) | filtered in `tests/lib.mjs`; tamper passes |
| security / tamper suites never run | Run, pass | |
| features suite | Lines shown all pass | |
| Per-frame allocation | Simulation step: about 0-2 KB | `tests/bench.mjs`; rendering allocation not re-measured |
| Memory leak | None seen over 16 frames | `memframes.mjs` |
| Window flicker | Fix is in the code; **unverified** (needs a real GPU) | `castle.ts` |
| Moss | Fix is in the code; **unverified** on a phone | |
| Same `sin` noise elsewhere (gorge river, lava, grain, stars) | **Open risk**, not changed | `gorge.ts`, `biomes.ts`, `env.ts`, `sky.ts` |
| Optimisation "Stage 6" onwards | **Not done** (the docs do not say what it contains) | |
| Role playtests without teleporting, improvement rounds | **Not done** | |
| NV rows in RENDERINGS.md | **Not checked** | |
| Foil on seal gems; narrow gap at Cloudfall pillar; long load | **Not done** | |
| `bots.mjs`, `update.mjs` expect an old layout | **Not updated** | |

## Task 3 - chunk loading: not done
The world, collisions, map image and enemy placement are all generated together at start-up. Streaming them is a
large change that I could not build and test safely in the time. Existing behaviour is unchanged: scenery is split
into chunks that are culled by view and distance, but stays in memory.

## Numbers (before -> after)
| Preset / spot | Frame ms before -> after (software) | Draws | Triangles |
|---|---|---|---|
| Low start | 1688 -> 4641 | 255 -> 272 | 385k -> 484k |
| Low vista | 1658 -> 4799 | 219 -> 232 | 380k -> 422k |
| Low waterfall | 2039 -> 5971 | 461 -> 486 | 617k -> 751k |
| Medium start | 2584 -> 4781 | 362 -> 363 | 709k -> 761k |
| Medium vista | 2274 -> 5044 | 329 -> 330 | 663k -> 697k |
| Medium waterfall | 3336 -> 6599 | 561 -> 573 | 1025k -> 1152k |
| High start | 5093 -> 5184 | 360 -> 360 | 846k -> 846k |
| High vista | 4805 -> 4762 | 330 -> 329 | 721k -> 721k |
| High waterfall | 6845 -> 7503 | 570 -> 574 | 1263k -> 1265k |

Draws and triangles are for the last pass counted by the renderer. Frame times are software rendering with few
samples: compare them with each other only. **FPS on a real device: not measured.**

- Drawing size (phone viewport 892x412): Low 669x309 -> 1338x618; Medium 1070x494 -> 1338x618; High unchanged.
- Simulation CPU: 0.5-1.0 ms per step, before and after (within noise). JS heap: 100-107 MB before, 101 MB after.
- GPU resources after visiting all presets: geometries 390 -> 407, textures 81 -> 80, shader programs 125 -> 94.
- `dist/index.html`: 3,667.05 kB (gzip 2,093.34) -> 3,668.23 kB (gzip 2,093.71). No real size change.
- Load to title: 26-31 s in software before (earlier record) and 26-31 s after (release smoke test).

## Task 5 - removed
| Item | Size | Reason |
|---|---|---|
| `dist-test/` | 11 MB | old test build |
| `test-shots/` | 1.1 MB | old test output, git-ignored |
| `src/assets/sky.jpg`, `helm.jpg` | 641 KB | imported nowhere |
| `src/utils/cn.ts`, packages `clsx`, `tailwind-merge` | <1 KB + packages | never imported |
| blob-shadow code | small | replaced by real shadows |

Kept because unsure or useful: `shots/` (old screenshots, about 10 MB, cited as proof), older test scripts.
Unused private field `y` in `music.ts` left in place. PNG icons recompressed losslessly (pixel-identical, 385 bytes saved).

## Please test on your phone
1. Waterfall by day and at night, from the lake and from far away, on all three settings; leave the game running
   15 minutes and look again.
2. FPS (Settings, performance display) on each setting: start area, lake, a fight, the dragon.
3. Characters side by side between settings.
4. Flicker on castle windows, moss on walls, lava and the gorge river after long play.
5. Heat and battery over 20 minutes.

## Download
`aetherfall-improved.zip` (source, docs, tests, proof; no node_modules or builds). On the hosted build it is at
`/aetherfall-improved.zip`; in the project it is `public/aetherfall-improved.zip`.

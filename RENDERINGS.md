# The 49 renderings (round 4)
Status: kept = left as it was · fixed = repaired or changed this round · added = new this round (none: all 49 already had code).
Result: pass / fail / NV (not verified). Frames: `shots/r/` unless shown; software rendering, High, 360x202 to 480x270.

|#|Technique|Status|Result|Proof / note|
|-|-|-|-|-|
|1|PBR materials|kept|pass|closeup, start|
|2|Normal maps|kept|NV|moving-light check not done|
|3|Roughness maps|fixed (skin was treated as metal)|NV|wet sand not framed|
|4|Procedural wood|kept|pass|gorge|
|5|Procedural noise|kept|pass|start, sea|
|6|Texture splatting|kept|pass|gorge, snow (moss)|
|7|Noise displacement|kept|pass|gorge; walk test|
|8|Ridged multifractal|kept|NV|only the earlier shots/rocks.jpg|
|9|Edge wear|kept|pass bridge, NV ships|gorge|
|10|Alpha-cut foliage|kept|pass leaves, NV torn sails|wind|
|11|Snow accumulation|kept|pass|snow|
|12|Holographic foil|fixed (it coloured skin and armour; now shield emblems and items)|fail on seal gems (glow hides it); NV angle shift on shields|gem, heroes-a (before fix)|
|13|Environment mapping|kept|NV||
|14|Soft shadows|kept|pass|start, wreck|
|15|Ambient occlusion|kept|NV|no on/off comparison|
|16|Global illumination|fixed (indoor boost lowered)|pass rooms, NV water bounce|indoor|
|17|Subsurface scattering|kept|NV||
|18|Fresnel rim|kept|NV||
|19|Clustered lamps|fixed (stacked light capped)|pass look, NV FPS cost|shots/castle0-night.jpg|
|20|Bloom|kept|pass|shots/keep-night.jpg, lavaflow|
|21|ACES tone mapping|fixed (interiors burnt white)|pass|indoor|
|22|Colour grading|kept|pass|dusk vs far vs snow|
|23|Raymarched clouds|kept|pass (change between frames), NV seams|sea|
|24|Light rays|kept|NV||
|25|Volumetric fog|fixed (indoor)|pass lava haze, NV dungeons|lavaflow, dusk|
|26|Height fog|kept|pass|far|
|27|Aerial perspective|kept|pass|far|
|28|Gerstner waves|kept|pass|sea (sequence)|
|29|Foam|kept|pass|sea|
|30|Depth absorption|kept|pass|frost, sea|
|31|Refraction|fixed (pass now draws only water-side objects)|NV bending|frost shows bed|
|32|Caustics|kept|NV||
|33|Planar reflection|fixed (tiny objects skipped)|NV|compare on a real device|
|34|Flow maps|kept; extended to lava river|pass lava, NV gorge river and waterfall|lavaflow (sequence)|
|35|Waterfall turbulence|kept|NV motion|shots/keep-night.jpg still|
|36|Buoyancy|kept|pass|features.mjs, cloth|
|37|Cloth|kept|pass sails and cape stills, NV clipping in all poses|cloth, heroes-a|
|38|Inverse kinematics|kept|NV|slope frame inconclusive|
|39|Voronoi fracture|kept|pass|wreck; features.mjs 16 pieces|
|40|Fractal lightning|kept|NV|dragon reached the lightning state; frame not captured|
|41|Fractal trees|kept|pass|wind, start|
|42|Poisson disk|kept|pass|start|
|43|Procedural modelling|kept|pass|start, gorge|
|44|DLA frost|kept|pass|frost|
|45|Instanced foliage|kept|pass|start|
|46|GPU particles|kept; lava embers, smoke, steam added to the existing system|pass|lavaflow, snow|
|47|Wind animation|kept|pass|wind (sequence)|
|48|Tree impostors|fixed (one draw per tree type)|pass stills, NV popping in motion|far|
|49|Foliage normal bending|kept|pass|wind, start|

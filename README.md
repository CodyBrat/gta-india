# SOBO: Open City

An original open-world driving game set in South Mumbai, running in the browser. Streets, coastline and building footprints are real, compiled from OpenStreetMap. The story, characters and signs are made for this game; the sounds are free real-world recordings (see Credits).

    npm install
    npm run assets   # only if public/assets is missing (sky and surface textures)
    npm run dev      # play while editing
    npm run build    # static site in dist/

## Controls
WASD drive or walk, mouse look, Space handbrake (in a car) or jump, vault a car and wall-run (on foot), F or click to punch, Q roll, E enter or exit, Shift sprint, H horn, T change sky, C camera, X cruise (follows the orange line until you touch a driving key), M map, R tow, Esc pause. Gamepads work too.

## How it is put together
| File | Job |
|---|---|
| `tools/build-map.mjs` | Turns `data/raw/osm.json` into `public/map/`: merged roads, kerbs, buildings, lanes, signals, road graph |
| `src/gfx.js` | Renderer, HDRI skies, cascaded shadows, post effects, shared material system, quality presets |
| `src/fx.js` | Distance-softened shadows, planar reflections, volumetric light |
| `src/anim.js`, `actor.js`, `ragdoll.js` | Procedural animation (foot lock, stride warp, inertialization, hand IK), on-foot moves, active ragdolls |
| `tools/pack-car.mjs` | Packs a detailed car model into `public/assets/cars/gt.glb` for the V key. The game runs without it |
| `tools/pack.mjs` | Shrinks characters and map data. Run it after `npm run map` |
| `src/city.js` | Streets, facades with window depth and lit rooms, sea |
| `src/landmarks.js` | Gateway, Taj, CSMT, Rajabai Tower and other historic silhouettes |
| `src/props.js`, `vehicles.js`, `people.js` | Instanced trees, lamps, cars and GPU-skinned crowds |
| `src/world.js`, `car.js`, `traffic.js`, `missions.js` | Collision and routing, driving, traffic and police, fares |

Add `?seed=7` (any number) to the address to redress the same real streets with different shops, rooftop clutter and parked cars.

Refresh the map with `tools/osm.overpassql` (Overpass API), then `npm run map` and `node tools/pack.mjs`.

Developer checks, with the dev server running (http://127.0.0.1:5200): `tools/shots.mjs` (fixed views), `tools/play.mjs` (input and speed), `tools/fare.mjs` (a full fare by keyboard), `tools/moves.mjs` (on-foot moves), `tools/cull.mjs` and `tools/cost.mjs` (what culling saves and each effect costs), `tools/nan.mjs` (hunts for broken pixels and names the material that made them; one is enough to black out half the screen).

## Known limits
- The ground is flat. Flyovers, tunnels and the Coastal Road are left out.
- About one building in ten has a mapped height; the rest are estimated by area and district.
- Landmarks are simplified models, not surveys.

## Credits
Indian men in the crowd: eleven models by [saksham12x](https://sketchfab.com/saksham12x) on Sketchfab, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): [Indian Man Rich](https://sketchfab.com/3d-models/indian-man-rich-ece9d025b39845a1adb8de20e1336948), [Indian Village Man](https://sketchfab.com/3d-models/indian-village-man-character-3d-model-0a30f85bc75c4a4d82fd2984d9d3c5cc), [Indian Village Man (red)](https://sketchfab.com/3d-models/indian-village-man-character-3d-model-13ba5cb8494845b3a7089c37fad8f999), [Indian Village Man (detailed)](https://sketchfab.com/3d-models/indian-village-man-character-3d-model-52975ef108e24ce3a595951dddfbf9e3), [Yellow](https://sketchfab.com/3d-models/indian-village-character-3d-model-yellow-e2463a6a9eab404e834031645392bd91), [Pink](https://sketchfab.com/3d-models/indian-village-character-3d-model-pink-991b8fabfe034288baaf3eda52ad2d2d), [Purple](https://sketchfab.com/3d-models/indian-village-man-character-3d-model-purple-93055a0681364c04a2d59858182bc502), [Blue](https://sketchfab.com/3d-models/indian-village-character-3d-model-blue-d2caab9f96ef48bebc64eb50929aa28a), [Indian Village Man 1](https://sketchfab.com/3d-models/indian-village-man-1-b599035b66714787a57cdeb1507f0107), [Indian Old Village Man](https://sketchfab.com/3d-models/indian-old-village-man-c05dab6cb13244f7b219f2f31489bed8), [Indian Village Old Man Famous](https://sketchfab.com/3d-models/indian-village-old-man-famous-1e5b1ce6cbdd47388eb694d5d2b56f1c). Changed for this game by `tools/pack-npc.mjs`: fitted to the crowd skeleton, simplified to three detail levels, textures re-baked.

Sounds: real recordings, all CC0, packed by `tools/pack-sounds.mjs` (which holds the exact source of each one). From Freesound: Mumbai traffic by seventhsamurai and rohanpp786, taxi engine and starter by lovretta and microman502, V8s by overmedium and myeclecticself, diesel by C-V, tyres by RutgerMuller and monosfera, horns by Mihacappy, BaggoNotes, kyles and Freesound 164625, crashes by magnuswaker, squareal and mickyman5000, doors by djfigs1, rain by xauque and ivolipa, sea by apintofmild, road by DangerLaef, footsteps by gokalp_gonen, siren by Jefflix. From OpenGameArt: punches by Independent.nu, jingles by Kenney. Car radio: Detour, Midnight Cruiser and Freeway Fumes by Zane Little Music, and a tabla tune by obscure music.

Map data © OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright). Skies and textures from [Poly Haven](https://polyhaven.com), CC0. Sports car model by vicent091036 (Sketchfab), via the three.js examples; its licence could not be confirmed, so the file is not in this repository. Character rig and animations by [Quaternius](https://quaternius.com), CC0. Fonts: Baloo 2 and Rozha One, OFL.

# SOBO: Open City

An original open-world driving game set in South Mumbai, running in the browser. Streets, coastline and building footprints are real, compiled from OpenStreetMap. The story, characters, vehicles, signs and sound are made for this game.

    npm install
    npm run assets   # only if public/assets is missing (sky and surface textures)
    npm run dev      # play while editing
    npm run build    # static site in dist/

## Controls
WASD drive or walk, mouse look, Space handbrake (in a car) or jump, vault a car and wall-run (on foot), F or click to punch, Q roll, E enter or exit, Shift sprint, H horn, T change sky, C camera, M map, R tow, Esc pause. Gamepads work too.

## How it is put together
| File | Job |
|---|---|
| `tools/build-map.mjs` | Turns `data/raw/osm.json` into `public/map/`: merged roads, kerbs, buildings, lanes, signals, road graph |
| `src/gfx.js` | Renderer, HDRI skies, cascaded shadows, post effects, shared material system, quality presets |
| `src/fx.js` | Distance-softened shadows, planar reflections, volumetric light |
| `src/anim.js`, `actor.js`, `ragdoll.js` | Procedural animation (foot lock, stride warp, inertialization, hand IK), on-foot moves, active ragdolls |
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
Map data © OpenStreetMap contributors, [ODbL 1.0](https://www.openstreetmap.org/copyright). Skies and textures from [Poly Haven](https://polyhaven.com), CC0. Character rig and animations by [Quaternius](https://quaternius.com), CC0. Fonts: Baloo 2 and Rozha One, OFL.

# SOBO: Open City 🇮🇳

### An open-world driving experience inspired by India, built for the browser.

**SOBO: Open City** is an independent, browser-based open-world driving game set in South Mumbai. The project explores how modern web technologies can be used to create immersive 3D gaming experiences without requiring players to download a massive game or own expensive gaming hardware.

Built using **Three.js, WebGL, JavaScript, and OpenStreetMap data**, SOBO aims to bring the streets, architecture, landmarks, traffic, and atmosphere of an Indian city into an interactive open world.

This is an independently developed, open-source project with the long-term ambition of making ambitious browser-based gaming more accessible to developers and players.

> **Project status:** Active development. Features, gameplay systems, and the world are continuously evolving.

---

## Vision

Most large-scale open-world games are built around cities and environments outside India. SOBO aims to explore a different possibility: what would an immersive, interactive open-world experience inspired by an Indian city look like?

The project focuses on three major ideas:

- **An Indian open world:** Build a recognizable and explorable representation of South Mumbai using real-world geographical data.
- **Browser-first gaming:** Explore the possibilities of delivering immersive 3D gameplay directly through modern web browsers.
- **Open-source development:** Make the engineering, development process, and reusable systems accessible to developers who want to learn, contribute, and experiment.

The long-term vision is to evolve SOBO into a complete open-world experience while creating a foundation that other developers can build upon.

## 🎮 Current Features

The project is under active development. The current implementation includes:

- **Procedural city generation:** Roads, buildings, kerbs, lanes, signals, and road networks generated from OpenStreetMap data.
- **South Mumbai environment:** An evolving 3D representation of the city's streets, coastline, buildings, and landmarks.
- **Landmarks:** Simplified representations of the Gateway of India, Taj Hotel, CSMT, Rajabai Tower, and other recognizable locations.
- **Vehicle systems:** Driving mechanics, vehicle handling, collisions, and camera systems.
- **Traffic simulation:** Vehicle traffic, routing, and police interactions.
- **Character systems:** Procedural animations, movement, hand inverse kinematics, and ragdoll physics.
- **On-foot gameplay:** Player movement, jumping, sprinting, punching, vaulting, and wall-running.
- **Procedural environments:** Instanced vegetation, streetlights, parked vehicles, and crowds.
- **Audio systems:** Environmental sounds, vehicle audio, horns, and other gameplay sound effects.
- **Dynamic environment variations:** Procedural variations in shops, rooftop objects, and parked vehicles using world seeds.
- **Gamepad support:** Controller input alongside keyboard and mouse controls.

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| JavaScript | Core game logic |
| Three.js | 3D rendering and scene management |
| WebGL | Browser-based graphics |
| Vite | Development server and production builds |
| OpenStreetMap | Real-world geographical data |
| Node.js | Development and asset-processing tools |
| glTF / GLB | 3D asset pipelines |
| Python | Supporting asset-generation scripts |

## 🚀 Getting Started

You can run the project locally and explore the current development build.

### Prerequisites

- Node.js and npm
- A modern browser with WebGL support
- Python 3 (for the optional asset-fetching script)

### Installation

Clone the repository:

```bash
git clone https://github.com/CodyBrat/gta-india.git
```

Navigate into the project:

```bash
cd gta-india
```

Install dependencies:

```bash
npm install
```

If the required sky and surface textures are missing from `public/assets`, run:

```bash
npm run assets
```

Start the development server:

```bash
npm run dev
```

Open the local URL printed by Vite in your browser.

### Production Build

Generate an optimized production build:

```bash
npm run build
```

Preview the production build locally:

```bash
npm run preview
```

The generated static site is available in the `dist/` directory.

## 🎮 Controls

| Key | Action |
|---|---|
| WASD | Drive or walk |
| Mouse | Look around |
| Space | Handbrake in a car / Jump on foot |
| F / Mouse Click | Punch |
| Q | Roll |
| E | Enter or exit a vehicle |
| Shift | Sprint |
| H | Horn |
| T | Change sky |
| C | Change camera |
| X | Cruise control |
| M | Open map |
| R | Tow vehicle |
| Esc | Pause |

Additional on-foot movement includes car vaulting and wall-running. Gamepads are also supported.

## 🏗️ Architecture

The project is organized around separate systems for world generation, rendering, animation, vehicles, and gameplay.

| File / Directory | Responsibility |
|---|---|
| `src/gfx.js` | Renderer, HDRI skies, cascaded shadows, post-processing, and quality presets |
| `src/fx.js` | Shadows, planar reflections, and volumetric lighting |
| `src/anim.js` | Procedural animation and animation blending |
| `src/actor.js` | Character movement and animation systems |
| `src/ragdoll.js` | Active ragdoll simulation |
| `src/city.js` | Roads, building facades, interiors, and coastline |
| `src/landmarks.js` | South Mumbai landmark representations |
| `src/props.js` | Environmental objects and instanced assets |
| `src/vehicles.js` | Vehicle-related systems |
| `src/people.js` | NPC and crowd rendering |
| `src/world.js` | World interactions, collisions, and routing |
| `src/car.js` | Vehicle handling and driving |
| `src/traffic.js` | Traffic and police systems |
| `src/missions.js` | Mission and fare-related gameplay |
| `tools/build-map.mjs` | Converts raw OpenStreetMap data into game-ready map assets |
| `tools/pack.mjs` | Optimizes and packages map and character data |
| `tools/pack-car.mjs` | Processes vehicle models |

### Procedural World Generation

The city is built using real-world geographical information sourced from OpenStreetMap.

The map-generation pipeline processes road networks, building footprints, lanes, kerbs, and traffic signals into structures that can be used by the game engine.

To generate the map again after updating the raw OSM data:

```bash
npm run map
node tools/pack.mjs
```

### World Variations

You can generate different environmental variations using a seed parameter:

```text
?seed=7
```

Different seeds produce variations in shops, rooftop objects, and parked vehicles while retaining the underlying geographical layout.

## 🧪 Development Tools

The repository includes additional scripts for testing and inspecting gameplay systems.

| Script | Purpose |
|---|---|
| `tools/shots.mjs` | Capture fixed game views |
| `tools/play.mjs` | Test movement and driving |
| `tools/fare.mjs` | Test a complete fare interaction |
| `tools/moves.mjs` | Test on-foot movement |
| `tools/cull.mjs` | Inspect rendering and culling performance |
| `tools/cost.mjs` | Evaluate rendering effect costs |
| `tools/nan.mjs` | Identify broken rendering pixels and materials |

These scripts are intended to support iterative development and debugging.

## 🗺️ Current Limitations

SOBO is an evolving prototype, not a finished commercial game. Some current limitations include:

- The city ground is predominantly flat; flyovers, tunnels, and the Coastal Road are not yet represented.
- Only a portion of buildings have mapped heights. Other building heights are estimated using area and district information.
- Major landmarks are simplified representations rather than detailed architectural models.
- Performance and visual quality can vary depending on browser capabilities and hardware.

## 🛣️ Future Direction

The long-term development roadmap includes:

- Expanding environmental detail and world density.
- Improving vehicle handling and driving realism.
- Developing richer pedestrian, traffic, and police AI.
- Expanding missions, activities, and interactive gameplay.
- Improving world streaming and browser performance.
- Adding more Indian vehicles, buildings, and recognizable locations.
- Improving accessibility across different devices and hardware.
- Building better tools and documentation for community contributions.

This roadmap represents development goals, not a claim that these features are already implemented.

## 🤝 Contributing

SOBO is intended to grow as an open-source project.

Contributions from developers, 3D artists, designers, students, and gaming enthusiasts are welcome.

Some areas where contributions can be valuable:

- Game mechanics and physics.
- Three.js rendering and optimization.
- Procedural world generation.
- NPC and traffic behaviour.
- 3D modelling and animation.
- Game UI and user experience.
- Testing, documentation, and developer tooling.

### How to Contribute

1. Fork the repository.
2. Create a feature branch.
3. Make your changes.
4. Test the changes locally.
5. Submit a pull request with a clear explanation of your contribution.

For larger changes, opening an issue first is recommended so the proposed approach can be discussed.

Bug reports, feature suggestions, and constructive feedback are also welcome.

## 🙌 Credits and Attributions

This project uses third-party geographical data, models, textures, fonts, and sounds.

**Geographical data**
- Map data © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0).

**Character models**
- Eleven Indian character models by [saksham12x](https://sketchfab.com/), licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).

**Textures and skies**
- [Poly Haven](https://polyhaven.com/) — CC0 assets.

**Character rig and animations**
- [Quaternius](https://quaternius.com/) — CC0 assets.

**Fonts**
- Baloo 2 and Rozha One — SIL Open Font License.

**Audio**
- Freesound recordings and other sound resources are credited in the asset-processing scripts.
- Additional audio resources include contributions from OpenGameArt and independent music creators.

Individual assets retain their respective licenses and attribution requirements. Please refer to the original asset sources and the relevant processing scripts before reusing them.

## 📄 License

The project's original source code is licensed under the **ISC License**.

Third-party models, geographical data, audio, fonts, and other assets may have separate licensing terms. The project's source-code license does not override those terms.

See the [LICENSE](LICENSE) file for details.

---

## ⚠️ Disclaimer

SOBO: Open City is an independent open-source game project. It is not affiliated with, endorsed by, or associated with Rockstar Games, Take-Two Interactive, or the Grand Theft Auto franchise.

The project uses its own original game design, environments, and implementation.

---

## 🌍 Project

**GitHub:** https://github.com/CodyBrat/gta-india

Built independently with a focus on learning, experimentation, open-source collaboration, and the possibilities of browser-based gaming.

**Made with curiosity and a lot of code. 🇮🇳**

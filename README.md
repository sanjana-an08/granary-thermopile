# Granary Thermopile

A polished **2D pixel-art industrial puzzle-platformer** built with **HTML5 Canvas, CSS3, Vanilla ES6+ JavaScript, and Web Audio API** — zero external runtime dependencies.

Explore a towering twilight grain elevator complex, rotate angled brass bumper walls, tilt silo-chute thermopile arrays, redirect glowing orange cooling-ember energy pulses via **indirect bumper-wall rebounds**, dodge moving clogged auger hoppers, and unlock sequential blast doors to clear each level.

---

## Quick Start

### Option 1 — Open Directly
Open `index.html` directly in any modern browser (Chrome, Edge, Firefox, Safari). All assets, pixel graphics, and procedural audio run cleanly on `file://` with no build step required.

### Option 2 — Local HTTP Server
```powershell
python -m http.server 8000
```
Then visit `http://localhost:8000`.

---

## Levels & Progression

Only **Level 1** is unlocked initially. Completing each level automatically unlocks the next sector and saves progress, best energy, and best score in `localStorage` (`granary_thermopile_save_v1`).

| Level | Name | Scale | Setup & Objective |
| --- | --- | --- | --- |
| **1** | **First Spark** *(Tutorial)* | `270p` calm bay | **1** Cooling Ember, **1** rotatable Bumper Wall, **1** Thermopile Array (`BIN 01`), **0** moving hoppers, static machinery. Charge `BIN 01` via indirect rebound (`2` bounces = `100% FULL`) and walk through the glowing `EXIT` door. Includes in-world signposts, live aim-lock feedback, and a checklist card. |
| **2** | **Headhouse Intake** *(Sector 01)* | `310p` expanded | **5** Cooling Embers, **6** rotatable Bumper Walls, **4** Thermopile Arrays (`BIN 01`–`04`), **3** cycling clogged auger hoppers, twin walkable sloped chutes, `West Valve Balcony`, `Upper Skybridge`, and `East Transfer Ledge` exit. `BIN 02` & `BIN 03` require **≥ 2 bounces**; `BIN 01` requires **2 distinct embers** (`#1` + `#2`). Sequential door seals: `S1 → S2 → S3`. |
| **3** | **Ember Foundry** *(Sector 02)* | `310p` intense | **6** Cooling Embers, **7** rotatable Bumper Walls, **4** Thermopile Arrays, **4** faster clogged hoppers, `mid_left` exit door. `BIN 03` requires **≥ 3 bounces**; `BIN 01` & `BIN 04` require **2 distinct embers** each. Sequential door seals: `S1 → S2 → S3`. |

---

## Controls

| Action | Control |
| --- | --- |
| **Move Left / Right** | `A` / `D` or `←` / `→` |
| **Jump** *(variable height)* | `Space` (also `W` or `↑`) |
| **Drop Through Platform / Chute** | `S` or `↓` |
| **Select Rotatable Bumper Wall** | Click bumper, `Tab`, or `B` |
| **Rotate Bumper Wall** | **Mouse Drag** on bumper, **Mouse Wheel**, or hold `Q` / `E` |
| **Select / Tilt Thermopile Array** | **Click & Drag** array, **Wheel** over array, or hold `[` / `]` |
| **Activate Cooling Ember** | Walk/jump into it, press `F` nearby, or **Click** it |
| **Test Direct-Contact Rejection** | Hold `Shift` + Click ember or `Shift` + `F` *(triggers `NO BNCE`)* |
| **Emergency Silo Vent** | Click a silo or press `1`–`4` |
| **Pause / Resume** | `P`, `Esc`, or top-right **Pause** button |
| **Instant Restart** | Top-right **Restart** button, Pause **Restart**, or `R` on Game Over |
| **Hide / Show UI Overlay** | `H` or **Hide UI** button |
| **Diagnostics & Live Hitboxes** | `F3` or **Diag** button *(shows colliders, player, bumper, array, door status)* |

---

## Core Mechanics

- **No Time Limits or Thermal Shutdowns**: Players can explore, align bumpers, and charge thermopiles at their own pace across all levels. Silo heat stays safely capped for visual atmosphere and optional manual venting (`1`–`4` or click) — challenge comes from indirect-rebound puzzles and clogged auger hopper obstacles.
- **Strict Indirect Rebounds Only**: Thermopile arrays reject direct unbounced pulses (`NO BNCE`) and under-bounced hits (`NEED 2B` / `NEED 3B`). Pulses must reflect off rotatable bumper walls (or outer retaining walls/ceiling) using true specular reflection:
  $$\mathbf{v}' = \mathbf{v} - 2(\mathbf{v}\cdot\mathbf{n})\mathbf{n}$$
- **Multi-Bounce Combos**: Escalating trail colors and bonus energy/score for `2x` (`+4 kJ`) and `3x+` (`+8 kJ`) bank shots, with live predicted raycast sightlines and shockwave ripple animations.
- **Distinct Cooling Ember Sources**: Multi-source arrays track unique `sourceEmberId` values via a `Set` and show `OTHER E` if a player tries to charge them repeatedly from the same ember.
- **Sequential Auxiliary Exit Door**: Required thermopiles release numbered steel locking bolts strictly in order (`S1 → S2 → S3`) with steam/spark bursts and latch chimes before both double blast doors slide open.
- **Cycling Clogged Auger Hoppers**: Horizontal, vertical, and rhythmic **Move → Jam Rattle → Surge** obstacles riding visible steel rails. Player hits apply knockback, screen shake, and `1.25s` invulnerability frames across `3` HP shields.
- **Adaptive Web Audio Music & SFX**: Zero-asset procedural dusk industrial synth soundtrack (`menu`, `level1`, `level2`, `level3`) with ducking on pause/menus, plus SFX for footsteps, jump, landing, bounce pitch scaling, charging, hoppers, sequential door seals, and UI clicks. Independent **Music** and **SFX** toggles live in **Settings**.

---

## Architecture & File Map

| File | Responsibility |
| --- | --- |
| `index.html` | Semantic HTML5 shell, HUD, animated telemetry strip, menus, modals, curtain transition, ordered deferred script tags |
| `style.css` | Golden-yellow / brown / dark-grey / glowing-orange design system, responsive layout, hover shimmer effects, transitions, animated progress bars, `image-rendering: pixelated` |
| `environment.js` | Layered 2D pixel-art grain elevator renderer (`270p` tutorial / `310p` expanded), Bayer 4×4 dithered sunset sky, parallax, single-source-of-truth collider generator, completion fireworks animation |
| `explorer.js` | Pixel-art industrial explorer character (yellow safety helmet, headlamp glow, work clothes, backpack), smooth acceleration/friction, coyote time, jump buffering, sub-stepped AABB + slope collisions, animations, knockback |
| `thermopiles.js` | Selectable/rotatable silo-chute thermopile arrays (`INACTIVE` / `CHARGING` / `FULL`), protractor arcs, rotatable angled bumper walls, min-bounce & distinct-ember tracking |
| `embers.js` | Reusable cooling ember energy system, physics-driven multi-bounce pulses, glowing pixel trails, live multi-bounce raycast preview, reflection ripples, popups |
| `hoppers.js` | Cycling & moving clogged auger hopper obstacles with visible guide rails, dust/spark particles, and forgiving AABB player collision |
| `door.js` | Locked auxiliary exit blast doors connected to required thermopiles, live progress header, sequential bolt release, sliding door-opening animation, portal exit trigger |
| `audio.js` | Procedural Web Audio background music sequencer & full SFX suite |
| `game.js` | Game loop (`requestAnimationFrame` with clamped `dt`), finite state machine (`StateManager`), `SaveStore` (`localStorage`), level configs (`LEVELS`), telemetry strip, curtain transitions, and `runSelfTest()` |
| `assets/` | Project emblem (`thermopile-mark.svg`) and asset folder conventions (`assets/README.md`) |

---

## In-Browser Self-Test

Open DevTools Console (`F12`) and run:
```js
GranaryThermopile.runSelfTest()
```
Runs automated checks for registered game states, Level 1 & Level 2 configurations, wall/jump collision clamping, distinct cooling ember gating, sequential door seal unlocking, and `GranaryAudio` availability.

## Resetting Saved Progress

Open **Settings → Reset Progression** and click **Reset** → **Confirm Reset** to re-lock Levels 2 & 3, clear saved best scores/energy, and restore the live scene to the Level 1 tutorial bay.

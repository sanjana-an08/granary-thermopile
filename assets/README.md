# Assets — Granary Thermopile

Place all static project assets inside this directory and register them in `ASSET_MANIFEST` inside `game.js` so the `BOOT` state preloads them cleanly with progress tracking.

Recommended structure:
- `thermopile-mark.svg` — project emblem used as page favicon, HUD icon, and preloaded canvas emblem.
- `images/` — sprite sheets, backgrounds, silo textures, UI icons (`.png`, `.webp`, `.svg`).
- `audio/` — ambient granary loops and sound effects (`.ogg`, `.mp3`, `.wav`).
- `data/` — level layouts, thermopile calibration curves, or configuration (`.json`).

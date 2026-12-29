/* ==========================================================================
   Granary Thermopile — Pixel Art Industrial Grain Elevator Environment
   Renders onto a crisp low-resolution offscreen buffer (target height: 270px)
   and scales up with nearest-neighbor pixelation to fill any viewport.
   ========================================================================== */

(() => {
  "use strict";

  // ------------------------------------------------------------------------
  // Curated Pixel Art Palette: Golden Yellow, Brown, Dark Grey, Glowing Orange
  // ------------------------------------------------------------------------
  const PAL = Object.freeze({
    // Sky & atmospheric sunset haze
    sky0: "#19151c", // deep dusk charcoal
    sky1: "#261d24", // dark smoky plum-grey
    sky2: "#3b2422", // muted dark rust
    sky3: "#5e2f20", // deep burnt sienna
    sky4: "#8f4421", // warm terracotta
    sky5: "#c46825", // amber horizon
    sky6: "#e8922f", // sunset gold-orange
    sky7: "#f7c252", // horizon golden haze

    // Far / Mid silhouette haze tones
    far0: "#2e2220",
    far1: "#3c2a24",
    far2: "#4a3327",
    mid0: "#2a2426",
    mid1: "#382f2d",
    mid2: "#4d3c33",

    // Dark Grey / Cast Iron / Steel
    iron0: "#121317",
    iron1: "#1d1f26",
    iron2: "#2c303a",
    iron3: "#3e434f",
    iron4: "#555b69",
    iron5: "#727885",
    iron6: "#949aa6",

    // Warm Brown / Timber / Brick / Rust
    brown0: "#24130d",
    brown1: "#3b2013",
    brown2: "#572f1a",
    brown3: "#754122",
    brown4: "#94572d",
    brown5: "#b37440",

    // Golden Yellow (Grain, Sunlit Rims, Highlights)
    gold0: "#8c5617",
    gold1: "#b8741e",
    gold2: "#db9a2a",
    gold3: "#f2be41",
    gold4: "#ffda63",
    gold5: "#fff0a6",

    // Glowing Orange (Thermopile Cores, Lanterns, Embers, Gauges)
    orange0: "#5e1a08",
    orange1: "#992c0c",
    orange2: "#d94f12",
    orange3: "#ff7e1f",
    orange4: "#ffb43d",
    orange5: "#ffe596",

    // Cooling steam / vent flash accent
    steam0: "#6e6560",
    steam1: "#9c8d7f",
    steam2: "#c9b7a2",
    steam3: "#f0e1c9",
    cool0: "#53918b",
    cool1: "#8fd1c8",
  });

  // 4×4 Bayer ordered dithering matrix (normalized 0..15)
  const BAYER4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
  ];

  // Compact crisp 3×5 bitmap font for in-world pixel labels
  const FONT_3X5 = {
    "0": ["111", "101", "101", "101", "111"],
    "1": ["010", "110", "010", "010", "111"],
    "2": ["111", "001", "111", "100", "111"],
    "3": ["111", "001", "111", "001", "111"],
    "4": ["101", "101", "111", "001", "001"],
    "5": ["111", "100", "111", "001", "111"],
    "6": ["111", "100", "111", "101", "111"],
    "7": ["111", "001", "010", "010", "010"],
    "8": ["111", "101", "111", "101", "111"],
    "9": ["111", "101", "111", "001", "111"],
    A: ["010", "101", "111", "101", "101"],
    B: ["110", "101", "110", "101", "110"],
    C: ["111", "100", "100", "100", "111"],
    D: ["110", "101", "101", "101", "110"],
    E: ["111", "100", "110", "100", "111"],
    F: ["111", "100", "110", "100", "100"],
    G: ["111", "100", "101", "101", "111"],
    H: ["101", "101", "111", "101", "101"],
    I: ["111", "010", "010", "010", "111"],
    L: ["100", "100", "100", "100", "111"],
    M: ["101", "111", "111", "101", "101"],
    N: ["101", "111", "111", "111", "101"],
    O: ["111", "101", "101", "101", "111"],
    P: ["111", "101", "111", "100", "100"],
    R: ["110", "101", "110", "101", "101"],
    S: ["111", "100", "111", "001", "111"],
    T: ["111", "010", "010", "010", "010"],
    U: ["101", "101", "101", "101", "111"],
    V: ["101", "101", "101", "101", "010"],
    W: ["101", "101", "111", "111", "101"],
    Q: ["111", "101", "101", "111", "001"],
    K: ["101", "110", "100", "110", "101"],
    X: ["101", "101", "010", "101", "101"],
    Z: ["111", "001", "010", "100", "111"],
    "!": ["010", "010", "010", "000", "010"],
    "/": ["001", "001", "010", "100", "100"],
    ".": ["000", "000", "000", "000", "010"],
    "°": ["010", "101", "010", "000", "000"],
    ":": ["000", "010", "000", "010", "000"],
    "%": ["101", "001", "010", "100", "101"],
    "-": ["000", "000", "111", "000", "000"],
    " ": ["000", "000", "000", "000", "000"],
  };

  // Deterministic pseudo-random helper for repeatable pixel textures
  function hash2(x, y) {
    let n = (x * 374761393 + y * 668265263) ^ 0x5bd1e995;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // Integer pixel helpers
  function pxRect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x | 0, y | 0, Math.max(0, w | 0), Math.max(0, h | 0));
  }

  function pxDot(ctx, x, y, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x | 0, y | 0, 1, 1);
  }

  function pxLine(ctx, x0, y0, x1, y1, color, thickness = 1) {
    x0 |= 0;
    y0 |= 0;
    x1 |= 0;
    y1 |= 0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    ctx.fillStyle = color;
    const t = Math.max(1, thickness | 0);
    while (true) {
      ctx.fillRect(x0, y0, t, t);
      if (x0 === x1 && y0 === y1) break;
      const e2 = err * 2;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  function pxCircle(ctx, cx, cy, r, color) {
    cx |= 0;
    cy |= 0;
    r |= 0;
    ctx.fillStyle = color;
    const r2 = r * r;
    for (let dy = -r; dy <= r; dy += 1) {
      const span = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
      ctx.fillRect(cx - span, cy + dy, span * 2 + 1, 1);
    }
  }

  function pxText(ctx, text, x, y, color, align = "left", shadowColor = null) {
    const str = String(text).toUpperCase();
    const charW = 4;
    const totalW = Math.max(0, str.length * charW - 1);
    let sx = x | 0;
    if (align === "center") sx = (x - totalW / 2) | 0;
    else if (align === "right") sx = (x - totalW) | 0;
    const sy = y | 0;

    for (let i = 0; i < str.length; i += 1) {
      const glyph = FONT_3X5[str[i]] || FONT_3X5[" "];
      const gx = sx + i * charW;
      if (shadowColor) {
        ctx.fillStyle = shadowColor;
        for (let r = 0; r < 5; r += 1) {
          for (let c = 0; c < 3; c += 1) {
            if (glyph[r][c] === "1") ctx.fillRect(gx + c + 1, sy + r + 1, 1, 1);
          }
        }
      }
      ctx.fillStyle = color;
      for (let r = 0; r < 5; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          if (glyph[r][c] === "1") ctx.fillRect(gx + c, sy + r, 1, 1);
        }
      }
    }
  }

  function drawDitherBand(ctx, x, y, w, h, topColor, bottomColor) {
    pxRect(ctx, x, y, w, h, topColor);
    ctx.fillStyle = bottomColor;
    for (let py = 0; py < h; py += 1) {
      const ratio = (py + 0.5) / h;
      const threshold = ratio * 16;
      const row = BAYER4[(y + py) & 3];
      for (let px = 0; px < w; px += 1) {
        if (row[(x + px) & 3] < threshold) {
          ctx.fillRect(x + px, y + py, 1, 1);
        }
      }
    }
  }

  // Pixelated warm radial glow made of concentric stepped discs
  function pxGlow(ctx, cx, cy, radius, color, strength = 0.22) {
    cx |= 0;
    cy |= 0;
    ctx.save();
    ctx.fillStyle = color;
    const rings = [
      { f: 1.0, a: strength * 0.24 },
      { f: 0.72, a: strength * 0.34 },
      { f: 0.46, a: strength * 0.48 },
      { f: 0.24, a: strength * 0.72 },
    ];
    for (const ring of rings) {
      const r = Math.max(1, (radius * ring.f) | 0);
      ctx.globalAlpha = ring.a;
      const r2 = r * r;
      for (let dy = -r; dy <= r; dy += 1) {
        const span = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
        ctx.fillRect(cx - span, cy + dy, span * 2 + 1, 1);
      }
    }
    ctx.restore();
  }

  // Pixel gear helper
  function pxGear(ctx, cx, cy, outerR, teeth, angle, darkCol, midCol, lightCol) {
    cx |= 0;
    cy |= 0;
    const innerR = Math.max(2, outerR - 2);
    // Teeth
    for (let i = 0; i < teeth; i += 1) {
      const a = angle + (i / teeth) * Math.PI * 2;
      const tx = Math.round(cx + Math.cos(a) * outerR);
      const ty = Math.round(cy + Math.sin(a) * outerR);
      pxRect(ctx, tx - 1, ty - 1, 2, 2, lightCol);
    }
    pxCircle(ctx, cx, cy, innerR, darkCol);
    pxCircle(ctx, cx, cy, Math.max(1, innerR - 1), midCol);
    // Spokes
    for (let i = 0; i < 4; i += 1) {
      const a = angle + (i * Math.PI) / 2;
      pxLine(
        ctx,
        cx,
        cy,
        Math.round(cx + Math.cos(a) * (innerR - 1)),
        Math.round(cy + Math.sin(a) * (innerR - 1)),
        darkCol
      );
    }
    pxRect(ctx, cx - 1, cy - 1, 3, 3, lightCol);
    pxDot(ctx, cx, cy, PAL.orange4);
  }

  // ------------------------------------------------------------------------
  // Industrial Grain Elevator Pixel Scene Class
  // ------------------------------------------------------------------------
  class GrainElevatorEnvironment {
    constructor(options = {}) {
      this.siloCount = options.siloCount || 4;
      this.ventCooldown = options.ventCooldown || 0.14;
      this.ventCoolingAmount = options.ventCoolingAmount || 24;
      this.overheatThreshold = options.overheatThreshold || 100;
      this.ambientTempC = options.ambientTempC || 22;
      this.maxTempC = options.maxTempC || 118;

      // Dedicated offscreen pixel buffer (aspect-matched, ~270px logical height)
      this.buffer = document.createElement("canvas");
      this.bufW = 480;
      this.bufH = 270;
      this.buffer.width = this.bufW;
      this.buffer.height = this.bufH;
      this.bctx = this.buffer.getContext("2d");
      this.bctx.imageSmoothingEnabled = false;
      this.scale = 1;
      this.offsetX = 0;
      this.offsetY = 0;

      // Cached static sky + far silhouettes buffer (regenerated only on resize)
      this.skyCache = document.createElement("canvas");
      this.skyCache.width = this.bufW;
      this.skyCache.height = this.bufH;
      this.skyDirty = true;

      // Configurable runtime options (driven by level & Settings)
      this.heatRateMultiplier = options.heatRateMultiplier || 1;
      this.enableAtmosphere = options.enableAtmosphere !== false;
      this.disableMovingMachinery = false; // true in controlled tutorial level (no moving auger/conveyor!)
      this.capHeatBelowOverheat = false; // true in tutorial so learners can explore calmly
      this.isTutorial = false;
      this.layoutMode = "tutorial"; // "tutorial" (270p cozy) | "expanded" (310p larger complex)

      // Animation & gameplay state
      this.time = 0;
      this.elapsedSession = 0;
      this.energyHarvestedKJ = 0;
      this.currentWatts = 0;
      this.hoveredSiloIndex = -1;
      this.parallaxX = 0;
      this.targetParallaxX = 0;

      // Dynamic particle lists (in pixel-buffer coordinates)
      this.particles = [];
      this.chuteGrains = [];
      this.dustMotes = [];
      this.smokePuffs = [];
      this.cloudBands = [];

      // Computed world geometry & single-source-of-truth collision list
      this.world = {};
      this.silos = [];
      this.colliders = [];
      this.playBounds = { minX: 10, maxX: 470, minY: 6, groundY: 226 };
      this.showColliders = false;

      // Player explorer character living in the pixel world
      this.explorer =
        typeof window.IndustrialExplorer === "function"
          ? new window.IndustrialExplorer()
          : null;

      // Reusable glowing orange Cooling Ember energy source system
      this.embers =
        typeof window.CoolingEmberSystem === "function"
          ? new window.CoolingEmberSystem()
          : null;

      // Adjustable silo-chute thermopile arrays + reflective bumper walls
      this.thermopiles =
        typeof window.ThermopileArraySystem === "function"
          ? new window.ThermopileArraySystem(this.siloCount)
          : null;

      // Locked auxiliary exit door connected to required thermopiles
      this.door =
        typeof window.AuxiliaryDoorSystem === "function"
          ? new window.AuxiliaryDoorSystem()
          : null;

      // Cycling & moving clogged hopper obstacles (disabled in tutorial!)
      this.hoppers =
        typeof window.CloggedHopperSystem === "function"
          ? new window.CloggedHopperSystem()
          : null;

      this.shakeTimer = 0;
      this.playerHP = 3;
      this.maxPlayerHP = 3;

      // In-world level completion celebration animation state
      this.completionAnim = null;

      this._initAmbientLists();
      this.resetSilos();
    }

    _initAmbientLists() {
      this.dustMotes = Array.from({ length: 42 }, (_, i) => ({
        x: hash2(i, 11),
        y: hash2(i, 29),
        speed: 0.008 + hash2(i, 47) * 0.022,
        drift: 0.005 + hash2(i, 73) * 0.014,
        phase: hash2(i, 91) * Math.PI * 2,
        bright: hash2(i, 107) > 0.45,
      }));

      this.cloudBands = Array.from({ length: 6 }, (_, i) => ({
        x: hash2(i, 3) * 520,
        y: 26 + i * 16 + Math.floor(hash2(i, 9) * 8),
        w: 58 + Math.floor(hash2(i, 17) * 90),
        h: 4 + (i % 3) * 2,
        speed: 1.6 + hash2(i, 23) * 2.8,
      }));

      this.chuteGrains = Array.from({ length: 28 }, (_, i) => ({
        t: i / 28,
        speed: 0.55 + hash2(i, 5) * 0.45,
        jitter: (hash2(i, 19) - 0.5) * 2.5,
      }));
    }

    configureThermopiles(tpConfig = {}) {
      if (this.thermopiles) {
        this.thermopiles.configure(tpConfig);
        this.thermopiles.syncLayout(this.world, this.silos);
      }
    }

    configureEmbers(emberConfig) {
      if (this.embers) {
        this.embers.configure(emberConfig);
        this.embers.syncLayout(this.world, this.silos, this.colliders, this.thermopiles);
      }
    }

    configureDoor(doorConfig) {
      if (this.door) {
        this.door.configure(doorConfig);
        this.door.syncLayout(this.world, this.colliders);
      }
    }

    configureHoppers(hopperDefs = []) {
      if (this.hoppers) {
        this.hoppers.configure(hopperDefs);
        this.hoppers.syncLayout(this.world);
      }
    }

    hitTestEmber(canvasPoint) {
      if (!this.embers) return -1;
      const bx = (canvasPoint.x - this.offsetX) / this.scale;
      const by = (canvasPoint.y - this.offsetY) / this.scale;
      return this.embers.hitTest(bx, by);
    }

    activateEmber(id, options = {}) {
      return this.embers ? this.embers.activateNode(id, options) : false;
    }

    hitTestThermopile(canvasPoint) {
      if (!this.thermopiles) return -1;
      const bx = (canvasPoint.x - this.offsetX) / this.scale;
      const by = (canvasPoint.y - this.offsetY) / this.scale;
      return this.thermopiles.hitTest(bx, by);
    }

    hitTestBumper(canvasPoint) {
      if (!this.thermopiles) return -1;
      const bx = (canvasPoint.x - this.offsetX) / this.scale;
      const by = (canvasPoint.y - this.offsetY) / this.scale;
      return this.thermopiles.hitTestBumper(bx, by);
    }

    dragRotateBumper(idx, canvasPoint) {
      if (!this.thermopiles) return;
      const bx = (canvasPoint.x - this.offsetX) / this.scale;
      const by = (canvasPoint.y - this.offsetY) / this.scale;
      this.thermopiles.dragRotateBumperToPoint(idx, bx, by);
    }

    aimThermopile(idx, canvasPoint) {
      if (!this.thermopiles) return;
      const bx = (canvasPoint.x - this.offsetX) / this.scale;
      const by = (canvasPoint.y - this.offsetY) / this.scale;
      this.thermopiles.aimAtPoint(idx, bx, by);
    }

    startCompletionAnimation() {
      const door = this.door;
      const cx = door ? door.x : this.world.towerX + this.world.towerW * 0.5;
      const cy = door ? door.y - door.height * 0.5 : this.world.groundY - 16;
      const sparks = [];
      for (let i = 0; i < 36; i += 1) {
        const ang = -Math.PI * 0.92 + Math.random() * Math.PI * 0.84;
        const spd = 28 + Math.random() * 68;
        sparks.push({
          x: cx + (Math.random() - 0.5) * 12,
          y: cy + (Math.random() - 0.5) * 10,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 14,
          life: 0,
          maxLife: 0.65 + Math.random() * 0.55,
          size: Math.random() > 0.45 ? 2 : 1,
          color:
            i % 3 === 0 ? PAL.gold5 : i % 3 === 1 ? PAL.cool1 : PAL.orange4,
        });
      }
      this.completionAnim = {
        elapsed: 0,
        duration: 1.45,
        cx,
        cy,
        startPlayerX: this.explorer ? this.explorer.x : cx,
        startPlayerY: this.explorer ? this.explorer.y : cy,
        sparks,
      };
    }

    updateCompletionAnimation(dt) {
      if (!this.completionAnim) return true;
      const anim = this.completionAnim;
      anim.elapsed += dt;
      const t = clamp(anim.elapsed / anim.duration, 0, 1);

      // Gently pull the explorer into the glowing open exit portal
      if (this.explorer && this.door) {
        this.explorer.x = lerp(anim.startPlayerX, this.door.x, Math.min(1, t * 1.6));
        this.explorer.y = lerp(anim.startPlayerY, this.door.y, Math.min(1, t * 1.6));
        this.explorer.animTime += dt;
      }

      // Keep doorway beacons, steam & ambient clouds alive during celebration
      if (this.door) {
        this.door.update(dt, this.world, this.colliders, this.thermopiles, null);
      }
      this._updateAtmosphere(dt);

      for (const sp of anim.sparks) {
        sp.life += dt;
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 48 * dt;
      }

      return anim.elapsed >= anim.duration;
    }

    resetSilos() {
      this.completionAnim = null;
      this.silos = Array.from({ length: this.siloCount }, (_, index) => ({
        index,
        label: `BIN 0${index + 1}`,
        heat: 26 + index * 9,
        rate: 4.4 + index * 0.85,
        pulse: index * 1.4,
        flash: 0,
        ventCooldown: 0,
        rect: { x: 0, y: 0, w: 0, h: 0 }, // pixel-buffer coords
      }));
      this.particles = [];
      this.smokePuffs = [];
      this.elapsedSession = 0;
      this.energyHarvestedKJ = 0;
      this.currentWatts = 0;
      this.hoveredSiloIndex = -1;
      this._computeLayout();
      if (this.explorer) {
        const spawnX = Math.max(
          this.playBounds.minX + 16,
          Math.min(this.playBounds.maxX - 16, Math.floor(this.world.clusterX + 24))
        );
        this.explorer.resetToFloor(spawnX, this.world.groundY);
      }
      if (this.thermopiles) {
        this.thermopiles.reset();
        this.thermopiles.syncLayout(this.world, this.silos);
      }
      if (this.embers) {
        this.embers.reset();
        this.embers.syncLayout(this.world, this.silos, this.colliders, this.thermopiles);
      }
      if (this.door) {
        this.door.reset();
        this.door.syncLayout(this.world, this.colliders);
      }
      if (this.hoppers) {
        this.hoppers.reset();
        this.hoppers.syncLayout(this.world);
      }
      this.shakeTimer = 0;
      this.playerHP = this.maxPlayerHP;
    }

    _syncBufferSize(viewW, viewH) {
      // Keep vertical resolution near 270px for cozy tutorial; expand to 310px for larger Level 2 & 3 complexes!
      const aspect = Math.max(0.55, viewW / Math.max(1, viewH));
      let nextH = this.layoutMode === "expanded" ? 310 : 270;
      let nextW = Math.round(nextH * aspect);

      if (nextW < 300) {
        nextW = 300;
        nextH = Math.round(nextW / aspect);
      }
      if (nextW > 680) {
        nextW = 680;
        nextH = Math.round(nextW / aspect);
      }
      nextH = clamp(nextH, 230, 440);

      if (
        nextW !== this.bufW ||
        nextH !== this.bufH ||
        this.buffer.width !== nextW ||
        this.buffer.height !== nextH ||
        this.skyCache.width !== nextW ||
        this.skyCache.height !== nextH
      ) {
        this.bufW = nextW;
        this.bufH = nextH;
        this.buffer.width = nextW;
        this.buffer.height = nextH;
        this.bctx.imageSmoothingEnabled = false;
        this.skyCache.width = nextW;
        this.skyCache.height = nextH;
        this.skyDirty = true;
      }

      this.scale = Math.max(viewW / this.bufW, viewH / this.bufH);
      this.offsetX = (viewW - this.bufW * this.scale) * 0.5;
      this.offsetY = (viewH - this.bufH * this.scale) * 0.5;

      this._computeLayout();
    }

    _computeLayout() {
      const W = this.bufW;
      const H = this.bufH;
      const groundY = Math.floor(H * 0.84);
      const cx = Math.floor(W * 0.5);

      // Terraced platform heights (top-down order)
      const upperDeckY = Math.floor(groundY - 122);
      const midDeckY = Math.floor(groundY - 58);

      // Hero silo cluster slightly left-of-center so tower, machinery, and grain stack breathe
      const siloW = clamp(Math.floor(W * 0.084), 30, 44);
      const siloGap = clamp(Math.floor(W * 0.014), 5, 10);
      const siloH = 98;
      const clusterW = siloW * this.silos.length + siloGap * (this.silos.length - 1);
      const clusterX = Math.floor(cx - clusterW * 0.5 - clamp((W - 360) * 0.14, 0, 26));
      const siloTopY = groundY - siloH - 18;

      for (let i = 0; i < this.silos.length; i += 1) {
        const s = this.silos[i];
        s.rect.x = clusterX + i * (siloW + siloGap);
        s.rect.y = siloTopY;
        s.rect.w = siloW;
        s.rect.h = siloH;
      }

      // Tall elevator headhouse tower rising left of the silos
      const towerW = clamp(Math.floor(W * 0.112), 44, 58);
      const towerH = 160;
      const towerX = Math.max(10, clusterX - towerW - 10);
      const towerY = groundY - towerH;

      // Secondary boiler / rotary machinery wing right of the silos
      const machineX = clusterX + clusterW + 8;
      const machineY = groundY - 46;
      const machineW = 42;
      const machineH = 46;

      // Monumental golden grain stack positioned cleanly beside the machinery
      const availRight = W - (machineX + machineW + 10);
      const stackW = clamp(Math.min(Math.floor(W * 0.19), availRight - 6), 64, 114);
      const stackH = clamp(Math.floor(stackW * 0.56), 38, 56);
      const stackCenterX = Math.min(
        W - Math.floor(stackW * 0.5) - 6,
        machineX + machineW + Math.floor(stackW * 0.5) + 18
      );
      const stackBaseY = groundY;

      // Chute exit point centered above the grain stack peak
      const chuteStartX = clusterX + clusterW - 4;
      const chuteStartY = siloTopY + 32;
      const chuteEndX = stackCenterX - 3;
      const chuteEndY = stackBaseY - stackH - 14;

      const wallW = 10;
      this.playBounds = {
        minX: wallW,
        maxX: W - wallW,
        minY: 6,
        groundY,
      };

      this.world = {
        W,
        H,
        wallW,
        groundY,
        upperDeckY,
        midDeckY,
        clusterX,
        clusterW,
        siloW,
        siloH,
        siloGap,
        siloTopY,
        towerX,
        towerY,
        towerW,
        towerH,
        machineX,
        machineY,
        machineW,
        machineH,
        stackCenterX,
        stackBaseY,
        stackW,
        stackH,
        chuteStartX,
        chuteStartY,
        chuteEndX,
        chuteEndY,
        chimneyX: towerX + Math.floor(towerW * 0.25),
        chimneyY: towerY - 20,
        furnaceX: Math.max(wallW + 4, towerX - 58),
        furnaceY: groundY - 40,
      };

      this._rebuildColliders();
      if (this.thermopiles) {
        this.thermopiles.syncLayout(this.world, this.silos);
      }
      if (this.embers) {
        this.embers.syncLayout(this.world, this.silos, this.colliders, this.thermopiles);
      }
      if (this.door) {
        this.door.syncLayout(this.world, this.colliders);
      }
    }

    _rebuildColliders() {
      const w = this.world;
      const gY = w.groundY;
      const list = [];

      // 1. Solid outer boundary walls & main foundation floor
      list.push({ kind: "solid", label: "Left Wall", x: 0, y: 0, w: w.wallW, h: w.H });
      list.push({ kind: "solid", label: "Right Wall", x: w.W - w.wallW, y: 0, w: w.wallW, h: w.H });
      list.push({ kind: "solid", label: "Foundation Floor", x: 0, y: gY, w: w.W, h: w.H - gY });

      // 2. Solid Furnace Firebox Block (when visible left of tower)
      if (w.furnaceX + 44 <= w.towerX) {
        list.push({
          kind: "solid",
          label: "Furnace Block",
          x: w.furnaceX,
          y: w.furnaceY,
          w: 42,
          h: 40,
        });
      }

      // 3. Solid Boiler / Machinery Housing
      list.push({
        kind: "solid",
        label: "Boiler Housing",
        x: w.machineX,
        y: w.machineY + 6,
        w: 42,
        h: gY - (w.machineY + 6),
      });

      // 4. Mid-Left & Mid-Right Terraced Catwalk Platforms (one-way)
      const midLeftStart = Math.max(w.wallW, w.towerX - 56);
      const midLeftEnd = w.towerX + 2;
      list.push({
        kind: "oneway",
        label: "Mid-Left Catwalk",
        x: midLeftStart,
        y: w.midDeckY,
        w: Math.max(16, midLeftEnd - midLeftStart),
        h: 4,
      });

      const midRightStart = w.clusterX - 4;
      const midRightEnd = w.machineX + w.machineW + 14;
      list.push({
        kind: "oneway",
        label: "Mid-Right Catwalk",
        x: midRightStart,
        y: w.midDeckY,
        w: Math.max(24, midRightEnd - midRightStart),
        h: 4,
      });

      // 5. Stepping platforms so every terrace is a smooth ≤30px jump
      // Left steel step platform between floor & mid-left deck
      const leftStepX = Math.max(w.wallW + 2, w.towerX - 18);
      list.push({
        kind: "oneway",
        label: "Left Step Deck",
        x: leftStepX,
        y: gY - 28,
        w: 32,
        h: 4,
      });

      // Center courtyard hop platform making ground -> silo gallery exploration effortless
      const midStepX = w.clusterX + Math.floor(w.clusterW * 0.5) - 18;
      list.push({
        kind: "oneway",
        label: "Courtyard Step",
        x: midStepX,
        y: gY - 28,
        w: 36,
        h: 4,
      });

      // Center grain hopper access bridge (connects left mid deck across tower front to silos)
      list.push({
        kind: "oneway",
        label: "Headhouse Bridge",
        x: w.towerX + 4,
        y: gY - 58,
        w: Math.max(20, w.clusterX - w.towerX + 4),
        h: 4,
      });

      // Intermediate silo gallery ledge (between midDeckY and upperDeckY)
      const siloGalleryY = gY - 90;
      list.push({
        kind: "oneway",
        label: "Silo Mid Gallery",
        x: w.clusterX - 12,
        y: siloGalleryY,
        w: w.clusterW + 24,
        h: 4,
      });

      // Upper silo roof catwalk deck
      const upStart = w.towerX + w.towerW - 2;
      const lastSilo = this.silos[this.silos.length - 1];
      const upEnd = lastSilo ? lastSilo.rect.x + lastSilo.rect.w + 8 : w.clusterX + w.clusterW;
      list.push({
        kind: "oneway",
        label: "Upper Roof Catwalk",
        x: upStart,
        y: w.upperDeckY,
        w: Math.max(20, upEnd - upStart),
        h: 4,
      });

      // Right yard access platform linking boiler side smoothly toward the grain stack
      const rightStepX = Math.max(w.wallW, w.machineX - 24);
      list.push({
        kind: "oneway",
        label: "East Access Step",
        x: rightStepX,
        y: gY - 26,
        w: 24,
        h: 4,
      });

      // 6. Elevated Grain Floors built across the golden grain mound & conveyor deck
      const grainFloor1W = Math.max(36, Math.floor(w.stackW * 0.86));
      const grainFloor1X = Math.max(w.wallW, w.stackCenterX - Math.floor(grainFloor1W * 0.5));
      list.push({
        kind: "oneway",
        label: "Elevated Grain Floor",
        x: grainFloor1X,
        y: gY - 24,
        w: Math.min(grainFloor1W, w.W - w.wallW - grainFloor1X),
        h: 4,
      });

      const grainFloor2W = Math.max(28, Math.floor(w.stackW * 0.46));
      list.push({
        kind: "oneway",
        label: "Grain Crest Deck",
        x: w.stackCenterX - Math.floor(grainFloor2W * 0.5),
        y: gY - 46,
        w: grainFloor2W,
        h: 4,
      });

      // 7. Sloped Solid Gravity Chute (walkable steel trough from right silo down to grain crest)
      list.push({
        kind: "slope",
        label: "Gravity Chute",
        x0: w.chuteStartX,
        y0: w.chuteStartY - 1,
        x1: w.chuteEndX,
        y1: w.chuteEndY - 1,
      });

      // 8. Expanded complex pathways (Level 2 & Level 3: West Valve Balcony, East Transfer Ledge, Upper Skybridge & West Intake Chute!)
      w.hasExpandedPaths = this.layoutMode === "expanded";
      if (w.hasExpandedPaths) {
        const wbX = w.wallW + 4;
        const wbW = Math.max(36, Math.floor(w.towerX - w.wallW + 6));
        w.westBalcony = { x: wbX, y: gY - 90, w: wbW };
        list.push({
          kind: "oneway",
          label: "West Valve Balcony",
          x: wbX,
          y: gY - 90,
          w: wbW,
          h: 4,
        });

        const elX = w.clusterX + w.clusterW + 10;
        const elW = Math.max(46, Math.min(76, w.W - w.wallW - elX - 6));
        w.eastLedge = { x: elX, y: gY - 88, w: elW };
        list.push({
          kind: "oneway",
          label: "East Transfer Ledge",
          x: elX,
          y: gY - 88,
          w: elW,
          h: 4,
        });

        const skyX = Math.max(w.wallW + 14, w.towerX - 18);
        const skyW = Math.max(46, w.towerW + 14);
        w.upperSkybridge = { x: skyX, y: gY - 148, w: skyW };
        list.push({
          kind: "oneway",
          label: "Upper Skybridge",
          x: skyX,
          y: gY - 148,
          w: skyW,
          h: 4,
        });

        // Second walkable angled chute sloping from West Valve Balcony down to Mid-Left Catwalk!
        w.westChute = {
          x0: wbX + Math.floor(wbW * 0.45),
          y0: gY - 90,
          x1: midLeftStart + Math.floor((midLeftEnd - midLeftStart) * 0.85),
          y1: w.midDeckY,
        };
        list.push({
          kind: "slope",
          label: "West Intake Chute",
          x0: w.westChute.x0,
          y0: w.westChute.y0,
          x1: w.westChute.x1,
          y1: w.westChute.y1,
        });
      } else {
        w.westBalcony = null;
        w.eastLedge = null;
        w.upperSkybridge = null;
        w.westChute = null;
      }

      // Store reusable right-side wall reference height for rendering
      w.grainFloor1Y = gY - 24;
      w.grainFloor2Y = gY - 46;
      w.grainFloor1W = grainFloor1W;
      w.grainFloor2W = grainFloor2W;
      w.siloGalleryY = siloGalleryY;
      w.leftStepX = leftStepX;
      w.midStepX = midStepX;
      w.rightStepX = rightStepX;

      this.colliders = list;
    }

    _rebuildSkyCache() {
      const ctx = this.skyCache.getContext("2d");
      const W = this.bufW;
      const H = this.bufH;
      const groundY = this.world.groundY;

      // Dithered multi-band atmospheric sunset sky
      const bands = [
        [0.0, 0.16, PAL.sky0, PAL.sky1],
        [0.16, 0.34, PAL.sky1, PAL.sky2],
        [0.34, 0.52, PAL.sky2, PAL.sky3],
        [0.52, 0.68, PAL.sky3, PAL.sky4],
        [0.68, 0.82, PAL.sky4, PAL.sky5],
        [0.82, 0.94, PAL.sky5, PAL.sky6],
        [0.94, 1.0, PAL.sky6, PAL.sky7],
      ];

      for (const [t0, t1, c0, c1] of bands) {
        const y0 = Math.floor(groundY * t0);
        const y1 = Math.floor(groundY * t1) + 1;
        drawDitherBand(ctx, 0, y0, W, Math.max(1, y1 - y0), c0, c1);
      }

      // Faint dusk stars high in the upper dark sky
      for (let i = 0; i < 24; i += 1) {
        const sx = Math.floor(hash2(i, 7) * W);
        const sy = Math.floor(hash2(i, 13) * (groundY * 0.34));
        const col = i % 3 === 0 ? PAL.gold4 : PAL.steam2;
        ctx.save();
        ctx.globalAlpha = 0.25 + hash2(i, 21) * 0.45;
        pxDot(ctx, sx, sy, col);
        ctx.restore();
      }

      // Low glowing industrial sunset solar disk on upper-right horizon
      const sunX = Math.floor(W * 0.74);
      const sunY = Math.floor(groundY * 0.62);
      pxGlow(ctx, sunX, sunY, 74, PAL.orange3, 0.22);
      pxGlow(ctx, sunX, sunY, 44, PAL.gold4, 0.28);
      pxCircle(ctx, sunX, sunY, 19, PAL.gold4);
      pxCircle(ctx, sunX, sunY, 14, PAL.gold5);

      // Subtle atmospheric smog scan slices crossing the sun
      ctx.save();
      ctx.fillStyle = PAL.sky5;
      ctx.globalAlpha = 0.45;
      pxRect(ctx, sunX - 24, sunY + 5, 48, 2, PAL.sky5);
      pxRect(ctx, sunX - 18, sunY + 11, 36, 2, PAL.sky4);
      ctx.restore();

      // Far rolling hills silhouette
      for (let x = 0; x < W; x += 1) {
        const h1 =
          Math.sin(x * 0.014 + 0.5) * 10 +
          Math.sin(x * 0.032) * 5 +
          Math.cos(x * 0.008) * 7;
        const hillY = Math.floor(groundY - 36 + h1);
        pxRect(ctx, x, hillY, 1, groundY - hillY, PAL.far1);
        // Sunlit warm ridge edge
        pxDot(ctx, x, hillY, PAL.sky5);
      }

      // Soft hazy ground mist band behind mid-ground structures
      ctx.save();
      ctx.fillStyle = PAL.orange4;
      ctx.globalAlpha = 0.1;
      pxRect(ctx, 0, groundY - 34, W, 34, PAL.orange4);
      ctx.restore();

      this.skyDirty = false;
    }

    setPointerParallax(normalizedX) {
      this.targetParallaxX = clamp(normalizedX, -1, 1);
    }

    hitTest(canvasPoint) {
      const bx = (canvasPoint.x - this.offsetX) / this.scale;
      const by = (canvasPoint.y - this.offsetY) / this.scale;

      for (let i = 0; i < this.silos.length; i += 1) {
        const { x, y, w, h } = this.silos[i].rect;
        if (bx >= x - 2 && bx <= x + w + 2 && by >= y - 16 && by <= y + h + 4) {
          return i;
        }
      }
      return -1;
    }

    ventSilo(index) {
      const s = this.silos[index];
      if (!s || s.ventCooldown > 0) return false;

      s.heat = Math.max(6, s.heat - this.ventCoolingAmount);
      s.ventCooldown = this.ventCooldown;
      s.flash = 1;

      const cx = s.rect.x + s.rect.w * 0.5;
      const topY = s.rect.y - 10;
      for (let i = 0; i < 14; i += 1) {
        this.particles.push({
          kind: "steam",
          x: cx + (Math.random() - 0.5) * 10,
          y: topY + (Math.random() - 0.5) * 4,
          vx: (Math.random() - 0.5) * 26,
          vy: -28 - Math.random() * 24,
          r: 2 + Math.random() * 3,
          life: 0,
          maxLife: 0.7 + Math.random() * 0.45,
        });
      }
      return true;
    }

    averageLoad() {
      if (this.silos.length === 0) return 0;
      let sum = 0;
      for (const s of this.silos) sum += s.heat;
      return sum / this.silos.length;
    }

    updateAmbient(dt, viewW, viewH) {
      this._syncBufferSize(viewW, viewH);
      this.time += dt;
      this.parallaxX = lerp(this.parallaxX, this.targetParallaxX, dt * 3.5);

      for (const s of this.silos) {
        s.pulse += dt * 1.4;
        s.heat = 40 + Math.sin(this.time * 0.75 + s.index * 1.1) * 18;
        s.flash = Math.max(0, s.flash - dt * 2.5);
        if (Math.random() < dt * 1.8) {
          this._spawnHeatParticle(s, "ambient");
        }
      }

      this._updateAtmosphere(dt);
      if (this.explorer) {
        if (!this.explorer.initialized) {
          this.explorer.resetToFloor(Math.floor(this.world.clusterX + 24), this.world.groundY);
        }
        this.explorer.updateAmbient(dt, this.world.groundY, this.playBounds);
      }
      if (this.thermopiles) {
        this.thermopiles.update(dt, this.world, this.silos);
      }
      if (this.embers) {
        this.embers.updateAmbient(dt, this.world, this.silos, this.colliders, this.thermopiles);
      }
      if (this.door) {
        this.door.update(dt, this.world, this.colliders, this.thermopiles, null);
      }
      if (this.hoppers) {
        this.hoppers.update(dt, this.world, null);
      }
    }

    updateActive(dt, viewW, viewH, playerInput = null) {
      this._syncBufferSize(viewW, viewH);
      this.time += dt;
      this.elapsedSession += dt;
      this.parallaxX = lerp(this.parallaxX, this.targetParallaxX, dt * 3.5);

      let totalWatts = 0;
      let overheated = null;
      const rampFactor = (1 + Math.min(this.elapsedSession / 55, 1.35)) * this.heatRateMultiplier;

      for (const s of this.silos) {
        s.pulse += dt * (2.0 + s.heat * 0.03);
        s.ventCooldown = Math.max(0, s.ventCooldown - dt);
        s.flash = Math.max(0, s.flash - dt * 3.4);

        const maxAllowedHeat = this.capHeatBelowOverheat ? 62 : this.overheatThreshold;
        s.heat = clamp(s.heat + s.rate * rampFactor * dt, 0, maxAllowedHeat);
        const watts = Math.max(0, (s.heat - 8) * 1.85);
        totalWatts += watts;

        if (Math.random() < dt * (1.2 + s.heat * 0.045)) {
          this._spawnHeatParticle(s, s.heat > 72 ? "ember" : "ambient");
        }

        if (!this.capHeatBelowOverheat && s.heat >= this.overheatThreshold && !overheated) {
          overheated = s;
        }
      }

      this.currentWatts = totalWatts;
      // Passive ambient trickle — Cooling Embers are the main energy source!
      this.energyHarvestedKJ += (totalWatts * dt) / 36;
      this._updateAtmosphere(dt);

      let didJump = false;
      let didLand = false;
      let didStep = false;
      if (this.explorer && playerInput) {
        const visMinX = Math.max(this.playBounds.minX, Math.ceil(-this.offsetX / this.scale));
        const visMaxX = Math.min(this.playBounds.maxX, Math.floor((viewW - this.offsetX) / this.scale));
        const bounds = {
          minX: visMinX,
          maxX: Math.max(visMinX + 40, visMaxX),
          minY: this.playBounds.minY,
          groundY: this.playBounds.groundY,
        };
        const res = this.explorer.update(dt, playerInput, bounds, this.colliders);
        didJump = Boolean(res && res.didJump);
        didLand = Boolean(res && res.didLand);
        didStep = Boolean(res && res.didStep);
      }

      // Smoothly rotate selected bumper wall with Q / E and tilt arrays with [ / ]
      if (this.thermopiles && playerInput) {
        if (playerInput.bumperLeft) {
          this.thermopiles.adjustBumperAngle(this.thermopiles.selectedBumperIndex, -68 * dt);
        }
        if (playerInput.bumperRight) {
          this.thermopiles.adjustBumperAngle(this.thermopiles.selectedBumperIndex, 68 * dt);
        }
        if (playerInput.tiltLeft) {
          this.thermopiles.adjustAngle(this.thermopiles.selectedIndex, -75 * dt);
        }
        if (playerInput.tiltRight) {
          this.thermopiles.adjustAngle(this.thermopiles.selectedIndex, 75 * dt);
        }
        this.thermopiles.update(dt, this.world, this.silos);
      }

      let activatedEmbers = 0;
      let pulseArrivals = 0;
      let bounceCount = 0;
      let rejectedCount = 0;
      let becameFullCount = 0;
      if (this.embers) {
        const emberRes = this.embers.updateActive(
          dt,
          this.world,
          this.silos,
          this.colliders,
          this.explorer,
          this.thermopiles,
          Boolean(playerInput && playerInput.interactPressed),
          Boolean(playerInput && playerInput.directTest)
        );
        activatedEmbers = emberRes.activatedCount;
        bounceCount = emberRes.bounceCount;
        rejectedCount = emberRes.rejectedCount;
        for (const arr of emberRes.arrivals) {
          pulseArrivals += 1;
          this.energyHarvestedKJ += arr.energyKJ;
          if (this.thermopiles) {
            const chargeRes = this.thermopiles.addCharge(
              arr.targetArray,
              arr.chargeAmt,
              arr.sourceEmberId
            );
            if (chargeRes.becameFull) becameFullCount += 1;
          }
          const silo = this.silos[arr.targetArray];
          if (silo) {
            silo.heat = Math.max(6, silo.heat - arr.cooling);
            silo.flash = 1;
          }
        }
      }

      if (this.shakeTimer > 0) {
        this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      }

      let hazardHit = false;
      let hopperClank = false;
      if (this.hoppers) {
        const hopRes = this.hoppers.update(dt, this.world, this.explorer);
        hopperClank = Boolean(hopRes.didClank);
        if (hopRes.playerHit && this.explorer && this.explorer.invulnTimer <= 0) {
          hazardHit = true;
          this.shakeTimer = 0.28;
          this.playerHP = Math.max(0, this.playerHP - 1);
          this.explorer.applyKnockback(hopRes.playerHit.pushDir);
        }
      }

      let justUnlockedDoor = false;
      let sealReleased = false;
      let enteredExit = false;
      if (this.door) {
        const doorRes = this.door.update(dt, this.world, this.colliders, this.thermopiles, this.explorer);
        justUnlockedDoor = doorRes.justUnlocked;
        sealReleased = doorRes.sealReleased;
        enteredExit = doorRes.enteredExit;
      }

      return {
        overheated,
        didJump,
        didLand,
        didStep,
        activatedEmbers,
        pulseArrivals,
        bounceCount,
        maxPulseBounces: this.embers
          ? this.embers.pulses.reduce((m, p) => Math.max(m, p.bounces), 1)
          : 1,
        rejectedCount,
        becameFullCount,
        justUnlockedDoor,
        sealReleased,
        enteredExit,
        hazardHit,
        hopperClank,
      };
    }

    _spawnHeatParticle(silo, kind) {
      const cx = silo.rect.x + silo.rect.w * (0.28 + Math.random() * 0.44);
      const topY = silo.rect.y - 10;
      this.particles.push({
        kind,
        x: cx,
        y: topY,
        vx: (Math.random() - 0.5) * (kind === "ember" ? 12 : 6),
        vy: kind === "ember" ? -18 - Math.random() * 20 : -9 - Math.random() * 11,
        r: kind === "ember" ? 1 : 1.5,
        life: 0,
        maxLife: 0.9 + Math.random() * 0.8,
      });
    }

    _updateAtmosphere(dt) {
      // Clouds
      for (const c of this.cloudBands) {
        c.x += c.speed * dt;
        if (c.x > this.bufW + 60) c.x = -c.w - 20;
      }

      // Chute grain cascade
      for (const g of this.chuteGrains) {
        g.t = (g.t + g.speed * dt) % 1;
      }

      // Main chimney smoke puffs
      if (Math.random() < dt * 3.8 && this.world.chimneyX !== undefined) {
        this.smokePuffs.push({
          x: this.world.chimneyX + (Math.random() - 0.5) * 3,
          y: this.world.chimneyY - 2,
          vx: 8 + Math.random() * 9,
          vy: -11 - Math.random() * 8,
          r: 2.5 + Math.random() * 2,
          life: 0,
          maxLife: 3.4 + Math.random() * 1.4,
        });
      }

      // Boiler relief valve steam puff
      if (Math.random() < dt * 1.3 && this.world.machineX !== undefined) {
        this.particles.push({
          kind: "steam",
          x: this.world.machineX + 18,
          y: this.world.machineY - 2,
          vx: -4 + Math.random() * 8,
          vy: -14 - Math.random() * 10,
          r: 1.8,
          life: 0,
          maxLife: 0.9 + Math.random() * 0.4,
        });
      }

      // Furnace embers (only when furnace fits left of tower)
      if (
        Math.random() < dt * 3.5 &&
        this.world.furnaceX !== undefined &&
        this.world.furnaceX + 44 <= this.world.towerX
      ) {
        this.particles.push({
          kind: "ember",
          x: this.world.furnaceX + 12 + Math.random() * 18,
          y: this.world.furnaceY + 6,
          vx: 4 + Math.random() * 8,
          vy: -14 - Math.random() * 18,
          r: 1,
          life: 0,
          maxLife: 1.1 + Math.random() * 0.8,
        });
      }

      // Update particles
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const p = this.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "steam") {
          p.r += dt * 4.2;
          p.vx += dt * 4;
        } else if (p.kind === "ember") {
          p.x += Math.sin(this.time * 4 + i) * 6 * dt;
        }
      }

      // Update chimney smoke
      for (let i = this.smokePuffs.length - 1; i >= 0; i -= 1) {
        const s = this.smokePuffs[i];
        s.life += dt;
        if (s.life >= s.maxLife) {
          this.smokePuffs.splice(i, 1);
          continue;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.r += dt * 2.5;
      }

      // Dust motes drifting across sunlit air
      for (const m of this.dustMotes) {
        m.x += m.speed * dt;
        m.y -= m.drift * dt;
        if (m.x > 1.05) m.x = -0.05;
        if (m.y < -0.05) m.y = 0.92;
      }
    }

    // ----------------------------------------------------------------------
    // Layered Pixel Art Rendering Pipeline
    // ----------------------------------------------------------------------
    render(displayCtx, viewW, viewH, { interactive = false } = {}) {
      this._syncBufferSize(viewW, viewH);
      if (this.skyDirty) this._rebuildSkyCache();

      const ctx = this.bctx;
      const W = this.bufW;
      const H = this.bufH;
      const w = this.world;

      ctx.imageSmoothingEnabled = false;

      // 0. Static sky cache + drifting clouds
      ctx.drawImage(this.skyCache, 0, 0);
      this._drawClouds(ctx);

      // 1. Far background industrial skyline (slow parallax)
      this._drawFarSkyline(ctx, Math.round(this.parallaxX * -4));

      // 2. Mid-background conveyor gallery & auxiliary silos (medium parallax)
      this._drawMidBackground(ctx, Math.round(this.parallaxX * -2));

      // 3. Chimney smoke puffs behind tower roof
      this._drawSmokePuffs(ctx);

      // 4. Diagonal golden light shafts from sunset horizon
      if (this.enableAtmosphere) {
        this._drawSunShafts(ctx);
      }

      // 5. Rear support steelwork & terraced scaffolding
      this._drawSteelScaffolding(ctx);

      // 6. Main tall elevator headhouse tower
      this._drawHeadhouseTower(ctx);

      // 7. Overhead pipes, manifolds, valves & sight-glasses
      this._drawPipeNetwork(ctx);

      // 7.3. Energy conduit lines linking required thermopiles to the auxiliary door
      if (this.door) {
        this.door.renderConduits(ctx, this.thermopiles);
      }

      // 7.5. Live multi-bounce raycast previews (ember -> rotatable bumper -> array)
      if (this.embers) {
        this.embers.renderConduits(ctx, this.thermopiles, this.world);
      }

      // 7.8. Rotatable angled & horizontal brass-iron Bumper Walls
      if (this.thermopiles) {
        this.thermopiles.renderBumpers(ctx, interactive);
      }

      // 8. Hero cylindrical grain silos (with live thermopile gauges!)
      for (const silo of this.silos) {
        this._drawSilo(ctx, silo, interactive && silo.index === this.hoveredSiloIndex);
      }

      // 8.5. Adjustable Silo-Chute Thermopile Arrays (INACTIVE / CHARGING / FULL + %)
      if (this.thermopiles) {
        this.thermopiles.renderArrays(
          ctx,
          interactive,
          Boolean(this.embers && this.embers.tutorialAimLocked)
        );
      }

      // 9. Angled gravity chutes with cascading golden grain streams
      this._drawChutesAndGrainStreams(ctx);

      // 10. Lower foundation, brick retaining terrace & thermopile furnace
      this._drawFoundationAndFurnace(ctx);

      // 11. Terraced platforms, catwalks, ladders & hanging industrial lanterns
      this._drawTerracedPlatforms(ctx);

      // 12. Heavy machinery: belt conveyor, spinning gears, boiler & grain hopper
      this._drawMachinery(ctx);

      // 13. Monumental golden grain stack, elevated grain floors, sacks & spills
      this._drawGrainStack(ctx);
      this._drawElevatedGrainFloors(ctx);

      // 13.2. Solid riveted boundary retaining walls framing the playable yard
      this._drawBoundaryWalls(ctx);

      // 13.4. Glowing Orange Cooling Ember nodes seated on platforms & grain floors
      if (this.embers) {
        this.embers.renderNodes(ctx, interactive);
      }

      // 13.45. Locked / Opening Auxiliary Exit Door behind the explorer
      if (this.door) {
        this.door.render(ctx, this.thermopiles);
      }

      // 13.48. Cycling & moving Clogged Auger Hopper obstacles
      if (this.hoppers) {
        this.hoppers.render(ctx);
      }

      // 13.5. Industrial Explorer character (fades into open exit portal during completion anim)
      if (this.explorer) {
        const portalFade = this.completionAnim
          ? clamp(1 - this.completionAnim.elapsed / 0.72, 0, 1)
          : 1;
        if (portalFade > 0.02) {
          ctx.save();
          ctx.globalAlpha = portalFade;
          this.explorer.render(ctx);
          ctx.restore();
        }
      }

      // 13.6. Golden portal ring bloom, celebratory pixel fireworks & "CLEAR!" banner
      if (this.completionAnim) {
        this._drawCompletionAnim(ctx);
      }

      // 13.8. Moving energy pulses, glowing pixel trails, burst particles & "+KJ" popups
      if (this.embers) {
        this.embers.renderPulsesAndEffects(ctx);
      }

      // 13.9. Diegetic in-world pixel signposts & pathway chevrons during tutorial level
      if (this.isTutorial && interactive) {
        this._drawTutorialGuides(ctx);
      }

      // Optional collision wireframe overlay (shown when Diagnostics F3 is active)
      if (this.showColliders) {
        this._drawCollidersDebug(ctx);
      }

      // 14. Active steam/ember particles & drifting golden dust motes
      this._drawParticles(ctx);
      this._drawDustMotes(ctx);

      // 15. Foreground depth silhouettes (fast subtle parallax)
      this._drawForegroundFraming(ctx, Math.round(this.parallaxX * 6));

      // 16. Soft warm vignette around edges
      if (this.enableAtmosphere) {
        this._drawEdgeVignette(ctx, W, H);
      }

      // Blit pixel buffer crisply to the display canvas (with subtle shake on hopper impact!)
      const shakeMag = this.shakeTimer > 0 ? this.shakeTimer * 18 : 0;
      const sx = shakeMag > 0 ? (Math.random() - 0.5) * shakeMag : 0;
      const sy = shakeMag > 0 ? (Math.random() - 0.5) * shakeMag : 0;
      displayCtx.save();
      displayCtx.imageSmoothingEnabled = false;
      displayCtx.fillStyle = PAL.iron0;
      displayCtx.fillRect(0, 0, viewW, viewH);
      displayCtx.drawImage(
        this.buffer,
        0,
        0,
        W,
        H,
        Math.round(this.offsetX + sx),
        Math.round(this.offsetY + sy),
        Math.round(W * this.scale),
        Math.round(H * this.scale)
      );
      displayCtx.restore();
    }

    _drawClouds(ctx) {
      for (const c of this.cloudBands) {
        const cx = Math.round(c.x);
        pxRect(ctx, cx, c.y, c.w, c.h, PAL.sky3);
        pxRect(ctx, cx + 6, c.y - 2, Math.max(12, c.w - 18), 2, PAL.sky2);
        // Warm golden sunlit bottom rim
        pxRect(ctx, cx + 2, c.y + c.h, c.w - 4, 1, PAL.sky6);
      }
    }

    _drawFarSkyline(ctx, px) {
      const gY = this.world.groundY;
      const W = this.bufW;

      // Distant elevator silhouettes
      const buildings = [
        { x: 24, w: 18, h: 66, kind: "tower" },
        { x: 42, w: 12, h: 48, kind: "silo" },
        { x: 54, w: 12, h: 48, kind: "silo" },
        { x: 76, w: 10, h: 78, kind: "stack" },
        { x: W - 118, w: 14, h: 52, kind: "silo" },
        { x: W - 104, w: 14, h: 52, kind: "silo" },
        { x: W - 88, w: 20, h: 72, kind: "tower" },
        { x: W - 44, w: 8, h: 86, kind: "stack" },
      ];

      for (const b of buildings) {
        const x = b.x + px;
        const y = gY - b.h;
        pxRect(ctx, x, y, b.w, b.h, PAL.far0);
        // Warm sunset edge on right side of distant structures
        pxRect(ctx, x + b.w - 1, y, 1, b.h, PAL.sky4);
        if (b.kind === "tower") {
          pxRect(ctx, x + 3, y - 8, b.w - 6, 8, PAL.far0);
          pxRect(ctx, x + 4, y + 8, 2, 3, PAL.orange3);
          pxRect(ctx, x + 10, y + 8, 2, 3, PAL.gold3);
        } else if (b.kind === "stack") {
          pxRect(ctx, x - 1, y, b.w + 2, 2, PAL.far1);
        }
      }

      // Utility poles & sagging power cable across the distant horizon
      const pole1X = Math.floor(W * 0.12) + px;
      const pole2X = Math.floor(W * 0.88) + px;
      pxRect(ctx, pole1X, gY - 54, 2, 54, PAL.far0);
      pxRect(ctx, pole1X - 4, gY - 50, 10, 1, PAL.far0);
      pxRect(ctx, pole2X, gY - 56, 2, 56, PAL.far0);
      pxRect(ctx, pole2X - 4, gY - 52, 10, 1, PAL.far0);
      const steps = 40;
      for (let i = 0; i < steps; i += 1) {
        const t = i / steps;
        const cx = Math.floor(lerp(pole1X, pole2X, t));
        const sag = Math.sin(t * Math.PI) * 14;
        const cy = Math.floor(lerp(gY - 50, gY - 52, t) + sag);
        pxDot(ctx, cx, cy, PAL.far0);
      }
    }

    _drawMidBackground(ctx, px) {
      const gY = this.world.groundY;
      const W = this.bufW;

      // Far-left background warehouse & elevator gallery bridge
      const bridgeY = gY - 94;
      pxRect(ctx, 0, bridgeY, W, 10, PAL.mid1);
      pxRect(ctx, 0, bridgeY, W, 1, PAL.mid2);
      pxRect(ctx, 0, bridgeY + 10, W, 1, PAL.iron0);

      // Tiny lit gallery windows across the background bridge
      for (let x = 14 + px; x < W - 12; x += 18) {
        if ((x + Math.floor(this.time * 0.3)) % 36 < 20) {
          pxRect(ctx, x, bridgeY + 3, 5, 3, PAL.orange3);
          pxRect(ctx, x + 1, bridgeY + 3, 2, 2, PAL.gold4);
        } else {
          pxRect(ctx, x, bridgeY + 3, 5, 3, PAL.iron1);
        }
      }

      // Background steel lattice legs holding the bridge
      for (let x = 34 + px; x < W - 20; x += 86) {
        pxRect(ctx, x, bridgeY + 11, 3, gY - bridgeY - 11, PAL.mid0);
        pxRect(ctx, x + 8, bridgeY + 11, 3, gY - bridgeY - 11, PAL.mid0);
        for (let y = bridgeY + 14; y < gY - 10; y += 12) {
          pxLine(ctx, x + 2, y, x + 8, y + 10, PAL.mid1);
        }
      }

      // Mid-ground darker silo row behind the hero cluster
      for (let i = 0; i < 3; i += 1) {
        const bx = this.world.clusterX + 18 + i * 38 + px;
        const by = gY - 128;
        pxRect(ctx, bx, by, 26, 128, PAL.mid0);
        pxRect(ctx, bx + 20, by, 6, 128, PAL.mid1);
        pxRect(ctx, bx + 25, by, 1, 128, PAL.brown3);
        pxRect(ctx, bx + 2, by - 5, 22, 5, PAL.mid1);
      }
    }

    _drawSmokePuffs(ctx) {
      for (const s of this.smokePuffs) {
        const t = s.life / s.maxLife;
        const r = Math.max(1, Math.floor(s.r));
        const col = t < 0.25 ? PAL.steam2 : t < 0.55 ? PAL.steam1 : t < 0.8 ? PAL.mid2 : PAL.sky2;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.78;
        pxCircle(ctx, s.x, s.y, r, col);
        // Orange under-glow near chimney mouth
        if (t < 0.35) {
          pxCircle(ctx, s.x + 1, s.y + 1, Math.max(1, r - 2), PAL.orange4);
        }
        ctx.restore();
      }
    }

    _drawSunShafts(ctx) {
      ctx.save();
      const W = this.bufW;
      const gY = this.world.groundY;
      ctx.fillStyle = PAL.gold4;
      ctx.globalAlpha = 0.045;
      for (let i = 0; i < 3; i += 1) {
        const baseX = Math.floor(W * (0.48 + i * 0.14));
        ctx.beginPath();
        ctx.moveTo(baseX + 46, 0);
        ctx.lineTo(baseX + 76, 0);
        ctx.lineTo(baseX - 42, gY);
        ctx.lineTo(baseX - 88, gY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    _drawSteelScaffolding(ctx) {
      const w = this.world;
      const leftX = Math.max(8, w.towerX - 54);
      const rightX = Math.min(w.W - 8, w.stackCenterX + Math.floor(w.stackW * 0.55));

      // Vertical heavy iron support columns reaching up to mid deck
      const cols = [
        leftX,
        w.towerX - 6,
        w.clusterX - 6,
        w.clusterX + w.clusterW + 4,
        w.machineX + w.machineW + 4,
        rightX - 4,
      ];

      for (const x of cols) {
        pxRect(ctx, x, w.midDeckY, 3, w.groundY - w.midDeckY, PAL.iron1);
        pxRect(ctx, x + 2, w.midDeckY, 1, w.groundY - w.midDeckY, PAL.iron3);
      }

      // Diagonal X-bracing bays
      pxLine(ctx, leftX + 2, w.midDeckY + 2, w.towerX - 6, w.groundY - 2, PAL.iron2);
      pxLine(ctx, w.towerX - 6, w.midDeckY + 2, leftX + 2, w.groundY - 2, PAL.iron2);

      // Upper tower-to-silo gantry frame
      pxRect(ctx, w.towerX + w.towerW, w.upperDeckY, w.clusterX - (w.towerX + w.towerW) + w.clusterW + 8, 4, PAL.iron2);
      pxRect(ctx, w.towerX + w.towerW, w.upperDeckY, w.clusterX - (w.towerX + w.towerW) + w.clusterW + 8, 1, PAL.gold2);
    }

    _drawHeadhouseTower(ctx) {
      const { towerX: x, towerY: y, towerW: w, towerH: h, chimneyX, chimneyY } = this.world;

      // Industrial smokestack / exhaust flue rising from roof
      pxRect(ctx, chimneyX - 4, chimneyY, 8, y - chimneyY + 8, PAL.iron2);
      pxRect(ctx, chimneyX - 4, chimneyY, 2, y - chimneyY + 8, PAL.iron1);
      pxRect(ctx, chimneyX + 2, chimneyY, 2, y - chimneyY + 8, PAL.iron4);
      pxRect(ctx, chimneyX - 5, chimneyY, 10, 3, PAL.brown4);
      pxRect(ctx, chimneyX - 5, chimneyY + 12, 10, 2, PAL.iron4);

      // Pulsing orange aviation beacon on roof peak
      const beaconOn = Math.sin(this.time * 4.5) > -0.25;
      pxRect(ctx, x + w - 12, y - 16, 2, 16, PAL.iron4);
      if (beaconOn) {
        pxGlow(ctx, x + w - 11, y - 17, 13, PAL.orange3, 0.35);
        pxRect(ctx, x + w - 12, y - 19, 3, 3, PAL.orange4);
        pxDot(ctx, x + w - 11, y - 18, PAL.orange5);
      } else {
        pxRect(ctx, x + w - 12, y - 19, 3, 3, PAL.orange1);
      }

      // Main corrugated headhouse body
      pxRect(ctx, x, y, w, h, PAL.iron2);
      pxRect(ctx, x, y, 7, h, PAL.iron1); // deep left shadow
      pxRect(ctx, x + w - 6, y, 6, h, PAL.iron3); // warmer right side
      pxRect(ctx, x + w - 1, y, 1, h, PAL.gold3); // golden sunset rim highlight

      // Corrugated vertical steel ribs & weathered rust bands
      for (let rx = x + 8; rx < x + w - 6; rx += 5) {
        pxRect(ctx, rx, y + 6, 1, h - 10, PAL.iron1);
        pxRect(ctx, rx + 1, y + 6, 1, h - 10, PAL.iron3);
      }
      // Subtle weathered brown rust patches
      pxRect(ctx, x + 4, y + 36, 12, 8, PAL.brown2);
      pxRect(ctx, x + w - 16, y + 68, 12, 10, PAL.brown2);
      pxRect(ctx, x + 8, y + 104, 18, 6, PAL.brown2);

      // Stepped sloped roof hood
      pxRect(ctx, x - 3, y, w + 6, 5, PAL.iron4);
      pxRect(ctx, x - 3, y, w + 6, 1, PAL.gold3);
      pxRect(ctx, x + 6, y - 7, w - 12, 7, PAL.iron3);
      pxRect(ctx, x + 5, y - 8, w - 10, 2, PAL.brown4);
      pxRect(ctx, x + 5, y - 8, w - 10, 1, PAL.gold4);

      // Upper glowing header sign plate (dark iron + warm amber strip)
      pxRect(ctx, x + 6, y + 11, w - 12, 10, PAL.iron0);
      pxRect(ctx, x + 7, y + 12, w - 14, 8, PAL.brown1);
      pxText(ctx, "ELV-1", x + Math.floor(w * 0.5), y + 14, PAL.gold4, "center");

      // Multi-story glowing industrial mullion windows
      const winRows = [y + 30, y + 54, y + 84, y + 116];
      winRows.forEach((wy, rIdx) => {
        const winCount = rIdx === 0 ? 3 : 2;
        const winW = rIdx === 0 ? 9 : 13;
        const gap = Math.floor((w - 14 - winCount * winW) / Math.max(1, winCount - 1));
        for (let i = 0; i < winCount; i += 1) {
          const wx = x + 7 + i * (winW + gap);
          const lit = !((rIdx === 2 && i === 0) || (rIdx === 1 && i === 1 && Math.sin(this.time * 9) > 0.92));
          pxRect(ctx, wx - 1, wy - 1, winW + 2, 11, PAL.iron0);
          if (lit) {
            pxRect(ctx, wx, wy, winW, 9, PAL.orange2);
            pxRect(ctx, wx + 1, wy + 1, winW - 2, 6, PAL.orange4);
            pxRect(ctx, wx + 1, wy + 1, Math.max(2, winW - 4), 3, PAL.gold5);
            // Mullion bars
            pxRect(ctx, wx + Math.floor(winW * 0.5), wy, 1, 9, PAL.iron1);
            pxRect(ctx, wx, wy + 4, winW, 1, PAL.iron1);
            pxGlow(ctx, wx + Math.floor(winW * 0.5), wy + 4, 14, PAL.orange3, 0.16);
          } else {
            pxRect(ctx, wx, wy, winW, 9, PAL.iron1);
            pxRect(ctx, wx + 1, wy + 1, winW - 2, 2, PAL.iron2);
          }
        }
      });

      // Vertical elevator bucket leg shaft bolted on tower's outer left side
      const legX = x - 8;
      pxRect(ctx, legX, y + 18, 6, h - 22, PAL.brown2);
      pxRect(ctx, legX, y + 18, 2, h - 22, PAL.brown1);
      pxRect(ctx, legX + 5, y + 18, 1, h - 22, PAL.brown4);
      for (let ry = y + 22; ry < y + h - 8; ry += 10) {
        pxRect(ctx, legX - 1, ry, 8, 2, PAL.iron4);
      }

      // Riveted horizontal structural bands
      for (const bandY of [y + 25, y + 46, y + 75, y + 105, y + 138]) {
        pxRect(ctx, x, bandY, w, 2, PAL.iron0);
        pxRect(ctx, x, bandY + 1, w, 1, PAL.iron4);
      }

      // Roofline pulley hoist crane jutting right toward the silo gallery
      const craneY = y + 8;
      pxRect(ctx, x + w, craneY, 18, 3, PAL.iron3);
      pxRect(ctx, x + w, craneY, 18, 1, PAL.gold3);
      pxLine(ctx, x + w, craneY + 12, x + w + 14, craneY + 2, PAL.iron4);
      const sway = Math.round(Math.sin(this.time * 1.4) * 1.5);
      pxLine(ctx, x + w + 16, craneY + 3, x + w + 16 + sway, craneY + 20, PAL.iron5);
      pxRect(ctx, x + w + 15 + sway, craneY + 20, 3, 3, PAL.gold3);
    }

    _drawPipeNetwork(ctx) {
      const w = this.world;
      const first = this.silos[0].rect;
      const last = this.silos[this.silos.length - 1].rect;

      // Overhead intake manifold spanning from headhouse across all silo tops
      const topPipeY = w.siloTopY - 18;
      const startX = w.towerX + w.towerW - 2;
      const endX = last.x + Math.floor(last.w * 0.5) + 4;
      this._drawPipeH(ctx, startX, topPipeY, endX - startX, 6, true);

      // Elbow drops into each silo dome
      for (const s of this.silos) {
        const cx = s.rect.x + Math.floor(s.rect.w * 0.5);
        this._drawPipeV(ctx, cx - 2, topPipeY + 4, 10, 5);
        // Orange valve wheel
        pxRect(ctx, cx + 3, topPipeY + 6, 4, 2, PAL.orange2);
        pxDot(ctx, cx + 4, topPipeY + 5, PAL.orange4);
      }

      // Lower glowing thermal collection manifold behind the silos
      const heatPipeY = w.siloTopY + Math.floor(w.siloH * 0.72);
      this._drawPipeH(ctx, w.towerX + w.towerW - 4, heatPipeY, last.x + last.w - (w.towerX + w.towerW) + 28, 7, false);

      // Animated glowing orange thermal sight-glass pulses inside lower pipe
      const pipeLen = last.x + last.w - w.towerX;
      for (let i = 0; i < 6; i += 1) {
        const t = ((this.time * 0.35 + i / 6) % 1);
        const gx = Math.floor(w.towerX + w.towerW + t * (pipeLen - 30));
        pxRect(ctx, gx, heatPipeY + 2, 7, 3, PAL.orange3);
        pxRect(ctx, gx + 1, heatPipeY + 2, 4, 2, PAL.gold4);
      }

      // Vertical steam riser pipe on right side feeding into boiler machinery
      const riserX = last.x + last.w + 14;
      this._drawPipeV(ctx, riserX, heatPipeY, w.machineY + 8 - heatPipeY, 6);
      pxRect(ctx, riserX - 1, heatPipeY - 1, 8, 9, PAL.iron4);
      pxRect(ctx, riserX, heatPipeY, 6, 7, PAL.iron2);

      // Overhead transfer pipe from headhouse left side to lower furnace
      const leftDropX = w.towerX - 24;
      this._drawPipeH(ctx, leftDropX, w.midDeckY - 22, 26, 5, false);
      this._drawPipeV(ctx, leftDropX, w.midDeckY - 22, w.furnaceY - (w.midDeckY - 22) + 8, 5);
    }

    _drawPipeH(ctx, x, y, len, h, isBrass) {
      pxRect(ctx, x, y, len, h, isBrass ? PAL.brown2 : PAL.iron2);
      pxRect(ctx, x, y + 1, len, 1, isBrass ? PAL.gold3 : PAL.iron5);
      pxRect(ctx, x, y + 2, len, 1, isBrass ? PAL.gold2 : PAL.iron4);
      pxRect(ctx, x, y + h - 1, len, 1, PAL.iron0);
      // Flanged collars
      for (let fx = x + 10; fx < x + len - 6; fx += 24) {
        pxRect(ctx, fx, y - 1, 3, h + 2, isBrass ? PAL.brown4 : PAL.iron4);
        pxRect(ctx, fx + 1, y - 1, 1, h + 2, isBrass ? PAL.gold4 : PAL.iron5);
      }
    }

    _drawPipeV(ctx, x, y, len, w) {
      pxRect(ctx, x, y, w, len, PAL.iron2);
      pxRect(ctx, x, y, 1, len, PAL.iron0);
      pxRect(ctx, x + 1, y, 1, len, PAL.iron4);
      pxRect(ctx, x + w - 2, y, 1, len, PAL.iron5);
      pxRect(ctx, x + w - 1, y, 1, len, PAL.gold2);
      for (let fy = y + 8; fy < y + len - 6; fy += 18) {
        pxRect(ctx, x - 1, fy, w + 2, 2, PAL.iron4);
      }
    }

    _drawSilo(ctx, silo, isHovered) {
      const { x, y, w, h } = silo.rect;
      const heatRatio = clamp(silo.heat / 100, 0, 1);
      const isHot = heatRatio > 0.72;

      // Cylindrical conical hopper roof
      const domeH = 11;
      for (let row = 0; row < domeH; row += 1) {
        const frac = row / (domeH - 1);
        const rw = Math.floor(8 + frac * (w - 6));
        const rx = x + Math.floor((w - rw) * 0.5);
        const ry = y - domeH + row;
        pxRect(ctx, rx, ry, rw, 1, PAL.iron3);
        pxRect(ctx, rx, ry, Math.max(2, Math.floor(rw * 0.25)), 1, PAL.iron1);
        pxRect(ctx, rx + rw - Math.max(2, Math.floor(rw * 0.28)), ry, Math.max(2, Math.floor(rw * 0.28)), 1, PAL.brown4);
        pxDot(ctx, rx + rw - 1, ry, isHovered ? PAL.gold5 : PAL.gold3);
      }
      // Roof apex vent cap
      pxRect(ctx, x + Math.floor(w * 0.5) - 3, y - domeH - 3, 6, 3, PAL.iron4);
      pxRect(ctx, x + Math.floor(w * 0.5) - 4, y - domeH - 4, 8, 1, PAL.gold3);

      // Shadowed cylindrical body
      pxRect(ctx, x, y, w, h, PAL.iron2);
      pxRect(ctx, x, y, Math.floor(w * 0.22), h, PAL.iron1); // deep shadow left
      pxRect(ctx, x + Math.floor(w * 0.68), y, Math.floor(w * 0.24), h, PAL.iron3); // lit side
      pxRect(ctx, x + Math.floor(w * 0.84), y, Math.floor(w * 0.12), h, PAL.brown4); // warm bounce
      pxRect(ctx, x + w - 1, y, 1, h, isHovered ? PAL.gold5 : PAL.gold3); // golden rim highlight

      // Riveted horizontal hoop bands
      for (let by = y + 12; by < y + h - 4; by += 14) {
        pxRect(ctx, x - 1, by, w + 2, 2, PAL.iron0);
        pxRect(ctx, x - 1, by, w + 2, 1, PAL.iron4);
        pxDot(ctx, x + 2, by, PAL.gold2);
        pxDot(ctx, x + w - 3, by, PAL.gold3);
      }

      // Integrated thermopile cutaway sight-glass chamber showing live heat & grain
      const gx = x + 6;
      const gw = w - 12;
      const gy = y + 16;
      const gh = h - 38;
      pxRect(ctx, gx - 1, gy - 1, gw + 2, gh + 2, PAL.iron0);
      pxRect(ctx, gx, gy, gw, gh, PAL.brown0);

      const fillH = Math.floor(gh * heatRatio);
      const fillY = gy + gh - fillH;
      if (fillH > 0) {
        for (let py = fillY; py < gy + gh; py += 1) {
          const depth = (py - fillY) / Math.max(1, fillH);
          let col;
          if (isHot) {
            col = depth < 0.2 ? PAL.gold4 : depth < 0.5 ? PAL.orange3 : depth < 0.8 ? PAL.orange2 : PAL.orange1;
          } else {
            col = depth < 0.2 ? PAL.gold5 : depth < 0.5 ? PAL.gold3 : depth < 0.8 ? PAL.gold2 : PAL.brown3;
          }
          pxRect(ctx, gx, py, gw, 1, col);
          // Pixelated grain speckle
          if (py % 2 === 0) {
            for (let sx = gx + 1; sx < gx + gw - 1; sx += 3) {
              if (hash2(sx, py) > 0.55) {
                pxDot(ctx, sx, py, isHot ? PAL.orange4 : PAL.gold4);
              }
            }
          }
        }

        // Subtle animated glowing core pulse
        const glowAlpha = 0.14 + Math.sin(silo.pulse) * 0.06 + (isHot ? 0.14 : 0);
        pxGlow(ctx, x + Math.floor(w * 0.5), fillY + Math.floor(fillH * 0.4), Math.floor(w * 0.55), isHot ? PAL.orange3 : PAL.gold3, glowAlpha);
      }

      // Thermopile horizontal copper coil bars crossing sight-glass
      for (let cy = gy + 9; cy < gy + gh - 4; cy += 10) {
        pxRect(ctx, gx, cy, gw, 1, isHot ? PAL.orange4 : PAL.brown4);
      }

      // Vent flash cooling shimmer
      if (silo.flash > 0) {
        ctx.save();
        ctx.globalAlpha = silo.flash * 0.55;
        pxRect(ctx, gx, gy, gw, gh, PAL.cool1);
        ctx.restore();
      }

      // Hover highlight frame for interactive selection
      if (isHovered) {
        ctx.fillStyle = PAL.gold4;
        pxRect(ctx, x - 1, y - 1, w + 2, 1, PAL.gold4);
        pxRect(ctx, x - 1, y + h, w + 2, 1, PAL.gold4);
        pxRect(ctx, x - 1, y, 1, h, PAL.gold4);
        pxRect(ctx, x + w, y, 1, h, PAL.gold4);
      }

      // Side maintenance ladder
      const lx = x + w - 4;
      for (let ly = y + 6; ly < y + h - 4; ly += 5) {
        pxRect(ctx, lx - 3, ly, 4, 1, PAL.iron5);
      }
      pxRect(ctx, lx - 3, y + 4, 1, h - 8, PAL.iron3);
      pxRect(ctx, lx, y + 4, 1, h - 8, PAL.iron5);

      // Structural I-beam legs anchoring the silo hopper solidly onto foundation
      const gY = this.world.groundY;
      pxRect(ctx, x + 2, y + h, 3, gY - (y + h), PAL.iron1);
      pxRect(ctx, x + 3, y + h, 1, gY - (y + h), PAL.iron3);
      pxRect(ctx, x + w - 5, y + h, 3, gY - (y + h), PAL.iron1);
      pxRect(ctx, x + w - 3, y + h, 1, gY - (y + h), PAL.iron4);

      // Tapered concrete/iron discharge hopper cone below silo
      for (let row = 0; row < 12; row += 1) {
        const inset = Math.floor((row / 12) * (w * 0.3));
        pxRect(ctx, x + inset, y + h + row, w - inset * 2, 1, PAL.iron1);
        pxRect(ctx, x + inset + 2, y + h + row, Math.max(2, w - inset * 2 - 4), 1, PAL.iron2);
        pxDot(ctx, x + w - inset - 1, y + h + row, PAL.brown4);
      }

      // Crisp pixel temperature readout & bin label
      const tempC = Math.round(lerp(this.ambientTempC, this.maxTempC, heatRatio));
      pxRect(ctx, x + 4, y + h - 18, w - 8, 9, PAL.iron0);
      pxText(
        ctx,
        `${tempC}°C`,
        x + Math.floor(w * 0.5),
        y + h - 16,
        isHot ? PAL.orange4 : PAL.gold4,
        "center"
      );
      pxText(
        ctx,
        silo.label,
        x + Math.floor(w * 0.5),
        y + h - 7,
        isHovered ? PAL.gold5 : PAL.steam2,
        "center",
        PAL.iron0
      );
    }

    _drawChutesAndGrainStreams(ctx) {
      const w = this.world;

      // Primary angled gravity chute from silos directly down above the golden grain stack
      const x0 = w.chuteStartX;
      const y0 = w.chuteStartY;
      const x1 = w.chuteEndX;
      const y1 = w.chuteEndY;

      // Shadow underside
      pxLine(ctx, x0, y0 + 5, x1, y1 + 5, PAL.iron0, 3);
      // Chute steel trough
      pxLine(ctx, x0, y0, x1, y1, PAL.iron3, 5);
      pxLine(ctx, x0, y0 + 1, x1, y1 + 1, PAL.brown3, 3);
      // Sunlit golden rim on top edge of chute
      pxLine(ctx, x0, y0 - 1, x1, y1 - 1, PAL.gold3, 1);

      // Chute support truss brackets
      const midX = Math.floor((x0 + x1) * 0.5);
      const midY = Math.floor((y0 + y1) * 0.5);
      pxRect(ctx, midX, midY + 4, 2, w.midDeckY - midY - 4, PAL.iron2);

      // Rectangular discharge spout nozzle
      pxRect(ctx, x1 - 4, y1 - 2, 10, 8, PAL.iron4);
      pxRect(ctx, x1 - 5, y1 + 5, 12, 3, PAL.brown4);
      pxRect(ctx, x1 - 3, y1 + 7, 8, 1, PAL.orange4);

      // Secondary chute running from headhouse down toward lower right feed hopper
      const firstSilo = this.silos[0];
      if (firstSilo) {
        pxLine(ctx, w.towerX + w.towerW - 2, w.towerY + 70, firstSilo.rect.x + 2, firstSilo.rect.y + 42, PAL.iron4, 4);
        pxLine(ctx, w.towerX + w.towerW - 2, w.towerY + 69, firstSilo.rect.x + 2, firstSilo.rect.y + 41, PAL.gold3, 1);
      }

      // Animated cascading golden grain stream falling onto stack peak (suppressed in tutorial!)
      if (!this.disableMovingMachinery) {
        const streamBottomY = w.stackBaseY - w.stackH + 6;
        const streamX = x1 + 1;

        for (let sy = y1 + 8; sy < streamBottomY; sy += 1) {
          const wobble = Math.round(Math.sin(sy * 0.35 - this.time * 16) * 0.6);
          pxRect(ctx, streamX + wobble - 1, sy, 3, 1, sy % 3 === 0 ? PAL.gold4 : PAL.gold3);
        }
        for (const g of this.chuteGrains) {
          const gy = Math.floor(lerp(y1 + 8, streamBottomY + 2, g.t));
          const gx = Math.floor(streamX + g.jitter * (0.4 + g.t * 1.1));
          pxDot(ctx, gx, gy, g.t > 0.8 ? PAL.gold5 : PAL.gold4);
        }
        pxGlow(ctx, streamX, streamBottomY, 10, PAL.gold4, 0.25);
      }
    }

    _drawFoundationAndFurnace(ctx) {
      const w = this.world;
      const gY = w.groundY;
      const groundH = w.H - gY;

      // Weathered brick / dark iron retaining wall & heavy concrete floor
      pxRect(ctx, 0, gY, w.W, groundH, PAL.iron1);
      pxRect(ctx, 0, gY, w.W, 3, PAL.iron4);
      pxRect(ctx, 0, gY, w.W, 1, PAL.gold3);

      // Subtle brickwork pattern across retaining foundation
      for (let by = gY + 6; by < w.H; by += 6) {
        pxRect(ctx, 0, by, w.W, 1, PAL.iron0);
        const off = ((by - gY) / 6) % 2 === 0 ? 0 : 7;
        for (let bx = off; bx < w.W; bx += 14) {
          pxRect(ctx, bx, by - 5, 1, 5, PAL.iron0);
          if (hash2(bx, by) > 0.72) {
            pxRect(ctx, bx + 1, by - 5, 12, 4, PAL.brown1);
          }
        }
      }

      // Scattered golden grain spills along the foundation floor
      for (let sx = w.stackCenterX - w.stackW * 0.65; sx < w.stackCenterX + w.stackW * 0.6; sx += 3) {
        if (hash2(sx | 0, gY) > 0.45) {
          pxRect(ctx, sx, gY + 1, 2, 1, PAL.gold3);
        }
      }

        // Left-side Glowing Orange Thermopile Furnace / Firebox Unit (only when space allows)
      if (w.furnaceX + 44 <= w.towerX) {
        const fx = w.furnaceX;
        const fy = w.furnaceY;
        const fw = 42;
        const fh = 40;
        pxRect(ctx, fx, fy, fw, fh, PAL.iron2);
        pxRect(ctx, fx, fy, 4, fh, PAL.iron1);
        pxRect(ctx, fx + fw - 4, fy, 4, fh, PAL.iron3);
        pxRect(ctx, fx - 2, fy, fw + 4, 3, PAL.brown4);
        pxRect(ctx, fx - 2, fy, fw + 4, 1, PAL.gold3);

        // Arched furnace firebox glowing brightly with animated embers
        const boxX = fx + 9;
        const boxY = fy + 13;
        const boxW = 24;
        const boxH = 19;
        const flicker = Math.sin(this.time * 11) * 0.08 + Math.sin(this.time * 23) * 0.05;
        pxGlow(ctx, boxX + 12, boxY + 10, 34, PAL.orange3, 0.34 + flicker);
        pxRect(ctx, boxX - 2, boxY - 2, boxW + 4, boxH + 3, PAL.iron0);
        pxRect(ctx, boxX, boxY, boxW, boxH, PAL.orange1);
        pxRect(ctx, boxX + 2, boxY + 3, boxW - 4, boxH - 4, PAL.orange2);
        pxRect(ctx, boxX + 4, boxY + 6, boxW - 8, boxH - 8, PAL.orange3);
        pxRect(ctx, boxX + 6, boxY + 9, boxW - 12, boxH - 12, PAL.orange4);
        pxRect(ctx, boxX + 8, boxY + 11, boxW - 16, 4, PAL.gold5);

        // Heavy cast-iron grate bars across the glowing furnace mouth
        for (let gx = boxX + 3; gx < boxX + boxW - 1; gx += 5) {
          pxRect(ctx, gx, boxY, 2, boxH, PAL.iron1);
        }
        // Small furnace exhaust vent & pressure dial
        pxRect(ctx, fx + 15, fy + 5, 12, 5, PAL.iron0);
        pxRect(ctx, fx + 16, fy + 6, 4 + Math.floor(Math.abs(Math.sin(this.time * 2)) * 6), 3, PAL.orange4);
      }
    }

    _drawTerracedPlatforms(ctx) {
      const w = this.world;

      // Upper catwalk bridge spanning across the tops of all silos
      const upStart = w.towerX + w.towerW - 2;
      const lastSilo = this.silos[this.silos.length - 1];
      const upEnd = lastSilo ? lastSilo.rect.x + lastSilo.rect.w + 8 : w.clusterX + w.clusterW + 8;
      this._drawCatwalkDeck(ctx, upStart, w.upperDeckY, upEnd - upStart, true);

      // Silo mid-gallery platform (connects smoothly to sloped chute & upper catwalk)
      this._drawCatwalkDeck(ctx, w.clusterX - 12, w.siloGalleryY, w.clusterW + 24, true);

      // Headhouse crosswalk bridge linking mid-left deck across tower front to mid-right deck
      this._drawCatwalkDeck(ctx, w.towerX + 4, w.midDeckY, Math.max(20, w.clusterX - w.towerX + 4), true);

      // Left step platform (28px above floor — simple climbing pathway!)
      this._drawCatwalkDeck(ctx, w.leftStepX, w.groundY - 28, 32, false);
      pxRect(ctx, w.leftStepX + 2, w.groundY - 24, 2, 24, PAL.iron1);
      pxRect(ctx, w.leftStepX + 28, w.groundY - 24, 2, 24, PAL.iron1);

      // Center courtyard hop platform bridging ground to mid-right gallery
      if (w.midStepX !== undefined) {
        this._drawCatwalkDeck(ctx, w.midStepX, w.groundY - 28, 36, false);
        pxRect(ctx, w.midStepX + 2, w.groundY - 24, 2, 24, PAL.iron1);
        pxRect(ctx, w.midStepX + 32, w.groundY - 24, 2, 24, PAL.iron1);
      }

      // East access step platform linking boiler side smoothly toward grain stack
      if (w.rightStepX !== undefined) {
        this._drawCatwalkDeck(ctx, w.rightStepX, w.groundY - 26, 24, false);
        pxRect(ctx, w.rightStepX + 2, w.groundY - 22, 2, 22, PAL.iron1);
        pxRect(ctx, w.rightStepX + 20, w.groundY - 22, 2, 22, PAL.iron1);
      }

      // Expanded Level 2 & 3 complex multi-tier balconies, skybridge & west intake chute
      if (w.hasExpandedPaths) {
        if (w.westBalcony) {
          const b = w.westBalcony;
          this._drawCatwalkDeck(ctx, b.x, b.y, b.w, true);
          pxRect(ctx, b.x + 2, b.y + 4, 2, w.midDeckY - (b.y + 4), PAL.iron1);
          pxRect(ctx, b.x + b.w - 4, b.y + 4, 2, w.midDeckY - (b.y + 4), PAL.iron1);
        }
        if (w.eastLedge) {
          const e = w.eastLedge;
          this._drawCatwalkDeck(ctx, e.x, e.y, e.w, true);
          pxRect(ctx, e.x + 2, e.y + 4, 2, w.midDeckY - (e.y + 4), PAL.iron1);
          pxRect(ctx, e.x + e.w - 4, e.y + 4, 2, w.groundY - (e.y + 4), PAL.iron1);
        }
        if (w.upperSkybridge) {
          const sk = w.upperSkybridge;
          this._drawCatwalkDeck(ctx, sk.x, sk.y, sk.w, true);
          pxRect(ctx, sk.x + 4, sk.y + 4, 2, w.westBalcony.y - (sk.y + 4), PAL.iron2);
        }
        if (w.westChute) {
          const wc = w.westChute;
          pxLine(ctx, wc.x0, wc.y0 + 3, wc.x1, wc.y1 + 3, PAL.iron0, 3);
          pxLine(ctx, wc.x0, wc.y0, wc.x1, wc.y1, PAL.iron3, 4);
          pxLine(ctx, wc.x0, wc.y0 - 1, wc.x1, wc.y1 - 1, PAL.gold3, 1);
        }
      }

      // Mid terrace platform running left-to-right across the complex
      const midLeftStart = Math.max(w.wallW, w.towerX - 56);
      const midLeftEnd = w.towerX + 2;
      this._drawCatwalkDeck(ctx, midLeftStart, w.midDeckY, midLeftEnd - midLeftStart, true);

      const midRightStart = w.clusterX - 4;
      const midRightEnd = w.machineX + w.machineW + 14;
      this._drawCatwalkDeck(ctx, midRightStart, w.midDeckY, midRightEnd - midRightStart, true);

      // Wooden vertical ladders connecting terraces
      this._drawLadder(ctx, midLeftStart + 12, w.midDeckY, w.groundY - w.midDeckY);
      this._drawLadder(ctx, w.clusterX + w.clusterW + 5, w.midDeckY, w.groundY - w.midDeckY);

      // Industrial wooden crates, grain sacks & barrels on mid-left terrace
      const deckY = w.midDeckY;
      // Barrel
      pxRect(ctx, midLeftStart + 26, deckY - 12, 9, 12, PAL.brown3);
      pxRect(ctx, midLeftStart + 26, deckY - 10, 9, 1, PAL.iron4);
      pxRect(ctx, midLeftStart + 26, deckY - 3, 9, 1, PAL.iron4);
      pxRect(ctx, midLeftStart + 33, deckY - 12, 2, 12, PAL.brown4);
      // Crate
      pxRect(ctx, midLeftStart + 38, deckY - 10, 11, 10, PAL.brown2);
      pxLine(ctx, midLeftStart + 38, deckY - 10, midLeftStart + 48, deckY - 1, PAL.brown4);
      pxRect(ctx, midLeftStart + 38, deckY - 10, 11, 1, PAL.gold2);

      // Control console box on right side of mid deck with blinking amber indicators
      const conX = midRightEnd - 22;
      pxRect(ctx, conX, deckY - 14, 16, 14, PAL.iron2);
      pxRect(ctx, conX, deckY - 14, 16, 2, PAL.iron4);
      pxRect(ctx, conX + 2, deckY - 11, 12, 5, PAL.iron0);
      pxDot(ctx, conX + 4, deckY - 9, Math.sin(this.time * 5) > 0 ? PAL.orange4 : PAL.orange1);
      pxDot(ctx, conX + 7, deckY - 9, PAL.gold4);
      pxDot(ctx, conX + 10, deckY - 9, Math.cos(this.time * 3) > 0 ? PAL.cool1 : PAL.iron3);

      // Hanging caged glowing orange industrial lanterns under the terraces
      const lanterns = [
        { x: midLeftStart + 20, y: w.midDeckY + 8 },
        { x: w.clusterX + 16, y: w.midDeckY + 8 },
        { x: w.clusterX + w.clusterW - 14, y: w.midDeckY + 8 },
        { x: w.machineX + 24, y: w.midDeckY + 8 },
        { x: w.towerX + w.towerW + 18, y: w.upperDeckY + 8 },
      ];
      for (let i = 0; i < lanterns.length; i += 1) {
        const l = lanterns[i];
        const sway = Math.round(Math.sin(this.time * 1.9 + i * 1.3) * 0.7);
        const lx = l.x + sway;
        const ly = l.y;
        pxRect(ctx, l.x, l.y - 5, 1, 5, PAL.iron0);
        pxGlow(ctx, lx, ly + 2, 18, PAL.orange3, 0.24 + Math.sin(this.time * 6 + i) * 0.03);
        pxRect(ctx, lx - 2, ly, 5, 1, PAL.iron4);
        pxRect(ctx, lx - 1, ly + 1, 3, 3, PAL.orange4);
        pxDot(ctx, lx, ly + 2, PAL.gold5);
      }
    }

    _drawCatwalkDeck(ctx, x, y, width, withRail) {
      // Steel deck beam + warm wooden top plank edge
      pxRect(ctx, x, y, width, 4, PAL.iron2);
      pxRect(ctx, x, y, width, 1, PAL.gold2);
      pxRect(ctx, x, y + 3, width, 1, PAL.iron0);
      // Perforated grating ticks
      for (let gx = x + 3; gx < x + width - 2; gx += 4) {
        pxDot(ctx, gx, y + 2, PAL.iron4);
      }
      if (withRail) {
        pxRect(ctx, x, y - 9, width, 1, PAL.iron4);
        pxRect(ctx, x, y - 5, width, 1, PAL.iron3);
        for (let px = x; px <= x + width; px += 12) {
          pxRect(ctx, px, y - 9, 1, 9, PAL.iron4);
        }
      }
    }

    _drawLadder(ctx, x, y, h) {
      pxRect(ctx, x, y, 1, h, PAL.brown4);
      pxRect(ctx, x + 5, y, 1, h, PAL.gold2);
      for (let ry = y + 3; ry < y + h - 2; ry += 5) {
        pxRect(ctx, x + 1, ry, 4, 1, PAL.iron5);
      }
    }

    _drawMachinery(ctx) {
      const w = this.world;
      const mx = w.machineX;
      const my = w.machineY;
      const gY = w.groundY;

      // Boiler & rotary turbine housing right next to hero silos
      pxRect(ctx, mx, my + 8, 42, 38, PAL.iron2);
      pxRect(ctx, mx, my + 8, 5, 38, PAL.iron1);
      pxRect(ctx, mx + 36, my + 8, 6, 38, PAL.iron3);
      pxRect(ctx, mx - 2, my + 6, 46, 3, PAL.brown4);
      pxRect(ctx, mx - 2, my + 6, 46, 1, PAL.gold3);

      // Cylindrical brass boiler pressure tank perched on top
      pxRect(ctx, mx + 6, my - 4, 28, 11, PAL.brown3);
      pxRect(ctx, mx + 6, my - 3, 28, 2, PAL.gold3);
      pxRect(ctx, mx + 6, my + 5, 28, 2, PAL.brown1);

      // Analog pressure dial with oscillating orange needle
      pxCircle(ctx, mx + 20, my + 2, 4, PAL.iron0);
      pxCircle(ctx, mx + 20, my + 2, 3, PAL.steam3);
      const needleA = -Math.PI * 0.8 + (Math.sin(this.time * 2.4) * 0.5 + 0.5) * Math.PI * 0.9;
      pxLine(
        ctx,
        mx + 20,
        my + 2,
        Math.round(mx + 20 + Math.cos(needleA) * 2.5),
        Math.round(my + 2 + Math.sin(needleA) * 2.5),
        PAL.orange2
      );

      // Interlocking industrial gears (static in controlled tutorial level!)
      const gearT = this.disableMovingMachinery ? 0 : this.time;
      pxGear(ctx, mx + 14, my + 28, 9, 8, gearT * 1.4, PAL.iron1, PAL.iron3, PAL.gold2);
      pxGear(ctx, mx + 28, my + 33, 6, 6, -gearT * 2.1 + 0.4, PAL.iron1, PAL.brown4, PAL.gold3);

      // Horizontal belt conveyor carrying golden grain toward the stack
      const convX0 = w.machineX + w.machineW - 2;
      const convX1 = w.stackCenterX - Math.floor(w.stackW * 0.24);
      const convY = gY - 12;
      if (convX1 - convX0 > 12) {
        pxRect(ctx, convX0, convY, convX1 - convX0, 5, PAL.iron2);
        pxRect(ctx, convX0, convY, convX1 - convX0, 1, PAL.iron5);
        pxRect(ctx, convX0, convY + 4, convX1 - convX0, 1, PAL.iron0);

        // Moving grain mounds / auger belt omitted during calm tutorial mode
        if (!this.disableMovingMachinery) {
          for (let gx = 0; gx < convX1 - convX0 - 6; gx += 11) {
            const mxPos = convX0 + ((gx + Math.floor(this.time * 24)) % (convX1 - convX0 - 4));
            pxRect(ctx, mxPos, convY - 2, 6, 2, PAL.gold3);
            pxRect(ctx, mxPos + 1, convY - 3, 4, 1, PAL.gold4);
          }
        }

        // Conveyor support legs & end rollers
        for (let lx = convX0 + 10; lx < convX1; lx += 22) {
          pxRect(ctx, lx, convY + 5, 2, gY - (convY + 5), PAL.iron1);
        }
        pxCircle(ctx, convX0, convY + 2, 3, PAL.iron4);
        pxCircle(ctx, convX1, convY + 2, 3, PAL.iron4);
        pxDot(ctx, convX0, convY + 2, PAL.orange4);
        pxDot(ctx, convX1, convY + 2, PAL.orange4);
      }
    }

    _drawGrainStack(ctx) {
      const { stackCenterX: cx, stackBaseY: by, stackW: sw, stackH: sh } = this.world;
      const halfW = Math.floor(sw * 0.5);

      // Soft warm glow radiated off the sunlit golden grain mound
      pxGlow(ctx, cx, by - Math.floor(sh * 0.45), Math.floor(sw * 0.55), PAL.gold3, 0.14);

      // Organic sculpted pixel pyramid of golden grain
      for (let py = 0; py < sh; py += 1) {
        const t = py / sh; // 0 apex -> 1 base
        const halfSpan = Math.floor(halfW * Math.pow(t, 0.86) + (Math.sin(t * 7.5) * 1.4));
        const left = cx - halfSpan;
        const right = cx + halfSpan;
        const y = by - sh + py;

        for (let px = left; px <= right; px += 1) {
          const nx = (px - cx) / Math.max(1, halfSpan); // -1 left .. +1 right
          const grainNoise = hash2(px, y);
          // Warm directional light from upper-right sunset
          const light = nx * 0.52 + (1 - t) * 0.48 + (grainNoise - 0.5) * 0.24;

          let col;
          if (light > 0.62) col = PAL.gold5;
          else if (light > 0.34) col = PAL.gold4;
          else if (light > 0.04) col = PAL.gold3;
          else if (light > -0.26) col = PAL.gold2;
          else if (light > -0.52) col = PAL.gold1;
          else col = PAL.gold0;

          pxDot(ctx, px, y, col);
        }

        // Subtle glittering highlight right on the sunlit upper-right slope
        if (py > 2 && py < sh - 2) {
          pxDot(ctx, right, y, PAL.gold5);
          if (py % 3 === 0) pxDot(ctx, right - 1, y, PAL.gold4);
        }
      }

      // Timber retaining plank boards bracketing the base of the grain pile
      pxRect(ctx, cx - halfW - 3, by - 9, 4, 9, PAL.brown2);
      pxRect(ctx, cx - halfW - 2, by - 9, 2, 9, PAL.brown4);
      pxRect(ctx, cx + halfW - 1, by - 9, 4, 9, PAL.brown2);
      pxRect(ctx, cx + halfW, by - 9, 2, 9, PAL.brown4);

      // Stacked burlap grain sacks leaning neatly on the sunlit right edge of the mound
      const sackX = Math.min(this.bufW - this.world.wallW - 14, cx + halfW + 4);
      if (sackX + 13 <= this.bufW - this.world.wallW) {
        pxRect(ctx, sackX, by - 7, 13, 7, PAL.brown3);
        pxRect(ctx, sackX + 2, by - 6, 9, 4, PAL.gold2);
        pxRect(ctx, sackX + 2, by - 13, 10, 6, PAL.brown4);
        pxRect(ctx, sackX + 4, by - 12, 6, 3, PAL.gold3);
      }
    }

    _drawElevatedGrainFloors(ctx) {
      const w = this.world;
      const gY = w.groundY;

      // Tiered timber-and-steel elevated grain decks embedded cleanly in the grain pile
      const decks = [
        {
          x: Math.max(w.wallW, w.stackCenterX - Math.floor(w.grainFloor1W * 0.5)),
          y: w.grainFloor1Y,
          w: Math.min(w.grainFloor1W, w.W - w.wallW - Math.max(w.wallW, w.stackCenterX - Math.floor(w.grainFloor1W * 0.5))),
        },
        {
          x: w.stackCenterX - Math.floor(w.grainFloor2W * 0.5),
          y: w.grainFloor2Y,
          w: w.grainFloor2W,
        },
      ];

      for (const d of decks) {
        // Timber support posts down to the foundation floor
        pxRect(ctx, d.x + 2, d.y + 4, 2, gY - (d.y + 4), PAL.brown1);
        pxRect(ctx, d.x + d.w - 4, d.y + 4, 2, gY - (d.y + 4), PAL.brown1);
        // Solid plank floor with golden top highlight
        pxRect(ctx, d.x, d.y, d.w, 4, PAL.brown3);
        pxRect(ctx, d.x, d.y, d.w, 1, PAL.gold4);
        pxRect(ctx, d.x, d.y + 3, d.w, 1, PAL.brown0);
        // Riveted corner brackets
        pxRect(ctx, d.x, d.y, 2, 4, PAL.iron4);
        pxRect(ctx, d.x + d.w - 2, d.y, 2, 4, PAL.iron4);
        for (let px = d.x + 6; px < d.x + d.w - 4; px += 8) {
          pxDot(ctx, px, d.y + 2, PAL.gold2);
        }
      }
    }

    _drawBoundaryWalls(ctx) {
      const w = this.world;
      const wallW = w.wallW;

      const drawWall = (x, isLeft) => {
        pxRect(ctx, x, 0, wallW, w.H, PAL.iron1);
        pxRect(ctx, isLeft ? x + wallW - 2 : x, 0, 2, w.H, PAL.iron4);
        pxRect(ctx, isLeft ? x + wallW - 1 : x, 0, 1, w.H, PAL.gold2);
        for (let y = 12; y < w.H; y += 16) {
          pxRect(ctx, x, y, wallW, 2, PAL.iron0);
          pxDot(ctx, isLeft ? x + wallW - 3 : x + 2, y + 6, PAL.iron5);
        }
        for (let y = w.groundY - 22; y < w.groundY; y += 4) {
          pxRect(ctx, isLeft ? x + wallW - 3 : x + 1, y, 2, 2, y % 8 === 0 ? PAL.gold3 : PAL.iron0);
        }
      };

      drawWall(0, true);
      drawWall(w.W - wallW, false);
    }

    // Crisp diegetic pixel signposts & floor chevrons teaching exploration + bumper redirection
    _drawTutorialGuides(ctx) {
      const ember = this.embers && this.embers.nodes[0];
      const bumper = this.thermopiles && this.thermopiles.bumpers[0];
      const arr = this.thermopiles && this.thermopiles.arrays[0];
      const door = this.door;
      const aimLocked = Boolean(this.embers && this.embers.tutorialAimLocked);
      const bob = Math.round(Math.sin(this.time * 4) * 1.4);

      const drawBadge = (cx, cy, label, accentCol, bgCol = "rgba(16, 15, 18, 0.88)") => {
        const bw = label.length * 4 + 6;
        const bx = Math.round(cx - bw * 0.5);
        const by = Math.round(cy);
        pxRect(ctx, bx, by, bw, 9, bgCol);
        pxRect(ctx, bx, by, bw, 1, accentCol);
        pxText(ctx, label, cx, by + 2, accentCol, "center");
      };

      // 1. Guiding amber chevron dots along ground floor toward either the Ember OR the open Exit Door
      if (door && door.unlocked) {
        for (let i = 0; i < 4; i += 1) {
          const t = ((this.time * 1.2 + i * 0.25) % 1);
          const gx = Math.round(lerp(this.world.clusterX + 36, door.x + 16, t));
          pxRect(ctx, gx, this.world.groundY - 4, 2, 2, PAL.cool1);
        }
        drawBadge(door.x, door.y - door.height - 28 + bob, "ENTER!", PAL.cool1);
      } else if (ember && arr && arr.charge < 100) {
        // Soft floor dots pointing leftward from spawn toward Left Step Platform
        if (arr.charge === 0 && this.explorer && this.explorer.x > ember.x + 20) {
          for (let i = 0; i < 4; i += 1) {
            const t = ((this.time * 0.9 + i * 0.25) % 1);
            const gx = Math.round(lerp(this.world.clusterX + 24, ember.x + 12, t));
            pxRect(ctx, gx, this.world.groundY - 4, 2, 2, PAL.gold4);
          }
        }

        // Badge over the Cooling Ember (tucked cleanly between core & catwalk above)
        drawBadge(ember.x, ember.y - 26 + bob, ember.ready ? "1.EMBER" : "WAIT", PAL.orange4);
        if (ember.ready) {
          pxDot(ctx, ember.x, ember.y - 16 + bob, PAL.gold4);
          pxRect(ctx, ember.x - 1, ember.y - 17 + bob, 3, 1, PAL.gold4);
        }

        // Badge beside the single rotatable Bumper Wall
        if (bumper) {
          drawBadge(
            bumper.cx,
            bumper.cy - 24,
            aimLocked ? "AIM OK!" : "2.Q/E",
            aimLocked ? PAL.cool1 : PAL.gold4
          );
        }

        // Badge pointing at the single Thermopile Array
        if (arr.state !== "FULL") {
          drawBadge(
            arr.x,
            arr.y - 26,
            arr.charge > 0 ? "3.AGAIN" : "3.CHARGE",
            arr.charge > 0 ? PAL.cool1 : PAL.gold3
          );
        }
      }
    }

    _drawCollidersDebug(ctx) {
      ctx.save();
      ctx.lineWidth = 1;
      for (const col of this.colliders) {
        if (col.kind === "solid") {
          ctx.strokeStyle = "rgba(255, 196, 61, 0.9)";
          ctx.fillStyle = "rgba(255, 160, 40, 0.14)";
          ctx.fillRect(col.x, col.y, col.w, col.h);
          ctx.strokeRect(col.x + 0.5, col.y + 0.5, col.w - 1, col.h - 1);
        } else if (col.kind === "oneway") {
          ctx.strokeStyle = "rgba(104, 224, 212, 0.95)";
          ctx.fillStyle = "rgba(104, 224, 212, 0.2)";
          ctx.fillRect(col.x, col.y, col.w, col.h);
          ctx.strokeRect(col.x + 0.5, col.y + 0.5, col.w - 1, col.h - 1);
        } else if (col.kind === "slope") {
          ctx.strokeStyle = "rgba(255, 126, 31, 0.95)";
          ctx.beginPath();
          ctx.moveTo(col.x0, col.y0);
          ctx.lineTo(col.x1, col.y1);
          ctx.stroke();
        }
      }

      if (this.explorer) {
        const e = this.explorer;
        ctx.strokeStyle = "rgba(130, 255, 120, 0.95)";
        ctx.strokeRect(
          Math.round(e.x - e.halfW) + 0.5,
          Math.round(e.y - e.height) + 0.5,
          e.halfW * 2 - 1,
          e.height - 1
        );
      }
      ctx.restore();
    }

    _drawParticles(ctx) {
      for (const p of this.particles) {
        const t = p.life / p.maxLife;
        ctx.save();
        if (p.kind === "steam") {
          ctx.globalAlpha = (1 - t) * 0.58;
          pxCircle(ctx, p.x, p.y, Math.max(1, Math.floor(p.r)), t < 0.4 ? PAL.steam3 : PAL.steam1);
        } else if (p.kind === "ember") {
          ctx.globalAlpha = (1 - t) * 0.95;
          pxDot(ctx, p.x, p.y, t < 0.45 ? PAL.gold5 : PAL.orange3);
        } else {
          ctx.globalAlpha = (1 - t) * 0.42;
          pxDot(ctx, p.x, p.y, PAL.gold4);
        }
        ctx.restore();
      }
    }

    _drawDustMotes(ctx) {
      for (const m of this.dustMotes) {
        const alpha = (0.28 + Math.sin(this.time * 2.5 + m.phase) * 0.2) * (m.bright ? 1 : 0.65);
        ctx.save();
        ctx.globalAlpha = alpha;
        pxDot(ctx, m.x * this.bufW, m.y * this.bufH, m.bright ? PAL.gold5 : PAL.orange4);
        ctx.restore();
      }
    }

    _drawForegroundFraming(ctx, px) {
      const W = this.bufW;
      const H = this.bufH;
      const gY = this.world.groundY;

      // Subtle dark-iron foreground silhouette steel post on bottom-left corner
      pxRect(ctx, Math.max(-4, -2 + px), gY - 22, 6, H - gY + 22, PAL.iron0);
      pxRect(ctx, Math.max(-4, 4 + px), gY - 12, 18, 2, PAL.iron0);

      // Subtle swaying golden wheat / tall dry grass blades along bottom edge
      for (let i = 0; i < 14; i += 1) {
        const gx = Math.floor(14 + i * 7 + px * 0.9);
        const sway = Math.round(Math.sin(this.time * 1.8 + i) * 1);
        const h = 4 + (i % 3) * 2;
        pxLine(ctx, gx, H - 1, gx + sway, H - 1 - h, PAL.brown1);
        pxDot(ctx, gx + sway, H - 1 - h, PAL.gold2);
      }
      for (let i = 0; i < 12; i += 1) {
        const gx = Math.floor(W - 96 + i * 8 + px * 0.9);
        const sway = Math.round(Math.sin(this.time * 1.6 + i * 0.9) * 1);
        const h = 4 + ((i + 1) % 3) * 2;
        pxLine(ctx, gx, H - 1, gx + sway, H - 1 - h, PAL.brown1);
        pxDot(ctx, gx + sway, H - 1 - h, PAL.gold3);
      }
    }

    _drawCompletionAnim(ctx) {
      const anim = this.completionAnim;
      const t = clamp(anim.elapsed / anim.duration, 0, 1);

      // Expanding radiant golden-cyan shockwave ring from the exit portal
      const ringR = 8 + t * 120;
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.82;
      ctx.strokeStyle = t < 0.45 ? PAL.gold5 : PAL.cool1;
      ctx.lineWidth = t < 0.35 ? 3 : 2;
      ctx.beginPath();
      ctx.arc(anim.cx, anim.cy, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Golden / orange / cyan celebration fireworks
      for (const sp of anim.sparks) {
        if (sp.life >= sp.maxLife) continue;
        const st = sp.life / sp.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - st) * 0.95;
        pxRect(ctx, sp.x, sp.y, sp.size, sp.size, sp.color);
        ctx.restore();
      }

      // Crisp pixel "CLEAR!" banner rising smoothly in upper-center
      if (t > 0.14) {
        const bt = clamp((t - 0.14) / 0.35, 0, 1);
        const bw = 64;
        const bh = 16;
        const bx = Math.round(this.bufW * 0.5 - bw * 0.5);
        const by = Math.round(lerp(this.bufH * 0.48, this.bufH * 0.38, 1 - (1 - bt) * (1 - bt)));
        ctx.save();
        ctx.globalAlpha = clamp(bt, 0, 1);
        pxRect(ctx, bx, by, bw, bh, "rgba(18, 15, 19, 0.92)");
        pxRect(ctx, bx, by, bw, 2, PAL.gold4);
        pxRect(ctx, bx, by + bh - 1, bw, 1, PAL.cool1);
        pxText(ctx, "CLEAR!", this.bufW * 0.5, by + 6, PAL.gold5, "center");
        ctx.restore();
      }
    }

    _drawEdgeVignette(ctx, W, H) {
      ctx.save();
      ctx.fillStyle = PAL.iron0;
      const bands = [
        { s: 12, a: 0.12 },
        { s: 6, a: 0.16 },
        { s: 2, a: 0.24 },
      ];
      for (const b of bands) {
        ctx.globalAlpha = b.a;
        ctx.fillRect(0, 0, W, b.s);
        ctx.fillRect(0, H - b.s, W, b.s);
        ctx.fillRect(0, 0, b.s, H);
        ctx.fillRect(W - b.s, 0, b.s, H);
      }
      ctx.restore();
    }
  }

  window.GrainElevatorEnvironment = GrainElevatorEnvironment;
})();

/* ==========================================================================
   Granary Thermopile
   Core foundation: responsive DPR-aware Canvas, fixed-clamp game loop,
   asset loader, Web Audio synth SFX, persistent level unlocks, settings,
   and reusable finite state machine.
   ========================================================================== */

(() => {
  "use strict";

  // ------------------------------------------------------------------------
  // Configuration, States & Levels
  // ------------------------------------------------------------------------
  const STATES = Object.freeze({
    BOOT: "BOOT",
    MENU: "MENU",
    LEVEL_SELECT: "LEVEL_SELECT",
    INSTRUCTIONS: "INSTRUCTIONS",
    SETTINGS: "SETTINGS",
    CREDITS: "CREDITS",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    GAME_OVER: "GAME_OVER",
  });

  const CONFIG = Object.freeze({
    maxDeltaSeconds: 0.05,
    maxDevicePixelRatio: 2,
    siloCount: 4,
    ventCooldown: 0.14,
    ventCoolingAmount: 24,
    overheatThreshold: 100,
    ambientTempC: 22,
    maxTempC: 118,
    saveKey: "granary_thermopile_save_v1",
  });

  // Add future levels here — only Level 1 (Tutorial) is unlocked initially;
  // completing a level automatically unlocks the subsequent entry.
  const LEVELS = Object.freeze([
    {
      id: 1,
      code: "TUTORIAL",
      name: "First Spark",
      difficulty: "Tutorial",
      isTutorial: true,
      layoutMode: "tutorial",
      disableMovingMachinery: true,
      capHeatBelowOverheat: true,
      targetEnergyKJ: 40,
      heatRateMultiplier: 0.2,
      description: "Controlled training bay: 1 ember, 1 rotatable bumper, and 1 thermopile. No moving hoppers!",
      thermopiles: {
        tutorialMode: true,
        activeArrayIndices: [0],
        activeBumperCount: 1,
        minBouncesPerArray: [1, 1, 1, 1],
      },
      door: {
        anchor: "headhouse_base",
        requiredArrays: [0],
      },
      hoppers: [],
      embers: {
        energyPerPulseKJ: 20,
        chargePerPulse: 50,
        coolingAmount: 18,
        cooldownSeconds: 1.8,
        pulseSpeed: 185,
        nodes: [
          { anchor: "left_step", targetSilo: 0 },
        ],
      },
      thumb: `
        <svg viewBox="0 0 160 90" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">
          <rect width="160" height="90" fill="#231c20"/>
          <rect y="40" width="160" height="36" fill="#54301f"/>
          <rect x="52" y="16" width="56" height="5" fill="#484d59"/>
          <rect x="52" y="20" width="56" height="2" fill="#ffda63"/>
          <rect x="28" y="56" width="10" height="10" fill="#ff6b14"/>
          <rect x="30" y="58" width="6" height="6" fill="#ffe596"/>
          <polyline points="33,56 78,22 114,42" fill="none" stroke="#8fd1c8" stroke-width="2" stroke-dasharray="4 4"/>
          <rect x="100" y="42" width="28" height="6" fill="#8fd1c8"/>
          <rect x="108" y="48" width="12" height="28" fill="#343842"/>
          <rect y="76" width="160" height="14" fill="#18191f"/>
        </svg>`,
    },
    {
      id: 2,
      code: "SECTOR 01",
      name: "Headhouse Intake",
      difficulty: "Standard",
      isTutorial: false,
      layoutMode: "expanded",
      disableMovingMachinery: false,
      capHeatBelowOverheat: true,
      targetEnergyKJ: 80,
      heatRateMultiplier: 0.92,
      description: "6 bumpers & multi-bounce precision! Arrays 2 & 3 require 2+ indirect rebounds to charge.",
      thermopiles: {
        tutorialMode: false,
        activeArrayIndices: null,
        activeBumperCount: 6,
        minBouncesPerArray: [1, 2, 2, 1],
        minDistinctEmbersPerArray: [2, 1, 1, 1], // BIN 01 requires BOTH embers #1 & #2!
      },
      door: {
        anchor: "east_ledge",
        requiredArrays: [0, 1, 2],
      },
      hoppers: [
        { mode: "horizontal", anchor: "courtyard_floor", speed: 0.34, phase: 0.1 },
        { mode: "vertical", anchor: "silo_vertical", speed: 0.42, phase: 0.35 },
        { mode: "cycle", anchor: "mid_gallery_cycle", speed: 0.32, phase: 0.6 },
      ],
      embers: {
        energyPerPulseKJ: 14,
        chargePerPulse: 25,
        coolingAmount: 18,
        cooldownSeconds: 2.8,
        pulseSpeed: 205,
        nodes: [
          { anchor: "left_step", targetSilo: 0 },
          { anchor: "west_balcony", targetSilo: 0 },
          { anchor: "mid_right", offsetX: -12, targetSilo: 1 },
          { anchor: "east_ledge", offsetX: -24, targetSilo: 2 },
          { anchor: "grain_crest", targetSilo: 3 },
        ],
      },
      thumb: `
        <svg viewBox="0 0 160 90" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">
          <rect width="160" height="90" fill="#2b1e21"/>
          <rect y="28" width="160" height="22" fill="#6b341e"/>
          <rect y="50" width="160" height="26" fill="#c96f26"/>
          <circle cx="118" cy="48" r="14" fill="#ffda63"/>
          <rect x="20" y="24" width="22" height="52" fill="#252831"/>
          <rect x="24" y="32" width="5" height="6" fill="#ffb43d"/>
          <rect x="33" y="32" width="5" height="6" fill="#ffb43d"/>
          <rect x="52" y="38" width="14" height="38" fill="#343842"/>
          <rect x="70" y="38" width="14" height="38" fill="#343842"/>
          <rect x="88" y="38" width="14" height="38" fill="#343842"/>
          <rect x="55" y="54" width="8" height="16" fill="#f2be41"/>
          <rect x="73" y="48" width="8" height="22" fill="#ffda63"/>
          <rect x="91" y="56" width="8" height="14" fill="#f2be41"/>
          <polygon points="116,76 136,46 156,76" fill="#f2be41"/>
          <polygon points="136,46 146,76 156,76" fill="#ffda63"/>
          <rect y="76" width="160" height="14" fill="#18191f"/>
        </svg>`,
    },
    {
      id: 3,
      code: "SECTOR 02",
      name: "Ember Foundry",
      difficulty: "Intense",
      isTutorial: false,
      layoutMode: "expanded",
      disableMovingMachinery: false,
      capHeatBelowOverheat: true,
      targetEnergyKJ: 120,
      heatRateMultiplier: 1.32,
      description: "Master relay run! 7 bumpers — BIN 03 requires 3+ indirect rebounds while dodging hoppers!",
      thermopiles: {
        tutorialMode: false,
        activeArrayIndices: null,
        activeBumperCount: 7,
        minBouncesPerArray: [2, 2, 3, 2],
        minDistinctEmbersPerArray: [2, 1, 1, 2], // BIN 01 & BIN 04 each have 2 distinct embers!
      },
      door: {
        anchor: "mid_left",
        requiredArrays: [0, 1, 2],
      },
      hoppers: [
        { mode: "cycle", anchor: "courtyard_floor", speed: 0.42, phase: 0.0 },
        { mode: "vertical", anchor: "silo_vertical", speed: 0.52, phase: 0.25 },
        { mode: "cycle", anchor: "mid_gallery_cycle", speed: 0.4, phase: 0.5 },
        { mode: "horizontal", anchor: "east_patrol", speed: 0.46, phase: 0.75 },
      ],
      embers: {
        energyPerPulseKJ: 15,
        chargePerPulse: 20,
        coolingAmount: 20,
        cooldownSeconds: 2.5,
        pulseSpeed: 215,
        nodes: [
          { anchor: "furnace", targetSilo: 0 },
          { anchor: "headhouse_bridge", targetSilo: 0 },
          { anchor: "mid_right", offsetX: -12, targetSilo: 1 },
          { anchor: "upper_catwalk", offsetX: 10, targetSilo: 2 },
          { anchor: "grain_crest", targetSilo: 3 },
          { anchor: "boiler", targetSilo: 3 },
        ],
      },
      thumb: `
        <svg viewBox="0 0 160 90" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">
          <rect width="160" height="90" fill="#1c1215"/>
          <rect y="26" width="160" height="24" fill="#5e1f10"/>
          <rect y="50" width="160" height="26" fill="#b84214"/>
          <circle cx="44" cy="46" r="16" fill="#ff7e1f"/>
          <rect x="18" y="20" width="24" height="56" fill="#1d1f26"/>
          <rect x="22" y="52" width="16" height="18" fill="#ff7e1f"/>
          <rect x="26" y="56" width="8" height="12" fill="#ffe596"/>
          <rect x="50" y="34" width="16" height="42" fill="#2c303a"/>
          <rect x="70" y="34" width="16" height="42" fill="#2c303a"/>
          <rect x="90" y="34" width="16" height="42" fill="#2c303a"/>
          <rect x="53" y="42" width="10" height="26" fill="#ff7e1f"/>
          <rect x="73" y="39" width="10" height="29" fill="#ffb43d"/>
          <rect x="93" y="46" width="10" height="22" fill="#d94f12"/>
          <polygon points="114,76 136,42 158,76" fill="#db9a2a"/>
          <polygon points="136,42 146,76 158,76" fill="#ffda63"/>
          <rect y="76" width="160" height="14" fill="#121317"/>
        </svg>`,
    },
  ]);

  const ASSET_MANIFEST = [
    { key: "emblem", type: "image", src: "assets/thermopile-mark.svg" },
  ];

  // ------------------------------------------------------------------------
  // Utilities
  // ------------------------------------------------------------------------
  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function formatNumber(value, decimals = 0) {
    return Number(value).toFixed(decimals);
  }

  // ------------------------------------------------------------------------
  // Persistent Save & Settings Store
  // ------------------------------------------------------------------------
  const DEFAULT_SAVE = Object.freeze({
    unlockedLevel: 1,
    selectedLevel: 1,
    completedLevels: [],
    bestEnergy: {},
    bestScore: {},
    settings: {
      music: true,
      sfx: true,
      parallax: true,
      atmosphere: true,
    },
  });

  class SaveStore {
    constructor(key) {
      this.key = key;
      this.data = this._load();
    }

    _load() {
      try {
        const raw = window.localStorage.getItem(this.key);
        if (!raw) return this._cloneDefault();
        const parsed = JSON.parse(raw);
        return {
          unlockedLevel: clamp(Number(parsed.unlockedLevel) || 1, 1, LEVELS.length),
          selectedLevel: clamp(Number(parsed.selectedLevel) || 1, 1, LEVELS.length),
          completedLevels: Array.isArray(parsed.completedLevels)
            ? parsed.completedLevels.filter((n) => Number.isInteger(n) && n >= 1 && n <= LEVELS.length)
            : [],
          bestEnergy: parsed.bestEnergy && typeof parsed.bestEnergy === "object" ? { ...parsed.bestEnergy } : {},
          bestScore: parsed.bestScore && typeof parsed.bestScore === "object" ? { ...parsed.bestScore } : {},
          settings: {
            music: parsed.settings?.music !== false,
            sfx: parsed.settings?.sfx !== false,
            parallax: parsed.settings?.parallax !== false,
            atmosphere: parsed.settings?.atmosphere !== false,
          },
        };
      } catch {
        return this._cloneDefault();
      }
    }

    _cloneDefault() {
      return {
        unlockedLevel: DEFAULT_SAVE.unlockedLevel,
        selectedLevel: DEFAULT_SAVE.selectedLevel,
        completedLevels: [],
        bestEnergy: {},
        bestScore: {},
        settings: { ...DEFAULT_SAVE.settings },
      };
    }

    save() {
      try {
        window.localStorage.setItem(this.key, JSON.stringify(this.data));
      } catch {
        // Ignore storage quota or private-mode errors gracefully.
      }
    }

    isUnlocked(levelId) {
      return levelId <= this.data.unlockedLevel;
    }

    isCompleted(levelId) {
      return this.data.completedLevels.includes(levelId);
    }

    recordRun(levelId, energyKJ, completed, score = 0) {
      const prevBest = Number(this.data.bestEnergy[levelId] || 0);
      if (energyKJ > prevBest) {
        this.data.bestEnergy[levelId] = Number(energyKJ.toFixed(1));
      }
      const prevScore = Number(this.data.bestScore[levelId] || 0);
      if (score > prevScore) {
        this.data.bestScore[levelId] = Math.round(score);
      }

      let unlockedNextId = null;
      if (completed) {
        if (!this.data.completedLevels.includes(levelId)) {
          this.data.completedLevels.push(levelId);
        }
        const nextId = levelId + 1;
        if (nextId <= LEVELS.length && nextId > this.data.unlockedLevel) {
          this.data.unlockedLevel = nextId;
          unlockedNextId = nextId;
        }
      }

      this.save();
      return unlockedNextId;
    }

    resetProgress() {
      this.data.unlockedLevel = 1;
      this.data.selectedLevel = 1;
      this.data.completedLevels = [];
      this.data.bestEnergy = {};
      this.data.bestScore = {};
      this.save();
    }
  }

  // ------------------------------------------------------------------------
  // Asset Loader (Audio engine lives in audio.js -> window.GranaryAudio)
  // ------------------------------------------------------------------------
  class AssetLoader {
    constructor() {
      this.images = new Map();
      this.errors = [];
      this.loadedCount = 0;
      this.totalCount = 0;
    }

    async loadAll(manifest, onProgress) {
      this.totalCount = manifest.length;
      this.loadedCount = 0;
      this.errors = [];

      if (this.totalCount === 0) {
        onProgress?.(1, "No external assets queued");
        return;
      }

      const tasks = manifest.map(async (entry) => {
        try {
          if (entry.type === "image") {
            const img = await this._loadImage(entry.src);
            this.images.set(entry.key, img);
          } else {
            throw new Error(`Unsupported asset type: ${entry.type}`);
          }
        } catch (err) {
          this.errors.push({ key: entry.key, src: entry.src, error: err });
        } finally {
          this.loadedCount += 1;
          onProgress?.(
            this.loadedCount / this.totalCount,
            `Loaded ${entry.key} (${this.loadedCount}/${this.totalCount})`
          );
        }
      });

      await Promise.all(tasks);
    }

    _loadImage(src) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
        img.src = src;
      });
    }
  }

  // ------------------------------------------------------------------------
  // Responsive DPR-Aware Canvas Surface
  // ------------------------------------------------------------------------
  class CanvasSurface {
    constructor(canvas, container, onResize) {
      this.canvas = canvas;
      this.container = container;
      this.ctx = canvas.getContext("2d");
      this.onResize = onResize;

      this.width = 0;
      this.height = 0;
      this.dpr = 1;
      this._resizeObserver = null;
      this._handleWindowResize = () => this.resize();
    }

    attach() {
      this.resize();
      window.addEventListener("resize", this._handleWindowResize);
      window.addEventListener("orientationchange", this._handleWindowResize);
      if (typeof ResizeObserver === "function" && this.container) {
        this._resizeObserver = new ResizeObserver(() => this.resize());
        this._resizeObserver.observe(this.container);
      }
    }

    destroy() {
      window.removeEventListener("resize", this._handleWindowResize);
      window.removeEventListener("orientationchange", this._handleWindowResize);
      if (this._resizeObserver) {
        this._resizeObserver.disconnect();
        this._resizeObserver = null;
      }
    }

    resize() {
      const rect = this.container.getBoundingClientRect();
      const cssWidth = Math.max(1, Math.round(rect.width));
      const cssHeight = Math.max(1, Math.round(rect.height));
      const dpr = clamp(window.devicePixelRatio || 1, 1, CONFIG.maxDevicePixelRatio);

      if (cssWidth === this.width && cssHeight === this.height && dpr === this.dpr) {
        return;
      }

      this.width = cssWidth;
      this.height = cssHeight;
      this.dpr = dpr;

      this.canvas.width = Math.round(cssWidth * dpr);
      this.canvas.height = Math.round(cssHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.ctx.imageSmoothingEnabled = false;

      this.onResize?.(this.width, this.height, this.dpr);
    }

    toCanvasPoint(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
      };
    }
  }

  // ------------------------------------------------------------------------
  // Input Manager
  // ------------------------------------------------------------------------
  class InputManager {
    constructor(canvas, surface, handlers) {
      this.canvas = canvas;
      this.surface = surface;
      this.handlers = handlers;

      this.keysDown = new Set();
      this.pointer = { x: 0, y: 0, inside: false, down: false };

      this._onKeyDown = (e) => {
        const tag = e.target && e.target.tagName;
        const isFormField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key) && !isFormField) {
          e.preventDefault();
        }
        const repeat = this.keysDown.has(e.code);
        this.keysDown.add(e.code);
        this.handlers.onKeyDown?.(e, repeat);
      };

      this._onKeyUp = (e) => {
        this.keysDown.delete(e.code);
      };

      this._onPointerMove = (e) => {
        const pt = this.surface.toCanvasPoint(e.clientX, e.clientY);
        this.pointer.x = pt.x;
        this.pointer.y = pt.y;
        this.pointer.inside = true;
        this.handlers.onPointerMove?.(pt, e);
      };

      this._onPointerDown = (e) => {
        const pt = this.surface.toCanvasPoint(e.clientX, e.clientY);
        this.pointer.x = pt.x;
        this.pointer.y = pt.y;
        this.pointer.inside = true;
        this.pointer.down = true;
        this.canvas.focus({ preventScroll: true });
        this.handlers.onPointerDown?.(pt, e);
      };

      this._onPointerUp = (e) => {
        const pt = this.surface.toCanvasPoint(e.clientX, e.clientY);
        this.pointer.x = pt.x;
        this.pointer.y = pt.y;
        this.pointer.down = false;
        this.handlers.onPointerUp?.(pt, e);
      };

      this._onPointerLeave = () => {
        this.pointer.inside = false;
        this.pointer.down = false;
      };

      this._onBlur = () => {
        this.keysDown.clear();
        this.pointer.down = false;
      };
    }

    attach() {
      window.addEventListener("keydown", this._onKeyDown);
      window.addEventListener("keyup", this._onKeyUp);
      window.addEventListener("blur", this._onBlur);
      this.canvas.addEventListener("pointermove", this._onPointerMove);
      this.canvas.addEventListener("pointerdown", this._onPointerDown);
      window.addEventListener("pointerup", this._onPointerUp);
      this.canvas.addEventListener("pointerleave", this._onPointerLeave);
    }

    destroy() {
      window.removeEventListener("keydown", this._onKeyDown);
      window.removeEventListener("keyup", this._onKeyUp);
      window.removeEventListener("blur", this._onBlur);
      this.canvas.removeEventListener("pointermove", this._onPointerMove);
      this.canvas.removeEventListener("pointerdown", this._onPointerDown);
      window.removeEventListener("pointerup", this._onPointerUp);
      this.canvas.removeEventListener("pointerleave", this._onPointerLeave);
    }
  }

  // ------------------------------------------------------------------------
  // Reusable Finite State Machine
  // ------------------------------------------------------------------------
  class GameState {
    constructor(name, game) {
      this.name = name;
      this.game = game;
    }

    enter(_params) {}
    exit() {}
    update(_dt) {}
    render(_ctx, _width, _height) {}
    onResize(_width, _height) {}
    onKeyDown(_event, _repeat) {}
    onPointerDown(_point, _event) {}
    onPointerMove(_point, _event) {}
    onPointerUp(_point, _event) {}
  }

  class StateManager {
    constructor(onChange) {
      this.states = new Map();
      this.current = null;
      this.previousName = null;
      this.onChange = onChange;
    }

    register(state) {
      this.states.set(state.name, state);
      return this;
    }

    transition(name, params = {}) {
      const next = this.states.get(name);
      if (!next) throw new Error(`Unknown game state: ${name}`);
      if (this.current === next && !params.force) return;

      if (this.current) {
        this.previousName = this.current.name;
        this.current.exit();
      }
      this.current = next;
      this.current.enter(params);
      this.onChange?.(this.current.name, this.previousName, params);
    }

    update(dt) {
      this.current?.update(dt);
    }

    render(ctx, width, height) {
      this.current?.render(ctx, width, height);
    }

    notifyResize(width, height) {
      this.current?.onResize(width, height);
    }
  }

  // ------------------------------------------------------------------------
  // Ambient Background Base State (reused by Menu, Level Select, etc.)
  // ------------------------------------------------------------------------
  class AmbientSceneState extends GameState {
    enter() {
      this.game.scene.hoveredSiloIndex = -1;
    }

    update(dt) {
      this.game.scene.updateAmbient(dt, this.game.surface.width, this.game.surface.height);
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, { interactive: false });
    }
  }

  // ------------------------------------------------------------------------
  // Concrete Game States
  // ------------------------------------------------------------------------
  class BootState extends GameState {
    constructor(game) {
      super(STATES.BOOT, game);
      this._started = false;
    }

    enter() {
      if (this._started) return;
      this._started = true;

      const fillEl = document.getElementById("boot-progress-fill");
      const barEl = document.getElementById("boot-progress-bar");
      const statusEl = document.getElementById("boot-status");

      const updateBar = (ratio, message) => {
        const pct = Math.round(clamp(ratio, 0, 1) * 100);
        if (fillEl) fillEl.style.width = `${pct}%`;
        if (barEl) barEl.setAttribute("aria-valuenow", String(pct));
        if (statusEl && message) statusEl.textContent = message;
      };

      updateBar(0.15, "Calibrating pixel buffer…");

      this.game.assets
        .loadAll(ASSET_MANIFEST, (progress, message) => {
          updateBar(0.2 + progress * 0.8, message);
        })
        .then(() => {
          const errCount = this.game.assets.errors.length;
          updateBar(
            1,
            errCount > 0 ? `Ready (${errCount} optional asset fallback)` : "All systems ready"
          );
          window.setTimeout(() => {
            if (this.game.stateManager.current?.name === STATES.BOOT) {
              this.game.stateManager.transition(STATES.MENU);
            }
          }, 260);
        });
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, { interactive: false });
    }
  }

  class MenuState extends AmbientSceneState {
    constructor(game) {
      super(STATES.MENU, game);
    }

    enter() {
      super.enter();
      this.game.refreshMenuBadges();
    }

    onKeyDown(event, repeat) {
      if (!repeat && (event.code === "Enter" || event.code === "Space")) {
        this.game.sfx.play("confirm");
        this.game.startLevel(this.game.getDefaultPlayLevelId());
      }
    }
  }

  class LevelSelectState extends AmbientSceneState {
    constructor(game) {
      super(STATES.LEVEL_SELECT, game);
    }

    enter() {
      super.enter();
      this.game.renderLevelCards();
    }

    onKeyDown(event, repeat) {
      if (!repeat && event.code === "Escape") {
        this.game.sfx.play("click");
        this.game.stateManager.transition(STATES.MENU);
      }
    }
  }

  class SubScreenState extends AmbientSceneState {
    onKeyDown(event, repeat) {
      if (!repeat && event.code === "Escape") {
        this.game.sfx.play("click");
        this.game.stateManager.transition(STATES.MENU);
      }
    }
  }

  class PlayingState extends GameState {
    constructor(game) {
      super(STATES.PLAYING, game);
      this.completing = false;
      this.pendingVictoryParams = null;
    }

    enter(params = {}) {
      this.completing = false;
      this.pendingVictoryParams = null;
      this.game.pendingJumpPress = false;
      this.game.pendingInteractPress = false;
      this.game._lastTeleSig = "";
      this.game._lastArraysHudHTML = "";
      this.game.canvas.focus({ preventScroll: true });
      if (params.reset) {
        const level = this.game.getActiveLevel();
        this.game.score = 0;
        this.game.linesCompleted = 0;
        this.game.scene.heatRateMultiplier = level.heatRateMultiplier;
        this.game.scene.layoutMode = level.layoutMode || "tutorial";
        this.game.scene.disableMovingMachinery = Boolean(level.disableMovingMachinery);
        this.game.scene.capHeatBelowOverheat = Boolean(level.capHeatBelowOverheat);
        this.game.scene.isTutorial = Boolean(level.isTutorial);
        this.game.scene.skyDirty = true;
        this.game.scene.configureThermopiles(level.thermopiles || {});
        this.game.scene.configureEmbers(level.embers);
        this.game.scene.configureDoor(level.door);
        this.game.scene.configureHoppers(level.hoppers || []);
        this.game.scene.resetSilos();
      }
      this.game.updateTelemetryHUD();
    }

    update(dt) {
      if (this.completing) {
        const done = this.game.scene.updateCompletionAnimation(dt);
        if (done && this.pendingVictoryParams) {
          const vp = this.pendingVictoryParams;
          this.pendingVictoryParams = null;
          this.game.transitionWithCurtain(() => {
            this.game.stateManager.transition(STATES.GAME_OVER, vp);
          });
        }
        return;
      }

      const level = this.game.getActiveLevel();
      const playerInput = this.game.consumePlayerInput();
      const result = this.game.scene.updateActive(
        dt,
        this.game.surface.width,
        this.game.surface.height,
        playerInput
      );
      if (result.didJump) {
        this.game.sfx.play("jump");
      }
      if (result.didLand) {
        this.game.sfx.play("land");
      }
      if (result.didStep) {
        this.game.sfx.play("step");
      }
      if (result.activatedEmbers > 0) {
        this.game.sfx.play("pulse");
      }
      if (result.bounceCount > 0) {
        this.game.sfx.play("bounce", { bounces: result.maxPulseBounces || 1 });
        this.game.score += result.bounceCount * 25;
      }
      if (result.rejectedCount > 0) {
        this.game.sfx.play("reject");
      }
      if (result.hopperClank) {
        this.game.sfx.play("hopperClank");
      }
      if (result.pulseArrivals > 0) {
        this.game.linesCompleted += result.pulseArrivals;
        this.game.score += result.pulseArrivals * 100;
      }
      if (result.becameFullCount > 0) {
        this.game.score += result.becameFullCount * 250;
      }
      if (result.sealReleased) {
        this.game.score += 500;
      }
      if (result.justUnlockedDoor) {
        this.game.sfx.play("doorOpen");
      } else if (result.sealReleased) {
        this.game.sfx.play("sealPop");
      } else if (result.becameFullCount > 0) {
        this.game.sfx.play("arrayFull");
      } else if (result.pulseArrivals > 0) {
        this.game.sfx.play("arrive");
      }
      if (result.hazardHit) {
        this.game.sfx.play("hazardHit");
      }
      this.game.updateTelemetryHUD();

      if (this.game.scene.playerHP <= 0) {
        this.game.saveStore.recordRun(level.id, this.game.scene.energyHarvestedKJ, false, this.game.score);
        this.game.sfx.play("fail");
        this.game.stateManager.transition(STATES.GAME_OVER, {
          victory: false,
          levelId: level.id,
          unlockedNextId: null,
          heading: "Hopper Knockout",
          reason: "Explorer knocked out by a clogged auger hopper! Avoid moving hoppers.",
          score: this.game.score,
          lines: this.game.linesCompleted,
          energyKJ: this.game.scene.energyHarvestedKJ,
          elapsed: this.game.scene.elapsedSession,
        });
        return;
      }

      // Victory condition: enter unlocked exit door -> play celebration anim -> transition!
      if (result.enteredExit) {
        this.game.score += 1000;
        const unlockedNextId = this.game.saveStore.recordRun(
          level.id,
          this.game.scene.energyHarvestedKJ,
          true,
          this.game.score
        );
        this.completing = true;
        this.pendingVictoryParams = {
          victory: true,
          levelId: level.id,
          unlockedNextId,
          reason: `Auxiliary exit cleared! ${level.name} complete.`,
          score: this.game.score,
          lines: this.game.linesCompleted,
          energyKJ: this.game.scene.energyHarvestedKJ,
          elapsed: this.game.scene.elapsedSession,
        };
        this.game.sfx.play("unlock");
        this.game.scene.startCompletionAnimation();
        return;
      }
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, { interactive: true });
    }

    onPointerMove(point) {
      const tp = this.game.scene.thermopiles;
      if (tp && tp.draggingBumperIndex !== -1) {
        this.game.scene.dragRotateBumper(tp.draggingBumperIndex, point);
        return;
      }
      if (tp && tp.draggingIndex !== -1) {
        this.game.scene.aimThermopile(tp.draggingIndex, point);
        return;
      }

      const bIdx = this.game.scene.hitTestBumper(point);
      if (tp) tp.hoveredBumperIndex = bIdx;

      const tpIdx = bIdx === -1 ? this.game.scene.hitTestThermopile(point) : -1;
      if (tp) tp.hoveredIndex = tpIdx;

      const emberIdx = bIdx === -1 && tpIdx === -1 ? this.game.scene.hitTestEmber(point) : -1;
      if (this.game.scene.embers) {
        this.game.scene.embers.hoveredNodeId = emberIdx;
      }
      this.game.scene.hoveredSiloIndex =
        bIdx === -1 && tpIdx === -1 && emberIdx === -1 ? this.game.scene.hitTest(point) : -1;
    }

    onPointerDown(point, event) {
      const tp = this.game.scene.thermopiles;

      // Priority 1: Drag-rotate angled Bumper Walls
      const bIdx = this.game.scene.hitTestBumper(point);
      if (tp && bIdx !== -1) {
        tp.selectBumperByIndex(bIdx);
        tp.draggingBumperIndex = bIdx;
        this.game.scene.dragRotateBumper(bIdx, point);
        this.game.sfx.play("click");
        return;
      }

      // Priority 2: Drag-tilt Silo-Chute Thermopile Arrays
      const tpIdx = this.game.scene.hitTestThermopile(point);
      if (tp && tpIdx !== -1) {
        tp.selectByIndex(tpIdx);
        tp.draggingIndex = tpIdx;
        this.game.scene.aimThermopile(tpIdx, point);
        this.game.sfx.play("click");
        return;
      }

      // Priority 3: Activate Cooling Ember (Shift+Click tests direct unbounced rejection!)
      const emberIdx = this.game.scene.hitTestEmber(point);
      if (emberIdx !== -1 && this.game.scene.activateEmber(emberIdx, { directTest: Boolean(event && event.shiftKey) })) {
        this.game.sfx.play("pulse");
        return;
      }

      // Priority 4: Emergency vent silo
      const index = this.game.scene.hitTest(point);
      this.game.scene.hoveredSiloIndex = index;
      if (index !== -1 && this.game.scene.ventSilo(index)) {
        this.game.sfx.play("vent");
      }
    }

    onPointerUp() {
      if (this.game.scene.thermopiles) {
        this.game.scene.thermopiles.draggingIndex = -1;
        this.game.scene.thermopiles.draggingBumperIndex = -1;
      }
    }

    onKeyDown(event, repeat) {
      if (repeat) return;
      if (event.code === "Tab" || event.code === "KeyB") {
        event.preventDefault();
        this.game.scene.thermopiles?.selectNextBumper(1);
        this.game.sfx.play("click");
      } else if (event.code === "KeyP" || event.code === "Escape") {
        this.game.sfx.play("click");
        this.game.stateManager.transition(STATES.PAUSED);
      } else if (event.code === "KeyG") {
        const level = this.game.getActiveLevel();
        this.game.saveStore.recordRun(level.id, this.game.scene.energyHarvestedKJ, false, this.game.score);
        this.game.sfx.play("fail");
        this.game.stateManager.transition(STATES.GAME_OVER, {
          victory: false,
          levelId: level.id,
          unlockedNextId: null,
          reason: "Cycle ended manually by operator.",
          score: this.game.score,
          lines: this.game.linesCompleted,
          energyKJ: this.game.scene.energyHarvestedKJ,
          elapsed: this.game.scene.elapsedSession,
        });
      } else if (event.key >= "1" && event.key <= String(CONFIG.siloCount)) {
        if (this.game.scene.ventSilo(Number(event.key) - 1)) {
          this.game.sfx.play("vent");
        }
      }
    }
  }

  class PausedState extends GameState {
    constructor(game) {
      super(STATES.PAUSED, game);
    }

    enter() {
      const lvl = this.game.getActiveLevel();
      const label = document.getElementById("paused-level-label");
      if (label) label.textContent = `${lvl.code} · ${lvl.name}`;
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, { interactive: false });
    }

    onKeyDown(event, repeat) {
      if (!repeat && (event.code === "KeyP" || event.code === "Escape" || event.code === "Enter")) {
        this.game.pendingJumpPress = false;
        this.game.pendingInteractPress = false;
        this.game.sfx.play("click");
        this.game.stateManager.transition(STATES.PLAYING);
      }
    }
  }

  class GameOverState extends GameState {
    constructor(game) {
      super(STATES.GAME_OVER, game);
      this.lastParams = {};
      this.autoNextTimer = null;
      this.autoCountdownInterval = null;
    }

    enter(params = {}) {
      this._clearAutoNext();
      this.lastParams = params;
      const eyebrowEl = document.getElementById("gameover-eyebrow");
      const headingEl = document.getElementById("gameover-heading");
      const summaryEl = document.getElementById("gameover-summary");
      const energyEl = document.getElementById("summary-energy");
      const timeEl = document.getElementById("summary-time");
      const unlockBanner = document.getElementById("unlock-banner");
      const nextBtn = document.getElementById("btn-next-level");
      const autoNote = document.getElementById("auto-next-note");

      const victory = Boolean(params.victory);
      if (eyebrowEl) eyebrowEl.textContent = victory ? "Sector Complete" : "Cycle Ended";
      if (headingEl) headingEl.textContent = victory ? "Level Cleared!" : (params.heading || "Cycle Ended");
      if (summaryEl) {
        summaryEl.textContent = params.reason || "Explore, align bumpers, and try again at your own pace.";
      }
      const summaryScore = document.getElementById("summary-score");
      if (summaryScore) {
        summaryScore.textContent = String(Math.round(params.score || 0));
      }
      if (energyEl) {
        energyEl.textContent = `${formatNumber(params.energyKJ || 0, 1)} kJ`;
      }
      if (timeEl) {
        timeEl.textContent = `${params.lines || 0} · ${formatNumber(params.elapsed || 0, 1)} s`;
      }

      if (unlockBanner) {
        if (params.unlockedNextId) {
          const nextLvl = LEVELS.find((l) => l.id === params.unlockedNextId);
          unlockBanner.textContent = nextLvl
            ? `★ Level ${nextLvl.id}: ${nextLvl.name} Unlocked!`
            : "★ Next Level Unlocked!";
          unlockBanner.hidden = false;
        } else {
          unlockBanner.hidden = true;
        }
      }

      const nextId = (params.levelId || this.game.activeLevelId) + 1;
      const canGoNext = victory && nextId <= LEVELS.length && this.game.saveStore.isUnlocked(nextId);
      if (nextBtn) {
        nextBtn.hidden = !canGoNext;
        if (canGoNext) {
          nextBtn.textContent = `Play Level ${nextId}`;
        }
      }

      // Smooth automatic transition straight into Level 2 (and next levels) after celebration
      if (autoNote) {
        if (canGoNext) {
          let secs = 3;
          autoNote.hidden = false;
          autoNote.textContent = `Transitioning to Level ${nextId} in ${secs}s…`;
          this.autoCountdownInterval = window.setInterval(() => {
            secs -= 1;
            if (secs > 0) {
              autoNote.textContent = `Transitioning to Level ${nextId} in ${secs}s…`;
            } else {
              this._clearAutoNext();
            }
          }, 1000);
          this.autoNextTimer = window.setTimeout(() => {
            this._clearAutoNext();
            if (this.game.stateManager.current?.name === STATES.GAME_OVER) {
              this.game.startLevel(nextId, { withCurtain: true });
            }
          }, 3000);
        } else {
          autoNote.hidden = true;
        }
      }

      this.game.refreshMenuBadges();
    }

    exit() {
      this._clearAutoNext();
    }

    _clearAutoNext() {
      if (this.autoNextTimer) {
        window.clearTimeout(this.autoNextTimer);
        this.autoNextTimer = null;
      }
      if (this.autoCountdownInterval) {
        window.clearInterval(this.autoCountdownInterval);
        this.autoCountdownInterval = null;
      }
      const autoNote = document.getElementById("auto-next-note");
      if (autoNote) autoNote.hidden = true;
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, { interactive: false });
    }

    onKeyDown(event, repeat) {
      if (!repeat && (event.code === "Enter" || event.code === "Space" || event.code === "KeyR")) {
        this.game.sfx.play("confirm");
        this.game.startLevel(this.game.activeLevelId);
      } else if (!repeat && event.code === "Escape") {
        this.game.sfx.play("click");
        this.game.stateManager.transition(STATES.MENU);
      }
    }
  }

  // ------------------------------------------------------------------------
  // Main Game Loop & Orchestrator
  // ------------------------------------------------------------------------
  class GranaryThermopileGame {
    constructor(canvas, container) {
      this.canvas = canvas;
      this.container = container;
      this.assets = new AssetLoader();
      this.saveStore = new SaveStore(CONFIG.saveKey);
      this.sfx =
        typeof window.GranaryAudio === "function"
          ? new window.GranaryAudio(() => this.saveStore.data.settings)
          : { play: () => {}, unlock: () => {}, setMood: () => {}, syncMusicState: () => {} };

      this.scene = new window.GrainElevatorEnvironment({
        siloCount: CONFIG.siloCount,
        ventCooldown: CONFIG.ventCooldown,
        ventCoolingAmount: CONFIG.ventCoolingAmount,
        overheatThreshold: CONFIG.overheatThreshold,
        ambientTempC: CONFIG.ambientTempC,
        maxTempC: CONFIG.maxTempC,
        enableAtmosphere: this.saveStore.data.settings.atmosphere,
      });

      this.activeLevelId = clamp(this.saveStore.data.selectedLevel, 1, this.saveStore.data.unlockedLevel);
      this.score = 0;
      this.linesCompleted = 0;
      this.debugEnabled = false;
      this.uiHidden = false;
      this.resetArmedTimer = null;
      this.pendingJumpPress = false;
      this.pendingInteractPress = false;

      // Seed Level 1 (Tutorial) cleanly so the menu screen matches the first experience!
      this.scene.layoutMode = LEVELS[0].layoutMode || "tutorial";
      this.scene.disableMovingMachinery = Boolean(LEVELS[0].disableMovingMachinery);
      this.scene.capHeatBelowOverheat = Boolean(LEVELS[0].capHeatBelowOverheat);
      this.scene.isTutorial = Boolean(LEVELS[0].isTutorial);
      this.scene.configureThermopiles(LEVELS[0].thermopiles || {});
      this.scene.configureEmbers(LEVELS[0].embers);
      this.scene.configureDoor(LEVELS[0].door);
      this.scene.configureHoppers(LEVELS[0].hoppers || []);

      this.rafId = null;
      this.lastTimestamp = 0;
      this.fps = 0;
      this.frameDt = 0;

      this.surface = new CanvasSurface(canvas, container, (w, h) => {
        this.stateManager?.notifyResize(w, h);
      });

      this.stateManager = new StateManager((nextName) => {
        this._syncUIForState(nextName);
      });

      this.input = new InputManager(canvas, this.surface, {
        onKeyDown: (e, repeat) => this._handleGlobalKeyDown(e, repeat),
        onPointerMove: (pt, e) => {
          if (this.saveStore.data.settings.parallax && this.surface.width > 0) {
            this.scene.setPointerParallax((pt.x / this.surface.width) * 2 - 1);
          } else {
            this.scene.setPointerParallax(0);
          }
          this.stateManager.current?.onPointerMove(pt, e);
        },
        onPointerDown: (pt, e) => this.stateManager.current?.onPointerDown(pt, e),
        onPointerUp: (pt, e) => this.stateManager.current?.onPointerUp(pt, e),
      });

      this.stateManager
        .register(new BootState(this))
        .register(new MenuState(this))
        .register(new LevelSelectState(this))
        .register(new SubScreenState(STATES.INSTRUCTIONS, this))
        .register(new SubScreenState(STATES.SETTINGS, this))
        .register(new SubScreenState(STATES.CREDITS, this))
        .register(new PlayingState(this))
        .register(new PausedState(this))
        .register(new GameOverState(this));

      this._bindControls();
      this._bindWheelControl();
      this._syncSettingsUI();
      this.refreshMenuBadges();
      this.renderLevelCards();
    }

    getActiveLevel() {
      return LEVELS.find((l) => l.id === this.activeLevelId) || LEVELS[0];
    }

    getDefaultPlayLevelId() {
      return this.saveStore.isUnlocked(this.activeLevelId) ? this.activeLevelId : 1;
    }

    transitionWithCurtain(callback) {
      const curtain = document.getElementById("transition-curtain");
      if (!curtain) {
        callback();
        return;
      }
      if (this._curtainTimer) {
        window.clearTimeout(this._curtainTimer);
        this._curtainTimer = null;
      }
      curtain.classList.add("is-visible");
      this._curtainTimer = window.setTimeout(() => {
        this._curtainTimer = null;
        callback();
        window.requestAnimationFrame(() => {
          curtain.classList.remove("is-visible");
        });
      }, 320);
    }

    startLevel(levelId, { withCurtain = false } = {}) {
      if (!this.saveStore.isUnlocked(levelId)) {
        this.sfx.play("locked");
        return false;
      }
      const launch = () => {
        this.activeLevelId = levelId;
        this.saveStore.data.selectedLevel = levelId;
        this.saveStore.save();
        this.stateManager.transition(STATES.PLAYING, { reset: true, force: true });
      };
      if (withCurtain) {
        this.transitionWithCurtain(launch);
      } else {
        launch();
      }
      return true;
    }

    start() {
      this.surface.attach();
      this.input.attach();
      this.stateManager.transition(STATES.BOOT, { force: true });

      this.lastTimestamp = performance.now();
      const tick = (now) => {
        const rawDt = (now - this.lastTimestamp) / 1000;
        this.lastTimestamp = now;
        const dt = clamp(rawDt, 0, CONFIG.maxDeltaSeconds);
        this.frameDt = dt;
        if (rawDt > 0) {
          const instantFps = 1 / rawDt;
          this.fps = this.fps === 0 ? instantFps : lerp(this.fps, instantFps, 0.12);
        }

        try {
          this.stateManager.update(dt);
          this.stateManager.render(this.surface.ctx, this.surface.width, this.surface.height);

          if (this.debugEnabled) {
            this._renderDiagnostics(this.surface.ctx);
          }
        } catch (err) {
          console.error("[GranaryThermopile] Frame error:", err);
        }

        this.rafId = window.requestAnimationFrame(tick);
      };

      this.rafId = window.requestAnimationFrame(tick);
    }

    stop() {
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.input.destroy();
      this.surface.destroy();
    }

    toggleDebug() {
      this.debugEnabled = !this.debugEnabled;
      this.scene.showColliders = this.debugEnabled;
      const btn = document.getElementById("btn-debug");
      if (btn) btn.setAttribute("aria-pressed", String(this.debugEnabled));
    }

    toggleUI() {
      this.uiHidden = !this.uiHidden;
      const shell = document.getElementById("app-shell");
      if (shell) shell.classList.toggle("ui-hidden", this.uiHidden);
      const btn = document.getElementById("btn-ui");
      if (btn) {
        btn.setAttribute("aria-pressed", String(this.uiHidden));
        btn.textContent = this.uiHidden ? "Show UI" : "Hide UI";
      }
    }

    refreshMenuBadges() {
      const unlocked = this.saveStore.data.unlockedLevel;
      const playMeta = document.getElementById("menu-play-meta");
      const levelsMeta = document.getElementById("menu-levels-meta");
      const counterEl = document.getElementById("levels-unlock-counter");
      if (playMeta) playMeta.textContent = `Level ${this.getDefaultPlayLevelId()}`;
      if (levelsMeta) levelsMeta.textContent = `${unlocked} / ${LEVELS.length} Unlocked`;
      if (counterEl) {
        const cleared = this.saveStore.data.completedLevels.length;
        counterEl.textContent = `${unlocked} / ${LEVELS.length} Unlocked · ${cleared} Cleared (Saved)`;
      }
    }

    renderLevelCards() {
      const grid = document.getElementById("level-grid");
      const feedback = document.getElementById("level-select-feedback");
      if (!grid) return;

      grid.innerHTML = "";
      this.refreshMenuBadges();

      LEVELS.forEach((level) => {
        const unlocked = this.saveStore.isUnlocked(level.id);
        const completed = this.saveStore.isCompleted(level.id);
        const best = this.saveStore.data.bestEnergy[level.id];
      const bestScore = this.saveStore.data.bestScore[level.id];

        const card = document.createElement("button");
        card.type = "button";
        card.setAttribute("role", "listitem");
        card.className = `level-card ${unlocked ? "level-card-unlocked" : "level-card-locked"}`;
        card.setAttribute("aria-disabled", String(!unlocked));

        const statusClass = !unlocked
          ? "status-locked"
          : completed
          ? "status-complete"
          : "status-ready";
        const statusText = !unlocked ? "Locked" : completed ? "Completed" : "Unlocked";

        const lockOverlay = unlocked
          ? ""
          : `<div class="level-lock-overlay" aria-hidden="true">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                 <rect x="4" y="11" width="16" height="10" rx="2" fill="rgba(20,18,20,0.75)"/>
                 <path d="M8 11V7a4 4 0 0 1 8 0v4"/>
                 <circle cx="12" cy="16" r="1.2" fill="currentColor"/>
               </svg>
             </div>`;

        card.innerHTML = `
          <div class="level-thumb">
            ${level.thumb}
            ${lockOverlay}
          </div>
          <div class="level-badge-row">
            <span class="level-num">Level ${level.id} · ${level.difficulty}</span>
            <span class="level-status ${statusClass}">${statusText}</span>
          </div>
          <h3 class="level-card-title">${level.name}</h3>
          <p class="level-card-desc">${unlocked ? level.description : `Complete Level ${level.id - 1} to unlock this furnace shift.`}</p>
          <div class="level-meta-row">
            <span>Goal: <strong>${level.targetEnergyKJ} kJ</strong></span>
            <span>${bestScore !== undefined ? `Best: <strong>${bestScore} pts</strong>` : best !== undefined ? `Best: <strong>${formatNumber(best, 1)} kJ</strong>` : unlocked ? "Ready" : "Locked"}</span>
          </div>
        `;

        card.addEventListener("click", () => {
          if (unlocked) {
            this.sfx.play("confirm");
            this.startLevel(level.id);
          } else {
            this.sfx.play("locked");
            card.classList.remove("is-shaking");
            void card.offsetWidth; // trigger reflow to restart shake
            card.classList.add("is-shaking");
            if (feedback) {
              feedback.textContent = `Level ${level.id} is locked — complete Level ${level.id - 1} first!`;
            }
          }
        });

        grid.appendChild(card);
      });
    }

    updateTelemetryHUD() {
      const level = this.getActiveLevel();
      const door = this.scene.door;
      const tpSys = this.scene.thermopiles;
      const tpSum = tpSys ? tpSys.getSummary() : { avgPct: 0, fullCount: 0, activeTotal: 1 };
      const energy = this.scene.energyHarvestedKJ;
      const energyPct = clamp((energy / Math.max(1, level.targetEnergyKJ)) * 100, 0, 100);
      const phaseLabel =
        door && door.unlocked
          ? "EXIT OPEN"
          : door && door.unlockedStages > 0
          ? `SEAL ${door.unlockedStages}/${door.requiredArrays.length}`
          : tpSum.avgPct > 0
          ? "CHARGING"
          : level.isTutorial
          ? "LEARN"
          : "INIT";

      const lvlEl = document.getElementById("hud-level-badge");
      if (lvlEl) {
        lvlEl.textContent = door && door.unlocked
          ? `LVL ${level.id} · EXIT OPEN!`
          : `LVL ${level.id} · ${tpSum.avgPct}% PILE`;
      }

      const el = document.getElementById("hud-telemetry");
      if (el) {
        el.textContent = level.isTutorial
          ? `${formatNumber(energy, 0)} kJ · Saved`
          : `HP ${this.scene.playerHP}/${this.scene.maxPlayerHP} · ${this.score} pts`;
      }

      // Update live animated telemetry strip (diff-cached for crisp 60 FPS)
      const sig = `${level.id}|${phaseLabel}|${this.score}|${this.linesCompleted}|${Math.round(energy)}|${tpSum.avgPct}|${this.scene.playerHP}`;
      if (this._lastTeleSig !== sig) {
        this._lastTeleSig = sig;
        const tLvl = document.getElementById("tele-level");
        const tPhase = document.getElementById("tele-phase");
        const tScore = document.getElementById("tele-score");
        const tLines = document.getElementById("tele-lines");
        const tHpWrap = document.getElementById("tele-hp-wrap");
        const tHp = document.getElementById("tele-hp");
        const tEnergyVal = document.getElementById("tele-energy-val");
        const tEnergyBar = document.getElementById("tele-energy-bar");
        const tChargeVal = document.getElementById("tele-charge-val");
        const tChargeBar = document.getElementById("tele-charge-bar");

        if (tLvl) tLvl.textContent = `LVL ${level.id} · ${level.code}`;
        if (tPhase) {
          tPhase.textContent = `PHASE: ${phaseLabel}`;
          tPhase.classList.toggle("is-open", Boolean(door && door.unlocked));
        }
        if (tScore) tScore.textContent = String(this.score);
        if (tLines) tLines.textContent = String(this.linesCompleted);
        if (tHpWrap) tHpWrap.hidden = Boolean(level.isTutorial);
        if (tHp) tHp.textContent = `${this.scene.playerHP}/${this.scene.maxPlayerHP}`;
        if (tEnergyVal) tEnergyVal.textContent = `${formatNumber(energy, 0)} / ${level.targetEnergyKJ} kJ`;
        if (tEnergyBar) tEnergyBar.style.width = `${energyPct.toFixed(1)}%`;
        if (tChargeVal) tChargeVal.textContent = `${tpSum.avgPct}%`;
        if (tChargeBar) tChargeBar.style.width = `${tpSum.avgPct}%`;
      }

      // Separate per-array charging indicators panel (Levels 2 & 3)
      const arraysHud = document.getElementById("arrays-hud");
      if (arraysHud) {
        const showArrays =
          !level.isTutorial && this.stateManager.current?.name === STATES.PLAYING;
        arraysHud.hidden = !showArrays;
        if (showArrays && this.scene.thermopiles && this.scene.door) {
          const tpSys = this.scene.thermopiles;
          const door = this.scene.door;
          const html = tpSys.arrays
            .map((a) => {
              const reqPos = door.requiredArrays.indexOf(a.index);
              const isReleased = reqPos !== -1 && reqPos < door.unlockedStages;
              const minD = tpSys.getMinDistinctEmbers(a.index);
              const haveD = a.sourceEmbers ? a.sourceEmbers.size : 0;
              const pips =
                minD > 1
                  ? Array.from({ length: minD }, (_, k) => (k < haveD ? "●" : "○")).join("")
                  : "";
              const badge =
                reqPos !== -1
                  ? `<span class="arr-seal ${isReleased ? "is-open" : ""}">S${reqPos + 1}</span>`
                  : "";
              const status = a.state === "FULL" ? "FULL" : `${Math.round(a.charge)}%`;
              return `<div class="arr-meter ${a.state === "FULL" ? "is-full" : ""} ${isReleased ? "is-released" : ""}">
                <div class="arr-meter-top"><span>BIN 0${a.index + 1}</span>${badge}</div>
                <div class="arr-bar"><div class="arr-bar-fill" style="width:${Math.round(a.charge)}%"></div></div>
                <div class="arr-meter-bot"><span>${status}</span><span class="arr-pips">${pips}</span></div>
              </div>`;
            })
            .join("");
          if (this._lastArraysHudHTML !== html) {
            this._lastArraysHudHTML = html;
            arraysHud.innerHTML = html;
          }
        }
      }

      // Live progressive checklist & 4-step guidance inside the controlled tutorial level
      const checklist = document.getElementById("tutorial-checklist");
      if (checklist) {
        const showChecklist =
          level.isTutorial && this.stateManager.current?.name === STATES.PLAYING;
        checklist.hidden = !showChecklist;
        if (showChecklist) {
          const tpSys = this.scene.thermopiles;
          const tp0 = tpSys ? tpSys.arrays[0] : null;
          const door = this.scene.door;
          const aimLocked = Boolean(this.scene.embers && this.scene.embers.tutorialAimLocked);

          const mark = (id, done, text) => {
            const chip = document.getElementById(id);
            if (!chip) return;
            chip.classList.toggle("is-done", done);
            chip.innerHTML = `${done ? "✓" : "○"} ${text}`;
          };

          mark("tut-chip-array", Boolean(tpSys && tpSys.arrayAdjustedOnce), 'Tilt Array <kbd>[</kbd>/<kbd>]</kbd>');
          mark("tut-chip-bumper", aimLocked || Boolean(tp0 && tp0.charge > 0), 'Aim Bumper <kbd>Q</kbd>/<kbd>E</kbd>');
          mark("tut-chip-bounce", Boolean(tp0 && tp0.charge >= 100), "Bounce Charge");
          mark("tut-chip-exit", Boolean(door && door.unlocked), "Enter EXIT");
        }
      }

      const hintEl = document.getElementById("play-hint");
      if (hintEl && this.stateManager.current?.name === STATES.PLAYING) {
        if (level.isTutorial) {
          const door = this.scene.door;
          const tp0 = this.scene.thermopiles ? this.scene.thermopiles.arrays[0] : null;
          const aimLocked = Boolean(this.scene.embers && this.scene.embers.tutorialAimLocked);
          if (door && door.unlocked) {
            hintEl.innerHTML =
              '<strong>Step 4/4:</strong> Door unlocked! Follow the cyan floor arrows into the glowing <strong>EXIT</strong> doorway!';
          } else if (tp0 && tp0.charge >= 50) {
            hintEl.innerHTML =
              '<strong>Step 3/4:</strong> Great indirect bounce! Trigger the ember once more for <strong>100% FULL</strong> (direct hits are rejected).';
          } else if (!aimLocked) {
            hintEl.innerHTML =
              '<strong>Step 1/4:</strong> Rotate the <strong>Bumper Wall</strong> (<kbd>Q</kbd>/<kbd>E</kbd> or drag) until the bounce ray turns <strong>cyan</strong>!';
          } else {
            hintEl.innerHTML =
              '<strong>Step 2/4:</strong> Aim locked! Explore left (<kbd>A</kbd>/<kbd>D</kbd> + <kbd>Space</kbd>) &amp; touch/<kbd>F</kbd>/click the glowing <strong>Ember</strong>!';
          }
        } else {
          hintEl.innerHTML =
            '<kbd>A</kbd>/<kbd>D</kbd> Move · <kbd>Space</kbd> Jump · <kbd>Q</kbd>/<kbd>E</kbd> or Drag Bumper · <kbd>F</kbd>/Click Ember · Enter Open <strong>EXIT</strong> Door';
        }
      }
    }

    _syncSettingsUI() {
      const s = this.saveStore.data.settings;
      const musEl = document.getElementById("setting-music");
      const sfxEl = document.getElementById("setting-sfx");
      const parEl = document.getElementById("setting-parallax");
      const atmEl = document.getElementById("setting-atmosphere");
      if (musEl) musEl.checked = s.music;
      if (sfxEl) sfxEl.checked = s.sfx;
      if (parEl) parEl.checked = s.parallax;
      if (atmEl) atmEl.checked = s.atmosphere;
      this.sfx.syncMusicState?.();
      this.scene.enableAtmosphere = s.atmosphere;
      if (!s.parallax) this.scene.setPointerParallax(0);
    }

    consumePlayerInput() {
      const keys = this.input.keysDown;
      const jumpPressed = this.pendingJumpPress;
      const interactPressed = this.pendingInteractPress;
      this.pendingJumpPress = false;
      this.pendingInteractPress = false;
      return {
        left: keys.has("KeyA") || keys.has("ArrowLeft"),
        right: keys.has("KeyD") || keys.has("ArrowRight"),
        down: keys.has("KeyS") || keys.has("ArrowDown"),
        jumpHeld: keys.has("Space") || keys.has("KeyW") || keys.has("ArrowUp"),
        jumpPressed,
        interactPressed,
        directTest: keys.has("ShiftLeft") || keys.has("ShiftRight"),
        bumperLeft: keys.has("KeyQ"),
        bumperRight: keys.has("KeyE"),
        tiltLeft: keys.has("BracketLeft"),
        tiltRight: keys.has("BracketRight"),
      };
    }

    _bindWheelControl() {
      this.canvas.addEventListener(
        "wheel",
        (e) => {
          if (this.stateManager.current?.name !== STATES.PLAYING) return;
          const tp = this.scene.thermopiles;
          if (!tp) return;
          e.preventDefault();
          const pt = this.surface.toCanvasPoint(e.clientX, e.clientY);
          const bHit = this.scene.hitTestBumper(pt);
          if (bHit !== -1) {
            tp.selectBumperByIndex(bHit);
            tp.adjustBumperAngle(bHit, e.deltaY > 0 ? 4 : -4);
            return;
          }
          const aHit = this.scene.hitTestThermopile(pt);
          if (aHit !== -1) {
            tp.selectByIndex(aHit);
            tp.adjustAngle(aHit, e.deltaY > 0 ? 4 : -4);
            return;
          }
          tp.adjustBumperAngle(tp.selectedBumperIndex, e.deltaY > 0 ? 4 : -4);
        },
        { passive: false }
      );
    }

    _handleGlobalKeyDown(event, repeat) {
      if (!repeat && event.code === "KeyD" && this.stateManager.current?.name !== STATES.PLAYING) {
        this.toggleDebug();
        return;
      }
      if (!repeat && event.code === "F3") {
        event.preventDefault();
        this.toggleDebug();
        return;
      }
      if (!repeat && event.code === "KeyH") {
        this.toggleUI();
        return;
      }
      if (
        !repeat &&
        this.stateManager.current?.name === STATES.PLAYING &&
        (event.code === "Space" || event.code === "KeyW" || event.code === "ArrowUp")
      ) {
        this.pendingJumpPress = true;
      }
      if (
        !repeat &&
        this.stateManager.current?.name === STATES.PLAYING &&
        event.code === "KeyF"
      ) {
        this.pendingInteractPress = true;
      }
      this.stateManager.current?.onKeyDown(event, repeat);
    }

    _bindControls() {
      const on = (id, handler) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("click", handler);
      };

      // Main menu navigation
      on("btn-play", () => {
        this.sfx.play("confirm");
        this.startLevel(this.getDefaultPlayLevelId());
      });
      on("btn-levels", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.LEVEL_SELECT);
      });
      on("btn-instructions", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.INSTRUCTIONS);
      });
      on("btn-settings", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.SETTINGS);
      });
      on("btn-credits", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.CREDITS);
      });

      // Generic back buttons
      document.querySelectorAll("[data-nav]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const target = btn.getAttribute("data-nav");
          if (target) {
            this.sfx.play("click");
            this.stateManager.transition(target);
          }
        });
      });

      // Instructions play shortcut
      on("btn-instructions-play", () => {
        this.sfx.play("confirm");
        this.startLevel(this.getDefaultPlayLevelId());
      });

      // Pause / Game Over controls
      on("btn-resume", () => {
        this.sfx.play("confirm");
        this.stateManager.transition(STATES.PLAYING);
      });
      on("btn-pause", () => {
        const cur = this.stateManager.current?.name;
        this.sfx.play("click");
        if (cur === STATES.PLAYING) {
          this.stateManager.transition(STATES.PAUSED);
        } else if (cur === STATES.PAUSED) {
          this.stateManager.transition(STATES.PLAYING);
        }
      });
      on("btn-hud-restart", () => {
        this.sfx.play("confirm");
        this.startLevel(this.activeLevelId, { withCurtain: true });
      });
      on("btn-pause-restart", () => {
        this.sfx.play("confirm");
        this.startLevel(this.activeLevelId, { withCurtain: true });
      });
      on("btn-pause-levels", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.LEVEL_SELECT);
      });
      on("btn-pause-menu", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.MENU);
      });
      on("btn-over-levels", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.LEVEL_SELECT);
      });
      on("btn-over-menu", () => {
        this.sfx.play("click");
        this.stateManager.transition(STATES.MENU);
      });
      on("btn-retry", () => {
        this.sfx.play("confirm");
        this.startLevel(this.activeLevelId);
      });
      on("btn-next-level", () => {
        const nextId = this.activeLevelId + 1;
        this.sfx.play("confirm");
        this.startLevel(nextId, { withCurtain: true });
      });

      // HUD utilities
      on("btn-debug", () => this.toggleDebug());
      on("btn-ui", () => this.toggleUI());

      // Settings toggles
      const bindToggle = (id, key) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("change", () => {
          this.saveStore.data.settings[key] = el.checked;
          this.saveStore.save();
          this._syncSettingsUI();
          this.sfx.play("click");
        });
      };
      bindToggle("setting-music", "music");
      bindToggle("setting-sfx", "sfx");
      bindToggle("setting-parallax", "parallax");
      bindToggle("setting-atmosphere", "atmosphere");

      // Unlock Web Audio music & SFX seamlessly on first user interaction
      const unlockOnce = () => {
        this.sfx.unlock?.();
        window.removeEventListener("pointerdown", unlockOnce);
        window.removeEventListener("keydown", unlockOnce);
      };
      window.addEventListener("pointerdown", unlockOnce, { once: true });
      window.addEventListener("keydown", unlockOnce, { once: true });

      // Double-click inline Reset Progress confirmation
      const resetBtn = document.getElementById("btn-reset-progress");
      const resetDesc = document.getElementById("reset-desc");
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          if (!resetBtn.classList.contains("is-armed")) {
            resetBtn.classList.add("is-armed");
            resetBtn.textContent = "Confirm Reset";
            if (resetDesc) resetDesc.textContent = "Click again to re-lock Levels 2 & 3 and clear saved scores.";
            this.sfx.play("click");
            window.clearTimeout(this.resetArmedTimer);
            this.resetArmedTimer = window.setTimeout(() => {
              resetBtn.classList.remove("is-armed");
              resetBtn.textContent = "Reset";
              if (resetDesc) resetDesc.textContent = "Re-lock subsequent levels and clear saved best scores.";
            }, 3500);
            return;
          }

          window.clearTimeout(this.resetArmedTimer);
          this.saveStore.resetProgress();
          this.activeLevelId = 1;
          this.score = 0;
          this.linesCompleted = 0;
          this._lastTeleSig = "";
          this._lastArraysHudHTML = "";
          this.scene.layoutMode = LEVELS[0].layoutMode || "tutorial";
          this.scene.disableMovingMachinery = Boolean(LEVELS[0].disableMovingMachinery);
          this.scene.capHeatBelowOverheat = Boolean(LEVELS[0].capHeatBelowOverheat);
          this.scene.isTutorial = Boolean(LEVELS[0].isTutorial);
          this.scene.configureThermopiles(LEVELS[0].thermopiles || {});
          this.scene.configureEmbers(LEVELS[0].embers);
          this.scene.configureDoor(LEVELS[0].door);
          this.scene.configureHoppers(LEVELS[0].hoppers || []);
          this.scene.resetSilos();
          this.refreshMenuBadges();
          this.renderLevelCards();
          resetBtn.classList.remove("is-armed");
          resetBtn.textContent = "Cleared!";
          if (resetDesc) resetDesc.textContent = "Progress reset — only Level 1 is unlocked.";
          this.sfx.play("locked");
          window.setTimeout(() => {
            resetBtn.textContent = "Reset";
            if (resetDesc) resetDesc.textContent = "Re-lock subsequent levels and clear saved best scores.";
          }, 1800);
        });
      }
    }

    _syncUIForState(stateName) {
      const shell = document.getElementById("app-shell");
      if (shell) shell.classList.toggle("state-menu", stateName === STATES.MENU);

      const pill = document.getElementById("state-pill");
      if (pill) pill.textContent = stateName.replace("_", " ");

      const overlays = document.querySelectorAll("[data-state-ui]");
      overlays.forEach((overlay) => {
        const shouldShow = overlay.getAttribute("data-state-ui") === stateName;
        overlay.hidden = !shouldShow;
        overlay.classList.remove("is-leaving");
      });

      const showPause = stateName === STATES.PLAYING || stateName === STATES.PAUSED;
      const pauseBtn = document.getElementById("btn-pause");
      if (pauseBtn) {
        pauseBtn.hidden = !showPause;
        pauseBtn.textContent = stateName === STATES.PAUSED ? "Resume" : "Pause";
      }

      const restartBtn = document.getElementById("btn-hud-restart");
      if (restartBtn) restartBtn.hidden = !showPause;

      const teleStrip = document.getElementById("telemetry-strip");
      if (teleStrip) teleStrip.hidden = !showPause;

      const telemetry = document.getElementById("hud-telemetry");
      if (telemetry) telemetry.hidden = !showPause;

      const lvlBadge = document.getElementById("hud-level-badge");
      if (lvlBadge) lvlBadge.hidden = !showPause;

      const playHint = document.getElementById("play-hint");
      if (playHint) playHint.hidden = stateName !== STATES.PLAYING;

      const checklist = document.getElementById("tutorial-checklist");
      if (checklist && stateName !== STATES.PLAYING) {
        checklist.hidden = true;
      }

      const arraysHud = document.getElementById("arrays-hud");
      if (arraysHud && stateName !== STATES.PLAYING) {
        arraysHud.hidden = true;
      }

      // Sync adaptive background music mood & ducking to current state & level
      if (stateName === STATES.PLAYING) {
        const mood = `level${clamp(this.activeLevelId, 1, 3)}`;
        this.sfx.setMood?.(mood, false);
      } else if (stateName === STATES.PAUSED || stateName === STATES.GAME_OVER) {
        const mood = `level${clamp(this.activeLevelId, 1, 3)}`;
        this.sfx.setMood?.(mood, true);
      } else {
        this.sfx.setMood?.("menu", true);
      }
    }

    // Executable in-browser self-test suite (call GranaryThermopile.runSelfTest() in DevTools)
    runSelfTest() {
      const checks = [];
      const assert = (name, ok, detail = "") => checks.push({ name, status: ok ? "PASS" : "FAIL", detail });

      // 1. Registered game states
      const reqStates = Object.values(STATES);
      assert(
        "All game states registered",
        reqStates.every((s) => this.stateManager.states.has(s)),
        reqStates.join(", ")
      );

      // 2. Levels 1, 2 & 3 configured
      assert("3 sequential levels defined", LEVELS.length === 3, LEVELS.map((l) => l.name).join(" -> "));
      assert(
        "Level 1 tutorial has 1 ember, 1 bumper, 1 thermopile, 0 hoppers",
        LEVELS[0].embers.nodes.length === 1 &&
          LEVELS[0].thermopiles.activeBumperCount === 1 &&
          LEVELS[0].thermopiles.activeArrayIndices.length === 1 &&
          LEVELS[0].hoppers.length === 0,
        "Tutorial isolated cleanly"
      );
      assert(
        "Level 2 expanded has >=5 embers, >=6 bumpers, >=3 hoppers",
        LEVELS[1].layoutMode === "expanded" &&
          LEVELS[1].embers.nodes.length >= 5 &&
          LEVELS[1].thermopiles.activeBumperCount >= 6 &&
          LEVELS[1].hoppers.length >= 3,
        "Level 2 challenge verified"
      );

      // 3. Collision clamping on isolated explorer
      if (typeof window.IndustrialExplorer === "function") {
        const exp = new window.IndustrialExplorer();
        const bounds = { minX: 10, maxX: 470, minY: 6, groundY: 226 };
        exp.resetToFloor(4, 226);
        exp.update(0.05, { left: true, right: false, down: false, jumpHeld: false, jumpPressed: false }, bounds, []);
        assert("Left boundary wall clamps explorer", exp.x >= bounds.minX + exp.halfW, `x=${exp.x}`);
        exp.resetToFloor(200, 226);
        exp.update(0.02, { left: false, right: false, down: false, jumpHeld: true, jumpPressed: true }, bounds, []);
        assert("Jump launches upward with negative vy", exp.vy < 0 && !exp.grounded, `vy=${exp.vy.toFixed(1)}`);
      }

      // 4. Indirect-only thermopile & distinct ember gating
      if (typeof window.ThermopileArraySystem === "function") {
        const tp = new window.ThermopileArraySystem(4);
        tp.configure({ minDistinctEmbersPerArray: [2, 1, 1, 1] });
        const r1 = tp.addCharge(0, 50, 0);
        const dup = tp.addCharge(0, 50, 0);
        const r2 = tp.addCharge(0, 50, 1);
        assert(
          "Distinct cooling embers enforced on BIN 01",
          !r1.rejectedDuplicate && dup.rejectedDuplicate && r2.state === "FULL",
          `afterDup=${dup.charge}%, afterEmber2=${r2.charge}%`
        );
      }

      // 5. Sequential auxiliary door seal release
      if (typeof window.AuxiliaryDoorSystem === "function" && typeof window.ThermopileArraySystem === "function") {
        const tp = new window.ThermopileArraySystem(4);
        const door = new window.AuxiliaryDoorSystem();
        door.configure({ anchor: "headhouse_base", requiredArrays: [0, 1] });
        tp.addCharge(1, 100, 1); // fill seal 2 BEFORE seal 1
        door.update(0.05, { W: 480, wallW: 10, towerX: 72, towerW: 53, groundY: 226 }, [], tp, null);
        assert("Door blocks Seal 2 until Seal 1 is full", door.unlockedStages === 0 && !door.unlocked, `stages=${door.unlockedStages}`);
        tp.addCharge(0, 100, 0);
        door.update(0.05, { W: 480, wallW: 10, towerX: 72, towerW: 53, groundY: 226 }, [], tp, null);
        door.update(0.5, { W: 480, wallW: 10, towerX: 72, towerW: 53, groundY: 226 }, [], tp, null);
        assert("Door releases seals sequentially & unlocks", door.unlockedStages === 2 && door.unlocked, `stages=${door.unlockedStages}`);
      }

      // 6. No time-based / thermal-shutdown failure on Levels 1 & 2 (even after 200+ seconds)
      if (typeof window.GrainElevatorEnvironment === "function") {
        let noTimeFail = true;
        const details = [];
        for (const lvl of LEVELS.slice(0, 2)) {
          const testScene = new window.GrainElevatorEnvironment({
            siloCount: CONFIG.siloCount,
            overheatThreshold: CONFIG.overheatThreshold,
            heatRateMultiplier: lvl.heatRateMultiplier,
          });
          testScene.layoutMode = lvl.layoutMode || "tutorial";
          testScene.isTutorial = Boolean(lvl.isTutorial);
          testScene.capHeatBelowOverheat = Boolean(lvl.capHeatBelowOverheat);
          testScene.configureThermopiles(lvl.thermopiles || {});
          testScene.configureEmbers(lvl.embers);
          testScene.configureDoor(lvl.door);
          testScene.configureHoppers([]);
          testScene.resetSilos();
          let triggeredOverheat = false;
          for (let i = 0; i < 4000; i += 1) {
            const res = testScene.updateActive(0.05, 960, 540, null);
            if (res.overheated) {
              triggeredOverheat = true;
              break;
            }
          }
          const maxHeat = Math.max(...testScene.silos.map((s) => s.heat));
          if (triggeredOverheat || maxHeat >= CONFIG.overheatThreshold) noTimeFail = false;
          details.push(`L${lvl.id} maxHeat=${Math.round(maxHeat)}%`);
        }
        assert("No time-based or overheat failure (200s sim)", noTimeFail, details.join(", "));
      }

      // 7. Audio engine availability
      assert("Procedural music & SFX engine loaded", typeof window.GranaryAudio === "function", "audio.js ready");

      console.table(checks);
      return checks;
    }

    _renderDiagnostics(ctx) {
      const level = this.getActiveLevel();
      const exp = this.scene.explorer;
      const playerLine = exp
        ? `PLAYER  : ${Math.round(exp.x)},${Math.round(exp.y)} [${exp.animState}/${exp.onPlatformKind}]`
        : `PLAYER  : NONE`;
      const embSys = this.scene.embers;
      const readyCount = embSys ? embSys.nodes.filter((n) => n.ready).length : 0;
      const totalEmbers = embSys ? embSys.nodes.length : 0;
      const pulseCount = embSys ? embSys.pulses.length : 0;
      const tpSys = this.scene.thermopiles;
      const tpSum = tpSys ? tpSys.getSummary() : { fullCount: 0, chargingCount: 0, avgPct: 0 };
      const selB = tpSys && tpSys.bumpers[tpSys.selectedBumperIndex];
      const bumperLine = selB
        ? `BUMPER  : #${selB.id + 1} (${Math.round(selB.angleDeg)}°) · Q/E or Drag`
        : `BUMPER  : NONE`;
      const door = this.scene.door;
      const doorLine = door
        ? `DOOR    : ${door.unlocked ? "OPEN (Enter!)" : `LOCKED ${door.progress}%`} (${door.fullCount}/${door.requiredArrays.length} req)`
        : `DOOR    : NONE`;
      const lines = [
        `STATE   : ${this.stateManager.current?.name || "NONE"}`,
        `LEVEL   : ${level.id} (${this.saveStore.data.unlockedLevel}/${LEVELS.length} unlocked)`,
        playerLine,
        bumperLine,
        `ARRAYS  : ${tpSum.fullCount}/${tpSum.activeTotal || 4} FULL · ${tpSum.avgPct}% avg charge`,
        doorLine,
      ];

      ctx.save();
      const x = 16;
      const y = 132;
      const lineH = 16;
      const boxW = 264;
      const boxH = lines.length * lineH + 16;

      ctx.fillStyle = "rgba(12, 9, 10, 0.84)";
      ctx.strokeStyle = "rgba(242, 190, 65, 0.58)";
      ctx.lineWidth = 1;
      ctx.fillRect(x, y, boxW, boxH);
      ctx.strokeRect(x, y, boxW, boxH);

      ctx.font = '11px "Cascadia Code", Consolas, monospace';
      ctx.fillStyle = "#ffda63";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      lines.forEach((line, i) => {
        ctx.fillText(line, x + 10, y + 8 + i * lineH);
      });
      ctx.restore();
    }
  }

  // ------------------------------------------------------------------------
  // Bootstrap on DOM Ready
  // ------------------------------------------------------------------------
  function init() {
    const canvas = document.getElementById("game-canvas");
    const container = document.getElementById("canvas-frame");
    if (!canvas || !container) return;

    const game = new GranaryThermopileGame(canvas, container);
    window.GranaryThermopile = game;
    game.start();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();

/* ==========================================================================
   Granary Thermopile
   Core foundation: responsive DPR-aware Canvas, fixed-clamp game loop,
   asset loader, input manager, and reusable finite state machine.
   ========================================================================== */

(() => {
  "use strict";

  // ------------------------------------------------------------------------
  // Configuration & Constants
  // ------------------------------------------------------------------------
  const STATES = Object.freeze({
    BOOT: "BOOT",
    MENU: "MENU",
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
    palette: {
      skyTop: "#1a1410",
      skyMid: "#2b2017",
      skyBottom: "#17120e",
      ground: "#221a13",
      groundEdge: "#5e462d",
      brassLight: "#f4c772",
      brassMid: "#c99242",
      brassDark: "#6d481f",
      ironBody: "#2d241c",
      ironShadow: "#1b1510",
      ember: "#df6236",
      amber: "#f2b655",
      cool: "#6aa8a2",
      steam: "#e7decb",
      ink: "#f6ebd7",
      inkMuted: "#baa88b",
    },
  });

  // Register project assets here so BootState preloads them automatically.
  const ASSET_MANIFEST = [
    { key: "emblem", type: "image", src: "assets/thermopile-mark.svg" },
  ];

  // ------------------------------------------------------------------------
  // Utility Helpers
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
  // Asset Loader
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
          const progress = this.loadedCount / this.totalCount;
          onProgress?.(progress, `Loaded ${entry.key} (${this.loadedCount}/${this.totalCount})`);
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

    getImage(key) {
      return this.images.get(key) || null;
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
      if (!next) {
        throw new Error(`Unknown game state: ${name}`);
      }
      if (this.current === next && !params.force) {
        return;
      }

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

      updateBar(0.15, "Calibrating canvas surface…");

      this.game.assets
        .loadAll(ASSET_MANIFEST, (progress, message) => {
          updateBar(0.2 + progress * 0.8, message);
        })
        .then(() => {
          const errCount = this.game.assets.errors.length;
          updateBar(
            1,
            errCount > 0
              ? `Ready (${errCount} optional asset fallback)`
              : "All systems ready"
          );
          window.setTimeout(() => {
            if (this.game.stateManager.current?.name === STATES.BOOT) {
              this.game.stateManager.transition(STATES.MENU);
            }
          }, 260);
        });
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, {
        interactive: false,
      });
    }
  }

  class MenuState extends GameState {
    constructor(game) {
      super(STATES.MENU, game);
    }

    enter() {
      this.game.scene.hoveredSiloIndex = -1;
    }

    update(dt) {
      this.game.scene.updateAmbient(dt, this.game.surface.width, this.game.surface.height);
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, {
        interactive: false,
      });
    }

    onKeyDown(event, repeat) {
      if (!repeat && (event.code === "Enter" || event.code === "Space")) {
        this.game.stateManager.transition(STATES.PLAYING, { reset: true });
      }
    }
  }

  class PlayingState extends GameState {
    constructor(game) {
      super(STATES.PLAYING, game);
    }

    enter(params = {}) {
      if (params.reset) {
        this.game.scene.resetSilos();
      }
      this.game.updateTelemetryHUD();
    }

    update(dt) {
      const overheated = this.game.scene.updateActive(
        dt,
        this.game.surface.width,
        this.game.surface.height
      );
      this.game.updateTelemetryHUD();

      if (overheated) {
        this.game.stateManager.transition(STATES.GAME_OVER, {
          reason: `${overheated.label} reached thermal shutdown threshold.`,
          energyKJ: this.game.scene.energyHarvestedKJ,
          elapsed: this.game.scene.elapsedSession,
        });
      }
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, {
        interactive: true,
      });
    }

    onPointerMove(point) {
      this.game.scene.hoveredSiloIndex = this.game.scene.hitTest(point);
    }

    onPointerDown(point) {
      const index = this.game.scene.hitTest(point);
      this.game.scene.hoveredSiloIndex = index;
      if (index !== -1) {
        this.game.scene.ventSilo(index);
      }
    }

    onKeyDown(event, repeat) {
      if (repeat) return;
      if (event.code === "KeyP" || event.code === "Escape") {
        this.game.stateManager.transition(STATES.PAUSED);
      } else if (event.code === "KeyG") {
        this.game.stateManager.transition(STATES.GAME_OVER, {
          reason: "Cycle ended manually by operator.",
          energyKJ: this.game.scene.energyHarvestedKJ,
          elapsed: this.game.scene.elapsedSession,
        });
      } else if (event.key >= "1" && event.key <= String(CONFIG.siloCount)) {
        this.game.scene.ventSilo(Number(event.key) - 1);
      }
    }
  }

  class PausedState extends GameState {
    constructor(game) {
      super(STATES.PAUSED, game);
    }

    render(ctx, width, height) {
      // Keep the frozen scene responsive on resize while paused.
      this.game.scene.render(ctx, width, height, {
        interactive: false,
        emblem: this.game.assets.getImage("emblem"),
      });
    }

    onKeyDown(event, repeat) {
      if (!repeat && (event.code === "KeyP" || event.code === "Escape" || event.code === "Enter")) {
        this.game.stateManager.transition(STATES.PLAYING);
      }
    }
  }

  class GameOverState extends GameState {
    constructor(game) {
      super(STATES.GAME_OVER, game);
    }

    enter(params = {}) {
      const summaryEl = document.getElementById("gameover-summary");
      const energyEl = document.getElementById("summary-energy");
      const timeEl = document.getElementById("summary-time");

      if (summaryEl) {
        summaryEl.textContent =
          params.reason || "Silo temperature exceeded safe operating margin.";
      }
      if (energyEl) {
        energyEl.textContent = `${formatNumber(params.energyKJ || 0, 1)} kJ`;
      }
      if (timeEl) {
        timeEl.textContent = `${formatNumber(params.elapsed || 0, 1)} s`;
      }
    }

    render(ctx, width, height) {
      this.game.scene.render(ctx, width, height, {
        interactive: false,
      });
    }

    onKeyDown(event, repeat) {
      if (!repeat && (event.code === "Enter" || event.code === "Space" || event.code === "KeyR")) {
        this.game.stateManager.transition(STATES.PLAYING, { reset: true });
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
      this.scene = new window.GrainElevatorEnvironment({
        siloCount: CONFIG.siloCount,
        ventCooldown: CONFIG.ventCooldown,
        ventCoolingAmount: CONFIG.ventCoolingAmount,
        overheatThreshold: CONFIG.overheatThreshold,
        ambientTempC: CONFIG.ambientTempC,
        maxTempC: CONFIG.maxTempC,
      });

      this.debugEnabled = false;
      this.uiHidden = false;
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
          const normX = this.surface.width > 0 ? (pt.x / this.surface.width) * 2 - 1 : 0;
          this.scene.setPointerParallax(normX);
          this.stateManager.current?.onPointerMove(pt, e);
        },
        onPointerDown: (pt, e) => this.stateManager.current?.onPointerDown(pt, e),
        onPointerUp: (pt, e) => this.stateManager.current?.onPointerUp(pt, e),
      });

      this.stateManager
        .register(new BootState(this))
        .register(new MenuState(this))
        .register(new PlayingState(this))
        .register(new PausedState(this))
        .register(new GameOverState(this));

      this._bindControls();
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

        this.stateManager.update(dt);
        this.stateManager.render(this.surface.ctx, this.surface.width, this.surface.height);

        if (this.debugEnabled) {
          this._renderDiagnostics(this.surface.ctx);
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

    updateTelemetryHUD() {
      const el = document.getElementById("hud-telemetry");
      if (!el) return;
      const watts = Math.round(this.scene.currentWatts);
      const load = Math.round(this.scene.averageLoad());
      el.textContent = `${String(watts).padStart(3, "0")} W · ${load}% Load`;
    }

    _handleGlobalKeyDown(event, repeat) {
      if (!repeat && event.code === "KeyD") {
        this.toggleDebug();
        return;
      }
      if (!repeat && event.code === "KeyH") {
        this.toggleUI();
        return;
      }
      this.stateManager.current?.onKeyDown(event, repeat);
    }

    _bindControls() {
      const on = (id, handler) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("click", handler);
      };

      on("btn-start", () => this.stateManager.transition(STATES.PLAYING, { reset: true }));
      on("btn-resume", () => this.stateManager.transition(STATES.PLAYING));
      on("btn-pause", () => {
        const cur = this.stateManager.current?.name;
        if (cur === STATES.PLAYING) {
          this.stateManager.transition(STATES.PAUSED);
        } else if (cur === STATES.PAUSED) {
          this.stateManager.transition(STATES.PLAYING);
        }
      });
      on("btn-pause-menu", () => this.stateManager.transition(STATES.MENU));
      on("btn-over-menu", () => this.stateManager.transition(STATES.MENU));
      on("btn-retry", () => this.stateManager.transition(STATES.PLAYING, { reset: true }));
      on("btn-debug", () => this.toggleDebug());
      on("btn-ui", () => this.toggleUI());
    }

    _syncUIForState(stateName) {
      const pill = document.getElementById("state-pill");
      if (pill) pill.textContent = stateName;

      const overlays = document.querySelectorAll("[data-state-ui]");
      overlays.forEach((overlay) => {
        overlay.hidden = overlay.getAttribute("data-state-ui") !== stateName;
      });

      const pauseBtn = document.getElementById("btn-pause");
      if (pauseBtn) {
        const showPause = stateName === STATES.PLAYING || stateName === STATES.PAUSED;
        pauseBtn.hidden = !showPause;
        pauseBtn.textContent = stateName === STATES.PAUSED ? "Resume" : "Pause";
      }

      const telemetry = document.getElementById("hud-telemetry");
      if (telemetry) {
        telemetry.hidden = stateName !== STATES.PLAYING && stateName !== STATES.PAUSED;
      }

      const playHint = document.getElementById("play-hint");
      if (playHint) {
        playHint.hidden = stateName !== STATES.PLAYING;
      }
    }

    _renderDiagnostics(ctx) {
      const lines = [
        `STATE   : ${this.stateManager.current?.name || "NONE"}`,
        `FPS     : ${Math.round(this.fps)} (${(this.frameDt * 1000).toFixed(1)} ms)`,
        `PIXEL   : ${this.scene.bufW}x${this.scene.bufH} @ ${this.scene.scale.toFixed(2)}x`,
        `CANVAS  : ${this.surface.width}x${this.surface.height} css @ ${this.surface.dpr}x DPR`,
        `POINTER : ${Math.round(this.input.pointer.x)}, ${Math.round(this.input.pointer.y)}`,
        `ASSETS  : ${this.assets.loadedCount}/${this.assets.totalCount} loaded`,
      ];

      ctx.save();
      const x = 16;
      const y = 56;
      const lineH = 16;
      const boxW = 248;
      const boxH = lines.length * lineH + 16;

      ctx.fillStyle = "rgba(12, 9, 7, 0.82)";
      ctx.strokeStyle = "rgba(217, 164, 82, 0.55)";
      ctx.lineWidth = 1;
      ctx.fillRect(x, y, boxW, boxH);
      ctx.strokeRect(x, y, boxW, boxH);

      ctx.font = '11px "Cascadia Code", Consolas, monospace';
      ctx.fillStyle = "#f4c772";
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

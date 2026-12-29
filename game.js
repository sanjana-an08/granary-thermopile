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
  // Shared Thermopile World Renderer (reused across Menu, Play, Pause, Over)
  // ------------------------------------------------------------------------
  class GranaryScene {
    constructor() {
      this.silos = [];
      this.particles = [];
      this.time = 0;
      this.elapsedSession = 0;
      this.energyHarvestedKJ = 0;
      this.currentWatts = 0;
      this.hoveredSiloIndex = -1;
      this.resetSilos();
    }

    resetSilos() {
      this.silos = Array.from({ length: CONFIG.siloCount }, (_, index) => ({
        index,
        label: `BIN 0${index + 1}`,
        heat: 24 + index * 9, // 0..100 normalized load
        rate: 4.5 + index * 0.85,
        pulse: Math.random() * Math.PI * 2,
        flash: 0,
        ventCooldown: 0,
        rect: { x: 0, y: 0, w: 0, h: 0 },
      }));
      this.particles = [];
      this.elapsedSession = 0;
      this.energyHarvestedKJ = 0;
      this.currentWatts = 0;
      this.hoveredSiloIndex = -1;
    }

    layout(width, height) {
      const groundY = height * 0.81;
      const maxGroupW = Math.min(width * 0.84, 860);
      const gap = clamp(width * 0.032, 12, 34);
      const rawW = (maxGroupW - gap * (this.silos.length - 1)) / this.silos.length;
      const siloW = clamp(rawW, 56, 152);
      const totalW = siloW * this.silos.length + gap * (this.silos.length - 1);
      const startX = (width - totalW) * 0.5;
      const siloH = clamp(height * 0.44, 150, 320);

      for (let i = 0; i < this.silos.length; i += 1) {
        const s = this.silos[i];
        s.rect.x = startX + i * (siloW + gap);
        s.rect.y = groundY - siloH;
        s.rect.w = siloW;
        s.rect.h = siloH;
      }

      return { groundY, startX, totalW, siloW, siloH, gap };
    }

    updateAmbient(dt, width, height) {
      this.time += dt;
      this.layout(width, height);

      for (const s of this.silos) {
        s.pulse += dt * 1.4;
        // Gentle breathing wave while idle on the menu screen.
        s.heat = 38 + Math.sin(this.time * 0.7 + s.index * 1.3) * 18;
        s.flash = Math.max(0, s.flash - dt * 2.5);
        if (Math.random() < dt * 2.2) {
          this.spawnParticle(s, "ambient");
        }
      }

      this._updateParticles(dt);
    }

    updateActive(dt, width, height) {
      this.time += dt;
      this.elapsedSession += dt;
      this.layout(width, height);

      let totalWatts = 0;
      let overheatedSilo = null;
      const rampFactor = 1 + Math.min(this.elapsedSession / 55, 1.35);

      for (const s of this.silos) {
        s.pulse += dt * (1.8 + s.heat * 0.03);
        s.ventCooldown = Math.max(0, s.ventCooldown - dt);
        s.flash = Math.max(0, s.flash - dt * 3.4);

        s.heat = clamp(s.heat + s.rate * rampFactor * dt, 0, CONFIG.overheatThreshold);

        // Thermoelectric output scales with thermal differential above baseline.
        const watts = Math.max(0, (s.heat - 8) * 1.85);
        totalWatts += watts;

        if (Math.random() < dt * (1.4 + s.heat * 0.065)) {
          this.spawnParticle(s, s.heat > 72 ? "ember" : "ambient");
        }

        if (s.heat >= CONFIG.overheatThreshold && !overheatedSilo) {
          overheatedSilo = s;
        }
      }

      this.currentWatts = totalWatts;
      this.energyHarvestedKJ += (totalWatts * dt) / 10; // scaled gameplay kJ readout

      this._updateParticles(dt);
      return overheatedSilo;
    }

    hitTest(point) {
      for (let i = 0; i < this.silos.length; i += 1) {
        const { x, y, w, h } = this.silos[i].rect;
        if (point.x >= x && point.x <= x + w && point.y >= y - 24 && point.y <= y + h) {
          return i;
        }
      }
      return -1;
    }

    ventSilo(index) {
      const s = this.silos[index];
      if (!s || s.ventCooldown > 0) return false;

      s.heat = Math.max(6, s.heat - CONFIG.ventCoolingAmount);
      s.ventCooldown = CONFIG.ventCooldown;
      s.flash = 1;

      for (let i = 0; i < 12; i += 1) {
        this.spawnParticle(s, "steam");
      }
      return true;
    }

    spawnParticle(silo, kind) {
      const cx = silo.rect.x + silo.rect.w * (0.25 + Math.random() * 0.5);
      const topY = silo.rect.y - 6;

      if (kind === "steam") {
        this.particles.push({
          kind,
          x: cx,
          y: topY + Math.random() * 14,
          vx: (Math.random() - 0.5) * 78,
          vy: -75 - Math.random() * 90,
          radius: 4 + Math.random() * 8,
          life: 0,
          maxLife: 0.65 + Math.random() * 0.45,
        });
      } else if (kind === "ember") {
        this.particles.push({
          kind,
          x: cx,
          y: topY + Math.random() * 10,
          vx: (Math.random() - 0.5) * 28,
          vy: -42 - Math.random() * 55,
          radius: 1.8 + Math.random() * 2.8,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.6,
        });
      } else {
        this.particles.push({
          kind: "ambient",
          x: cx,
          y: topY + Math.random() * 16,
          vx: (Math.random() - 0.5) * 14,
          vy: -18 - Math.random() * 28,
          radius: 2 + Math.random() * 4.5,
          life: 0,
          maxLife: 1.4 + Math.random() * 1.1,
        });
      }
    }

    _updateParticles(dt) {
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
          p.vx *= 0.96;
          p.radius += dt * 14;
        } else {
          p.x += Math.sin(this.time * 2.5 + i) * 6 * dt;
        }
      }
    }

    averageLoad() {
      if (this.silos.length === 0) return 0;
      let sum = 0;
      for (const s of this.silos) sum += s.heat;
      return sum / this.silos.length;
    }

    render(ctx, width, height, { interactive = false, emblem = null } = {}) {
      const p = CONFIG.palette;
      const metrics = this.layout(width, height);
      const { groundY } = metrics;

      // 1. Atmospheric gradient backdrop
      const sky = ctx.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, p.skyTop);
      sky.addColorStop(0.58, p.skyMid);
      sky.addColorStop(1, p.skyBottom);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // 2. Subtle architectural drafting grid
      ctx.save();
      ctx.strokeStyle = "rgba(214, 165, 92, 0.045)";
      ctx.lineWidth = 1;
      const step = Math.max(40, Math.round(Math.min(width, height) / 14));
      for (let x = step; x < width; x += step) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, groundY);
        ctx.stroke();
      }
      for (let y = step; y < groundY; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
        ctx.stroke();
      }
      ctx.restore();

      // 3. Soft radial warmth glow rising behind the silo array
      const avgHeat = this.averageLoad() / 100;
      const glow = ctx.createRadialGradient(
        width * 0.5,
        groundY - metrics.siloH * 0.45,
        20,
        width * 0.5,
        groundY - metrics.siloH * 0.45,
        Math.max(width, height) * 0.55
      );
      glow.addColorStop(0, `rgba(230, 146, 62, ${0.12 + avgHeat * 0.14})`);
      glow.addColorStop(1, "rgba(230, 146, 62, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // 4. Interconnecting brass thermopile manifold pipe
      if (this.silos.length > 1) {
        const first = this.silos[0].rect;
        const last = this.silos[this.silos.length - 1].rect;
        const pipeY = groundY - metrics.siloH * 0.16;

        ctx.save();
        ctx.strokeStyle = p.brassDark;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(first.x + first.w * 0.5, pipeY);
        ctx.lineTo(last.x + last.w * 0.5, pipeY);
        ctx.stroke();

        ctx.strokeStyle = p.brassMid;
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 10]);
        ctx.lineDashOffset = -this.time * (20 + avgHeat * 65);
        ctx.beginPath();
        ctx.moveTo(first.x + first.w * 0.5, pipeY);
        ctx.lineTo(last.x + last.w * 0.5, pipeY);
        ctx.stroke();
        ctx.restore();
      }

      // 5. Render each silo chamber
      for (const s of this.silos) {
        this._renderSilo(ctx, s, interactive && s.index === this.hoveredSiloIndex);
      }

      // 6. Rising particles (steam, embers, ambient heat motes)
      for (const pt of this.particles) {
        const t = pt.life / pt.maxLife;
        const alpha = (1 - t) * (pt.kind === "steam" ? 0.45 : pt.kind === "ember" ? 0.88 : 0.3);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
        if (pt.kind === "steam") {
          ctx.fillStyle = `rgba(231, 222, 203, ${alpha})`;
        } else if (pt.kind === "ember") {
          ctx.fillStyle = `rgba(244, 152, 66, ${alpha})`;
        } else {
          ctx.fillStyle = `rgba(240, 182, 90, ${alpha})`;
        }
        ctx.fill();
      }

      // 7. Ground foundation plate
      ctx.fillStyle = p.ground;
      ctx.fillRect(0, groundY, width, height - groundY);
      ctx.fillStyle = p.groundEdge;
      ctx.fillRect(0, groundY, width, 2);

      // Subtle preloaded SVG emblem stamped onto foundation plate
      if (emblem && width >= 420) {
        const size = 28;
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.drawImage(emblem, width * 0.5 - size * 0.5, groundY + 18, size, size);
        ctx.restore();
      }
    }

    _renderSilo(ctx, silo, isHovered) {
      const { x, y, w, h } = silo.rect;
      const p = CONFIG.palette;
      const heatRatio = clamp(silo.heat / 100, 0, 1);
      const isHot = heatRatio > 0.72;
      const domeH = Math.min(28, w * 0.24);

      ctx.save();

      // Contact shadow
      ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
      ctx.fillRect(x - 4, y + h - 2, w + 8, 8);

      // Silo dome cap
      ctx.beginPath();
      ctx.moveTo(x, y + 6);
      ctx.quadraticCurveTo(x + w * 0.5, y - domeH, x + w, y + 6);
      ctx.closePath();
      const domeGrad = ctx.createLinearGradient(x, y - domeH, x + w, y + 6);
      domeGrad.addColorStop(0, isHovered ? p.brassLight : p.brassMid);
      domeGrad.addColorStop(1, p.brassDark);
      ctx.fillStyle = domeGrad;
      ctx.fill();
      ctx.strokeStyle = isHot ? p.ember : p.brassLight;
      ctx.lineWidth = isHovered ? 2 : 1.2;
      ctx.stroke();

      // Main cylindrical body
      const bodyGrad = ctx.createLinearGradient(x, y, x + w, y);
      bodyGrad.addColorStop(0, "#1c1611");
      bodyGrad.addColorStop(0.28, p.ironBody);
      bodyGrad.addColorStop(0.75, "#231b15");
      bodyGrad.addColorStop(1, "#140f0c");

      ctx.fillStyle = bodyGrad;
      ctx.fillRect(x, y + 4, w, h - 4);

      // Inner thermal grain column
      const inset = clamp(w * 0.14, 7, 16);
      const gaugeX = x + inset;
      const gaugeW = w - inset * 2;
      const gaugeTop = y + 20;
      const gaugeH = h - 44;
      const fillH = gaugeH * heatRatio;
      const fillY = gaugeTop + (gaugeH - fillH);

      ctx.fillStyle = "rgba(10, 8, 6, 0.72)";
      ctx.fillRect(gaugeX, gaugeTop, gaugeW, gaugeH);

      if (fillH > 1) {
        const colGrad = ctx.createLinearGradient(0, fillY, 0, gaugeTop + gaugeH);
        if (isHot) {
          colGrad.addColorStop(0, "#ff8b55");
          colGrad.addColorStop(0.45, p.ember);
          colGrad.addColorStop(1, "#7c2c16");
        } else {
          colGrad.addColorStop(0, p.amber);
          colGrad.addColorStop(0.55, "#c57c32");
          colGrad.addColorStop(1, "#5c3b1c");
        }
        ctx.fillStyle = colGrad;
        ctx.fillRect(gaugeX + 1, fillY, gaugeW - 2, fillH);
      }

      // Vent flash feedback
      if (silo.flash > 0) {
        ctx.fillStyle = `rgba(140, 224, 216, ${silo.flash * 0.42})`;
        ctx.fillRect(gaugeX, gaugeTop, gaugeW, gaugeH);
      }

      // Brass horizontal thermopile ribs
      ctx.strokeStyle = isHot
        ? `rgba(244, 128, 72, ${0.55 + Math.sin(silo.pulse) * 0.25})`
        : "rgba(217, 164, 82, 0.34)";
      ctx.lineWidth = 1.5;
      const ribCount = 5;
      for (let i = 1; i <= ribCount; i += 1) {
        const ry = gaugeTop + (gaugeH / (ribCount + 1)) * i;
        ctx.beginPath();
        ctx.moveTo(x + 2, ry);
        ctx.lineTo(x + w - 2, ry);
        ctx.stroke();
      }

      // Outer silo frame border
      ctx.strokeStyle = isHovered
        ? p.brassLight
        : isHot
        ? p.ember
        : "rgba(214, 165, 92, 0.5)";
      ctx.lineWidth = isHovered ? 2.4 : 1.5;
      ctx.strokeRect(x, y + 4, w, h - 4);

      // Temperature readout & bin label
      const tempC = lerp(CONFIG.ambientTempC, CONFIG.maxTempC, heatRatio);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `600 ${clamp(w * 0.14, 11, 16)}px "Cascadia Code", Consolas, monospace`;
      ctx.fillStyle = p.ink;
      ctx.fillText(`${Math.round(tempC)}°C`, x + w * 0.5, y + h - 13);

      ctx.font = `600 ${clamp(w * 0.1, 9, 12)}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = isHovered ? p.brassLight : p.inkMuted;
      ctx.fillText(silo.label, x + w * 0.5, y + h + 20);

      ctx.restore();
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
        emblem: this.game.assets.getImage("emblem"),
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
        emblem: this.game.assets.getImage("emblem"),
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
        emblem: this.game.assets.getImage("emblem"),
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
        emblem: this.game.assets.getImage("emblem"),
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
      this.scene = new GranaryScene();

      this.debugEnabled = false;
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
        onPointerMove: (pt, e) => this.stateManager.current?.onPointerMove(pt, e),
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
        `CANVAS  : ${this.surface.width}x${this.surface.height} css @ ${this.surface.dpr}x DPR`,
        `BACKING : ${this.canvas.width}x${this.canvas.height} px`,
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

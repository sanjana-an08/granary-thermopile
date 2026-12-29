/* ==========================================================================
   Granary Thermopile — Reusable Glowing Orange Cooling Ember Energy System
   Powers both Level 1 and Level 2 via declarative anchor-based configs.
   Features pulsing orange cores, recharge states, proximity/click/E activation,
   moving energy pulses with glowing pixel trails, burst particles, and
   floating bitmap energy popups.
   ========================================================================== */

(() => {
  "use strict";

  const EMBER_PAL = Object.freeze({
    coreWhite: "#fff4c4",
    goldBright: "#ffda63",
    goldMid: "#f2be41",
    orangeBright: "#ff9a2e",
    orangeCore: "#ff6b14",
    orangeDeep: "#c4380c",
    emberDark: "#5e1a08",
    coolTint: "#8fd1c8",
    ironDark: "#18191f",
    ironMid: "#343740",
    ironLight: "#62656e",
    brass: "#c99242",
  });

  // Compact crisp 3×5 bitmap font for floating "+12KJ" popups
  const TINY_FONT = {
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
    "+": ["000", "010", "111", "010", "000"],
    K: ["101", "110", "100", "110", "101"],
    J: ["001", "001", "001", "101", "111"],
    E: ["111", "100", "110", "100", "111"],
    C: ["111", "100", "100", "100", "111"],
    "-": ["000", "000", "111", "000", "000"],
    " ": ["000", "000", "000", "000", "000"],
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function pxRect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function pxDot(ctx, x, y, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }

  function pxGlow(ctx, cx, cy, r, color, alpha) {
    ctx.save();
    ctx.fillStyle = color;
    const rings = [
      { f: 1.0, a: alpha * 0.2 },
      { f: 0.72, a: alpha * 0.34 },
      { f: 0.45, a: alpha * 0.56 },
      { f: 0.22, a: alpha * 0.85 },
    ];
    for (const ring of rings) {
      const rr = Math.max(1, Math.floor(r * ring.f));
      ctx.globalAlpha = ring.a;
      const r2 = rr * rr;
      for (let dy = -rr; dy <= rr; dy += 1) {
        const span = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
        ctx.fillRect((cx | 0) - span, (cy | 0) + dy, span * 2 + 1, 1);
      }
    }
    ctx.restore();
  }

  function drawTinyText(ctx, text, cx, y, color, shadow = "#121317") {
    const str = String(text).toUpperCase();
    const totalW = Math.max(0, str.length * 4 - 1);
    const sx = Math.round(cx - totalW * 0.5);
    const sy = Math.round(y);
    for (let i = 0; i < str.length; i += 1) {
      const g = TINY_FONT[str[i]] || TINY_FONT[" "];
      const gx = sx + i * 4;
      ctx.fillStyle = shadow;
      for (let r = 0; r < 5; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          if (g[r][c] === "1") ctx.fillRect(gx + c + 1, sy + r + 1, 1, 1);
        }
      }
      ctx.fillStyle = color;
      for (let r = 0; r < 5; r += 1) {
        for (let c = 0; c < 3; c += 1) {
          if (g[r][c] === "1") ctx.fillRect(gx + c, sy + r, 1, 1);
        }
      }
    }
  }

  // Quadratic Bezier point helper for graceful sweeping energy pulse arcs
  function quadPoint(p0, cp, p1, t) {
    const inv = 1 - t;
    return {
      x: inv * inv * p0.x + 2 * inv * t * cp.x + t * t * p1.x,
      y: inv * inv * p0.y + 2 * inv * t * cp.y + t * t * p1.y,
    };
  }

  class CoolingEmberSystem {
    constructor() {
      this.nodes = [];
      this.pulses = [];
      this.particles = [];
      this.popups = [];
      this.time = 0;
      this.hoveredNodeId = -1;
      this.config = {
        energyPerPulseKJ: 12,
        coolingAmount: 16,
        cooldownSeconds: 3.2,
        pulseSpeed: 1.45,
        layout: [],
      };
    }

    configure(levelEmberConfig = {}) {
      this.config = {
        energyPerPulseKJ: levelEmberConfig.energyPerPulseKJ || 12,
        coolingAmount: levelEmberConfig.coolingAmount || 16,
        cooldownSeconds: levelEmberConfig.cooldownSeconds || 3.2,
        pulseSpeed: levelEmberConfig.pulseSpeed || 1.45,
        layout: Array.isArray(levelEmberConfig.nodes) ? levelEmberConfig.nodes : [],
      };
      this.reset();
    }

    reset() {
      this.nodes = this.config.layout.map((def, idx) => ({
        id: idx,
        anchor: def.anchor,
        offsetX: def.offsetX || 0,
        targetSilo: clamp(def.targetSilo || 0, 0, 3),
        x: 0,
        y: 0,
        tx: 0,
        ty: 0,
        ready: true,
        cooldown: 0,
        cooldownMax: def.cooldown || this.config.cooldownSeconds,
        energyKJ: def.energyKJ || this.config.energyPerPulseKJ,
        cooling: def.cooling || this.config.coolingAmount,
        pulsePhase: idx * 1.35,
        flare: 0,
        nearPlayer: false,
      }));
      this.pulses = [];
      this.particles = [];
      this.popups = [];
      this.hoveredNodeId = -1;
    }

    // Recompute exact anchor coordinates directly from environment world & colliders
    syncLayout(world, silos, colliders) {
      const findCollider = (label) => colliders.find((c) => c.label === label);

      for (const n of this.nodes) {
        let px = world.clusterX + world.clusterW * 0.5;
        let py = world.groundY;

        const leftWall = world.wallW || 10;
        const rightWall = world.W - leftWall;

        if (n.anchor === "left_step") {
          const c = findCollider("Left Step Deck");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "mid_left") {
          const c = findCollider("Mid-Left Catwalk");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "headhouse_bridge") {
          const c = findCollider("Headhouse Bridge");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "mid_right") {
          const c = findCollider("Mid-Right Catwalk");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "silo_gallery") {
          const c = findCollider("Silo Mid Gallery");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "upper_catwalk") {
          const c = findCollider("Upper Roof Catwalk");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "grain_floor") {
          const c = findCollider("Elevated Grain Floor");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "grain_crest") {
          const c = findCollider("Grain Crest Deck");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "furnace") {
          const c = findCollider("Furnace Block");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
          else { px = world.clusterX + 18; py = world.groundY; }
        } else if (n.anchor === "boiler") {
          const c = findCollider("Boiler Housing");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        } else if (n.anchor === "ground") {
          px = world.clusterX + world.clusterW * 0.5;
          py = world.groundY;
        }

        n.x = Math.round(clamp(px + n.offsetX, leftWall + 12, rightWall - 12));
        n.y = Math.round(py); // base of bracket sits flush on top of surface!

        const target = silos[n.targetSilo] || silos[0];
        if (target) {
          n.tx = Math.round(target.rect.x + target.rect.w * 0.5);
          n.ty = Math.round(target.rect.y + target.rect.h * 0.35);
        }
      }
    }

    hitTest(bx, by) {
      for (const n of this.nodes) {
        const coreY = n.y - 8;
        const dx = bx - n.x;
        const dy = by - coreY;
        if (dx * dx + dy * dy <= 11 * 11) {
          return n.id;
        }
      }
      return -1;
    }

    activateNode(id) {
      const n = this.nodes[id];
      if (!n || !n.ready) return false;

      n.ready = false;
      n.cooldown = n.cooldownMax;
      n.flare = 1;

      const start = { x: n.x, y: n.y - 9 };
      const end = { x: n.tx, y: n.ty };
      const midX = (start.x + end.x) * 0.5;
      const archLift = clamp(Math.abs(end.x - start.x) * 0.24 + 22, 22, 54);
      const cp = { x: midX, y: Math.min(start.y, end.y) - archLift };

      this.pulses.push({
        start,
        cp,
        end,
        t: 0,
        speed: this.config.pulseSpeed,
        targetSilo: n.targetSilo,
        energyKJ: n.energyKJ,
        cooling: n.cooling,
        trail: [],
      });

      // Explosive cooling ember activation burst
      for (let i = 0; i < 16; i += 1) {
        const angle = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const spd = 22 + Math.random() * 42;
        this.particles.push({
          kind: i % 4 === 0 ? "cool" : "ember",
          x: start.x,
          y: start.y,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 10,
          life: 0,
          maxLife: 0.38 + Math.random() * 0.32,
          size: Math.random() > 0.45 ? 2 : 1,
        });
      }

      return true;
    }

    activateNearest(player) {
      if (!player) return false;
      let best = null;
      let bestDist = 26 * 26;
      for (const n of this.nodes) {
        if (!n.ready) continue;
        const dx = player.x - n.x;
        const dy = player.y - 10 - (n.y - 8);
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestDist) {
          bestDist = d2;
          best = n;
        }
      }
      return best ? this.activateNode(best.id) : false;
    }

    updateAmbient(dt, world, silos, colliders) {
      this.time += dt;
      this.syncLayout(world, silos, colliders);
      for (const n of this.nodes) {
        n.pulsePhase += dt * 3.0;
        n.flare = Math.max(0, n.flare - dt * 2.4);
        n.nearPlayer = false;
        if (Math.random() < dt * 2.0) {
          this._spawnIdleSpark(n);
        }
      }
      this._updateParticles(dt);
      this._updatePopups(dt);
    }

    updateActive(dt, world, silos, colliders, explorer, interactPressed) {
      this.time += dt;
      this.syncLayout(world, silos, colliders);

      let activatedCount = 0;
      const arrivals = [];

      // Update ember nodes & check explorer proximity / auto-touch / E activation
      for (const n of this.nodes) {
        n.pulsePhase += dt * (n.ready ? 3.8 : 1.8);
        n.flare = Math.max(0, n.flare - dt * 2.8);

        if (!n.ready) {
          n.cooldown = Math.max(0, n.cooldown - dt);
          if (n.cooldown <= 0) {
            n.ready = true;
            n.flare = 0.7;
          }
        }

        // Ambient ember sparks
        if (n.ready && Math.random() < dt * 3.2) {
          this._spawnIdleSpark(n);
        }

        n.nearPlayer = false;
        if (explorer && n.ready) {
          const dx = explorer.x - n.x;
          const dy = explorer.y - 11 - (n.y - 8);
          const dist2 = dx * dx + dy * dy;
          if (dist2 <= 24 * 24) {
            n.nearPlayer = true;
          }
          // Walk/jump directly into the glowing orange cooling ember OR press E!
          if (dist2 <= 13 * 13 || (interactPressed && n.nearPlayer)) {
            if (this.activateNode(n.id)) {
              activatedCount += 1;
            }
          }
        }
      }

      // Move active Energy Pulses along their visible curved energy conduits
      for (let i = this.pulses.length - 1; i >= 0; i -= 1) {
        const p = this.pulses[i];
        p.t += p.speed * dt;
        const clampedT = clamp(p.t, 0, 1);
        const pos = quadPoint(p.start, p.cp, p.end, clampedT);

        p.trail.push({ x: pos.x, y: pos.y, age: 0 });
        if (p.trail.length > 18) p.trail.shift();
        for (const tr of p.trail) tr.age += dt;

        // Shed glowing orange energy trail sparks
        if (Math.random() < 0.75) {
          this.particles.push({
            kind: "trail",
            x: pos.x + (Math.random() - 0.5) * 2,
            y: pos.y + (Math.random() - 0.5) * 2,
            vx: (Math.random() - 0.5) * 14,
            vy: -6 - Math.random() * 14,
            life: 0,
            maxLife: 0.34 + Math.random() * 0.2,
            size: 1,
          });
        }

        if (p.t >= 1) {
          // Pulse arrived at target silo!
          arrivals.push({
            targetSilo: p.targetSilo,
            energyKJ: p.energyKJ,
            cooling: p.cooling,
            x: p.end.x,
            y: p.end.y,
          });

          // Silo arrival flare & cooling burst
          for (let k = 0; k < 14; k += 1) {
            const ang = (k / 14) * Math.PI * 2;
            const spd = 18 + Math.random() * 34;
            this.particles.push({
              kind: k % 2 === 0 ? "cool" : "ember",
              x: p.end.x,
              y: p.end.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd - 8,
              life: 0,
              maxLife: 0.42 + Math.random() * 0.28,
              size: k % 3 === 0 ? 2 : 1,
            });
          }

          this.popups.push({
            text: `+${p.energyKJ}KJ`,
            x: p.end.x,
            y: p.end.y - 8,
            life: 0,
            maxLife: 1.05,
            color: EMBER_PAL.goldBright,
          });

          this.pulses.splice(i, 1);
        }
      }

      this._updateParticles(dt);
      this._updatePopups(dt);

      return { activatedCount, arrivals };
    }

    _spawnIdleSpark(node) {
      this.particles.push({
        kind: "ember",
        x: node.x + (Math.random() - 0.5) * 6,
        y: node.y - 10,
        vx: (Math.random() - 0.5) * 10,
        vy: -12 - Math.random() * 14,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        size: 1,
      });
    }

    _updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const pt = this.particles[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          this.particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.kind === "ember") {
          pt.vx *= 0.95;
          pt.vy -= 4 * dt; // warm rising buoyancy
        } else if (pt.kind === "cool") {
          pt.vx *= 0.92;
          pt.vy += 12 * dt;
        }
      }
    }

    _updatePopups(dt) {
      for (let i = this.popups.length - 1; i >= 0; i -= 1) {
        const pop = this.popups[i];
        pop.life += dt;
        if (pop.life >= pop.maxLife) {
          this.popups.splice(i, 1);
          continue;
        }
        pop.y -= 16 * dt;
      }
    }

    renderConduits(ctx) {
      // Faint glowing conduit arcs guiding eyes from embers to their target silos
      ctx.save();
      for (const n of this.nodes) {
        const start = { x: n.x, y: n.y - 9 };
        const end = { x: n.tx, y: n.ty };
        const archLift = clamp(Math.abs(end.x - start.x) * 0.24 + 22, 22, 54);
        const cp = { x: (start.x + end.x) * 0.5, y: Math.min(start.y, end.y) - archLift };

        ctx.strokeStyle = n.ready ? "rgba(255, 126, 31, 0.22)" : "rgba(110, 90, 80, 0.14)";
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 4]);
        ctx.lineDashOffset = -this.time * (n.ready ? 8 : 2);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.quadraticCurveTo(cp.x, cp.y, end.x, end.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    renderNodes(ctx, interactive = false) {
      for (const n of this.nodes) {
        const x = n.x;
        const y = n.y;
        const hovered = interactive && n.id === this.hoveredNodeId;
        const bob = n.ready ? Math.round(Math.sin(n.pulsePhase) * 1.4) : 0;
        const coreY = y - 9 + bob;

        // Industrial cast-iron cradle base anchored onto the solid platform
        pxRect(ctx, x - 5, y - 3, 10, 3, EMBER_PAL.ironDark);
        pxRect(ctx, x - 4, y - 4, 8, 2, EMBER_PAL.ironMid);
        pxRect(ctx, x - 6, y - 1, 12, 1, EMBER_PAL.brass);
        // Side brass prongs cradling the glowing orange ember
        pxRect(ctx, x - 5, y - 7, 1, 4, EMBER_PAL.ironLight);
        pxRect(ctx, x + 4, y - 7, 1, 4, EMBER_PAL.ironLight);

        if (n.ready) {
          const glowR = 14 + Math.sin(n.pulsePhase) * 3 + (hovered || n.nearPlayer ? 5 : 0);
          pxGlow(ctx, x, coreY, glowR, EMBER_PAL.orangeCore, 0.34 + n.flare * 0.3);
          pxGlow(ctx, x, coreY, Math.floor(glowR * 0.55), EMBER_PAL.goldBright, 0.45);

          // Diamond crystal glowing orange cooling ember core
          pxRect(ctx, x - 2, coreY - 4, 4, 8, EMBER_PAL.orangeDeep);
          pxRect(ctx, x - 3, coreY - 2, 6, 4, EMBER_PAL.orangeCore);
          pxRect(ctx, x - 2, coreY - 3, 4, 6, EMBER_PAL.orangeBright);
          pxRect(ctx, x - 1, coreY - 2, 2, 4, EMBER_PAL.goldBright);
          pxDot(ctx, x, coreY - 1, EMBER_PAL.coreWhite);

          // Orbiting ember spark pixels
          const orbX = Math.round(x + Math.cos(this.time * 4.2 + n.id) * 6);
          const orbY = Math.round(coreY + Math.sin(this.time * 4.2 + n.id) * 4);
          pxDot(ctx, orbX, orbY, EMBER_PAL.goldBright);

          // Highlight cue when player is near or hovering
          if (hovered || n.nearPlayer) {
            drawTinyText(ctx, "E", x, coreY - 12, EMBER_PAL.coreWhite);
          }
        } else {
          // Cooling/recharging dim ember core with crisp progress bar underneath
          pxRect(ctx, x - 2, coreY - 3, 4, 6, EMBER_PAL.emberDark);
          pxRect(ctx, x - 1, coreY - 2, 2, 4, EMBER_PAL.orangeDeep);
          if (n.flare > 0) {
            pxGlow(ctx, x, coreY, 12, EMBER_PAL.coolTint, n.flare * 0.55);
          }
          const progress = clamp(1 - n.cooldown / Math.max(0.01, n.cooldownMax), 0, 1);
          pxRect(ctx, x - 5, y - 16, 10, 2, EMBER_PAL.ironDark);
          pxRect(ctx, x - 5, y - 16, Math.round(10 * progress), 2, EMBER_PAL.orangeBright);
        }
      }
    }

    renderPulsesAndEffects(ctx) {
      // 1. Moving Energy Pulses & glowing multi-stage pixel trails
      for (const p of this.pulses) {
        const len = p.trail.length;
        for (let i = 0; i < len; i += 1) {
          const tr = p.trail[i];
          const f = (i + 1) / len;
          const col =
            f > 0.8
              ? EMBER_PAL.coreWhite
              : f > 0.55
              ? EMBER_PAL.goldBright
              : f > 0.3
              ? EMBER_PAL.orangeCore
              : EMBER_PAL.orangeDeep;
          ctx.save();
          ctx.globalAlpha = f * 0.92;
          const sz = f > 0.65 ? 3 : f > 0.3 ? 2 : 1;
          pxRect(ctx, tr.x - sz * 0.5, tr.y - sz * 0.5, sz, sz, col);
          ctx.restore();
        }

        // Head glowing energy orb
        if (len > 0) {
          const head = p.trail[len - 1];
          pxGlow(ctx, head.x, head.y, 13, EMBER_PAL.orangeCore, 0.55);
          pxGlow(ctx, head.x, head.y, 6, EMBER_PAL.goldBright, 0.72);
          pxRect(ctx, head.x - 2, head.y - 2, 4, 4, EMBER_PAL.goldBright);
          pxRect(ctx, head.x - 1, head.y - 1, 2, 2, EMBER_PAL.coreWhite);
        }
      }

      // 2. Burst & trailing particles
      for (const pt of this.particles) {
        const t = pt.life / pt.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.95;
        let col = EMBER_PAL.orangeBright;
        if (pt.kind === "cool") col = t < 0.5 ? EMBER_PAL.coolTint : EMBER_PAL.coreWhite;
        else if (pt.kind === "trail") col = t < 0.4 ? EMBER_PAL.goldBright : EMBER_PAL.orangeCore;
        else col = t < 0.35 ? EMBER_PAL.goldBright : t < 0.7 ? EMBER_PAL.orangeCore : EMBER_PAL.orangeDeep;
        pxRect(ctx, pt.x, pt.y, pt.size, pt.size, col);
        ctx.restore();
      }

      // 3. Crisp floating "+12KJ" pixel popups on pulse arrival
      for (const pop of this.popups) {
        const t = pop.life / pop.maxLife;
        ctx.save();
        ctx.globalAlpha = clamp(1 - Math.max(0, t - 0.55) / 0.45, 0, 1);
        drawTinyText(ctx, pop.text, pop.x, pop.y, pop.color);
        ctx.restore();
      }
    }
  }

  window.CoolingEmberSystem = CoolingEmberSystem;
})();

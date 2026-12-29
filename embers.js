/* ==========================================================================
   Granary Thermopile — Reusable Glowing Orange Cooling Ember Energy System
   Launches physics-driven Energy Pulses with specular bumper-wall reflection.
   STRICT RULE: Thermopile arrays collect energy ONLY from valid INDIRECT
   bumper-wall rebounds (bounces >= 1) — direct unbounced contact is rejected!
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
    rejectRed: "#e04c2c",
    ironDark: "#18191f",
    ironMid: "#343740",
    ironLight: "#62656e",
    brass: "#c99242",
  });

  // Compact crisp 3×5 bitmap font for floating popups & prompts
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
    "%": ["101", "001", "010", "100", "101"],
    "!": ["010", "010", "010", "000", "010"],
    "x": ["000", "101", "010", "101", "000"],
    B: ["110", "101", "110", "101", "110"],
    C: ["111", "100", "100", "100", "111"],
    D: ["110", "101", "101", "101", "110"],
    E: ["111", "100", "110", "100", "111"],
    F: ["111", "100", "110", "100", "100"],
    H: ["101", "101", "111", "101", "101"],
    M: ["101", "111", "111", "101", "101"],
    I: ["111", "010", "010", "010", "111"],
    J: ["001", "001", "001", "101", "111"],
    K: ["101", "110", "100", "110", "101"],
    L: ["100", "100", "100", "100", "111"],
    N: ["101", "111", "111", "111", "101"],
    O: ["111", "101", "101", "101", "111"],
    R: ["110", "101", "110", "101", "101"],
    T: ["111", "010", "010", "010", "010"],
    U: ["101", "101", "101", "101", "111"],
    " ": ["000", "000", "000", "000", "000"],
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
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

  function pointToSegmentDist(px, py, x0, y0, x1, y1) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 0.0001) return Math.hypot(px - x0, py - y0);
    const t = clamp(((px - x0) * dx + (py - y0) * dy) / lenSq, 0, 1);
    return Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
  }

  class CoolingEmberSystem {
    constructor() {
      this.nodes = [];
      this.pulses = [];
      this.particles = [];
      this.ripples = [];
      this.popups = [];
      this.time = 0;
      this.hoveredNodeId = -1;
      this.tutorialAimLocked = false;
      this.config = {
        energyPerPulseKJ: 12,
        chargePerPulse: 25,
        coolingAmount: 16,
        cooldownSeconds: 3.0,
        pulseSpeed: 195,
        layout: [],
      };
    }

    configure(levelEmberConfig = {}) {
      this.config = {
        energyPerPulseKJ: levelEmberConfig.energyPerPulseKJ || 12,
        chargePerPulse: levelEmberConfig.chargePerPulse || 25,
        coolingAmount: levelEmberConfig.coolingAmount || 16,
        cooldownSeconds: levelEmberConfig.cooldownSeconds || 3.0,
        pulseSpeed: levelEmberConfig.pulseSpeed || 195,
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
        bx: 0,
        by: 0,
        tx: 0,
        ty: 0,
        ready: true,
        cooldown: 0,
        cooldownMax: def.cooldown || this.config.cooldownSeconds,
        energyKJ: def.energyKJ || this.config.energyPerPulseKJ,
        chargeAmt: def.chargePerPulse || this.config.chargePerPulse,
        cooling: def.cooling || this.config.coolingAmount,
        pulsePhase: idx * 1.35,
        flare: 0,
        nearPlayer: false,
      }));
      this.pulses = [];
      this.particles = [];
      this.ripples = [];
      this.popups = [];
      this.hoveredNodeId = -1;
    }

    syncLayout(world, silos, colliders, thermopiles) {
      const findCollider = (label) => colliders.find((c) => c.label === label);
      const leftWall = world.wallW || 10;
      const rightWall = world.W - leftWall;

      for (const n of this.nodes) {
        let px = world.clusterX + world.clusterW * 0.5;
        let py = world.groundY;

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
        } else if (n.anchor === "west_balcony") {
          const c = findCollider("West Valve Balcony");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
          else {
            const fb = findCollider("Mid-Left Catwalk");
            if (fb) { px = fb.x + fb.w * 0.5; py = fb.y; }
          }
        } else if (n.anchor === "east_ledge") {
          const c = findCollider("East Transfer Ledge");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
          else {
            const fb = findCollider("Silo Mid Gallery");
            if (fb) { px = fb.x + fb.w - 16; py = fb.y; }
          }
        } else if (n.anchor === "skybridge") {
          const c = findCollider("Upper Skybridge");
          if (c) { px = c.x + c.w * 0.5; py = c.y; }
        }

        n.x = Math.round(clamp(px + n.offsetX, leftWall + 12, rightWall - 12));
        n.y = Math.round(py);

        const arr = thermopiles ? thermopiles.arrays[n.targetSilo] : null;
        if (arr) {
          n.tx = arr.x;
          n.ty = arr.y;
          const bank = thermopiles.findBankTarget(n.x, n.y - 9, n.targetSilo);
          if (bank) {
            n.bx = bank.x;
            n.by = bank.y;
          } else {
            n.bx = (n.x + n.tx) * 0.5;
            n.by = 34;
          }
        } else if (silos[n.targetSilo]) {
          n.tx = Math.round(silos[n.targetSilo].rect.x + silos[n.targetSilo].rect.w * 0.5);
          n.ty = Math.round(silos[n.targetSilo].rect.y - 16);
          n.bx = (n.x + n.tx) * 0.5;
          n.by = 34;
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

    // Launches a physics-driven Energy Pulse aimed at a Bumper Wall for an INDIRECT rebound.
    // Holding Shift fires a test direct shot straight at the array (which is strictly REJECTED).
    activateNode(id, { directTest = false } = {}) {
      const n = this.nodes[id];
      if (!n || !n.ready) return false;

      n.ready = false;
      n.cooldown = n.cooldownMax;
      n.flare = 1;

      const startX = n.x;
      const startY = n.y - 10;
      const aimX = directTest ? n.tx : n.bx;
      const aimY = directTest ? n.ty : n.by;

      const dx = aimX - startX;
      const dy = aimY - startY;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const speed = this.config.pulseSpeed;

      this.pulses.push({
        x: startX,
        y: startY,
        vx: (dx / dist) * speed,
        vy: (dy / dist) * speed,
        bounces: 0,
        maxBounces: 8,
        age: 0,
        maxAge: 4.8,
        sourceEmberId: n.id,
        targetArray: n.targetSilo,
        energyKJ: n.energyKJ,
        chargeAmt: n.chargeAmt,
        cooling: n.cooling,
        lastBumperId: -1,
        trail: [],
      });

      for (let i = 0; i < 16; i += 1) {
        const angle = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
        const spd = 22 + Math.random() * 42;
        this.particles.push({
          kind: i % 4 === 0 ? "cool" : "ember",
          x: startX,
          y: startY,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd - 8,
          life: 0,
          maxLife: 0.38 + Math.random() * 0.3,
          size: Math.random() > 0.45 ? 2 : 1,
        });
      }

      return true;
    }

    updateAmbient(dt, world, silos, colliders, thermopiles) {
      this.time += dt;
      this.syncLayout(world, silos, colliders, thermopiles);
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

    updateActive(dt, world, silos, colliders, explorer, thermopiles, interactPressed, directTest = false) {
      this.time += dt;
      this.syncLayout(world, silos, colliders, thermopiles);

      let activatedCount = 0;
      let bounceCount = 0;
      let rejectedCount = 0;
      const arrivals = [];

      // Update ember nodes & player activation (touch, E key)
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

        if (n.ready && Math.random() < dt * 3.2) {
          this._spawnIdleSpark(n);
        }

        n.nearPlayer = false;
        if (explorer && n.ready) {
          const dx = explorer.x - n.x;
          const dy = explorer.y - 11 - (n.y - 8);
          const dist2 = dx * dx + dy * dy;
          if (dist2 <= 24 * 24) n.nearPlayer = true;
          if (dist2 <= 13 * 13 || (interactPressed && n.nearPlayer)) {
            if (this.activateNode(n.id, { directTest })) {
              activatedCount += 1;
            }
          }
        }
      }

      // Physics sub-stepped Energy Pulse movement + Bumper Wall Reflection + Strict Indirect Rule
      const wallW = world.wallW || 10;
      const minX = wallW + 2;
      const maxX = world.W - wallW - 2;
      const minY = 8;
      const maxY = world.groundY - 2;

      for (let i = this.pulses.length - 1; i >= 0; i -= 1) {
        const p = this.pulses[i];
        p.age += dt;
        if (p.age >= p.maxAge || p.bounces > p.maxBounces) {
          this.pulses.splice(i, 1);
          continue;
        }

        const subSteps = 3;
        const sdt = dt / subSteps;
        let consumed = false;

        for (let s = 0; s < subSteps && !consumed; s += 1) {
          p.x += p.vx * sdt;
          p.y += p.vy * sdt;

          // 1. Check solid outer wall / ceiling rebounds (valid indirect bounce!)
          if (p.x <= minX && p.vx < 0) {
            p.x = minX;
            p.vx = Math.abs(p.vx);
            p.bounces += 1;
            p.lastBumperId = 100;
            bounceCount += 1;
            this._spawnReflectionRipple(p.x, p.y, 1, 0, p.bounces);
          } else if (p.x >= maxX && p.vx > 0) {
            p.x = maxX;
            p.vx = -Math.abs(p.vx);
            p.bounces += 1;
            p.lastBumperId = 101;
            bounceCount += 1;
            this._spawnReflectionRipple(p.x, p.y, -1, 0, p.bounces);
          } else if (p.y <= minY && p.vy < 0) {
            p.y = minY;
            p.vy = Math.abs(p.vy);
            p.bounces += 1;
            p.lastBumperId = 102;
            bounceCount += 1;
            this._spawnReflectionRipple(p.x, p.y, 0, 1, p.bounces);
          } else if (p.y >= maxY) {
            this._spawnRejectSparks(p.x, p.y);
            consumed = true;
            break;
          }

          // 2. Pure specular reflection against rotatable angled Bumper Walls (both sides!)
          if (thermopiles) {
            for (const b of thermopiles.bumpers) {
              const dist = pointToSegmentDist(p.x, p.y, b.x0, b.y0, b.x1, b.y1);
              if (b.id === p.lastBumperId) {
                // Allow re-bouncing off the same bumper once pulse clears its face
                if (dist > 10) p.lastBumperId = -1;
                continue;
              }
              if (dist <= 4.5) {
                let nx = b.nx;
                let ny = b.ny;
                // Flip normal so reflection works accurately on BOTH faces of the bumper
                let dot = p.vx * nx + p.vy * ny;
                if (dot > 0) {
                  nx = -nx;
                  ny = -ny;
                  dot = -dot;
                }
                p.vx = p.vx - 2 * dot * nx;
                p.vy = p.vy - 2 * dot * ny;
                // Push slightly clear of bumper face to avoid double-triggering
                p.x += nx * 2.5;
                p.y += ny * 2.5;
                p.bounces += 1;
                p.lastBumperId = b.id;
                bounceCount += 1;
                thermopiles.triggerBumperFlash(b.id);
                this._spawnReflectionRipple(p.x, p.y, nx, ny, p.bounces);
                break;
              }
            }
          }

          // 3. Check Silo-Chute Thermopile Array capture (STRICT INDIRECT + PER-ARRAY MIN BOUNCES!)
          if (thermopiles) {
            const captureR = thermopiles.tutorialMode ? 12 : 9.8;
            for (const arr of thermopiles.arrays) {
              if (!thermopiles.isArrayActive(arr.index)) continue;
              const dist = Math.hypot(p.x - arr.x, p.y - arr.y);
              if (dist <= captureR) {
                const reqBounces = thermopiles.getMinBounces(arr.index);
                if (p.bounces >= reqBounces) {
                  // Check whether this array requires a different cooling ember source
                  const minDistinct = thermopiles.getMinDistinctEmbers(arr.index);
                  const isDupSource =
                    minDistinct > 1 &&
                    arr.sourceEmbers &&
                    arr.sourceEmbers.has(p.sourceEmberId) &&
                    arr.sourceEmbers.size < minDistinct &&
                    arr.state !== "FULL";

                  if (isDupSource) {
                    rejectedCount += 1;
                    thermopiles.triggerReject(arr.index);
                    this._spawnRejectSparks(arr.x, arr.y);
                    this.popups.push({
                      text: "OTHER E",
                      x: arr.x,
                      y: arr.y - 14,
                      life: 0,
                      maxLife: 1.05,
                      color: EMBER_PAL.goldBright,
                    });
                  } else {
                    // VALID PRECISION INDIRECT REBOUND -> COLLECT ENERGY & CHARGE ARRAY!
                    const comboBonus = p.bounces >= 3 ? 8 : p.bounces >= 2 ? 4 : 0;
                    const earnedKJ = p.energyKJ + comboBonus;
                    arrivals.push({
                      sourceEmberId: p.sourceEmberId,
                      targetArray: arr.index,
                      energyKJ: earnedKJ,
                      chargeAmt: p.chargeAmt,
                      cooling: p.cooling,
                      bounces: p.bounces,
                      x: arr.x,
                      y: arr.y,
                    });

                    for (let k = 0; k < 16; k += 1) {
                      const ang = (k / 16) * Math.PI * 2;
                      const spd = 18 + Math.random() * 38;
                      this.particles.push({
                        kind: k % 2 === 0 ? "cool" : "ember",
                        x: arr.x,
                        y: arr.y,
                        vx: Math.cos(ang) * spd,
                        vy: Math.sin(ang) * spd - 8,
                        life: 0,
                        maxLife: 0.44 + Math.random() * 0.28,
                        size: k % 3 === 0 ? 2 : 1,
                      });
                    }

                    const bonusTxt = p.bounces >= 2 ? `${p.bounces}x +${earnedKJ}KJ` : `+${p.chargeAmt}%`;
                    this.popups.push({
                      text: bonusTxt,
                      x: arr.x,
                      y: arr.y - 12,
                      life: 0,
                      maxLife: 1.1,
                      color: p.bounces >= 3 ? EMBER_PAL.coreWhite : EMBER_PAL.coolTint,
                    });
                  }
                } else {
                  // TOO FEW BOUNCES (DIRECT OR UNDER-BOUNCED) -> STRICTLY REJECTED!
                  rejectedCount += 1;
                  thermopiles.triggerReject(arr.index);
                  this._spawnRejectSparks(arr.x, arr.y);
                  this.popups.push({
                    text: p.bounces === 0 ? "NO BNCE" : `NEED ${reqBounces}B`,
                    x: arr.x,
                    y: arr.y - 14,
                    life: 0,
                    maxLife: 1.0,
                    color: EMBER_PAL.rejectRed,
                  });
                }
                consumed = true;
                break;
              }
            }
          }
        }

        if (consumed) {
          this.pulses.splice(i, 1);
          continue;
        }

        // Record visible energy trail with live bounce tier
        p.trail.push({ x: p.x, y: p.y, bounces: p.bounces });
        if (p.trail.length > 26) p.trail.shift();

        if (Math.random() < 0.72) {
          this.particles.push({
            kind: p.bounces >= 1 ? "cool" : "trail",
            x: p.x + (Math.random() - 0.5) * 2,
            y: p.y + (Math.random() - 0.5) * 2,
            vx: (Math.random() - 0.5) * 12,
            vy: -6 - Math.random() * 12,
            life: 0,
            maxLife: 0.3 + Math.random() * 0.2,
            size: 1,
          });
        }
      }

      this._updateParticles(dt);
      this._updateRipples(dt);
      this._updatePopups(dt);

      return { activatedCount, bounceCount, rejectedCount, arrivals };
    }

    _spawnReflectionRipple(x, y, nx, ny, bounces) {
      // Expanding shockwave ring animation at bumper reflection point
      this.ripples.push({
        x,
        y,
        r: 2,
        maxR: 13 + Math.min(bounces, 3) * 3,
        life: 0,
        maxLife: 0.34,
        color: bounces >= 3 ? EMBER_PAL.coreWhite : bounces >= 2 ? EMBER_PAL.coolTint : EMBER_PAL.goldBright,
      });

      this.popups.push({
        text: `${bounces}X!`,
        x,
        y: y - 9,
        life: 0,
        maxLife: 0.65,
        color: bounces >= 3 ? EMBER_PAL.coreWhite : bounces >= 2 ? EMBER_PAL.coolTint : EMBER_PAL.goldBright,
      });

      // Directional spark fan sprayed off the bumper normal
      const baseAngle = Math.atan2(ny, nx);
      for (let i = 0; i < 12; i += 1) {
        const ang = baseAngle + (Math.random() - 0.5) * 1.6;
        const spd = 24 + Math.random() * 44;
        this.particles.push({
          kind: i % 2 === 0 ? "cool" : "trail",
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0,
          maxLife: 0.28 + Math.random() * 0.24,
          size: i % 3 === 0 ? 2 : 1,
        });
      }
    }

    _updateRipples(dt) {
      for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
        const rp = this.ripples[i];
        rp.life += dt;
        if (rp.life >= rp.maxLife) {
          this.ripples.splice(i, 1);
          continue;
        }
        const t = rp.life / rp.maxLife;
        rp.r = 2 + (rp.maxR - 2) * (1 - (1 - t) * (1 - t));
      }
    }

    _spawnRejectSparks(x, y) {
      for (let i = 0; i < 8; i += 1) {
        const ang = (i / 8) * Math.PI * 2;
        const spd = 16 + Math.random() * 24;
        this.particles.push({
          kind: "reject",
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.2,
          size: 1,
        });
      }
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
          pt.vy -= 4 * dt;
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
        pop.y -= 15 * dt;
      }
    }

    // Fast live multi-bounce raycast preview using ACTUAL rotated bumper angles!
    _tracePreview(node, thermopiles, world) {
      const pts = [{ x: node.x, y: node.y - 10 }];
      let x = node.x;
      let y = node.y - 10;
      const dx = node.bx - x;
      const dy = node.by - y;
      const d = Math.max(1, Math.hypot(dx, dy));
      let vx = dx / d;
      let vy = dy / d;

      const step = 3;
      const wallW = world ? world.wallW || 10 : 10;
      const minX = wallW + 2;
      const maxX = world ? world.W - wallW - 2 : 468;
      const minY = 8;
      const maxY = world ? world.groundY - 2 : 224;
      let bounces = 0;
      let lastId = -1;

      for (let i = 0; i < 240 && bounces < 5; i += 1) {
        x += vx * step;
        y += vy * step;

        if (x <= minX && vx < 0) {
          x = minX; vx = Math.abs(vx); bounces += 1; lastId = 100; pts.push({ x, y });
        } else if (x >= maxX && vx > 0) {
          x = maxX; vx = -Math.abs(vx); bounces += 1; lastId = 101; pts.push({ x, y });
        } else if (y <= minY && vy < 0) {
          y = minY; vy = Math.abs(vy); bounces += 1; lastId = 102; pts.push({ x, y });
        } else if (y >= maxY) {
          pts.push({ x, y });
          break;
        }

        if (thermopiles) {
          for (const b of thermopiles.bumpers) {
            const dist = pointToSegmentDist(x, y, b.x0, b.y0, b.x1, b.y1);
            if (b.id === lastId) {
              if (dist > 10) lastId = -1;
              continue;
            }
            if (dist <= 4.5) {
              let nx = b.nx;
              let ny = b.ny;
              let dot = vx * nx + vy * ny;
              if (dot > 0) { nx = -nx; ny = -ny; dot = -dot; }
              vx -= 2 * dot * nx;
              vy -= 2 * dot * ny;
              x += nx * 2.5;
              y += ny * 2.5;
              bounces += 1;
              lastId = b.id;
              pts.push({ x, y });
              break;
            }
          }

          if (bounces >= 1) {
            let hitArr = false;
            const captureR = thermopiles.tutorialMode ? 12 : 9.8;
            for (const arr of thermopiles.arrays) {
              if (!thermopiles.isArrayActive(arr.index)) continue;
              if (Math.hypot(x - arr.x, y - arr.y) <= captureR) {
                const reqB = thermopiles.getMinBounces(arr.index);
                pts.push({ x: arr.x, y: arr.y, hit: bounces >= reqB, underBounced: bounces < reqB });
                hitArr = true;
                break;
              }
            }
            if (hitArr) break;
          }
        }
      }
      if (pts.length === 1) pts.push({ x, y });
      return pts;
    }

    // Draw live multi-bounce preview rays reflecting off rotated bumper walls
    renderConduits(ctx, thermopiles, world) {
      ctx.save();
      let anyLocked = false;
      for (const n of this.nodes) {
        if (!n.ready && !n.nearPlayer && n.id !== this.hoveredNodeId) continue;
        const pts = this._tracePreview(n, thermopiles, world);
        const isFocus = n.nearPlayer || n.id === this.hoveredNodeId || (thermopiles && thermopiles.draggingBumperIndex !== -1);
        const endsOnArray = Boolean(pts[pts.length - 1] && pts[pts.length - 1].hit);
        if (endsOnArray) anyLocked = true;

        ctx.strokeStyle = endsOnArray
          ? isFocus ? "rgba(143, 209, 200, 0.75)" : "rgba(255, 218, 99, 0.34)"
          : isFocus ? "rgba(255, 136, 48, 0.55)" : "rgba(255, 140, 48, 0.16)";
        ctx.lineWidth = isFocus ? 1.5 : 1;
        ctx.setLineDash([2, 4]);
        ctx.lineDashOffset = -this.time * (isFocus ? 16 : 8);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();

        // Highlight bounce nodes along the predicted path
        for (let i = 1; i < pts.length - 1; i += 1) {
          pxDot(ctx, pts[i].x, pts[i].y, EMBER_PAL.goldBright);
        }
      }
      this.tutorialAimLocked = anyLocked;
      ctx.restore();
    }

    renderNodes(ctx, interactive = false) {
      for (const n of this.nodes) {
        const x = n.x;
        const y = n.y;
        const hovered = interactive && n.id === this.hoveredNodeId;
        const bob = n.ready ? Math.round(Math.sin(n.pulsePhase) * 1.4) : 0;
        const coreY = y - 9 + bob;

        pxRect(ctx, x - 5, y - 3, 10, 3, EMBER_PAL.ironDark);
        pxRect(ctx, x - 4, y - 4, 8, 2, EMBER_PAL.ironMid);
        pxRect(ctx, x - 6, y - 1, 12, 1, EMBER_PAL.brass);
        pxRect(ctx, x - 5, y - 7, 1, 4, EMBER_PAL.ironLight);
        pxRect(ctx, x + 4, y - 7, 1, 4, EMBER_PAL.ironLight);

        if (n.ready) {
          const glowR = 14 + Math.sin(n.pulsePhase) * 3 + (hovered || n.nearPlayer ? 5 : 0);
          pxGlow(ctx, x, coreY, glowR, EMBER_PAL.orangeCore, 0.34 + n.flare * 0.3);
          pxGlow(ctx, x, coreY, Math.floor(glowR * 0.55), EMBER_PAL.goldBright, 0.45);

          pxRect(ctx, x - 2, coreY - 4, 4, 8, EMBER_PAL.orangeDeep);
          pxRect(ctx, x - 3, coreY - 2, 6, 4, EMBER_PAL.orangeCore);
          pxRect(ctx, x - 2, coreY - 3, 4, 6, EMBER_PAL.orangeBright);
          pxRect(ctx, x - 1, coreY - 2, 2, 4, EMBER_PAL.goldBright);
          pxDot(ctx, x, coreY - 1, EMBER_PAL.coreWhite);

          const orbX = Math.round(x + Math.cos(this.time * 4.2 + n.id) * 6);
          const orbY = Math.round(coreY + Math.sin(this.time * 4.2 + n.id) * 4);
          pxDot(ctx, orbX, orbY, EMBER_PAL.goldBright);

          if (hovered || n.nearPlayer) {
            drawTinyText(ctx, "F", x, coreY - 12, EMBER_PAL.coreWhite);
          } else if (this.nodes.length > 1) {
            drawTinyText(ctx, `${n.id + 1}`, x, y + 2, EMBER_PAL.goldMid);
          }
        } else {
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
      // 0. Expanding reflection shockwave ripples at bumper impacts
      for (const rp of this.ripples) {
        const t = rp.life / rp.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.strokeStyle = rp.color;
        ctx.lineWidth = t < 0.4 ? 2 : 1;
        ctx.beginPath();
        ctx.arc(Math.round(rp.x), Math.round(rp.y), Math.max(1, Math.round(rp.r)), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 1. Moving Energy Pulses: escalated trail color per rebound count!
      for (const p of this.pulses) {
        const len = p.trail.length;
        for (let i = 0; i < len; i += 1) {
          const tr = p.trail[i];
          const f = (i + 1) / len;
          let col;
          if (tr.bounces >= 3) {
            col = f > 0.65 ? EMBER_PAL.coreWhite : f > 0.35 ? EMBER_PAL.coolTint : EMBER_PAL.goldBright;
          } else if (tr.bounces === 2) {
            col = f > 0.72 ? EMBER_PAL.coreWhite : f > 0.4 ? EMBER_PAL.coolTint : EMBER_PAL.orangeBright;
          } else if (tr.bounces === 1) {
            col = f > 0.72 ? EMBER_PAL.coreWhite : f > 0.4 ? EMBER_PAL.goldBright : EMBER_PAL.orangeCore;
          } else {
            col = f > 0.72 ? EMBER_PAL.goldBright : f > 0.4 ? EMBER_PAL.orangeCore : EMBER_PAL.orangeDeep;
          }
          ctx.save();
          ctx.globalAlpha = f * 0.94;
          const sz = f > 0.68 ? 3 : f > 0.3 ? 2 : 1;
          pxRect(ctx, tr.x - sz * 0.5, tr.y - sz * 0.5, sz, sz, col);
          ctx.restore();
        }

        const headCol =
          p.bounces >= 2
            ? EMBER_PAL.coolTint
            : p.bounces === 1
            ? EMBER_PAL.goldBright
            : EMBER_PAL.orangeBright;
        pxGlow(ctx, p.x, p.y, 13 + Math.min(p.bounces, 3) * 2, headCol, 0.56);
        pxGlow(ctx, p.x, p.y, 6, EMBER_PAL.coreWhite, 0.74);
        pxRect(ctx, p.x - 2, p.y - 2, 4, 4, headCol);
        pxRect(ctx, p.x - 1, p.y - 1, 2, 2, EMBER_PAL.coreWhite);
      }

      // 2. Burst, bounce, cool & reject particles
      for (const pt of this.particles) {
        const t = pt.life / pt.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.95;
        let col = EMBER_PAL.orangeBright;
        if (pt.kind === "cool") col = t < 0.5 ? EMBER_PAL.coolTint : EMBER_PAL.coreWhite;
        else if (pt.kind === "reject") col = EMBER_PAL.rejectRed;
        else if (pt.kind === "trail") col = t < 0.4 ? EMBER_PAL.goldBright : EMBER_PAL.orangeCore;
        else col = t < 0.35 ? EMBER_PAL.goldBright : t < 0.7 ? EMBER_PAL.orangeCore : EMBER_PAL.orangeDeep;
        pxRect(ctx, pt.x, pt.y, pt.size, pt.size, col);
        ctx.restore();
      }

      // 3. Crisp floating popups ("+25%", "+16KJ!", "NO BNCE")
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

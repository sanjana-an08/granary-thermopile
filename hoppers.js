/* ==========================================================================
   Granary Thermopile — Cycling & Moving Clogged Hopper Obstacles
   Challenging industrial grain-auger hazards riding visible steel rails.
   Supports horizontal, vertical, and rhythmic cycle (move -> jam rattle -> surge)
   motion patterns, accurate forgiving player AABB collision, and particle bursts.
   ========================================================================== */

(() => {
  "use strict";

  const HP_PAL = Object.freeze({
    iron0: "#121317",
    iron1: "#1d1f26",
    iron2: "#2c303a",
    iron3: "#484d59",
    iron4: "#727885",
    rust: "#69371b",
    rustLight: "#94572d",
    gold: "#f2be41",
    goldBright: "#ffda63",
    orange: "#ff7e1f",
    warnRed: "#e04828",
    rail: "#3c414d",
    railHi: "#6c7280",
    dust: "#c99f5c",
  });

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
      { f: 1.0, a: alpha * 0.22 },
      { f: 0.56, a: alpha * 0.48 },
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

  class CloggedHopperSystem {
    constructor() {
      this.defs = [];
      this.hoppers = [];
      this.particles = [];
      this.time = 0;
    }

    configure(hopperDefs = []) {
      this.defs = Array.isArray(hopperDefs) ? hopperDefs : [];
      this.reset();
    }

    reset() {
      this.hoppers = this.defs.map((def, idx) => ({
        id: idx,
        mode: def.mode || "horizontal", // horizontal | vertical | cycle
        anchor: def.anchor || "courtyard",
        w: def.w || 22,
        h: def.h || 20,
        speed: def.speed || 0.42, // full cycles/sec
        phase: def.phase || idx * 0.35,
        spanFactor: def.spanFactor || 1,
        x0: 0,
        y0: 0,
        x1: 0,
        y1: 0,
        x: 0,
        y: 0,
        rattle: 0,
        surging: false,
        jammed: false,
      }));
      this.particles = [];
      this.time = 0;
    }

    syncLayout(world) {
      const wallW = world.wallW || 10;
      const gY = world.groundY;
      const leftBound = wallW + 18;
      const rightBound = world.W - wallW - 18;

      for (const h of this.hoppers) {
        if (h.anchor === "courtyard_floor") {
          h.x0 = Math.max(leftBound, world.towerX + world.towerW + 8);
          h.x1 = Math.min(rightBound, world.machineX - h.w - 8);
          h.y0 = gY - h.h - 2;
          h.y1 = h.y0;
        } else if (h.anchor === "silo_vertical") {
          const sx = Math.round(world.clusterX + world.clusterW * 0.56 - h.w * 0.5);
          h.x0 = sx;
          h.x1 = sx;
          h.y0 = gY - 118;
          h.y1 = gY - 46;
        } else if (h.anchor === "mid_gallery_cycle") {
          h.x0 = Math.max(leftBound, world.clusterX + 4);
          h.x1 = Math.min(rightBound, world.clusterX + world.clusterW - h.w - 4);
          h.y0 = gY - 90 - h.h - 4;
          h.y1 = h.y0;
        } else if (h.anchor === "west_drop") {
          const wx = Math.round(world.towerX - h.w * 0.5 - 6);
          h.x0 = Math.max(leftBound, wx);
          h.x1 = h.x0;
          h.y0 = gY - 122;
          h.y1 = gY - 58;
        } else if (h.anchor === "east_patrol") {
          h.x0 = Math.max(leftBound, world.machineX - 4);
          h.x1 = Math.min(rightBound, world.stackCenterX + 18);
          h.y0 = gY - 68;
          h.y1 = h.y0;
        }
      }
    }

    update(dt, world, explorer) {
      this.time += dt;
      this.syncLayout(world);

      let playerHit = null;
      let didClank = false;

      for (const h of this.hoppers) {
        const wasJammed = Boolean(h.jammed);
        let t;
        h.rattle = 0;
        h.surging = false;
        h.jammed = false;

        if (h.mode === "cycle") {
          // Rhythmic Stop-Jam-Rattle -> Fast Surge across track!
          const u = ((this.time * h.speed + h.phase) % 1 + 1) % 1;
          if (u < 0.14) {
            // Jammed rattle at start
            t = 0;
            h.jammed = true;
            h.rattle = Math.sin(this.time * 48) * 1.3;
          } else if (u < 0.48) {
            // Fast surge right
            const f = (u - 0.14) / 0.34;
            t = f * f * (3 - 2 * f);
            h.surging = true;
          } else if (u < 0.64) {
            // Jammed rattle at far end
            t = 1;
            h.jammed = true;
            h.rattle = Math.sin(this.time * 48) * 1.3;
          } else {
            // Fast surge return left
            const f = (u - 0.64) / 0.36;
            t = 1 - f * f * (3 - 2 * f);
            h.surging = true;
          }
        } else {
          // Smooth sinusoidal cycling patrol
          t = 0.5 - 0.5 * Math.cos((this.time * h.speed + h.phase) * Math.PI * 2);
          const edgeDist = Math.min(t, 1 - t);
          if (edgeDist < 0.06) {
            h.jammed = true;
            h.rattle = Math.sin(this.time * 42) * 0.9;
          }
        }

        if (h.jammed && !wasJammed) {
          didClank = true;
        }

        h.x = lerp(h.x0, h.x1, t) + h.rattle;
        h.y = lerp(h.y0, h.y1, t);

        // Emit clogged dust / warning sparks periodically
        if (Math.random() < dt * (h.jammed ? 6 : h.surging ? 5 : 2.2)) {
          this.particles.push({
            x: h.x + h.w * (0.2 + Math.random() * 0.6),
            y: h.y + h.h - 2,
            vx: (Math.random() - 0.5) * 18,
            vy: 8 + Math.random() * 18,
            life: 0,
            maxLife: 0.35 + Math.random() * 0.25,
            kind: h.jammed ? "spark" : "dust",
          });
        }

        // Accurate forgiving inner AABB collision check against Industrial Explorer
        if (explorer && !playerHit) {
          const pad = 2;
          const hx0 = h.x + pad;
          const hy0 = h.y + pad;
          const hx1 = h.x + h.w - pad;
          const hy1 = h.y + h.h - pad;

          const px0 = explorer.x - explorer.halfW + 1;
          const py0 = explorer.y - explorer.height + 2;
          const px1 = explorer.x + explorer.halfW - 1;
          const py1 = explorer.y - 1;

          if (px1 > hx0 && px0 < hx1 && py1 > hy0 && py0 < hy1) {
            const hcx = h.x + h.w * 0.5;
            const pushDir = explorer.x < hcx ? -1 : 1;
            playerHit = {
              hopperId: h.id,
              pushDir,
              x: explorer.x,
              y: explorer.y - explorer.height * 0.5,
            };

            // Dramatic clash spark burst
            for (let k = 0; k < 12; k += 1) {
              const ang = (k / 12) * Math.PI * 2;
              const spd = 24 + Math.random() * 34;
              this.particles.push({
                x: playerHit.x,
                y: playerHit.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd - 10,
                life: 0,
                maxLife: 0.4 + Math.random() * 0.25,
                kind: "spark",
              });
            }
          }
        }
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
        p.vy += 32 * dt;
      }

      return { playerHit, didClank };
    }

    render(ctx) {
      if (this.hoppers.length === 0) return;

      // 1. Draw steel guide rails first so travel paths are crystal-clear
      ctx.save();
      for (const h of this.hoppers) {
        const rcx0 = h.x0 + h.w * 0.5;
        const rcy0 = h.y0 + h.h * 0.5;
        const rcx1 = h.x1 + h.w * 0.5;
        const rcy1 = h.y1 + h.h * 0.5;

        ctx.strokeStyle = HP_PAL.rail;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(rcx0, rcy0);
        ctx.lineTo(rcx1, rcy1);
        ctx.stroke();

        ctx.strokeStyle = HP_PAL.railHi;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(rcx0, rcy0);
        ctx.lineTo(rcx1, rcy1);
        ctx.stroke();
        ctx.setLineDash([]);

        // End stop bumpers
        pxRect(ctx, rcx0 - 2, rcy0 - 2, 4, 4, HP_PAL.iron3);
        pxRect(ctx, rcx1 - 2, rcy1 - 2, 4, 4, HP_PAL.iron3);
      }
      ctx.restore();

      // 2. Render each Clogged Auger Hopper carriage
      for (const h of this.hoppers) {
        const x = Math.round(h.x);
        const y = Math.round(h.y);
        const w = h.w;
        const hh = h.h;

        // Hazard beacon glow
        const blinkOn = h.jammed
          ? Math.sin(this.time * 28) > 0
          : Math.sin(this.time * 8 + h.id) > 0;
        pxGlow(
          ctx,
          x + w * 0.5,
          y + hh * 0.5,
          h.jammed ? 16 : 12,
          h.jammed ? HP_PAL.warnRed : HP_PAL.orange,
          h.jammed ? 0.34 : 0.18
        );

        // Overflowing clogged golden grain crest poking out the top
        pxRect(ctx, x + 3, y - 2, w - 6, 3, HP_PAL.gold);
        pxRect(ctx, x + 5, y - 3, w - 10, 2, HP_PAL.goldBright);

        // Main riveted steel hopper box tapering down
        pxRect(ctx, x, y, w, hh - 6, HP_PAL.iron2);
        pxRect(ctx, x, y, 3, hh - 6, HP_PAL.iron1);
        pxRect(ctx, x + w - 3, y, 3, hh - 6, HP_PAL.iron3);
        pxRect(ctx, x + 2, y + 3, w - 4, hh - 10, HP_PAL.rust);

        // Hazard diagonal yellow/black chevron band across the hopper rim
        for (let sx = 0; sx < w; sx += 4) {
          pxRect(ctx, x + sx, y + 1, 2, 2, sx % 8 === 0 ? HP_PAL.goldBright : HP_PAL.iron0);
        }

        // Tapered bottom spout + rotating jammed auger screw teeth!
        pxRect(ctx, x + 3, y + hh - 6, w - 6, 3, HP_PAL.iron3);
        pxRect(ctx, x + 5, y + hh - 3, w - 10, 3, HP_PAL.iron4);
        const toothShift = Math.floor(this.time * (h.surging ? 18 : 6)) % 3;
        for (let tx = x + 6 + toothShift; tx < x + w - 6; tx += 3) {
          pxDot(ctx, tx, y + hh - 1, HP_PAL.orange);
        }

        // Blinking warning beacon bulb mounted atop
        pxRect(ctx, x + Math.floor(w * 0.5) - 2, y - 5, 4, 3, HP_PAL.iron0);
        pxRect(
          ctx,
          x + Math.floor(w * 0.5) - 1,
          y - 4,
          2,
          2,
          blinkOn ? HP_PAL.warnRed : HP_PAL.rustLight
        );
      }

      // 3. Clog dust & clash spark particles
      for (const p of this.particles) {
        const t = p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.85;
        pxRect(ctx, p.x, p.y, p.kind === "spark" ? 2 : 1, p.kind === "spark" ? 2 : 1, p.kind === "spark" ? HP_PAL.orange : HP_PAL.dust);
        ctx.restore();
      }
    }
  }

  window.CloggedHopperSystem = CloggedHopperSystem;
})();

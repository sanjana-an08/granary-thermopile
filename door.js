/* ==========================================================================
   Granary Thermopile — Locked Auxiliary Exit Door System
   - Connected directly to required silo-chute thermopile arrays
   - Displays live charging progress bar, per-array status bulbs & conduits
   - Smooth mechanical sliding double-door opening animation on full charge
   - Player enters the unlocked exit doorway to complete each level
   ========================================================================== */

(() => {
  "use strict";

  const DOOR_PAL = Object.freeze({
    iron0: "#121317",
    iron1: "#1d1f26",
    iron2: "#2c303a",
    iron3: "#484d59",
    iron4: "#727885",
    brassDark: "#6d481f",
    brassMid: "#c99242",
    brassLight: "#f4c772",
    goldBright: "#ffda63",
    goldCore: "#fff4c4",
    orangeCore: "#ff7e1f",
    lockRed: "#d94f2c",
    openCyan: "#8fd1c8",
    openGlow: "#ffe296",
    steam: "#e6d6be",
  });

  // Compact crisp 3×5 bitmap font for door status labels
  const FONT = {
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
    "%": ["101", "001", "010", "100", "101"],
    E: ["111", "100", "110", "100", "111"],
    X: ["101", "101", "010", "101", "101"],
    I: ["111", "010", "010", "010", "111"],
    T: ["111", "010", "010", "010", "010"],
    O: ["111", "101", "101", "101", "111"],
    P: ["111", "101", "111", "100", "100"],
    N: ["101", "111", "111", "111", "101"],
    L: ["100", "100", "100", "100", "111"],
    C: ["111", "100", "100", "100", "111"],
    K: ["101", "110", "100", "110", "101"],
    D: ["110", "101", "101", "101", "110"],
    A: ["010", "101", "111", "101", "101"],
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
      { f: 0.68, a: alpha * 0.34 },
      { f: 0.38, a: alpha * 0.68 },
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

  function drawText(ctx, text, cx, y, color, shadow = "#121317") {
    const str = String(text).toUpperCase();
    const totalW = Math.max(0, str.length * 4 - 1);
    const sx = Math.round(cx - totalW * 0.5);
    const sy = Math.round(y);
    for (let i = 0; i < str.length; i += 1) {
      const g = FONT[str[i]] || FONT[" "];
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

  class AuxiliaryDoorSystem {
    constructor() {
      this.x = 100;
      this.y = 226; // bottom center resting flush on its floor/platform
      this.width = 24;
      this.height = 30;
      this.anchor = "headhouse_base";
      this.requiredArrays = [0, 1];

      // Live state + sequential seal release tracking
      this.progress = 0; // 0..100 avg across required thermopile arrays
      this.fullCount = 0;
      this.unlockedStages = 0; // sequential seals released (0..requiredArrays.length)
      this.stageReleaseTimer = 0; // brief rhythmic delay between sequential seal pops
      this.unlocked = false;
      this.openProgress = 0; // 0 closed .. 1 fully slid open
      this.openSpeed = 1.15;
      this.time = 0;
      this.unlockFlash = 0;
      this.burstParticles = [];
      this.beaconMotes = [];
    }

    configure(doorConfig = {}) {
      this.anchor = doorConfig.anchor || "headhouse_base";
      this.requiredArrays = Array.isArray(doorConfig.requiredArrays) && doorConfig.requiredArrays.length > 0
        ? [...doorConfig.requiredArrays]
        : [0, 1];
      this.reset();
    }

    reset() {
      this.progress = 0;
      this.fullCount = 0;
      this.unlockedStages = 0;
      this.stageReleaseTimer = 0;
      this.unlocked = false;
      this.openProgress = 0;
      this.unlockFlash = 0;
      this.burstParticles = [];
      this.beaconMotes = [];
    }

    syncLayout(world, colliders) {
      const findCollider = (label) => colliders.find((c) => c.label === label);
      let px = world.towerX + Math.floor(world.towerW * 0.5);
      let py = world.groundY;

      if (this.anchor === "headhouse_base") {
        px = world.towerX + Math.floor(world.towerW * 0.5);
        py = world.groundY;
      } else if (this.anchor === "mid_left") {
        const c = findCollider("Mid-Left Catwalk");
        if (c) {
          px = c.x + Math.floor(c.w * 0.5);
          py = c.y;
        }
      } else if (this.anchor === "upper_catwalk") {
        const c = findCollider("Upper Roof Catwalk");
        if (c) {
          px = c.x + c.w - 22;
          py = c.y;
        }
      } else if (this.anchor === "mid_right") {
        const c = findCollider("Mid-Right Catwalk");
        if (c) {
          px = c.x + c.w - 24;
          py = c.y;
        }
      } else if (this.anchor === "grain_floor") {
        const c = findCollider("Elevated Grain Floor");
        if (c) {
          px = c.x + c.w - 20;
          py = c.y;
        }
      } else if (this.anchor === "east_ledge") {
        const c = findCollider("East Transfer Ledge");
        if (c) {
          px = c.x + c.w - 18;
          py = c.y;
        } else {
          const fb = findCollider("Mid-Right Catwalk");
          if (fb) { px = fb.x + fb.w - 24; py = fb.y; }
        }
      }

      const wallW = world.wallW || 10;
      this.x = Math.round(clamp(px, wallW + 18, world.W - wallW - 18));
      this.y = Math.round(py);
    }

    update(dt, world, colliders, thermopiles, explorer) {
      this.time += dt;
      this.syncLayout(world, colliders);

      let justUnlocked = false;
      let sealReleased = false;
      let enteredExit = false;

      // Read live energy progress & release blast seals strictly in sequential order!
      if (thermopiles && this.requiredArrays.length > 0) {
        let sum = 0;
        let full = 0;
        for (const idx of this.requiredArrays) {
          const arr = thermopiles.arrays[idx];
          if (!arr) continue;
          sum += arr.charge;
          if (arr.state === "FULL") full += 1;
        }
        this.fullCount = full;
        this.progress = Math.round(sum / this.requiredArrays.length);

        if (this.stageReleaseTimer > 0) {
          this.stageReleaseTimer = Math.max(0, this.stageReleaseTimer - dt);
        }

        // Sequential stage unlocking: Seal 1 (index 0) -> Seal 2 (index 1) -> Seal 3 (index 2)
        if (
          !this.unlocked &&
          this.unlockedStages < this.requiredArrays.length &&
          this.stageReleaseTimer <= 0
        ) {
          const nextReqIdx = this.requiredArrays[this.unlockedStages];
          const nextArr = thermopiles.arrays[nextReqIdx];
          if (nextArr && nextArr.state === "FULL") {
            this.unlockedStages += 1;
            this.stageReleaseTimer = 0.42; // crisp sequential pause between bolt releases!
            this.unlockFlash = 0.7;
            sealReleased = true;
            this._spawnUnlockBurst(8);
          }
        }

        if (!this.unlocked && this.unlockedStages >= this.requiredArrays.length) {
          this.unlocked = true;
          this.unlockFlash = 1;
          justUnlocked = true;
          this._spawnUnlockBurst(20);
        }
      }

      // Smooth mechanical sliding door-opening animation
      if (this.unlocked && this.openProgress < 1) {
        this.openProgress = Math.min(1, this.openProgress + this.openSpeed * dt);
      }

      this.unlockFlash = Math.max(0, this.unlockFlash - dt * 1.8);

      // Ambient glowing portal motes rising from open doorway
      if (this.unlocked && this.openProgress > 0.45 && Math.random() < dt * 7.5) {
        this.beaconMotes.push({
          x: this.x + (Math.random() - 0.5) * (this.width - 6),
          y: this.y - 2 - Math.random() * 8,
          vy: -14 - Math.random() * 14,
          life: 0,
          maxLife: 0.7 + Math.random() * 0.5,
        });
      }

      // Update unlock burst particles & portal motes
      for (let i = this.burstParticles.length - 1; i >= 0; i -= 1) {
        const p = this.burstParticles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.burstParticles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === "steam") {
          p.r += dt * 4;
          p.vx *= 0.94;
        } else {
          p.vy += 40 * dt;
        }
      }

      for (let i = this.beaconMotes.length - 1; i >= 0; i -= 1) {
        const m = this.beaconMotes[i];
        m.life += dt;
        if (m.life >= m.maxLife) {
          this.beaconMotes.splice(i, 1);
          continue;
        }
        m.y += m.vy * dt;
      }

      // Allow player to enter the unlocked exit door to complete the level!
      if (explorer && this.unlocked && this.openProgress >= 0.7) {
        const dx = Math.abs(explorer.x - this.x);
        const feetClose = Math.abs(explorer.y - this.y) <= 10;
        if (dx <= this.width * 0.48 && feetClose) {
          enteredExit = true;
        }
      }

      return { justUnlocked, sealReleased, enteredExit };
    }

    _spawnUnlockBurst(count = 18) {
      const cy = this.y - this.height * 0.5;
      for (let i = 0; i < count; i += 1) {
        const ang = (i / count) * Math.PI * 2;
        const spd = 22 + Math.random() * 34;
        this.burstParticles.push({
          kind: i % 3 === 0 ? "steam" : "spark",
          x: this.x + (Math.random() - 0.5) * 6,
          y: cy + (Math.random() - 0.5) * 10,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 12,
          r: 2,
          life: 0,
          maxLife: 0.55 + Math.random() * 0.4,
        });
      }
    }

    // Subtle energy conduit wires linking each required thermopile array to the door header
    renderConduits(ctx, thermopiles) {
      if (!thermopiles) return;
      ctx.save();
      for (const idx of this.requiredArrays) {
        const arr = thermopiles.arrays[idx];
        if (!arr) continue;
        const isFull = arr.state === "FULL";
        const isCharging = arr.state === "CHARGING";

        ctx.strokeStyle = isFull
          ? "rgba(143, 209, 200, 0.55)"
          : isCharging
          ? "rgba(255, 168, 56, 0.36)"
          : "rgba(95, 82, 74, 0.22)";
        ctx.lineWidth = isFull ? 1.5 : 1;
        ctx.setLineDash([3, 4]);
        ctx.lineDashOffset = -this.time * (isFull ? 18 : isCharging ? 9 : 2);
        ctx.beginPath();
        ctx.moveTo(arr.x, arr.y + 8);
        ctx.lineTo(arr.x, this.y - this.height - 12);
        ctx.lineTo(this.x, this.y - this.height - 12);
        ctx.lineTo(this.x, this.y - this.height - 4);
        ctx.stroke();
      }
      ctx.restore();
    }

    render(ctx, thermopiles) {
      const halfW = Math.floor(this.width * 0.5);
      const left = this.x - halfW;
      const top = this.y - this.height;
      const innerW = this.width - 4;
      const innerH = this.height - 4;
      const innerL = left + 2;
      const innerT = top + 4;

      // Ambient beacon halo when unlocked & open
      if (this.unlocked) {
        const glowPulse = 0.28 + Math.sin(this.time * 4.5) * 0.08 + this.unlockFlash * 0.4;
        pxGlow(ctx, this.x, top + this.height * 0.5, 28, DOOR_PAL.openGlow, glowPulse);
        pxGlow(ctx, this.x, top + this.height * 0.5, 16, DOOR_PAL.openCyan, glowPulse * 0.85);
      }

      // Outer heavy cast-iron doorway frame
      pxRect(ctx, left - 2, top - 3, this.width + 4, this.height + 3, DOOR_PAL.iron0);
      pxRect(ctx, left - 1, top - 2, this.width + 2, this.height + 2, DOOR_PAL.iron3);
      pxRect(ctx, left - 2, top - 3, this.width + 4, 2, DOOR_PAL.brassMid);
      pxRect(ctx, left - 1, top - 3, this.width + 2, 1, DOOR_PAL.goldBright);

      // Glowing open portal interior revealed behind the sliding double doors
      if (this.openProgress > 0.02) {
        pxRect(ctx, innerL, innerT, innerW, innerH, DOOR_PAL.brassDark);
        pxRect(ctx, innerL + 2, innerT + 2, innerW - 4, innerH - 2, DOOR_PAL.orangeCore);
        pxRect(ctx, innerL + 4, innerT + 4, innerW - 8, innerH - 4, DOOR_PAL.goldBright);
        pxRect(ctx, innerL + 6, innerT + 6, innerW - 12, innerH - 6, DOOR_PAL.goldCore);
        // Subtle shimmering exit stripe scrolling upward
        const scanY = innerT + innerH - ((this.time * 18) % innerH);
        pxRect(ctx, innerL + 2, scanY, innerW - 4, 2, DOOR_PAL.openCyan);
      } else {
        pxRect(ctx, innerL, innerT, innerW, innerH, DOOR_PAL.iron0);
      }

      // Clipped sliding heavy double blast doors (left & right leaves slide into pockets)
      const easeOut = 1 - Math.pow(1 - this.openProgress, 3);
      const leafW = Math.floor(innerW * 0.5);
      const slide = Math.round(leafW * easeOut);

      ctx.save();
      ctx.beginPath();
      ctx.rect(innerL, innerT, innerW, innerH);
      ctx.clip();

      // Left door leaf
      const lx = innerL - slide;
      pxRect(ctx, lx, innerT, leafW, innerH, DOOR_PAL.iron2);
      pxRect(ctx, lx + leafW - 1, innerT, 1, innerH, DOOR_PAL.brassMid);
      pxRect(ctx, lx + 2, innerT + 6, leafW - 4, 2, DOOR_PAL.iron1);
      pxRect(ctx, lx + 2, innerT + 16, leafW - 4, 2, DOOR_PAL.iron1);
      pxDot(ctx, lx + 2, innerT + 3, DOOR_PAL.iron4);
      pxDot(ctx, lx + 2, innerT + innerH - 3, DOOR_PAL.iron4);

      // Right door leaf
      const rx = innerL + leafW + slide;
      pxRect(ctx, rx, innerT, innerW - leafW, innerH, DOOR_PAL.iron2);
      pxRect(ctx, rx, innerT, 1, innerH, DOOR_PAL.brassMid);
      pxRect(ctx, rx + 2, innerT + 6, innerW - leafW - 4, 2, DOOR_PAL.iron1);
      pxRect(ctx, rx + 2, innerT + 16, innerW - leafW - 4, 2, DOOR_PAL.iron1);
      pxDot(ctx, rx + innerW - leafW - 3, innerT + 3, DOOR_PAL.iron4);
      pxDot(ctx, rx + innerW - leafW - 3, innerT + innerH - 3, DOOR_PAL.iron4);

      // Hazard diagonal stripe across bottom of closed doors
      for (let i = 0; i < leafW; i += 4) {
        pxRect(ctx, lx + i, innerT + innerH - 3, 2, 2, DOOR_PAL.goldBright);
        pxRect(ctx, rx + i, innerT + innerH - 3, 2, 2, DOOR_PAL.goldBright);
      }

      // Red lock seal across seam while locked
      if (!this.unlocked) {
        pxRect(ctx, this.x - 3, innerT + 9, 6, 6, DOOR_PAL.iron0);
        pxRect(ctx, this.x - 2, innerT + 10, 4, 4, DOOR_PAL.lockRed);
        pxDot(ctx, this.x, innerT + 11, DOOR_PAL.goldCore);
      }
      ctx.restore();

      // Header progress panel: per-array status bulbs + energy progress bar + label
      const hdrY = top - 16;
      const hdrW = 30;
      pxRect(ctx, this.x - hdrW * 0.5, hdrY, hdrW, 13, "rgba(16, 15, 18, 0.9)");
      pxRect(ctx, this.x - hdrW * 0.5, hdrY, hdrW, 1, this.unlocked ? DOOR_PAL.openCyan : DOOR_PAL.brassMid);

      // Status indicator bulbs + sequential blast seal status
      const count = this.requiredArrays.length;
      const bulbGap = 6;
      const startBX = this.x - ((count - 1) * bulbGap) * 0.5;
      for (let i = 0; i < count; i += 1) {
        const arr = thermopiles ? thermopiles.arrays[this.requiredArrays[i]] : null;
        const isStageReleased = i < this.unlockedStages;
        const isCurrentTarget = i === this.unlockedStages && !this.unlocked;
        const col = isStageReleased
          ? DOOR_PAL.openCyan
          : arr && arr.state === "FULL"
          ? DOOR_PAL.goldBright
          : isCurrentTarget && arr && arr.state === "CHARGING"
          ? DOOR_PAL.orangeCore
          : DOOR_PAL.lockRed;
        pxRect(ctx, startBX + i * bulbGap - 2, hdrY + 2, 4, 3, col);
        if (isCurrentTarget) {
          pxDot(ctx, startBX + i * bulbGap - 1, hdrY + 1, DOOR_PAL.goldCore);
        }
      }

      // Sequential steel locking bolts retracting across closed doors one by one!
      if (!this.unlocked) {
        for (let i = 0; i < count; i += 1) {
          if (i < this.unlockedStages) continue; // retracted!
          const boltY = innerT + 5 + i * 7;
          pxRect(ctx, innerL + 4, boltY, innerW - 8, 2, DOOR_PAL.lockRed);
          pxRect(ctx, this.x - 1, boltY - 1, 2, 4, DOOR_PAL.goldBright);
        }
      }

      // Energy progress bar inside header
      const barW = 24;
      const barX = this.x - barW * 0.5;
      pxRect(ctx, barX, hdrY + 7, barW, 2, DOOR_PAL.iron1);
      pxRect(
        ctx,
        barX,
        hdrY + 7,
        Math.round(barW * (this.progress / 100)),
        2,
        this.unlocked ? DOOR_PAL.openCyan : DOOR_PAL.goldBright
      );

      // Crisp floating EXIT / sequential lock stage text above header
      if (this.unlocked) {
        const bob = Math.sin(this.time * 5) > 0 ? -1 : 0;
        drawText(ctx, "EXIT", this.x, hdrY - 7 + bob, DOOR_PAL.openCyan);
      } else {
        drawText(ctx, `${this.unlockedStages}/${count}`, this.x, hdrY - 7, DOOR_PAL.goldBright);
      }

      // Unlock steam/spark burst particles
      for (const p of this.burstParticles) {
        const t = p.life / p.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.88;
        if (p.kind === "steam") {
          pxRect(ctx, p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r, DOOR_PAL.steam);
        } else {
          pxRect(ctx, p.x, p.y, 2, 2, t < 0.45 ? DOOR_PAL.goldCore : DOOR_PAL.openCyan);
        }
        ctx.restore();
      }

      // Rising glowing portal motes when open
      for (const m of this.beaconMotes) {
        const t = m.life / m.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.8;
        pxDot(ctx, m.x, m.y, t < 0.5 ? DOOR_PAL.goldCore : DOOR_PAL.openCyan);
        ctx.restore();
      }
    }
  }

  window.AuxiliaryDoorSystem = AuxiliaryDoorSystem;
})();

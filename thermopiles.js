/* ==========================================================================
   Granary Thermopile — Adjustable Silo-Chute Thermopile Arrays & Bumper Walls
   - 4 selectable, rotatable silo-chute thermopile collector arrays
   - Keyboard (Tab / [ / ] select, Q / R tilt) & Mouse (click, drag, wheel)
   - INACTIVE (0%), CHARGING (1–99%), FULL (100%) states + pixel % indicators
   - Reflective angled & horizontal bumper walls for valid indirect rebounds
   ========================================================================== */

(() => {
  "use strict";

  const TP_PAL = Object.freeze({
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
    orangeDim: "#8f320d",
    orangeMid: "#e05a14",
    orangeBright: "#ff8c26",
    fullGlow: "#9df0e3",
    inactiveText: "#9c948c",
    chargingText: "#ffda63",
    fullText: "#b8fff5",
  });

  // Compact crisp 3×5 bitmap font for % readouts & angle labels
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
    "°": ["010", "101", "010", "000", "000"],
    "+": ["000", "010", "111", "010", "000"],
    "-": ["000", "000", "111", "000", "000"],
    F: ["111", "100", "110", "100", "100"],
    U: ["101", "101", "101", "101", "111"],
    L: ["100", "100", "100", "100", "111"],
    A: ["010", "101", "111", "101", "101"],
    " ": ["000", "000", "000", "000", "000"],
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function pxRect(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function pxGlow(ctx, cx, cy, r, color, alpha) {
    ctx.save();
    ctx.fillStyle = color;
    const rings = [
      { f: 1.0, a: alpha * 0.2 },
      { f: 0.65, a: alpha * 0.36 },
      { f: 0.34, a: alpha * 0.7 },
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

  class ThermopileArraySystem {
    constructor(count = 4) {
      this.count = count;
      this.arrays = [];
      this.bumpers = [];
      this.selectedIndex = 0;
      this.hoveredIndex = -1;
      this.draggingIndex = -1;

      // Rotatable angled bumper selection & drag state
      this.selectedBumperIndex = 0;
      this.hoveredBumperIndex = -1;
      this.draggingBumperIndex = -1;
      this.minBumperAngleDeg = -70;
      this.maxBumperAngleDeg = 70;
      this.bumperAngles = [-8, 8, -28, 36]; // preserved across resizes

      this.time = 0;
      this.minAngleDeg = -55;
      this.maxAngleDeg = 55;
      this.tutorialMode = false; // true = 1 thermopile + 1 bumper wall
      this.activeArrayIndices = null; // null = all arrays active
      this.activeBumperCount = null; // null = all bumpers active
      this.arrayMinBounces = [1, 1, 1, 1]; // per-array minimum indirect rebounds required
      this.arrayMinDistinctEmbers = [1, 1, 1, 1]; // unique cooling ember sources required
      this.arrayAdjustedOnce = false; // milestone for tutorial checklist
      this.bumperAdjustedOnce = false;
      this.reset();
    }

    configure(options = {}) {
      this.tutorialMode = Boolean(options.tutorialMode);
      this.activeArrayIndices = Array.isArray(options.activeArrayIndices)
        ? [...options.activeArrayIndices]
        : null;
      this.activeBumperCount = Number.isInteger(options.activeBumperCount)
        ? options.activeBumperCount
        : null;
      this.arrayMinBounces = Array.isArray(options.minBouncesPerArray)
        ? [...options.minBouncesPerArray]
        : [1, 1, 1, 1];
      this.arrayMinDistinctEmbers = Array.isArray(options.minDistinctEmbersPerArray)
        ? [...options.minDistinctEmbersPerArray]
        : [1, 1, 1, 1];
      this.selectedIndex = this.activeArrayIndices ? this.activeArrayIndices[0] : 0;
      this.selectedBumperIndex = 0;
      this.reset();
    }

    getMinBounces(idx) {
      return this.arrayMinBounces[idx] !== undefined ? this.arrayMinBounces[idx] : 1;
    }

    getMinDistinctEmbers(idx) {
      return this.arrayMinDistinctEmbers[idx] !== undefined ? this.arrayMinDistinctEmbers[idx] : 1;
    }

    isArrayActive(idx) {
      if (!this.activeArrayIndices) return true;
      return this.activeArrayIndices.includes(idx);
    }

    reset() {
      const defaultAngles = [-20, -6, 8, 22];
      this.arrays = Array.from({ length: this.count }, (_, idx) => ({
        index: idx,
        x: 0,
        y: 0,
        radius: 11,
        angleDeg: this.tutorialMode ? 0 : defaultAngles[idx % defaultAngles.length],
        charge: 0, // 0..100
        state: "INACTIVE", // INACTIVE | CHARGING | FULL
        flash: 0,
        rejectFlash: 0,
        adjustFlash: 0,
        pulsePhase: idx * 1.1,
        sourceEmbers: new Set(), // unique cooling ember IDs that fed this array
      }));
      this.bumperAngles = this.tutorialMode
        ? [-12, 8, -28, 36, 0, 24, -24]
        : [-12, 12, -30, 32, 6, 26, -26];
      this.arrayAdjustedOnce = false;
      this.bumperAdjustedOnce = false;
      this.bumpers = [];
      this.selectedIndex = this.activeArrayIndices ? this.activeArrayIndices[0] : 0;
      this.selectedBumperIndex = 0;
      this.hoveredIndex = -1;
      this.draggingIndex = -1;
      this.hoveredBumperIndex = -1;
      this.draggingBumperIndex = -1;
    }

    // Build rotatable reflective bumper walls & anchor thermopile arrays directly above each silo chute
    syncLayout(world, silos) {
      for (let i = 0; i < this.arrays.length; i += 1) {
        const s = silos[i];
        const a = this.arrays[i];
        if (!s) continue;
        a.x = Math.round(s.rect.x + s.rect.w * 0.5);
        a.y = Math.round(s.rect.y - 31);
      }

      const wallW = world.wallW || 10;
      const topY = 18;
      const leftBumperX = Math.max(wallW + 6, world.towerX + world.towerW - 6);
      const rightBumperX = Math.min(world.W - wallW - 6, world.clusterX + world.clusterW + 52);
      const midSpan = Math.max(60, rightBumperX - leftBumperX);

      // Keep previous bumper flash values by index
      const prevFlashes = this.bumpers.map((b) => b.flash || 0);

      // Pivot-centered rotatable angled brass-and-iron Bumper Walls
      const nwLen = Math.max(30, Math.floor(midSpan * 0.24));
      const neLen = Math.max(30, Math.floor(midSpan * 0.24));
      const fullDefs = [
        this.tutorialMode
          ? {
              // Centered overhead single tutorial bumper between Left Step ember and BIN 01 thermopile
              id: 0,
              label: "Tutorial Bumper",
              cx: Math.floor((world.leftStepX + 13 + (silos[0] ? silos[0].rect.x + silos[0].rect.w * 0.5 : world.clusterX + 20)) * 0.5),
              cy: topY + 26,
              halfLen: 42,
            }
          : {
              id: 0,
              label: "North-West Bumper",
              cx: Math.floor(leftBumperX + midSpan * 0.22),
              cy: topY + 18,
              halfLen: nwLen,
            },
        {
          id: 1,
          label: "North-East Bumper",
          cx: Math.floor(leftBumperX + midSpan * 0.74),
          cy: topY + 18,
          halfLen: neLen,
        },
        {
          id: 2,
          label: "West Chute Bumper",
          cx: Math.max(wallW + 20, world.towerX + 10),
          cy: world.towerY + 26,
          halfLen: 22,
        },
        {
          id: 3,
          label: "East Stack Bumper",
          cx: Math.min(world.W - wallW - 22, world.stackCenterX - 12),
          cy: world.groundY - world.stackH - 58,
          halfLen: 24,
        },
        {
          id: 4,
          label: "Center Crown Bumper",
          cx: Math.floor(world.clusterX + world.clusterW * 0.5),
          cy: topY + 34,
          halfLen: 26,
        },
        {
          id: 5,
          label: "Mid-West Relay Bumper",
          cx: Math.floor(world.towerX + world.towerW * 0.5 + 14),
          cy: Math.floor(world.siloTopY - 4),
          halfLen: 20,
        },
        {
          id: 6,
          label: "Mid-East Relay Bumper",
          cx: Math.min(world.W - wallW - 28, world.clusterX + world.clusterW + 30),
          cy: Math.floor(world.siloTopY - 2),
          halfLen: 20,
        },
      ];
      const defs = this.activeBumperCount ? fullDefs.slice(0, this.activeBumperCount) : fullDefs;

      this.bumpers = defs.map((d, i) => {
        const angleDeg = clamp(
          this.bumperAngles[i] !== undefined ? this.bumperAngles[i] : 0,
          this.minBumperAngleDeg,
          this.maxBumperAngleDeg
        );
        const rad = (angleDeg * Math.PI) / 180;
        const tx = Math.cos(rad);
        const ty = Math.sin(rad);
        const x0 = d.cx - tx * d.halfLen;
        const y0 = d.cy - ty * d.halfLen;
        const x1 = d.cx + tx * d.halfLen;
        const y1 = d.cy + ty * d.halfLen;
        // Outward perpendicular normal (flipped dynamically at impact for both sides!)
        const nx = -ty;
        const ny = tx;
        return {
          ...d,
          angleDeg,
          x0,
          y0,
          x1,
          y1,
          len: d.halfLen * 2,
          nx,
          ny,
          flash: prevFlashes[i] || 0,
        };
      });
    }

    _recomputeBumperGeometry(b) {
      const rad = (b.angleDeg * Math.PI) / 180;
      const tx = Math.cos(rad);
      const ty = Math.sin(rad);
      b.x0 = b.cx - tx * b.halfLen;
      b.y0 = b.cy - ty * b.halfLen;
      b.x1 = b.cx + tx * b.halfLen;
      b.y1 = b.cy + ty * b.halfLen;
      b.nx = -ty;
      b.ny = tx;
    }

    selectNextBumper(dir = 1) {
      if (this.bumpers.length === 0) return;
      this.selectedBumperIndex = (this.selectedBumperIndex + dir + this.bumpers.length) % this.bumpers.length;
    }

    selectBumperByIndex(idx) {
      if (idx >= 0 && idx < this.bumpers.length) {
        this.selectedBumperIndex = idx;
      }
    }

    adjustBumperAngle(idx, deltaDeg) {
      const b = this.bumpers[idx];
      if (!b) return;
      const prev = this.bumperAngles[idx] ?? b.angleDeg;
      const next = clamp(Math.round(prev + deltaDeg), this.minBumperAngleDeg, this.maxBumperAngleDeg);
      if (next !== prev) this.bumperAdjustedOnce = true;
      this.bumperAngles[idx] = next;
      b.angleDeg = next;
      this._recomputeBumperGeometry(b);
    }

    // Rotate bumper smoothly so its bar tracks the mouse drag pointer around its pivot
    dragRotateBumperToPoint(idx, bx, by) {
      const b = this.bumpers[idx];
      if (!b) return;
      const dx = bx - b.cx;
      const dy = by - b.cy;
      if (Math.hypot(dx, dy) < 4) return;
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg > 90) deg -= 180;
      if (deg < -90) deg += 180;
      const clamped = clamp(Math.round(deg), this.minBumperAngleDeg, this.maxBumperAngleDeg);
      if (clamped !== b.angleDeg) this.bumperAdjustedOnce = true;
      this.bumperAngles[idx] = clamped;
      b.angleDeg = clamped;
      this._recomputeBumperGeometry(b);
    }

    hitTestBumper(bx, by) {
      let bestIdx = -1;
      let bestDist = 11; // generous grab padding for easy mouse dragging
      for (let i = 0; i < this.bumpers.length; i += 1) {
        const b = this.bumpers[i];
        const dx = b.x1 - b.x0;
        const dy = b.y1 - b.y0;
        const lenSq = Math.max(0.0001, dx * dx + dy * dy);
        const t = clamp(((bx - b.x0) * dx + (by - b.y0) * dy) / lenSq, 0, 1);
        const px = b.x0 + t * dx;
        const py = b.y0 + t * dy;
        const d = Math.hypot(bx - px, by - py);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    selectNext(dir = 1) {
      if (this.activeArrayIndices && this.activeArrayIndices.length > 0) {
        const pos = this.activeArrayIndices.indexOf(this.selectedIndex);
        const nextPos = (pos + dir + this.activeArrayIndices.length) % this.activeArrayIndices.length;
        this.selectedIndex = this.activeArrayIndices[nextPos];
        return;
      }
      this.selectedIndex = (this.selectedIndex + dir + this.arrays.length) % this.arrays.length;
    }

    selectByIndex(idx) {
      if (idx >= 0 && idx < this.arrays.length && this.isArrayActive(idx)) {
        this.selectedIndex = idx;
      }
    }

    adjustAngle(idx, deltaDeg) {
      const a = this.arrays[idx];
      if (!a) return;
      const prev = a.angleDeg;
      a.angleDeg = clamp(Math.round(a.angleDeg + deltaDeg), this.minAngleDeg, this.maxAngleDeg);
      if (a.angleDeg !== prev) {
        a.adjustFlash = 1;
        this.arrayAdjustedOnce = true;
      }
    }

    aimAtPoint(idx, bx, by) {
      const a = this.arrays[idx];
      if (!a) return;
      const dx = bx - a.x;
      const dy = by - a.y;
      const rawDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
      const next = clamp(Math.round(rawDeg), this.minAngleDeg, this.maxAngleDeg);
      if (next !== a.angleDeg) {
        a.adjustFlash = 1;
        this.arrayAdjustedOnce = true;
      }
      a.angleDeg = next;
    }

    hitTest(bx, by) {
      for (let i = 0; i < this.arrays.length; i += 1) {
        if (!this.isArrayActive(i)) continue;
        const a = this.arrays[i];
        const dx = bx - a.x;
        const dy = by - a.y;
        if (dx * dx + dy * dy <= 14 * 14) {
          return i;
        }
      }
      return -1;
    }

    // Add valid indirect charge to a thermopile array, enforcing unique cooling embers when required
    addCharge(idx, amount, sourceEmberId = 0) {
      const a = this.arrays[idx];
      if (!a) return { becameFull: false, rejectedDuplicate: false, state: "INACTIVE" };

      const minDistinct = this.getMinDistinctEmbers(idx);
      if (
        minDistinct > 1 &&
        a.sourceEmbers.has(sourceEmberId) &&
        a.sourceEmbers.size < minDistinct &&
        a.state !== "FULL"
      ) {
        a.rejectFlash = 1;
        return {
          becameFull: false,
          rejectedDuplicate: true,
          state: a.state,
          charge: Math.round(a.charge),
        };
      }

      a.sourceEmbers.add(sourceEmberId);
      const prevState = a.state;
      // Cap at 99% until required distinct cooling embers have all contributed
      const maxBeforeDistinct = a.sourceEmbers.size < minDistinct ? 95 : 100;
      a.charge = clamp(a.charge + amount, 0, maxBeforeDistinct);
      a.flash = 1;
      a.state = a.charge >= 100 ? "FULL" : a.charge > 0 ? "CHARGING" : "INACTIVE";
      return {
        becameFull: prevState !== "FULL" && a.state === "FULL",
        rejectedDuplicate: false,
        state: a.state,
        charge: Math.round(a.charge),
      };
    }

    triggerReject(idx) {
      const a = this.arrays[idx];
      if (!a) return;
      a.rejectFlash = 1;
    }

    triggerBumperFlash(idx) {
      const b = this.bumpers[idx];
      if (b) b.flash = 1;
    }

    // Unit outward normal of the tilted thermopile collector plate (points toward sky/bumpers)
    getArrayNormal(idx) {
      const a = this.arrays[idx];
      if (!a) return { nx: 0, ny: -1 };
      const rad = (a.angleDeg * Math.PI) / 180;
      return { nx: Math.sin(rad), ny: -Math.cos(rad) };
    }

    // Summary stats for HUD / diagnostics
    getSummary() {
      let fullCount = 0;
      let chargingCount = 0;
      let totalPct = 0;
      let activeTotal = 0;
      for (const a of this.arrays) {
        if (!this.isArrayActive(a.index)) continue;
        activeTotal += 1;
        totalPct += a.charge;
        if (a.state === "FULL") fullCount += 1;
        else if (a.state === "CHARGING") chargingCount += 1;
      }
      return {
        fullCount,
        chargingCount,
        activeTotal,
        avgPct: Math.round(totalPct / Math.max(1, activeTotal)),
      };
    }

    update(dt, world, silos) {
      this.time += dt;
      this.syncLayout(world, silos);
      for (const a of this.arrays) {
        a.pulsePhase += dt * (a.state === "FULL" ? 5.2 : a.state === "CHARGING" ? 3.5 : 1.5);
        a.flash = Math.max(0, a.flash - dt * 3.0);
        a.rejectFlash = Math.max(0, a.rejectFlash - dt * 3.2);
        a.adjustFlash = Math.max(0, (a.adjustFlash || 0) - dt * 3.5);
      }
      for (const b of this.bumpers) {
        b.flash = Math.max(0, b.flash - dt * 3.5);
      }
    }

    // Choose best overhead/side bumper point for an indirect bank-shot from (sx, sy) into array idx
    findBankTarget(sx, sy, targetArrayIdx) {
      const a = this.arrays[targetArrayIdx];
      if (!a || this.bumpers.length === 0) return null;

      let best = null;
      let bestScore = Infinity;

      for (const b of this.bumpers) {
        // Test candidate contact points along the bumper segment
        for (let f = 0.2; f <= 0.8; f += 0.2) {
          const bx = b.x0 + (b.x1 - b.x0) * f;
          const by = b.y0 + (b.y1 - b.y0) * f;
          const dIn = Math.hypot(bx - sx, by - sy);
          const dOut = Math.hypot(a.x - bx, a.y - by);
          const score = dIn + dOut;
          if (by < Math.min(sy, a.y) + 12 && score < bestScore) {
            bestScore = score;
            best = { x: bx, y: by, bumperId: b.id };
          }
        }
      }
      return best;
    }

    renderBumpers(ctx, interactive = false) {
      for (const b of this.bumpers) {
        const isSelected = interactive && b.id === this.selectedBumperIndex;
        const isHovered = interactive && b.id === this.hoveredBumperIndex;
        ctx.save();

        // Subtle selection aura along selected/hovered rotatable bumper wall
        if (isSelected || isHovered) {
          ctx.strokeStyle = isSelected ? "rgba(255, 218, 99, 0.34)" : "rgba(255, 180, 70, 0.22)";
          ctx.lineWidth = 10;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(b.x0, b.y0);
          ctx.lineTo(b.x1, b.y1);
          ctx.stroke();
        }

        // Thick steel backing shadow
        ctx.strokeStyle = TP_PAL.iron0;
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(b.x0, b.y0 + 1);
        ctx.lineTo(b.x1, b.y1 + 1);
        ctx.stroke();

        // Dark-grey cast iron plate body
        ctx.strokeStyle = b.flash > 0 ? TP_PAL.goldCore : isSelected ? TP_PAL.iron4 : TP_PAL.iron3;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(b.x0, b.y0);
        ctx.lineTo(b.x1, b.y1);
        ctx.stroke();

        // Gleaming brass-gold reflective underside bumper strip!
        ctx.strokeStyle = b.flash > 0 ? TP_PAL.fullGlow : isSelected ? TP_PAL.goldCore : TP_PAL.goldBright;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(b.x0 + b.nx * 2, b.y0 + b.ny * 2);
        ctx.lineTo(b.x1 + b.nx * 2, b.y1 + b.ny * 2);
        ctx.stroke();

        // Soft warm reflection glow when hit by an energy pulse
        if (b.flash > 0) {
          pxGlow(ctx, b.cx, b.cy, 22, TP_PAL.goldBright, b.flash * 0.5);
        }

        // Grab handles on endpoints for intuitive mouse dragging
        const handleCol = isSelected || isHovered ? TP_PAL.goldBright : TP_PAL.brassMid;
        pxRect(ctx, b.x0 - 2.5, b.y0 - 2.5, 5, 5, TP_PAL.iron0);
        pxRect(ctx, b.x0 - 1.5, b.y0 - 1.5, 3, 3, handleCol);
        pxRect(ctx, b.x1 - 2.5, b.y1 - 2.5, 5, 5, TP_PAL.iron0);
        pxRect(ctx, b.x1 - 1.5, b.y1 - 1.5, 3, 3, handleCol);

        // Central rotation pivot knob
        pxRect(ctx, b.cx - 3, b.cy - 3, 6, 6, TP_PAL.iron0);
        pxRect(ctx, b.cx - 2, b.cy - 2, 4, 4, isSelected ? TP_PAL.orangeBright : TP_PAL.brassMid);
        pxRect(ctx, b.cx - 1, b.cy - 1, 2, 2, isSelected ? TP_PAL.goldCore : TP_PAL.iron1);

        // Crisp live angle readout above selected/hovered bumper
        if (isSelected || isHovered) {
          const sign = b.angleDeg > 0 ? "+" : "";
          pxRect(ctx, b.cx - 11, b.cy - 13, 22, 7, "rgba(16, 15, 18, 0.85)");
          drawText(ctx, `${sign}${Math.round(b.angleDeg)}°`, b.cx, b.cy - 12, TP_PAL.goldCore);
        }
        ctx.restore();
      }
    }

    renderArrays(ctx, interactive = false, aimLocked = false) {
      for (const a of this.arrays) {
        if (!this.isArrayActive(a.index)) continue;
        const isSelected = interactive && a.index === this.selectedIndex;
        const isHovered = interactive && a.index === this.hoveredIndex;
        const pct = Math.round(a.charge);

        // Protractor arc + aiming normal sightline when selected/hovered so adjustment feels tactile!
        if (isSelected || isHovered) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 218, 99, 0.25)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(a.x, a.y, 16, -Math.PI * 0.82, -Math.PI * 0.18);
          ctx.stroke();

          const { nx, ny } = this.getArrayNormal(a.index);
          ctx.strokeStyle = aimLocked ? "rgba(143, 209, 200, 0.65)" : "rgba(255, 218, 99, 0.44)";
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(a.x + nx * 40, a.y + ny * 40);
          ctx.stroke();
          ctx.restore();
        }

        // Tactile golden ring flash when player tilts/adjusts the array
        if (a.adjustFlash > 0) {
          ctx.save();
          ctx.globalAlpha = a.adjustFlash * 0.6;
          ctx.strokeStyle = TP_PAL.goldCore;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(a.x, a.y, 14 + (1 - a.adjustFlash) * 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Cyan lock-on ring when predicted indirect bounce ray hits this array!
        if (interactive && aimLocked && a.state !== "FULL") {
          pxGlow(ctx, a.x, a.y, 16, TP_PAL.fullGlow, 0.24 + Math.sin(this.time * 6) * 0.06);
        }

        // Glow aura matching state (INACTIVE / CHARGING / FULL)
        if (a.state === "FULL") {
          pxGlow(ctx, a.x, a.y, 18 + Math.sin(a.pulsePhase) * 2, TP_PAL.fullGlow, 0.45);
        } else if (a.state === "CHARGING") {
          pxGlow(ctx, a.x, a.y, 13 + Math.sin(a.pulsePhase) * 1.5, TP_PAL.orangeBright, 0.28 + (a.charge / 100) * 0.2);
        }
        if (a.flash > 0) {
          pxGlow(ctx, a.x, a.y, 20, TP_PAL.goldCore, a.flash * 0.55);
        }
        if (a.rejectFlash > 0) {
          pxGlow(ctx, a.x, a.y, 14, "#d94f12", a.rejectFlash * 0.48);
        }

        // Support pylon down into the silo roof hood
        pxRect(ctx, a.x - 2, a.y, 4, 14, TP_PAL.iron2);
        pxRect(ctx, a.x - 1, a.y, 2, 14, TP_PAL.iron3);

        // Rotatable angled thermopile collector plate
        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate((a.angleDeg * Math.PI) / 180);

        // Heavy backing frame
        pxRect(ctx, -11, -3, 22, 6, TP_PAL.iron0);
        pxRect(ctx, -10, -2, 20, 4, TP_PAL.iron2);

        // State-colored active collector surface facing upward toward bumper walls
        let surfCol = TP_PAL.iron3;
        if (a.state === "FULL") surfCol = TP_PAL.fullGlow;
        else if (a.state === "CHARGING") surfCol = TP_PAL.orangeBright;
        if (a.rejectFlash > 0.2) surfCol = "#b83018";

        pxRect(ctx, -9, -3, 18, 2, surfCol);
        // Subtle copper thermopile cell segments across the plate
        const segCol = a.state === "FULL" ? TP_PAL.goldCore : a.state === "CHARGING" ? TP_PAL.goldBright : TP_PAL.brassDark;
        for (let sx = -7; sx <= 5; sx += 4) {
          pxRect(ctx, sx, -2, 2, 1, segCol);
        }

        // Selected highlight corners
        if (isSelected) {
          pxRect(ctx, -12, -4, 2, 2, TP_PAL.goldBright);
          pxRect(ctx, 10, -4, 2, 2, TP_PAL.goldBright);
        }
        ctx.restore();

        // Central pivot bolt
        pxRect(ctx, a.x - 2, a.y - 2, 4, 4, isSelected ? TP_PAL.goldBright : TP_PAL.brassMid);
        pxRect(ctx, a.x - 1, a.y - 1, 2, 2, a.state === "FULL" ? TP_PAL.fullGlow : TP_PAL.iron0);

        // Crisp mini charge bar + dark-backed percentage / state badge right beneath the plate
        const barW = 20;
        const barX = a.x - 10;
        const barY = a.y + 5;
        pxRect(ctx, barX, barY, barW, 3, TP_PAL.iron0);
        const fillW = Math.round((barW - 2) * (a.charge / 100));
        if (fillW > 0) {
          pxRect(
            ctx,
            barX + 1,
            barY + 1,
            fillW,
            1,
            a.state === "FULL" ? TP_PAL.fullGlow : TP_PAL.goldBright
          );
        }

        const minB = this.getMinBounces(a.index);
        const label = a.state === "FULL" ? "FULL" : minB > 1 ? `${pct}%` : `${pct}%`;
        const labelCol =
          a.state === "FULL"
            ? TP_PAL.fullText
            : a.state === "CHARGING"
            ? TP_PAL.chargingText
            : TP_PAL.inactiveText;
        pxRect(ctx, a.x - 10, barY + 4, 20, 7, "rgba(16, 15, 18, 0.85)");
        drawText(ctx, label, a.x, barY + 5, labelCol);

        // Display minimum required indirect rebounds badge (e.g. "2B" / "3B")
        if (minB > 1 && a.state !== "FULL") {
          pxRect(ctx, a.x + 11, barY + 1, 9, 7, "rgba(16, 15, 18, 0.9)");
          drawText(ctx, `${minB}`, a.x + 15, barY + 2, TP_PAL.orangeBright);
        }

        // Show crisp tilt angle when selected or hovered
        if (isSelected || isHovered) {
          const sign = a.angleDeg > 0 ? "+" : "";
          drawText(ctx, `${sign}${a.angleDeg}°`, a.x, a.y - 15, TP_PAL.goldCore);
        }
      }
    }
  }

  window.ThermopileArraySystem = ThermopileArraySystem;
})();

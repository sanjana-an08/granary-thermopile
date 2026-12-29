/* ==========================================================================
   Granary Thermopile — 2D Pixel-Art Industrial Explorer Character
   Smooth horizontal movement, responsive jump/gravity physics, coyote time,
   jump buffering, screen boundary clamping, and idle/walk/jump/fall frames.
   ========================================================================== */

(() => {
  "use strict";

  const EXP_PAL = Object.freeze({
    helmetLight: "#fff0a6",
    helmetMain: "#ffda63",
    helmetMid: "#f2be41",
    helmetShade: "#b8741e",
    lampCore: "#fff4c4",
    lampGlow: "#ff9d2e",
    skinLight: "#e6aa7c",
    skinShade: "#b5744a",
    eye: "#121317",
    suitLight: "#555b69",
    suitMain: "#3e434f",
    suitShade: "#252933",
    vestHi: "#ff8c2e",
    vestMid: "#d95b16",
    belt: "#6e3b1f",
    beltHi: "#9e5c2e",
    buckle: "#f2be41",
    glove: "#8c4e24",
    bootMain: "#1d1f26",
    bootHi: "#484d59",
    packBody: "#4d3122",
    packHi: "#754b32",
    packLed: "#ff7e1f",
    shadow: "#0c0a0d",
    dustLight: "#f2d180",
    dustDark: "#b3834a",
  });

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
      { f: 1.0, a: alpha * 0.25 },
      { f: 0.65, a: alpha * 0.42 },
      { f: 0.34, a: alpha * 0.72 },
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

  class IndustrialExplorer {
    constructor() {
      // Logical pixel-buffer dimensions of character hitbox
      this.halfW = 7;
      this.height = 24;

      // World position (bottom-center of boots in pixel-buffer coordinates)
      this.x = 120;
      this.y = 226;
      this.vx = 0;
      this.vy = 0;
      this.facing = 1; // 1 = right, -1 = left
      this.grounded = true;
      this.initialized = false;

      // Tuned physics constants (in pixel-buffer units per second)
      this.maxSpeed = 94;
      this.groundAccel = 660;
      this.groundDecel = 720;
      this.airAccel = 460;
      this.airDecel = 220;
      this.jumpVelocity = -172;
      this.gravityRise = 430;
      this.gravityFall = 590;
      this.maxFallSpeed = 260;

      // Game-feel helpers
      this.coyoteDuration = 0.1;
      this.coyoteTimer = 0;
      this.jumpBufferDuration = 0.11;
      this.jumpBufferTimer = 0;
      this.landingBounce = 0;

      // Animation state
      this.animState = "IDLE"; // IDLE | WALK | JUMP | FALL
      this.animTime = 0;
      this.walkCycle = 0;
      this.blinkTimer = 2.6;
      this.isBlinking = false;
      this.dustTimer = 0;
      this.dustParticles = [];
    }

    resetToFloor(startX, groundY) {
      this.x = startX;
      this.y = groundY;
      this.vx = 0;
      this.vy = 0;
      this.facing = 1;
      this.grounded = true;
      this.coyoteTimer = this.coyoteDuration;
      this.jumpBufferTimer = 0;
      this.landingBounce = 0;
      this.animState = "IDLE";
      this.walkCycle = 0;
      this.dustParticles = [];
      this.initialized = true;
    }

    requestJump() {
      this.jumpBufferTimer = this.jumpBufferDuration;
    }

    updateAmbient(dt, groundY, bufW) {
      if (!this.initialized) {
        this.resetToFloor(Math.floor(bufW * 0.24), groundY);
      } else {
        this.x = clamp(this.x, this.halfW + 4, bufW - this.halfW - 4);
        this.y = groundY;
      }
      this.vx = 0;
      this.vy = 0;
      this.grounded = true;
      this.animState = "IDLE";
      this.animTime += dt;
      this._updateBlink(dt);
      this._updateDust(dt);
    }

    update(dt, input, groundY, minBoundX, maxBoundX) {
      if (!this.initialized) {
        this.resetToFloor(Math.floor((minBoundX + maxBoundX) * 0.28), groundY);
      }

      this.animTime += dt;
      this._updateBlink(dt);

      const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);

      // Horizontal acceleration & smooth deceleration
      const accel = this.grounded ? this.groundAccel : this.airAccel;
      const decel = this.grounded ? this.groundDecel : this.airDecel;

      if (moveDir !== 0) {
        this.facing = moveDir;
        this.vx += moveDir * accel * dt;
        this.vx = clamp(this.vx, -this.maxSpeed, this.maxSpeed);
      } else {
        if (Math.abs(this.vx) <= decel * dt) {
          this.vx = 0;
        } else {
          this.vx -= Math.sign(this.vx) * decel * dt;
        }
      }

      // Coyote time & jump buffer
      if (this.grounded) {
        this.coyoteTimer = this.coyoteDuration;
      } else {
        this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      }

      if (input.jumpPressed) {
        this.jumpBufferTimer = this.jumpBufferDuration;
      } else {
        this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
      }

      let didJump = false;
      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
        this.vy = this.jumpVelocity;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.landingBounce = 0;
        didJump = true;
        this._spawnDustBurst(5, 1.0);
      }

      // Variable jump height when player releases Space early while rising
      if (!input.jumpHeld && this.vy < -55) {
        this.vy += this.gravityRise * 1.45 * dt;
      }

      // Gravity (slightly snappier while falling)
      const g = this.vy < 0 ? this.gravityRise : this.gravityFall;
      this.vy = Math.min(this.maxFallSpeed, this.vy + g * dt);

      // Integrate position
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      // Proper horizontal screen boundaries (strictly keep explorer on-screen)
      const minX = minBoundX + this.halfW + 4;
      const maxX = Math.max(minX, maxBoundX - this.halfW - 4);
      if (this.x < minX) {
        this.x = minX;
        if (this.vx < 0) this.vx = 0;
      } else if (this.x > maxX) {
        this.x = maxX;
        if (this.vx > 0) this.vx = 0;
      }

      // Ceiling boundary
      const minY = this.height + 8;
      if (this.y < minY) {
        this.y = minY;
        if (this.vy < 0) this.vy = 0;
      }

      // Ground collision & landing bounce feedback
      const wasGrounded = this.grounded;
      if (this.y >= groundY) {
        this.y = groundY;
        if (!wasGrounded && this.vy > 45) {
          this.landingBounce = 1;
          this._spawnDustBurst(6, 1.2);
        }
        this.vy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }

      this.landingBounce = Math.max(0, this.landingBounce - dt * 8.5);

      // Determine animation state
      if (!this.grounded) {
        this.animState = this.vy < 0 ? "JUMP" : "FALL";
      } else if (Math.abs(this.vx) > 6) {
        this.animState = "WALK";
        this.walkCycle += dt * (Math.abs(this.vx) / this.maxSpeed) * 10.5;
        this.dustTimer += dt;
        if (this.dustTimer >= 0.16) {
          this.dustTimer = 0;
          this._spawnDustBurst(1, 0.55);
        }
      } else {
        this.animState = "IDLE";
        this.walkCycle = 0;
        this.dustTimer = 0;
      }

      this._updateDust(dt);
      return { didJump };
    }

    _updateBlink(dt) {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.isBlinking = !this.isBlinking;
        this.blinkTimer = this.isBlinking ? 0.12 : 2.6 + Math.random() * 2.2;
      }
    }

    _spawnDustBurst(count, spread) {
      for (let i = 0; i < count; i += 1) {
        this.dustParticles.push({
          x: this.x + (Math.random() - 0.5) * 6,
          y: this.y - 1,
          vx: (Math.random() - 0.5) * 32 * spread - this.vx * 0.18,
          vy: -8 - Math.random() * 18 * spread,
          life: 0,
          maxLife: 0.28 + Math.random() * 0.24,
          size: Math.random() > 0.5 ? 2 : 1,
        });
      }
    }

    _updateDust(dt) {
      for (let i = this.dustParticles.length - 1; i >= 0; i -= 1) {
        const d = this.dustParticles[i];
        d.life += dt;
        if (d.life >= d.maxLife) {
          this.dustParticles.splice(i, 1);
          continue;
        }
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vx *= 0.92;
        d.vy += 28 * dt;
      }
    }

    render(ctx, groundY) {
      // 1. Dust puffs behind/around boots
      for (const d of this.dustParticles) {
        const t = d.life / d.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.72;
        pxRect(ctx, d.x, d.y, d.size, d.size, t < 0.45 ? EXP_PAL.dustLight : EXP_PAL.dustDark);
        ctx.restore();
      }

      // 2. Ground contact shadow directly beneath explorer (shrinks subtly while jumping)
      const heightAboveFloor = Math.max(0, groundY - this.y);
      const shadowScale = clamp(1 - heightAboveFloor / 95, 0.35, 1);
      const shadowW = Math.max(6, Math.round(14 * shadowScale));
      ctx.save();
      ctx.globalAlpha = 0.44 * shadowScale;
      pxRect(ctx, Math.round(this.x - shadowW * 0.5), groundY + 1, shadowW, 2, EXP_PAL.shadow);
      ctx.restore();

      // 3. Draw pixel-art explorer character (mirrored cleanly by facing direction)
      const cx = Math.round(this.x);
      const baseY = Math.round(this.y);

      // Subtle vertical bob depending on animation state
      let bobY = 0;
      let crouchY = this.landingBounce > 0.35 ? 1 : 0;
      if (this.animState === "IDLE") {
        bobY = Math.sin(this.animTime * 2.8) > 0.4 ? -1 : 0;
      } else if (this.animState === "WALK") {
        bobY = Math.abs(Math.sin(this.walkCycle)) > 0.55 ? -1 : 0;
      }

      // Compute 4-frame leg & arm pose offsets (in local right-facing space)
      let leftLegX = -3;
      let leftLegY = 0;
      let rightLegX = 1;
      let rightLegY = 0;
      let frontArmX = 3;
      let frontArmY = 0;
      let backArmX = -4;
      let backArmY = 0;
      let bodyLean = 0;

      if (this.animState === "WALK") {
        const s = Math.sin(this.walkCycle);
        leftLegX = Math.round(-1 - s * 3.5);
        rightLegX = Math.round(0 + s * 3.5);
        leftLegY = s < -0.4 ? -1 : 0;
        rightLegY = s > 0.4 ? -1 : 0;
        frontArmX = Math.round(2 - s * 2.6);
        backArmX = Math.round(-4 + s * 2.6);
        bodyLean = 1;
      } else if (this.animState === "JUMP") {
        leftLegX = -4;
        leftLegY = -2;
        rightLegX = 2;
        rightLegY = -4;
        frontArmX = 4;
        frontArmY = -3;
        backArmX = -6;
        backArmY = -2;
        bodyLean = 1;
      } else if (this.animState === "FALL") {
        leftLegX = -4;
        leftLegY = -1;
        rightLegX = 2;
        rightLegY = 0;
        frontArmX = 4;
        frontArmY = -4;
        backArmX = -6;
        backArmY = -4;
        bodyLean = 0;
      }

      ctx.save();
      ctx.translate(cx, baseY);
      ctx.scale(this.facing, 1);

      const torsoTop = -16 + bobY + crouchY;
      const headTop = -23 + bobY + crouchY;

      // Subtle headlamp warm beam cone pointing forward
      pxGlow(ctx, 7, headTop + 3, 12, EXP_PAL.lampGlow, 0.24);
      ctx.save();
      ctx.fillStyle = EXP_PAL.helmetLight;
      ctx.globalAlpha = 0.08;
      ctx.beginPath();
      ctx.moveTo(5, headTop + 2);
      ctx.lineTo(28, headTop - 4);
      ctx.lineTo(28, headTop + 12);
      ctx.lineTo(5, headTop + 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Back arm & glove
      pxRect(ctx, backArmX, torsoTop + 2 + backArmY, 3, 6, EXP_PAL.suitShade);
      pxRect(ctx, backArmX, torsoTop + 7 + backArmY, 3, 2, EXP_PAL.glove);

      // Thermocouple explorer backpack on back
      pxRect(ctx, -6, torsoTop + 1, 4, 8, EXP_PAL.packBody);
      pxRect(ctx, -5, torsoTop + 1, 2, 7, EXP_PAL.packHi);
      const ledOn = Math.sin(this.animTime * 4) > -0.2;
      pxDot(ctx, -6, torsoTop + 3, ledOn ? EXP_PAL.packLed : EXP_PAL.vestMid);

      // Back leg & heavy steel-toe boot
      pxRect(ctx, leftLegX, -7 + leftLegY, 3, 5, EXP_PAL.suitShade);
      pxRect(ctx, leftLegX, -2 + leftLegY, 4, 2, EXP_PAL.bootMain);
      pxDot(ctx, leftLegX + 3, -2 + leftLegY, EXP_PAL.bootHi);

      // Front leg & heavy steel-toe boot
      pxRect(ctx, rightLegX, -7 + rightLegY, 3, 5, EXP_PAL.suitMain);
      pxRect(ctx, rightLegX, -2 + rightLegY, 4, 2, EXP_PAL.bootMain);
      pxRect(ctx, rightLegX + 2, -2 + rightLegY, 2, 1, EXP_PAL.bootHi);

      // Torso — dark-grey work coveralls with high-visibility golden-orange stripes
      pxRect(ctx, -3 + bodyLean, torsoTop, 7, 9 - crouchY, EXP_PAL.suitMain);
      pxRect(ctx, -3 + bodyLean, torsoTop, 2, 9 - crouchY, EXP_PAL.suitShade);
      pxRect(ctx, 2 + bodyLean, torsoTop, 2, 8 - crouchY, EXP_PAL.suitLight);
      // High-visibility safety vest bands across chest & shoulders
      pxRect(ctx, -2 + bodyLean, torsoTop + 2, 6, 1, EXP_PAL.vestHi);
      pxRect(ctx, -2 + bodyLean, torsoTop + 4, 6, 1, EXP_PAL.helmetMid);
      pxRect(ctx, -2 + bodyLean, torsoTop + 1, 1, 5, EXP_PAL.vestMid);
      pxRect(ctx, 2 + bodyLean, torsoTop + 1, 1, 5, EXP_PAL.vestMid);

      // Leather utility belt & golden buckle
      pxRect(ctx, -3 + bodyLean, -8 + crouchY, 7, 2, EXP_PAL.belt);
      pxRect(ctx, -2 + bodyLean, -8 + crouchY, 2, 1, EXP_PAL.beltHi);
      pxRect(ctx, 1 + bodyLean, -8 + crouchY, 2, 1, EXP_PAL.buckle);

      // Head / face
      pxRect(ctx, -2 + bodyLean, headTop + 3, 6, 5, EXP_PAL.skinLight);
      pxRect(ctx, -2 + bodyLean, headTop + 3, 1, 5, EXP_PAL.skinShade);
      // Expressive pixel eye facing forward (with occasional blink)
      if (this.isBlinking) {
        pxRect(ctx, 2 + bodyLean, headTop + 5, 2, 1, EXP_PAL.skinShade);
      } else {
        pxRect(ctx, 2 + bodyLean, headTop + 4, 1, 2, EXP_PAL.eye);
      }
      // Collar trim
      pxRect(ctx, -2 + bodyLean, headTop + 7, 6, 1, EXP_PAL.suitShade);

      // Golden-yellow safety helmet (hard hat) with visor brim & glowing headlamp
      pxRect(ctx, -3 + bodyLean, headTop, 7, 3, EXP_PAL.helmetMid);
      pxRect(ctx, -2 + bodyLean, headTop - 1, 5, 1, EXP_PAL.helmetMain);
      pxRect(ctx, -1 + bodyLean, headTop - 1, 3, 1, EXP_PAL.helmetLight);
      pxRect(ctx, -3 + bodyLean, headTop + 1, 2, 2, EXP_PAL.helmetShade);
      // Hard-hat brim extending over brow
      pxRect(ctx, -3 + bodyLean, headTop + 2, 9, 1, EXP_PAL.helmetMain);
      pxRect(ctx, 2 + bodyLean, headTop + 2, 4, 1, EXP_PAL.helmetLight);
      // Front headlamp bulb
      pxRect(ctx, 3 + bodyLean, headTop, 2, 2, EXP_PAL.lampGlow);
      pxDot(ctx, 4 + bodyLean, headTop + 1, EXP_PAL.lampCore);

      // Front arm & work glove
      pxRect(ctx, frontArmX, torsoTop + 2 + frontArmY, 3, 6, EXP_PAL.suitMain);
      pxRect(ctx, frontArmX + 1, torsoTop + 2 + frontArmY, 1, 4, EXP_PAL.suitLight);
      pxRect(ctx, frontArmX, torsoTop + 7 + frontArmY, 3, 2, EXP_PAL.glove);

      ctx.restore();
    }
  }

  window.IndustrialExplorer = IndustrialExplorer;
})();

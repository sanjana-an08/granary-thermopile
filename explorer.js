/* ==========================================================================
   Granary Thermopile — 2D Pixel-Art Industrial Explorer Character
   Smooth horizontal movement, responsive jump/gravity physics, coyote time,
   jump buffering, drop-through platforms, and accurate AABB + slope collision
   against solid walls, elevated grain floors, platforms, and chutes.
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

  function slopeYAt(slope, x) {
    const span = slope.x1 - slope.x0;
    if (Math.abs(span) < 0.001) return Math.min(slope.y0, slope.y1);
    const t = clamp((x - slope.x0) / span, 0, 1);
    return lerp(slope.y0, slope.y1, t);
  }

  class IndustrialExplorer {
    constructor() {
      // Hitbox dimensions (origin = bottom-center of boots)
      this.halfW = 6;
      this.height = 23;

      // Position & velocity
      this.x = 120;
      this.y = 226;
      this.vx = 0;
      this.vy = 0;
      this.facing = 1; // 1 = right, -1 = left
      this.grounded = true;
      this.onSlope = false;
      this.onPlatformKind = "solid"; // solid | oneway | slope
      this.dropThroughTimer = 0;
      this.initialized = false;

      // Tuned physics (max jump height ≈ 45px so every ≤34px terrace step is crisp!)
      this.maxSpeed = 98;
      this.groundAccel = 720;
      this.groundDecel = 780;
      this.airAccel = 520;
      this.airDecel = 210;
      this.jumpVelocity = -204;
      this.gravityRise = 460;
      this.gravityFall = 620;
      this.maxFallSpeed = 280;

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
      this.stepSoundTimer = 0;
      this.dustParticles = [];
      this.shadowY = 226;
      this.invulnTimer = 0; // brief immunity blink after hitting a clogged hopper
    }

    applyKnockback(pushDir) {
      this.vx = pushDir * 115;
      this.vy = -125;
      this.grounded = false;
      this.onSlope = false;
      this.invulnTimer = 1.25;
      this._spawnDustBurst(8, 1.3);
    }

    resetToFloor(startX, groundY) {
      this.x = startX;
      this.y = groundY;
      this.shadowY = groundY;
      this.vx = 0;
      this.vy = 0;
      this.facing = 1;
      this.grounded = true;
      this.onSlope = false;
      this.onPlatformKind = "solid";
      this.dropThroughTimer = 0;
      this.coyoteTimer = this.coyoteDuration;
      this.jumpBufferTimer = 0;
      this.landingBounce = 0;
      this.animState = "IDLE";
      this.walkCycle = 0;
      this.dustParticles = [];
      this.invulnTimer = 0;
      this.initialized = true;
    }

    updateAmbient(dt, groundY, bounds) {
      if (!this.initialized) {
        this.resetToFloor(Math.floor(bounds.minX + 34), groundY);
      } else {
        this.x = clamp(this.x, bounds.minX + this.halfW, bounds.maxX - this.halfW);
        this.y = Math.min(this.y, groundY);
      }
      this.vx = 0;
      this.vy = 0;
      this.grounded = true;
      this.shadowY = this.y;
      this.animState = "IDLE";
      this.animTime += dt;
      this._updateBlink(dt);
      if (this.invulnTimer > 0) {
        this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      }
      this._updateDust(dt);
    }

    update(dt, input, bounds, colliders = []) {
      if (!this.initialized) {
        this.resetToFloor(Math.floor(bounds.minX + 34), bounds.groundY);
      }

      this.animTime += dt;
      this._updateBlink(dt);
      if (this.invulnTimer > 0) {
        this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      }

      const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);

      // Horizontal acceleration & crisp deceleration
      const accel = this.grounded ? this.groundAccel : this.airAccel;
      const decel = this.grounded ? this.groundDecel : this.airDecel;

      if (moveDir !== 0) {
        this.facing = moveDir;
        this.vx += moveDir * accel * dt;
        this.vx = clamp(this.vx, -this.maxSpeed, this.maxSpeed);
      } else if (Math.abs(this.vx) <= decel * dt) {
        this.vx = 0;
      } else {
        this.vx -= Math.sign(this.vx) * decel * dt;
      }

      // Drop-through one-way elevated platforms with S / ArrowDown
      if (this.dropThroughTimer > 0) {
        this.dropThroughTimer = Math.max(0, this.dropThroughTimer - dt);
      }
      if (input.down && this.grounded && (this.onPlatformKind === "oneway" || this.onPlatformKind === "slope")) {
        this.dropThroughTimer = 0.2;
        this.grounded = false;
        this.onSlope = false;
        this.onPlatformKind = "air";
        this.y += 2;
        this.vy = 40;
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
        this.onSlope = false;
        this.onPlatformKind = "air";
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.landingBounce = 0;
        didJump = true;
        this._spawnDustBurst(5, 1.0);
      }

      // Variable jump height on early Space release
      if (!input.jumpHeld && this.vy < -72) {
        this.vy += this.gravityRise * 1.45 * dt;
      }

      // Gravity (slightly snappier while descending)
      const g = this.vy < 0 ? this.gravityRise : this.gravityFall;
      this.vy = Math.min(this.maxFallSpeed, this.vy + g * dt);

      // Sub-step large moves to prevent tunneling through thin platforms or walls
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(this.vx * dt), Math.abs(this.vy * dt)) / 4));
      const subDt = dt / steps;
      const wasGrounded = this.grounded;
      const preImpactVy = this.vy;

      let landedThisFrame = false;

      for (let s = 0; s < steps; s += 1) {
        const prevY = this.y;
        const wasOnSlope = this.onSlope;

        // ---- 1. Horizontal step + solid wall collision ----
        this.x += this.vx * subDt;

        // Playable left/right boundary walls
        const minX = bounds.minX + this.halfW;
        const maxX = Math.max(minX, bounds.maxX - this.halfW);
        if (this.x < minX) {
          this.x = minX;
          if (this.vx < 0) this.vx = 0;
        } else if (this.x > maxX) {
          this.x = maxX;
          if (this.vx > 0) this.vx = 0;
        }

        const bodyTop = this.y - this.height + 2;
        const bodyBottom = this.y - 2; // 2px seam margin so boots glide cleanly across joined floors
        for (const col of colliders) {
          if (col.kind !== "solid") continue;
          const overlapsY = bodyBottom > col.y && bodyTop < col.y + col.h;
          if (!overlapsY) continue;

          const pLeft = this.x - this.halfW;
          const pRight = this.x + this.halfW;
          if (pRight > col.x && pLeft < col.x + col.w) {
            if (this.vx > 0) {
              this.x = col.x - this.halfW;
              this.vx = 0;
            } else if (this.vx < 0) {
              this.x = col.x + col.w + this.halfW;
              this.vx = 0;
            } else {
              // Resolve gently to nearest side if pushed inside by resize
              const pushLeft = pRight - col.x;
              const pushRight = col.x + col.w - pLeft;
              this.x += pushLeft < pushRight ? -pushLeft : pushRight;
            }
          }
        }

        // ---- 2. Vertical step + solid / one-way / slope collision ----
        this.y += this.vy * subDt;
        this.grounded = false;
        this.onSlope = false;
        this.onPlatformKind = "air";

        const pLeft = this.x - this.halfW + 1;
        const pRight = this.x + this.halfW - 1;

        // Solid blocks (floor top & ceiling underside)
        for (const col of colliders) {
          if (col.kind !== "solid") continue;
          const overlapsX = pRight > col.x && pLeft < col.x + col.w;
          if (!overlapsX) continue;

          // Landing on top surface
          if (this.vy >= 0 && prevY <= col.y + 4 && this.y >= col.y) {
            this.y = col.y;
            this.vy = 0;
            this.grounded = true;
            this.onPlatformKind = "solid";
            landedThisFrame = true;
          }
          // Head bump on underside
          else if (
            this.vy < 0 &&
            prevY - this.height >= col.y + col.h - 4 &&
            this.y - this.height < col.y + col.h
          ) {
            this.y = col.y + col.h + this.height;
            this.vy = 0;
          }
        }

        // Elevated one-way platforms & grain floors
        if (this.dropThroughTimer <= 0 && this.vy >= 0) {
          for (const col of colliders) {
            if (col.kind !== "oneway") continue;
            const overlapsX = pRight > col.x && pLeft < col.x + col.w;
            if (!overlapsX) continue;

            if (prevY <= col.y + 5 && this.y >= col.y) {
              this.y = col.y;
              this.vy = 0;
              this.grounded = true;
              this.onPlatformKind = "oneway";
              landedThisFrame = true;
            }
          }
        }

        // Sloped solid chute structures
        if (this.dropThroughTimer <= 0 && this.vy >= 0) {
          for (const col of colliders) {
            if (col.kind !== "slope") continue;
            const sMinX = Math.min(col.x0, col.x1) - 3;
            const sMaxX = Math.max(col.x0, col.x1) + 3;
            if (this.x < sMinX || this.x > sMaxX) continue;

            const surfaceY = slopeYAt(col, this.x);
            const canStick = wasOnSlope && !didJump && this.y <= surfaceY + 7 && this.y >= surfaceY - 8;
            const fallingOnto = prevY <= surfaceY + 6 && this.y >= surfaceY - 1;
            if (canStick || fallingOnto) {
              this.y = surfaceY;
              this.vy = 0;
              this.grounded = true;
              this.onSlope = true;
              this.onPlatformKind = "slope";
              landedThisFrame = true;
            }
          }
        }

        // Hard ceiling clamp
        const minY = bounds.minY + this.height;
        if (this.y < minY) {
          this.y = minY;
          if (this.vy < 0) this.vy = 0;
        }

        // Hard ground safety net (prevents ever falling outside the playable area)
        if (this.y >= bounds.groundY) {
          this.y = bounds.groundY;
          this.vy = 0;
          this.grounded = true;
          this.onPlatformKind = "solid";
          landedThisFrame = true;
        }
      }

      let didLand = false;
      if (!wasGrounded && landedThisFrame && preImpactVy > 55) {
        this.landingBounce = 1;
        this._spawnDustBurst(6, 1.15);
        didLand = true;
      }

      this.landingBounce = Math.max(0, this.landingBounce - dt * 8.5);
      this.shadowY = this._findSupportYBelow(bounds.groundY, colliders);

      // Update animation state & stride footstep trigger
      let didStep = false;
      if (!this.grounded) {
        this.animState = this.vy < 0 ? "JUMP" : "FALL";
        this.stepSoundTimer = 0;
      } else if (Math.abs(this.vx) > 6) {
        this.animState = "WALK";
        this.walkCycle += dt * (Math.abs(this.vx) / this.maxSpeed) * 10.5;
        this.dustTimer += dt;
        if (this.dustTimer >= 0.15) {
          this.dustTimer = 0;
          this._spawnDustBurst(1, 0.55);
        }
        this.stepSoundTimer -= dt;
        if (this.stepSoundTimer <= 0) {
          this.stepSoundTimer = 0.28;
          didStep = true;
        }
      } else {
        this.animState = "IDLE";
        this.walkCycle = 0;
        this.dustTimer = 0;
        this.stepSoundTimer = 0;
      }

      this._updateDust(dt);
      return { didJump, didLand, didStep };
    }

    _findSupportYBelow(groundY, colliders) {
      let best = groundY;
      for (const col of colliders) {
        if (col.kind === "solid" || col.kind === "oneway") {
          if (this.x + this.halfW > col.x && this.x - this.halfW < col.x + col.w) {
            if (col.y >= this.y - 1 && col.y < best) {
              best = col.y;
            }
          }
        } else if (col.kind === "slope") {
          const sMinX = Math.min(col.x0, col.x1) - 2;
          const sMaxX = Math.max(col.x0, col.x1) + 2;
          if (this.x >= sMinX && this.x <= sMaxX) {
            const sy = slopeYAt(col, this.x);
            if (sy >= this.y - 1 && sy < best) {
              best = sy;
            }
          }
        }
      }
      return best;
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

    render(ctx) {
      // 1. Dust puffs behind/around boots
      for (const d of this.dustParticles) {
        const t = d.life / d.maxLife;
        ctx.save();
        ctx.globalAlpha = (1 - t) * 0.72;
        pxRect(ctx, d.x, d.y, d.size, d.size, t < 0.45 ? EXP_PAL.dustLight : EXP_PAL.dustDark);
        ctx.restore();
      }

      // 2. Contact shadow projected onto nearest surface below explorer
      const heightAboveSurface = Math.max(0, this.shadowY - this.y);
      const shadowScale = clamp(1 - heightAboveSurface / 95, 0.3, 1);
      const shadowW = Math.max(6, Math.round(13 * shadowScale));
      ctx.save();
      ctx.globalAlpha = 0.45 * shadowScale;
      pxRect(ctx, Math.round(this.x - shadowW * 0.5), Math.round(this.shadowY), shadowW, 2, EXP_PAL.shadow);
      ctx.restore();

      // 3. Draw pixel-art explorer character
      const cx = Math.round(this.x);
      const baseY = Math.round(this.y);

      let bobY = 0;
      const crouchY = this.landingBounce > 0.35 ? 1 : 0;
      if (this.animState === "IDLE") {
        bobY = Math.sin(this.animTime * 2.8) > 0.4 ? -1 : 0;
      } else if (this.animState === "WALK") {
        bobY = Math.abs(Math.sin(this.walkCycle)) > 0.55 ? -1 : 0;
      }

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
      }

      // Blink gently while briefly invulnerable after a hopper collision
      if (this.invulnTimer > 0 && Math.floor(this.invulnTimer * 14) % 2 === 0) {
        ctx.save();
        ctx.globalAlpha = 0.42;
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

      // Thermocouple explorer backpack
      pxRect(ctx, -6, torsoTop + 1, 4, 8, EXP_PAL.packBody);
      pxRect(ctx, -5, torsoTop + 1, 2, 7, EXP_PAL.packHi);
      const ledOn = Math.sin(this.animTime * 4) > -0.2;
      pxDot(ctx, -6, torsoTop + 3, ledOn ? EXP_PAL.packLed : EXP_PAL.vestMid);

      // Back leg & boot
      pxRect(ctx, leftLegX, -7 + leftLegY, 3, 5, EXP_PAL.suitShade);
      pxRect(ctx, leftLegX, -2 + leftLegY, 4, 2, EXP_PAL.bootMain);
      pxDot(ctx, leftLegX + 3, -2 + leftLegY, EXP_PAL.bootHi);

      // Front leg & boot
      pxRect(ctx, rightLegX, -7 + rightLegY, 3, 5, EXP_PAL.suitMain);
      pxRect(ctx, rightLegX, -2 + rightLegY, 4, 2, EXP_PAL.bootMain);
      pxRect(ctx, rightLegX + 2, -2 + rightLegY, 2, 1, EXP_PAL.bootHi);

      // Torso — dark-grey work coveralls with high-visibility golden-orange stripes
      pxRect(ctx, -3 + bodyLean, torsoTop, 7, 9 - crouchY, EXP_PAL.suitMain);
      pxRect(ctx, -3 + bodyLean, torsoTop, 2, 9 - crouchY, EXP_PAL.suitShade);
      pxRect(ctx, 2 + bodyLean, torsoTop, 2, 8 - crouchY, EXP_PAL.suitLight);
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
      if (this.isBlinking) {
        pxRect(ctx, 2 + bodyLean, headTop + 5, 2, 1, EXP_PAL.skinShade);
      } else {
        pxRect(ctx, 2 + bodyLean, headTop + 4, 1, 2, EXP_PAL.eye);
      }
      pxRect(ctx, -2 + bodyLean, headTop + 7, 6, 1, EXP_PAL.suitShade);

      // Golden-yellow safety helmet & glowing headlamp
      pxRect(ctx, -3 + bodyLean, headTop, 7, 3, EXP_PAL.helmetMid);
      pxRect(ctx, -2 + bodyLean, headTop - 1, 5, 1, EXP_PAL.helmetMain);
      pxRect(ctx, -1 + bodyLean, headTop - 1, 3, 1, EXP_PAL.helmetLight);
      pxRect(ctx, -3 + bodyLean, headTop + 1, 2, 2, EXP_PAL.helmetShade);
      pxRect(ctx, -3 + bodyLean, headTop + 2, 9, 1, EXP_PAL.helmetMain);
      pxRect(ctx, 2 + bodyLean, headTop + 2, 4, 1, EXP_PAL.helmetLight);
      pxRect(ctx, 3 + bodyLean, headTop, 2, 2, EXP_PAL.lampGlow);
      pxDot(ctx, 4 + bodyLean, headTop + 1, EXP_PAL.lampCore);

      // Front arm & work glove
      pxRect(ctx, frontArmX, torsoTop + 2 + frontArmY, 3, 6, EXP_PAL.suitMain);
      pxRect(ctx, frontArmX + 1, torsoTop + 2 + frontArmY, 1, 4, EXP_PAL.suitLight);
      pxRect(ctx, frontArmX, torsoTop + 7 + frontArmY, 3, 2, EXP_PAL.glove);

      ctx.restore();
      if (this.invulnTimer > 0 && Math.floor(this.invulnTimer * 14) % 2 === 0) {
        ctx.restore();
      }
    }
  }

  window.IndustrialExplorer = IndustrialExplorer;
})();

/* ==========================================================================
   Granary Thermopile — Procedural Web Audio Music & Full SFX Engine
   Zero external audio files — works seamlessly on both http:// and file://.
   Includes atmospheric dusk industrial background music (3 level moods)
   plus crisp SFX for footsteps, jump, land, rebounds, charging, hoppers,
   sequential door seals, door opening, and UI navigation.
   ========================================================================== */

(() => {
  "use strict";

  // D Dorian / industrial harvest pentatonic scale frequencies
  const SCALE = Object.freeze({
    D2: 73.42,
    F2: 87.31,
    G2: 98.0,
    A2: 110.0,
    C3: 130.81,
    D3: 146.83,
    E3: 164.81,
    F3: 174.61,
    G3: 196.0,
    A3: 220.0,
    C4: 261.63,
    D4: 293.66,
    E4: 329.63,
    F4: 349.23,
    G4: 392.0,
    A4: 440.0,
    C5: 523.25,
  });

  // Musical patterns per level mood (calm tutorial -> energetic Level 2 -> intense Level 3)
  const MUSIC_TRACKS = Object.freeze({
    menu: {
      tempoMs: 560,
      bass: [SCALE.D2, SCALE.D2, SCALE.F2, SCALE.G2, SCALE.A2, SCALE.A2, SCALE.G2, SCALE.F2],
      arp: [SCALE.D4, 0, SCALE.A3, SCALE.F4, 0, SCALE.E4, SCALE.D4, 0],
    },
    level1: {
      tempoMs: 520,
      bass: [SCALE.D2, 0, SCALE.D2, SCALE.F2, SCALE.G2, 0, SCALE.A2, 0],
      arp: [SCALE.D4, SCALE.F4, SCALE.A4, 0, SCALE.G4, SCALE.F4, SCALE.E4, 0],
    },
    level2: {
      tempoMs: 410,
      bass: [SCALE.D2, SCALE.D2, SCALE.F2, SCALE.D2, SCALE.G2, SCALE.G2, SCALE.A2, SCALE.G2],
      arp: [SCALE.D4, SCALE.A3, SCALE.F4, SCALE.E4, SCALE.G4, SCALE.D4, SCALE.A4, SCALE.F4],
    },
    level3: {
      tempoMs: 340,
      bass: [SCALE.D2, SCALE.A2, SCALE.F2, SCALE.D2, SCALE.G2, SCALE.C3, SCALE.A2, SCALE.G2],
      arp: [SCALE.D4, SCALE.F4, SCALE.A4, SCALE.C5, SCALE.A4, SCALE.G4, SCALE.F4, SCALE.E4],
    },
  });

  class GranaryAudio {
    constructor(getSettingsFn) {
      this.getSettings = getSettingsFn;
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;

      this.currentMood = "menu";
      this.ducked = true;
      this.stepIndex = 0;
      this.musicTimer = null;
      this.noiseBuffer = null;
      this.unlocked = false;
    }

    _settings() {
      const s = this.getSettings?.() || {};
      return {
        sfx: s.sfx !== false,
        music: s.music !== false,
      };
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.85;
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.14;
        this.musicGain.connect(this.masterGain);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.85;
        this.sfxGain.connect(this.masterGain);

        // Reusable short white-noise buffer for steam vents, footsteps & door slides
        const len = Math.floor(this.ctx.sampleRate * 0.45);
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i += 1) {
          data[i] = Math.random() * 2 - 1;
        }
      }

      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }

      this.unlocked = true;
      this.syncMusicState();
      return this.ctx;
    }

    setMood(mood, ducked = false) {
      const changed = mood !== this.currentMood;
      this.currentMood = MUSIC_TRACKS[mood] ? mood : "menu";
      this.ducked = ducked;
      this._updateMusicGain();
      if (changed && this.unlocked) {
        this._restartSequencer();
      }
    }

    syncMusicState() {
      this._updateMusicGain();
      if (this._settings().music && this.unlocked) {
        if (!this.musicTimer) this._restartSequencer();
      } else {
        this._stopSequencer();
      }
    }

    _updateMusicGain() {
      if (!this.musicGain || !this.ctx) return;
      const target = !this._settings().music ? 0 : this.ducked ? 0.08 : 0.18;
      this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.18);
    }

    _stopSequencer() {
      if (this.musicTimer) {
        window.clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    }

    _restartSequencer() {
      this._stopSequencer();
      if (!this._settings().music || !this.unlocked || !this.ctx) return;

      const track = MUSIC_TRACKS[this.currentMood] || MUSIC_TRACKS.menu;
      const playStep = () => {
        if (!this._settings().music || !this.ctx || this.ctx.state !== "running") return;
        const now = this.ctx.currentTime;
        const idx = this.stepIndex % track.bass.length;
        const bassFreq = track.bass[idx];
        const arpFreq = track.arp[idx];

        if (bassFreq > 0) {
          this._note(this.musicGain, bassFreq, bassFreq, track.tempoMs / 1000 * 0.9, "triangle", 0.34, now);
        }
        if (arpFreq > 0) {
          this._note(this.musicGain, arpFreq, arpFreq * 0.996, track.tempoMs / 1000 * 0.65, "sine", 0.22, now);
        }
        // Subtle distant industrial clock/shaker pulse on offbeats
        if (idx % 2 === 1 && !this.ducked) {
          this._filteredNoise(this.musicGain, 2400, 1.4, 0.04, 0.045, now);
        }

        this.stepIndex += 1;
      };

      playStep();
      this.musicTimer = window.setInterval(playStep, track.tempoMs);
    }

    play(kind, meta = {}) {
      if (!this._settings().sfx) return;
      const ctx = this.unlock();
      if (!ctx || !this.sfxGain) return;
      const now = ctx.currentTime;

      switch (kind) {
        case "click":
          this._note(this.sfxGain, 420, 290, 0.055, "triangle", 0.075, now);
          break;
        case "confirm":
          this._note(this.sfxGain, 392, 587, 0.085, "triangle", 0.09, now);
          this._note(this.sfxGain, 587, 784, 0.11, "sine", 0.07, now + 0.045);
          break;
        case "locked":
          this._note(this.sfxGain, 180, 125, 0.11, "sawtooth", 0.06, now);
          break;
        case "step": {
          // Soft boot tap on metal/wood catwalk with subtle pitch variation
          const pitch = 210 + (Math.random() - 0.5) * 45;
          this._filteredNoise(this.sfxGain, 680 + Math.random() * 180, 1.2, 0.035, 0.055, now);
          this._note(this.sfxGain, pitch, 110, 0.035, "triangle", 0.03, now);
          break;
        }
        case "jump":
          this._note(this.sfxGain, 195, 420, 0.095, "triangle", 0.075, now);
          break;
        case "land":
          this._filteredNoise(this.sfxGain, 360, 0.9, 0.065, 0.08, now);
          this._note(this.sfxGain, 145, 72, 0.07, "sine", 0.07, now);
          break;
        case "vent":
          this._filteredNoise(this.sfxGain, 1650, 0.85, 0.18, 0.09, now);
          break;
        case "pulse":
          this._note(this.sfxGain, 330, 680, 0.14, "sine", 0.085, now);
          this._note(this.sfxGain, 520, 880, 0.1, "triangle", 0.055, now + 0.03);
          break;
        case "bounce": {
          // Ascending harmonic ping scaled by rebound count (1x -> 2x -> 3x+)
          const tier = Math.min(4, Math.max(1, meta.bounces || 1));
          const base = 540 + tier * 135;
          this._note(this.sfxGain, base, base * 1.18, 0.08, "sine", 0.08, now);
          this._note(this.sfxGain, base * 1.5, base * 1.5, 0.06, "triangle", 0.035, now);
          break;
        }
        case "arrive":
          this._note(this.sfxGain, 587, 880, 0.12, "triangle", 0.08, now);
          this._note(this.sfxGain, 880, 1174, 0.14, "sine", 0.06, now + 0.05);
          break;
        case "reject":
          this._note(this.sfxGain, 175, 112, 0.17, "sawtooth", 0.075, now);
          break;
        case "arrayFull":
          this._note(this.sfxGain, 523.25, 523.25, 0.1, "triangle", 0.09, now);
          this._note(this.sfxGain, 659.25, 659.25, 0.12, "triangle", 0.09, now + 0.06);
          this._note(this.sfxGain, 1046.5, 1046.5, 0.24, "sine", 0.095, now + 0.12);
          break;
        case "sealPop":
          this._filteredNoise(this.sfxGain, 1200, 1.1, 0.11, 0.07, now);
          this._note(this.sfxGain, 392, 659.25, 0.15, "triangle", 0.09, now + 0.03);
          break;
        case "doorOpen":
          // Heavy pneumatic rumble + triumphant brass fanfare
          this._filteredNoise(this.sfxGain, 460, 0.7, 0.38, 0.1, now);
          this._note(this.sfxGain, 293.66, 440, 0.16, "triangle", 0.09, now + 0.05);
          this._note(this.sfxGain, 440, 587.33, 0.18, "triangle", 0.09, now + 0.18);
          this._note(this.sfxGain, 587.33, 880, 0.34, "sine", 0.1, now + 0.32);
          break;
        case "hopperClank":
          this._filteredNoise(this.sfxGain, 820, 2.2, 0.045, 0.025, now);
          break;
        case "hazardHit":
          this._filteredNoise(this.sfxGain, 520, 0.8, 0.18, 0.12, now);
          this._note(this.sfxGain, 165, 68, 0.22, "sawtooth", 0.1, now);
          break;
        case "unlock":
          this._note(this.sfxGain, 440, 440, 0.12, "triangle", 0.09, now);
          this._note(this.sfxGain, 554.37, 554.37, 0.14, "triangle", 0.09, now + 0.09);
          this._note(this.sfxGain, 659.25, 659.25, 0.16, "triangle", 0.09, now + 0.18);
          this._note(this.sfxGain, 880, 880, 0.34, "sine", 0.1, now + 0.28);
          break;
        case "fail":
          this._note(this.sfxGain, 240, 110, 0.3, "sawtooth", 0.075, now);
          break;
        default:
          break;
      }
    }

    _note(dest, f0, f1, dur, type, vol, start) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, f0), start);
      if (f1 !== f0) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), start + dur);
      }
      gain.gain.setValueAtTime(vol, start);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
      osc.connect(gain).connect(dest);
      osc.start(start);
      osc.stop(start + dur + 0.015);
    }

    _filteredNoise(dest, freq, q, dur, vol, start) {
      if (!this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(freq, start);
      filter.Q.setValueAtTime(q, start);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, start);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
      src.connect(filter).connect(gain).connect(dest);
      src.start(start);
      src.stop(start + dur + 0.015);
    }
  }

  window.GranaryAudio = GranaryAudio;
})();

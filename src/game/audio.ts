import { ElementType } from './types';

export interface FighterSoundProfile {
  fighterId: string;
  castTag: string;
  impactTag: string;
}

/**
 * Explicit unique sound-signature registry for all 12 fighters so every
 * Hadouken, Special, and Ultimate has its own unmistakable foley cast & impact.
 */
export const FIGHTER_SOUND_PROFILES: Record<string, FighterSoundProfile> = {
  zahra: { fighterId: 'zahra', castTag: 'phoenix_solar_wing_whoosh', impactTag: 'phoenix_flame_rebirth_boom' },
  riyad: { fighterId: 'riyad', castTag: 'psychic_mind_hum', impactTag: 'telekinesis_gravity_lift' },
  mehdi: { fighterId: 'mehdi', castTag: 'waterfall_torrent', impactTag: 'hydro_splash_droplets' },
  simo: { fighterId: 'simo', castTag: 'ink_brush_swish', impactTag: 'ink_splat_slash' },
  malak: { fighterId: 'malak', castTag: 'elevator_ding_wail', impactTag: 'ghost_phase_chill' },
  jaouhara: { fighterId: 'jaouhara', castTag: 'black_silk_whip_crack', impactTag: 'silk_snare_twang' },
  zakaria: { fighterId: 'zakaria', castTag: 'tesla_plasma_charge', impactTag: 'electric_zap_sputter' },
  hamada: { fighterId: 'hamada', castTag: 'iron_cap_boomerang_spin', impactTag: 'iron_cap_metallic_clang' },
  badr: { fighterId: 'badr', castTag: 'volcanic_rock_rip', impactTag: 'seismic_boulder_crush' },
  zineb: { fighterId: 'zineb', castTag: 'golden_healing_harp', impactTag: 'radiant_dazzle_chime' },
  drzack: { fighterId: 'drzack', castTag: 'holo_data_scan', impactTag: 'tactical_target_lock' },
  rania: { fighterId: 'rania', castTag: 'fireball_ignite_whoosh', impactTag: 'fireball_explosion_crackle' },
};

class FightingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private shaperCurve: Float32Array<ArrayBuffer> | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private crackleNoiseBuf: AudioBuffer | null = null;
  private muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    // Avoid blocking headless browsers without an audio sink
    if (typeof navigator !== 'undefined' && navigator.webdriver) return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        // Master punch compressor so layered foley hits hard without harsh clipping
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.002;
        comp.release.value = 0.14;

        const gain = this.ctx.createGain();
        gain.gain.value = 0.92;
        gain.connect(comp);
        comp.connect(this.ctx.destination);
        this.masterGain = gain;

        this.buildNoiseBuffers(this.ctx);
        this.buildSoftClipCurve();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx.state === 'running' ? this.ctx : null;
    } catch {
      return null;
    }
  }

  private get out(): AudioNode {
    return this.masterGain ?? this.ctx!.destination;
  }

  private buildNoiseBuffers(ctx: AudioContext) {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.2);
    const white = ctx.createBuffer(1, len, sr);
    const wData = white.getChannelData(0);
    for (let i = 0; i < len; i++) {
      wData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuf = white;

    // Crunchy/granular crackle buffer (ideal for crispy taco bites, shattering ice, gravel & sparks!)
    const crackle = ctx.createBuffer(1, len, sr);
    const cData = crackle.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const r = Math.random();
      if (r < 0.14) {
        cData[i] = (Math.random() * 2 - 1) * 1.0;
      } else if (r < 0.34) {
        cData[i] = (Math.random() * 2 - 1) * 0.45;
      } else {
        cData[i] = (Math.random() * 2 - 1) * 0.07;
      }
    }
    this.crackleNoiseBuf = crackle;
  }

  private buildSoftClipCurve() {
    const n = 256;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * 2.6);
    }
    this.shaperCurve = curve;
  }

  private makeDrive(ctx: AudioContext): WaveShaperNode {
    const shaper = ctx.createWaveShaper();
    if (this.shaperCurve) shaper.curve = this.shaperCurve;
    shaper.oversample = '2x';
    return shaper;
  }

  private spawnNoiseBurst(
    ctx: AudioContext,
    opts: {
      start: number;
      dur: number;
      gain: number;
      filterType: BiquadFilterType;
      freqStart: number;
      freqEnd?: number;
      q?: number;
      crackle?: boolean;
      attack?: number;
      drive?: boolean;
    }
  ) {
    const buf = opts.crackle ? this.crackleNoiseBuf : this.whiteNoiseBuf;
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Randomize buffer offset so consecutive hits never sound robotic or identical
    const maxOffset = Math.max(0.01, buf.duration - opts.dur - 0.02);
    const offset = Math.random() * maxOffset;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.Q.value = opts.q ?? 1.2;
    filter.frequency.setValueAtTime(opts.freqStart, opts.start);
    if (opts.freqEnd && opts.freqEnd !== opts.freqStart) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(25, opts.freqEnd),
        opts.start + opts.dur
      );
    }

    const g = ctx.createGain();
    const atk = opts.attack ?? 0.003;
    g.gain.setValueAtTime(0.0001, opts.start);
    g.gain.linearRampToValueAtTime(opts.gain, opts.start + atk);
    g.gain.exponentialRampToValueAtTime(0.0008, opts.start + opts.dur);

    src.connect(filter);
    if (opts.drive) {
      const d = this.makeDrive(ctx);
      filter.connect(d);
      d.connect(g);
    } else {
      filter.connect(g);
    }
    g.connect(this.out);
    src.start(opts.start, offset, opts.dur + 0.02);
    src.stop(opts.start + opts.dur + 0.03);
  }

  private spawnTone(
    ctx: AudioContext,
    opts: {
      type: OscillatorType;
      start: number;
      dur: number;
      freqStart: number;
      freqEnd?: number;
      gain: number;
      attack?: number;
      drive?: boolean;
      detune?: number;
    }
  ) {
    const osc = ctx.createOscillator();
    osc.type = opts.type;
    if (opts.detune) osc.detune.value = opts.detune;
    osc.frequency.setValueAtTime(opts.freqStart, opts.start);
    if (opts.freqEnd && opts.freqEnd !== opts.freqStart) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(18, opts.freqEnd),
        opts.start + opts.dur
      );
    }

    const g = ctx.createGain();
    const atk = opts.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, opts.start);
    g.gain.linearRampToValueAtTime(opts.gain, opts.start + atk);
    g.gain.exponentialRampToValueAtTime(0.0008, opts.start + opts.dur);

    if (opts.drive) {
      const d = this.makeDrive(ctx);
      osc.connect(d);
      d.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(this.out);
    osc.start(opts.start);
    osc.stop(opts.start + opts.dur + 0.02);
  }

  public setMuted(val: boolean) {
    this.muted = val;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  /**
   * Realistic air-slice martial arts whoosh when swinging a punch or roundhouse kick.
   */
  public playSwing(weight: 'light' | 'heavy') {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = 0.92 + Math.random() * 0.16;

    if (weight === 'light') {
      // Crisp fast fist air-cut
      this.spawnNoiseBurst(ctx, {
        start: now,
        dur: 0.095,
        gain: 0.14,
        filterType: 'bandpass',
        freqStart: 420 * v,
        freqEnd: 1550 * v,
        q: 2.2,
        attack: 0.018,
      });
    } else {
      // Deep heavy roundhouse leg sweep through air
      this.spawnNoiseBurst(ctx, {
        start: now,
        dur: 0.155,
        gain: 0.21,
        filterType: 'bandpass',
        freqStart: 240 * v,
        freqEnd: 1120 * v,
        q: 1.7,
        attack: 0.032,
      });
      this.spawnNoiseBurst(ctx, {
        start: now + 0.04,
        dur: 0.11,
        gain: 0.12,
        filterType: 'lowpass',
        freqStart: 540 * v,
        freqEnd: 170,
        attack: 0.015,
      });
    }
  }

  /**
   * Realistic layered martial-arts impact foley:
   * organic skin/leather slap transient + saturated chest sub-thud + bone/pad snap.
   */
  public playHit(weight: 'light' | 'heavy' | 'super' | 'block') {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const v = 0.92 + Math.random() * 0.16;

    if (weight === 'block') {
      // Authentic muffled forearm-pad / leather-glove guard thump
      this.spawnTone(ctx, {
        type: 'triangle',
        start: now,
        dur: 0.085,
        freqStart: 250 * v,
        freqEnd: 92 * v,
        gain: 0.28,
        attack: 0.002,
      });
      this.spawnNoiseBurst(ctx, {
        start: now,
        dur: 0.055,
        gain: 0.24,
        filterType: 'bandpass',
        freqStart: 720 * v,
        freqEnd: 340,
        q: 1.8,
        attack: 0.002,
      });
      return;
    }

    if (weight === 'light') {
      // Crisp realistic martial-arts jab/slap: skin smack + tight torso thud
      this.spawnNoiseBurst(ctx, {
        start: now,
        dur: 0.052,
        gain: 0.34,
        filterType: 'bandpass',
        freqStart: 1750 * v,
        freqEnd: 780,
        q: 1.1,
        attack: 0.0015,
        drive: true,
      });
      this.spawnNoiseBurst(ctx, {
        start: now,
        dur: 0.022,
        gain: 0.22,
        filterType: 'highpass',
        freqStart: 3100 * v,
        attack: 0.001,
      });
      this.spawnTone(ctx, {
        type: 'sine',
        start: now,
        dur: 0.075,
        freqStart: 185 * v,
        freqEnd: 54 * v,
        gain: 0.36,
        attack: 0.002,
        drive: true,
      });
      return;
    }

    if (weight === 'heavy') {
      // Heavy realistic kick / haymaker: deep heavy-bag body punch + loud leather crack + echo
      this.spawnTone(ctx, {
        type: 'sine',
        start: now,
        dur: 0.155,
        freqStart: 158 * v,
        freqEnd: 36 * v,
        gain: 0.56,
        attack: 0.002,
        drive: true,
      });
      this.spawnTone(ctx, {
        type: 'triangle',
        start: now,
        dur: 0.09,
        freqStart: 320 * v,
        freqEnd: 88,
        gain: 0.28,
        attack: 0.0015,
        drive: true,
      });
      // Organic skin/meat slap transient
      this.spawnNoiseBurst(ctx, {
        start: now,
        dur: 0.088,
        gain: 0.46,
        filterType: 'bandpass',
        freqStart: 1320 * v,
        freqEnd: 460,
        q: 0.9,
        attack: 0.0015,
        drive: true,
      });
      // Crisp high bone/glove crack
      this.spawnNoiseBurst(ctx, {
        start: now + 0.004,
        dur: 0.036,
        gain: 0.32,
        filterType: 'highpass',
        freqStart: 2700 * v,
        crackle: true,
        attack: 0.001,
      });
      // Subtle arena slapback reflection
      this.spawnNoiseBurst(ctx, {
        start: now + 0.048,
        dur: 0.07,
        gain: 0.11,
        filterType: 'bandpass',
        freqStart: 950,
        freqEnd: 380,
      });
      return;
    }

    // SUPER / ULTIMATE cinematic finisher impact!
    this.spawnTone(ctx, {
      type: 'sine',
      start: now,
      dur: 0.34,
      freqStart: 135,
      freqEnd: 25,
      gain: 0.68,
      attack: 0.002,
      drive: true,
    });
    this.spawnTone(ctx, {
      type: 'sawtooth',
      start: now,
      dur: 0.18,
      freqStart: 240,
      freqEnd: 48,
      gain: 0.26,
      attack: 0.002,
      drive: true,
    });
    this.spawnNoiseBurst(ctx, {
      start: now,
      dur: 0.18,
      gain: 0.52,
      filterType: 'bandpass',
      freqStart: 1600,
      freqEnd: 320,
      q: 0.75,
      attack: 0.0015,
      drive: true,
    });
    this.spawnNoiseBurst(ctx, {
      start: now + 0.006,
      dur: 0.09,
      gain: 0.34,
      filterType: 'highpass',
      freqStart: 2800,
      crackle: true,
      attack: 0.001,
    });
  }

  /**
   * Bespoke signature CAST / LAUNCH foley sound for each of the 12 fighters!
   */
  public playPower(element: ElementType, isSuper = false, fighterId?: string) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const id = fighterId ?? this.elementToDefaultFighter(element);
    const boost = isSuper ? 1.28 : 1.0;

    switch (id) {
      case 'rania': {
        // Roaring fireball ignition whoosh + hot ember crackle (small Hadouken / giant Ultimate)!
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: isSuper ? 0.56 : 0.26,
          gain: (isSuper ? 0.36 : 0.26) * boost,
          filterType: 'bandpass',
          freqStart: isSuper ? 260 : 480,
          freqEnd: isSuper ? 2100 : 1850,
          q: 1.4,
          attack: 0.015,
          drive: true,
        });
        this.spawnNoiseBurst(ctx, {
          start: now + 0.02,
          dur: isSuper ? 0.42 : 0.2,
          gain: 0.22 * boost,
          filterType: 'highpass',
          freqStart: 2600,
          freqEnd: 4200,
          crackle: true,
          attack: 0.008,
        });
        this.spawnTone(ctx, {
          type: 'sawtooth',
          start: now,
          dur: isSuper ? 0.32 : 0.16,
          freqStart: isSuper ? 140 : 210,
          freqEnd: isSuper ? 420 : 540,
          gain: 0.16 * boost,
        });
        break;
      }

      case 'zahra': {
        // Soaring Golden Phoenix bird cry + blazing solar flame whoosh!
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: isSuper ? 0.48 : 0.28,
          gain: 0.28 * boost,
          filterType: 'bandpass',
          freqStart: 420,
          freqEnd: 2200,
          q: 1.6,
          attack: 0.025,
          drive: true,
        });
        this.spawnTone(ctx, {
          type: 'triangle',
          start: now,
          dur: 0.26,
          freqStart: 880,
          freqEnd: 1760,
          gain: 0.16 * boost,
          attack: 0.015,
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now + 0.04,
          dur: 0.24,
          freqStart: 1318.5,
          freqEnd: 1975.5,
          gain: 0.13 * boost,
        });
        break;
      }

      case 'mehdi': {
        // Pressurized Ouzoud waterfall rush + bubbling droplets
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: isSuper ? 0.46 : 0.28,
          gain: 0.32 * boost,
          filterType: 'bandpass',
          freqStart: 280,
          freqEnd: 1350,
          q: 1.1,
          attack: 0.025,
        });
        [360, 480, 640].forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now + idx * 0.045,
            dur: 0.075,
            freqStart: f,
            freqEnd: f * 2.1,
            gain: 0.12 * boost,
          });
        });
        break;
      }

      case 'simo': {
        // Calligraphy ink brush swish + shadowy blade resonance
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.18,
          gain: 0.3 * boost,
          filterType: 'bandpass',
          freqStart: 1600,
          freqEnd: 3800,
          q: 2.0,
          attack: 0.015,
        });
        this.spawnTone(ctx, {
          type: 'sawtooth',
          start: now,
          dur: 0.2,
          freqStart: 220,
          freqEnd: 92,
          gain: 0.16 * boost,
          drive: true,
        });
        break;
      }

      case 'malak': {
        // Iconic Floor-13 Haunted Elevator "DING!" bell + spectral ghost wail!
        [1046.5, 2093, 3136].forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now,
            dur: isSuper ? 0.55 : 0.38,
            freqStart: f,
            gain: (idx === 0 ? 0.2 : idx === 1 ? 0.11 : 0.05) * boost,
            attack: 0.002,
          });
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now + 0.06,
          dur: 0.34,
          freqStart: 620,
          freqEnd: 340,
          gain: 0.14 * boost,
          detune: 14,
        });
        break;
      }

      case 'jaouhara': {
        // Razor Black Silk WHIP CRACK! (fast air sweep + sudden whip-tip snap)
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.085,
          gain: 0.2 * boost,
          filterType: 'bandpass',
          freqStart: 650,
          freqEnd: 3400,
          q: 2.4,
          attack: 0.02,
        });
        this.spawnNoiseBurst(ctx, {
          start: now + 0.075,
          dur: 0.045,
          gain: 0.44 * boost,
          filterType: 'highpass',
          freqStart: 2400,
          crackle: true,
          attack: 0.001,
          drive: true,
        });
        this.spawnTone(ctx, {
          type: 'triangle',
          start: now + 0.072,
          dur: 0.06,
          freqStart: 1200,
          freqEnd: 240,
          gain: 0.22 * boost,
        });
        break;
      }

      case 'zakaria': {
        // High-voltage Tesla coil plasma charge + crackling arc sparks
        this.spawnTone(ctx, {
          type: 'sawtooth',
          start: now,
          dur: isSuper ? 0.4 : 0.24,
          freqStart: 115,
          freqEnd: 260,
          gain: 0.18 * boost,
          drive: true,
        });
        for (let k = 0; k < 4; k++) {
          this.spawnNoiseBurst(ctx, {
            start: now + k * 0.045,
            dur: 0.032,
            gain: 0.26 * boost,
            filterType: 'highpass',
            freqStart: 3200 + k * 450,
            crackle: true,
            attack: 0.001,
          });
        }
        break;
      }

      case 'hamada': {
        // Spinning Iron Cap Boomerang WHOOSH-WHOOSH-WHOOSH rotor chops + steel whistle!
        const chops = isSuper ? 5 : 3;
        for (let k = 0; k < chops; k++) {
          this.spawnNoiseBurst(ctx, {
            start: now + k * 0.062,
            dur: 0.058,
            gain: 0.24 * boost,
            filterType: 'bandpass',
            freqStart: 420 + k * 60,
            freqEnd: 1380,
            q: 2.6,
            attack: 0.008,
          });
        }
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.22,
          freqStart: 780,
          freqEnd: 1280,
          gain: 0.1 * boost,
        });
        break;
      }

      case 'badr': {
        // Volcanic rock rip + super-strength deep seismic roar + crumbling gravel
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: isSuper ? 0.44 : 0.26,
          freqStart: 95,
          freqEnd: 34,
          gain: 0.48 * boost,
          drive: true,
        });
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: isSuper ? 0.36 : 0.22,
          gain: 0.32 * boost,
          filterType: 'lowpass',
          freqStart: 1100,
          freqEnd: 280,
          crackle: true,
          attack: 0.01,
          drive: true,
        });
        break;
      }

      case 'zineb': {
        // Radiant golden pharmacist healing harp arpeggio!
        const notes = isSuper ? [523.25, 659.25, 783.99, 987.77, 1318.5] : [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now + idx * 0.042,
            dur: 0.34,
            freqStart: f,
            gain: 0.15 * boost,
            attack: 0.006,
          });
          this.spawnTone(ctx, {
            type: 'triangle',
            start: now + idx * 0.042,
            dur: 0.24,
            freqStart: f * 2,
            gain: 0.055 * boost,
            attack: 0.006,
          });
        });
        break;
      }

      case 'drzack': {
        // Futuristic holographic globe scan & rapid data telemetry chirps
        const chirps = isSuper ? [880, 1320, 1760, 1175, 2349] : [920, 1380, 1840];
        chirps.forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now + idx * 0.042,
            dur: 0.07,
            freqStart: f,
            freqEnd: f * 1.12,
            gain: 0.14 * boost,
            attack: 0.003,
          });
        });
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.18,
          gain: 0.1 * boost,
          filterType: 'bandpass',
          freqStart: 2200,
          freqEnd: 4600,
          q: 4.0,
        });
        break;
      }

      case 'riyad': {
        // Deep vibrating Telekinesis psychic mind-wave hum + floating pebbles rattle
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: isSuper ? 0.45 : 0.28,
          freqStart: 190,
          freqEnd: 420,
          gain: 0.22 * boost,
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: isSuper ? 0.45 : 0.28,
          freqStart: 197,
          freqEnd: 432,
          gain: 0.2 * boost,
        });
        this.spawnNoiseBurst(ctx, {
          start: now + 0.04,
          dur: 0.22,
          gain: 0.16 * boost,
          filterType: 'bandpass',
          freqStart: 1200,
          freqEnd: 2400,
          crackle: true,
          q: 2.0,
        });
        break;
      }

      default:
        this.playHit(isSuper ? 'super' : 'heavy');
        break;
    }
  }

  /**
   * Bespoke signature SPECIAL IMPACT foley when a fighter's Hadouken, Special, or Ultimate
   * CONNECTS on the opponent! (e.g., Riyad's unmistakable TACO CRUNCH/BITE, Hamada's IRON CLANG,
   * Afafe's ICE FREEZE CRACK, Mehdi's WATER SPLASH, Jaouhara's BLACK SILK SNARE, etc.)
   */
  public playPowerImpact(fighterId: string, element: ElementType, isSuper = false) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const id = fighterId || this.elementToDefaultFighter(element);
    const boost = isSuper ? 1.3 : 1.0;

    switch (id) {
      case 'rania': {
        // Blazing fireball impact boom + sizzling red/yellow spark crackle!
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: isSuper ? 0.55 : 0.26,
          gain: (isSuper ? 0.48 : 0.36) * boost,
          filterType: 'lowpass',
          freqStart: isSuper ? 2200 : 1800,
          freqEnd: 260,
          attack: 0.004,
          drive: true,
        });
        this.spawnNoiseBurst(ctx, {
          start: now + 0.01,
          dur: isSuper ? 0.45 : 0.24,
          gain: 0.28 * boost,
          filterType: 'highpass',
          freqStart: 2200,
          freqEnd: 5200,
          crackle: true,
          attack: 0.004,
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: isSuper ? 0.34 : 0.18,
          freqStart: isSuper ? 140 : 180,
          freqEnd: 46,
          gain: 0.34 * boost,
          attack: 0.002,
        });
        break;
      }

      case 'zahra': {
        // GOLDEN PHOENIX FLAME ERUPTION & REBIRTH CHIME BOOM!
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.22,
          freqStart: 195,
          freqEnd: 46,
          gain: 0.48 * boost,
          drive: true,
        });
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.28,
          gain: 0.44 * boost,
          filterType: 'bandpass',
          freqStart: 1850,
          freqEnd: 380,
          q: 1.1,
          crackle: true,
          attack: 0.002,
          drive: true,
        });
        [987.77, 1318.51, 1975.53].forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now + idx * 0.024,
            dur: 0.28,
            freqStart: f,
            freqEnd: f * 1.03,
            gain: 0.13 * boost,
            attack: 0.002,
          });
        });
        break;
      }

      case 'mehdi': {
        // 💧 MASSIVE WATERFALL SPLASH & BUBBLY DROPLETS!
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.16,
          freqStart: 175,
          freqEnd: 46,
          gain: 0.42 * boost,
          drive: true,
        });
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.3,
          gain: 0.44 * boost,
          filterType: 'bandpass',
          freqStart: 1550,
          freqEnd: 440,
          q: 0.9,
          attack: 0.004,
        });
        // 4 rising water droplet "bloop!" pops
        [390, 520, 680, 840].forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now + 0.03 + idx * 0.042,
            dur: 0.068,
            freqStart: f,
            freqEnd: f * 2.25,
            gain: 0.15 * boost,
          });
        });
        break;
      }

      case 'simo': {
        // 🖋️ WET INK SPLAT & RAZOR SHADOW SLASH!
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.09,
          gain: 0.4 * boost,
          filterType: 'bandpass',
          freqStart: 3200,
          freqEnd: 720,
          q: 2.2,
          attack: 0.001,
          drive: true,
        });
        // Wet ink splat squelch
        this.spawnNoiseBurst(ctx, {
          start: now + 0.02,
          dur: 0.16,
          gain: 0.34 * boost,
          filterType: 'lowpass',
          freqStart: 780,
          freqEnd: 190,
          crackle: true,
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now + 0.02,
          dur: 0.12,
          freqStart: 340,
          freqEnd: 110,
          gain: 0.26 * boost,
        });
        break;
      }

      case 'malak': {
        // 👻 GHOSTLY PHASE-CHILL & FLOOR-13 ECHO SHUDDER!
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.34,
          freqStart: 220,
          freqEnd: 110,
          gain: 0.34 * boost,
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.34,
          freqStart: 229,
          freqEnd: 116,
          gain: 0.28 * boost,
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now + 0.02,
          dur: 0.38,
          freqStart: 1568,
          gain: 0.12 * boost,
        });
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.24,
          gain: 0.22 * boost,
          filterType: 'bandpass',
          freqStart: 1900,
          freqEnd: 850,
          q: 3.2,
        });
        break;
      }

      case 'jaouhara': {
        // 🕸️ BLACK SILK WHIP SNAP + TAUT CORD BIND TWANG!
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.05,
          gain: 0.48 * boost,
          filterType: 'highpass',
          freqStart: 2600,
          crackle: true,
          attack: 0.001,
          drive: true,
        });
        // Tight plucked black silk cord bind twang
        this.spawnTone(ctx, {
          type: 'sawtooth',
          start: now + 0.02,
          dur: 0.22,
          freqStart: 580,
          freqEnd: 240,
          gain: 0.22 * boost,
        });
        this.spawnTone(ctx, {
          type: 'triangle',
          start: now + 0.06,
          dur: 0.16,
          freqStart: 760,
          freqEnd: 410,
          gain: 0.16 * boost,
        });
        break;
      }

      case 'zakaria': {
        // ⚡ HIGH-VOLTAGE ELECTRIC SHOCK ZAP-BZZZT!
        for (let k = 0; k < 5; k++) {
          const t0 = now + k * 0.036;
          this.spawnTone(ctx, {
            type: 'sawtooth',
            start: t0,
            dur: 0.032,
            freqStart: 115 + (k % 2) * 65,
            freqEnd: 65,
            gain: 0.24 * boost,
            drive: true,
          });
          this.spawnNoiseBurst(ctx, {
            start: t0,
            dur: 0.028,
            gain: 0.34 * boost,
            filterType: 'highpass',
            freqStart: 3600,
            crackle: true,
            attack: 0.001,
          });
        }
        break;
      }

      case 'hamada': {
        // 🧢 UNMISTAKABLE IRON CAP METALLIC "CLANG / BONK!" + DIZZY RING!
        // Inharmonic steel helmet / frying-pan partials for authentic iron CLANG!
        const metalPartials = [
          { f: 492, g: 0.34, d: 0.34 },
          { f: 786, g: 0.26, d: 0.28 },
          { f: 1295, g: 0.2, d: 0.22 },
          { f: 2140, g: 0.13, d: 0.16 },
        ];
        metalPartials.forEach((p) => {
          this.spawnTone(ctx, {
            type: 'triangle',
            start: now,
            dur: p.d * boost,
            freqStart: p.f,
            freqEnd: p.f * 0.985,
            gain: p.g * boost,
            attack: 0.001,
            drive: true,
          });
        });
        // Heavy head-bonk thud
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.11,
          freqStart: 220,
          freqEnd: 68,
          gain: 0.44 * boost,
          drive: true,
        });
        // Playful dizzy twirl chime
        this.spawnTone(ctx, {
          type: 'sine',
          start: now + 0.14,
          dur: 0.14,
          freqStart: 1180,
          freqEnd: 1580,
          gain: 0.09,
        });
        break;
      }

      case 'badr': {
        // 🪨 EARTH-SHATTERING BOULDER CRUSH & METEOR BOOM!
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.38,
          freqStart: 132,
          freqEnd: 24,
          gain: 0.68 * boost,
          attack: 0.002,
          drive: true,
        });
        // Shattering concrete & falling rock debris
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.28,
          gain: 0.48 * boost,
          filterType: 'lowpass',
          freqStart: 1850,
          freqEnd: 220,
          crackle: true,
          attack: 0.001,
          drive: true,
        });
        this.spawnNoiseBurst(ctx, {
          start: now + 0.09,
          dur: 0.22,
          gain: 0.28 * boost,
          filterType: 'bandpass',
          freqStart: 1100,
          freqEnd: 380,
          crackle: true,
        });
        break;
      }

      case 'zineb': {
        // ✨ GOLDEN RADIANT DAZZLE & HEALING CHIME FLASH!
        [659.25, 880, 1174.66, 1567.98].forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now + idx * 0.022,
            dur: 0.34,
            freqStart: f,
            freqEnd: f * 1.02,
            gain: 0.16 * boost,
            attack: 0.003,
          });
        });
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.16,
          gain: 0.18 * boost,
          filterType: 'highpass',
          freqStart: 4200,
        });
        break;
      }

      case 'drzack': {
        // 🌐 PRECISION HOLOGRAPHIC TARGET LOCK-ON ("BEEP-BEEP-LOCK!")
        [1320, 1760, 2637].forEach((f, idx) => {
          this.spawnTone(ctx, {
            type: 'sine',
            start: now + idx * 0.045,
            dur: idx === 2 ? 0.18 : 0.04,
            freqStart: f,
            gain: 0.2 * boost,
            attack: 0.002,
          });
        });
        this.spawnTone(ctx, {
          type: 'triangle',
          start: now + 0.09,
          dur: 0.16,
          freqStart: 440,
          freqEnd: 160,
          gain: 0.24 * boost,
        });
        break;
      }

      case 'riyad': {
        // 🔮 TELEKINESIS GRAVITY LIFT "WOOOM" & PSYCHIC CRUSH!
        this.spawnTone(ctx, {
          type: 'sine',
          start: now,
          dur: 0.32,
          freqStart: 95,
          freqEnd: 340,
          gain: 0.36 * boost,
          drive: true,
        });
        this.spawnTone(ctx, {
          type: 'sine',
          start: now + 0.02,
          dur: 0.34,
          freqStart: 102,
          freqEnd: 352,
          gain: 0.3 * boost,
        });
        this.spawnNoiseBurst(ctx, {
          start: now,
          dur: 0.22,
          gain: 0.22 * boost,
          filterType: 'bandpass',
          freqStart: 600,
          freqEnd: 2400,
          q: 3.0,
        });
        break;
      }

      default:
        this.playHit(isSuper ? 'super' : 'heavy');
        break;
    }
  }

  private elementToDefaultFighter(el: ElementType): string {
    const map: Record<ElementType, string> = {
      phoenix: 'zahra',
      fire: 'rania',
      water: 'mehdi',
      ink: 'simo',
      ghost: 'malak',
      silk: 'jaouhara',
      plasma: 'zakaria',
      seismic: 'hamada',
      strength: 'badr',
      healing: 'zineb',
      intel: 'drzack',
      telekinesis: 'riyad',
    };
    return map[el] ?? 'badr';
  }

  public playDash() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.spawnNoiseBurst(ctx, {
      start: now,
      dur: 0.13,
      gain: 0.18,
      filterType: 'bandpass',
      freqStart: 360,
      freqEnd: 1450,
      q: 1.8,
      attack: 0.015,
    });
    this.spawnTone(ctx, {
      type: 'sine',
      start: now,
      dur: 0.1,
      freqStart: 260,
      freqEnd: 110,
      gain: 0.1,
    });
  }

  /**
   * Dramatic mid-air Projectile Power Clash! Metallic ring + energy shockwave boom.
   */
  public playClash() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.spawnTone(ctx, {
      type: 'sine',
      start: now,
      dur: 0.28,
      freqStart: 160,
      freqEnd: 34,
      gain: 0.56,
      attack: 0.0015,
      drive: true,
    });
    [980, 1520, 2240].forEach((freq, idx) => {
      this.spawnTone(ctx, {
        type: 'triangle',
        start: now,
        dur: 0.26 - idx * 0.04,
        freqStart: freq,
        freqEnd: freq * 0.94,
        gain: (0.22 - idx * 0.04),
        attack: 0.001,
        drive: true,
      });
    });
    this.spawnNoiseBurst(ctx, {
      start: now,
      dur: 0.16,
      gain: 0.42,
      filterType: 'highpass',
      freqStart: 2400,
      crackle: true,
      attack: 0.001,
      drive: true,
    });
  }

  public playRoundGong(kind: 'fight' | 'ko' | 'victory') {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === 'ko') {
      // Dramatic low gong + knockout boom
      this.spawnTone(ctx, {
        type: 'sine',
        start: now,
        dur: 0.55,
        freqStart: 130,
        freqEnd: 32,
        gain: 0.55,
        drive: true,
      });
      [196, 146.8, 98].forEach((freq, idx) => {
        this.spawnTone(ctx, {
          type: 'sawtooth',
          start: now + idx * 0.09,
          dur: 0.4,
          freqStart: freq,
          freqEnd: freq * 0.85,
          gain: 0.16,
        });
      });
      return;
    }

    const notes = kind === 'victory' ? [330, 440, 554.37, 659.25] : [261.63, 392.0];
    notes.forEach((freq, idx) => {
      this.spawnTone(ctx, {
        type: 'triangle',
        start: now + idx * 0.08,
        dur: 0.34,
        freqStart: freq,
        gain: 0.2,
      });
    });
  }

  public playParry() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Crisp SF3-inspired metallic parry ring + bright confirmation chime
    [1318.51, 1975.53, 2637.02].forEach((freq, idx) => {
      this.spawnTone(ctx, {
        type: idx === 0 ? 'triangle' : 'sine',
        start: now + idx * 0.014,
        dur: 0.24 - idx * 0.03,
        freqStart: freq,
        freqEnd: freq * 1.04,
        gain: 0.24 - idx * 0.05,
        attack: 0.001,
      });
    });
    this.spawnNoiseBurst(ctx, {
      start: now,
      dur: 0.06,
      gain: 0.26,
      filterType: 'highpass',
      freqStart: 3200,
      crackle: true,
      attack: 0.001,
    });
  }

  public playOrbPickup(kind: 'atay_ex' | 'argan_heal' | 'atlas_fury') {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes =
      kind === 'argan_heal'
        ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'atlas_fury'
          ? [392.0, 523.25, 783.99, 987.77]
          : [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      this.spawnTone(ctx, {
        type: kind === 'atlas_fury' ? 'triangle' : 'sine',
        start: now + idx * 0.038,
        dur: 0.2,
        freqStart: freq,
        gain: 0.16,
        attack: 0.003,
      });
    });
  }

  public playUiClick() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.spawnTone(ctx, {
      type: 'triangle',
      start: now,
      dur: 0.045,
      freqStart: 680,
      freqEnd: 430,
      gain: 0.09,
      attack: 0.002,
    });
  }
}

export const soundEngine = new FightingAudioEngine();

/**
 * Procedural audio: every sound and the music are synthesized with WebAudio,
 * so there are no third-party assets. Three independent buses (music, sfx, ambient).
 */
import { settings, onSettings } from './settings';

type Bus = 'music' | 'sfx' | 'ambient';

class Audio {
  ctx: AudioContext | null = null;
  private buses: Record<Bus, GainNode> | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private musicNodes: { stop(): void } | null = null;
  private ambientNode: { stop(): void } | null = null;
  private intensity = 0;
  private combo = 0;
  private comboT = 0;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp); comp.connect(this.ctx.destination);
    const mk = () => { const g = this.ctx!.createGain(); g.connect(this.master!); return g; };
    this.buses = { music: mk(), sfx: mk(), ambient: mk() };
    this.applyVolumes();
    onSettings(() => this.applyVolumes());
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  applyVolumes() {
    if (!this.buses) return;
    this.buses.music.gain.value = settings.music * 0.55;
    this.buses.sfx.gain.value = settings.sfx;
    this.buses.ambient.gain.value = settings.ambient * 0.7;
  }

  private tone(freq: number, dur: number, opts: { type?: OscillatorType; vol?: number; to?: number; bus?: Bus; delay?: number; attack?: number } = {}) {
    const ctx = this.ctx; if (!ctx || !this.buses) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t + dur);
    const v = opts.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + (opts.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.buses[opts.bus ?? 'sfx']);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private noise(dur: number, opts: { vol?: number; freq?: number; q?: number; type?: BiquadFilterType; bus?: Bus; delay?: number; to?: number } = {}) {
    const ctx = this.ctx; if (!ctx || !this.buses || !this.noiseBuf) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = opts.type ?? 'lowpass'; f.frequency.setValueAtTime(opts.freq ?? 800, t); f.Q.value = opts.q ?? 1;
    if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(opts.vol ?? 0.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.buses[opts.bus ?? 'sfx']);
    s.start(t); s.stop(t + dur + 0.05);
  }

  play(name: string, x = 1) {
    if (!this.ctx) return;
    const n = performance.now() / 1000;
    switch (name) {
      case 'gift': {
        if (n - this.comboT < 1.2) this.combo = Math.min(this.combo + 1, 14); else this.combo = 0;
        this.comboT = n;
        const f = 520 * Math.pow(2, this.combo / 12);
        this.tone(f, 0.12, { type: 'square', vol: 0.06 }); this.tone(f * 1.5, 0.18, { type: 'sine', vol: 0.08, delay: 0.04 });
        break;
      }
      case 'gold': this.tone(1320, 0.4, { type: 'sine', vol: 0.09 }); this.tone(1980, 0.5, { type: 'sine', vol: 0.05, delay: 0.05 }); this.tone(2640, 0.3, { type: 'triangle', vol: 0.03, delay: 0.1 }); break;
      case 'jump': this.tone(220, 0.12, { type: 'triangle', to: 440, vol: 0.06 }); break;
      case 'airjump': this.tone(330, 0.14, { type: 'triangle', to: 880, vol: 0.06 }); break;
      case 'land': this.noise(0.08, { vol: 0.12 * x, freq: 400 }); break;
      case 'pad': this.tone(180, 0.35, { type: 'sawtooth', to: 900, vol: 0.06 }); break;
      case 'ability': this.noise(0.25, { vol: 0.12, freq: 1200, to: 300, type: 'bandpass', q: 2 }); break;
      case 'beaconOpen': [262, 330, 392, 523].forEach((f, i) => this.tone(f, 2.4, { type: 'sine', vol: 0.07, delay: i * 0.12, attack: 0.3 })); this.noise(2, { vol: 0.06, freq: 200, to: 2000, bus: 'ambient' }); break;
      case 'collapse': this.noise(3, { vol: 0.25, freq: 120, to: 60, bus: 'ambient' }); this.tone(55, 2.5, { type: 'sawtooth', vol: 0.08, to: 40 }); break;
      case 'crumble': this.noise(0.6, { vol: 0.08 * x, freq: 300, to: 80 }); break;
      case 'death': this.tone(440, 0.8, { type: 'sawtooth', to: 55, vol: 0.12 }); this.noise(0.5, { vol: 0.15, freq: 900, to: 100 }); break;
      case 'shield': this.tone(880, 0.3, { type: 'triangle', to: 440, vol: 0.1 }); break;
      case 'altar': [392, 494, 587].forEach((f, i) => this.tone(f, 0.9, { type: 'triangle', vol: 0.06, delay: i * 0.08 })); break;
      case 'buy': this.tone(660, 0.12, { type: 'square', vol: 0.05 }); this.tone(990, 0.2, { type: 'square', vol: 0.05, delay: 0.08 }); break;
      case 'click': this.tone(900, 0.04, { type: 'square', vol: 0.03 }); break;
      case 'vote': this.tone(600, 0.08, { type: 'triangle', vol: 0.06 }); break;
      case 'ring': [740, 1110, 1480].forEach((f) => this.tone(f, 1.6, { type: 'sine', vol: 0.08 })); this.tone(370, 1.2, { type: 'triangle', vol: 0.05 }); break;
      case 'babyAim': this.tone(200, 1.0, { type: 'sawtooth', to: 400, vol: 0.03 * x }); break;
      case 'babyScream': this.tone(900, 0.7, { type: 'sawtooth', to: 1600, vol: 0.06 * x }); this.noise(0.6, { vol: 0.05 * x, freq: 2400, type: 'bandpass', q: 4 }); break;
      case 'icbmLock': for (let i = 0; i < 6; i++) this.tone(1400, 0.06, { type: 'square', vol: 0.05, delay: i * 0.4 - i * i * 0.02 }); break;
      case 'icbmFall': this.tone(300, 1.5, { type: 'sawtooth', to: 1600, vol: 0.05 }); break;
      case 'explosion': this.noise(1.2, { vol: 0.4 * x, freq: 1400, to: 60 }); this.tone(70, 0.8, { type: 'sine', vol: 0.25 * x, to: 30 }); break;
      case 'shockwave': this.tone(90, 0.5, { type: 'sine', vol: 0.2 * x, to: 40 }); this.noise(0.4, { vol: 0.12 * x, freq: 500, to: 100 }); break;
      case 'operator': this.tone(1568, 0.5, { type: 'sine', vol: 0.12 }); this.tone(2093, 0.5, { type: 'sine', vol: 0.06, delay: 0.02 }); break;
      case 'kolona': this.tone(330, 0.15, { type: 'square', vol: 0.06 }); break;
      case 'kolonaShow': this.tone(196, 0.8, { type: 'sawtooth', vol: 0.06, to: 392 }); break;
      case 'teleCue': this.tone(1200, 0.5, { type: 'square', to: 80, vol: 0.06 }); this.noise(0.4, { vol: 0.06, freq: 3000, type: 'highpass' }); break;
      case 'teleport': this.noise(0.15, { vol: 0.15 * x, freq: 4000, type: 'highpass' }); break;
      case 'gear': for (let i = 0; i < 4; i++) this.tone(2400, 0.03, { type: 'square', vol: 0.05 * x, delay: i * 0.12 }); break;
      case 'guardianFire': for (let i = 0; i < 5; i++) this.noise(0.08, { vol: 0.08 * x, freq: 2000, delay: i * 0.03 }); break;
      case 'scrapHorn': this.tone(220, 1.8, { type: 'sawtooth', vol: 0.12 }); this.tone(277, 1.8, { type: 'sawtooth', vol: 0.1 }); break;
      case 'laser': this.tone(1800, 0.35, { type: 'sawtooth', to: 300, vol: 0.07 * x }); break;
      case 'swords': this.tone(500, 0.9, { type: 'triangle', to: 1500, vol: 0.05 * x }); break;
      case 'sigil': this.tone(440, 1.8, { type: 'sine', to: 880, vol: 0.06 }); break;
      case 'implosion': this.tone(120, 1.0, { type: 'sine', to: 30, vol: 0.2 * x }); break;
      case 'rain': this.noise(3, { vol: 0.2, freq: 3000, type: 'highpass', bus: 'ambient' }); break;
      case 'fleshed': this.noise(0.4, { vol: 0.1, freq: 300, type: 'bandpass', q: 6 }); break;
      case 'instrument': this.tone(784, 0.3, { type: 'triangle', vol: 0.08 }); break;
      case 'cadenceRage': this.tone(110, 1.6, { type: 'sawtooth', vol: 0.15, to: 220 }); break;
      default: break;
    }
  }

  /** Generative music: a drone + arpeggio whose density follows `intensity` (0..1). */
  startMusic(theme: number) {
    if (!this.ctx || !this.buses) return;
    this.stopMusic();
    const ctx = this.ctx; const bus = this.buses.music;
    const roots = [55, 58.27, 49, 61.74, 51.91, 46.25, 55, 65.41];
    const root = roots[theme % roots.length]!;
    const scale = theme % 2 ? [0, 3, 5, 7, 10, 12, 15] : [0, 2, 3, 7, 8, 12, 14];
    const drone = ctx.createOscillator(); drone.type = 'sawtooth'; drone.frequency.value = root;
    const drone2 = ctx.createOscillator(); drone2.type = 'sawtooth'; drone2.frequency.value = root * 1.498;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
    const dg = ctx.createGain(); dg.gain.value = 0.08;
    drone.connect(lp); drone2.connect(lp); lp.connect(dg); dg.connect(bus);
    drone.start(); drone2.start();
    let step = 0;
    const timer = window.setInterval(() => {
      const k = this.intensity;
      lp.frequency.setTargetAtTime(260 + 900 * k, ctx.currentTime, 0.5);
      if (Math.random() < 0.35 + 0.55 * k) {
        const deg = scale[(step * (k > 0.5 ? 3 : 2) + (step >> 2)) % scale.length]!;
        const f = root * 4 * Math.pow(2, deg / 12);
        this.tone(f, 0.35 + 0.3 * (1 - k), { type: k > 0.6 ? 'square' : 'triangle', vol: 0.035 + 0.02 * k, bus: 'music' });
      }
      if (k > 0.5 && step % 4 === 0) this.tone(root * 2, 0.15, { type: 'sine', vol: 0.12, to: root, bus: 'music' });
      step++;
    }, 200);
    this.musicNodes = { stop: () => { clearInterval(timer); try { drone.stop(); drone2.stop(); } catch { /* */ } dg.disconnect(); } };
  }
  stopMusic() { this.musicNodes?.stop(); this.musicNodes = null; }
  setIntensity(k: number) { this.intensity = k; }

  startAmbient() {
    if (!this.ctx || !this.buses || !this.noiseBuf || this.ambientNode) return;
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0.08;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 250;
    lfo.connect(lg); lg.connect(f.frequency);
    s.connect(f); f.connect(g); g.connect(this.buses.ambient);
    s.start(); lfo.start();
    this.ambientNode = { stop: () => { s.stop(); lfo.stop(); } };
  }
}

export const audio = new Audio();

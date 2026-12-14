// Sandshift 3D — all sound is synthesised with WebAudio. No audio files, so the game
// still works with no network and no extra assets.

export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.ready = false;
    this._engineGain = null;
    this._engineFilter = null;
    this._hydGain = null;
    this._noise = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.ready = true;

    const master = ctx.createGain();
    master.gain.value = this.enabled ? 0.6 : 0;
    master.connect(ctx.destination);
    this.master = master;

    // noise source shared by every granular sound
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noise = buf;

    // diesel engine: two detuned oscillators through a lowpass
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 300;
    const eg = ctx.createGain();
    eg.gain.value = 0;
    lp.connect(eg);
    eg.connect(master);
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 54;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 81;
    o1.connect(lp);
    o2.connect(lp);
    o1.start();
    o2.start();
    this._engineGain = eg;
    this._engineFilter = lp;
    this._osc = [o1, o2];

    // hydraulic whine for arm and bucket movement
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 780;
    hp.Q.value = 1.4;
    const hg = ctx.createGain();
    hg.gain.value = 0;
    const ho = ctx.createOscillator();
    ho.type = 'sawtooth';
    ho.frequency.value = 196;
    ho.connect(hp);
    hp.connect(hg);
    hg.connect(master);
    ho.start();
    this._hydGain = hg;

    // wind bed so silence never feels broken
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const wf = ctx.createBiquadFilter();
    wf.type = 'lowpass';
    wf.frequency.value = 420;
    const wg = ctx.createGain();
    wg.gain.value = 0.03;
    src.connect(wf);
    wf.connect(wg);
    wg.connect(master);
    src.start();
    this._wind = wg;
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.6 : 0, this.ctx.currentTime, 0.06);
    return on;
  }

  // amount 0..1 of engine load
  setEngine(amount, kind = 'exc') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = kind === 'truck' ? 0.7 : kind === 'loader' ? 0.86 : 1;
    this._engineGain.gain.setTargetAtTime(this.enabled ? 0.035 + amount * 0.055 : 0, t, 0.12);
    this._engineFilter.frequency.setTargetAtTime(240 + amount * 430, t, 0.15);
    this._osc[0].frequency.setTargetAtTime(54 * base + amount * 12, t, 0.2);
    this._osc[1].frequency.setTargetAtTime(81 * base + amount * 18, t, 0.2);
  }

  hyd(amount) {
    if (!this.ctx || !this.enabled) return;
    this._hydGain.gain.setTargetAtTime(Math.min(0.03, amount * 0.03), this.ctx.currentTime, 0.07);
  }

  // granular bite / pour, coloured by material
  crunch(matKey = 'sand', amount = 1) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const cfg =
      matKey === 'clay'
        ? { freq: 620, q: 1.1, len: 0.3, gain: 0.06, rate: 0.7 }
        : matKey === 'gravel'
        ? { freq: 3200, q: 0.6, len: 0.18, gain: 0.055, rate: 1.1 }
        : matKey === 'snow'
        ? { freq: 5200, q: 0.4, len: 0.12, gain: 0.03, rate: 1.3 }
        : { freq: 2100, q: 0.8, len: 0.2, gain: 0.05, rate: 1 };
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    src.playbackRate.value = cfg.rate * (0.85 + Math.random() * 0.4);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = cfg.freq * (0.9 + Math.random() * 0.3);
    bp.Q.value = cfg.q;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(cfg.gain * amount, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0008, t + cfg.len);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + cfg.len + 0.05);
  }

  // a soft thud when material lands
  thud(amount = 1) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.22);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12 * amount, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.34);
  }

  click() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(880, t);
    o.frequency.exponentialRampToValueAtTime(1320, t + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.1);
  }

  // three rising notes for a finished level
  win() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const t = t0 + i * 0.11;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.075, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.42);
      o.connect(g);
      g.connect(this.master);
      o.start(t);
      o.stop(t + 0.46);
    });
  }

  // low buzz when the hopper takes the wrong material
  bad() {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(96, t + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.26);
  }
}

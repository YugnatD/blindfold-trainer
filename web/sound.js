// App sounds (Web Audio, no files). Isolated in an object so they can be replaced in tests.
//
// Two pitfalls:
// 1. A browser refuses to play a sound before a user gesture (click, key press). `unlock()` must therefore be
//    called on a gesture; after that, sound also works when moves come from the Bluetooth cube.
// 2. With a Bluetooth headset, the audio output goes to sleep as soon as nothing is playing, and a SHORT sound that wakes it
//    is swallowed (the start is lost during the wake-up). While training, we therefore keep a silent stream open
//    (inaudible noise) so that the output stays awake: `hold('mode', true)`.

export const sound = {
  ctx: null,
  _holds: { mode: false, test: false },
  _keep: null,

  /** Prepares (or wakes) the audio engine. Call it inside a click / key press handler. */
  unlock() {
    try {
      const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (!Ctx) return null;
      this.ctx ??= new Ctx();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  },

  /**
   * Keeps the audio output awake as long as at least one reason asks for it ('mode': execution / training in progress,
   * 'test': the test button). Has no effect if the audio engine has not been unlocked by a gesture yet.
   */
  hold(reason, on) {
    this._holds[reason] = !!on;
    const want = this._holds.mode || this._holds.test;
    if (want && !this._keep) {
      const ctx = this.unlock();
      if (!ctx) return;
      try {
        // ~2 LSB of noise in 16 bits: inaudible, but not digital silence (which the browser or the system may ignore)
        const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 6e-5;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(ctx.destination);
        src.start();
        this._keep = src;
      } catch { /* too bad */ }
    } else if (!want && this._keep) {
      try { this._keep.stop(); this._keep.disconnect(); } catch { /* already stopped */ }
      this._keep = null;
    }
  },

  /** "Wrong" buzzer: two detuned sawtooth waves (they beat against each other) + a low octave, ~0.55 s. */
  buzz() {
    const ctx = this.unlock();
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const dur = 0.55;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.4, t + 0.01);
      gain.gain.setValueAtTime(0.4, t + dur - 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      gain.connect(ctx.destination);
      for (const [type, freq] of [['sawtooth', 196], ['sawtooth', 208], ['square', 98]]) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.value = type === 'square' ? 0.5 : 1;
        osc.connect(g);
        g.connect(gain);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      }
    } catch { /* no sound: too bad */ }
  },

  /**
   * "Test sound" button: wakes the output, then plays the buzzer. Returns the state of the audio engine.
   * @returns {{state:string}}
   */
  test() {
    const ctx = this.unlock();
    this.hold('test', true);
    setTimeout(() => this.buzz(), 900); // give the output (Bluetooth headset) time to wake up
    setTimeout(() => this.hold('test', false), 3500);
    return { state: ctx?.state ?? 'unavailable' };
  },
};

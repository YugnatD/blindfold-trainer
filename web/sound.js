// Sons de l'application (Web Audio, sans fichier). Isolés dans un objet pour pouvoir être remplacés dans les tests.
//
// Deux pièges :
// 1. Un navigateur refuse de jouer un son avant un geste de l'utilisateur (clic, touche). `unlock()` doit donc être
//    appelé sur un geste ; ensuite le son marche aussi quand les mouvements viennent du cube Bluetooth.
// 2. Avec un casque Bluetooth, la sortie audio est mise en veille dès que rien ne joue, et un son COURT qui la réveille
//    est avalé (le début est perdu pendant le réveil). Pendant qu'on s'entraîne, on garde donc un flux ouvert, silencieux
//    (bruit inaudible), pour que la sortie reste éveillée : `hold('mode', true)`.

export const sound = {
  ctx: null,
  _holds: { mode: false, test: false },
  _keep: null,

  /** Prépare (ou réveille) le moteur audio. À appeler dans un clic / une touche. */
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
   * Garde la sortie audio éveillée tant qu'au moins une raison le demande ('mode' : exécution / entraînement en cours,
   * 'test' : le bouton de test). Sans effet si le moteur audio n'est pas encore débloqué par un geste.
   */
  hold(reason, on) {
    this._holds[reason] = !!on;
    const want = this._holds.mode || this._holds.test;
    if (want && !this._keep) {
      const ctx = this.unlock();
      if (!ctx) return;
      try {
        // ~2 LSB de bruit en 16 bits : inaudible, mais pas du silence numérique (que le navigateur ou le système peuvent ignorer)
        const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 6e-5;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(ctx.destination);
        src.start();
        this._keep = src;
      } catch { /* tant pis */ }
    } else if (!want && this._keep) {
      try { this._keep.stop(); this._keep.disconnect(); } catch { /* déjà arrêté */ }
      this._keep = null;
    }
  },

  /** Buzzer « faux » : deux dents de scie désaccordées (elles battent l'une contre l'autre) + une octave grave, ~0,55 s. */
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
    } catch { /* pas de son : tant pis */ }
  },

  /**
   * Bouton « Tester le son » : réveille la sortie, puis joue le buzzer. Renvoie l'état du moteur audio.
   * @returns {{state:string}}
   */
  test() {
    const ctx = this.unlock();
    this.hold('test', true);
    setTimeout(() => this.buzz(), 900); // le temps que la sortie (casque Bluetooth) se réveille
    setTimeout(() => this.hold('test', false), 3500);
    return { state: ctx?.state ?? 'indisponible' };
  },
};

// Suivi d'exécution : compare l'ÉTAT réel du cube aux états attendus pendant la
// séquence prévue (mise en place, échange, retour...).
//
// - Basé sur l'état et non sur les mouvements : R2 fait en R' R' est accepté, L puis M vaut Lw.
// - Comparaison À UNE ROTATION DU CUBE PRÈS. Un cube connecté ne voit que des tours de faces par
//   rapport à ses centres : une tranche M faite à la main arrive comme "R" puis "L'", un Dw2 comme "U2".
//   C'est le même cube, simplement tenu tourné. On compare donc les états après les avoir ramenés à la
//   même orientation, et on garde en mémoire le "repère" (la rotation entre le cube tel qu'il est
//   rapporté et le cube tel que tu le tiens).
// - `spatial` = le cube tel que tu le tiens (pour l'affichage) ; `correction` et `lastDisplay` sont
//   exprimés dans ce repère, donc dans le sens où tu regardes le cube.
// - En cas d'erreur, `correction` donne les mouvements pour revenir à la dernière position correcte.

import { parseAlg, invertAlg, ROTATIONS, rotateAlg } from './cube.js';

const norm = (cube) => cube.normalizeOrientation().toFacelets();
const IDENTITY_FRAME = ROTATIONS.find((r) => r.name === '');

/** Rotation r telle que `actual` tourné par r soit exactement `raw` (null si les états diffèrent vraiment). */
function frameBetween(actual, raw) {
  const target = raw.toFacelets();
  for (const r of ROTATIONS) if (actual.applyPerm(r.perm).toFacelets() === target) return r;
  return null;
}

export class Tracker {
  /**
   * @param {import('./cube.js').Cube} startCube  cube au départ, tenu dans l'orientation standard
   * @param {{base:string, amt:number, tag?:any}[]} tokens séquence attendue (tag libre, ex. {si, part})
   */
  constructor(startCube, tokens) {
    this.tokens = tokens.map((t) => ({ ...t }));
    this.entries = []; // un par quart de tour attendu : {tokenIndex, last, shown, tokens, options:[{key, raw}]}
    let cube = startCube;
    const opt = (c) => ({ key: norm(c), raw: c });
    this.tokens.forEach((t, ti) => {
      if (t.amt === 2) {
        const q = { base: t.base, amt: 1 }, qi = { base: t.base, amt: 3 };
        const full = cube.apply([t]);
        this.entries.push({ tokenIndex: ti, last: false, shown: q, tokens: [q, qi], options: [opt(cube.apply([q])), opt(cube.apply([qi]))] });
        this.entries.push({ tokenIndex: ti, last: true, shown: q, tokens: [q, qi], options: [opt(full)] });
        cube = full;
      } else {
        const m = { base: t.base, amt: t.amt };
        cube = cube.apply([t]);
        this.entries.push({ tokenIndex: ti, last: true, shown: m, tokens: [m], options: [opt(cube)] });
      }
    });
    this.reset(startCube);
  }

  reset(startCube = this.startCube) {
    this.startCube = startCube;
    this.cube = startCube; // le cube tel qu'il est rapporté (repère des centres pour un cube physique)
    this.frame = IDENTITY_FRAME;
    this.spatial = startCube; // le cube tel que l'utilisateur le tient
    this.idx = 0;
    this.startKey = norm(startCube);
    this.confirmed = this.startKey;
    this.confirmedRaw = startCube;
    this.wrong = [];
    this.lastDisplay = { token: null, before: startCube, after: startCube };
  }

  get total() { return this.entries.length; }
  get done() { return this.idx === this.total && this.onTrack; }
  get onTrack() { return this.wrong.length === 0; }

  /** Mouvements à faire pour revenir sur la bonne voie, dans le sens où l'utilisateur tient le cube. */
  get correction() {
    const inv = invertAlg(this.wrong);
    try { return rotateAlg(inv, this.frame.map); } catch { return inv; }
  }

  /** Prochain quart de tour attendu (null si fini). */
  get next() { return this.entries[this.idx]?.shown ?? null; }

  /** Nombre de mouvements (tokens) entièrement faits, et si on est au milieu d'un demi-tour. */
  get progress() {
    if (this.idx === 0) return { tokensDone: 0, partial: false };
    const e = this.entries[this.idx - 1];
    return { tokensDone: e.last ? e.tokenIndex + 1 : e.tokenIndex, partial: !e.last };
  }

  /** Tag du mouvement courant (ou du dernier si terminé). */
  get currentTag() {
    const { tokensDone } = this.progress;
    return (this.tokens[Math.min(tokensDone, this.tokens.length - 1)] ?? {}).tag;
  }

  /** Le mouvement rapporté, exprimé dans le repère de l'utilisateur (null si on ne sait pas l'exprimer). */
  _toSpatial(t) {
    try { return rotateAlg([t], this.frame.map)[0]; } catch { return this.frame === IDENTITY_FRAME ? t : null; }
  }

  /** Renseigne lastDisplay : le mouvement à animer pour passer de `before` à l'affichage courant (null = pas d'animation). */
  _display(before, candidates) {
    const target = this.spatial.toFacelets();
    const token = candidates.find((c) => c && before.apply([c]).toFacelets() === target) ?? null;
    this.lastDisplay = { token, before, after: this.spatial };
  }

  /**
   * Enregistre un mouvement de l'utilisateur.
   * @returns {'ok'|'wrong'|'done'} (ok aussi quand on revient sur la bonne voie)
   */
  move(token) {
    const t = typeof token === 'string' ? parseAlg(token)[0] : token;
    const before = this.spatial;
    this.cube = this.cube.apply([t]);
    const key = norm(this.cube);

    // même mouvement que le dernier faux, en sens inverse : on l'annule
    const last = this.wrong[this.wrong.length - 1];
    if (last && last.base === t.base && (last.amt + t.amt) % 4 === 0) {
      this.wrong.pop();
      this.spatial = this.cube.applyPerm(this.frame.perm);
      this._display(before, [this._toSpatial(t)]);
      return this.wrong.length ? 'wrong' : this._status();
    }

    // l'état correspond-il à un des prochains états attendus ? (même après une erreur : mouvements équivalents)
    for (let k = 1; k <= 3 && this.idx + k <= this.total; k++) {
      const entry = this.entries[this.idx + k - 1];
      const hit = entry.options.find((o) => o.key === key);
      if (!hit) continue;
      const clean = k === 1 && this.wrong.length === 0;
      this.idx += k;
      this.confirmed = key;
      this.confirmedRaw = hit.raw;
      this.wrong = [];
      this.frame = frameBetween(this.cube, hit.raw) ?? this.frame;
      this.spatial = hit.raw;
      this._display(before, clean ? entry.tokens : []);
      return this._status();
    }

    // retour exact à la dernière position correcte par un autre chemin
    if (this.wrong.length && key === this.confirmed) {
      this.wrong = [];
      this.frame = frameBetween(this.cube, this.confirmedRaw) ?? this.frame;
      this.spatial = this.confirmedRaw;
      this._display(before, [this._toSpatial(t)]);
      return this._status();
    }

    // retour à un état attendu PRÉCÉDENT : l'utilisateur a défait un mouvement, ou bien on avait avancé un cran
    // trop tôt (une tranche physique arrive en plusieurs paquets, dont un état intermédiaire peut coïncider
    // avec un état attendu plus loin). On recule simplement, sans compter d'erreur.
    for (let k = 1; k <= 2 && this.idx - k >= 0; k++) {
      const at = this.idx - k;
      const hit = at === 0
        ? (key === this.startKey ? { key, raw: this.startCube } : null)
        : this.entries[at - 1].options.find((o) => o.key === key);
      if (!hit) continue;
      this.idx = at;
      this.confirmed = key;
      this.confirmedRaw = hit.raw;
      this.wrong = [];
      this.frame = frameBetween(this.cube, hit.raw) ?? this.frame;
      this.spatial = hit.raw;
      this._display(before, [this._toSpatial(t)]);
      return this._status();
    }

    this.wrong.push({ base: t.base, amt: t.amt });
    this.spatial = this.cube.applyPerm(this.frame.perm);
    this._display(before, [this._toSpatial(t)]);
    return 'wrong';
  }

  _status() { return this.idx === this.total ? 'done' : 'ok'; }
}

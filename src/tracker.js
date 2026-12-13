// Execution tracking: compares the cube's actual STATE with the expected states during the
// planned sequence (setup, swap, undo...).
//
// - Based on state rather than moves: R2 done as R' R' is accepted, L then M equals Lw.
// - Comparison UP TO A WHOLE-CUBE ROTATION. A smart cube only sees face turns relative to its
//   centers: an M slice done by hand arrives as "R" then "L'", a Dw2 as "U2".
//   It is the same cube, just held rotated. So we compare states after bringing them to the
//   same orientation, and we remember the "frame" (the rotation between the cube as it is
//   reported and the cube as you hold it).
// - `spatial` = the cube as you hold it (for display); `correction` and `lastDisplay` are
//   expressed in that frame, i.e. in the direction you are looking at the cube.
// - On error, `correction` gives the moves to get back to the last correct position.

import { parseAlg, invertAlg, ROTATIONS, rotateAlg } from './cube.js';

const norm = (cube) => cube.normalizeOrientation().toFacelets();
const IDENTITY_FRAME = ROTATIONS.find((r) => r.name === '');

/** Rotation r such that `actual` rotated by r is exactly `raw` (null if the states really differ). */
function frameBetween(actual, raw) {
  const target = raw.toFacelets();
  for (const r of ROTATIONS) if (actual.applyPerm(r.perm).toFacelets() === target) return r;
  return null;
}

export class Tracker {
  /**
   * @param {import('./cube.js').Cube} startCube  cube at the start, held in the standard orientation
   * @param {{base:string, amt:number, tag?:any}[]} tokens expected sequence (free-form tag, e.g. {si, part})
   */
  constructor(startCube, tokens) {
    this.tokens = tokens.map((t) => ({ ...t }));
    this.entries = []; // one per expected quarter turn: {tokenIndex, last, shown, tokens, options:[{key, raw}]}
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
    this.cube = startCube; // the cube as it is reported (centers' frame for a physical cube)
    this.frame = IDENTITY_FRAME;
    this.spatial = startCube; // the cube as the user holds it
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

  /** Moves to make to get back on track, in the direction the user holds the cube. */
  get correction() {
    const inv = invertAlg(this.wrong);
    try { return rotateAlg(inv, this.frame.map); } catch { return inv; }
  }

  /** Next expected quarter turn (null if finished). */
  get next() { return this.entries[this.idx]?.shown ?? null; }

  /** Number of moves (tokens) fully done, and whether we are in the middle of a half turn. */
  get progress() {
    if (this.idx === 0) return { tokensDone: 0, partial: false };
    const e = this.entries[this.idx - 1];
    return { tokensDone: e.last ? e.tokenIndex + 1 : e.tokenIndex, partial: !e.last };
  }

  /** Tag of the current move (or of the last one if finished). */
  get currentTag() {
    const { tokensDone } = this.progress;
    return (this.tokens[Math.min(tokensDone, this.tokens.length - 1)] ?? {}).tag;
  }

  /** The reported move, expressed in the user's frame (null if it cannot be expressed). */
  _toSpatial(t) {
    try { return rotateAlg([t], this.frame.map)[0]; } catch { return this.frame === IDENTITY_FRAME ? t : null; }
  }

  /** Fills in lastDisplay: the move to animate to go from `before` to the current display (null = no animation). */
  _display(before, candidates) {
    const target = this.spatial.toFacelets();
    const token = candidates.find((c) => c && before.apply([c]).toFacelets() === target) ?? null;
    this.lastDisplay = { token, before, after: this.spatial };
  }

  /**
   * Records a move by the user.
   * @returns {'ok'|'wrong'|'done'} (ok also when getting back on track)
   */
  move(token) {
    const t = typeof token === 'string' ? parseAlg(token)[0] : token;
    const before = this.spatial;
    this.cube = this.cube.apply([t]);
    const key = norm(this.cube);

    // same move as the last wrong one, in the opposite direction: we cancel it
    const last = this.wrong[this.wrong.length - 1];
    if (last && last.base === t.base && (last.amt + t.amt) % 4 === 0) {
      this.wrong.pop();
      this.spatial = this.cube.applyPerm(this.frame.perm);
      this._display(before, [this._toSpatial(t)]);
      return this.wrong.length ? 'wrong' : this._status();
    }

    // does the state match one of the next expected states? (even after an error: equivalent moves)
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

    // exact return to the last correct position via another path
    if (this.wrong.length && key === this.confirmed) {
      this.wrong = [];
      this.frame = frameBetween(this.cube, this.confirmedRaw) ?? this.frame;
      this.spatial = this.confirmedRaw;
      this._display(before, [this._toSpatial(t)]);
      return this._status();
    }

    // return to a PREVIOUS expected state: the user undid a move, or we had advanced one step
    // too early (a physical slice arrives in several chunks, one intermediate state of which may coincide
    // with an expected state further on). We simply step back, without counting an error.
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

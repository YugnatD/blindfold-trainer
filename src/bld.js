// BLD engine (Old Pochmann): lettering, memorization, setup moves, full plan.
//
// Principle: each letter = "swap the buffer with this target". A swap alg
// (e.g. T-perm) can only swap the buffer with ONE target; to reach the
// others, we conjugate with a setup S: S · alg · S⁻¹.
// Setups are not hand-written: we SEARCH for them, and we check on all 54
// stickers that S·alg·S⁻¹ does exactly the wanted swap (and nothing else
// besides the side effects already present in the alg).

import {
  Cube, FACES, FACE_MOVES, WIDE_MOVES, STICKERS, TYPE_OF, PIECE_OF, PIECES, LOC_BY_FACE_PIECE,
  IDENTITY, compose, parseAlg, algToString, invertAlg, algPerm, movePerm, axisOf,
  locFromSpec, specOfLoc, pieceKeyOfFaces, cyc, ROTATIONS, rotateAlg, simplifyAlg,
} from './cube.js';

const CYC = Array.from({ length: 54 }, (_, i) => (TYPE_OF[i] === 'center' ? [i] : cyc(i)));

// ------------------------------------------------------------------ lettering

/** Speffz. Each entry: 1st letter = sticker's face, the rest = the other face(s) of the piece. */
export const SPEFFZ = {
  edges: {
    A: 'UB', B: 'UR', C: 'UF', D: 'UL', E: 'LU', F: 'LF', G: 'LD', H: 'LB',
    I: 'FU', J: 'FR', K: 'FD', L: 'FL', M: 'RU', N: 'RB', O: 'RD', P: 'RF',
    Q: 'BU', R: 'BL', S: 'BD', T: 'BR', U: 'DF', V: 'DR', W: 'DB', X: 'DL',
  },
  corners: {
    A: 'UBL', B: 'UBR', C: 'UFR', D: 'UFL', E: 'LUB', F: 'LUF', G: 'LDF', H: 'LDB',
    I: 'FUL', J: 'FUR', K: 'FDR', L: 'FDL', M: 'RUF', N: 'RUB', O: 'RDB', P: 'RDF',
    Q: 'BUR', R: 'BUL', S: 'BDL', T: 'BDR', U: 'DFL', V: 'DFR', W: 'DBR', X: 'DBL',
  },
};

export class Lettering {
  /** @param {{edges?:object, corners?:object}} [def] partial override of Speffz */
  constructor(def = {}) {
    this.def = { edges: { ...SPEFFZ.edges, ...def.edges }, corners: { ...SPEFFZ.corners, ...def.corners } };
    this.locOf = { edge: {}, corner: {} };
    this.letterOfLoc = new Array(54).fill(null);
    for (const [type, key] of [['edge', 'edges'], ['corner', 'corners']]) {
      for (const [letter, spec] of Object.entries(this.def[key])) {
        const loc = locFromSpec(spec);
        if (TYPE_OF[loc] !== type) throw new Error(`Lettering: "${spec}" is not a piece of type ${type}`);
        if (this.letterOfLoc[loc] !== null) throw new Error(`Lettering: "${spec}" is lettered twice`);
        this.locOf[type][letter] = loc;
        this.letterOfLoc[loc] = letter;
      }
    }
  }
  letter(loc) {
    return this.letterOfLoc[loc] ?? specOfLoc(loc);
  }
  /** Letter ("B") or sticker ("UR", "LUB") -> sticker index, checking the type. */
  resolve(type, ref) {
    const loc = ref.length === 1 ? this.locOf[type][ref.toUpperCase()] : locFromSpec(ref);
    if (loc === undefined || TYPE_OF[loc] !== type) throw new Error(`"${ref}" is not a valid ${type}`);
    return loc;
  }
}

// ------------------------------------------------------------------ memorization

function homeLoc(s, loc) {
  const colors = PIECES.get(PIECE_OF[loc]).locs.map((l) => s[l]);
  const home = LOC_BY_FACE_PIECE.get(`${s[loc]}|${pieceKeyOfFaces(colors)}`);
  if (home === undefined) throw new Error('Invalid cube state (impossible colors)');
  return home;
}

function pieceSolved(s, key) {
  return PIECES.get(key).locs.every((l) => s[l] === FACES[(l / 9) | 0]);
}

/**
 * Traces the cycles of a piece type (edge | corner).
 * - 1st cycle: starts at the buffer, stops when we come back to the buffer piece.
 * - new cycles: we pick an unsolved, unvisited piece; the starting letter is
 *   memorized, and we stop on the same piece (may end on another letter of
 *   that piece). A piece twisted in place gives 2 letters.
 * @returns {{cycles:{kind:string,locs:number[],letters:string[]}[], locs:number[], letters:string[], pairs:string, warnings:string[]}}
 */
export function memorize(cube, type, bufferLoc, lettering, { pickStart } = {}) {
  const s = cube.s;
  const bufPiece = PIECE_OF[bufferLoc];
  const visited = new Set([bufPiece]);
  const warnings = [];
  const pick =
    pickStart ??
    ((cands) => cands.slice().sort((a, b) => lettering.letter(a).localeCompare(lettering.letter(b)))[0]);
  const mk = (kind, locs) => ({ kind, locs, letters: locs.map((l) => lettering.letter(l)) });
  const cycles = [];

  // 1st cycle (from the buffer)
  {
    const locs = [];
    let loc = bufferLoc;
    for (let guard = 0; guard < 30; guard++) {
      const t = homeLoc(s, loc);
      if (PIECE_OF[t] === bufPiece) break;
      locs.push(t);
      visited.add(PIECE_OF[t]);
      loc = t;
    }
    // Buffer in place but flipped/twisted: nothing to memorize here, and nothing to report. Every other misoriented
    // piece is handled with two swaps that go through the buffer and reorient it too; since the sum of the
    // orientations of a cube is always zero, the buffer necessarily ends up correctly oriented.
    cycles.push(mk('buffer', locs));
  }

  // new cycles / twisted pieces
  for (;;) {
    const cands = [];
    for (const [key, p] of PIECES) {
      if (p.type !== type || visited.has(key) || pieceSolved(s, key)) continue;
      cands.push(...p.locs);
    }
    if (!cands.length) break;
    const start = pick(cands, { locsSoFar: cycles.flatMap((c) => c.locs) });
    const q0 = PIECE_OF[start];
    visited.add(q0);
    const locs = [start];
    let loc = start;
    for (let guard = 0; guard < 30; guard++) {
      const t = homeLoc(s, loc);
      locs.push(t);
      visited.add(PIECE_OF[t]);
      if (PIECE_OF[t] === q0) break;
      loc = t;
    }
    cycles.push(mk(locs.length === 2 ? 'twist' : 'cycle', locs));
  }

  const locs = cycles.flatMap((c) => c.locs);
  const letters = locs.map((l) => lettering.letter(l));
  const pairs = letters.join('').match(/.{1,2}/g)?.join(' ') ?? '';
  return { cycles, locs, letters, pairs, warnings };
}

// ------------------------------------------------------------------ alg analysis

/**
 * Describes the effect of an alg on a solved cube (edge / corner cycles).
 * Used to identify a formula ("what does my alg do?").
 * `shift` = 0 if the piece keeps its orientation, otherwise the offset of the reference sticker.
 */
export function describeAlg(alg) {
  const tokens = parseAlg(alg);
  const D = algPerm(tokens);
  const centersMoved = FACES.some((_, fi) => D[fi * 9 + 4] !== fi * 9 + 4);
  const out = { alg: algToString(tokens), centersMoved, edges: [], corners: [] };
  for (const [type, list] of [['edge', out.edges], ['corner', out.corners]]) {
    const g = new Map(); // piece -> {to, shift}
    for (const [key, p] of PIECES) {
      if (p.type !== type) continue;
      const dst = D[p.locs[0]];
      g.set(key, { to: PIECE_OF[dst], shift: PIECES.get(PIECE_OF[dst]).locs.indexOf(dst) });
    }
    const seen = new Set();
    for (const key of g.keys()) {
      if (seen.has(key)) continue;
      const path = [], shifts = [];
      let k = key;
      while (!seen.has(k)) {
        seen.add(k);
        path.push(k);
        shifts.push(g.get(k).shift);
        k = g.get(k).to;
      }
      if (path.length === 1 && shifts[0] === 0) continue;
      list.push({ pieces: path, shifts });
    }
  }
  out.isPureSwap =
    !centersMoved &&
    ((out.edges.length === 1 && out.edges[0].pieces.length === 2 && out.corners.length === 0) ||
      (out.corners.length === 1 && out.corners[0].pieces.length === 2 && out.edges.length === 0));
  return out;
}

export function formatDescription(d) {
  const part = (name, list) =>
    list.length
      ? `${name}: ` +
        list
          .map((c) =>
            c.pieces.length === 1
              ? `${c.pieces[0]} twisted in place (${c.shifts[0]})`
              : `(${c.pieces.join(' → ')} → ${c.pieces[0]})${c.shifts.some((x) => x) ? ` shifts ${c.shifts.join('/')}` : ''}`,
          )
          .join(', ')
      : `${name}: nothing`;
  return [`${d.alg}`, part('  edges', d.edges), part('  corners', d.corners), d.centersMoved ? '  ⚠ centers moved' : ''].filter(Boolean).join('\n');
}

// ------------------------------------------------------------------ swap verification + setup search

function makeCtx(type, D, bufferLoc) {
  const supp = [];
  for (let i = 0; i < 54; i++) if (D[i] !== i) supp.push(i);
  return {
    type, D, bufferLoc,
    bc: CYC[bufferLoc],
    bset: new Set(CYC[bufferLoc]),
    tsupp: supp.filter((i) => TYPE_OF[i] === type),
    nsupp: supp.filter((i) => TYPE_OF[i] !== type),
  };
}

/**
 * `I` = permutation of S⁻¹ (S = setup). Tests whether S·alg·S⁻¹ is exactly
 *   - the ideal swap buffer <-> x (buffer sticker i <-> sticker i of x, cyclic order), for the targeted type
 *   - + exactly the same side effects as the alg alone, for the other type.
 * @returns {number} x (target sticker), or -1
 */
function checkSwap(ctx, I) {
  const { D, tsupp, nsupp, bufferLoc, bc } = ctx;
  for (let i = 0; i < nsupp.length; i++) {
    const s = nsupp[i];
    if (I[D[s]] !== D[I[s]]) return -1;
  }
  let s0 = -1;
  for (let i = 0; i < tsupp.length; i++) {
    if (I[tsupp[i]] === bufferLoc) { s0 = tsupp[i]; break; }
  }
  if (s0 < 0) return -1;
  const x = I[D[s0]];
  if (ctx.bset.has(x) || TYPE_OF[x] !== ctx.type) return -1;
  const xc = CYC[x];
  if (tsupp.length !== 2 * bc.length) return -1;
  for (let i = 0; i < tsupp.length; i++) {
    const s = tsupp[i];
    const p = I[s], q = I[D[s]];
    const ib = bc.indexOf(p);
    if (ib >= 0) { if (q !== xc[ib]) return -1; }
    else {
      const ix = xc.indexOf(p);
      if (ix < 0 || q !== bc[ix]) return -1;
    }
  }
  return x;
}

const searchCache = new Map();

/**
 * Searches, for each target sticker x, the shortest setup S such that
 * S · alg · S⁻¹ = swap(buffer, x). Returns Map<x, {setup, ...}>.
 */
export function searchSetups(ctx, { maxLen = 4, bases = [...FACE_MOVES, ...WIDE_MOVES], prefer = null } = {}) {
  const pref = prefer ? new Set(prefer) : null;
  const cands = [];
  for (const base of bases) {
    for (const amt of [1, 2, 3]) {
      cands.push({
        base, amt, axis: axisOf(base), wide: base.endsWith('w'),
        inv: movePerm(base, (4 - amt) % 4),
      });
    }
  }
  const best = new Map();
  const seq = [];
  const bufs = Array.from({ length: maxLen + 1 }, () => new Uint8Array(54));
  bufs[0].set(IDENTITY);
  const rec = (depth, lastAxis) => {
    const I = bufs[depth];
    const x = checkSwap(ctx, I);
    if (x >= 0) {
      const score =
        seq.length * 100 +
        (pref ? seq.filter((m) => !pref.has(m.base)).length * 150 : 0) +
        seq.filter((m) => m.wide).length * 10 +
        seq.filter((m) => m.amt === 3).length;
      const cur = best.get(x);
      if (!cur || score < cur.score) best.set(x, { score, setup: seq.map((m) => ({ base: m.base, amt: m.amt })) });
    }
    if (depth === maxLen) return;
    const next = bufs[depth + 1];
    for (const c of cands) {
      if (c.axis === lastAxis) continue;
      for (let i = 0; i < 54; i++) next[i] = I[c.inv[i]];
      seq.push(c);
      rec(depth + 1, c.axis);
      seq.pop();
    }
  };
  rec(0, null);
  return best;
}

/** Searches for the cube rotation (among 24) that makes the alg a valid swap for this buffer. */
export function adaptAlg(type, tokens, bufferLoc) {
  const ordered = ROTATIONS.slice().sort((a, b) => a.name.length - b.name.length);
  for (const r of ordered) {
    let t;
    try { t = rotateAlg(tokens, r.map); } catch { return checkSwap(makeCtx(type, algPerm(tokens), bufferLoc), IDENTITY) >= 0 ? { tokens: parseAlg(tokens), rotation: '', map: null } : null; }
    const ctx = makeCtx(type, algPerm(t), bufferLoc);
    if (checkSwap(ctx, IDENTITY) >= 0) return { tokens: t, rotation: r.name, map: r.map };
  }
  return null;
}

// ------------------------------------------------------------------ parity algs (library for the auto search)

export const PARITY_LIBRARY = [
  "R U' R' U' R U R D R' U' R D' R' U2 R' U'", // Ra (the jperm one)
  "R' U2 R U2 R' F R U R' U' R' F' R2 U'", // Rb
  "R U R' F' R U R' U' R' F R2 U' R' U'", // Jb
  "L' U' L F L' U' L U L F' L2 U L U", // Ja
  "R U R' U' R' F R2 U' R' U' R U R' F'", // T
  "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R", // F
  "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", // Na
  "R' U R U' R' F' U' F R U R' F R' F' R U' R", // Nb
];

// ------------------------------------------------------------------ solver

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class BldSolver {
  /**
   * @param {object} cfg
   * @param {object} [cfg.lettering]        override of Speffz ({edges:{}, corners:{}})
   * @param {{buffer:string, alg:string, adapt?:boolean, prefer?:string[]}} cfg.edges    buffer = letter ("B") or sticker ("UR");
   *        prefer = preferred setup moves (in the alg's frame, e.g. ['L','Lw','D','Dw'])
   * @param {{buffer:string, alg:string, adapt?:boolean, prefer?:string[]}} cfg.corners
   * @param {string|null} [cfg.parity]      parity alg, 'auto' (search), or null
   * @param {number} [cfg.maxSetupLength]
   * @param {string[]} [cfg.setupBases]     moves allowed in setups (can also be given per type:
   *        cfg.edges.setupBases / cfg.corners.setupBases, same for maxSetupLength)
   */
  constructor(cfg) {
    this.cfg = cfg;
    this.lettering = new Lettering(cfg.lettering);
    this.types = {};
    for (const type of ['edge', 'corner']) {
      const c = cfg[type + 's'];
      const bufferLoc = this.lettering.resolve(type, c.buffer);
      const base = parseAlg(c.alg);
      let tokens = base, rotation = '', map = null;
      if (c.adapt !== false) {
        const found = adaptAlg(type, base, bufferLoc);
        if (!found) {
          throw new Error(
            `The alg "${c.alg}" cannot be used as a swap with buffer ${c.buffer} (${type}): ` +
              `it does not swap this buffer with another piece, or it twists/moves something else. ` +
              `See describeAlg() to see what it does.`,
          );
        }
        tokens = found.tokens;
        rotation = found.rotation;
        map = found.map;
      }
      const ctx = makeCtx(type, algPerm(tokens), bufferLoc);
      const target = checkSwap(ctx, IDENTITY);
      if (target < 0) throw new Error(`The alg "${algToString(tokens)}" is not a valid swap for buffer ${c.buffer}.`);
      // setup moves: specific to the piece type (edges/corners), otherwise the config's, otherwise all
      const maxLen = c.maxSetupLength ?? cfg.maxSetupLength ?? 4;
      const bases = c.setupBases ?? cfg.setupBases ?? [...FACE_MOVES, ...WIDE_MOVES];
      const prefer = c.prefer ? c.prefer.map((b) => (map ? map[b[0]] + b.slice(1) : b)) : null;
      const ckey = `${type}|${algToString(tokens)}|${bufferLoc}|${maxLen}|${bases}|${prefer}`;
      if (!searchCache.has(ckey)) searchCache.set(ckey, searchSetups(ctx, { maxLen, bases, prefer }));
      const setups = searchCache.get(ckey);
      const missing = CYC.map((_, i) => i).filter((i) => TYPE_OF[i] === type && !ctx.bset.has(i) && !setups.has(i));
      this.types[type] = { bufferLoc, tokens, rotation, ctx, target, setups, missing, maxLen, bases };
    }
    this.parityAlg = undefined; // resolved on demand
  }

  /** Letters we cannot reach with the allowed setup length. */
  get unreachable() {
    return Object.fromEntries(
      Object.entries(this.types).map(([t, v]) => [t, v.missing.map((l) => this.lettering.letter(l))]),
    );
  }

  memorize(cubeIn, opts = {}) {
    const cube = cubeIn.normalizeOrientation();
    const e = memorize(cube, 'edge', this.types.edge.bufferLoc, this.lettering, opts.edges ?? opts);
    const c = memorize(cube, 'corner', this.types.corner.bufferLoc, this.lettering, opts.corners ?? opts);
    return {
      edges: e,
      corners: c,
      parity: e.letters.length % 2 === 1 && c.letters.length % 2 === 1,
      warnings: [...e.warnings, ...c.warnings],
    };
  }

  _steps(type, locs) {
    const t = this.types[type];
    return locs.map((loc) => {
      const found = t.setups.get(loc);
      if (!found) throw new Error(`No setup found for letter ${this.lettering.letter(loc)} (${type}) within ${t.maxLen} moves using ${t.bases.join(' ')}.`);
      const setup = found.setup;
      const undo = invertAlg(setup);
      const moves = [...setup, ...t.tokens, ...undo];
      return {
        phase: type + 's', letter: this.lettering.letter(loc), loc,
        setup, alg: t.tokens, undo, moves, perm: algPerm(moves),
      };
    });
  }

  _parityStep(alg) {
    const tokens = parseAlg(alg);
    return { phase: 'parity', letter: null, loc: null, setup: [], alg: tokens, undo: [], moves: tokens, perm: algPerm(tokens) };
  }

  /** Finds (once) the parity alg that makes "edges · parity · corners" always solve the cube. */
  resolveParity() {
    if (this.parityAlg !== undefined) return this.parityAlg;
    const p = this.cfg.parity;
    if (!p) return (this.parityAlg = null);
    if (p !== 'auto') return (this.parityAlg = parseAlg(p));

    // (deterministic) test cubes with odd/odd parity
    const rnd = mulberry32(12345);
    const tests = [];
    for (let guard = 0; tests.length < 4 && guard < 400; guard++) {
      const moves = Array.from({ length: 28 }, () => {
        const b = FACE_MOVES[Math.floor(rnd() * 6)];
        return b + ['', '2', "'"][Math.floor(rnd() * 3)];
      });
      const cube = Cube.fromScramble(moves.join(' '));
      const memo = this.memorize(cube);
      if (memo.parity && !memo.warnings.length) {
        const eSteps = this._steps('edge', memo.edges.locs);
        const after = eSteps.reduce((c, st) => c.applyPerm(st.perm), cube);
        tests.push({ after, cSteps: this._steps('corner', memo.corners.locs) });
      }
    }
    const works = (perm) =>
      tests.every(({ after, cSteps }) =>
        cSteps.reduce((c, st) => c.applyPerm(st.perm), after.applyPerm(perm)).isSolvedOriented());
    const seen = new Set();
    const tryTokens = (tokens) => {
      const perm = algPerm(tokens);
      const key = perm.join(',');
      if (seen.has(key)) return null;
      seen.add(key);
      return works(perm) ? simplifyAlg(tokens) : null;
    };

    // 1) Classic PLLs (under all orientations, with AUF)
    for (const lib of PARITY_LIBRARY) {
      for (const r of ROTATIONS) {
        for (const k of [0, 1, 3, 2]) {
          const U = k ? [{ base: 'U', amt: k }] : [];
          const found = tryTokens([...U, ...rotateAlg(lib, r.map), ...invertAlg(U)]);
          if (found) return (this.parityAlg = found);
        }
      }
    }
    // 2) Fallback: an edge or corner swap of the solver itself (setup + alg + undo).
    //    It carries exactly the wanted side effect when the buffer is part of the side-effect pair.
    const singles = [];
    for (const type of ['edge', 'corner']) {
      const t = this.types[type];
      for (const { setup } of t.setups.values()) singles.push({ setup, alg: t.tokens });
    }
    singles.sort((a, b) => a.setup.length - b.setup.length);
    for (const { setup, alg } of singles) {
      const found = tryTokens([...setup, ...alg, ...invertAlg(setup)]);
      if (found) return (this.parityAlg = found);
    }
    return (this.parityAlg = null);
  }

  /**
   * Full plan for a scrambled cube: memo + steps (setup, swap, undo).
   * @returns {{memo, steps, parityAlg, final:Cube, verified:boolean, warnings:string[]}}
   */
  plan(cubeIn, opts = {}) {
    const cube = cubeIn.normalizeOrientation();
    const memo = this.memorize(cube, opts);
    const steps = [...this._steps('edge', memo.edges.locs)];
    const warnings = [...memo.warnings];
    let parityAlg = null;
    if (memo.parity) {
      parityAlg = this.resolveParity();
      if (parityAlg) steps.push(this._parityStep(parityAlg));
      else warnings.push('Parity: no parity alg found for this configuration.');
    }
    steps.push(...this._steps('corner', memo.corners.locs));
    const final = steps.reduce((c, st) => c.applyPerm(st.perm), cube);
    const verified = final.isSolvedOriented();
    if (!verified && !warnings.length) warnings.push("The plan does not solve the cube (incompatible algs?).");
    return { memo, steps, parityAlg, final, verified, warnings };
  }
}

/** Readable text of a plan, in the format of the jperm.net/bld page. */
export function formatPlan(plan) {
  const L = [];
  L.push(`Edges: ${plan.memo.edges.pairs || '(none)'}`);
  L.push(`Corners: ${plan.memo.corners.pairs || '(none)'}`);
  L.push(plan.memo.parity ? 'Parity: yes (odd edges + odd corners)' : 'Parity: no');
  for (const phase of ['edges', 'parity', 'corners']) {
    const steps = plan.steps.filter((s) => s.phase === phase);
    if (!steps.length) continue;
    L.push('', { edges: 'Edges:', parity: 'Parity:', corners: 'Corners:' }[phase]);
    for (const s of steps) {
      if (phase === 'parity') L.push(`  ${algToString(s.alg)}`);
      else L.push(`  ${s.letter}: ${[algToString(s.setup), '[swap]', algToString(s.undo)].filter(Boolean).join(' ')}`);
    }
  }
  if (plan.warnings.length) L.push('', ...plan.warnings.map((w) => '⚠ ' + w));
  L.push('', plan.verified ? '✓ Plan verified: the cube is solved.' : '✗ The plan does NOT solve the cube.');
  return L.join('\n');
}

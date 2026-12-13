// Moteur BLD (Old Pochmann) : lettrage, mémorisation, mises en place, plan complet.
//
// Principe : chaque lettre = "échange le buffer avec cette cible". Un algo
// d'échange (ex. T-perm) ne sait échanger le buffer qu'avec UNE cible ; pour
// atteindre les autres, on conjugue par une mise en place S : S · algo · S⁻¹.
// Les mises en place ne sont pas écrites à la main : on les CHERCHE, et on
// vérifie sur les 54 stickers que S·algo·S⁻¹ fait exactement l'échange voulu
// (et rien d'autre que les effets de bord déjà présents dans l'algo).

import {
  Cube, FACES, FACE_MOVES, WIDE_MOVES, STICKERS, TYPE_OF, PIECE_OF, PIECES, LOC_BY_FACE_PIECE,
  IDENTITY, compose, parseAlg, algToString, invertAlg, algPerm, movePerm, axisOf,
  locFromSpec, specOfLoc, pieceKeyOfFaces, cyc, ROTATIONS, rotateAlg, simplifyAlg,
} from './cube.js';

const CYC = Array.from({ length: 54 }, (_, i) => (TYPE_OF[i] === 'center' ? [i] : cyc(i)));

// ------------------------------------------------------------------ lettrage

/** Speffz. Chaque entrée : 1re lettre = face du sticker, le reste = l'autre/les autres faces de la pièce. */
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
  /** @param {{edges?:object, corners?:object}} [def] surcharge partielle de Speffz */
  constructor(def = {}) {
    this.def = { edges: { ...SPEFFZ.edges, ...def.edges }, corners: { ...SPEFFZ.corners, ...def.corners } };
    this.locOf = { edge: {}, corner: {} };
    this.letterOfLoc = new Array(54).fill(null);
    for (const [type, key] of [['edge', 'edges'], ['corner', 'corners']]) {
      for (const [letter, spec] of Object.entries(this.def[key])) {
        const loc = locFromSpec(spec);
        if (TYPE_OF[loc] !== type) throw new Error(`Lettrage : "${spec}" n'est pas une pièce de type ${type}`);
        if (this.letterOfLoc[loc] !== null) throw new Error(`Lettrage : "${spec}" est lettré deux fois`);
        this.locOf[type][letter] = loc;
        this.letterOfLoc[loc] = letter;
      }
    }
  }
  letter(loc) {
    return this.letterOfLoc[loc] ?? specOfLoc(loc);
  }
  /** Lettre ("B") ou sticker ("UR", "LUB") -> index de sticker, en vérifiant le type. */
  resolve(type, ref) {
    const loc = ref.length === 1 ? this.locOf[type][ref.toUpperCase()] : locFromSpec(ref);
    if (loc === undefined || TYPE_OF[loc] !== type) throw new Error(`"${ref}" n'est pas un ${type} valide`);
    return loc;
  }
}

// ------------------------------------------------------------------ mémorisation

function homeLoc(s, loc) {
  const colors = PIECES.get(PIECE_OF[loc]).locs.map((l) => s[l]);
  const home = LOC_BY_FACE_PIECE.get(`${s[loc]}|${pieceKeyOfFaces(colors)}`);
  if (home === undefined) throw new Error('État de cube invalide (couleurs impossibles)');
  return home;
}

function pieceSolved(s, key) {
  return PIECES.get(key).locs.every((l) => s[l] === FACES[(l / 9) | 0]);
}

/**
 * Trace les cycles d'un type de pièce (edge | corner).
 * - 1er cycle : part du buffer, s'arrête quand on retombe sur la pièce du buffer.
 * - nouveaux cycles : on choisit une pièce non résolue, non visitée ; la lettre de
 *   départ est mémorisée, et on s'arrête sur la même pièce (peut finir sur une autre
 *   lettre de cette pièce). Une pièce vrillée sur place donne 2 lettres.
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

  // 1er cycle (depuis le buffer)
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
    // Buffer en place mais retourné/vrillé : rien à mémoriser ici, et rien à signaler. Chaque autre pièce mal
    // orientée se traite en deux échanges qui passent par le buffer et le réorientent aussi ; comme la somme des
    // orientations d'un cube est toujours nulle, le buffer finit forcément bien orienté.
    cycles.push(mk('buffer', locs));
  }

  // nouveaux cycles / pièces vrillées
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

// ------------------------------------------------------------------ analyse d'un algo

/**
 * Décrit l'effet d'un algo sur un cube résolu (cycles d'arêtes / de coins).
 * Sert à identifier une formule ("c'est quoi mon algo ?").
 * `shift` = 0 si la pièce garde son orientation, sinon décalage du sticker de référence.
 */
export function describeAlg(alg) {
  const tokens = parseAlg(alg);
  const D = algPerm(tokens);
  const centersMoved = FACES.some((_, fi) => D[fi * 9 + 4] !== fi * 9 + 4);
  const out = { alg: algToString(tokens), centersMoved, edges: [], corners: [] };
  for (const [type, list] of [['edge', out.edges], ['corner', out.corners]]) {
    const g = new Map(); // pièce -> {to, shift}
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
      ? `${name} : ` +
        list
          .map((c) =>
            c.pieces.length === 1
              ? `${c.pieces[0]} vrillé sur place (${c.shifts[0]})`
              : `(${c.pieces.join(' → ')} → ${c.pieces[0]})${c.shifts.some((x) => x) ? ` décalages ${c.shifts.join('/')}` : ''}`,
          )
          .join(', ')
      : `${name} : rien`;
  return [`${d.alg}`, part('  arêtes', d.edges), part('  coins ', d.corners), d.centersMoved ? '  ⚠ centres déplacés' : ''].filter(Boolean).join('\n');
}

// ------------------------------------------------------------------ vérification d'un échange + recherche des mises en place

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
 * `I` = permutation de S⁻¹ (S = mise en place). Teste si S·algo·S⁻¹ est exactement
 *   - l'échange idéal buffer <-> x (sticker i du buffer <-> sticker i de x, ordre cyclique), pour le type visé
 *   - + exactement les mêmes effets de bord que l'algo seul, pour l'autre type.
 * @returns {number} x (sticker cible), ou -1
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
 * Cherche, pour chaque sticker cible x, la plus courte mise en place S telle que
 * S · algo · S⁻¹ = échange(buffer, x). Retourne Map<x, {setup, ...}>.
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

/** Cherche la rotation du cube (parmi 24) qui fait de l'algo un échange valide pour ce buffer. */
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

// ------------------------------------------------------------------ algos de parité (bibliothèque pour la recherche auto)

export const PARITY_LIBRARY = [
  "R U' R' U' R U R D R' U' R D' R' U2 R' U'", // Ra (celui de jperm)
  "R' U2 R U2 R' F R U R' U' R' F' R2 U'", // Rb
  "R U R' F' R U R' U' R' F R2 U' R' U'", // Jb
  "L' U' L F L' U' L U L F' L2 U L U", // Ja
  "R U R' U' R' F R2 U' R' U' R U R' F'", // T
  "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R", // F
  "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", // Na
  "R' U R U' R' F' U' F R U R' F R' F' R U' R", // Nb
];

// ------------------------------------------------------------------ solveur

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
   * @param {object} [cfg.lettering]        surcharge de Speffz ({edges:{}, corners:{}})
   * @param {{buffer:string, alg:string, adapt?:boolean, prefer?:string[]}} cfg.edges    buffer = lettre ("B") ou sticker ("UR") ;
   *        prefer = mouvements de mise en place favoris (dans le repère de l'algo, ex. ['L','Lw','D','Dw'])
   * @param {{buffer:string, alg:string, adapt?:boolean, prefer?:string[]}} cfg.corners
   * @param {string|null} [cfg.parity]      alg de parité, 'auto' (recherche), ou null
   * @param {number} [cfg.maxSetupLength]
   * @param {string[]} [cfg.setupBases]     mouvements autorisés en mise en place (peut aussi être donné par type :
   *        cfg.edges.setupBases / cfg.corners.setupBases, idem maxSetupLength)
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
            `L'algo "${c.alg}" ne peut pas servir d'échange avec le buffer ${c.buffer} (${type}) : ` +
              `il n'échange pas ce buffer avec une autre pièce, ou il vrille/déplace autre chose. ` +
              `Voir describeAlg() pour voir ce qu'il fait.`,
          );
        }
        tokens = found.tokens;
        rotation = found.rotation;
        map = found.map;
      }
      const ctx = makeCtx(type, algPerm(tokens), bufferLoc);
      const target = checkSwap(ctx, IDENTITY);
      if (target < 0) throw new Error(`L'algo "${algToString(tokens)}" n'est pas un échange valide pour le buffer ${c.buffer}.`);
      // mouvements de mise en place : propres au type de pièce (edges/corners), sinon ceux de la config, sinon tout
      const maxLen = c.maxSetupLength ?? cfg.maxSetupLength ?? 4;
      const bases = c.setupBases ?? cfg.setupBases ?? [...FACE_MOVES, ...WIDE_MOVES];
      const prefer = c.prefer ? c.prefer.map((b) => (map ? map[b[0]] + b.slice(1) : b)) : null;
      const ckey = `${type}|${algToString(tokens)}|${bufferLoc}|${maxLen}|${bases}|${prefer}`;
      if (!searchCache.has(ckey)) searchCache.set(ckey, searchSetups(ctx, { maxLen, bases, prefer }));
      const setups = searchCache.get(ckey);
      const missing = CYC.map((_, i) => i).filter((i) => TYPE_OF[i] === type && !ctx.bset.has(i) && !setups.has(i));
      this.types[type] = { bufferLoc, tokens, rotation, ctx, target, setups, missing, maxLen, bases };
    }
    this.parityAlg = undefined; // résolu à la demande
  }

  /** Lettres qu'on ne sait pas atteindre avec la longueur de mise en place autorisée. */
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
      if (!found) throw new Error(`Pas de mise en place trouvée pour la lettre ${this.lettering.letter(loc)} (${type}) en ${t.maxLen} mouvements avec ${t.bases.join(' ')}.`);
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

  /** Trouve (une fois) l'algo de parité qui fait que "arêtes · parité · coins" résout toujours le cube. */
  resolveParity() {
    if (this.parityAlg !== undefined) return this.parityAlg;
    const p = this.cfg.parity;
    if (!p) return (this.parityAlg = null);
    if (p !== 'auto') return (this.parityAlg = parseAlg(p));

    // cubes de test (déterministes) avec parité impaire/impaire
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

    // 1) PLL classiques (sous toutes les orientations, avec AUF)
    for (const lib of PARITY_LIBRARY) {
      for (const r of ROTATIONS) {
        for (const k of [0, 1, 3, 2]) {
          const U = k ? [{ base: 'U', amt: k }] : [];
          const found = tryTokens([...U, ...rotateAlg(lib, r.map), ...invertAlg(U)]);
          if (found) return (this.parityAlg = found);
        }
      }
    }
    // 2) Repli : un échange d'arête ou de coin du solveur lui-même (mise en place + algo + retour).
    //    Il porte exactement l'effet de bord voulu quand le buffer fait partie de la paire d'effets de bord.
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
   * Plan complet pour un cube mélangé : mémo + étapes (mise en place, échange, retour).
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
      else warnings.push('Parité : aucun algo de parité trouvé pour cette configuration.');
    }
    steps.push(...this._steps('corner', memo.corners.locs));
    const final = steps.reduce((c, st) => c.applyPerm(st.perm), cube);
    const verified = final.isSolvedOriented();
    if (!verified && !warnings.length) warnings.push("Le plan ne résout pas le cube (algos incompatibles ?).");
    return { memo, steps, parityAlg, final, verified, warnings };
  }
}

/** Texte lisible d'un plan, au format de la page jperm.net/bld. */
export function formatPlan(plan) {
  const L = [];
  L.push(`Arêtes : ${plan.memo.edges.pairs || '(rien)'}`);
  L.push(`Coins  : ${plan.memo.corners.pairs || '(rien)'}`);
  L.push(plan.memo.parity ? 'Parité : OUI (arêtes impaires + coins impairs)' : 'Parité : non');
  for (const phase of ['edges', 'parity', 'corners']) {
    const steps = plan.steps.filter((s) => s.phase === phase);
    if (!steps.length) continue;
    L.push('', { edges: 'Arêtes :', parity: 'Parité :', corners: 'Coins :' }[phase]);
    for (const s of steps) {
      if (phase === 'parity') L.push(`  ${algToString(s.alg)}`);
      else L.push(`  ${s.letter} : ${[algToString(s.setup), '[échange]', algToString(s.undo)].filter(Boolean).join(' ')}`);
    }
  }
  if (plan.warnings.length) L.push('', ...plan.warnings.map((w) => '⚠ ' + w));
  L.push('', plan.verified ? '✓ Plan vérifié : le cube est résolu.' : '✗ Le plan ne résout PAS le cube.');
  return L.join('\n');
}

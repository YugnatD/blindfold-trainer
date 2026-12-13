// Training: the 21 PLLs and the BLD algs.
//
// Each case is built from its alg: we start from a solved cube, apply the INVERSE of the
// sequence to perform, and the user has to perform it to solve the cube. The expected sequence may
// start and end with a random U turn (AUF), as in a real solve.
//
// The algs are checked by test/trainer.test.js (top layer only, no flipped piece, expected cycle
// shape, and all 21 cases are distinct). They are not copied from a website: the names come from my
// memory, and the exact permutation of each case is displayed in the app so that you can compare it.

import { Cube, parseAlg, invertAlg, simplifyAlg } from './cube.js';
import { SITE_EDGE_ALG, SITE_CORNER_ALG, SITE_PARITY_ALG, USER_EDGE_ALG } from './presets.js';

/** expected shape: lengths of the edge / corner cycles (e.g. Ua = one edge 3-cycle) */
export const PLL_CASES = [
  { id: 'Aa', name: 'Aa-perm', family: 'A', alg: "R' F R' B2 R F' R' B2 R2", shape: { e: [], c: [3] } },
  { id: 'Ab', name: 'Ab-perm', family: 'A', alg: "R2 B2 R F R' B2 R F' R", shape: { e: [], c: [3] } },
  { id: 'E', name: 'E-perm', family: 'E', alg: "R B' R' F R B R' F' R B R' F R B' R' F'", shape: { e: [], c: [2, 2] } },
  { id: 'Ua', name: 'Ua-perm', family: 'U', alg: "R U' R U R U R U' R' U' R2", shape: { e: [3], c: [] } },
  { id: 'Ub', name: 'Ub-perm', family: 'U', alg: "R2 U R U R' U' R' U' R' U R'", shape: { e: [3], c: [] } },
  { id: 'H', name: 'H-perm', family: 'H', alg: 'M2 U M2 U2 M2 U M2', shape: { e: [2, 2], c: [] } },
  { id: 'Z', name: 'Z-perm', family: 'Z', alg: "M' U M2 U M2 U M' U2 M2 U'", shape: { e: [2, 2], c: [] } },
  { id: 'Ja', name: 'Ja-perm', family: 'J', alg: "L' U' L F L' U' L U L F' L2 U L U", shape: { e: [2], c: [2] } },
  { id: 'Jb', name: 'Jb-perm', family: 'J', alg: USER_EDGE_ALG, shape: { e: [2], c: [2] } },
  { id: 'T', name: 'T-perm', family: 'T', alg: SITE_EDGE_ALG, shape: { e: [2], c: [2] } },
  { id: 'Ra', name: 'Ra-perm', family: 'R', alg: SITE_PARITY_ALG, shape: { e: [2], c: [2] } },
  { id: 'Rb', name: 'Rb-perm', family: 'R', alg: "R' U2 R U2 R' F R U R' U' R' F' R2 U'", shape: { e: [2], c: [2] } },
  { id: 'F', name: 'F-perm', family: 'F', alg: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R", shape: { e: [2], c: [2] } },
  { id: 'Y', name: 'Y-perm', family: 'Y', alg: "F R U' R' U' R U R' F' R U R' U' R' F R F'", shape: { e: [2], c: [2] } },
  { id: 'V', name: 'V-perm', family: 'V', alg: "R' U R' U' B' R' B2 U' B' U B' R B R", shape: { e: [2], c: [2] } },
  { id: 'Na', name: 'Na-perm', family: 'N', alg: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", shape: { e: [2], c: [2] } },
  { id: 'Nb', name: 'Nb-perm', family: 'N', alg: "R' U R U' R' F' U' F R U R' F R' F' R U' R", shape: { e: [2], c: [2] } },
  { id: 'Ga', name: 'Ga-perm', family: 'G', alg: "R2 U R' U R' U' R U' R2 D U' R' U R D' U", shape: { e: [3], c: [3] } },
  { id: 'Gb', name: 'Gb-perm', family: 'G', alg: "R' U' R U D' R2 U R' U R U' R U' R2 D U", shape: { e: [3], c: [3] } },
  { id: 'Gc', name: 'Gc-perm', family: 'G', alg: "R2 U' R U' R U R' U R2 D' U R U' R' D U", shape: { e: [3], c: [3] } },
  { id: 'Gd', name: 'Gd-perm', family: 'G', alg: "R U R' U' D R2 U' R U' R' U R' U R2 D' U", shape: { e: [3], c: [3] } },
];

/** The BLD algs (the ones the engine uses): no AUF, the sequence is always the same. */
export const BLD_ALGS = [
  { id: 'bld-T', name: "Edge swap — T-perm (UR ↔ UL)", alg: SITE_EDGE_ALG, auf: false },
  { id: 'bld-J', name: "Edge swap — J-perm (UR ↔ UF)", alg: USER_EDGE_ALG, auf: false },
  { id: 'bld-C', name: 'Corner swap (UBL ↔ DFR)', alg: SITE_CORNER_ALG, auf: false },
  { id: 'bld-P', name: 'Parity — Ra-perm', alg: SITE_PARITY_ALG, auf: false },
];

export const GROUPS = {
  pll: { label: 'The 21 PLLs', cases: PLL_CASES.map((c) => ({ ...c, auf: true })) },
  bld: { label: 'BLD algorithms', cases: BLD_ALGS },
};

const randomU = (rnd) => {
  const k = Math.floor(rnd() * 4); // 0 = no AUF, 1 = U, 2 = U2, 3 = U'
  return k ? [{ base: 'U', amt: k }] : [];
};

/**
 * Builds a case to train.
 * @param {{alg:string, auf?:boolean}} entry
 * @param {{rnd?:()=>number, auf?:boolean}} [opts] auf: allows an AUF before and after (default: depends on the entry)
 * @returns {{start:Cube, solution:{base:string,amt:number}[], scramble:{base:string,amt:number}[], pre:any[], post:any[]}}
 *   start = cube to solve; solution = sequence to perform; scramble = what to do on a SOLVED cube to get start
 */
export function buildCase(entry, { rnd = Math.random, auf = entry.auf !== false } = {}) {
  const pre = auf ? randomU(rnd) : [];
  const post = auf ? randomU(rnd) : [];
  const solution = simplifyAlg([...pre, ...parseAlg(entry.alg), ...post]);
  const scramble = invertAlg(solution);
  return { entry, pre, post, solution, scramble, start: Cube.solved().apply(scramble) };
}

// ---------------------------------------------------------------- statistics

/**
 * Per-case statistics, in an injectable storage ({load():object, save(obj)}) to stay testable.
 * A trial = {ms, mistakes}. We keep the last 10 times.
 */
export class Stats {
  constructor(storage = { load: () => ({}), save: () => {} }) {
    this.storage = storage;
    this.data = storage.load() ?? {};
  }
  get(id) {
    return this.data[id] ?? { n: 0, best: null, recent: [], mistakes: 0, errTrials: 0 };
  }
  record(id, { ms, mistakes = 0 }) {
    const s = this.get(id);
    s.n += 1;
    s.mistakes += mistakes;
    if (mistakes) s.errTrials += 1;
    if (!mistakes && (s.best == null || ms < s.best)) s.best = ms; // a best time only counts if it is clean
    s.recent = [...s.recent, { ms, mistakes }].slice(-10);
    this.data[id] = s;
    this.storage.save(this.data);
    return s;
  }
  /** average of the recent clean times (ms), null if there are none */
  avg(id) {
    const clean = this.get(id).recent.filter((t) => !t.mistakes);
    return clean.length ? clean.reduce((a, t) => a + t.ms, 0) / clean.length : null;
  }
  reset() {
    this.data = {};
    this.storage.save(this.data);
  }
}

/** Picks a case among `ids`, favoring those never done, those with mistakes, and the slowest. */
export function pickCase(ids, stats, rnd = Math.random, lastId = null) {
  const pool = ids.length > 1 ? ids.filter((i) => i !== lastId) : ids;
  const avgs = pool.map((i) => stats.avg(i)).filter((a) => a != null);
  const mean = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : 0;
  const weight = (id) => {
    const s = stats.get(id);
    if (s.n === 0) return 4;
    const recentErr = s.recent.filter((t) => t.mistakes).length / s.recent.length;
    const a = stats.avg(id);
    const slow = a != null && mean ? Math.max(0, a / mean - 1) : 0;
    return 1 + 3 * recentErr + 2 * Math.min(slow, 2);
  };
  const total = pool.reduce((t, id) => t + weight(id), 0);
  let x = rnd() * total;
  for (const id of pool) { x -= weight(id); if (x <= 0) return id; }
  return pool[pool.length - 1];
}

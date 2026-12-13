// Entraînement : les 21 PLL et les algos du blind.
//
// Chaque cas est construit à partir de son algo : on part d'un cube résolu, on applique l'INVERSE de la
// séquence à faire, et l'utilisateur doit la refaire pour résoudre le cube. La séquence attendue peut
// commencer et finir par un tour de U (AUF) tiré au hasard, comme dans une vraie résolution.
//
// Les algos sont vérifiés par test/trainer.test.js (couche du haut seulement, aucune pièce retournée, forme du cycle
// attendue, et les 21 cas sont tous différents). Ils ne sont pas copiés d'un site : les noms viennent de ma
// mémoire, la permutation exacte de chaque cas est affichée dans l'application pour que tu puisses la comparer.

import { Cube, parseAlg, invertAlg, simplifyAlg } from './cube.js';
import { SITE_EDGE_ALG, SITE_CORNER_ALG, SITE_PARITY_ALG, USER_EDGE_ALG } from './presets.js';

/** forme attendue : longueurs des cycles d'arêtes / de coins (ex. Ua = un 3-cycle d'arêtes) */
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

/** Les algos du blind (ceux que le moteur utilise) : pas d'AUF, la séquence est toujours la même. */
export const BLD_ALGS = [
  { id: 'bld-T', name: "Échange d'arêtes — T-perm (UR ↔ UL)", alg: SITE_EDGE_ALG, auf: false },
  { id: 'bld-J', name: "Échange d'arêtes — J-perm (UR ↔ UF)", alg: USER_EDGE_ALG, auf: false },
  { id: 'bld-C', name: 'Échange de coins (UBL ↔ DFR)', alg: SITE_CORNER_ALG, auf: false },
  { id: 'bld-P', name: 'Parité — Ra-perm', alg: SITE_PARITY_ALG, auf: false },
];

export const GROUPS = {
  pll: { label: 'Les 21 PLL', cases: PLL_CASES.map((c) => ({ ...c, auf: true })) },
  bld: { label: 'Algos du blind', cases: BLD_ALGS },
};

const randomU = (rnd) => {
  const k = Math.floor(rnd() * 4); // 0 = pas d'AUF, 1 = U, 2 = U2, 3 = U'
  return k ? [{ base: 'U', amt: k }] : [];
};

/**
 * Construit un cas à entraîner.
 * @param {{alg:string, auf?:boolean}} entry
 * @param {{rnd?:()=>number, auf?:boolean}} [opts] auf : autorise un AUF avant et après (défaut : selon l'entrée)
 * @returns {{start:Cube, solution:{base:string,amt:number}[], scramble:{base:string,amt:number}[], pre:any[], post:any[]}}
 *   start = cube à résoudre ; solution = séquence à faire ; scramble = ce qu'il faut faire sur un cube RÉSOLU pour obtenir start
 */
export function buildCase(entry, { rnd = Math.random, auf = entry.auf !== false } = {}) {
  const pre = auf ? randomU(rnd) : [];
  const post = auf ? randomU(rnd) : [];
  const solution = simplifyAlg([...pre, ...parseAlg(entry.alg), ...post]);
  const scramble = invertAlg(solution);
  return { entry, pre, post, solution, scramble, start: Cube.solved().apply(scramble) };
}

// ---------------------------------------------------------------- statistiques

/**
 * Statistiques par cas, dans un stockage injectable ({load():object, save(obj)}) pour rester testable.
 * Un essai = {ms, mistakes}. On garde les 10 derniers temps.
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
    if (!mistakes && (s.best == null || ms < s.best)) s.best = ms; // un meilleur temps ne compte que s'il est propre
    s.recent = [...s.recent, { ms, mistakes }].slice(-10);
    this.data[id] = s;
    this.storage.save(this.data);
    return s;
  }
  /** moyenne des temps propres récents (ms), null s'il n'y en a pas */
  avg(id) {
    const clean = this.get(id).recent.filter((t) => !t.mistakes);
    return clean.length ? clean.reduce((a, t) => a + t.ms, 0) / clean.length : null;
  }
  reset() {
    this.data = {};
    this.storage.save(this.data);
  }
}

/** Tire un cas parmi `ids`, en favorisant ceux jamais faits, ceux avec erreurs, et les plus lents. */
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

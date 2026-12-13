// Simule ce qu'un cube connecté (GiiKER) RAPPORTE quand on fait un mouvement à la main.
// Le cube ne connaît que des tours de faces par rapport à ses centres :
//   - une face X            -> la face dont le centre est en X
//   - une double couche Xw  -> la face opposée (le reste est une rotation du cube entier)
//   - une tranche M / E / S -> les deux faces de part et d'autre, en sens opposés
import { FACES } from '../../src/cube.js';

const OPP = { U: 'D', D: 'U', L: 'R', R: 'L', F: 'B', B: 'F' };
const inv = (a) => (4 - a) % 4;

/** @returns {{base:string, amt:number}[]} mouvements de faces rapportés (repère des centres) */
export function reportedMoves(spatial, t) {
  const center = (f) => spatial.s[FACES.indexOf(f) * 9 + 4];
  const b = t.base;
  if (/^[UDLRFB]$/.test(b)) return [{ base: center(b), amt: t.amt }];
  if (/^[UDLRFB]w$/.test(b)) return [{ base: center(OPP[b[0]]), amt: t.amt }];
  if (b === 'M') return [{ base: center('R'), amt: t.amt }, { base: center('L'), amt: inv(t.amt) }];
  if (b === 'E') return [{ base: center('U'), amt: t.amt }, { base: center('D'), amt: inv(t.amt) }];
  if (b === 'S') return [{ base: center('B'), amt: t.amt }, { base: center('F'), amt: inv(t.amt) }];
  throw new Error(`mouvement non simulé : ${b}`);
}

/** Un cube physique : `spatial` = tel qu'on le tient, `core` = tel qu'il se rapporte (centres fixes). */
export class PhysicalCube {
  constructor(cube) { this.spatial = cube; this.core = cube.normalizeOrientation(); }
  /** Fait le mouvement à la main ; renvoie les mouvements de faces que le cube rapporte. */
  turn(t) {
    const reported = reportedMoves(this.spatial, t);
    this.spatial = this.spatial.apply([t]);
    this.core = this.core.apply(reported);
    return reported;
  }
}

// Simulates what a smart cube (GiiKER) REPORTS when a move is made by hand.
// The cube only knows face turns relative to its centers:
//   - a face X             -> the face whose center is at X
//   - a wide move Xw       -> the opposite face (the rest is a whole-cube rotation)
//   - a slice M / E / S    -> the two faces on either side, in opposite directions
import { FACES } from '../../src/cube.js';

const OPP = { U: 'D', D: 'U', L: 'R', R: 'L', F: 'B', B: 'F' };
const inv = (a) => (4 - a) % 4;

/** @returns {{base:string, amt:number}[]} reported face moves (centers' frame) */
export function reportedMoves(spatial, t) {
  const center = (f) => spatial.s[FACES.indexOf(f) * 9 + 4];
  const b = t.base;
  if (/^[UDLRFB]$/.test(b)) return [{ base: center(b), amt: t.amt }];
  if (/^[UDLRFB]w$/.test(b)) return [{ base: center(OPP[b[0]]), amt: t.amt }];
  if (b === 'M') return [{ base: center('R'), amt: t.amt }, { base: center('L'), amt: inv(t.amt) }];
  if (b === 'E') return [{ base: center('U'), amt: t.amt }, { base: center('D'), amt: inv(t.amt) }];
  if (b === 'S') return [{ base: center('B'), amt: t.amt }, { base: center('F'), amt: inv(t.amt) }];
  throw new Error(`move not simulated: ${b}`);
}

/** A physical cube: `spatial` = as it is held, `core` = as it reports itself (fixed centers). */
export class PhysicalCube {
  constructor(cube) { this.spatial = cube; this.core = cube.normalizeOrientation(); }
  /** Makes the move by hand; returns the face moves the cube reports. */
  turn(t) {
    const reported = reportedMoves(this.spatial, t);
    this.spatial = this.spatial.apply([t]);
    this.core = this.core.apply(reported);
    return reported;
  }
}

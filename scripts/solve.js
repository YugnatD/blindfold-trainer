#!/usr/bin/env node
// Usage : node scripts/solve.js "<mélange>" [--preset tPerm|jPerm] [--edge-buffer UF] [--corner-buffer UFR]
import { Cube } from '../src/cube.js';
import { BldSolver, formatPlan } from '../src/bld.js';
import { presets } from '../src/presets.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const presetName = opt('--preset') ?? 'tPerm';
const eb = opt('--edge-buffer'), cb = opt('--corner-buffer');
const scramble = args.join(' ').trim();
if (!scramble || !presets[presetName]) {
  console.error('Usage : node scripts/solve.js "<mélange>" [--preset tPerm|jPerm] [--edge-buffer UF] [--corner-buffer UFR]');
  process.exit(1);
}
const cfg = structuredClone(presets[presetName]);
if (eb) cfg.edges.buffer = eb;
if (cb) cfg.corners.buffer = cb;
const solver = new BldSolver(cfg);
console.log(`Preset ${presetName} — buffer arêtes ${solver.lettering.letter(solver.types.edge.bufferLoc)}, buffer coins ${solver.lettering.letter(solver.types.corner.bufferLoc)}`);
console.log(formatPlan(solver.plan(Cube.fromScramble(scramble))));

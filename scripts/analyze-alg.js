#!/usr/bin/env node
// Usage: node scripts/analyze-alg.js "<alg>"   -> tells which edges / corners the alg permutes or twists
import { describeAlg, formatDescription } from '../src/bld.js';

const alg = process.argv.slice(2).join(' ').trim();
if (!alg) { console.error('Usage: node scripts/analyze-alg.js "R U R\' U\'"'); process.exit(1); }
const d = describeAlg(alg);
console.log(formatDescription(d));
console.log(d.isPureSwap ? "→ a clean swap of a single pair of pieces." : "→ effect more complex than a simple swap (see above).");

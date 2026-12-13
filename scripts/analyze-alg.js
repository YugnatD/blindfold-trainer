#!/usr/bin/env node
// Usage : node scripts/analyze-alg.js "<algo>"   -> dit quelles arêtes / coins l'algo permute ou vrille
import { describeAlg, formatDescription } from '../src/bld.js';

const alg = process.argv.slice(2).join(' ').trim();
if (!alg) { console.error('Usage : node scripts/analyze-alg.js "R U R\' U\'"'); process.exit(1); }
const d = describeAlg(alg);
console.log(formatDescription(d));
console.log(d.isPureSwap ? "→ échange propre d'une seule paire de pièces." : "→ effet plus complexe qu'un simple échange (voir ci-dessus).");

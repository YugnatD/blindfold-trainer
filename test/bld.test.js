import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, FACE_MOVES, algToString } from '../src/cube.js';
import { BldSolver, describeAlg, memorize } from '../src/bld.js';
import { jperm, ufUfr, mesAlgos, tPerm, jPerm, presets, SITE_EDGE_ALG, SITE_CORNER_ALG, SITE_PARITY_ALG, USER_EDGE_ALG } from '../src/presets.js';
import { FACE_MOVES as FACES_ONLY } from '../src/cube.js';

// --- Exemples de https://jperm.net/bld (référence) ---
const EX1 = {
  scramble: "B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' B D R B2 D B' D' U",
  edges: 'QU SR NX IV PR DE', corners: 'MW QX MD UI VP', parity: false,
  // longueurs de mise en place de la page (nb de mouvements d'un côté)
  edgeSetupLen: { Q: 3, U: 2, S: 3, R: 1, N: 2, X: 1, I: 3, V: 2, P: 2, D: 0, E: 3 },
  cornerSetupLen: { M: 1, W: 1, Q: 2, X: 1, D: 1, U: 1, I: 2, V: 0, P: 2 },
};
const EX2 = {
  scramble: "U' L2 D' U R2 B' D' U' L2 B2 R' U' B' F' L U2 F R2 U'",
  edges: 'KD IE XO WJ HL QN X', corners: 'OU SC VN QI F', parity: true,
};

/** Impose les mêmes départs de nouveaux cycles que la page : on pioche la lettre attendue suivante. */
function oraclePicker(solver, type, pairs) {
  const expected = pairs.replace(/ /g, '').split('');
  return (cands, { locsSoFar }) => {
    const want = expected[locsSoFar.length];
    return cands.find((l) => solver.lettering.letter(l) === want) ?? cands[0];
  };
}
const planFor = (solver, ex) =>
  solver.plan(Cube.fromScramble(ex.scramble), {
    edges: { pickStart: oraclePicker(solver, 'edge', ex.edges) },
    corners: { pickStart: oraclePicker(solver, 'corner', ex.corners) },
  });

test('preset jperm : buffers et cibles de la page', () => {
  const s = new BldSolver(jperm);
  const L = (t, loc) => s.lettering.letter(loc);
  assert.equal(L('edge', s.types.edge.bufferLoc), 'B'); // sticker U de UR
  assert.equal(L('edge', s.types.edge.target), 'D'); // sticker U de UL
  assert.equal(L('corner', s.types.corner.bufferLoc), 'E'); // sticker L de UBL
  assert.equal(L('corner', s.types.corner.target), 'V'); // sticker D de DFR
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
});

for (const [name, ex] of [['exemple 1', EX1], ['exemple 2', EX2]]) {
  test(`jperm ${name} : mémo, parité et résolution identiques à la page`, () => {
    const s = new BldSolver(jperm);
    const plan = planFor(s, ex);
    assert.equal(plan.memo.edges.pairs, ex.edges);
    assert.equal(plan.memo.corners.pairs, ex.corners);
    assert.equal(plan.memo.parity, ex.parity);
    assert.deepEqual(plan.warnings, []);
    assert.ok(plan.verified, 'le plan doit résoudre le cube');
    assert.ok(plan.final.isSolvedOriented());
  });
}

test('jperm exemple 1 : mises en place aussi courtes que celles de la page', () => {
  const s = new BldSolver(jperm);
  const plan = planFor(s, EX1);
  for (const st of plan.steps) {
    const table = st.phase === 'edges' ? EX1.edgeSetupLen : EX1.cornerSetupLen;
    assert.ok(st.setup.length <= table[st.letter], `${st.phase} ${st.letter}: ${algToString(st.setup)}`);
  }
});

test('jperm exemple 1 : les mises en place de la page sont retrouvées (mouvements préférés)', () => {
  const s = new BldSolver(jperm);
  const plan = planFor(s, EX1);
  const got = Object.fromEntries(plan.steps.filter((x) => x.phase === 'edges').map((x) => [x.letter, algToString(x.setup)]));
  assert.equal(got.Q, "Lw' D L2");
  assert.equal(got.S, "Lw' D' L2");
  assert.equal(got.N, 'Dw L');
  assert.equal(got.E, "L Dw' L");
  // aucune mise en place d'arête n'utilise R/U/F/B
  for (const x of plan.steps.filter((x) => x.phase === 'edges')) assert.ok(!/[RUFB]/.test(algToString(x.setup).replace(/[LD]w/g, '')), x.letter);
});

test('l\'algo de parité de la page est retrouvé automatiquement (cas "auto")', () => {
  const s = new BldSolver({ ...jperm, parity: 'auto' });
  assert.equal(algToString(s.resolveParity()), SITE_PARITY_ALG);
});

test('preset UF / UFR : algos adaptés par rotation, plan vérifié', () => {
  const s = new BldSolver(ufUfr);
  assert.equal(s.lettering.letter(s.types.edge.bufferLoc), 'C'); // sticker U de UF
  assert.equal(s.lettering.letter(s.types.corner.bufferLoc), 'C'); // sticker U de UFR
  assert.notEqual(s.types.edge.rotation, '');
  assert.notEqual(s.types.corner.rotation, '');
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
});

test('plans vérifiés sur 150 mélanges aléatoires (jperm et UF/UFR)', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (const [name, cfg] of [['jperm', jperm], ['ufUfr', ufUfr], ['mesAlgos', mesAlgos], ['mesAlgos faces seules', { ...mesAlgos, setupBases: FACES_ONLY, maxSetupLength: 5 }]]) {
    const s = new BldSolver(cfg);
    let parityCases = 0, checked = 0, skipped = 0;
    for (let i = 0; i < 150; i++) {
      const moves = Array.from({ length: 25 }, () => FACE_MOVES[Math.floor(rnd() * 6)] + ['', '2', "'"][Math.floor(rnd() * 3)]);
      const plan = s.plan(Cube.fromScramble(moves.join(' ')));
      assert.ok(plan.verified, `${name} : ${moves.join(' ')}\n${plan.warnings.join('\n')}`);
      if (plan.memo.parity) parityCases++;
      checked++;
    }
    assert.ok(parityCases > 10, `${name} : cas de parité testés = ${parityCases}`);
    assert.equal(checked, 150, `${name} : tous les mélanges vérifiés (${skipped} ignorés)`);
  }
});

test('describeAlg : ce que font les algos de la page', () => {
  const e = describeAlg(SITE_EDGE_ALG);
  assert.deepEqual(e.edges.map((c) => [...c.pieces].sort()), [['UL', 'UR']]);
  assert.deepEqual(e.corners.map((c) => [...c.pieces].sort()), [['UBR', 'UFR']]);
  const c = describeAlg(SITE_CORNER_ALG);
  assert.deepEqual(c.corners.map((x) => [...x.pieces].sort()), [['DFR', 'UBL']]);
  assert.deepEqual(c.edges.map((x) => [...x.pieces].sort()), [['UB', 'UL']]);
  const p = describeAlg(SITE_PARITY_ALG);
  assert.deepEqual(p.corners.map((x) => [...x.pieces].sort()), [['UBR', 'UFR']]);
  assert.deepEqual(p.edges.map((x) => [...x.pieces].sort()), [['UB', 'UL']]);
});

test('algo incompatible avec le buffer : erreur claire', () => {
  assert.throws(
    () => new BldSolver({ ...jperm, edges: { buffer: 'UR', alg: "R U R' U'", adapt: false } }),
    /n'est pas un échange valide|ne peut pas servir/,
  );
});

test('lettrage configurable', () => {
  // on échange les lettres de deux emplacements d'arêtes : la lettre du buffer change
  const s = new BldSolver({ ...jperm, lettering: { edges: { B: 'UL', D: 'UR' } } });
  assert.equal(s.lettering.letter(s.types.edge.bufferLoc), 'D');
});

test('cube déjà résolu / une seule pièce vrillée', () => {
  const s = new BldSolver(jperm);
  const solved = s.plan(Cube.solved());
  assert.equal(solved.memo.edges.letters.length + solved.memo.corners.letters.length, 0);
  assert.ok(solved.verified);
  const m = memorize(Cube.fromScramble("R U R' U R U2 R'"), 'corner', s.types.corner.bufferLoc, s.lettering);
  assert.ok(m.letters.length > 0);
});

test('mes algos : Jb buffer UF (cible UR), coins buffer UBL (cible DFR), parité = Ra de la page', () => {
  assert.equal(USER_EDGE_ALG, "R U R' F' R U R' U' R' F R2 U' R' U'");
  const s = new BldSolver(mesAlgos);
  const L = (t, loc) => s.lettering.letter(loc);
  assert.equal(L('edge', s.types.edge.bufferLoc), 'C'); // sticker U de UF
  assert.equal(L('edge', s.types.edge.target), 'B'); // sticker U de UR
  assert.equal(s.types.edge.rotation, '', 'aucune rotation : tes algos tels quels');
  assert.equal(L('corner', s.types.corner.bufferLoc), 'E'); // sticker L de UBL
  assert.equal(L('corner', s.types.corner.target), 'V'); // sticker D de DFR
  assert.equal(s.types.corner.rotation, '');
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
  // la parité "auto" retrouve exactement Ra : elle annule les effets de bord de Jb (coins UBR/UFR) et des coins (arêtes UB/UL)
  const auto = new BldSolver({ ...mesAlgos, parity: 'auto' });
  assert.equal(algToString(auto.resolveParity()), SITE_PARITY_ALG);
});

test('mes algos : le buffer de coins UFR est refusé avec un message clair (ta formule échange UBL et DFR)', () => {
  assert.throws(
    () => new BldSolver({ ...mesAlgos, corners: { ...mesAlgos.corners, buffer: 'UFR', adapt: false } }),
    /n'est pas un échange valide/,
  );
});

test('mes algos : toutes les mises en place sont en mouvements standard (aucune double couche, tranche ou rotation)', () => {
  const s = new BldSolver(mesAlgos);
  for (const type of ['edge', 'corner']) {
    for (const [loc, v] of s.types[type].setups) {
      assert.match(algToString(v.setup), /^([UDLRFB](2|')?( |$))*$/, `${type} ${s.lettering.letter(loc)} : ${algToString(v.setup)}`);
      assert.ok(v.setup.length <= 5);
    }
  }
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
});

test('buffer retourné / vrillé sur place : pas de fausse alerte, et le plan résout quand même le cube', () => {
  // mélange de l'utilisateur : la pièce UF (buffer des arêtes) et la pièce UBL (buffer des coins) sont en place mais mal orientées
  const cube = Cube.fromScramble("D2 L' B2 D L2 F D L D R' U2 D' L2 D F B L' R2 U R L' B'");
  const s = new BldSolver(mesAlgos);
  const plan = s.plan(cube);
  assert.equal(plan.memo.edges.cycles[0].letters.length, 0, 'rien à mémoriser depuis le buffer des arêtes');
  assert.equal(plan.memo.corners.cycles[0].letters.length, 0, 'rien à mémoriser depuis le buffer des coins');
  assert.deepEqual(plan.warnings, []);
  assert.ok(plan.verified);
});

test('préréglages de l\'application : T-Perm et J-Perm, et rien d\'autre', () => {
  assert.deepEqual(Object.keys(presets), ['tPerm', 'jPerm']);
});

for (const [name, preset, target] of [['T-Perm', tPerm, 'D'], ['J-Perm', jPerm, 'C']]) {
  test(`${name} : buffer UR, mises en place en L D M E (arêtes) et D F R (coins), sans double couche`, () => {
    const s = new BldSolver(preset);
    assert.equal(s.lettering.letter(s.types.edge.bufferLoc), 'B'); // sticker U de UR
    assert.equal(s.lettering.letter(s.types.edge.target), target);
    assert.equal(s.lettering.letter(s.types.corner.bufferLoc), 'E');
    assert.equal(s.lettering.letter(s.types.corner.target), 'V');
    assert.deepEqual(s.unreachable, { edge: [], corner: [] });
    for (const [loc, v] of s.types.edge.setups) {
      assert.match(algToString(v.setup), /^([LDME](2|')?( |$))*$/, `arête ${s.lettering.letter(loc)} : ${algToString(v.setup)}`);
      assert.ok(v.setup.length <= 4);
    }
    for (const [loc, v] of s.types.corner.setups) {
      assert.match(algToString(v.setup), /^([DFR](2|')?( |$))*$/, `coin ${s.lettering.letter(loc)} : ${algToString(v.setup)}`);
    }
  });

  test(`${name} : plans vérifiés sur 150 mélanges aléatoires, parité comprise`, () => {
    const s = new BldSolver(preset);
    let seed = 21, parity = 0;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 150; i++) {
      const moves = Array.from({ length: 25 }, () => FACE_MOVES[Math.floor(rnd() * 6)] + ['', '2', "'"][Math.floor(rnd() * 3)]);
      const plan = s.plan(Cube.fromScramble(moves.join(' ')));
      assert.ok(plan.verified, moves.join(' '));
      assert.deepEqual(plan.warnings, []);
      if (plan.memo.parity) parity++;
    }
    assert.ok(parity > 30);
  });
}

test('T-Perm : une arête posée sur la face du bas arrive à la cible avec L2', () => {
  const s = new BldSolver(tPerm);
  const setup = (letter) => algToString(s.types.edge.setups.get(s.lettering.locOf.edge[letter]).setup);
  assert.equal(setup('X'), 'L2'); // DL
  assert.equal(setup('U'), "D' L2"); // DF
  assert.equal(setup('V'), 'D2 L2'); // DR
  assert.equal(setup('W'), 'D L2'); // DB
  assert.equal(setup('D'), ''); // la cible elle-même
});

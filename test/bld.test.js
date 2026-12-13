import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, FACE_MOVES, algToString } from '../src/cube.js';
import { BldSolver, describeAlg, memorize } from '../src/bld.js';
import { jperm, ufUfr, userAlgs, tPerm, jPerm, presets, SITE_EDGE_ALG, SITE_CORNER_ALG, SITE_PARITY_ALG, USER_EDGE_ALG } from '../src/presets.js';
import { FACE_MOVES as FACES_ONLY } from '../src/cube.js';

// --- Examples from https://jperm.net/bld (reference) ---
const EX1 = {
  scramble: "B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' B D R B2 D B' D' U",
  edges: 'QU SR NX IV PR DE', corners: 'MW QX MD UI VP', parity: false,
  // setup lengths from the page (number of moves on one side)
  edgeSetupLen: { Q: 3, U: 2, S: 3, R: 1, N: 2, X: 1, I: 3, V: 2, P: 2, D: 0, E: 3 },
  cornerSetupLen: { M: 1, W: 1, Q: 2, X: 1, D: 1, U: 1, I: 2, V: 0, P: 2 },
};
const EX2 = {
  scramble: "U' L2 D' U R2 B' D' U' L2 B2 R' U' B' F' L U2 F R2 U'",
  edges: 'KD IE XO WJ HL QN X', corners: 'OU SC VN QI F', parity: true,
};

/** Forces the same new-cycle starts as the page: we pick the next expected letter. */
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

test('jperm preset: buffers and targets from the page', () => {
  const s = new BldSolver(jperm);
  const L = (t, loc) => s.lettering.letter(loc);
  assert.equal(L('edge', s.types.edge.bufferLoc), 'B'); // U sticker of UR
  assert.equal(L('edge', s.types.edge.target), 'D'); // U sticker of UL
  assert.equal(L('corner', s.types.corner.bufferLoc), 'E'); // L sticker of UBL
  assert.equal(L('corner', s.types.corner.target), 'V'); // D sticker of DFR
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
});

for (const [name, ex] of [['example 1', EX1], ['example 2', EX2]]) {
  test(`jperm ${name}: memo, parity and solution identical to the page`, () => {
    const s = new BldSolver(jperm);
    const plan = planFor(s, ex);
    assert.equal(plan.memo.edges.pairs, ex.edges);
    assert.equal(plan.memo.corners.pairs, ex.corners);
    assert.equal(plan.memo.parity, ex.parity);
    assert.deepEqual(plan.warnings, []);
    assert.ok(plan.verified, 'the plan must solve the cube');
    assert.ok(plan.final.isSolvedOriented());
  });
}

test('jperm example 1: setups as short as the page\'s', () => {
  const s = new BldSolver(jperm);
  const plan = planFor(s, EX1);
  for (const st of plan.steps) {
    const table = st.phase === 'edges' ? EX1.edgeSetupLen : EX1.cornerSetupLen;
    assert.ok(st.setup.length <= table[st.letter], `${st.phase} ${st.letter}: ${algToString(st.setup)}`);
  }
});

test('jperm example 1: the page\'s setups are found again (preferred moves)', () => {
  const s = new BldSolver(jperm);
  const plan = planFor(s, EX1);
  const got = Object.fromEntries(plan.steps.filter((x) => x.phase === 'edges').map((x) => [x.letter, algToString(x.setup)]));
  assert.equal(got.Q, "Lw' D L2");
  assert.equal(got.S, "Lw' D' L2");
  assert.equal(got.N, 'Dw L');
  assert.equal(got.E, "L Dw' L");
  // no edge setup uses R/U/F/B
  for (const x of plan.steps.filter((x) => x.phase === 'edges')) assert.ok(!/[RUFB]/.test(algToString(x.setup).replace(/[LD]w/g, '')), x.letter);
});

test('the page\'s parity alg is found automatically ("auto" case)', () => {
  const s = new BldSolver({ ...jperm, parity: 'auto' });
  assert.equal(algToString(s.resolveParity()), SITE_PARITY_ALG);
});

test('UF / UFR preset: algs adapted by rotation, plan verified', () => {
  const s = new BldSolver(ufUfr);
  assert.equal(s.lettering.letter(s.types.edge.bufferLoc), 'C'); // U sticker of UF
  assert.equal(s.lettering.letter(s.types.corner.bufferLoc), 'C'); // U sticker of UFR
  assert.notEqual(s.types.edge.rotation, '');
  assert.notEqual(s.types.corner.rotation, '');
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
});

test('plans verified on 150 random scrambles (jperm and UF/UFR)', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (const [name, cfg] of [['jperm', jperm], ['ufUfr', ufUfr], ['userAlgs', userAlgs], ['userAlgs faces only', { ...userAlgs, setupBases: FACES_ONLY, maxSetupLength: 5 }]]) {
    const s = new BldSolver(cfg);
    let parityCases = 0, checked = 0, skipped = 0;
    for (let i = 0; i < 150; i++) {
      const moves = Array.from({ length: 25 }, () => FACE_MOVES[Math.floor(rnd() * 6)] + ['', '2', "'"][Math.floor(rnd() * 3)]);
      const plan = s.plan(Cube.fromScramble(moves.join(' ')));
      assert.ok(plan.verified, `${name}: ${moves.join(' ')}\n${plan.warnings.join('\n')}`);
      if (plan.memo.parity) parityCases++;
      checked++;
    }
    assert.ok(parityCases > 10, `${name}: parity cases tested = ${parityCases}`);
    assert.equal(checked, 150, `${name}: all scrambles verified (${skipped} skipped)`);
  }
});

test('describeAlg: what the page\'s algs do', () => {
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

test('alg incompatible with the buffer: clear error', () => {
  assert.throws(
    () => new BldSolver({ ...jperm, edges: { buffer: 'UR', alg: "R U R' U'", adapt: false } }),
    /is not a valid swap|cannot be used as a swap/,
  );
});

test('configurable lettering', () => {
  // we swap the letters of two edge positions: the buffer's letter changes
  const s = new BldSolver({ ...jperm, lettering: { edges: { B: 'UL', D: 'UR' } } });
  assert.equal(s.lettering.letter(s.types.edge.bufferLoc), 'D');
});

test('already solved cube / a single twisted piece', () => {
  const s = new BldSolver(jperm);
  const solved = s.plan(Cube.solved());
  assert.equal(solved.memo.edges.letters.length + solved.memo.corners.letters.length, 0);
  assert.ok(solved.verified);
  const m = memorize(Cube.fromScramble("R U R' U R U2 R'"), 'corner', s.types.corner.bufferLoc, s.lettering);
  assert.ok(m.letters.length > 0);
});

test('my algs: Jb with buffer UF (target UR), corners with buffer UBL (target DFR), parity = the page\'s Ra', () => {
  assert.equal(USER_EDGE_ALG, "R U R' F' R U R' U' R' F R2 U' R' U'");
  const s = new BldSolver(userAlgs);
  const L = (t, loc) => s.lettering.letter(loc);
  assert.equal(L('edge', s.types.edge.bufferLoc), 'C'); // U sticker of UF
  assert.equal(L('edge', s.types.edge.target), 'B'); // U sticker of UR
  assert.equal(s.types.edge.rotation, '', 'no rotation: your algs as they are');
  assert.equal(L('corner', s.types.corner.bufferLoc), 'E'); // L sticker of UBL
  assert.equal(L('corner', s.types.corner.target), 'V'); // D sticker of DFR
  assert.equal(s.types.corner.rotation, '');
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
  // "auto" parity finds exactly Ra: it cancels the side effects of Jb (corners UBR/UFR) and of the corners (edges UB/UL)
  const auto = new BldSolver({ ...userAlgs, parity: 'auto' });
  assert.equal(algToString(auto.resolveParity()), SITE_PARITY_ALG);
});

test('my algs: the UFR corner buffer is rejected with a clear message (your formula swaps UBL and DFR)', () => {
  assert.throws(
    () => new BldSolver({ ...userAlgs, corners: { ...userAlgs.corners, buffer: 'UFR', adapt: false } }),
    /is not a valid swap/,
  );
});

test('my algs: all setups use standard moves (no wide move, slice or rotation)', () => {
  const s = new BldSolver(userAlgs);
  for (const type of ['edge', 'corner']) {
    for (const [loc, v] of s.types[type].setups) {
      assert.match(algToString(v.setup), /^([UDLRFB](2|')?( |$))*$/, `${type} ${s.lettering.letter(loc)}: ${algToString(v.setup)}`);
      assert.ok(v.setup.length <= 5);
    }
  }
  assert.deepEqual(s.unreachable, { edge: [], corner: [] });
});

test('buffer flipped / twisted in place: no false alarm, and the plan still solves the cube', () => {
  // the user's scramble: the UF piece (edge buffer) and the UBL piece (corner buffer) are in place but misoriented
  const cube = Cube.fromScramble("D2 L' B2 D L2 F D L D R' U2 D' L2 D F B L' R2 U R L' B'");
  const s = new BldSolver(userAlgs);
  const plan = s.plan(cube);
  assert.equal(plan.memo.edges.cycles[0].letters.length, 0, 'nothing to memorize from the edge buffer');
  assert.equal(plan.memo.corners.cycles[0].letters.length, 0, 'nothing to memorize from the corner buffer');
  assert.deepEqual(plan.warnings, []);
  assert.ok(plan.verified);
});

test('app presets: T-Perm and J-Perm, and nothing else', () => {
  assert.deepEqual(Object.keys(presets), ['tPerm', 'jPerm']);
});

for (const [name, preset, target] of [['T-Perm', tPerm, 'D'], ['J-Perm', jPerm, 'C']]) {
  test(`${name}: buffer UR, setups in L D M E (edges) and D F R (corners), no wide moves`, () => {
    const s = new BldSolver(preset);
    assert.equal(s.lettering.letter(s.types.edge.bufferLoc), 'B'); // U sticker of UR
    assert.equal(s.lettering.letter(s.types.edge.target), target);
    assert.equal(s.lettering.letter(s.types.corner.bufferLoc), 'E');
    assert.equal(s.lettering.letter(s.types.corner.target), 'V');
    assert.deepEqual(s.unreachable, { edge: [], corner: [] });
    for (const [loc, v] of s.types.edge.setups) {
      assert.match(algToString(v.setup), /^([LDME](2|')?( |$))*$/, `edge ${s.lettering.letter(loc)}: ${algToString(v.setup)}`);
      assert.ok(v.setup.length <= 4);
    }
    for (const [loc, v] of s.types.corner.setups) {
      assert.match(algToString(v.setup), /^([DFR](2|')?( |$))*$/, `corner ${s.lettering.letter(loc)}: ${algToString(v.setup)}`);
    }
  });

  test(`${name}: plans verified on 150 random scrambles, parity included`, () => {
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

test('T-Perm: an edge placed on the bottom face reaches the target with L2', () => {
  const s = new BldSolver(tPerm);
  const setup = (letter) => algToString(s.types.edge.setups.get(s.lettering.locOf.edge[letter]).setup);
  assert.equal(setup('X'), 'L2'); // DL
  assert.equal(setup('U'), "D' L2"); // DF
  assert.equal(setup('V'), 'D2 L2'); // DR
  assert.equal(setup('W'), 'D L2'); // DB
  assert.equal(setup('D'), ''); // the target itself
});

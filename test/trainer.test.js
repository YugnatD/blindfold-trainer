import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, parseAlg, algToString, algPerm, invertAlg } from '../src/cube.js';
import { describeAlg } from '../src/bld.js';
import { PLL_CASES, BLD_ALGS, GROUPS, buildCase, Stats, pickCase } from '../src/trainer.js';

const seeded = (seed) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

test('the 21 PLLs: top layer only, no flipped piece, fixed centers, expected cycle shape', () => {
  assert.equal(PLL_CASES.length, 21);
  for (const c of PLL_CASES) {
    const d = describeAlg(c.alg);
    const all = [...d.edges, ...d.corners];
    assert.ok(!d.centersMoved, `${c.id}: centers moved`);
    assert.ok(all.every((x) => x.pieces.every((p) => p.includes('U'))), `${c.id}: touches another layer`);
    assert.ok(all.every((x) => x.shifts.every((s) => s === 0)), `${c.id}: flips pieces`);
    const lens = (l) => l.map((x) => x.pieces.length).sort().join(',');
    assert.equal(lens(d.edges), c.shape.e.slice().sort().join(','), `${c.id}: edges`);
    assert.equal(lens(d.corners), c.shape.c.slice().sort().join(','), `${c.id}: corners`);
  }
});

test('the 21 PLLs are 21 DIFFERENT cases (up to an AUF before/after): no duplicate, none missing', () => {
  const U = (k) => (k ? [{ base: 'U', amt: k }] : []);
  const classOf = (alg) => {
    let best = null;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
      const key = algPerm([...U(a), ...parseAlg(alg), ...U(b)]).join(',');
      if (best === null || key < best) best = key;
    }
    return best;
  };
  const classes = new Map();
  for (const c of PLL_CASES) {
    const k = classOf(c.alg);
    assert.ok(!classes.has(k), `${c.id} is the same case as ${classes.get(k)}`);
    classes.set(k, c.id);
  }
  assert.equal(classes.size, 21);
  assert.equal(new Set(PLL_CASES.map((c) => c.id)).size, 21, 'unique identifiers');
});

test('every PLL is a REAL PLL: no partial permutation of the top layer, it does solve the cube', () => {
  for (const c of PLL_CASES) {
    // the alg alone, applied to its starting state, exactly solves the cube (with the centers in place)
    const start = Cube.solved().apply(invertAlg(parseAlg(c.alg)));
    assert.ok(start.apply(c.alg).isSolvedOriented(), c.id);
    assert.ok(!start.isSolved(), `${c.id}: the starting case must not be solved`);
    // only the top layer is touched: the whole bottom face + the two bottom rows of each side stay solved
    const f = start.toFacelets(), ok = Cube.solved().toFacelets();
    assert.equal(f.slice(27, 36), ok.slice(27, 36), `${c.id}: bottom face intact`);
    for (const side of [9, 18, 36, 45]) assert.equal(f.slice(side + 3, side + 9), ok.slice(side + 3, side + 9), `${c.id}: bottom rows of the sides intact`);
  }
});

test('BLD algs: they are indeed the engine\'s (T-perm, J-perm, corner formula, Ra parity)', () => {
  assert.deepEqual(BLD_ALGS.map((a) => a.id), ['bld-T', 'bld-J', 'bld-C', 'bld-P']);
  const corner = describeAlg(BLD_ALGS.find((a) => a.id === 'bld-C').alg);
  assert.deepEqual(corner.corners.map((c) => [...c.pieces].sort()), [['DFR', 'UBL']]);
  assert.deepEqual(Object.keys(GROUPS), ['pll', 'bld']);
});

test('buildCase: the expected sequence solves the case, with or without AUF', () => {
  const rnd = seeded(5);
  for (const entry of [...GROUPS.pll.cases, ...GROUPS.bld.cases]) {
    for (let i = 0; i < 6; i++) {
      const k = buildCase(entry, { rnd });
      assert.ok(k.start.apply(k.solution).isSolvedOriented(), `${entry.id} : ${algToString(k.solution)}`);
      assert.equal(k.start.toFacelets(), Cube.solved().apply(k.scramble).toFacelets());
      assert.ok(!k.start.isSolved());
    }
  }
});

test('buildCase: the AUF is random for PLLs, never for BLD algs', () => {
  const rnd = seeded(9);
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const k = buildCase(GROUPS.pll.cases[3], { rnd }); // Ua
    seen.add(`${algToString(k.pre)}|${algToString(k.post)}`);
  }
  assert.ok(seen.size >= 8, `AUF variety: ${seen.size}`);
  for (const entry of GROUPS.bld.cases) {
    const k = buildCase(entry, { rnd });
    assert.deepEqual([k.pre, k.post], [[], []]);
    assert.equal(algToString(k.solution), algToString(parseAlg(entry.alg)));
  }
  // explicit option
  const none = buildCase(GROUPS.pll.cases[0], { rnd, auf: false });
  assert.equal(algToString(none.solution), algToString(parseAlg(GROUPS.pll.cases[0].alg)));
});

test('Stats: times, mistakes, best clean time, last 10 trials, reset, persistence', () => {
  let saved = null;
  const st = new Stats({ load: () => ({}), save: (d) => { saved = JSON.parse(JSON.stringify(d)); } });
  assert.equal(st.get('T').n, 0);
  st.record('T', { ms: 5000 });
  st.record('T', { ms: 3000 });
  st.record('T', { ms: 1000, mistakes: 2 }); // fast but with mistakes: not a record
  assert.equal(st.get('T').n, 3);
  assert.equal(st.get('T').best, 3000);
  assert.equal(st.get('T').mistakes, 2);
  assert.equal(st.avg('T'), 4000, 'average of clean times only');
  for (let i = 0; i < 15; i++) st.record('T', { ms: 2000 });
  assert.equal(st.get('T').recent.length, 10);
  assert.equal(saved.T.n, 18, 'saved');
  const again = new Stats({ load: () => saved, save: () => {} });
  assert.equal(again.get('T').n, 18);
  st.reset();
  assert.equal(st.get('T').n, 0);
  assert.deepEqual(saved, {});
});

test('pickCase: favors cases never done, those with mistakes and the slow ones; avoids repeating the last one', () => {
  const st = new Stats();
  const ids = ['A', 'B', 'C', 'D'];
  for (let i = 0; i < 5; i++) { st.record('A', { ms: 2000 }); st.record('B', { ms: 2100 }); }
  st.record('C', { ms: 9000 }); st.record('C', { ms: 9000 }); // C is slow
  // D has never been done
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  const rnd = seeded(1);
  for (let i = 0; i < 4000; i++) counts[pickCase(ids, st, rnd)]++;
  assert.ok(counts.D > counts.A * 2, `never-done favored: ${JSON.stringify(counts)}`);
  assert.ok(counts.C > counts.A, `slow favored: ${JSON.stringify(counts)}`);
  for (let i = 0; i < 200; i++) assert.notEqual(pickCase(ids, st, rnd, 'D'), 'D', 'does not repeat the last one');
  assert.equal(pickCase(['X'], st, rnd, 'X'), 'X', 'a single case: we repeat it');
  // recent mistakes -> more frequent
  const st2 = new Stats();
  for (let i = 0; i < 5; i++) { st2.record('A', { ms: 2000 }); st2.record('B', { ms: 2000, mistakes: 1 }); }
  const c2 = { A: 0, B: 0 };
  for (let i = 0; i < 3000; i++) c2[pickCase(['A', 'B'], st2, rnd)]++;
  assert.ok(c2.B > c2.A, JSON.stringify(c2));
});

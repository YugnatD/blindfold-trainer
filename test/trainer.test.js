import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, parseAlg, algToString, algPerm, invertAlg } from '../src/cube.js';
import { describeAlg } from '../src/bld.js';
import { PLL_CASES, BLD_ALGS, GROUPS, buildCase, Stats, pickCase } from '../src/trainer.js';

const seeded = (seed) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

test('les 21 PLL : couche du haut seulement, aucune pièce retournée, centres fixes, forme du cycle attendue', () => {
  assert.equal(PLL_CASES.length, 21);
  for (const c of PLL_CASES) {
    const d = describeAlg(c.alg);
    const all = [...d.edges, ...d.corners];
    assert.ok(!d.centersMoved, `${c.id} : centres déplacés`);
    assert.ok(all.every((x) => x.pieces.every((p) => p.includes('U'))), `${c.id} : touche une autre couche`);
    assert.ok(all.every((x) => x.shifts.every((s) => s === 0)), `${c.id} : retourne des pièces`);
    const lens = (l) => l.map((x) => x.pieces.length).sort().join(',');
    assert.equal(lens(d.edges), c.shape.e.slice().sort().join(','), `${c.id} : arêtes`);
    assert.equal(lens(d.corners), c.shape.c.slice().sort().join(','), `${c.id} : coins`);
  }
});

test('les 21 PLL sont 21 cas DIFFÉRENTS (à un AUF avant/après près) : aucun doublon, aucun oublié', () => {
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
    assert.ok(!classes.has(k), `${c.id} est le même cas que ${classes.get(k)}`);
    classes.set(k, c.id);
  }
  assert.equal(classes.size, 21);
  assert.equal(new Set(PLL_CASES.map((c) => c.id)).size, 21, 'identifiants uniques');
});

test('chaque PLL est un VRAI PLL : pas de permutation partielle de la couche du haut, résout bien le cube', () => {
  for (const c of PLL_CASES) {
    // l'algo seul, appliqué à son état de départ, résout exactement le cube (avec les centres en place)
    const start = Cube.solved().apply(invertAlg(parseAlg(c.alg)));
    assert.ok(start.apply(c.alg).isSolvedOriented(), c.id);
    assert.ok(!start.isSolved(), `${c.id} : le cas de départ ne doit pas être résolu`);
    // seule la couche du haut est touchée : face du bas entière + deux rangées du bas de chaque côté restent résolues
    const f = start.toFacelets(), ok = Cube.solved().toFacelets();
    assert.equal(f.slice(27, 36), ok.slice(27, 36), `${c.id} : face du bas intacte`);
    for (const side of [9, 18, 36, 45]) assert.equal(f.slice(side + 3, side + 9), ok.slice(side + 3, side + 9), `${c.id} : rangées du bas des côtés intactes`);
  }
});

test('algos du blind : ce sont bien ceux du moteur (T-perm, J-perm, formule des coins, parité Ra)', () => {
  assert.deepEqual(BLD_ALGS.map((a) => a.id), ['bld-T', 'bld-J', 'bld-C', 'bld-P']);
  const corner = describeAlg(BLD_ALGS.find((a) => a.id === 'bld-C').alg);
  assert.deepEqual(corner.corners.map((c) => [...c.pieces].sort()), [['DFR', 'UBL']]);
  assert.deepEqual(Object.keys(GROUPS), ['pll', 'bld']);
});

test('buildCase : la séquence attendue résout le cas, avec ou sans AUF', () => {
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

test('buildCase : l\'AUF est tiré au hasard pour les PLL, jamais pour les algos du blind', () => {
  const rnd = seeded(9);
  const seen = new Set();
  for (let i = 0; i < 60; i++) {
    const k = buildCase(GROUPS.pll.cases[3], { rnd }); // Ua
    seen.add(`${algToString(k.pre)}|${algToString(k.post)}`);
  }
  assert.ok(seen.size >= 8, `variété d'AUF : ${seen.size}`);
  for (const entry of GROUPS.bld.cases) {
    const k = buildCase(entry, { rnd });
    assert.deepEqual([k.pre, k.post], [[], []]);
    assert.equal(algToString(k.solution), algToString(parseAlg(entry.alg)));
  }
  // option explicite
  const none = buildCase(GROUPS.pll.cases[0], { rnd, auf: false });
  assert.equal(algToString(none.solution), algToString(parseAlg(GROUPS.pll.cases[0].alg)));
});

test('Stats : temps, erreurs, meilleur temps propre, 10 derniers essais, remise à zéro, persistance', () => {
  let saved = null;
  const st = new Stats({ load: () => ({}), save: (d) => { saved = JSON.parse(JSON.stringify(d)); } });
  assert.equal(st.get('T').n, 0);
  st.record('T', { ms: 5000 });
  st.record('T', { ms: 3000 });
  st.record('T', { ms: 1000, mistakes: 2 }); // rapide mais avec erreurs : pas un record
  assert.equal(st.get('T').n, 3);
  assert.equal(st.get('T').best, 3000);
  assert.equal(st.get('T').mistakes, 2);
  assert.equal(st.avg('T'), 4000, 'moyenne des temps propres seulement');
  for (let i = 0; i < 15; i++) st.record('T', { ms: 2000 });
  assert.equal(st.get('T').recent.length, 10);
  assert.equal(saved.T.n, 18, 'sauvegardé');
  const again = new Stats({ load: () => saved, save: () => {} });
  assert.equal(again.get('T').n, 18);
  st.reset();
  assert.equal(st.get('T').n, 0);
  assert.deepEqual(saved, {});
});

test('pickCase : favorise les cas jamais faits, ceux avec erreurs et les lents ; évite de répéter le dernier', () => {
  const st = new Stats();
  const ids = ['A', 'B', 'C', 'D'];
  for (let i = 0; i < 5; i++) { st.record('A', { ms: 2000 }); st.record('B', { ms: 2100 }); }
  st.record('C', { ms: 9000 }); st.record('C', { ms: 9000 }); // C est lent
  // D n'a jamais été fait
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  const rnd = seeded(1);
  for (let i = 0; i < 4000; i++) counts[pickCase(ids, st, rnd)]++;
  assert.ok(counts.D > counts.A * 2, `jamais fait favorisé : ${JSON.stringify(counts)}`);
  assert.ok(counts.C > counts.A, `lent favorisé : ${JSON.stringify(counts)}`);
  for (let i = 0; i < 200; i++) assert.notEqual(pickCase(ids, st, rnd, 'D'), 'D', 'ne répète pas le dernier');
  assert.equal(pickCase(['X'], st, rnd, 'X'), 'X', 'un seul cas : on le répète');
  // erreurs récentes -> plus fréquent
  const st2 = new Stats();
  for (let i = 0; i < 5; i++) { st2.record('A', { ms: 2000 }); st2.record('B', { ms: 2000, mistakes: 1 }); }
  const c2 = { A: 0, B: 0 };
  for (let i = 0; i < 3000; i++) c2[pickCase(['A', 'B'], st2, rnd)]++;
  assert.ok(c2.B > c2.A, JSON.stringify(c2));
});

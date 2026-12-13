import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, parseAlg, algToString } from '../src/cube.js';
import { Tracker } from '../src/tracker.js';
import { BldSolver } from '../src/bld.js';
import { jperm, tPerm, jPerm } from '../src/presets.js';
import { PhysicalCube, reportedMoves } from './helpers/physical.js';

const quarters = (alg) => parseAlg(alg).flatMap((m) => (m.amt === 2 ? [{ base: m.base, amt: 1 }, { base: m.base, amt: 1 }] : [m]));
const mk = (alg, start = Cube.solved()) => new Tracker(start, parseAlg(alg).map((m, i) => ({ ...m, tag: i })));

test('suit une séquence correcte jusqu\'au bout', () => {
  const t = mk("R U R' U' L2 D");
  const out = quarters("R U R' U' L2 D").map((m) => t.move(m));
  assert.deepEqual(out.slice(0, -1).every((s) => s === 'ok'), true);
  assert.equal(out.at(-1), 'done');
  assert.ok(t.done);
});

test('un demi-tour est accepté dans les deux sens', () => {
  for (const seq of [['R', 'R'], ["R'", "R'"]]) {
    const t = mk('R2 U');
    assert.equal(t.progress.tokensDone, 0);
    t.move(seq[0]);
    assert.deepEqual(t.progress, { tokensDone: 0, partial: true });
    assert.equal(t.move(seq[1]), 'ok');
    assert.equal(t.progress.tokensDone, 1);
    assert.equal(t.move('U'), 'done');
  }
});

test('mauvais mouvement : détecté, correction = inverse, retour sur la voie', () => {
  const t = mk("R U R'");
  assert.equal(t.move('R'), 'ok');
  assert.equal(t.move('F'), 'wrong');
  assert.equal(algToString(t.correction), "F'");
  assert.equal(t.move('L'), 'wrong');
  assert.equal(algToString(t.correction), "L' F'");
  assert.equal(t.move("L'"), 'wrong'); // on annule le dernier faux
  assert.equal(algToString(t.correction), "F'");
  assert.equal(t.move("F'"), 'ok'); // retour exact sur la voie
  assert.ok(t.onTrack);
  assert.equal(t.progress.tokensDone, 1);
  t.move('U');
  assert.equal(t.move("R'"), 'done');
});

test('un mouvement faux fait en sens "équivalent" se corrige quand même', () => {
  const t = mk('U');
  assert.equal(t.move('R'), 'wrong');
  assert.equal(t.move('R'), 'wrong');
  assert.equal(t.move('R'), 'wrong');
  assert.equal(algToString(t.correction), "R' R' R'");
  assert.equal(t.move('R'), 'ok'); // R R R R = identité -> état confirmé retrouvé
});

test('mouvements équivalents (couches commutantes, Lw = L M)', () => {
  const t = mk('Lw');
  assert.equal(t.move('L'), 'wrong');
  assert.equal(t.move('M'), 'done'); // état final identique à Lw
  assert.ok(t.done);
});

test('suit un plan complet du solveur et finit avec le cube résolu', () => {
  const s = new BldSolver(jperm);
  const cube = Cube.fromScramble("B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' B D R B2 D B' D' U");
  const plan = s.plan(cube);
  const tokens = plan.steps.flatMap((st, si) => [
    ...st.setup.map((m) => ({ ...m, tag: { si, part: 'setup' } })),
    ...st.alg.map((m) => ({ ...m, tag: { si, part: 'swap' } })),
    ...st.undo.map((m) => ({ ...m, tag: { si, part: 'undo' } })),
  ]);
  const t = new Tracker(cube, tokens);
  let status;
  let step = 0;
  for (const m of quarters(tokens.map((x) => algToString([x])).join(' '))) {
    status = t.move(m);
    assert.notEqual(status, 'wrong');
    step++;
  }
  assert.equal(status, 'done');
  assert.equal(t.currentTag.si, plan.steps.length - 1);
  assert.ok(t.cube.isSolvedOriented());
});

// ---------------------------------------------------------------- cube physique (repère des centres)

test('simulateur : ce que le cube rapporte donne bien le même cube, à une rotation près', () => {
  const start = Cube.fromScramble("R U F' L2 D B");
  for (const name of ['U', "D'", 'L2', 'Lw', "Dw'", 'Rw2', 'M', "M'", 'M2', 'E', "E'", 'S', "S'", 'Fw']) {
    const t = parseAlg(name)[0];
    const p = new PhysicalCube(start);
    p.turn(t);
    assert.equal(p.core.toFacelets(), p.spatial.normalizeOrientation().toFacelets(), name);
  }
});

test('cube physique : une tranche M arrive comme deux tours de faces, et elle est reconnue', () => {
  const start = Cube.solved();
  const t = new Tracker(start, parseAlg("M' D L2").map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  const [a, b] = p.turn(parseAlg("M'")[0]); // rapporté : R' puis L
  assert.deepEqual([algToString([a]), algToString([b])], ["R'", 'L']);
  assert.equal(t.move(a), 'wrong'); // entre les deux paquets l'état n'est pas encore celui attendu...
  assert.equal(t.move(b), 'ok'); // ...puis il l'est
  assert.ok(t.onTrack);
  assert.equal(t.progress.tokensDone, 1);
  assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets(), "l'affichage montre le cube tel qu'on le tient");
  // la suite se fait dans le repère de celui qui tient le cube : "D" (le cube le rapporte avec un autre nom de face)
  for (const m of p.turn(parseAlg('D')[0])) t.move(m);
  assert.equal(t.progress.tokensDone, 2);
  let status;
  for (const q of ['L', 'L']) for (const m of p.turn(parseAlg(q)[0])) status = t.move(m);
  assert.equal(status, 'done');
});

test('cube physique : Dw2 rapporté comme U2 est accepté (le cas signalé par l\'utilisateur)', () => {
  const start = Cube.fromScramble("D2 L' B2 D L2 F D L D R' U2 D' L2 D F B L' R2 U R L' B'");
  const t = new Tracker(start, parseAlg('Dw2 L').map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  const r1 = p.turn(parseAlg('Dw')[0]), r2 = p.turn(parseAlg('Dw')[0]);
  assert.deepEqual([...r1, ...r2].map((m) => algToString([m])), ['U', 'U']);
  assert.equal(t.move(r1[0]), 'ok');
  assert.equal(t.move(r2[0]), 'ok');
  assert.equal(t.progress.tokensDone, 1);
});

test('cube physique : une erreur après une tranche est corrigée dans le sens où on tient le cube', () => {
  const start = Cube.solved();
  const t = new Tracker(start, parseAlg('E L U').map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  for (const m of p.turn(parseAlg('E')[0])) t.move(m); // le cube est maintenant tenu tourné d'un quart de tour
  assert.ok(t.onTrack);
  const wrong = p.turn(parseAlg('F')[0]); // erreur : F au lieu de L (le cube rapporte une autre face)
  assert.notEqual(algToString(wrong), 'F');
  assert.equal(t.move(wrong[0]), 'wrong');
  assert.equal(algToString(t.correction), "F'", 'correction exprimée pour celui qui tient le cube');
  for (const m of p.turn(parseAlg("F'")[0])) t.move(m);
  assert.ok(t.onTrack);
  assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets());
});

for (const [name, preset] of [['T-Perm', tPerm], ['J-Perm', jPerm]]) {
  test(`cube physique : plan ${name} complet (tranches M et E) suivi jusqu'au cube résolu`, () => {
    const s = new BldSolver(preset);
    let seed = 11;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let slices = 0;
    for (let n = 0; n < 12; n++) {
      const scr = Array.from({ length: 22 }, () => 'UDLRFB'[Math.floor(rnd() * 6)] + ['', '2', "'"][Math.floor(rnd() * 3)]).join(' ');
      const cube = Cube.fromScramble(scr);
      const plan = s.plan(cube);
      assert.ok(plan.verified, scr);
      const tokens = plan.steps.flatMap((st, si) => [...st.setup, ...st.alg, ...st.undo].map((m) => ({ ...m, tag: { si } })));
      const t = new Tracker(cube, tokens);
      const p = new PhysicalCube(cube);
      let status;
      for (const tok of tokens) {
        if (/^[ME]$/.test(tok.base)) slices++;
        const quarters = tok.amt === 2 ? [{ base: tok.base, amt: 1 }, { base: tok.base, amt: 1 }] : [tok];
        for (const q of quarters) for (const m of p.turn(q)) status = t.move(m);
        assert.ok(t.onTrack, `${scr} : hors piste après ${algToString([tok])}`);
        assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets(), 'affichage = cube tenu');
      }
      assert.equal(status, 'done', scr);
      assert.ok(p.spatial.isSolvedOriented(), 'le cube finit résolu et dans son orientation de départ');
    }
    assert.ok(slices > 20, `tranches exécutées : ${slices}`);
  });
}

test('retour en arrière : défaire un mouvement attendu fait reculer le suivi, sans erreur', () => {
  const t = mk("R U F");
  t.move('R'); t.move('U');
  assert.equal(t.progress.tokensDone, 2);
  assert.equal(t.move("U'"), 'ok'); // on défait U
  assert.equal(t.progress.tokensDone, 1);
  assert.ok(t.onTrack);
  assert.equal(t.move("R'"), 'ok'); // on défait R : retour au départ
  assert.equal(t.progress.tokensDone, 0);
  t.move('R'); t.move('U');
  assert.equal(t.move('F'), 'done');
});

test('cube physique : E2 suivi de D (état intermédiaire ambigu) reste sur la voie', () => {
  // U, D', U est déjà l'état de « E2 puis D » : on avance d'un cran de trop, puis le dernier paquet nous ramène
  const start = Cube.fromScramble("L U R B' B' R D U L B2 R2 L U2");
  const t = new Tracker(start, parseAlg('E2 D L2').map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  for (const q of ['E', 'E']) for (const m of p.turn(parseAlg(q)[0])) t.move(m);
  assert.ok(t.onTrack);
  assert.equal(t.progress.tokensDone, 1, 'E2 fait, D pas encore');
  assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets());
  let status;
  for (const q of ['D', 'L', 'L']) for (const m of p.turn(parseAlg(q)[0])) status = t.move(m);
  assert.equal(status, 'done');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, parseAlg, algToString } from '../src/cube.js';
import { Tracker } from '../src/tracker.js';
import { BldSolver } from '../src/bld.js';
import { jperm, tPerm, jPerm } from '../src/presets.js';
import { PhysicalCube, reportedMoves } from './helpers/physical.js';

const quarters = (alg) => parseAlg(alg).flatMap((m) => (m.amt === 2 ? [{ base: m.base, amt: 1 }, { base: m.base, amt: 1 }] : [m]));
const mk = (alg, start = Cube.solved()) => new Tracker(start, parseAlg(alg).map((m, i) => ({ ...m, tag: i })));

test('follows a correct sequence to the end', () => {
  const t = mk("R U R' U' L2 D");
  const out = quarters("R U R' U' L2 D").map((m) => t.move(m));
  assert.deepEqual(out.slice(0, -1).every((s) => s === 'ok'), true);
  assert.equal(out.at(-1), 'done');
  assert.ok(t.done);
});

test('a half turn is accepted in both directions', () => {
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

test('wrong move: detected, correction = inverse, back on track', () => {
  const t = mk("R U R'");
  assert.equal(t.move('R'), 'ok');
  assert.equal(t.move('F'), 'wrong');
  assert.equal(algToString(t.correction), "F'");
  assert.equal(t.move('L'), 'wrong');
  assert.equal(algToString(t.correction), "L' F'");
  assert.equal(t.move("L'"), 'wrong'); // we cancel the last wrong move
  assert.equal(algToString(t.correction), "F'");
  assert.equal(t.move("F'"), 'ok'); // exact return to the track
  assert.ok(t.onTrack);
  assert.equal(t.progress.tokensDone, 1);
  t.move('U');
  assert.equal(t.move("R'"), 'done');
});

test('a wrong move done in an "equivalent" direction can still be corrected', () => {
  const t = mk('U');
  assert.equal(t.move('R'), 'wrong');
  assert.equal(t.move('R'), 'wrong');
  assert.equal(t.move('R'), 'wrong');
  assert.equal(algToString(t.correction), "R' R' R'");
  assert.equal(t.move('R'), 'ok'); // R R R R = identity -> confirmed state found again
});

test('equivalent moves (commuting layers, Lw = L M)', () => {
  const t = mk('Lw');
  assert.equal(t.move('L'), 'wrong');
  assert.equal(t.move('M'), 'done'); // final state identical to Lw
  assert.ok(t.done);
});

test('follows a full solver plan and ends with the cube solved', () => {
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

// ---------------------------------------------------------------- physical cube (centers' frame)

test('simulator: what the cube reports gives the same cube, up to a whole-cube rotation', () => {
  const start = Cube.fromScramble("R U F' L2 D B");
  for (const name of ['U', "D'", 'L2', 'Lw', "Dw'", 'Rw2', 'M', "M'", 'M2', 'E', "E'", 'S', "S'", 'Fw']) {
    const t = parseAlg(name)[0];
    const p = new PhysicalCube(start);
    p.turn(t);
    assert.equal(p.core.toFacelets(), p.spatial.normalizeOrientation().toFacelets(), name);
  }
});

test('physical cube: an M slice arrives as two face turns, and is recognized', () => {
  const start = Cube.solved();
  const t = new Tracker(start, parseAlg("M' D L2").map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  const [a, b] = p.turn(parseAlg("M'")[0]); // reported: R' then L
  assert.deepEqual([algToString([a]), algToString([b])], ["R'", 'L']);
  assert.equal(t.move(a), 'wrong'); // between the two packets the state is not yet the expected one...
  assert.equal(t.move(b), 'ok'); // ...then it is
  assert.ok(t.onTrack);
  assert.equal(t.progress.tokensDone, 1);
  assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets(), "the display shows the cube as it is held");
  // the rest happens in the frame of whoever holds the cube: "D" (the cube reports it with another face name)
  for (const m of p.turn(parseAlg('D')[0])) t.move(m);
  assert.equal(t.progress.tokensDone, 2);
  let status;
  for (const q of ['L', 'L']) for (const m of p.turn(parseAlg(q)[0])) status = t.move(m);
  assert.equal(status, 'done');
});

test('physical cube: Dw2 reported as U2 is accepted (the case reported by the user)', () => {
  const start = Cube.fromScramble("D2 L' B2 D L2 F D L D R' U2 D' L2 D F B L' R2 U R L' B'");
  const t = new Tracker(start, parseAlg('Dw2 L').map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  const r1 = p.turn(parseAlg('Dw')[0]), r2 = p.turn(parseAlg('Dw')[0]);
  assert.deepEqual([...r1, ...r2].map((m) => algToString([m])), ['U', 'U']);
  assert.equal(t.move(r1[0]), 'ok');
  assert.equal(t.move(r2[0]), 'ok');
  assert.equal(t.progress.tokensDone, 1);
});

test('physical cube: a mistake after a slice is corrected in the direction the cube is held', () => {
  const start = Cube.solved();
  const t = new Tracker(start, parseAlg('E L U').map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  for (const m of p.turn(parseAlg('E')[0])) t.move(m); // the cube is now held rotated by a quarter turn
  assert.ok(t.onTrack);
  const wrong = p.turn(parseAlg('F')[0]); // mistake: F instead of L (the cube reports another face)
  assert.notEqual(algToString(wrong), 'F');
  assert.equal(t.move(wrong[0]), 'wrong');
  assert.equal(algToString(t.correction), "F'", 'correction expressed for whoever holds the cube');
  for (const m of p.turn(parseAlg("F'")[0])) t.move(m);
  assert.ok(t.onTrack);
  assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets());
});

for (const [name, preset] of [['T-Perm', tPerm], ['J-Perm', jPerm]]) {
  test(`physical cube: full ${name} plan (M and E slices) tracked until the cube is solved`, () => {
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
        assert.ok(t.onTrack, `${scr}: off track after ${algToString([tok])}`);
        assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets(), 'display = held cube');
      }
      assert.equal(status, 'done', scr);
      assert.ok(p.spatial.isSolvedOriented(), 'the cube ends solved and in its starting orientation');
    }
    assert.ok(slices > 20, `slices performed: ${slices}`);
  });
}

test('going back: undoing an expected move steps tracking back, without error', () => {
  const t = mk("R U F");
  t.move('R'); t.move('U');
  assert.equal(t.progress.tokensDone, 2);
  assert.equal(t.move("U'"), 'ok'); // we undo U
  assert.equal(t.progress.tokensDone, 1);
  assert.ok(t.onTrack);
  assert.equal(t.move("R'"), 'ok'); // we undo R: back to the start
  assert.equal(t.progress.tokensDone, 0);
  t.move('R'); t.move('U');
  assert.equal(t.move('F'), 'done');
});

test('physical cube: E2 followed by D (ambiguous intermediate state) stays on track', () => {
  // U, D', U is already the state of "E2 then D": we advance one step too far, then the last packet brings us back
  const start = Cube.fromScramble("L U R B' B' R D U L B2 R2 L U2");
  const t = new Tracker(start, parseAlg('E2 D L2').map((m, i) => ({ ...m, tag: i })));
  const p = new PhysicalCube(start);
  for (const q of ['E', 'E']) for (const m of p.turn(parseAlg(q)[0])) t.move(m);
  assert.ok(t.onTrack);
  assert.equal(t.progress.tokensDone, 1, 'E2 done, D not yet');
  assert.equal(t.spatial.toFacelets(), p.spatial.toFacelets());
  let status;
  for (const q of ['D', 'L', 'L']) for (const m of p.turn(parseAlg(q)[0])) status = t.move(m);
  assert.equal(status, 'done');
});

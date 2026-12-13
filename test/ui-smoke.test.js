// Smoke test of the web interface (web/app.js) with a minimal fake DOM:
// checks that the app starts, computes the memo, follows a full execution on the keyboard,
// detects an error and its undo, and that the recorder identifies an algorithm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube } from '../src/cube.js';
import { BldSolver } from '../src/bld.js';
import { tPerm } from '../src/presets.js';

import { all, $, key, press } from './helpers/fake-dom.js';

// form values before the app loads
for (const [id, v] of [['#cfgPreset', 'tPerm']]) $(id).value = v;

await import('../web/app.js');

const SCR = "B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' B D R B2 D B' D' U";
const expected = new BldSolver(tPerm).plan(Cube.fromScramble(SCR));

test('startup: cube drawn, memo computed', () => {
  assert.equal(all.filter((e) => e._cls.has('st') && !e._cls.has('s3')).length, 54, 'net');
  assert.equal(all.filter((e) => e._cls.has('s3')).length, 54, '3D view');
  assert.equal(all.filter((e) => e._cls.has('cubie')).length, 26, 'pieces');
  assert.ok($('#memoEdges').children.length > 0);
  assert.match($('#solverInfo').textContent, /Edges: buffer B, algorithm target D/); // T-Perm: buffer UR (B), target UL (D)
  assert.match($('#solverInfo').textContent, /Corners: buffer E/); // corner buffer UBL (L sticker = E)
});

test('scramble applied: the displayed memo = the engine\'s', () => {
  $('#scrambleInput').value = SCR;
  $('#btnApply').click();
  assert.equal($('#memoEdges').children.map((c) => c.textContent).join(' '), expected.memo.edges.pairs);
  assert.equal($('#memoCorners').children.map((c) => c.textContent).join(' '), expected.memo.corners.pairs);
  assert.equal(document.querySelectorAll('.step').length, expected.steps.length);
});

test('execution: an error is reported then fixed, then the sequence finishes', () => {
  $('#btnStart').click();
  assert.match($('#banner').textContent, /Letter /);
  assert.ok(document.querySelectorAll('.step').some((e) => e._cls.has('cur')));
  assert.ok(document.querySelectorAll('.st').some((e) => e._cls.has('tgt')), 'target sticker highlighted');
  const s3 = document.querySelectorAll('.s3');
  assert.ok(s3.some((e) => e._cls.has('tgt')), 'target also highlighted in 3D');

  const moves = expected.steps.flatMap((s) => [...s.setup, ...s.alg, ...s.undo]);
  key(moves[0].base === 'B' ? 'd' : 'b'); // a move that is not the first expected one
  assert.ok($('#banner')._cls.has('bad'));
  assert.match($('#banner').textContent, /Fix it with/);
  key('Backspace'); // undo: back on track
  assert.ok(!$('#banner')._cls.has('bad'));

  // the displayed plan only uses faces and the M, E slices: never a wide move (Lw, Dw…)
  const chips = document.querySelectorAll('.chip').map((c) => c.textContent);
  assert.ok(chips.length > 20 && chips.every((t) => /^[UDLRFBME](2|')?$/.test(t)), chips.filter((t) => !/^[UDLRFBME](2|')?$/.test(t)).join(' '));
  assert.ok(chips.some((t) => /^[ME]/.test(t)), 'edge setups use slices');
  moves.forEach(press);
  assert.ok($('#banner')._cls.has('ok'), $('#banner').textContent);
  assert.match($('#banner').textContent, /solved/);
});

test('recorder: identifies the corner swap algorithm', () => {
  $('#btnRecStart').click();
  "R U' R' U' R U R' F' R U R' U' R' F R".split(' ').forEach((t) => press({ base: t[0], amt: t.endsWith("'") ? 3 : 1 }));
  assert.match($('#recAlg').textContent, /^R U' R' U' R U R' F' R U R' U' R' F R$/);
  $('#btnRecStop').click();
  const out = $('#recOut').textContent;
  assert.match(out, /UBL → DFR/);
  assert.match(out, /UB → UL/);
});

test('settings: both presets T-Perm and J-Perm, with their setup moves', async () => {
  assert.equal($('#cfgEdgeSetup').value, 'L D M E');
  assert.equal($('#cfgCornerSetup').value, 'D F R');
  // switch to the J-Perm preset: same buffer UR, target UF
  $('#cfgPreset').value = 'jPerm';
  $('#cfgPreset').listeners.change.forEach((f) => f({ target: $('#cfgPreset') }));
  assert.match($('#cfgEdgeAlg').value, /^R U R' F' R U R' U' R' F R2 U' R' U'$/);
  await $('#btnCfgApply').click();
  assert.match($('#solverInfo').textContent, /Edges: buffer B, algorithm target C/);
  // back to T-Perm
  $('#cfgPreset').value = 'tPerm';
  $('#cfgPreset').listeners.change.forEach((f) => f({ target: $('#cfgPreset') }));
  await $('#btnCfgApply').click();
  assert.match($('#solverInfo').textContent, /Edges: buffer B, algorithm target D/);
  // an unknown setup move is cleanly rejected
  $('#cfgEdgeSetup').value = 'L D Q';
  await $('#btnCfgApply').click();
  assert.ok($('#status')._cls.has('err'));
  $('#cfgEdgeSetup').value = 'L D M E';
  await $('#btnCfgApply').click();
});

test('"Reset to defaults": back to the user\'s T-Perm, whatever the saved choice', async () => {
  // the user had chosen J-Perm and an algorithm of their own
  $('#cfgPreset').value = 'jPerm';
  $('#cfgPreset').listeners.change.forEach((f) => f({ target: $('#cfgPreset') }));
  $('#cfgEdgeSetup').value = 'L D';
  await $('#btnCfgApply').click();
  assert.match($('#solverInfo').textContent, /algorithm target C/);
  await $('#btnCfgReset').click();
  assert.equal($('#cfgPreset').value, 'tPerm');
  assert.equal($('#cfgEdgeAlg').value, "R U R' U' R' F R2 U' R' U' R U R' F'", 'your T-perm algorithm');
  assert.equal($('#cfgEdgeBuf').value, 'UR');
  assert.equal($('#cfgEdgeSetup').value, 'L D M E');
  assert.equal($('#cfgCornerSetup').value, 'D F R');
  assert.match($('#solverInfo').textContent, /Edges: buffer B, algorithm target D/);
  assert.match($('#status').textContent, /Default settings restored \(T-Perm\)/);
});

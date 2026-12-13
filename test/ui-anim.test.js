// 3D animation: queue of turns. Simulates a browser (window defined) and real delays.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fake-dom.js';
import { all, $, key, press } from './helpers/fake-dom.js';
import { Cube } from '../src/cube.js';

globalThis.window = {}; // enables animations in app.js
await import('../web/app.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cubies = () => all.filter((e) => e._cls.has('cubie'));
const sticker3d = () => all.filter((e) => e._cls.has('s3'));
const settled = () => cubies().every((c) => !/rotate/.test(c.style.transform));

test('3D structure: 26 pieces, 6 black faces each, 54 stickers placed in their piece', () => {
  assert.equal(cubies().length, 26);
  assert.ok(cubies().every((c) => c.children.filter((x) => x._cls.has('plate')).length === 6));
  assert.equal(cubies().reduce((n, c) => n + c.children.filter((x) => x._cls.has('s3')).length, 0), 54);
});

test('a face turn rotates the 9 pieces of the layer together, then everything returns to place', async () => {
  $('#scrambleInput').value = '';
  $('#btnSolved').click();
  key('r');
  const turning = cubies().filter((c) => /rotateX/.test(c.style.transform));
  assert.equal(turning.length, 9, 'R layer = 9 pieces');
  assert.ok(turning.every((c) => /transition/.test('transition') && /transform/.test(c.style.transition)));
  await sleep(350);
  assert.ok(settled(), 'transforms reset to zero');
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.fromScramble('R').toFacelets());
});

test('a slice (M) only rotates 8 pieces; Lw rotates 18', async () => {
  $('#btnSolved').click();
  await sleep(50);
  key('m');
  assert.equal(cubies().filter((c) => /rotateX/.test(c.style.transform)).length, 8);
  await sleep(350);
  key('w'); key('l');
  assert.equal(cubies().filter((c) => /rotateX/.test(c.style.transform)).length, 17); // 18 minus the invisible core
  await sleep(350);
});

test('burst of moves: queued, sped up, and the final displayed state is exact', async () => {
  $('#btnSolved').click();
  await sleep(20);
  const seq = "R U R' U' F' L2 D B U' R2 F D' L";
  const moves = seq.split(' ');
  for (const t of moves) press({ base: t[0], amt: t.endsWith("'") ? 3 : t.endsWith('2') ? 2 : 1 });
  assert.ok(!settled(), 'an animation is in progress');
  await sleep(1500);
  assert.ok(settled());
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.fromScramble(seq).toFacelets());
});

test('reset during an animation: immediate display, nothing lingers', async () => {
  press({ base: 'R', amt: 1 }); press({ base: 'U', amt: 1 });
  $('#btnSolved').click();
  assert.ok(settled());
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.solved().toFacelets());
  await sleep(400);
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.solved().toFacelets());
});

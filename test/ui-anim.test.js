// Animation 3D : file d'attente de tours. Simule un navigateur (window défini) et de vrais délais.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fake-dom.js';
import { all, $, key, press } from './helpers/fake-dom.js';
import { Cube } from '../src/cube.js';

globalThis.window = {}; // active les animations dans app.js
await import('../web/app.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cubies = () => all.filter((e) => e._cls.has('cubie'));
const sticker3d = () => all.filter((e) => e._cls.has('s3'));
const settled = () => cubies().every((c) => !/rotate/.test(c.style.transform));

test('structure 3D : 26 pièces, 6 faces noires chacune, 54 stickers rangés dans leur pièce', () => {
  assert.equal(cubies().length, 26);
  assert.ok(cubies().every((c) => c.children.filter((x) => x._cls.has('plate')).length === 6));
  assert.equal(cubies().reduce((n, c) => n + c.children.filter((x) => x._cls.has('s3')).length, 0), 54);
});

test('un tour de face fait tourner les 9 pièces de la couche ensemble, puis tout revient en place', async () => {
  $('#scrambleInput').value = '';
  $('#btnSolved').click();
  key('r');
  const turning = cubies().filter((c) => /rotateX/.test(c.style.transform));
  assert.equal(turning.length, 9, 'couche R = 9 pièces');
  assert.ok(turning.every((c) => /transition/.test('transition') && /transform/.test(c.style.transition)));
  await sleep(350);
  assert.ok(settled(), 'transformations remises à zéro');
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.fromScramble('R').toFacelets());
});

test('une tranche (M) ne fait tourner que 8 pièces ; Lw en fait 18', async () => {
  $('#btnSolved').click();
  await sleep(50);
  key('m');
  assert.equal(cubies().filter((c) => /rotateX/.test(c.style.transform)).length, 8);
  await sleep(350);
  key('w'); key('l');
  assert.equal(cubies().filter((c) => /rotateX/.test(c.style.transform)).length, 17); // 18 moins le noyau invisible
  await sleep(350);
});

test('rafale de mouvements : mis en file, accélérés, et l\'état final affiché est exact', async () => {
  $('#btnSolved').click();
  await sleep(20);
  const seq = "R U R' U' F' L2 D B U' R2 F D' L";
  const moves = seq.split(' ');
  for (const t of moves) press({ base: t[0], amt: t.endsWith("'") ? 3 : t.endsWith('2') ? 2 : 1 });
  assert.ok(!settled(), 'une animation est en cours');
  await sleep(1500);
  assert.ok(settled());
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.fromScramble(seq).toFacelets());
});

test('remise à zéro pendant une animation : affichage immédiat, rien ne traîne', async () => {
  press({ base: 'R', amt: 1 }); press({ base: 'U', amt: 1 });
  $('#btnSolved').click();
  assert.ok(settled());
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.solved().toFacelets());
  await sleep(400);
  assert.equal(sticker3d().map((e) => e.dataset.c).join(''), Cube.solved().toFacelets());
});

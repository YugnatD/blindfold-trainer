import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, FACES, ROTATIONS, parseAlg, algToString, invertAlg, simplifyAlg, algPerm } from '../src/cube.js';

test('chaque mouvement répété 4 fois = identité', () => {
  for (const m of ['U', 'D', 'L', 'R', 'F', 'B', 'Uw', 'Dw', 'Lw', 'Rw', 'Fw', 'Bw', 'M', 'E', 'S', 'x', 'y', 'z']) {
    assert.ok(Cube.fromScramble(Array(4).fill(m).join(' ')).isSolvedOriented(), m);
  }
});

test('identités connues', () => {
  assert.ok(Cube.fromScramble(Array(6).fill("R U R' U'").join(' ')).isSolvedOriented());
  assert.deepEqual(Cube.fromScramble('Lw').s, Cube.fromScramble('L M').s);
  assert.deepEqual(Cube.fromScramble('Dw').s, Cube.fromScramble('D E').s);
  assert.deepEqual(Cube.fromScramble('x').s, Cube.fromScramble("R M' L'").s);
  assert.equal(Cube.fromScramble('R').toFacelets(), 'UUFUUFUUFRRRRRRRRRFFDFFDFFDDDBDDBDDBLLLLLLLLLUBBUBBUBB');
});

test('un algo suivi de son inverse = identité', () => {
  const a = "B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' Lw2 D R B2 D B' D' U x";
  assert.ok(Cube.fromScramble(a).apply(invertAlg(a)).isSolvedOriented());
});

test('24 rotations, et normalisation de l\'orientation', () => {
  assert.equal(ROTATIONS.length, 24);
  for (const r of ['x', 'y', 'z', "x y'", 'z2 y']) {
    assert.ok(Cube.fromScramble(r).normalizeOrientation().isSolvedOriented(), r);
  }
});

test('parse / simplify / toString', () => {
  assert.equal(algToString(parseAlg("R U2 F' Rw u")), "R U2 F' Rw Uw");
  assert.equal(algToString(simplifyAlg("L L R R' D D D")), "L2 D'");
  assert.equal(algToString(parseAlg("R2' U'2")), 'R2 U2');
  assert.throws(() => parseAlg('R U Q'));
});

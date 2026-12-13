import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube, PIECE_OF, PIECES, FACE_MOVES, parseAlg } from '../src/cube.js';
import {
  C_FACELET, E_FACELET, decodePacket, encodePacket, deriveMoves, toNibbles,
} from '../src/giiker.js';

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}
const randomMoves = (r, n) =>
  Array.from({ length: n }, () => ({ base: FACE_MOVES[Math.floor(r() * 6)], amt: 1 + Math.floor(r() * 3) }));
const scrambled = (r, n = 25) => Cube.solved().apply(randomMoves(r, n));

test('cstimer tables = my cube\'s geometry: each entry designates a single piece, 8 distinct corners and 12 distinct edges', () => {
  const pieceOf = (list) => {
    const keys = list.map((l) => new Set(l.map((i) => PIECE_OF[i])));
    assert.ok(keys.every((k) => k.size === 1), 'the stickers of an entry are on the same piece');
    return keys.map((k) => [...k][0]);
  };
  const corners = pieceOf(C_FACELET), edges = pieceOf(E_FACELET);
  assert.equal(new Set(corners).size, 8);
  assert.equal(new Set(edges).size, 12);
  assert.ok(corners.every((k) => PIECES.get(k).type === 'corner'));
  assert.ok(edges.every((k) => PIECES.get(k).type === 'edge'));
  // same chirality for the 8 corners (all in my model's cyclic order, or all reversed)
  const same = C_FACELET.map((l) => {
    const cyc = PIECES.get(PIECE_OF[l[0]]).locs;
    const k = cyc.indexOf(l[0]);
    return cyc[(k + 1) % 3] === l[1];
  });
  assert.ok(same.every((x) => x === same[0]), 'same chirality for all corners');
});

test('solved cube: decoding the known "solved" packet', () => {
  const solved = Cube.solved();
  for (const encrypt of [false, true]) {
    const pkt = decodePacket(encodePacket(solved, [], { encrypt }));
    assert.equal(pkt.facelets, solved.toFacelets());
    assert.equal(pkt.encrypted, encrypt);
  }
  // nibbles of a solved cube: corners 12345678 / 00000000, edges 123456789abc / 000
  const nib = toNibbles(encodePacket(solved));
  assert.equal(nib.slice(0, 8).join(''), '12345678');
  assert.equal(nib.slice(8, 16).join(''), '00000000');
  assert.equal(nib.slice(16, 28).map((x) => x.toString(16)).join(''), '123456789abc');
  assert.equal(nib.slice(28, 31).join(''), '000');
});

test('encode/decode round trip on 300 random states, encrypted or not', () => {
  const r = rng(99);
  for (let i = 0; i < 300; i++) {
    const cube = scrambled(r, 1 + Math.floor(r() * 30));
    const moves = randomMoves(r, 4);
    const encrypt = i % 2 === 0;
    const k1 = Math.floor(r() * 16), k2 = Math.floor(r() * 16);
    const pkt = decodePacket(encodePacket(cube, moves, { encrypt, k1, k2 }));
    assert.equal(pkt.facelets, cube.toFacelets(), `state #${i}`);
    // encrypted: only 2 moves fit in the packet; otherwise 4
    assert.deepEqual(pkt.moves, moves.slice(0, encrypt ? 2 : 4));
  }
});

test('each face move gives a decoded state identical to my engine\'s', () => {
  for (const base of FACE_MOVES) for (const amt of [1, 2, 3]) {
    const cube = Cube.solved().apply([{ base, amt }]);
    assert.equal(decodePacket(encodePacket(cube, [{ base, amt }])).facelets, cube.toFacelets());
  }
});

test('deriveMoves: one move, several missed moves, no change, resync', () => {
  const r = rng(5);
  const start = scrambled(r);
  // a single move
  let m = parseAlg("R'");
  let pkt = decodePacket(encodePacket(start.apply(m), m));
  assert.deepEqual(deriveMoves(start, pkt), { moves: m, resync: false });
  // two moves arrived in a single packet: the "last moves" field explains them (most recent first)
  const two = parseAlg("U F2");
  pkt = decodePacket(encodePacket(start.apply(two), [two[1], two[0]]));
  assert.deepEqual(deriveMoves(start, pkt), { moves: two, resync: false });
  // nothing new (repeated packet)
  pkt = decodePacket(encodePacket(start, m));
  assert.deepEqual(deriveMoves(start, pkt), { moves: [], resync: false });
  // 5 missed moves: the field only keeps 4 -> resync
  const five = randomMoves(r, 5);
  pkt = decodePacket(encodePacket(start.apply(five), five.slice().reverse()));
  assert.equal(deriveMoves(start, pkt).resync, true);
});

test('invalid packet: clear error', () => {
  assert.throws(() => decodePacket(new Uint8Array(5)), /too short/);
  assert.throws(() => decodePacket(new Uint8Array(20)), /Invalid/);
});

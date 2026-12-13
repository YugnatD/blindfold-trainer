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

test('tables de cstimer = géométrie de mon cube : chaque entrée désigne une seule pièce, 8 coins et 12 arêtes distincts', () => {
  const pieceOf = (list) => {
    const keys = list.map((l) => new Set(l.map((i) => PIECE_OF[i])));
    assert.ok(keys.every((k) => k.size === 1), 'les stickers d\'une entrée sont sur la même pièce');
    return keys.map((k) => [...k][0]);
  };
  const corners = pieceOf(C_FACELET), edges = pieceOf(E_FACELET);
  assert.equal(new Set(corners).size, 8);
  assert.equal(new Set(edges).size, 12);
  assert.ok(corners.every((k) => PIECES.get(k).type === 'corner'));
  assert.ok(edges.every((k) => PIECES.get(k).type === 'edge'));
  // même chiralité pour les 8 coins (tous dans l'ordre cyclique de mon modèle, ou tous inversés)
  const same = C_FACELET.map((l) => {
    const cyc = PIECES.get(PIECE_OF[l[0]]).locs;
    const k = cyc.indexOf(l[0]);
    return cyc[(k + 1) % 3] === l[1];
  });
  assert.ok(same.every((x) => x === same[0]), 'chiralité identique pour tous les coins');
});

test('cube résolu : décodage du paquet "résolu" connu', () => {
  const solved = Cube.solved();
  for (const encrypt of [false, true]) {
    const pkt = decodePacket(encodePacket(solved, [], { encrypt }));
    assert.equal(pkt.facelets, solved.toFacelets());
    assert.equal(pkt.encrypted, encrypt);
  }
  // nibbles d'un cube résolu : coins 12345678 / 00000000, arêtes 123456789abc / 000
  const nib = toNibbles(encodePacket(solved));
  assert.equal(nib.slice(0, 8).join(''), '12345678');
  assert.equal(nib.slice(8, 16).join(''), '00000000');
  assert.equal(nib.slice(16, 28).map((x) => x.toString(16)).join(''), '123456789abc');
  assert.equal(nib.slice(28, 31).join(''), '000');
});

test('aller-retour encodage/décodage sur 300 états aléatoires, chiffrés ou non', () => {
  const r = rng(99);
  for (let i = 0; i < 300; i++) {
    const cube = scrambled(r, 1 + Math.floor(r() * 30));
    const moves = randomMoves(r, 4);
    const encrypt = i % 2 === 0;
    const k1 = Math.floor(r() * 16), k2 = Math.floor(r() * 16);
    const pkt = decodePacket(encodePacket(cube, moves, { encrypt, k1, k2 }));
    assert.equal(pkt.facelets, cube.toFacelets(), `état #${i}`);
    // chiffré : seuls 2 mouvements tiennent dans le paquet ; sinon 4
    assert.deepEqual(pkt.moves, moves.slice(0, encrypt ? 2 : 4));
  }
});

test('chaque mouvement de face donne un état décodé identique à celui de mon moteur', () => {
  for (const base of FACE_MOVES) for (const amt of [1, 2, 3]) {
    const cube = Cube.solved().apply([{ base, amt }]);
    assert.equal(decodePacket(encodePacket(cube, [{ base, amt }])).facelets, cube.toFacelets());
  }
});

test('deriveMoves : un mouvement, plusieurs mouvements manqués, aucun changement, resynchronisation', () => {
  const r = rng(5);
  const start = scrambled(r);
  // un seul mouvement
  let m = parseAlg("R'");
  let pkt = decodePacket(encodePacket(start.apply(m), m));
  assert.deepEqual(deriveMoves(start, pkt), { moves: m, resync: false });
  // deux mouvements arrivés dans un seul paquet : le champ "derniers mouvements" les explique (récent en premier)
  const two = parseAlg("U F2");
  pkt = decodePacket(encodePacket(start.apply(two), [two[1], two[0]]));
  assert.deepEqual(deriveMoves(start, pkt), { moves: two, resync: false });
  // rien de nouveau (paquet répété)
  pkt = decodePacket(encodePacket(start, m));
  assert.deepEqual(deriveMoves(start, pkt), { moves: [], resync: false });
  // 5 mouvements manqués : le champ n'en garde que 4 -> resynchronisation
  const five = randomMoves(r, 5);
  pkt = decodePacket(encodePacket(start.apply(five), five.slice().reverse()));
  assert.equal(deriveMoves(start, pkt).resync, true);
});

test('paquet invalide : erreur claire', () => {
  assert.throws(() => decodePacket(new Uint8Array(5)), /trop court/);
  assert.throws(() => decodePacket(new Uint8Array(20)), /invalide/);
});

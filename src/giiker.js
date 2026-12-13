// GiiKER cube protocol (i3 / Mi Smart Magic Cube / Hi-), ported from cstimer
// (src/js/hardware/giikercube.js). Pure module: no Bluetooth here (see web/bluetooth.js).
//
// 20-byte packet, notified on characteristic 0xaadc of service 0xaadb.
// If byte 18 is 0xa7, the first 18 bytes are "encrypted" with a fixed key
// (byte 19 picks two offsets into the key). Once split into nibbles (4 bits):
//   0-7   permutation of the 8 corners (1..8)    8-15  corner orientation (0..2, sign depends on the position)
//   16-27 permutation of the 12 edges (1..12)    28-30 edge orientation (12 bits)
//   32-39 the last 4 moves, most recent first: (face 1..6 = B D L U R F, direction)
// The cube only detects FACE turns: no slices (M, E, S) and no whole-cube rotations.

import { Cube, FACES, parseAlg } from './cube.js';

export const UUID_SUFFIX = '-0000-1000-8000-00805f9b34fb';
export const GIIKER_UUIDS = {
  serviceData: '0000aadb' + UUID_SUFFIX,
  chrData: '0000aadc' + UUID_SUFFIX,
  serviceRw: '0000aaaa' + UUID_SUFFIX,
  chrRead: '0000aaab' + UUID_SUFFIX,
  chrWrite: '0000aaac' + UUID_SUFFIX,
};
export const GIIKER_NAME_PREFIXES = ['Gi', 'Mi Smart Magic Cube', 'Hi-'];
export const BATTERY_REQUEST = 0xb5; // to write on chrWrite; the response arrives on chrRead (byte 1 = battery %)

const KEY = [
  176, 81, 104, 224, 86, 137, 237, 119, 38, 26, 193, 161, 210, 126, 150, 81, 93, 13, 236, 249, 89, 235, 88, 24,
  113, 81, 214, 131, 130, 199, 2, 169, 39, 165, 171, 41,
];

// Positions (kociemba URFDLB facelet index) of each corner / edge, in GiiKER's own order.
export const C_FACELET = [
  [26, 15, 29], [20, 8, 9], [18, 38, 6], [24, 27, 44], [51, 35, 17], [45, 11, 2], [47, 0, 36], [53, 42, 33],
];
export const E_FACELET = [
  [25, 28], [23, 12], [19, 7], [21, 41], [32, 16], [5, 10], [3, 37], [30, 43], [52, 34], [48, 14], [46, 1], [50, 39],
];
const CO_MASK = [-1, 1, -1, 1, 1, -1, 1, -1];
const MOVE_FACES = 'BDLURF';

const faceOf = (i) => FACES[(i / 9) | 0];

/** 20 bytes -> nibbles (36 if encrypted, 40 otherwise). */
export function toNibbles(bytes) {
  const raw = Array.from(bytes).slice(0, 20);
  if (raw.length < 20) throw new Error('GiiKER packet too short');
  let data = raw;
  if (raw[18] === 0xa7) {
    const k1 = (raw[19] >> 4) & 0xf, k2 = raw[19] & 0xf;
    data = raw.slice(0, 18).map((b, i) => (b + KEY[i + k1] + KEY[i + k2]) & 0xff);
  }
  const nib = [];
  for (const b of data) nib.push((b >> 4) & 0xf, b & 0xf);
  return nib;
}

/** nibbles -> facelets (54 URFDLB characters) */
export function nibblesToFacelets(nib) {
  const f = Array.from({ length: 54 }, (_, i) => faceOf(i));
  const eo = [];
  for (let i = 0; i < 3; i++) for (let mask = 8; mask; mask >>= 1) eo.push(nib[i + 28] & mask ? 1 : 0);
  for (let c = 0; c < 8; c++) {
    const piece = nib[c] - 1;
    const ori = (3 + nib[c + 8] * CO_MASK[c]) % 3;
    if (!(piece >= 0 && piece < 8)) throw new Error('Invalid GiiKER packet (corner)');
    for (let n = 0; n < 3; n++) f[C_FACELET[c][(n + ori) % 3]] = faceOf(C_FACELET[piece][n]);
  }
  for (let e = 0; e < 12; e++) {
    const piece = nib[e + 16] - 1;
    const ori = eo[e];
    if (!(piece >= 0 && piece < 12)) throw new Error('Invalid GiiKER packet (edge)');
    for (let n = 0; n < 2; n++) f[E_FACELET[e][(n + ori) % 2]] = faceOf(E_FACELET[piece][n]);
  }
  return f.join('');
}

/** nibbles -> last moves [{base, amt}], most recent first */
export function nibblesToMoves(nib) {
  const out = [];
  for (let i = 32; i + 1 < nib.length && i < 40; i += 2) {
    const face = MOVE_FACES[nib[i] - 1];
    const a = (nib[i + 1] - 1) % 7; // 0 = clockwise quarter turn, 1 = half turn, 2 = counter-clockwise quarter turn
    if (face && a >= 0 && a <= 2) out.push({ base: face, amt: [1, 2, 3][a] });
  }
  return out;
}

/** Decodes a raw packet. */
export function decodePacket(bytes) {
  const nib = toNibbles(bytes);
  return { facelets: nibblesToFacelets(nib), moves: nibblesToMoves(nib), encrypted: bytes[18] === 0xa7 };
}

/**
 * Compares the new state of the physical cube with the previous virtual state and derives the moves made.
 * Checks that the "last moves" field really explains the state change; otherwise requests a resync.
 * @returns {{moves:{base:string,amt:number}[], resync:boolean}}
 */
export function deriveMoves(prevCube, packet) {
  const target = packet.facelets;
  if (prevCube.toFacelets() === target) return { moves: [], resync: false };
  for (let k = 1; k <= packet.moves.length; k++) {
    const seq = packet.moves.slice(0, k).reverse(); // oldest first
    if (prevCube.apply(seq).toFacelets() === target) return { moves: seq, resync: false };
  }
  return { moves: [], resync: true };
}

// ---------------------------------------------------------------- encoding (tests / simulated cube)

/** State -> 20-byte packet, as a real cube would send it. `lastMoves`: most recent first. */
export function encodePacket(cube, lastMoves = [], { encrypt = false, k1 = 5, k2 = 11 } = {}) {
  const colors = cube.s;
  const nib = new Array(40).fill(0);
  const eo = new Array(12).fill(0);
  for (let c = 0; c < 8; c++) {
    const here = C_FACELET[c].map((i) => colors[i]);
    let found = false;
    for (let j = 0; j < 8 && !found; j++) {
      const home = C_FACELET[j].map(faceOf);
      for (let o = 0; o < 3 && !found; o++) {
        if (here.every((col, m) => col === home[(m - o + 3) % 3])) {
          nib[c] = j + 1;
          nib[c + 8] = (((o * CO_MASK[c]) % 3) + 3) % 3;
          found = true;
        }
      }
    }
    if (!found) throw new Error('Illegal state (corner)');
  }
  for (let e = 0; e < 12; e++) {
    const here = E_FACELET[e].map((i) => colors[i]);
    let found = false;
    for (let j = 0; j < 12 && !found; j++) {
      const home = E_FACELET[j].map(faceOf);
      for (let o = 0; o < 2 && !found; o++) {
        if (here.every((col, m) => col === home[(m - o + 2) % 2])) {
          nib[e + 16] = j + 1;
          eo[e] = o;
          found = true;
        }
      }
    }
    if (!found) throw new Error('Illegal state (edge)');
  }
  for (let i = 0; i < 3; i++) nib[28 + i] = eo[4 * i] * 8 + eo[4 * i + 1] * 4 + eo[4 * i + 2] * 2 + eo[4 * i + 3];
  lastMoves.slice(0, 4).forEach((m, i) => {
    nib[32 + 2 * i] = MOVE_FACES.indexOf(m.base) + 1;
    nib[33 + 2 * i] = m.amt; // 1 = clockwise, 2 = half turn, 3 = counter-clockwise
  });
  const plain = [];
  for (let i = 0; i < 20; i++) plain.push((nib[2 * i] << 4) | nib[2 * i + 1]);
  if (!encrypt) return Uint8Array.from(plain);
  const raw = plain.slice(0, 18).map((b, i) => (b - KEY[i + k1] - KEY[i + k2]) & 0xff);
  raw.push(0xa7, (k1 << 4) | k2);
  return Uint8Array.from(raw);
}

export { Cube, parseAlg };

// Protocole du cube GiiKER (i3 / Mi Smart Magic Cube / Hi-), porté de cstimer
// (src/js/hardware/giikercube.js). Module pur : pas de Bluetooth ici (voir web/bluetooth.js).
//
// Paquet de 20 octets, notifié sur la caractéristique 0xaadc du service 0xaadb.
// Si l'octet 18 vaut 0xa7, les 18 premiers octets sont "chiffrés" par une clé fixe
// (l'octet 19 choisit deux décalages dans la clé). Une fois en nibbles (4 bits) :
//   0-7   permutation des 8 coins (1..8)        8-15  orientation des coins (0..2, signe selon la position)
//   16-27 permutation des 12 arêtes (1..12)     28-30 orientation des arêtes (12 bits)
//   32-39 les 4 derniers mouvements, du plus récent au plus ancien : (face 1..6 = B D L U R F, sens)
// Le cube ne détecte que les tours de FACES : ni tranches (M, E, S) ni rotations du cube entier.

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
export const BATTERY_REQUEST = 0xb5; // à écrire sur chrWrite ; la réponse arrive sur chrRead (octet 1 = % batterie)

const KEY = [
  176, 81, 104, 224, 86, 137, 237, 119, 38, 26, 193, 161, 210, 126, 150, 81, 93, 13, 236, 249, 89, 235, 88, 24,
  113, 81, 214, 131, 130, 199, 2, 169, 39, 165, 171, 41,
];

// Positions (index de facelet kociemba URFDLB) de chaque coin / arête, dans l'ordre propre au GiiKER.
export const C_FACELET = [
  [26, 15, 29], [20, 8, 9], [18, 38, 6], [24, 27, 44], [51, 35, 17], [45, 11, 2], [47, 0, 36], [53, 42, 33],
];
export const E_FACELET = [
  [25, 28], [23, 12], [19, 7], [21, 41], [32, 16], [5, 10], [3, 37], [30, 43], [52, 34], [48, 14], [46, 1], [50, 39],
];
const CO_MASK = [-1, 1, -1, 1, 1, -1, 1, -1];
const MOVE_FACES = 'BDLURF';

const faceOf = (i) => FACES[(i / 9) | 0];

/** 20 octets -> nibbles (36 si chiffré, 40 sinon). */
export function toNibbles(bytes) {
  const raw = Array.from(bytes).slice(0, 20);
  if (raw.length < 20) throw new Error('Paquet GiiKER trop court');
  let data = raw;
  if (raw[18] === 0xa7) {
    const k1 = (raw[19] >> 4) & 0xf, k2 = raw[19] & 0xf;
    data = raw.slice(0, 18).map((b, i) => (b + KEY[i + k1] + KEY[i + k2]) & 0xff);
  }
  const nib = [];
  for (const b of data) nib.push((b >> 4) & 0xf, b & 0xf);
  return nib;
}

/** nibbles -> facelets (54 caractères URFDLB) */
export function nibblesToFacelets(nib) {
  const f = Array.from({ length: 54 }, (_, i) => faceOf(i));
  const eo = [];
  for (let i = 0; i < 3; i++) for (let mask = 8; mask; mask >>= 1) eo.push(nib[i + 28] & mask ? 1 : 0);
  for (let c = 0; c < 8; c++) {
    const piece = nib[c] - 1;
    const ori = (3 + nib[c + 8] * CO_MASK[c]) % 3;
    if (!(piece >= 0 && piece < 8)) throw new Error('Paquet GiiKER invalide (coin)');
    for (let n = 0; n < 3; n++) f[C_FACELET[c][(n + ori) % 3]] = faceOf(C_FACELET[piece][n]);
  }
  for (let e = 0; e < 12; e++) {
    const piece = nib[e + 16] - 1;
    const ori = eo[e];
    if (!(piece >= 0 && piece < 12)) throw new Error('Paquet GiiKER invalide (arête)');
    for (let n = 0; n < 2; n++) f[E_FACELET[e][(n + ori) % 2]] = faceOf(E_FACELET[piece][n]);
  }
  return f.join('');
}

/** nibbles -> derniers mouvements [{base, amt}], du plus récent au plus ancien */
export function nibblesToMoves(nib) {
  const out = [];
  for (let i = 32; i + 1 < nib.length && i < 40; i += 2) {
    const face = MOVE_FACES[nib[i] - 1];
    const a = (nib[i + 1] - 1) % 7; // 0 = quart horaire, 1 = demi-tour, 2 = quart anti-horaire
    if (face && a >= 0 && a <= 2) out.push({ base: face, amt: [1, 2, 3][a] });
  }
  return out;
}

/** Décode un paquet brut. */
export function decodePacket(bytes) {
  const nib = toNibbles(bytes);
  return { facelets: nibblesToFacelets(nib), moves: nibblesToMoves(nib), encrypted: bytes[18] === 0xa7 };
}

/**
 * Compare le nouvel état du cube physique à l'état virtuel précédent et en déduit les mouvements faits.
 * Vérifie que le champ "derniers mouvements" explique bien le changement d'état ; sinon demande une resynchronisation.
 * @returns {{moves:{base:string,amt:number}[], resync:boolean}}
 */
export function deriveMoves(prevCube, packet) {
  const target = packet.facelets;
  if (prevCube.toFacelets() === target) return { moves: [], resync: false };
  for (let k = 1; k <= packet.moves.length; k++) {
    const seq = packet.moves.slice(0, k).reverse(); // plus ancien d'abord
    if (prevCube.apply(seq).toFacelets() === target) return { moves: seq, resync: false };
  }
  return { moves: [], resync: true };
}

// ---------------------------------------------------------------- encodage (tests / cube simulé)

/** État -> paquet de 20 octets, comme le ferait un vrai cube. `lastMoves` : plus récent en premier. */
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
    if (!found) throw new Error('État illégal (coin)');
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
    if (!found) throw new Error('État illégal (arête)');
  }
  for (let i = 0; i < 3; i++) nib[28 + i] = eo[4 * i] * 8 + eo[4 * i + 1] * 4 + eo[4 * i + 2] * 2 + eo[4 * i + 3];
  lastMoves.slice(0, 4).forEach((m, i) => {
    nib[32 + 2 * i] = MOVE_FACES.indexOf(m.base) + 1;
    nib[33 + 2 * i] = m.amt; // 1 = horaire, 2 = demi-tour, 3 = anti-horaire
  });
  const plain = [];
  for (let i = 0; i < 20; i++) plain.push((nib[2 * i] << 4) | nib[2 * i + 1]);
  if (!encrypt) return Uint8Array.from(plain);
  const raw = plain.slice(0, 18).map((b, i) => (b - KEY[i + k1] - KEY[i + k2]) & 0xff);
  raw.push(0xa7, (k1 << 4) | k2);
  return Uint8Array.from(raw);
}

export { Cube, parseAlg };

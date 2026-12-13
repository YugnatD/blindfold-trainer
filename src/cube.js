// Modèle de cube 3x3 à 54 stickers.
//
// Les positions des stickers sont calculées par géométrie 3D (x = droite,
// y = haut, z = face avant), ce qui permet de générer TOUS les mouvements
// (faces, doubles couches, tranches, rotations) à partir d'une seule rotation
// de base, sans table écrite à la main.
//
// Ordre des faces et des stickers = facelets "kociemba" (URFDLB, 9 par face,
// lecture ligne par ligne), compatible avec cstimer / cubing.js.

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
const FACE_VEC = {
  U: [0, 1, 0], D: [0, -1, 0],
  R: [1, 0, 0], L: [-1, 0, 0],
  F: [0, 0, 1], B: [0, 0, -1],
};
const PIECE_ORDER = 'UDFBLR'; // ordre canonique des faces dans le nom d'une pièce (UFR, UBL, DF…)

// ---------------------------------------------------------------- géométrie

function stickerGeom(face, r, c) {
  switch (face) {
    case 'U': return [c - 1, 1, r - 1];
    case 'R': return [1, 1 - r, 1 - c];
    case 'F': return [c - 1, 1 - r, 1];
    case 'D': return [c - 1, -1, 1 - r];
    case 'L': return [-1, 1 - r, c - 1];
    case 'B': return [1 - c, 1 - r, -1];
  }
}

const vkey = (p, n) => `${p.join(',')}|${n.join(',')}`;
const faceOfVec = (v) =>
  v[0] === 1 ? 'R' : v[0] === -1 ? 'L' : v[1] === 1 ? 'U' : v[1] === -1 ? 'D' : v[2] === 1 ? 'F' : 'B';

export function pieceKeyOfFaces(faces) {
  return [...new Set(faces)]
    .sort((a, b) => PIECE_ORDER.indexOf(a) - PIECE_ORDER.indexOf(b))
    .join('');
}

export const STICKERS = []; // index -> {face, pos, n, type, piece}
const INDEX_BY_VEC = new Map();
FACES.forEach((f, fi) => {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const idx = fi * 9 + r * 3 + c;
      const pos = stickerGeom(f, r, c);
      const n = FACE_VEC[f];
      const faces = [];
      if (pos[0]) faces.push(pos[0] > 0 ? 'R' : 'L');
      if (pos[1]) faces.push(pos[1] > 0 ? 'U' : 'D');
      if (pos[2]) faces.push(pos[2] > 0 ? 'F' : 'B');
      const type = ['', 'center', 'edge', 'corner'][faces.length];
      STICKERS[idx] = { face: f, pos, n, type, piece: pieceKeyOfFaces(faces) };
      INDEX_BY_VEC.set(vkey(pos, n), idx);
    }
  }
});

export const TYPE_OF = STICKERS.map((s) => s.type);
export const PIECE_OF = STICKERS.map((s) => s.piece);

// Pièces : clé -> {type, locs} avec locs dans l'ordre cyclique (même chiralité partout)
export const PIECES = new Map();
for (let i = 0; i < 54; i++) {
  const s = STICKERS[i];
  if (s.type === 'center') continue;
  if (!PIECES.has(s.piece)) PIECES.set(s.piece, { type: s.type, locs: [] });
  PIECES.get(s.piece).locs.push(i);
}
for (const p of PIECES.values()) {
  if (p.type === 'corner') {
    const [a, b, c] = p.locs.map((l) => STICKERS[l].n);
    const cross = [
      b[1] * c[2] - b[2] * c[1],
      b[2] * c[0] - b[0] * c[2],
      b[0] * c[1] - b[1] * c[0],
    ];
    if (a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2] < 0) p.locs = [p.locs[0], p.locs[2], p.locs[1]];
  }
}

/** sticker "face|pièce" -> index. ex: LOC_BY_FACE_PIECE.get('U|UR') */
export const LOC_BY_FACE_PIECE = new Map();
for (let i = 0; i < 54; i++) {
  const s = STICKERS[i];
  if (s.type !== 'center') LOC_BY_FACE_PIECE.set(`${s.face}|${s.piece}`, i);
}

/** Les stickers de la pièce de `loc`, dans l'ordre cyclique, en commençant par `loc`. */
export function cyc(loc) {
  const locs = PIECES.get(PIECE_OF[loc]).locs;
  const k = locs.indexOf(loc);
  return locs.map((_, i) => locs[(k + i) % locs.length]);
}

/** "UR" / "LUB" -> index de sticker (1re lettre = face du sticker). */
export function locFromSpec(spec) {
  const key = pieceKeyOfFaces(spec.split(''));
  const loc = LOC_BY_FACE_PIECE.get(`${spec[0]}|${key}`);
  if (loc === undefined) throw new Error(`Sticker inconnu : "${spec}"`);
  return loc;
}

/** index de sticker -> "UR" / "LUB" (1re lettre = face du sticker). */
export function specOfLoc(loc) {
  const s = STICKERS[loc];
  return s.face + s.piece.replace(s.face, '');
}

// ---------------------------------------------------------------- mouvements

const ROT = {
  x: (v) => [v[0], v[2], -v[1]],
  y: (v) => [-v[2], v[1], v[0]],
  z: (v) => [v[1], -v[0], v[2]],
};
const AXIS_IDX = { x: 0, y: 1, z: 2 };

// dir = +1 : sens horaire vu de la face (pour U, R, F) ; -1 pour les faces opposées
export const MOVE_SPECS = {
  R: { axis: 'x', layers: [1], dir: 1 },
  L: { axis: 'x', layers: [-1], dir: -1 },
  U: { axis: 'y', layers: [1], dir: 1 },
  D: { axis: 'y', layers: [-1], dir: -1 },
  F: { axis: 'z', layers: [1], dir: 1 },
  B: { axis: 'z', layers: [-1], dir: -1 },
  Rw: { axis: 'x', layers: [0, 1], dir: 1 },
  Lw: { axis: 'x', layers: [-1, 0], dir: -1 },
  Uw: { axis: 'y', layers: [0, 1], dir: 1 },
  Dw: { axis: 'y', layers: [-1, 0], dir: -1 },
  Fw: { axis: 'z', layers: [0, 1], dir: 1 },
  Bw: { axis: 'z', layers: [-1, 0], dir: -1 },
  M: { axis: 'x', layers: [0], dir: -1 },
  E: { axis: 'y', layers: [0], dir: -1 },
  S: { axis: 'z', layers: [0], dir: 1 },
  x: { axis: 'x', layers: [-1, 0, 1], dir: 1 },
  y: { axis: 'y', layers: [-1, 0, 1], dir: 1 },
  z: { axis: 'z', layers: [-1, 0, 1], dir: 1 },
};

export const FACE_MOVES = ['U', 'D', 'L', 'R', 'F', 'B'];
export const WIDE_MOVES = ['Uw', 'Dw', 'Lw', 'Rw', 'Fw', 'Bw'];
export const axisOf = (base) => MOVE_SPECS[base].axis;

// compose(a, b) : d'abord a, puis b. Une permutation `d` envoie le sticker i en d[i].
export function compose(a, b) {
  const r = new Uint8Array(54);
  for (let i = 0; i < 54; i++) r[i] = b[a[i]];
  return r;
}
export function invertPerm(a) {
  const r = new Uint8Array(54);
  for (let i = 0; i < 54; i++) r[a[i]] = i;
  return r;
}
export const IDENTITY = Uint8Array.from({ length: 54 }, (_, i) => i);

const quarterCache = new Map();
function quarterPerm(base) {
  if (quarterCache.has(base)) return quarterCache.get(base);
  const spec = MOVE_SPECS[base];
  const turn = ROT[spec.axis];
  const k = spec.dir > 0 ? 1 : 3;
  const d = new Uint8Array(54);
  for (let i = 0; i < 54; i++) {
    const s = STICKERS[i];
    if (!spec.layers.includes(s.pos[AXIS_IDX[spec.axis]])) {
      d[i] = i;
      continue;
    }
    let p = s.pos, n = s.n;
    for (let t = 0; t < k; t++) { p = turn(p); n = turn(n); }
    d[i] = INDEX_BY_VEC.get(vkey(p, n));
  }
  quarterCache.set(base, d);
  return d;
}

/** Permutation d'un mouvement {base, amt} (amt : 1 = x, 2 = x2, 3 = x'). */
export function movePerm(base, amt) {
  const q = quarterPerm(base);
  let d = IDENTITY;
  for (let i = 0; i < amt; i++) d = compose(d, q);
  return d;
}

const TOKEN_RE = /^([URFDLB]w|[URFDLBurfdlb]|[MESxyz])(2'?|'2?|')?$/;

/** "R U' Lw2" -> [{base:'R',amt:1},{base:'U',amt:3},{base:'Lw',amt:2}] */
export function parseAlg(str) {
  if (Array.isArray(str)) return str;
  const toks = str.replace(/[()[\],]/g, ' ').trim().split(/\s+/).filter(Boolean);
  return toks.map((t) => {
    const m = TOKEN_RE.exec(t);
    if (!m) throw new Error(`Mouvement invalide : "${t}"`);
    let base = m[1];
    if (/^[urfdlb]$/.test(base)) base = base.toUpperCase() + 'w';
    const mod = m[2];
    const amt = !mod ? 1 : mod === "'" ? 3 : 2;
    return { base, amt };
  });
}

export const moveToString = (m) => m.base + ['', '2', "'"][m.amt - 1];
export const algToString = (tokens) => tokens.map(moveToString).join(' ');

export function invertAlg(tokens) {
  return parseAlg(tokens).slice().reverse().map((m) => ({ base: m.base, amt: (4 - m.amt) % 4 }));
}

/** Fusionne les mouvements consécutifs sur la même couche (L L → L2, R R' → rien). */
export function simplifyAlg(tokens) {
  const out = [];
  for (const m of parseAlg(tokens)) {
    const last = out[out.length - 1];
    if (last && last.base === m.base) {
      last.amt = (last.amt + m.amt) % 4;
      if (last.amt === 0) out.pop();
    } else out.push({ ...m });
  }
  return out;
}

export function algPerm(tokens) {
  let d = IDENTITY;
  for (const m of parseAlg(tokens)) d = compose(d, movePerm(m.base, m.amt));
  return d;
}

// ---------------------------------------------------------------- rotations de tout le cube

function faceMapOfPerm(d) {
  const map = {};
  FACES.forEach((f, fi) => { map[f] = FACES[(d[fi * 9 + 4] / 9) | 0]; });
  return map;
}

/** Les 24 orientations : {name: "x y", map: {U:'F', ...}} (map : face -> face où elle atterrit). */
export const ROTATIONS = (() => {
  const seen = new Map();
  const queue = [{ seq: [], d: IDENTITY }];
  while (queue.length) {
    const { seq, d } = queue.shift();
    const key = FACES.map((f, fi) => d[fi * 9 + 4]).join(',');
    if (seen.has(key)) continue;
    seen.set(key, { name: seq.join(' '), map: faceMapOfPerm(d), perm: d });
    for (const r of ['y', 'x', 'z']) queue.push({ seq: [...seq, r], d: compose(d, movePerm(r, 1)) });
  }
  return [...seen.values()];
})();

/** Réécrit un algo comme si le cube avait été tourné (substitution des faces). */
export function rotateAlg(tokens, faceMap) {
  return parseAlg(tokens).map((m) => {
    if (!/^[URFDLB]w?$/.test(m.base)) throw new Error(`Rotation d'algo impossible avec "${m.base}"`);
    return { base: faceMap[m.base[0]] + m.base.slice(1), amt: m.amt };
  });
}

// ---------------------------------------------------------------- état du cube

export class Cube {
  /** @param {string[]} s 54 couleurs (lettre de la face d'origine) */
  constructor(s) {
    this.s = s;
  }
  static solved() {
    return new Cube(Array.from({ length: 54 }, (_, i) => FACES[(i / 9) | 0]));
  }
  static fromScramble(str) {
    return Cube.solved().apply(str);
  }
  /** 54 caractères URFDLB (ordre kociemba). */
  static fromFacelets(str) {
    if (str.length !== 54) throw new Error('54 facelets attendus');
    return new Cube(str.split(''));
  }
  toFacelets() {
    return this.s.join('');
  }
  clone() {
    return new Cube(this.s.slice());
  }
  applyPerm(d) {
    const n = new Array(54);
    for (let i = 0; i < 54; i++) n[d[i]] = this.s[i];
    return new Cube(n);
  }
  apply(alg) {
    return this.applyPerm(algPerm(alg));
  }
  /** Chaque face est unie (ignore l'orientation globale du cube). */
  isSolved() {
    for (let f = 0; f < 6; f++) {
      for (let i = 1; i < 9; i++) if (this.s[f * 9 + i] !== this.s[f * 9]) return false;
    }
    return true;
  }
  /** Résolu ET orienté (blanc dessus, vert devant). */
  isSolvedOriented() {
    return this.s.every((c, i) => c === FACES[(i / 9) | 0]);
  }
  /** Remet les centres en place (U dessus, F devant) par une rotation du cube entier. */
  normalizeOrientation() {
    for (const r of ROTATIONS) {
      const c = this.applyPerm(r.perm);
      if (FACES.every((f, fi) => c.s[fi * 9 + 4] === f)) return c;
    }
    throw new Error('Centres invalides');
  }
}

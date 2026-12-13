// Géométrie de la vue 3D CSS (pure, testable sans navigateur).
//
// Repères : le moteur a y vers le HAUT ; CSS a y vers le BAS (x droite, z vers l'observateur).
// Un sticker = un carré posé sur la face de sa pièce : translation au centre de la pièce,
// rotation vers sa face, puis décalage d'une demi-pièce vers l'extérieur.

import { STICKERS, MOVE_SPECS, FACES } from './cube.js';

export const SZ = 52; // taille d'une pièce en px

export const FACE_ROT = {
  U: { axis: 'X', deg: 90 }, D: { axis: 'X', deg: -90 },
  F: null, B: { axis: 'Y', deg: 180 },
  R: { axis: 'Y', deg: 90 }, L: { axis: 'Y', deg: -90 },
};
const rotStr = (r) => (r ? `rotate${r.axis}(${r.deg}deg)` : '');

/** Positions des 26 pièces visibles (repère moteur, -1..1). */
export const CUBIE_POSITIONS = (() => {
  const out = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) out.push([x, y, z]);
  return out;
})();
export const cubieKey = (pos) => pos.join(',');

/** Placement d'une pièce (son centre) dans la scène. */
export function cubieTransform(pos) {
  return `translate3d(${pos[0] * SZ}px, ${-pos[1] * SZ}px, ${pos[2] * SZ}px)`;
}
/** Une face noire du corps de la pièce, dans le repère de la pièce. */
export function plateTransform(face) {
  return `${rotStr(FACE_ROT[face])} translateZ(${SZ / 2}px)`;
}
/** Un sticker, dans le repère de la pièce (posé 1px au-dessus de la face noire). */
export function stickerLocalTransform(face) {
  return `${rotStr(FACE_ROT[face])} translateZ(${SZ / 2 + 1}px)`;
}

/** Animation d'un mouvement {base, amt} : axe CSS, angle en degrés, stickers concernés. */
export function moveAnimation(token) {
  const spec = MOVE_SPECS[token.base];
  const axisIdx = { x: 0, y: 1, z: 2 }[spec.axis];
  const quarters = token.amt === 3 ? -1 : token.amt;
  // sens CSS d'un quart de tour du moteur : x -> rotateX(+90°), y -> rotateY(-90°), z -> rotateZ(+90°)
  const deg = { x: 90, y: -90, z: 90 }[spec.axis] * spec.dir * quarters;
  const idx = [];
  for (let i = 0; i < 54; i++) if (spec.layers.includes(STICKERS[i].pos[axisIdx])) idx.push(i);
  const cubies = CUBIE_POSITIONS.filter((p) => spec.layers.includes(p[axisIdx]));
  return { axis: spec.axis.toUpperCase(), deg, idx, cubies, ms: token.amt === 2 ? 260 : 170 };
}

/** Transformation d'une pièce pendant l'animation : rotation autour du centre du cube, puis placement. */
export const cubieAnimTransform = (anim, pos) => `rotate${anim.axis}(${anim.deg}deg) ${cubieTransform(pos)}`;

/** Centre d'une pièce dans le repère CSS. */
export const cubieCenterCss = (pos) => [pos[0] * SZ, -pos[1] * SZ, pos[2] * SZ];

// ---- aides pour les tests : on applique les matrices CSS à la main
export function cssRotate(axis, deg, v) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const [x, y, z] = v;
  if (axis === 'X') return [x, y * c - z * s, y * s + z * c];
  if (axis === 'Y') return [x * c + z * s, y, -x * s + z * c];
  return [x * c - y * s, x * s + y * c, z];
}
/** Centre (repère CSS) d'un sticker et sa normale sortante. */
export function stickerCenterCss(i) {
  const s = STICKERS[i];
  const n = [s.n[0], -s.n[1], s.n[2]];
  const c = [s.pos[0] * SZ + (n[0] * SZ) / 2, -s.pos[1] * SZ + (n[1] * SZ) / 2, s.pos[2] * SZ + (n[2] * SZ) / 2];
  return { c, n };
}
export { FACES };

// Geometry of the CSS 3D view (pure, testable without a browser).
//
// Frames: the engine has y pointing UP; CSS has y pointing DOWN (x right, z toward the viewer).
// A sticker = a square placed on its piece's face: translation to the piece's center,
// rotation toward its face, then an offset of half a piece outward.

import { STICKERS, MOVE_SPECS, FACES } from './cube.js';

export const SZ = 52; // size of a piece in px

export const FACE_ROT = {
  U: { axis: 'X', deg: 90 }, D: { axis: 'X', deg: -90 },
  F: null, B: { axis: 'Y', deg: 180 },
  R: { axis: 'Y', deg: 90 }, L: { axis: 'Y', deg: -90 },
};
const rotStr = (r) => (r ? `rotate${r.axis}(${r.deg}deg)` : '');

/** Positions of the 26 visible pieces (engine frame, -1..1). */
export const CUBIE_POSITIONS = (() => {
  const out = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) out.push([x, y, z]);
  return out;
})();
export const cubieKey = (pos) => pos.join(',');

/** Placement of a piece (its center) in the scene. */
export function cubieTransform(pos) {
  return `translate3d(${pos[0] * SZ}px, ${-pos[1] * SZ}px, ${pos[2] * SZ}px)`;
}
/** A black face of the piece's body, in the piece's frame. */
export function plateTransform(face) {
  return `${rotStr(FACE_ROT[face])} translateZ(${SZ / 2}px)`;
}
/** A sticker, in the piece's frame (placed 1px above the black face). */
export function stickerLocalTransform(face) {
  return `${rotStr(FACE_ROT[face])} translateZ(${SZ / 2 + 1}px)`;
}

/** Animation of a move {base, amt}: CSS axis, angle in degrees, affected stickers. */
export function moveAnimation(token) {
  const spec = MOVE_SPECS[token.base];
  const axisIdx = { x: 0, y: 1, z: 2 }[spec.axis];
  const quarters = token.amt === 3 ? -1 : token.amt;
  // CSS direction of an engine quarter turn: x -> rotateX(+90°), y -> rotateY(-90°), z -> rotateZ(+90°)
  const deg = { x: 90, y: -90, z: 90 }[spec.axis] * spec.dir * quarters;
  const idx = [];
  for (let i = 0; i < 54; i++) if (spec.layers.includes(STICKERS[i].pos[axisIdx])) idx.push(i);
  const cubies = CUBIE_POSITIONS.filter((p) => spec.layers.includes(p[axisIdx]));
  return { axis: spec.axis.toUpperCase(), deg, idx, cubies, ms: token.amt === 2 ? 260 : 170 };
}

/** Transform of a piece during the animation: rotation around the cube's center, then placement. */
export const cubieAnimTransform = (anim, pos) => `rotate${anim.axis}(${anim.deg}deg) ${cubieTransform(pos)}`;

/** Center of a piece in the CSS frame. */
export const cubieCenterCss = (pos) => [pos[0] * SZ, -pos[1] * SZ, pos[2] * SZ];

// ---- test helpers: we apply the CSS matrices by hand
export function cssRotate(axis, deg, v) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const [x, y, z] = v;
  if (axis === 'X') return [x, y * c - z * s, y * s + z * c];
  if (axis === 'Y') return [x * c + z * s, y, -x * s + z * c];
  return [x * c - y * s, x * s + y * c, z];
}
/** Center (CSS frame) of a sticker and its outward normal. */
export function stickerCenterCss(i) {
  const s = STICKERS[i];
  const n = [s.n[0], -s.n[1], s.n[2]];
  const c = [s.pos[0] * SZ + (n[0] * SZ) / 2, -s.pos[1] * SZ + (n[1] * SZ) / 2, s.pos[2] * SZ + (n[2] * SZ) / 2];
  return { c, n };
}
export { FACES };

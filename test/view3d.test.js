import test from 'node:test';
import assert from 'node:assert/strict';
import { STICKERS, MOVE_SPECS, movePerm } from '../src/cube.js';
import { FACE_ROT, moveAnimation, cssRotate, stickerCenterCss, SZ } from '../src/view3d.js';

const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

test('each face points outward (CSS rotation of +z = the face\'s CSS normal)', () => {
  const nCss = { U: [0, -1, 0], D: [0, 1, 0], F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] };
  for (const [f, r] of Object.entries(FACE_ROT)) {
    const v = r ? cssRotate(r.axis, r.deg, [0, 0, 1]) : [0, 0, 1];
    assert.ok(close(v, nCss[f]), `${f}: ${v}`);
  }
});

test('each move\'s CSS animation sends every sticker exactly where the engine moves it', () => {
  for (const base of Object.keys(MOVE_SPECS)) {
    for (const amt of [1, 2, 3]) {
      const anim = moveAnimation({ base, amt });
      const dest = movePerm(base, amt);
      const inLayer = new Set(anim.idx);
      for (let i = 0; i < 54; i++) {
        const from = stickerCenterCss(i), to = stickerCenterCss(dest[i]);
        if (!inLayer.has(i)) {
          assert.equal(dest[i], i, `${base}${amt}: sticker ${i} outside the layer was moved`);
          continue;
        }
        const c = cssRotate(anim.axis, anim.deg, from.c), n = cssRotate(anim.axis, anim.deg, from.n);
        assert.ok(close(c, to.c) && close(n, to.n), `${base}${amt}: sticker ${i} -> ${dest[i]}`);
      }
    }
  }
});

test('the 54 stickers have distinct centers', () => {
  const set = new Set(STICKERS.map((_, i) => stickerCenterCss(i).c.map((x) => Math.round(x)).join(',')));
  assert.equal(set.size, 54);
  assert.equal(SZ, 52);
});

import { CUBIE_POSITIONS, cubieCenterCss } from '../src/view3d.js';

test('whole pieces: a piece\'s CSS rotation brings it to the piece where the engine sends its stickers', () => {
  assert.equal(CUBIE_POSITIONS.length, 26);
  for (const base of Object.keys(MOVE_SPECS)) {
    for (const amt of [1, 2, 3]) {
      const anim = moveAnimation({ base, amt });
      const dest = movePerm(base, amt);
      const posKey = (p) => p.join(',');
      const centers = new Map(CUBIE_POSITIONS.map((p) => [posKey(cubieCenterCss(p).map((v) => Math.round(v) + 0)), p]));
      for (const i of anim.idx) {
        const from = STICKERS[i].pos, to = STICKERS[dest[i]].pos;
        const r0 = (v) => Math.round(v) + 0; // avoids -0
        const moved = cssRotate(anim.axis, anim.deg, cubieCenterCss(from)).map(r0);
        assert.deepEqual(moved, cubieCenterCss(to).map(r0), `${base}${amt}: piece ${from} -> ${to}`);
        assert.ok(centers.has(posKey(moved)));
      }
      // the animated pieces = those that carry at least one sticker of the layer
      const expected = new Set(anim.idx.map((i) => STICKERS[i].pos.join(',')));
      assert.deepEqual(new Set(anim.cubies.map((p) => p.join(','))), expected, `${base}${amt}: animated pieces`);
    }
  }
});

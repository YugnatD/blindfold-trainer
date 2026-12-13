// Test de fumée de l'interface web (web/app.js) avec un faux DOM minimal :
// vérifie que l'app démarre, calcule le mémo, suit une exécution complète au clavier,
// détecte une erreur et son annulation, et que l'enregistreur identifie un algo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube } from '../src/cube.js';
import { BldSolver } from '../src/bld.js';
import { tPerm } from '../src/presets.js';

import { all, $, key, press } from './helpers/fake-dom.js';

// valeurs du formulaire avant le chargement de l'app
for (const [id, v] of [['#cfgPreset', 'tPerm']]) $(id).value = v;

await import('../web/app.js');

const SCR = "B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' B D R B2 D B' D' U";
const expected = new BldSolver(tPerm).plan(Cube.fromScramble(SCR));

test('démarrage : cube dessiné, mémo calculé', () => {
  assert.equal(all.filter((e) => e._cls.has('st') && !e._cls.has('s3')).length, 54, 'patron');
  assert.equal(all.filter((e) => e._cls.has('s3')).length, 54, 'vue 3D');
  assert.equal(all.filter((e) => e._cls.has('cubie')).length, 26, 'pièces');
  assert.ok($('#memoEdges').children.length > 0);
  assert.match($('#solverInfo').textContent, /Arêtes : buffer B, cible de l'algo D/); // T-Perm : buffer UR (B), cible UL (D)
  assert.match($('#solverInfo').textContent, /Coins : buffer E/); // coins buffer UBL (sticker L = E)
});

test('mélange appliqué : le mémo affiché = celui du moteur', () => {
  $('#scrambleInput').value = SCR;
  $('#btnApply').click();
  assert.equal($('#memoEdges').children.map((c) => c.textContent).join(' '), expected.memo.edges.pairs);
  assert.equal($('#memoCorners').children.map((c) => c.textContent).join(' '), expected.memo.corners.pairs);
  assert.equal(document.querySelectorAll('.step').length, expected.steps.length);
});

test('exécution : une erreur est signalée puis corrigée, puis la séquence se termine', () => {
  $('#btnStart').click();
  assert.match($('#banner').textContent, /Lettre /);
  assert.ok(document.querySelectorAll('.step').some((e) => e._cls.has('cur')));
  assert.ok(document.querySelectorAll('.st').some((e) => e._cls.has('tgt')), 'sticker cible surligné');
  const s3 = document.querySelectorAll('.s3');
  assert.ok(s3.some((e) => e._cls.has('tgt')), 'cible aussi surlignée en 3D');

  const moves = expected.steps.flatMap((s) => [...s.setup, ...s.alg, ...s.undo]);
  key(moves[0].base === 'B' ? 'd' : 'b'); // un mouvement qui n'est pas le premier attendu
  assert.ok($('#banner')._cls.has('bad'));
  assert.match($('#banner').textContent, /Corrige avec/);
  key('Backspace'); // annule : retour sur la voie
  assert.ok(!$('#banner')._cls.has('bad'));

  // le plan affiché n'utilise que des faces et les tranches M, E : jamais de double couche (Lw, Dw…)
  const chips = document.querySelectorAll('.chip').map((c) => c.textContent);
  assert.ok(chips.length > 20 && chips.every((t) => /^[UDLRFBME](2|')?$/.test(t)), chips.filter((t) => !/^[UDLRFBME](2|')?$/.test(t)).join(' '));
  assert.ok(chips.some((t) => /^[ME]/.test(t)), 'les mises en place d\'arêtes utilisent des tranches');
  moves.forEach(press);
  assert.ok($('#banner')._cls.has('ok'), $('#banner').textContent);
  assert.match($('#banner').textContent, /résolu/);
});

test('enregistreur : identifie l\'algo d\'échange des coins', () => {
  $('#btnRecStart').click();
  "R U' R' U' R U R' F' R U R' U' R' F R".split(' ').forEach((t) => press({ base: t[0], amt: t.endsWith("'") ? 3 : 1 }));
  assert.match($('#recAlg').textContent, /^R U' R' U' R U R' F' R U R' U' R' F R$/);
  $('#btnRecStop').click();
  const out = $('#recOut').textContent;
  assert.match(out, /UBL → DFR/);
  assert.match(out, /UB → UL/);
});

test('réglages : les deux préréglages T-Perm et J-Perm, avec leurs mouvements de mise en place', async () => {
  assert.equal($('#cfgEdgeSetup').value, 'L D M E');
  assert.equal($('#cfgCornerSetup').value, 'D F R');
  // passage au préréglage J-Perm : même buffer UR, cible UF
  $('#cfgPreset').value = 'jPerm';
  $('#cfgPreset').listeners.change.forEach((f) => f({ target: $('#cfgPreset') }));
  assert.match($('#cfgEdgeAlg').value, /^R U R' F' R U R' U' R' F R2 U' R' U'$/);
  await $('#btnCfgApply').click();
  assert.match($('#solverInfo').textContent, /Arêtes : buffer B, cible de l'algo C/);
  // retour à T-Perm
  $('#cfgPreset').value = 'tPerm';
  $('#cfgPreset').listeners.change.forEach((f) => f({ target: $('#cfgPreset') }));
  await $('#btnCfgApply').click();
  assert.match($('#solverInfo').textContent, /Arêtes : buffer B, cible de l'algo D/);
  // un mouvement de mise en place inconnu est refusé proprement
  $('#cfgEdgeSetup').value = 'L D Q';
  await $('#btnCfgApply').click();
  assert.ok($('#status')._cls.has('err'));
  $('#cfgEdgeSetup').value = 'L D M E';
  await $('#btnCfgApply').click();
});

test('« Rétablir les réglages par défaut » : retour à la T-Perm de l\'utilisateur, quel que soit le choix enregistré', async () => {
  // l'utilisateur avait choisi J-Perm et un algo à lui
  $('#cfgPreset').value = 'jPerm';
  $('#cfgPreset').listeners.change.forEach((f) => f({ target: $('#cfgPreset') }));
  $('#cfgEdgeSetup').value = 'L D';
  await $('#btnCfgApply').click();
  assert.match($('#solverInfo').textContent, /cible de l'algo C/);
  await $('#btnCfgReset').click();
  assert.equal($('#cfgPreset').value, 'tPerm');
  assert.equal($('#cfgEdgeAlg').value, "R U R' U' R' F R2 U' R' U' R U R' F'", 'ton algo T-perm');
  assert.equal($('#cfgEdgeBuf').value, 'UR');
  assert.equal($('#cfgEdgeSetup').value, 'L D M E');
  assert.equal($('#cfgCornerSetup').value, 'D F R');
  assert.match($('#solverInfo').textContent, /Arêtes : buffer B, cible de l'algo D/);
  assert.match($('#status').textContent, /par défaut rétablis \(T-Perm\)/);
});

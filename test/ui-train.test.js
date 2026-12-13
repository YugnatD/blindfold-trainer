// Onglet « Entraînement » : cas, chronomètre, erreurs, statistiques (cube virtuel, au clavier).
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fake-dom.js';
import { all, $, key, press } from './helpers/fake-dom.js';
import { Cube, parseAlg } from '../src/cube.js';
import { GROUPS } from '../src/trainer.js';

await import('../web/app.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const change = (id, patch) => { Object.assign($(id), patch); ($(id).listeners.change ?? []).forEach((f) => f({ target: $(id) })); };
const netFacelets = () => all.filter((e) => e._cls.has('st') && !e._cls.has('s3') && !e.detached).map((e) => e.dataset.c).join('');
const seqTokens = () => $('#trSeq').children.map((c) => parseAlg(c.textContent)[0]);
const currentId = () => $('#trCases').children.find((c) => c._cls.has('cur'))?.textContent;

test('onglet : bascule entre Blind et Entraînement', async () => {
  assert.equal(document.body.dataset.tab, 'bld');
  await $('#tabTrain').click();
  assert.equal(document.body.dataset.tab, 'train');
  assert.equal($('#tabTrain').attrs?.['aria-pressed'] ?? 'true', 'true');
  assert.equal($('#trCases').children.length, 21, 'les 21 PLL proposés');
  assert.ok($('#trCases').children.every((c) => c._cls.has('sel')), 'tous sélectionnés par défaut');
});

test('cas suivant : l\'état du cas est posé sur le cube, l\'algo le résout, le temps est enregistré', async () => {
  change('#trAuto', { checked: false });
  change('#trShowAlg', { checked: true }); // affiche la séquence pour que le test la lise
  await $('#trNext').click();
  const id = currentId();
  assert.ok(id, 'un cas est en cours');
  assert.match($('#trBanner').textContent, /Cas : \?/, 'le nom est caché tant que le cas n\'est pas résolu');
  const entry = GROUPS.pll.cases.find((c) => c.id === id);
  const tokens = seqTokens();
  assert.ok(tokens.length >= entry.alg.split(' ').length - 2);
  assert.ok(!Cube.fromFacelets(netFacelets()).isSolved(), 'le cube affiché est dans l\'état du cas');
  tokens.forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'), $('#trBanner').textContent);
  assert.match($('#trBanner').textContent, new RegExp(`${entry.name}`));
  assert.ok(Cube.fromFacelets(netFacelets()).isSolvedOriented());
  assert.match($('#trTimer').textContent, /^\d+\.\d\d s$/);
  const row = $('#trStatsBody').children.find((r) => r.children[0].textContent === id);
  assert.equal(row.children[1].textContent, '1', 'un essai enregistré');
  assert.equal(row.children[4].textContent, '0/1', 'sans erreur');
});

test('une erreur est signalée, corrigeable, et comptée dans les statistiques', async () => {
  await $('#trNext').click();
  const id = currentId();
  const tokens = seqTokens();
  press(tokens[0]);
  key(tokens[1].base === 'B' ? 'd' : 'b'); // mouvement faux
  await sleep(5);
  assert.ok($('#trBanner')._cls.has('bad'));
  assert.match($('#trBanner').textContent, /Corrige avec/);
  key('Backspace'); // annule : retour sur la voie
  assert.ok(!$('#trBanner')._cls.has('bad'));
  tokens.slice(1).forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'));
  assert.match($('#trBanner').textContent, /1 erreur/);
  const row = $('#trStatsBody').children.find((r) => r.children[0].textContent === id);
  assert.match(row.children[4].textContent, /^1\/\d+$/);
  assert.equal(row.children[3].textContent === '—' || /s$/.test(row.children[3].textContent), true);
});

test('sélection : on n\'entraîne que les cas cochés ; double-clic = ce cas précis ; Tous / Aucun', async () => {
  await $('#trNone').click();
  assert.ok($('#trCases').children.every((c) => !c._cls.has('sel')));
  await $('#trNext').click();
  assert.match($('#status').textContent, /au moins un cas/);
  const ua = $('#trCases').children.find((c) => c.textContent === 'Ua');
  await ua.click();
  assert.ok($('#trCases').children.find((c) => c.textContent === 'Ua')._cls.has('sel'));
  for (let i = 0; i < 5; i++) { await $('#trNext').click(); assert.equal(currentId(), 'Ua'); }
  await $('#trAll').click();
  const h = $('#trCases').children.find((c) => c.textContent === 'H');
  await Promise.all((h.listeners.dblclick ?? []).map((f) => f()));
  assert.equal(currentId(), 'H');
  assert.ok(true);
});

test('série « Algos du blind » : les 4 algos, sans AUF, avec le nom visible', async () => {
  change('#trGroup', { value: 'bld' });
  assert.deepEqual($('#trCases').children.map((c) => c.textContent), ['T', 'J', 'C', 'P']);
  await $('#trNext').click();
  assert.match($('#trBanner').textContent, /Cas : (Échange|Parité)/, 'le nom est affiché (pas de reconnaissance à faire)');
  const tokens = seqTokens();
  const entry = GROUPS.bld.cases.find((c) => $('#trBanner').textContent.includes(c.name));
  assert.equal(tokens.map((m) => m.base + m.amt).join(' '), parseAlg(entry.alg).map((m) => m.base + m.amt).join(' '), 'séquence = l\'algo, sans AUF');
  tokens.forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'));
});

test('« Enchaîner » : le cas suivant arrive tout seul après la réussite', async () => {
  change('#trGroup', { value: 'pll' });
  await $('#trAll').click();
  change('#trAuto', { checked: true });
  await $('#trNext').click();
  const first = currentId();
  seqTokens().forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'));
  await sleep(1700);
  assert.ok(!$('#trBanner')._cls.has('ok'), 'un nouveau cas est en cours');
  assert.notEqual(currentId(), first, 'et ce n\'est pas le même cas');
  change('#trAuto', { checked: false });
});

test('arrêt de l\'entraînement et retour à l\'onglet Blind', async () => {
  await $('#trStop').click();
  assert.match($('#trBanner').textContent, /Choisis une série/);
  await $('#tabBld').click();
  assert.equal(document.body.dataset.tab, 'bld');
});

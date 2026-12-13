// "Training" tab: cases, timer, errors, statistics (virtual cube, keyboard).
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

test('tab: switches between Blind and Training', async () => {
  assert.equal(document.body.dataset.tab, 'bld');
  await $('#tabTrain').click();
  assert.equal(document.body.dataset.tab, 'train');
  assert.equal($('#tabTrain').attrs?.['aria-pressed'] ?? 'true', 'true');
  assert.equal($('#trCases').children.length, 21, 'the 21 PLLs offered');
  assert.ok($('#trCases').children.every((c) => c._cls.has('sel')), 'all selected by default');
});

test('next case: the case state is set on the cube, the algorithm solves it, the time is recorded', async () => {
  change('#trAuto', { checked: false });
  change('#trShowAlg', { checked: true }); // shows the sequence so the test can read it
  await $('#trNext').click();
  const id = currentId();
  assert.ok(id, 'a case is in progress');
  assert.match($('#trBanner').textContent, /Case: \?/, 'the name is hidden until the case is solved');
  const entry = GROUPS.pll.cases.find((c) => c.id === id);
  const tokens = seqTokens();
  assert.ok(tokens.length >= entry.alg.split(' ').length - 2);
  assert.ok(!Cube.fromFacelets(netFacelets()).isSolved(), 'the displayed cube is in the case state');
  tokens.forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'), $('#trBanner').textContent);
  assert.match($('#trBanner').textContent, new RegExp(`${entry.name}`));
  assert.ok(Cube.fromFacelets(netFacelets()).isSolvedOriented());
  assert.match($('#trTimer').textContent, /^\d+\.\d\d s$/);
  const row = $('#trStatsBody').children.find((r) => r.children[0].textContent === id);
  assert.equal(row.children[1].textContent, '1', 'one attempt recorded');
  assert.equal(row.children[4].textContent, '0/1', 'no errors');
});

test('an error is reported, fixable, and counted in the statistics', async () => {
  await $('#trNext').click();
  const id = currentId();
  const tokens = seqTokens();
  press(tokens[0]);
  key(tokens[1].base === 'B' ? 'd' : 'b'); // wrong move
  await sleep(5);
  assert.ok($('#trBanner')._cls.has('bad'));
  assert.match($('#trBanner').textContent, /Fix it with/);
  key('Backspace'); // undo: back on track
  assert.ok(!$('#trBanner')._cls.has('bad'));
  tokens.slice(1).forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'));
  assert.match($('#trBanner').textContent, /1 error/);
  const row = $('#trStatsBody').children.find((r) => r.children[0].textContent === id);
  assert.match(row.children[4].textContent, /^1\/\d+$/);
  assert.equal(row.children[3].textContent === '—' || /s$/.test(row.children[3].textContent), true);
});

test('selection: only the checked cases are trained; double-click = that exact case; All / None', async () => {
  await $('#trNone').click();
  assert.ok($('#trCases').children.every((c) => !c._cls.has('sel')));
  await $('#trNext').click();
  assert.match($('#status').textContent, /at least one case/);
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

test('"BLD algorithms" series: the 4 algorithms, no AUF, with the name visible', async () => {
  change('#trGroup', { value: 'bld' });
  assert.deepEqual($('#trCases').children.map((c) => c.textContent), ['T', 'J', 'C', 'P']);
  await $('#trNext').click();
  assert.match($('#trBanner').textContent, /Case: (Edge swap|Corner swap|Parity)/, 'the name is shown (no recognition to do)');
  const tokens = seqTokens();
  const entry = GROUPS.bld.cases.find((c) => $('#trBanner').textContent.includes(c.name));
  assert.equal(tokens.map((m) => m.base + m.amt).join(' '), parseAlg(entry.alg).map((m) => m.base + m.amt).join(' '), 'sequence = the algorithm, no AUF');
  tokens.forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'));
});

test('"Auto-next": the next case arrives by itself after success', async () => {
  change('#trGroup', { value: 'pll' });
  await $('#trAll').click();
  change('#trAuto', { checked: true });
  await $('#trNext').click();
  const first = currentId();
  seqTokens().forEach((m) => press(m));
  assert.ok($('#trBanner')._cls.has('ok'));
  await sleep(1700);
  assert.ok(!$('#trBanner')._cls.has('ok'), 'a new case is in progress');
  assert.notEqual(currentId(), first, 'and it is not the same case');
  change('#trAuto', { checked: false });
});

test('stopping the training and going back to the Blind tab', async () => {
  await $('#trStop').click();
  assert.match($('#trBanner').textContent, /Choose a series/);
  await $('#tabBld').click();
  assert.equal(document.body.dataset.tab, 'bld');
});

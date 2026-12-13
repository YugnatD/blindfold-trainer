// Error buzzer: on the keyboard (virtual cube), in BLD execution and in training.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/fake-dom.js';
import { $, key, press } from './helpers/fake-dom.js';
import { sound } from '../web/sound.js';
import { parseAlg } from '../src/cube.js';

let buzzes = 0;
let unlocks = 0;
sound.buzz = () => { buzzes++; };
sound.unlock = () => { unlocks++; return null; };
const holds = { mode: false, calls: [] };
sound.hold = (reason, on) => { if (reason === 'mode') { holds.mode = on; holds.calls.push(on); } };
let tests = 0;
sound.test = () => { tests++; return { state: 'running' }; };

await import('../web/app.js');

const change = (id, patch) => { Object.assign($(id), patch); ($(id).listeners.change ?? []).forEach((f) => f({ target: $(id) })); };
const chipsOf = (root) => root.children.map((c) => c.textContent);
const wrongKeyFor = (token) => (token.base === 'B' ? 'd' : 'b'); // a move that is surely not the right one

test('sound is unlocked by a user gesture (click or key press)', () => {
  const before = unlocks;
  key('x');
  assert.ok(unlocks > before);
});

test('BLD execution: one buzz per new wrong move, silence when fixing or succeeding', async () => {
  $('#scrambleInput').value = "R U F' L2 D B2 R' U2 F L";
  await $('#btnApply').click();
  await $('#btnStart').click();
  const first = parseAlg(document.querySelectorAll('.chip')[0].textContent)[0];

  buzzes = 0;
  press(first); // right move
  assert.equal(buzzes, 0, 'no buzz on a right move');
  key(wrongKeyFor(parseAlg(document.querySelectorAll('.chip')[1].textContent)[0]));
  assert.equal(buzzes, 1, 'buzz on the wrong move');
  key('d'); // a second wrong move in a row
  assert.equal(buzzes, 2, 'and another buzz: digging deeper');
  key('Backspace');
  key('Backspace'); // undo both: back on track
  assert.equal(buzzes, 2, 'nothing when getting back on track');
  key(wrongKeyFor(parseAlg(document.querySelectorAll('.chip')[1].textContent)[0]));
  assert.equal(buzzes, 3, 'a new error after getting back on track buzzes again');
  key('Backspace');
});

test('"Error sound" option unchecked: silence', () => {
  change('#optSound', { checked: false });
  buzzes = 0;
  key('b'); // error
  key('Backspace');
  assert.equal(buzzes, 0);
  change('#optSound', { checked: true });
});

test('"Test sound" button: runs the test and shows the audio engine state', async () => {
  await $('#btnSoundTest').click();
  assert.equal(tests, 1);
  assert.match($('#status').textContent, /audio engine: running/);
});

test('silent stream (Bluetooth headset kept awake): active only during execution and training', async () => {
  await $('#btnStop').click();
  assert.equal(holds.mode, false, 'nothing in progress: no stream');
  await $('#btnStart').click();
  assert.equal(holds.mode, true, 'execution in progress');
  change('#optSound', { checked: false });
  assert.equal(holds.mode, true, 'the setting applies at the next render');
  key('b'); key('Backspace');
  assert.equal(holds.mode, false, 'sound disabled: no stream');
  change('#optSound', { checked: true });
  key('b'); key('Backspace');
  assert.equal(holds.mode, true);
  await $('#btnStop').click();
  assert.equal(holds.mode, false, 'execution stopped: stream cut');
});

test('training: the buzzer also sounds on an error in a case', async () => {
  await $('#btnStop').click();
  await $('#tabTrain').click();
  change('#trAuto', { checked: false });
  change('#trShowAlg', { checked: true });
  await $('#trNext').click();
  const tokens = chipsOf($('#trSeq')).map((t) => parseAlg(t)[0]);
  assert.ok(tokens.length > 3);
  buzzes = 0;
  press(tokens[0]);
  assert.equal(buzzes, 0);
  key(wrongKeyFor(tokens[1]));
  assert.equal(buzzes, 1, 'buzz in training');
  key('Backspace');
  tokens.slice(1).forEach((m) => press(m));
  assert.equal(buzzes, 1, 'no other buzz until the end of the case');
  assert.ok($('#trBanner')._cls.has('ok'));
});

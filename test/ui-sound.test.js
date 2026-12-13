// Buzzer d'erreur : au clavier (cube virtuel), en exécution BLD et en entraînement.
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
const wrongKeyFor = (token) => (token.base === 'B' ? 'd' : 'b'); // un mouvement qui n'est sûrement pas le bon

test('le son est débloqué par un geste de l\'utilisateur (clic ou touche)', () => {
  const before = unlocks;
  key('x');
  assert.ok(unlocks > before);
});

test('exécution BLD : un buzz à chaque nouveau mauvais mouvement, silence quand on corrige ou qu\'on réussit', async () => {
  $('#scrambleInput').value = "R U F' L2 D B2 R' U2 F L";
  await $('#btnApply').click();
  await $('#btnStart').click();
  const first = parseAlg(document.querySelectorAll('.chip')[0].textContent)[0];

  buzzes = 0;
  press(first); // bon mouvement
  assert.equal(buzzes, 0, 'pas de buzz sur un bon mouvement');
  key(wrongKeyFor(parseAlg(document.querySelectorAll('.chip')[1].textContent)[0]));
  assert.equal(buzzes, 1, 'buzz sur le mauvais mouvement');
  key('d'); // un deuxième mauvais mouvement de suite
  assert.equal(buzzes, 2, 'et un autre buzz : on s\'enfonce');
  key('Backspace');
  key('Backspace'); // on annule les deux : retour sur la voie
  assert.equal(buzzes, 2, 'rien en revenant sur la voie');
  key(wrongKeyFor(parseAlg(document.querySelectorAll('.chip')[1].textContent)[0]));
  assert.equal(buzzes, 3, 'une nouvelle erreur après être revenu sur la voie sonne de nouveau');
  key('Backspace');
});

test('option « Son d\'erreur » décochée : silence', () => {
  change('#optSound', { checked: false });
  buzzes = 0;
  key('b'); // erreur
  key('Backspace');
  assert.equal(buzzes, 0);
  change('#optSound', { checked: true });
});

test('bouton « Tester le son » : lance le test et affiche l\'état du moteur audio', async () => {
  await $('#btnSoundTest').click();
  assert.equal(tests, 1);
  assert.match($('#status').textContent, /moteur audio : running/);
});

test('flux silencieux (casque Bluetooth éveillé) : actif pendant l\'exécution et l\'entraînement seulement', async () => {
  await $('#btnStop').click();
  assert.equal(holds.mode, false, 'rien en cours : pas de flux');
  await $('#btnStart').click();
  assert.equal(holds.mode, true, 'exécution en cours');
  change('#optSound', { checked: false });
  assert.equal(holds.mode, true, 'le réglage s\'applique au rendu suivant');
  key('b'); key('Backspace');
  assert.equal(holds.mode, false, 'son désactivé : pas de flux');
  change('#optSound', { checked: true });
  key('b'); key('Backspace');
  assert.equal(holds.mode, true);
  await $('#btnStop').click();
  assert.equal(holds.mode, false, 'exécution arrêtée : flux coupé');
});

test('entraînement : le buzzer sonne aussi sur une erreur dans un cas', async () => {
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
  assert.equal(buzzes, 1, 'buzz en entraînement');
  key('Backspace');
  tokens.slice(1).forEach((m) => press(m));
  assert.equal(buzzes, 1, 'pas d\'autre buzz jusqu\'à la fin du cas');
  assert.ok($('#trBanner')._cls.has('ok'));
});

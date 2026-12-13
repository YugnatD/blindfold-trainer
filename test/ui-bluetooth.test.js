// Connexion Bluetooth : un faux cube GiiKER (GATT simulé) émet de vrais paquets encodés.
import test from 'node:test';
import assert from 'node:assert/strict';
import { all, $ } from './helpers/fake-dom.js';
import { Cube, parseAlg } from '../src/cube.js';
import { encodePacket, GIIKER_UUIDS } from '../src/giiker.js';
import { reportedMoves } from './helpers/physical.js';
import { sound } from '../web/sound.js';

let buzzes = 0; // le buzzer est remplacé par un compteur
sound.buzz = () => { buzzes++; };
sound.unlock = () => null;
const holdLog = []; // le flux silencieux ne doit JAMAIS tourner pendant la connexion du cube
sound.hold = (reason, on) => holdLog.push({ reason, on, connecting: !!document.querySelector('#btState')?.textContent.match(/connexion/) });

// ---------- faux cube GATT ----------
class FakeChar {
  constructor() { this.listeners = []; this.value = null; }
  startNotifications() { return Promise.resolve(); }
  stopNotifications() { return Promise.resolve(); }
  readValue() { return Promise.resolve(new DataView(this.value.buffer.slice(0))); }
  addEventListener(t, f) { this.listeners.push(f); }
  removeEventListener(t, f) { this.listeners = this.listeners.filter((x) => x !== f); }
  emit(bytes) {
    const dv = new DataView(Uint8Array.from(bytes).buffer);
    this.listeners.slice().forEach((f) => f({ target: { value: dv } }));
  }
}
const dataChr = new FakeChar(), readChr = new FakeChar();
const writeChr = { writes: [], writeValue(v) { this.writes.push([...v]); setTimeout(() => readChr.emit([0, 77]), 0); return Promise.resolve(); } };
let goneHandler = null;
const device = {
  name: 'Gi141828',
  gatt: {
    connect: async () => server,
    disconnect() { server.connected = false; },
  },
  addEventListener(t, f) { if (t === 'gattserverdisconnected') goneHandler = f; },
  removeEventListener() {},
};
const server = {
  connected: true,
  getPrimaryService: async (uuid) => ({
    getCharacteristic: async (u) => (uuid === GIIKER_UUIDS.serviceData ? dataChr : u === GIIKER_UUIDS.chrRead ? readChr : writeChr),
  }),
};
let requestOptions = null;
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { bluetooth: { requestDevice: async (o) => { requestOptions = o; return device; } } },
});

await import('../web/app.js');

const netStickers = () => all.filter((e) => e._cls.has('st') && !e._cls.has('s3') && !e.detached);
const shownFacelets = () => netStickers().map((e) => e.dataset.c).join('');
const SCR = "B2 R2 B2 L U2 R' B2 R2 B2 R' U' B' F L' B D R B2 D B' D' U";
let phys = Cube.fromScramble(SCR); // ce que le cube RAPPORTE (repère de ses centres)
let held = phys; // le cube tel qu'on le tient (une tranche le fait tourner par rapport à ses centres)
const history = [];
const turn = (m) => { // on fait le mouvement à la main ; le cube notifie un paquet par tour de face détecté
  for (const rep of reportedMoves(held, m)) {
    phys = phys.apply([rep]);
    history.unshift(rep);
    dataChr.emit(encodePacket(phys, history.slice(0, 4), { encrypt: true }));
  }
  held = held.apply([m]);
};

test('connexion : filtres Gi*, état initial synchronisé, batterie', async () => {
  dataChr.value = encodePacket(phys, [], { encrypt: true });
  await $('#btnBt').click();
  assert.ok(!holdLog.some((h) => h.on && h.connecting), 'pas de flux audio pendant la connexion du cube');
  assert.deepEqual(requestOptions.filters.map((f) => f.namePrefix), ['Gi', 'Mi Smart Magic Cube', 'Hi-']);
  assert.ok(requestOptions.optionalServices.includes(GIIKER_UUIDS.serviceData));
  assert.match($('#btState').textContent, /Gi141828/);
  assert.equal(shownFacelets(), phys.toFacelets(), 'cube virtuel = cube physique');
  await new Promise((r) => setTimeout(r, 20));
  assert.match($('#btState').textContent, /batterie 77%/);
  assert.deepEqual(writeChr.writes[0], [0xb5]);
});

test('un mouvement du cube physique est rejoué sur le cube virtuel', () => {
  turn({ base: 'R', amt: 1 });
  assert.equal(shownFacelets(), phys.toFacelets());
  turn({ base: 'U', amt: 3 });
  assert.equal(shownFacelets(), phys.toFacelets());
  turn({ base: 'U', amt: 1 }); turn({ base: 'R', amt: 3 }); // retour à l'état de départ
  assert.equal(shownFacelets(), Cube.fromScramble(SCR).toFacelets());
});

test('exécution complète pilotée par le cube physique, tranches M et E comprises, jusqu\'au cube résolu', async () => {
  await $('#btnStart').click();
  const chips = document.querySelectorAll('.chip').map((c) => c.textContent);
  assert.ok(chips.length > 20);
  assert.ok(chips.every((t) => !/w/.test(t)), 'aucun mouvement de double couche');
  assert.ok(chips.some((t) => /^[ME]/.test(t)), 'le plan contient des tranches');
  for (const t of chips) {
    const m = parseAlg(t)[0];
    const q = m.amt === 2 ? [{ base: m.base, amt: 1 }, { base: m.base, amt: 1 }] : [m];
    q.forEach(turn);
    assert.ok(!$('#banner')._cls.has('bad'), `pas d'erreur affichée après ${t}`);
    assert.equal(shownFacelets(), held.toFacelets(), `l'écran montre le cube tel qu'on le tient après ${t}`);
  }
  assert.ok($('#banner')._cls.has('ok'), $('#banner').textContent);
  assert.match($('#banner').textContent, /résolu/);
  assert.ok(phys.isSolvedOriented());
  await new Promise((r) => setTimeout(r, 450)); // laisse passer les délais de confirmation d'erreur
  assert.equal(buzzes, 0, 'aucun faux buzz sur une exécution correcte, tranches M et E comprises (états intermédiaires)');
});

test('entraînement avec le cube physique : mélange du cas à faire d\'abord, puis l\'algo, chronométré', async () => {
  assert.ok(phys.isSolvedOriented(), 'point de départ : cube physique résolu');
  const change = (id, patch) => { Object.assign($(id), patch); ($(id).listeners.change ?? []).forEach((f) => f({ target: $(id) })); };
  await $('#tabTrain').click();
  change('#trGroup', { value: 'bld' });
  change('#trAuto', { checked: false });
  change('#trShowAlg', { checked: true });
  await $('#trNext').click();
  assert.match($('#trBanner').textContent, /Mélange d'abord ton cube/);
  const doSeq = (tokens) => tokens.forEach((m) => (m.amt === 2 ? [{ base: m.base, amt: 1 }, { base: m.base, amt: 1 }] : [m]).forEach(turn));
  const read = () => $('#trSeq').children.map((c) => parseAlg(c.textContent)[0]);
  const scramble = read();
  assert.ok(scramble.length >= 10);
  doSeq(scramble);
  assert.ok(!phys.isSolved(), 'le cube physique est maintenant dans l\'état du cas');
  assert.match($('#trBanner').textContent, /^Cas : /, 'on passe à la résolution');
  assert.ok(!$('#trBanner')._cls.has('bad'));
  // une VRAIE erreur avec le cube physique : le buzzer sonne une fois que l'écart dure
  buzzes = 0;
  const solution = read();
  const wrong = { base: solution[0].base === 'B' ? 'D' : 'B', amt: 1 };
  turn(wrong);
  assert.equal(buzzes, 0, 'pas tout de suite : on attend que l\'écart dure');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(buzzes, 1, 'le buzzer sonne quand l\'erreur persiste');
  turn({ base: wrong.base, amt: 3 }); // on annule
  assert.ok(!$('#trBanner')._cls.has('bad'));
  doSeq(read());
  assert.ok($('#trBanner')._cls.has('ok'), $('#trBanner').textContent);
  assert.ok(phys.isSolvedOriented(), 'le cube physique est de nouveau résolu');
  assert.match($('#trTimer').textContent, /^\d+\.\d\d s$/);
  await $('#trStop').click();
  await $('#tabBld').click();
});

test('mouvements manqués : resynchronisation sur l\'état du cube', () => {
  const moved = phys.apply(parseAlg("R U F D L B R"));
  phys = moved; held = moved;
  dataChr.emit(encodePacket(phys, parseAlg("R B L D").map((m) => m), { encrypt: false })); // 7 mouvements, le paquet n'en explique que 4
  assert.equal(shownFacelets(), phys.toFacelets());
  assert.match($('#status').textContent, /resynchronisé/i);
});

test('déconnexion du cube', () => {
  goneHandler();
  assert.match($('#btState').textContent, /déconnecté/);
  assert.match($('#status').textContent, /déconnecté/);
});

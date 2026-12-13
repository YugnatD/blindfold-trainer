// Bluetooth connection: a fake GiiKER cube (simulated GATT) emits real encoded packets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { all, $ } from './helpers/fake-dom.js';
import { Cube, parseAlg } from '../src/cube.js';
import { encodePacket, GIIKER_UUIDS } from '../src/giiker.js';
import { reportedMoves } from './helpers/physical.js';
import { sound } from '../web/sound.js';

let buzzes = 0; // the buzzer is replaced by a counter
sound.buzz = () => { buzzes++; };
sound.unlock = () => null;
const holdLog = []; // the silent stream must NEVER run while the cube is connecting
sound.hold = (reason, on) => holdLog.push({ reason, on, connecting: !!document.querySelector('#btState')?.textContent.match(/connecting/) });

// ---------- fake GATT cube ----------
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
let phys = Cube.fromScramble(SCR); // what the cube REPORTS (frame of its centers)
let held = phys; // the cube as it is held (a slice rotates it relative to its centers)
const history = [];
const turn = (m) => { // we make the move by hand; the cube notifies one packet per detected face turn
  for (const rep of reportedMoves(held, m)) {
    phys = phys.apply([rep]);
    history.unshift(rep);
    dataChr.emit(encodePacket(phys, history.slice(0, 4), { encrypt: true }));
  }
  held = held.apply([m]);
};

test('connection: Gi* filters, initial state synchronized, battery', async () => {
  dataChr.value = encodePacket(phys, [], { encrypt: true });
  await $('#btnBt').click();
  assert.ok(!holdLog.some((h) => h.on && h.connecting), 'no audio stream while the cube is connecting');
  assert.deepEqual(requestOptions.filters.map((f) => f.namePrefix), ['Gi', 'Mi Smart Magic Cube', 'Hi-']);
  assert.ok(requestOptions.optionalServices.includes(GIIKER_UUIDS.serviceData));
  assert.match($('#btState').textContent, /Gi141828/);
  assert.equal(shownFacelets(), phys.toFacelets(), 'virtual cube = physical cube');
  await new Promise((r) => setTimeout(r, 20));
  assert.match($('#btState').textContent, /battery 77%/);
  assert.deepEqual(writeChr.writes[0], [0xb5]);
});

test('a move of the physical cube is replayed on the virtual cube', () => {
  turn({ base: 'R', amt: 1 });
  assert.equal(shownFacelets(), phys.toFacelets());
  turn({ base: 'U', amt: 3 });
  assert.equal(shownFacelets(), phys.toFacelets());
  turn({ base: 'U', amt: 1 }); turn({ base: 'R', amt: 3 }); // back to the starting state
  assert.equal(shownFacelets(), Cube.fromScramble(SCR).toFacelets());
});

test('full execution driven by the physical cube, M and E slices included, up to the solved cube', async () => {
  await $('#btnStart').click();
  const chips = document.querySelectorAll('.chip').map((c) => c.textContent);
  assert.ok(chips.length > 20);
  assert.ok(chips.every((t) => !/w/.test(t)), 'no wide moves');
  assert.ok(chips.some((t) => /^[ME]/.test(t)), 'the plan contains slices');
  for (const t of chips) {
    const m = parseAlg(t)[0];
    const q = m.amt === 2 ? [{ base: m.base, amt: 1 }, { base: m.base, amt: 1 }] : [m];
    q.forEach(turn);
    assert.ok(!$('#banner')._cls.has('bad'), `no error shown after ${t}`);
    assert.equal(shownFacelets(), held.toFacelets(), `the screen shows the cube as it is held after ${t}`);
  }
  assert.ok($('#banner')._cls.has('ok'), $('#banner').textContent);
  assert.match($('#banner').textContent, /solved/);
  assert.ok(phys.isSolvedOriented());
  await new Promise((r) => setTimeout(r, 450)); // let the error confirmation delays pass
  assert.equal(buzzes, 0, 'no false buzz on a correct execution, M and E slices included (intermediate states)');
});

test('training with the physical cube: scramble the case first, then the algorithm, timed', async () => {
  assert.ok(phys.isSolvedOriented(), 'starting point: physical cube solved');
  const change = (id, patch) => { Object.assign($(id), patch); ($(id).listeners.change ?? []).forEach((f) => f({ target: $(id) })); };
  await $('#tabTrain').click();
  change('#trGroup', { value: 'bld' });
  change('#trAuto', { checked: false });
  change('#trShowAlg', { checked: true });
  await $('#trNext').click();
  assert.match($('#trBanner').textContent, /Scramble your cube first/);
  const doSeq = (tokens) => tokens.forEach((m) => (m.amt === 2 ? [{ base: m.base, amt: 1 }, { base: m.base, amt: 1 }] : [m]).forEach(turn));
  const read = () => $('#trSeq').children.map((c) => parseAlg(c.textContent)[0]);
  const scramble = read();
  assert.ok(scramble.length >= 10);
  doSeq(scramble);
  assert.ok(!phys.isSolved(), 'the physical cube is now in the case state');
  assert.match($('#trBanner').textContent, /^Case: /, 'moving on to the solve');
  assert.ok(!$('#trBanner')._cls.has('bad'));
  // a REAL error with the physical cube: the buzzer sounds once the deviation lasts
  buzzes = 0;
  const solution = read();
  const wrong = { base: solution[0].base === 'B' ? 'D' : 'B', amt: 1 };
  turn(wrong);
  assert.equal(buzzes, 0, 'not right away: we wait for the deviation to last');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(buzzes, 1, 'the buzzer sounds when the error persists');
  turn({ base: wrong.base, amt: 3 }); // undo
  assert.ok(!$('#trBanner')._cls.has('bad'));
  doSeq(read());
  assert.ok($('#trBanner')._cls.has('ok'), $('#trBanner').textContent);
  assert.ok(phys.isSolvedOriented(), 'the physical cube is solved again');
  assert.match($('#trTimer').textContent, /^\d+\.\d\d s$/);
  await $('#trStop').click();
  await $('#tabBld').click();
});

test('missed moves: resynchronization with the cube state', () => {
  const moved = phys.apply(parseAlg("R U F D L B R"));
  phys = moved; held = moved;
  dataChr.emit(encodePacket(phys, parseAlg("R B L D").map((m) => m), { encrypt: false })); // 7 moves, the packet only explains 4
  assert.equal(shownFacelets(), phys.toFacelets());
  assert.match($('#status').textContent, /resynchronized/i);
});

test('cube disconnection', () => {
  goneHandler();
  assert.match($('#btState').textContent, /disconnected/);
  assert.match($('#status').textContent, /disconnected/);
});

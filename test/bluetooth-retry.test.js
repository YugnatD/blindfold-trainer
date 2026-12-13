// Connection robustness: link left open after a reload, transient failures, already-authorized cube.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube } from '../src/cube.js';
import { encodePacket, GIIKER_UUIDS } from '../src/giiker.js';
import { GiikerConnection } from '../web/bluetooth.js';

const solvedPacket = encodePacket(Cube.solved(), [], { encrypt: true });

/** Fake GATT cube whose connection failures we control. */
function fakeDevice({ failures = [], alreadyConnected = false, name = 'Gi141828', zombie = false, adv = 'ok' } = {}) {
  // adv: 'ok' = the cube advertises; 'none' = it does not; null = the browser cannot listen for advertisements
  const log = { connectCalls: 0, disconnectCalls: 0, gone: [] };
  let zombieLink = zombie; // true until disconnect() has been called
  const queue = [...failures]; // 'throw' | 'hang' | undefined (= success) for each connect() call
  const dataChr = {
    listeners: [],
    startNotifications: async () => {},
    readValue: async () => new DataView(solvedPacket.buffer.slice(0)),
    addEventListener(t, f) { this.listeners.push(f); },
    removeEventListener(t, f) { this.listeners = this.listeners.filter((x) => x !== f); },
  };
  const server = {
    connected: alreadyConnected,
    getPrimaryService: async (u) => {
      if (zombieLink) return new Promise(() => {}); // ghost link from the old page: the service never answers
      assert.equal(u, GIIKER_UUIDS.serviceData);
      return { getCharacteristic: async () => dataChr };
    },
  };
  const device = {
    name,
    gatt: {
      get connected() { return server.connected; },
      connect: async () => {
        log.connectCalls++;
        const mode = queue.shift();
        if (mode === 'throw') throw new Error('GATT Error: connection attempt failed');
        if (mode === 'hang') return new Promise(() => {});
        server.connected = true;
        return server;
      },
      disconnect() {
        log.disconnectCalls++;
        zombieLink = false;
        const was = server.connected;
        server.connected = false;
        if (was) goneHandlers.forEach((f) => f()); // like a real browser: the event only fires if we were connected
      },
    },
    addEventListener(t, f) { if (t === 'gattserverdisconnected') goneHandlers.push(f); else advHandlers.push(f); },
    removeEventListener(t, f) { goneHandlers = goneHandlers.filter((x) => x !== f); advHandlers = advHandlers.filter((x) => x !== f); },
  };
  let goneHandlers = [], advHandlers = [];
  if (adv) {
    device.watchAdvertisements = async () => {
      log.watchCalls = (log.watchCalls ?? 0) + 1;
      if (adv === 'ok') setTimeout(() => advHandlers.slice().forEach((h) => h({ rssi: -52 })), 1);
    };
  }
  return { device, log, dataChr, server, fireGone: () => { server.connected = false; goneHandlers.forEach((f) => f()); } };
}

function install({ device, getDevices }) {
  const calls = { requestDevice: 0, getDevices: 0 };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      bluetooth: {
        requestDevice: async () => { calls.requestDevice++; return device; },
        ...(getDevices ? { getDevices: async () => { calls.getDevices++; return getDevices; } } : {}),
      },
    },
  });
  return calls;
}
const mkConn = (extra = {}) => {
  const ev = { packets: [], disconnects: 0, status: [], log: [] };
  const conn = new GiikerConnection({
    onPacket: (p) => ev.packets.push(p),
    onDisconnect: () => ev.disconnects++,
    onStatus: (m) => ev.status.push(m),
    onLog: (l) => ev.log.push(l),
    retryDelayMs: 5,
    connectTimeoutMs: 60,
    stepTimeoutMs: 60,
    advTimeoutMs: 40,
    ...extra,
  });
  return { conn, ev };
};

test('transient failures then success: retries, reports progress, no false disconnection', async () => {
  const f = fakeDevice({ failures: ['throw', 'throw'] });
  const calls = install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(calls.requestDevice, 1, 'the list only once');
  assert.equal(f.log.connectCalls, 3);
  assert.equal(ev.status.length, 2);
  assert.match(ev.status[0], /retrying, attempt 2\/3/);
  assert.equal(ev.disconnects, 0, 'our own cleanups do not count as a disconnection');
  assert.equal(ev.packets.length, 1, 'initial state received');
  assert.ok(conn.connected);
});

test('link left open by the old page: closed before reconnecting', async () => {
  const f = fakeDevice({ alreadyConnected: true });
  install({ device: f.device });
  const { conn } = mkConn();
  await conn.connect();
  assert.ok(f.log.disconnectCalls >= 1, 'old link closed');
  assert.ok(conn.connected);
});

test('already-authorized cube: found via getDevices, without opening the list', async () => {
  const f = fakeDevice();
  const calls = install({ device: f.device, getDevices: [{ name: 'Casque' }, f.device] });
  const { conn } = mkConn();
  await conn.connect({ reuse: true });
  assert.equal(calls.getDevices, 1);
  assert.equal(calls.requestDevice, 0);
  assert.equal(conn.reused, true);
});

test('by default we always go through the list (even if the cube is already authorized); so does reuse with no known cube', async () => {
  let f = fakeDevice();
  let calls = install({ device: f.device, getDevices: [f.device] });
  await mkConn().conn.connect();
  assert.equal(calls.requestDevice, 1);
  assert.equal(calls.getDevices, 0);
  for (const getDevices of [undefined, [{ name: 'Casque' }]]) {
    f = fakeDevice();
    calls = install({ device: f.device, getDevices });
    const { conn } = mkConn();
    await conn.connect({ reuse: true });
    assert.equal(calls.requestDevice, 1);
    assert.equal(conn.reused, false);
  }
});

test('connection that never answers: timed out, then retry', async () => {
  const f = fakeDevice({ failures: ['hang', undefined] });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 2);
  assert.match(ev.status[0], /timed out/);
  assert.ok(f.log.disconnectCalls >= 1, 'the pending connection is cancelled before retrying');
});

test('all attempts fail: error, cube released, no lingering subscription', async () => {
  const f = fakeDevice({ failures: ['throw', 'throw', 'throw', 'throw'] });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await assert.rejects(() => conn.connect(), /GATT Error/);
  assert.equal(f.log.connectCalls, 3);
  assert.equal(f.server.connected, false);
  assert.equal(f.dataChr.listeners.length, 0);
  assert.equal(ev.disconnects, 0);
});

test('already-authorized cube that does not answer: only 2 attempts (then the app will offer the list)', async () => {
  const f = fakeDevice({ failures: ['throw', 'throw', 'throw'] });
  install({ device: f.device, getDevices: [f.device] });
  const { conn } = mkConn();
  await assert.rejects(() => conn.connect({ reuse: true }));
  assert.equal(f.log.connectCalls, 2);
  assert.equal(conn.reused, true);
});

test('unexpected disconnection after a successful connection: reported once; deliberate disconnection: never', async () => {
  const f = fakeDevice();
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  f.fireGone();
  assert.equal(ev.disconnects, 1);

  const g = fakeDevice();
  install({ device: g.device });
  const second = mkConn();
  await second.conn.connect();
  second.conn.disconnect();
  g.fireGone();
  assert.equal(second.ev.disconnects, 0);
});

test('cube "paired" after a reload (ghost link from the old page): the link is closed then the connection restarts', async () => {
  // the system thinks the cube is connected: connect() answers right away, but the service never answers
  const f = fakeDevice({ zombie: true });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 2, '1st attempt on the ghost link, 2nd on a fresh link');
  assert.ok(f.log.disconnectCalls >= 1, 'ghost link closed');
  assert.match(ev.status[0], /Cube service: timed out/);
  assert.equal(ev.disconnects, 0);
  assert.equal(ev.packets.length, 1);
  assert.ok(conn.connected);
});

test('connection log: every step is traced and timestamped, failures included', async () => {
  const f = fakeDevice({ failures: ['throw'] });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  const text = ev.log.join('\n');
  for (const step of [/opening the device list/, /device chosen: "Gi141828"/, /attempt 1\/3/, /waiting for a cube advertisement/, /advertisement received \(rssi -52 dBm\)/, /gatt\.connect\(\)/,
    /attempt 1 failed: Error — GATT Error/, /attempt 2\/3/, /link established/, /service found/, /subscribing/, /connected, initial state received/]) {
    assert.match(text, step);
  }
  assert.ok(ev.log.every((l) => /^\s*\d+\.\ds  /.test(l)), 'every line starts with a time in seconds');

  // list cancelled by the user: traced too
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth: {
    requestDevice: async () => { const e = new Error('User cancelled the requestDevice() chooser.'); e.name = 'NotFoundError'; throw e; },
  } } });
  const second = mkConn();
  await assert.rejects(() => second.conn.connect(), /cancelled/);
  assert.match(second.ev.log.join('\n'), /list closed without a device: NotFoundError/);
});

test('real case from the log: without advertisement listening, a timeout is not followed by doomed attempts', async () => {
  // Chromium without watchAdvertisements: after the cancellation, the system forgets the cube ("no longer in range")
  const f = fakeDevice({ failures: ['hang'], adv: null });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await assert.rejects(() => conn.connect(), /GATT connection: timed out/);
  assert.equal(f.log.connectCalls, 1, 'a single attempt, no useless retries');
  assert.match(ev.log.join('\n'), /advertisement listening possible \(watchAdvertisements\): false/);
  assert.match(ev.log.join('\n'), /cannot rediscover/);
});

test('with advertisement listening: we wait for the cube to advertise before each connection, and retries are possible', async () => {
  const f = fakeDevice({ failures: ['throw'], adv: 'ok' });
  install({ device: f.device });
  const { conn } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 2);
  assert.equal(f.log.watchCalls, 2, 'one listen before each attempt');
});

test('no advertisement received (real case: Chromium delivers none): the connection is attempted anyway', async () => {
  const f = fakeDevice({ adv: 'none' });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 1, 'gatt.connect() called despite the missing advertisement');
  assert.ok(conn.connected);
  assert.match(ev.log.join('\n'), /no advertisement received within .*trying the connection anyway/);
  assert.equal(ev.status.length, 0, 'this is not a failure: no "retrying" message');
});

test('watchAdvertisements that crashes: the connection is attempted anyway', async () => {
  const f = fakeDevice({ adv: 'ok' });
  f.device.watchAdvertisements = async () => { throw new Error('NotSupportedError'); };
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.ok(conn.connected);
  assert.match(ev.log.join('\n'), /no advertisement received/);
});

test('"no longer in range" after a first failure: the original cause is the one reported', async () => {
  const f = fakeDevice({ adv: 'ok' });
  let n = 0;
  f.device.gatt.connect = async () => {
    n++;
    if (n === 1) throw new Error('GATT Error: connection attempt failed');
    const e = new Error('Bluetooth Device is no longer in range.'); e.name = 'NetworkError'; throw e;
  };
  install({ device: f.device });
  const { conn } = mkConn();
  await assert.rejects(() => conn.connect(), /GATT Error: connection attempt failed/);
  assert.equal(n, 3);
});

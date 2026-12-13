// Robustesse de la connexion : lien resté ouvert après un rechargement, échecs transitoires, cube déjà autorisé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Cube } from '../src/cube.js';
import { encodePacket, GIIKER_UUIDS } from '../src/giiker.js';
import { GiikerConnection } from '../web/bluetooth.js';

const solvedPacket = encodePacket(Cube.solved(), [], { encrypt: true });

/** Faux cube GATT dont on contrôle les échecs de connexion. */
function fakeDevice({ failures = [], alreadyConnected = false, name = 'Gi141828', zombie = false, adv = 'ok' } = {}) {
  // adv : 'ok' = le cube émet ; 'none' = il n'émet pas ; null = le navigateur ne sait pas écouter les annonces
  const log = { connectCalls: 0, disconnectCalls: 0, gone: [] };
  let zombieLink = zombie; // vrai tant que disconnect() n'a pas été appelé
  const queue = [...failures]; // 'throw' | 'hang' | undefined (= succès) pour chaque appel de connect()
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
      if (zombieLink) return new Promise(() => {}); // lien fantôme de l'ancienne page : le service ne répond jamais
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
        if (was) goneHandlers.forEach((f) => f()); // comme un vrai navigateur : l'événement ne part que si on était connecté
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

test('échecs transitoires puis succès : réessaie, signale la progression, pas de fausse déconnexion', async () => {
  const f = fakeDevice({ failures: ['throw', 'throw'] });
  const calls = install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(calls.requestDevice, 1, 'une seule fois la liste');
  assert.equal(f.log.connectCalls, 3);
  assert.equal(ev.status.length, 2);
  assert.match(ev.status[0], /nouvelle tentative 2\/3/);
  assert.equal(ev.disconnects, 0, 'nos propres nettoyages ne comptent pas comme une déconnexion');
  assert.equal(ev.packets.length, 1, 'état initial reçu');
  assert.ok(conn.connected);
});

test('lien resté ouvert par l\'ancienne page : fermé avant de reconnecter', async () => {
  const f = fakeDevice({ alreadyConnected: true });
  install({ device: f.device });
  const { conn } = mkConn();
  await conn.connect();
  assert.ok(f.log.disconnectCalls >= 1, 'ancien lien fermé');
  assert.ok(conn.connected);
});

test('cube déjà autorisé : retrouvé par getDevices, sans ouvrir la liste', async () => {
  const f = fakeDevice();
  const calls = install({ device: f.device, getDevices: [{ name: 'Casque' }, f.device] });
  const { conn } = mkConn();
  await conn.connect({ reuse: true });
  assert.equal(calls.getDevices, 1);
  assert.equal(calls.requestDevice, 0);
  assert.equal(conn.reused, true);
});

test('par défaut on passe toujours par la liste (même si le cube est déjà autorisé) ; reuse sans cube connu aussi', async () => {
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

test('connexion qui ne répond jamais : délai dépassé, puis réessai', async () => {
  const f = fakeDevice({ failures: ['hang', undefined] });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 2);
  assert.match(ev.status[0], /délai dépassé/);
  assert.ok(f.log.disconnectCalls >= 1, 'la connexion en attente est annulée avant de réessayer');
});

test('toutes les tentatives échouent : erreur, cube libéré, aucun abonnement qui traîne', async () => {
  const f = fakeDevice({ failures: ['throw', 'throw', 'throw', 'throw'] });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await assert.rejects(() => conn.connect(), /GATT Error/);
  assert.equal(f.log.connectCalls, 3);
  assert.equal(f.server.connected, false);
  assert.equal(f.dataChr.listeners.length, 0);
  assert.equal(ev.disconnects, 0);
});

test('cube déjà autorisé qui ne répond pas : 2 tentatives seulement (puis l\'app proposera la liste)', async () => {
  const f = fakeDevice({ failures: ['throw', 'throw', 'throw'] });
  install({ device: f.device, getDevices: [f.device] });
  const { conn } = mkConn();
  await assert.rejects(() => conn.connect({ reuse: true }));
  assert.equal(f.log.connectCalls, 2);
  assert.equal(conn.reused, true);
});

test('déconnexion inattendue après une connexion réussie : signalée une seule fois ; déconnexion voulue : jamais', async () => {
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

test('cube "associé" après un rechargement (lien fantôme de l\'ancienne page) : le lien est fermé puis la connexion repart', async () => {
  // le système croit le cube connecté : connect() répond tout de suite, mais le service ne répond jamais
  const f = fakeDevice({ zombie: true });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 2, '1re tentative sur le lien fantôme, 2e sur un lien neuf');
  assert.ok(f.log.disconnectCalls >= 1, 'lien fantôme fermé');
  assert.match(ev.status[0], /Service du cube : délai dépassé/);
  assert.equal(ev.disconnects, 0);
  assert.equal(ev.packets.length, 1);
  assert.ok(conn.connected);
});

test('journal de connexion : chaque étape est tracée et horodatée, y compris les échecs', async () => {
  const f = fakeDevice({ failures: ['throw'] });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  const text = ev.log.join('\n');
  for (const step of [/ouverture de la liste/, /appareil choisi : "Gi141828"/, /tentative 1\/3/, /attente d'une annonce/, /annonce reçue \(rssi -52 dBm\)/, /gatt\.connect\(\)/,
    /tentative 1 échouée : Error — GATT Error/, /tentative 2\/3/, /lien établi/, /service trouvé/, /abonnement/, /connecté, état initial reçu/]) {
    assert.match(text, step);
  }
  assert.ok(ev.log.every((l) => /^\s*\d+\.\ds  /.test(l)), 'chaque ligne commence par un temps en secondes');

  // liste annulée par l'utilisateur : tracé aussi
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth: {
    requestDevice: async () => { const e = new Error('User cancelled the requestDevice() chooser.'); e.name = 'NotFoundError'; throw e; },
  } } });
  const second = mkConn();
  await assert.rejects(() => second.conn.connect(), /cancelled/);
  assert.match(second.ev.log.join('\n'), /liste fermée sans appareil : NotFoundError/);
});

test('cas réel du journal : sans écoute des annonces, un délai dépassé n\'est pas suivi de tentatives vouées à l\'échec', async () => {
  // Chromium sans watchAdvertisements : après l'annulation, le système oublie le cube ("no longer in range")
  const f = fakeDevice({ failures: ['hang'], adv: null });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await assert.rejects(() => conn.connect(), /Connexion GATT : délai dépassé/);
  assert.equal(f.log.connectCalls, 1, 'une seule tentative, pas de réessais inutiles');
  assert.match(ev.log.join('\n'), /écoute des annonces possible \(watchAdvertisements\) : false/);
  assert.match(ev.log.join('\n'), /pas de redécouverte possible/);
});

test('avec écoute des annonces : on attend que le cube émette avant chaque connexion, et les réessais sont possibles', async () => {
  const f = fakeDevice({ failures: ['throw'], adv: 'ok' });
  install({ device: f.device });
  const { conn } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 2);
  assert.equal(f.log.watchCalls, 2, 'une écoute avant chaque tentative');
});

test('aucune annonce reçue (cas réel : Chromium n\'en livre pas) : la connexion est tentée quand même', async () => {
  const f = fakeDevice({ adv: 'none' });
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.equal(f.log.connectCalls, 1, 'gatt.connect() appelé malgré l\'absence d\'annonce');
  assert.ok(conn.connected);
  assert.match(ev.log.join('\n'), /aucune annonce reçue en .*on tente la connexion quand même/);
  assert.equal(ev.status.length, 0, 'ce n\'est pas un échec : aucune « nouvelle tentative »');
});

test('watchAdvertisements qui plante : la connexion est tentée quand même', async () => {
  const f = fakeDevice({ adv: 'ok' });
  f.device.watchAdvertisements = async () => { throw new Error('NotSupportedError'); };
  install({ device: f.device });
  const { conn, ev } = mkConn();
  await conn.connect();
  assert.ok(conn.connected);
  assert.match(ev.log.join('\n'), /aucune annonce reçue/);
});

test('"no longer in range" après un premier échec : c\'est la cause d\'origine qui est remontée', async () => {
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

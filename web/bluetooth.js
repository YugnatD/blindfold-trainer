// Web Bluetooth connection to a GiiKER cube (Chrome / Chromium / Edge; HTTPS or localhost).
//
// Robustness: after a page reload, the cube often stays attached for a few seconds to the
// old page's connection; the list shows it as "paired" but the connection fails. We:
//   - find the already-authorized cube without going through the list (navigator.bluetooth.getDevices);
//   - retry several times with an increasing delay, releasing the connection between attempts;
//   - ignore the "disconnections" caused by our own cleanups during the connection phase.
import { GIIKER_UUIDS, GIIKER_NAME_PREFIXES, BATTERY_REQUEST, decodePacket } from '../src/giiker.js';

const toBytes = (dv) => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isGiiker = (d) => GIIKER_NAME_PREFIXES.some((p) => (d?.name ?? '').startsWith(p));

function withTimeout(promise, ms, what) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${what}: timed out (${ms / 1000}s)`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

export function bluetoothSupported() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

/** Help message depending on the error returned by the browser. */
export function explainError(e) {
  const msg = String(e?.message ?? e);
  if (e?.name === 'NotFoundError' && /cancel/i.test(msg)) return 'Connection cancelled.';
  if (e?.name === 'NotFoundError') return "No cube found: wake it up (turn a face), close the phone app and try again.";
  if (e?.name === 'SecurityError') return 'Bluetooth refused by the browser (insecure page?).';
  if (/GATT|connect|disconnected|timeout|timed out|not connected|Network|range/i.test(msg)) {
    return `The PC sees the cube but the radio connection does not complete (${msg}). Most common cause: audio playing on a Bluetooth headset occupies the radio during the connection — pause the audio for about ten seconds, click "Connect the cube" again, then resume the audio once connected. Also keep the cube awake (turn it) and check that no phone is connected to it.`;
  }
  return msg;
}

export class GiikerConnection {
  /**
   * @param {object} o
   * @param {(pkt:object)=>void} o.onPacket
   * @param {()=>void} [o.onDisconnect]  unexpected disconnection (after a successful connection)
   * @param {(e:Error)=>void} [o.onError]
   * @param {(msg:string)=>void} [o.onStatus]  progress (retries)
   * @param {(line:string)=>void} [o.onLog]  detailed, timestamped log (diagnostics)
   * @param {number} [o.retries]  max attempts via the list (2 max for an already-authorized cube)
   * @param {number} [o.retryDelayMs]  base delay between two attempts (x attempt number)
   * @param {number} [o.connectTimeoutMs]  timeout of gatt.connect(). Deliberately long: cancelling it makes the system forget the cube
   *        ("no longer in range"); better to let the system return its own error.
   * @param {number} [o.stepTimeoutMs]  timeout of the following steps (service, characteristic, read)
   * @param {number} [o.advTimeoutMs]  max wait for a cube advertisement before connecting (optional: without one, we connect anyway)
   */
  constructor({ onPacket, onDisconnect, onError, onStatus, onLog, retries = 3, retryDelayMs = 1500, connectTimeoutMs = 40000, stepTimeoutMs = 15000, advTimeoutMs = 4000 }) {
    Object.assign(this, { onPacket, onDisconnect, onError, onStatus, onLog, retries, retryDelayMs, connectTimeoutMs, stepTimeoutMs, advTimeoutMs });
    this._t0 = Date.now();
    this.device = null;
    this.server = null;
    this.chr = null;
    this.reused = false; // true if the cube was found without going through the list
    this._quiet = true; // no disconnection alert until we are connected
    this._listener = (event) => {
      try { this.onPacket(decodePacket(toBytes(event.target.value))); } catch (e) { this.onError?.(e); }
    };
    this._gone = () => {
      if (this._quiet) return;
      this._quiet = true; // a single alert, and no re-entrance if the cleanup re-triggers the event
      this.log('unexpected disconnection (gattserverdisconnected event)');
      this._release();
      this.onDisconnect?.();
    };
  }

  /** Timestamped log line (seconds since the start of the connection). */
  log(msg) {
    this.onLog?.(`${((Date.now() - this._t0) / 1000).toFixed(1).padStart(5)}s  ${msg}`);
  }

  get name() { return this.device?.name ?? ''; }
  get connected() { return !!this.server?.connected; }

  /**
   * @param {{reuse?:boolean}} [opts] reuse: first tries the already-authorized cube, without opening the list.
   *   Off by default: without the list there is no device scan, and it is this scan
   *   that makes the system aware of the cube — without it the connection often stays pending.
   */
  async connect({ reuse = false } = {}) {
    this._t0 = Date.now();
    this.log(`start — browser: ${typeof navigator !== 'undefined' ? navigator.userAgent ?? '?' : '?'}`);
    try {
      const avail = await navigator.bluetooth.getAvailability?.();
      this.log(`Bluetooth adapter available: ${avail ?? 'unknown'}`);
    } catch (e) { this.log(`getAvailability failed: ${e.name} ${e.message}`); }
    let device = null;
    if (reuse && navigator.bluetooth.getDevices) {
      try { device = (await navigator.bluetooth.getDevices()).find(isGiiker) ?? null; } catch { device = null; }
    }
    this.reused = !!device;
    if (!device) {
      this.log('opening the device list (requestDevice)…');
      try {
        device = await navigator.bluetooth.requestDevice({
          filters: GIIKER_NAME_PREFIXES.map((namePrefix) => ({ namePrefix })),
          optionalServices: [GIIKER_UUIDS.serviceData, GIIKER_UUIDS.serviceRw],
        });
      } catch (e) {
        this.log(`list closed without a device: ${e.name} — ${e.message}`);
        throw e;
      }
    }
    this.log(`device chosen: "${device.name}" id=${device.id} already connected on the page side=${device.gatt?.connected}`);
    this.device = device;
    device.addEventListener('gattserverdisconnected', this._gone);
    this._quiet = true;

    const tries = this.reused ? Math.min(2, this.retries) : this.retries;
    const canWatch = typeof device.watchAdvertisements === 'function';
    this.log(`advertisement listening possible (watchAdvertisements): ${canWatch}`);
    let lastError, firstError;
    for (let i = 1; i <= tries; i++) {
      try {
        this.log(`attempt ${i}/${tries}`);
        await this._attempt(canWatch);
        this._quiet = false;
        this.log('connected, initial state received');
        return;
      } catch (e) {
        lastError = e;
        firstError ??= e;
        this.log(`attempt ${i} failed: ${e.name} — ${e.message}`);
        this._release();
        // After a failure, the system forgets the cube (temporary device). Without advertisement listening we cannot
        // rediscover it from the page: retrying would fail immediately ("no longer in range"). We stop here.
        if (!canWatch && i < tries) {
          this.log('cannot rediscover without a new scan: stopping (click "Connect the cube" again)');
          break;
        }
        if (i < tries) {
          this.onStatus?.(`Connection failed (${e.message}) — retrying, attempt ${i + 1}/${tries}…`);
          await sleep(this.retryDelayMs * i);
        }
      }
    }
    device.removeEventListener?.('gattserverdisconnected', this._gone);
    this.log('giving up');
    // "no longer in range" is only a consequence of an earlier failure: we report the original cause
    throw /no longer in range/i.test(String(lastError?.message)) ? firstError : lastError;
  }

  /** Waits for a cube advertisement: proves it is awake and in range, and makes the system (re)discover it. */
  async _waitAdvertisement() {
    const device = this.device;
    const ac = new AbortController();
    let handler;
    const seen = new Promise((resolve) => {
      handler = (ev) => resolve(ev);
      device.addEventListener('advertisementreceived', handler);
    });
    try {
      await device.watchAdvertisements({ signal: ac.signal });
      return await withTimeout(seen, this.advTimeoutMs, 'Cube advertisement');
    } finally {
      device.removeEventListener?.('advertisementreceived', handler);
      ac.abort();
    }
  }

  async _attempt(canWatch = false) {
    // a link left open (old page) blocks the new connection: we close it first
    if (this.device.gatt.connected) {
      this.log('link already open on the page side: closing it');
      this.device.gatt.disconnect();
      await sleep(300);
    }
    if (canWatch) {
      // Advertisement listening is only a HELP (it makes the system (re)discover the cube): if Chromium delivers
      // none — it happens even when the cube is transmitting — we try the connection anyway.
      this.log('waiting for a cube advertisement (optional)…');
      try {
        const ev = await this._waitAdvertisement();
        this.log(`advertisement received (rssi ${ev?.rssi ?? '?'} dBm)`);
      } catch (e) {
        this.log(`no advertisement received within ${this.advTimeoutMs / 1000}s (${e.name}) — trying the connection anyway`);
      }
    }
    this.log('gatt.connect()…');
    this.server = await withTimeout(this.device.gatt.connect(), this.connectTimeoutMs, 'GATT connection');
    this.log('link established; looking for the cube service (aadb)…');
    const service = await withTimeout(this.server.getPrimaryService(GIIKER_UUIDS.serviceData), this.stepTimeoutMs, 'Cube service');
    this.log('service found; characteristic (aadc)…');
    this.chr = await withTimeout(service.getCharacteristic(GIIKER_UUIDS.chrData), this.stepTimeoutMs, 'Cube characteristic');
    this.log('subscribing to notifications…');
    await withTimeout(this.chr.startNotifications(), this.stepTimeoutMs, 'Subscription');
    this.chr.addEventListener('characteristicvaluechanged', this._listener);
    this.log('reading the initial state…');
    // initial state (the cube only notifies on changes)
    this._listener({ target: { value: await withTimeout(this.chr.readValue(), this.stepTimeoutMs, 'State read') } });
  }

  /** Battery level in % (null if unavailable). */
  async battery() {
    try {
      const service = await this.server.getPrimaryService(GIIKER_UUIDS.serviceRw);
      const read = await service.getCharacteristic(GIIKER_UUIDS.chrRead);
      const write = await service.getCharacteristic(GIIKER_UUIDS.chrWrite);
      await read.startNotifications();
      const value = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), 3000);
        read.addEventListener('characteristicvaluechanged', function h(ev) {
          clearTimeout(t);
          read.removeEventListener('characteristicvaluechanged', h);
          resolve(ev.target.value.getUint8(1));
        });
        write.writeValue(Uint8Array.of(BATTERY_REQUEST)).catch(reject);
      });
      read.stopNotifications().catch(() => {});
      return value;
    } catch {
      return null;
    }
  }

  /** Deliberate disconnection (button, page close). */
  disconnect() {
    this._quiet = true;
    this._release();
    this.device?.removeEventListener?.('gattserverdisconnected', this._gone);
  }

  /**
   * Releases the GATT link and the subscription (also used between two attempts).
   * disconnect() is called UNCONDITIONALLY: a connection that is still pending is not marked "connected",
   * yet it is the one that must be cancelled so that the next attempt starts from scratch. It is also what
   * closes a link left open since the old page (the cube then appears "paired" in the list).
   */
  _release() {
    try { this.chr?.removeEventListener('characteristicvaluechanged', this._listener); } catch { /* ignore */ }
    try { this.device?.gatt?.disconnect(); } catch { /* already disconnected */ }
    this.chr = null;
    this.server = null;
  }
}

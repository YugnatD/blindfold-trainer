// Connexion Web Bluetooth à un cube GiiKER (Chrome / Chromium / Edge ; HTTPS ou localhost).
//
// Robustesse : après un rechargement de page, le cube reste souvent accroché quelques secondes à la
// connexion de l'ancienne page ; la liste le montre "associé" mais la connexion échoue. On :
//   - retrouve le cube déjà autorisé sans passer par la liste (navigator.bluetooth.getDevices) ;
//   - réessaie plusieurs fois avec un délai croissant, en libérant la connexion entre deux essais ;
//   - ignore les "déconnexions" provoquées par nos propres nettoyages pendant la phase de connexion.
import { GIIKER_UUIDS, GIIKER_NAME_PREFIXES, BATTERY_REQUEST, decodePacket } from '../src/giiker.js';

const toBytes = (dv) => new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isGiiker = (d) => GIIKER_NAME_PREFIXES.some((p) => (d?.name ?? '').startsWith(p));

function withTimeout(promise, ms, what) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${what} : délai dépassé (${ms / 1000}s)`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

export function bluetoothSupported() {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth;
}

/** Message d'aide selon l'erreur renvoyée par le navigateur. */
export function explainError(e) {
  const msg = String(e?.message ?? e);
  if (e?.name === 'NotFoundError' && /cancel/i.test(msg)) return 'Connexion annulée.';
  if (e?.name === 'NotFoundError') return "Aucun cube trouvé : réveille-le (tourne une face), ferme l'app du téléphone et réessaie.";
  if (e?.name === 'SecurityError') return 'Bluetooth refusé par le navigateur (page non sécurisée ?).';
  if (/GATT|connect|disconnected|timeout|délai|not connected|Network|range/i.test(msg)) {
    return `Le PC voit le cube mais la connexion radio n'aboutit pas (${msg}). Cause la plus fréquente : du son en cours de diffusion sur un casque Bluetooth occupe la radio pendant la connexion — mets le son en pause une dizaine de secondes, reclique sur « Connecter le cube », puis relance le son une fois connecté. Garde aussi le cube éveillé (tourne-le) et vérifie qu'aucun téléphone n'y est connecté.`;
  }
  return msg;
}

export class GiikerConnection {
  /**
   * @param {object} o
   * @param {(pkt:object)=>void} o.onPacket
   * @param {()=>void} [o.onDisconnect]  déconnexion inattendue (après une connexion réussie)
   * @param {(e:Error)=>void} [o.onError]
   * @param {(msg:string)=>void} [o.onStatus]  progression (réessais)
   * @param {(line:string)=>void} [o.onLog]  journal détaillé, horodaté (diagnostic)
   * @param {number} [o.retries]  tentatives max via la liste (2 max pour un cube déjà autorisé)
   * @param {number} [o.retryDelayMs]  délai de base entre deux tentatives (x numéro de tentative)
   * @param {number} [o.connectTimeoutMs]  délai de gatt.connect(). Volontairement long : l'annuler fait oublier le cube
   *        au système ("no longer in range") ; mieux vaut laisser le système renvoyer sa propre erreur.
   * @param {number} [o.stepTimeoutMs]  délai des étapes suivantes (service, caractéristique, lecture)
   * @param {number} [o.advTimeoutMs]  attente max d'une annonce du cube avant de se connecter (facultative : sans annonce, on se connecte quand même)
   */
  constructor({ onPacket, onDisconnect, onError, onStatus, onLog, retries = 3, retryDelayMs = 1500, connectTimeoutMs = 40000, stepTimeoutMs = 15000, advTimeoutMs = 4000 }) {
    Object.assign(this, { onPacket, onDisconnect, onError, onStatus, onLog, retries, retryDelayMs, connectTimeoutMs, stepTimeoutMs, advTimeoutMs });
    this._t0 = Date.now();
    this.device = null;
    this.server = null;
    this.chr = null;
    this.reused = false; // true si le cube a été retrouvé sans passer par la liste
    this._quiet = true; // pas d'alerte de déconnexion tant qu'on n'est pas connecté
    this._listener = (event) => {
      try { this.onPacket(decodePacket(toBytes(event.target.value))); } catch (e) { this.onError?.(e); }
    };
    this._gone = () => {
      if (this._quiet) return;
      this._quiet = true; // une seule alerte, et pas de ré-entrance si le nettoyage redéclenche l'événement
      this.log('déconnexion inattendue (événement gattserverdisconnected)');
      this._release();
      this.onDisconnect?.();
    };
  }

  /** Ligne de journal horodatée (secondes depuis le début de la connexion). */
  log(msg) {
    this.onLog?.(`${((Date.now() - this._t0) / 1000).toFixed(1).padStart(5)}s  ${msg}`);
  }

  get name() { return this.device?.name ?? ''; }
  get connected() { return !!this.server?.connected; }

  /**
   * @param {{reuse?:boolean}} [opts] reuse : tente d'abord le cube déjà autorisé, sans ouvrir la liste.
   *   Désactivé par défaut : sans la liste il n'y a pas de recherche d'appareils, et c'est cette recherche
   *   qui fait connaître le cube au système — sans elle la connexion reste souvent en attente.
   */
  async connect({ reuse = false } = {}) {
    this._t0 = Date.now();
    this.log(`début — navigateur : ${typeof navigator !== 'undefined' ? navigator.userAgent ?? '?' : '?'}`);
    try {
      const avail = await navigator.bluetooth.getAvailability?.();
      this.log(`adaptateur Bluetooth disponible : ${avail ?? 'inconnu'}`);
    } catch (e) { this.log(`getAvailability a échoué : ${e.name} ${e.message}`); }
    let device = null;
    if (reuse && navigator.bluetooth.getDevices) {
      try { device = (await navigator.bluetooth.getDevices()).find(isGiiker) ?? null; } catch { device = null; }
    }
    this.reused = !!device;
    if (!device) {
      this.log('ouverture de la liste des appareils (requestDevice)…');
      try {
        device = await navigator.bluetooth.requestDevice({
          filters: GIIKER_NAME_PREFIXES.map((namePrefix) => ({ namePrefix })),
          optionalServices: [GIIKER_UUIDS.serviceData, GIIKER_UUIDS.serviceRw],
        });
      } catch (e) {
        this.log(`liste fermée sans appareil : ${e.name} — ${e.message}`);
        throw e;
      }
    }
    this.log(`appareil choisi : "${device.name}" id=${device.id} déjà connecté côté page=${device.gatt?.connected}`);
    this.device = device;
    device.addEventListener('gattserverdisconnected', this._gone);
    this._quiet = true;

    const tries = this.reused ? Math.min(2, this.retries) : this.retries;
    const canWatch = typeof device.watchAdvertisements === 'function';
    this.log(`écoute des annonces possible (watchAdvertisements) : ${canWatch}`);
    let lastError, firstError;
    for (let i = 1; i <= tries; i++) {
      try {
        this.log(`tentative ${i}/${tries}`);
        await this._attempt(canWatch);
        this._quiet = false;
        this.log('connecté, état initial reçu');
        return;
      } catch (e) {
        lastError = e;
        firstError ??= e;
        this.log(`tentative ${i} échouée : ${e.name} — ${e.message}`);
        this._release();
        // Après un échec, le système oublie le cube (appareil temporaire). Sans écoute des annonces on ne peut pas
        // le redécouvrir depuis la page : réessayer échouerait aussitôt ("no longer in range"). On s'arrête là.
        if (!canWatch && i < tries) {
          this.log('pas de redécouverte possible sans nouvelle recherche : arrêt (reclique sur « Connecter le cube »)');
          break;
        }
        if (i < tries) {
          this.onStatus?.(`Connexion impossible (${e.message}) — nouvelle tentative ${i + 1}/${tries}…`);
          await sleep(this.retryDelayMs * i);
        }
      }
    }
    device.removeEventListener?.('gattserverdisconnected', this._gone);
    this.log('abandon');
    // "no longer in range" n'est qu'une conséquence d'un échec précédent : on remonte la cause d'origine
    throw /no longer in range/i.test(String(lastError?.message)) ? firstError : lastError;
  }

  /** Attend une annonce du cube : prouve qu'il est éveillé et à portée, et le fait (re)connaître au système. */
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
      return await withTimeout(seen, this.advTimeoutMs, 'Annonce du cube');
    } finally {
      device.removeEventListener?.('advertisementreceived', handler);
      ac.abort();
    }
  }

  async _attempt(canWatch = false) {
    // un lien resté ouvert (ancienne page) bloque la nouvelle connexion : on le ferme d'abord
    if (this.device.gatt.connected) {
      this.log('lien déjà ouvert côté page : fermeture');
      this.device.gatt.disconnect();
      await sleep(300);
    }
    if (canWatch) {
      // L'écoute des annonces n'est qu'une AIDE (elle fait (re)connaître le cube au système) : si Chromium n'en
      // livre aucune — ça arrive même quand le cube émet bien —, on tente la connexion quand même.
      this.log('attente d\'une annonce du cube (facultatif)…');
      try {
        const ev = await this._waitAdvertisement();
        this.log(`annonce reçue (rssi ${ev?.rssi ?? '?'} dBm)`);
      } catch (e) {
        this.log(`aucune annonce reçue en ${this.advTimeoutMs / 1000}s (${e.name}) — on tente la connexion quand même`);
      }
    }
    this.log('gatt.connect()…');
    this.server = await withTimeout(this.device.gatt.connect(), this.connectTimeoutMs, 'Connexion GATT');
    this.log('lien établi ; recherche du service du cube (aadb)…');
    const service = await withTimeout(this.server.getPrimaryService(GIIKER_UUIDS.serviceData), this.stepTimeoutMs, 'Service du cube');
    this.log('service trouvé ; caractéristique (aadc)…');
    this.chr = await withTimeout(service.getCharacteristic(GIIKER_UUIDS.chrData), this.stepTimeoutMs, 'Caractéristique du cube');
    this.log('abonnement aux notifications…');
    await withTimeout(this.chr.startNotifications(), this.stepTimeoutMs, 'Abonnement');
    this.chr.addEventListener('characteristicvaluechanged', this._listener);
    this.log('lecture de l\'état initial…');
    // état initial (le cube ne notifie qu'aux changements)
    this._listener({ target: { value: await withTimeout(this.chr.readValue(), this.stepTimeoutMs, 'Lecture de l\'état') } });
  }

  /** Niveau de batterie en % (null si indisponible). */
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

  /** Déconnexion voulue (bouton, fermeture de la page). */
  disconnect() {
    this._quiet = true;
    this._release();
    this.device?.removeEventListener?.('gattserverdisconnected', this._gone);
  }

  /**
   * Libère le lien GATT et l'abonnement (utilisé aussi entre deux tentatives).
   * disconnect() est appelé SANS condition : une connexion encore en attente n'est pas marquée "connectée",
   * et c'est pourtant elle qu'il faut annuler pour que la tentative suivante reparte de zéro. C'est aussi ce
   * qui ferme un lien resté ouvert depuis l'ancienne page (le cube apparaît alors "associé" dans la liste).
   */
  _release() {
    try { this.chr?.removeEventListener('characteristicvaluechanged', this._listener); } catch { /* ignore */ }
    try { this.device?.gatt?.disconnect(); } catch { /* déjà déconnecté */ }
    this.chr = null;
    this.server = null;
  }
}

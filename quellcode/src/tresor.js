/* =====================================================================
 * TEIL 5c: GESICHERTES
 * Verschlüsselte Ablage in einer eigenen Datenbank. Jeder Eintrag (Foto, Seite, Text, Kurzfassung)
 * wird vor dem Speichern mit AES-GCM verschlüsselt. Der zufällige Datenschlüssel liegt selbst nur
 * verschlüsselt vor: einmal mit dem Code, einmal mit dem Ersatzschlüssel und auf Wunsch einmal mit
 * Touch ID oder Face ID. Offen steht er nur im Arbeitsspeicher, solange nicht gesperrt ist.
 *
 * Grenze: Ein Code mit 4 bis 8 Zeichen hält neugierige Blicke am entsperrten Gerät ab. Wer die
 * Daten des Browsers vollständig kopiert, kann kurze Codes durchprobieren.
 * ===================================================================== */
const Safe = (() => {
  "use strict";

  const ROUNDS = 600000;            // PBKDF2 mit SHA-256, so viele empfiehlt OWASP
  const FREE_TRIES = 5;             // danach wird die Wartezeit länger
  const WAITS = [30, 60, 300, 900]; // Sekunden
  const SIGNS = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // ohne I, L, O, U, 0, 1: die verwechselt man
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  let base = null;       // Datenbank, siehe createDatabase
  let memory = null;     // ohne Datenbank (Vorschau): Maps im Arbeitsspeicher, ebenfalls verschlüsselt
  let dataKey = null;    // nur solange entsperrt
  let state = "connecting";
  let record = null;     // Schlüsseleintrag mit den Umhüllungen
  let learned = {};      // gemerkte Korrekturen, nur solange entsperrt

  const isPossible = () => Boolean(window.crypto && crypto.subtle && window.isSecureContext);
  const random = (length) => crypto.getRandomValues(new Uint8Array(length));

  /* ---------- Verschlüsseln ---------- */

  async function seal(key, bytes, purpose) {
    const iv = random(12);
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(purpose) }, key, bytes);
    return { iv: iv.buffer, data };
  }

  const unseal = (key, { iv, data }, purpose) =>
    crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(purpose) }, key, data);

  /** Ein Eintrag samt Bildern als eine Bytefolge: Länge der Angaben, Angaben als JSON, danach die Bilder. */
  function pack(entry) {
    const buffers = [];
    const text = encoder.encode(JSON.stringify(entry, (_, value) => {
      if (!(value instanceof ArrayBuffer)) return value;
      buffers.push(new Uint8Array(value));
      return { $bytes: value.byteLength };
    }));
    const all = new Uint8Array(4 + text.length + buffers.reduce((sum, b) => sum + b.length, 0));
    new DataView(all.buffer).setUint32(0, text.length);
    all.set(text, 4);
    let at = 4 + text.length;
    for (const buffer of buffers) { all.set(buffer, at); at += buffer.length; }
    return all;
  }

  function unpack(buffer) {
    const length = new DataView(buffer).getUint32(0);
    let at = 4 + length;
    // JSON.parse ruft von innen nach außen auf, Geschwister aber in der Reihenfolge des Schreibens.
    return JSON.parse(decoder.decode(new Uint8Array(buffer, 4, length)), (_, value) => {
      if (!value || typeof value !== "object" || value.$bytes === undefined) return value;
      const part = buffer.slice(at, at + value.$bytes);
      at += value.$bytes;
      return part;
    });
  }

  const needKey = () => { if (!dataKey) throw new Error("Gesichertes ist gesperrt."); return dataKey; };
  // Unverschlüsselt bleibt außer den Kennungen nur, seit wann ein Scan gelöscht ist und bis wann er bleibt: Die Frist gilt auch ohne Code.
  const close = async (store, entry) => ({ id: entry.id, scanId: entry.scanId || entry.id, ...(store === "scans" && entry.deleted ? { deleted: entry.deleted, until: entry.until } : {}), ...await seal(needKey(), pack(entry), `${store}/${entry.id}`) });
  const open = async (store, sealed) => unpack(await unseal(needKey(), sealed, `${store}/${sealed.id}`));

  /* ---------- Datenbank oder Arbeitsspeicher ---------- */

  const STORES = ["scans", "pages", "photos"];

  /**
   * mustLast: Die normale Ablage geht. Antwortet dann nur diese hier nicht, darf sie nicht als leer gelten,
   * sonst würde ein neuer Code den alten Schlüssel überschreiben. Zustand danach: "ready" oder "broken".
   */
  async function connect(mustLast) {
    state = "connecting";
    try {
      base = createDatabase("flauve-gesichert", ["key"]);
      if (!(await base.connect())) {
        base = null;
        if (mustLast) { state = "broken"; return; }
        memory = { key: new Map(), scans: new Map(), pages: new Map(), photos: new Map() };
      }
      record = await getRaw("key", "key");
      state = "ready";
    } catch (error) {
      console.warn(error);
      state = "broken";
    }
  }

  /** Offen ist der Bereich immer nur in einem Fenster, sonst überschreiben sich die Änderungen. */
  let letGo = null;
  function hold() {
    if (letGo || !navigator.locks) return Promise.resolve(true);
    return new Promise((resolve) => {
      navigator.locks.request("flauve-gesichert", { ifAvailable: true }, (lock) => {
        if (!lock) { resolve(false); return undefined; }
        return new Promise((free) => { letGo = free; resolve(true); });
      }).catch(() => resolve(true));
    });
  }

  function lock() {
    dataKey = null;
    learned = {};
    if (letGo) letGo();
    letGo = null;
  }

  /** Führt work aus, wenn kein anderes Fenster den Bereich offen hat, und zwar mit dem neuesten Schlüsseleintrag. */
  async function alone(work) {
    if (state !== "ready") throw new Error("BROKEN");
    if (!(await hold())) throw new Error("ELSEWHERE");
    try {
      record = await getRaw("key", "key");
      return await work();
    } finally {
      if (!dataKey) lock();
    }
  }

  async function getRaw(store, id) {
    if (memory) return memory[store].get(id) || null;
    return (await base.run([store], "readonly", (t) => base.settled(t.objectStore(store).get(id)))) || null;
  }

  async function allRaw(store, scanId) {
    if (memory) return [...memory[store].values()].filter((entry) => scanId === undefined || entry.scanId === scanId);
    return base.run([store], "readonly", (t) => {
      const from = t.objectStore(store);
      return base.settled(scanId === undefined ? from.getAll() : from.index("scan").getAll(scanId));
    });
  }

  /** Schreibt fertige Einträge in einer Transaktion: [[Ablage, Eintrag], …]. */
  async function putRaw(entries) {
    if (memory) { for (const [store, entry] of entries) memory[store].set(entry.id, entry); return; }
    await base.run([...new Set(entries.map(([store]) => store))], "readwrite", (t) => {
      for (const [store, entry] of entries) t.objectStore(store).put(entry);
      return undefined;
    });
  }

  /** Entfernt alles zum Scan, mit keep nur, was nicht mehr dazugehört. */
  async function clear(scanId, keep = null, deletedAt = 0) {
    const isBack = (sealed) => Boolean(deletedAt && sealed && sealed.deleted !== deletedAt); // inzwischen zurückgeholt
    if (memory) {
      if (isBack(memory.scans.get(scanId))) return false;
      if (!keep) memory.scans.delete(scanId);
      for (const name of ["pages", "photos"]) for (const [id, entry] of memory[name]) if (entry.scanId === scanId && (!keep || !keep[name].has(id))) memory[name].delete(id);
      return true;
    }
    return base.run(STORES, "readwrite", async (t) => {
      if (deletedAt && isBack(await base.settled(t.objectStore("scans").get(scanId)))) return false;
      if (!keep) t.objectStore("scans").delete(scanId);
      for (const name of ["pages", "photos"]) {
        const store = t.objectStore(name);
        for (const id of await base.settled(store.index("scan").getAllKeys(scanId))) if (!keep || !keep[name].has(id)) store.delete(id);
      }
      return true;
    });
  }

  async function scans() {
    const list = [];
    for (const sealed of await allRaw("scans")) {
      try { list.push(await open("scans", sealed)); } catch (error) { if (!dataKey) throw error; console.warn("Eintrag unlesbar", sealed.id); }
    }
    return list;
  }

  async function pages(scanId) {
    const list = [];
    for (const sealed of await allRaw("pages", scanId)) list.push(await open("pages", sealed));
    return list;
  }

  async function photo(id) {
    const sealed = await getRaw("photos", id);
    if (!sealed) throw new Error("Das Originalfoto ist nicht mehr gespeichert.");
    const entry = await open("photos", sealed);
    return new Blob([entry.data], { type: entry.type });
  }

  const putPhoto = async (entry) => putRaw([["photos", await close("photos", entry)]]);

  async function putScan(entry, list = []) {
    const sealed = [["scans", await close("scans", entry)]];
    for (const page of list) sealed.push(["pages", await close("pages", page)]);
    await putRaw(sealed);
  }

  /** Ändert einzelne Angaben mehrerer Scans: [[Kennung, Angaben], …]. */
  async function patch(list) {
    const changed = [];
    for (const [id, changes] of list) {
      const sealed = await getRaw("scans", id);
      if (sealed) changed.push(["scans", await close("scans", { ...await open("scans", sealed), ...changes })]);
    }
    if (changed.length) await putRaw(changed);
  }

  /** Ein gespeichertes Foto gehört ab jetzt zu einem anderen Scan. */
  async function adoptPhoto(id, scanId) {
    const sealed = await getRaw("photos", id);
    if (sealed) await putRaw([["photos", { ...sealed, scanId }]]);
  }

  /** Räumt weg, wessen Frist um ist. Braucht keinen Code. */
  async function sweep(isOver) {
    if (state !== "ready") return;
    for (const sealed of await allRaw("scans")) if (isOver(sealed)) await clear(sealed.id, null, sealed.deleted);
  }

  /* ---------- Gemerkte Korrekturen: verschlüsselt wie alles andere ---------- */

  async function loadLearned() {
    const sealed = await getRaw("key", "learned");
    if (!sealed) { learned = {}; return; }
    try { learned = (await open("key", sealed)).names || {}; } catch (error) { learned = {}; console.warn("Gemerkte Korrekturen unlesbar"); }
  }

  async function saveLearned(names) {
    learned = names;
    await putRaw([["key", await close("key", { id: "learned", names })]]);
  }

  /* ---------- Schlüssel ---------- */

  async function keyFrom(secret, salt) {
    const raw = await crypto.subtle.importKey("raw", encoder.encode(secret), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  const importData = (bytes) => crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);

  /** Umhüllt den Datenschlüssel mit einem Geheimnis. */
  async function wrap(secret, purpose) {
    const salt = random(16);
    return { salt: salt.buffer, ...await seal(await keyFrom(secret, salt), await crypto.subtle.exportKey("raw", needKey()), purpose) };
  }

  const unwrap = async (secret, wrapped, purpose) => importData(await unseal(await keyFrom(secret, wrapped.salt), wrapped, purpose));

  const save = async (changes) => {
    const next = { ...(await getRaw("key", "key") || record), ...changes, id: "key" };
    await putRaw([["key", next]]);
    record = next;
  };

  /** 24 Zeichen aus einem Vorrat von 30, das sind rund 118 Bit. */
  function newRecovery() {
    let text = "";
    while (text.length < 24) for (const byte of random(32)) if (byte < 240 && text.length < 24) text += SIGNS[byte % 30];
    return text.match(/.{4}/g).join("-");
  }
  const plainRecovery = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");

  const isCode = (code, kind) => (kind === "digits" ? /^\d{4,8}$/ : /^[A-Za-z0-9]{4,8}$/).test(code);

  /** Legt den Bereich an. Ergebnis ist der Ersatzschlüssel, der nur jetzt sichtbar ist. */
  const create = (code, kind) => alone(async () => {
    if (record) throw new Error("EXISTS");
    if (!isCode(code, kind)) throw new Error("Der Code passt nicht.");
    dataKey = await importData(random(32));
    const recovery = newRecovery();
    try {
      await save({ version: 1, kind, length: code.length, code: await wrap(code, "code"), recovery: await wrap(plainRecovery(recovery), "recovery"), passkey: null, noted: false, fails: 0, until: 0 });
    } catch (error) {
      dataKey = null;
      throw error;
    }
    return recovery;
  });

  /** Sekunden, die nach falschen Versuchen noch zu warten sind. */
  const waiting = () => (record && record.until > Date.now() ? Math.ceil((record.until - Date.now()) / 1000) : 0);

  const unlock = (code) => alone(async () => {
    if (!record) throw new Error("GONE");
    if (waiting() > 0) return false;
    // Der Versuch zählt schon vorher. Wer die App mittendrin beendet, gewinnt dadurch keinen.
    const fails = (record.fails || 0) + 1;
    const wait = fails >= FREE_TRIES ? WAITS[Math.min(WAITS.length - 1, fails - FREE_TRIES)] : 0;
    await save({ fails, until: wait ? Date.now() + wait * 1000 : 0 });
    try {
      dataKey = await unwrap(code, record.code, "code");
    } catch (error) {
      return false;
    }
    await save({ fails: 0, until: 0 });
    return true;
  });

  /** Der Ersatzschlüssel ist zu lang zum Durchprobieren. Er gilt deshalb auch während der Wartezeit. */
  const unlockWithRecovery = (text) => alone(async () => {
    if (!record) throw new Error("GONE");
    try { dataKey = await unwrap(plainRecovery(text), record.recovery, "recovery"); } catch (error) { return false; }
    await save({ fails: 0, until: 0 });
    return true;
  });

  async function changeCode(code, kind) {
    if (!isCode(code, kind)) throw new Error("Der Code passt nicht.");
    await save({ kind, length: code.length, code: await wrap(code, "code") });
  }

  async function renewRecovery() {
    const recovery = newRecovery();
    await save({ recovery: await wrap(plainRecovery(recovery), "recovery"), noted: false });
    return recovery;
  }

  /* ---------- Touch ID und Face ID ----------
   * Der Browser gibt aus einem Passkey ein festes Geheimnis heraus (WebAuthn, Erweiterung "prf"), aber
   * erst nach Touch ID oder Face ID. Damit ist der Datenschlüssel umhüllt, nicht nur ein Schalter umgelegt.
   * ------------------------------------------ */

  async function canUseTouch() {
    if (window.top !== window || !window.PublicKeyCredential || !navigator.credentials || !/^https?:$/.test(location.protocol)) return false;
    try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (error) { return false; }
  }

  const secretOf = (credential) => {
    const { prf } = credential.getClientExtensionResults();
    return prf && prf.results && prf.results.first ? new Uint8Array(prf.results.first) : null;
  };

  async function askTouch(id, salt) {
    const credential = await navigator.credentials.get({ publicKey: {
      challenge: random(32), userVerification: "required", timeout: 60000,
      allowCredentials: [{ type: "public-key", id, transports: ["internal"] }], extensions: { prf: { eval: { first: salt } } }
    } });
    return secretOf(credential);
  }

  const touchKey = (secret) => crypto.subtle.importKey("raw", secret.slice(0, 32), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);

  async function addTouch() {
    needKey();
    const salt = random(32);
    const credential = await navigator.credentials.create({ publicKey: {
      challenge: random(32), rp: { name: "Flauve" }, user: { id: random(16), name: "Flauve Gesichertes", displayName: "Flauve Gesichertes" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], timeout: 60000,
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" }, extensions: { prf: { eval: { first: salt } } }
    } });
    // Manche Geräte geben das Geheimnis erst beim zweiten Mal heraus.
    pending = { id: credential.rawId, salt };
    let secret = secretOf(credential);
    if (!secret) {
      // Safari verlangt dafür manchmal einen eigenen Tipp. Dann geht es mit finishTouch weiter.
      try { secret = await askTouch(pending.id, salt); } catch (error) { if (error.name === "NotAllowedError") throw new Error("AGAIN"); throw error; }
    }
    await keepTouch(secret);
  }

  let pending = null; // angelegter Passkey, dem noch das Geheimnis fehlt
  async function keepTouch(secret) {
    if (!secret) throw new Error("NO_PRF");
    const wrapped = await seal(await touchKey(secret), await crypto.subtle.exportKey("raw", needKey()), "touch");
    await save({ passkey: { credential: pending.id, salt: pending.salt.buffer, ...wrapped } });
    pending = null;
  }
  const finishTouch = async () => keepTouch(await askTouch(pending.id, pending.salt));

  async function unlockWithTouch() {
    const { credential, salt } = record.passkey;
    const secret = await askTouch(credential, new Uint8Array(salt)); // zuerst, solange der Tipp noch gilt
    if (!secret) return false;
    return alone(async () => {
      if (!record || !record.passkey) return false;
      try { dataKey = await importData(await unseal(await touchKey(secret), record.passkey, "touch")); } catch (error) { return false; }
      await save({ fails: 0, until: 0 });
      return true;
    });
  }

  /** Wirft alles weg, wenn weder Code noch Ersatzschlüssel bekannt sind. */
  const reset = () => alone(async () => {
    dataKey = null;
    if (memory) for (const map of Object.values(memory)) map.clear();
    else await base.run([...STORES, "key"], "readwrite", (t) => { for (const name of [...STORES, "key"]) t.objectStore(name).clear(); return undefined; });
    record = null;
  });

  return {
    connect, isPossible, state: () => state, isAvailable: () => state === "ready", isLasting: () => Boolean(base), isOpen: () => dataKey !== null, isSetUp: () => record !== null,
    settings: () => ({ kind: record ? record.kind : "digits", length: record ? record.length : 4, hasTouch: Boolean(record && record.passkey), isNoted: !record || record.noted !== false }),
    create, unlock, unlockWithRecovery, changeCode, renewRecovery, waiting, isCode, canUseTouch, addTouch, finishTouch, unlockWithTouch, confirmRecovery: () => save({ noted: true }), removeTouch: () => save({ passkey: null }), reset, lock,
    scans, pages, photo, putPhoto, putScan, patch, adoptPhoto, sweep, clear, loadLearned, saveLearned, learned: () => learned
  };
})();

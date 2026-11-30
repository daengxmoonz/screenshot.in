// Penyimpanan hasil screenshot di IndexedDB milik ekstensi.
// Dipakai oleh background.js (importScripts) dan result.html.

const SHOT_DB = 'screenshot-in';
const SHOT_STORE = 'shots';
const SHOT_TTL_MS = 60 * 60 * 1000; // hasil lama (lebih dari 1 jam) dibersihkan

function shotDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHOT_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(SHOT_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function shotTx(mode, fn) {
  const db = await shotDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHOT_STORE, mode);
    const req = fn(tx.objectStore(SHOT_STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    tx.onerror = () => reject(tx.error);
  });
}

const shotPut = (id, value) => shotTx('readwrite', (s) => s.put(value, id));
const shotGet = (id) => shotTx('readonly', (s) => s.get(id));

function shotCleanup(keepId) {
  return shotTx('readwrite', (s) => {
    const cur = s.openCursor();
    cur.onsuccess = () => {
      const c = cur.result;
      if (!c) return;
      if (c.key !== keepId && Date.now() - (c.value.created || 0) > SHOT_TTL_MS) c.delete();
      c.continue();
    };
    return null;
  });
}

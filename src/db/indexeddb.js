// ============================================================================
// Medisolle ERP — indexeddb.js
// Encrypted IndexedDB wrapper + schema definition & migrations.
// Local-first, zero cloud. All customer PII is encrypted by the modules
// BEFORE it reaches this layer (see utils/crypto.js).
// ============================================================================

export const DB_NAME = 'MedisolleERP';
export const DB_VERSION = 2;

// Object stores (keyPath 'id'; settings uses 'key').
export const STORES = [
  'users', 'categories', 'equipment', 'customers',
  'rentals', 'maintenance_logs', 'audit_logs', 'vendors', 'settings'
];

const SETTINGS_KEYPATH = 'key';

let _db = null;

/** Open (or create/migrate) the database. Idempotent. */
export function openDB() {
  return new Promise((resolve, reject) => {
    if (_db) return resolve(_db);
    if (!('indexedDB' in window)) {
      return reject(new Error('IndexedDB is not supported in this browser.'));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: SETTINGS_KEYPATH });
      }
      STORES.filter(s => s !== 'settings').forEach((store) => {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: 'id' });
        }
      });
    };
    req.onsuccess = () => { _db = req.result; resolve(_db); };
    req.onerror = () => reject(req.error);
  });
}

function ensure() {
  if (!_db) throw new Error('Database not opened. Call openDB() first.');
  return _db;
}

function tx(store, mode = 'readonly') {
  const db = ensure();
  return db.transaction(store, mode).objectStore(store);
}

/** Promise wrapper around a single IDBRequest. */
function reqAsync(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ---------------------------------------------------------------------------
// Generic CRUD
// ---------------------------------------------------------------------------
export async function put(store, value) {
  return reqAsync(tx(store, 'readwrite').put(value));
}

export async function bulkPut(store, values) {
  const objectStore = tx(store, 'readwrite');
  await Promise.all(values.map(v => reqAsync(objectStore.put(v))));
}

export async function get(store, id) {
  return reqAsync(tx(store, 'readonly').get(id));
}

export async function getAll(store) {
  return reqAsync(tx(store, 'readonly').getAll());
}

export async function del(store, id) {
  return reqAsync(tx(store, 'readwrite').delete(id));
}

export async function count(store) {
  return reqAsync(tx(store, 'readonly').count());
}

/** Delete every record in the given store (used by wipe). */
export async function clearStore(store) {
  return reqAsync(tx(store, 'readwrite').clear());
}

/**
 * Query with a predicate (loads all then filters — fine for local-first scale).
 */
export async function query(store, predicate) {
  const all = await getAll(store);
  return predicate ? all.filter(predicate) : all;
}

// ---------------------------------------------------------------------------
// Settings (key/value)
// ---------------------------------------------------------------------------
export async function getSetting(key, fallback = null) {
  const rec = await get('settings', key);
  return rec ? rec.value : fallback;
}

export async function setSetting(key, value) {
  return put('settings', { key, value });
}

/** Wipe the entire database (Admin only). Re-creates empty stores. */
export async function wipeAll() {
  for (const store of STORES) {
    await clearStore(store);
  }
}

const DB_NAME = 'pelagos-relay-db';
const DB_VERSION = 3;
const ISLAND_IDS = ['western', 'central', 'eastern'];
let activeIslandId = 'western';
let dbPromise;

export function setActiveIsland(islandId) {
  if (!ISLAND_IDS.includes(islandId)) throw new Error(`Unknown island node: ${islandId}`);
  activeIslandId = islandId;
}

function resolveStoreName(storeName) {
  if (['emergencies', 'routeReports', 'relayHistory', 'acknowledgements'].includes(storeName)) {
    return `${storeName}_${activeIslandId}`;
  }
  return storeName;
}

export function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = event => {
      const db = request.result;
      const tx = request.transaction;
      for (const islandId of ISLAND_IDS) {
        for (const baseName of ['emergencies', 'routeReports', 'relayHistory', 'acknowledgements']) {
          const storeName = `${baseName}_${islandId}`;
          if (!db.objectStoreNames.contains(storeName)) {
            const keyPath = 'id';
            db.createObjectStore(storeName, { keyPath });
          }
        }
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });

      // Upgrade data created by v1: preserve the original single-node records on Western Isles.
      for (const legacyName of ['emergencies', 'routeReports', 'relayHistory']) {
        if (db.objectStoreNames.contains(legacyName)) {
          const cursorRequest = tx.objectStore(legacyName).openCursor();
          const newName = `${legacyName}_western`;
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;
            tx.objectStore(newName).put(cursor.value);
            cursor.continue();
          };
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local database.'));
  });
  return dbPromise;
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Database request failed.'));
  });
}

export async function getAll(storeName) {
  const db = await openDatabase();
  const tx = db.transaction(resolveStoreName(storeName), 'readonly');
  return requestToPromise(tx.objectStore(resolveStoreName(storeName)).getAll());
}

export async function getOne(storeName, key) {
  const db = await openDatabase();
  const tx = db.transaction(resolveStoreName(storeName), 'readonly');
  return requestToPromise(tx.objectStore(resolveStoreName(storeName)).get(key));
}

export async function putOne(storeName, value) {
  const db = await openDatabase();
  const tx = db.transaction(resolveStoreName(storeName), 'readwrite');
  await requestToPromise(tx.objectStore(resolveStoreName(storeName)).put(value));
  return value;
}

export async function putMany(storeName, values) {
  if (!values.length) return;
  const db = await openDatabase();
  const tx = db.transaction(resolveStoreName(storeName), 'readwrite');
  for (const value of values) tx.objectStore(resolveStoreName(storeName)).put(value);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error('Could not save records.'));
    tx.onabort = () => reject(tx.error || new Error('Database transaction aborted.'));
  });
}

export async function addIfMissing(storeName, value) {
  const existing = await getOne(storeName, value.id);
  if (existing) return false;
  await putOne(storeName, value);
  return true;
}

export async function getMeta(key, fallback = null) {
  const record = await getOne('meta', key);
  return record ? record.value : fallback;
}

export async function setMeta(key, value) {
  return putOne('meta', { key, value });
}

export async function countStore(storeName) {
  const db = await openDatabase();
  const tx = db.transaction(resolveStoreName(storeName), 'readonly');
  return requestToPromise(tx.objectStore(resolveStoreName(storeName)).count());
}

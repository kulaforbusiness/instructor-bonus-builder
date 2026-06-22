// Minimal promise-based IndexedDB key/value store for the large month snapshots.
// (Settings live in localStorage; see store.ts.) Structured so a Supabase-backed
// store could implement the same get/set/keys later without touching callers.

const DB_NAME = "instructor-bonus-builder";
const STORE = "kv";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result as T);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const kvGet = <T>(key: string): Promise<T | undefined> => tx<T | undefined>("readonly", (s) => s.get(key));
export const kvSet = (key: string, value: unknown): Promise<IDBValidKey> => tx("readwrite", (s) => s.put(value, key));
export const kvDel = (key: string): Promise<undefined> => tx("readwrite", (s) => s.delete(key));
export const kvKeys = (): Promise<string[]> => tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys()).then((ks) => ks.map(String));

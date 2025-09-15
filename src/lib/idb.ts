// Minimal IndexedDB helper without external deps
export type IDBUpgrade = (db: IDBDatabase) => void;

export function openDb(name: string, version: number, onUpgrade: IDBUpgrade): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => {
      try {
        onUpgrade(req.result);
      } catch (e) {
        reject(e);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function tx<T>(db: IDBDatabase, storeNames: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => Promise<T> | T): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeNames, mode);
    const done = () => resolve(result as T);
    let result: any;
    const wrap = async () => { try { result = await fn(t); } catch (e) { reject(e); } };
    t.oncomplete = done;
    t.onabort = () => reject(t.error);
    t.onerror = () => reject(t.error);
    wrap();
  });
}

export function put(t: IDBTransaction, store: string, value: any): Promise<IDBValidKey> {
  return new Promise((resolve, reject) => {
    const req = t.objectStore(store).put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function getAll<T = any>(t: IDBTransaction, store: string, index?: string, query?: IDBKeyRange | IDBValidKey | null): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const os = t.objectStore(store);
    const src: IDBIndex | IDBObjectStore = index ? os.index(index) : os;
    const req = (src as any).getAll(query ?? null);
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

export function delWhere(t: IDBTransaction, store: string, index: string, key: IDBValidKey | IDBKeyRange): Promise<number> {
  return new Promise((resolve, reject) => {
    const idx = t.objectStore(store).index(index);
    const req = idx.openKeyCursor(key);
    let count = 0;
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) {
        t.objectStore(store).delete(cur.primaryKey);
        count++; cur.continue();
      } else {
        resolve(count);
      }
    };
    req.onerror = () => reject(req.error);
  });
}


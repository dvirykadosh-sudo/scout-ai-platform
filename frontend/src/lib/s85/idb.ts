"use client";

// שלב 85: IndexedDB קטן ובטוח. כל פעולה עטופה: בדפדפן פרטי, בלי אחסון או בזמן צילום מסך, מחזיר ברירת מחדל ולא זורק.
// מאגרים: activities (פעולות שנפתחו ומועדפות, לעבודה בלי קליטה), outbox (שינויים שמחכים לקליטה), drafts (טיוטות שלא נשמרו בשרת).
const DB = "maoz85";
const VER = 1;
export type Store = "activities" | "outbox" | "drafts";

let dbp: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const r = indexedDB.open(DB, VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains("activities")) d.createObjectStore("activities", { keyPath: "id" });
        if (!d.objectStoreNames.contains("outbox")) d.createObjectStore("outbox", { keyPath: "key" });
        if (!d.objectStoreNames.contains("drafts")) d.createObjectStore("drafts", { keyPath: "key" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbp;
}
function run<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void, fallback: T): Promise<T> {
  return open().then(
    (d) =>
      new Promise<T>((resolve) => {
        if (!d) return resolve(fallback);
        try {
          const tx = d.transaction(store, mode);
          const req = fn(tx.objectStore(store));
          tx.oncomplete = () => resolve(req ? (req.result as T) : fallback);
          tx.onerror = () => resolve(fallback);
          tx.onabort = () => resolve(fallback);
        } catch {
          resolve(fallback);
        }
      }),
  );
}
export const idbGet = <T>(store: Store, key: IDBValidKey) => run<T | undefined>(store, "readonly", (s) => s.get(key), undefined);
export const idbAll = <T>(store: Store) => run<T[]>(store, "readonly", (s) => s.getAll(), []);
export const idbPut = (store: Store, value: unknown) => run<unknown>(store, "readwrite", (s) => s.put(value), undefined);
export const idbDel = (store: Store, key: IDBValidKey) => run<unknown>(store, "readwrite", (s) => s.delete(key), undefined);
export const idbClear = (store: Store) => run<unknown>(store, "readwrite", (s) => s.clear(), undefined);
/** מוחק את כל המסד (ללחצן "מחיקת המטמון המקומי") */
export function idbDrop(): Promise<void> {
  return new Promise((resolve) => {
    try {
      void open().then((d) => {
        d?.close();
        dbp = null;
        const r = indexedDB.deleteDatabase(DB);
        r.onsuccess = r.onerror = r.onblocked = () => resolve();
      });
    } catch {
      resolve();
    }
  });
}

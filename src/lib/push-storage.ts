import type { PushInstallation } from "./push-contract";

const name = "nalaro-web-notification-state";
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("state");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Penyimpanan notifikasi tidak tersedia."));
    req.onblocked = () => reject(new Error("Penyimpanan notifikasi sedang digunakan."));
  });
}
export async function readPushInstallation(): Promise<PushInstallation | null> {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("state", "readonly");
      const req = tx.objectStore("state").get("installation");
      req.onsuccess = () => {
        const s = req.result as Partial<PushInstallation> | undefined;
        const valid = s && typeof s.uid === "string" && !!s.uid &&
          typeof s.installationId === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s.installationId) &&
          typeof s.enabled === "boolean" && typeof s.lastSync === "number" && Number.isFinite(s.lastSync);
        resolve(valid ? s as PushInstallation : null);
      };
      req.onerror = () => reject(req.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function writePushInstallation(installation: PushInstallation): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("state", "readwrite");
      tx.objectStore("state").put(installation, "installation");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

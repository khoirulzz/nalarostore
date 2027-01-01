import { onIdTokenChanged } from "firebase/auth";
import { auth, authReady, firebaseConfigured, firebaseEmulated } from "./firebase";
import { api } from "../live/api";
import { PushController, type PushAdapter } from "./push-controller";
import { readPushInstallation, writePushInstallation } from "./push-storage";
import { matchesInstallation, parsePushEvent, pushInvalidateEvent, pushMarker, pushStateEvent, validVapidKey } from "./push-contract";
import workerURL from "./firebase-messaging-sw.ts?worker&url";

const scope = "/firebase-cloud-messaging-push-scope";
let work: Promise<unknown> = Promise.resolve();
async function lock<T>(fn: () => Promise<T>): Promise<T> {
  if (navigator.locks) return await navigator.locks.request("nalaro-web-push-device", fn);
  const next = work.then(fn, fn);
  work = next.catch(() => {});
  return next;
}
function signalChange() {
  // Bootstrap other pages and tabs without importing Firebase on public visits.
  try { localStorage.setItem(pushMarker, String(Date.now()) + ":" + Math.random()); } catch { /* optional bootstrap */ }
  window.dispatchEvent(new Event(pushStateEvent));
}
function supported() {
  return firebaseConfigured && !firebaseEmulated && !!auth && window.isSecureContext &&
    "Notification" in window && "serviceWorker" in navigator && "indexedDB" in window;
}
async function sdk() { return import("firebase/messaging"); }
async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register(workerURL, { scope });
  void reg.update().catch(() => {});
  if (reg.active?.state === "activated") return reg;
  await new Promise<void>((resolve, reject) => {
    const timer = window.setInterval(() => {
      if (reg.active?.state === "activated") finish();
      else if (Date.now() > deadline || (!reg.active && !reg.installing && !reg.waiting))
        finish(new Error("Layanan notifikasi belum dapat dimuat."));
    }, 100);
    const deadline = Date.now() + 12000;
    function finish(error?: Error) {
      window.clearInterval(timer);
      error ? reject(error) : resolve();
    }
  });
  return reg;
}
async function ownRegistration() {
  if (!("serviceWorker" in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration(scope);
}
function timeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer = 0;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => { timer = window.setTimeout(() => reject(new Error("Layanan notifikasi terlalu lambat.")), ms); }),
  ]).finally(() => window.clearTimeout(timer));
}
const adapter: PushAdapter = {
  uid: () => auth?.currentUser?.uid || null,
  support: async () => supported() && await (await sdk()).isSupported(),
  permission: () => "Notification" in window ? Notification.permission : "denied",
  requestPermission: () => Notification.requestPermission(),
  read: readPushInstallation,
  write: writePushInstallation,
  changed: signalChange,
  registerToken: async vapidKey => {
    const fcm = await sdk();
    const reg = await registration();
    const token = await timeout(fcm.getToken(fcm.getMessaging(auth!.app), { vapidKey, serviceWorkerRegistration: reg }), 25000);
    if (!token || token.length < 20 || token.length > 4096) throw new Error("Perangkat belum terdaftar.");
    return token;
  },
  registerRemote: (installationId, token) =>
    timeout(api("/api/push/devices", "POST", { installationId, token, platform: "web" }, {}, AbortSignal.timeout(12000)), 13000).then(() => {}),
  removeRemote: installationId =>
    timeout(api("/api/push/devices", "DELETE", { installationId }, {}, AbortSignal.timeout(8000)), 9000).then(() => {}),
  deleteToken: async () => {
    if (!supported()) return;
    const reg = await ownRegistration();
    if (!reg) return;
    const fcm = await sdk();
    try { await timeout(fcm.deleteToken(fcm.getMessaging(auth!.app)), 8000); }
    finally { await (await reg.pushManager.getSubscription())?.unsubscribe().catch(() => {}); }
  },
  closeNotifications: async () => {
    const reg = await ownRegistration();
    const active = await reg?.getNotifications();
    active?.filter(n => n.tag.startsWith("nalaro:")).forEach(n => n.close());
  },
  withLock: lock,
  uuid: () => crypto.randomUUID(),
  now: Date.now,
};
export const webPushController = new PushController(adapter);

/** Always called before a user-initiated logout or identity-changing sign-in.
 * Notifier remains optional; an unavailable IndexedDB must not trap the user
 * in an authenticated session. Data-only SW suppresses unreadable state. */
export async function prepareWebPushSignOut() {
  if (!("indexedDB" in window)) return;
  try { await webPushController.disable(); }
  catch {
    // If the gate couldn't be written, remove our narrow SW registration as
    // a fallback. Never unregister the application's unrelated workers.
    await Promise.allSettled([adapter.closeNotifications(), adapter.deleteToken()]);
    try { await (await ownRegistration())?.unregister(); } catch { /* logout still proceeds */ }
  }
}

export function startWebPushBridge(): () => void {
  if (!supported() || !auth) return () => {};
  let active = true;
  let unsubscribeAuth: (() => void) | undefined;
  let unsubscribeMessage: (() => void) | undefined;
  let checking = false, checkAgain = false;
  const seen = new Set<string>();
  async function reconcile() {
    if (!active) return;
    if (checking) { checkAgain = true; return; }
    checking = true;
    try {
      const uid = auth?.currentUser?.uid || null;
      await webPushController.reconcileIdentity(uid);
      const state = await webPushController.current();
      if (!state?.enabled || !uid || state.uid !== uid) return;
      if (!unsubscribeMessage) {
        const fcm = await sdk();
        if (!active || !(await fcm.isSupported()) || !active) return;
        unsubscribeMessage = fcm.onMessage(fcm.getMessaging(auth!.app), async payload => {
          const event = parsePushEvent(payload.data);
          try {
            const current = await webPushController.current();
            if (!active || !event || !matchesInstallation(event, current) ||
                current?.uid !== auth?.currentUser?.uid || seen.has(event.eventId) || document.hidden) return;
            seen.add(event.eventId);
            if (seen.size > 100) seen.delete(seen.values().next().value!);
            window.dispatchEvent(new CustomEvent(pushInvalidateEvent, { detail: event }));
          } catch { /* suppress if local identity cannot be established */ }
        });
      }
      const caps = await api<{ pushNotifications?: boolean; pushVapidKey?: string }>("/api/public/capabilities");
      if (active && caps.pushNotifications === true && validVapidKey(caps.pushVapidKey))
        await webPushController.refresh(caps.pushVapidKey);
    } catch { /* background refresh retries next time the page is opened/focused */ }
    finally {
      checking = false;
      if (active && checkAgain) { checkAgain = false; void reconcile(); }
    }
  }
  void authReady.then(() => {
    if (!active) return;
    unsubscribeAuth = onIdTokenChanged(auth!, () => void reconcile());
  }).catch(() => {});
  const onFocus = () => { if (!document.hidden) void reconcile(); };
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onFocus);
  window.addEventListener(pushStateEvent, onFocus);
  const onStorage = (e: StorageEvent) => { if (e.key === pushMarker) onFocus(); };
  window.addEventListener("storage", onStorage);
  return () => {
    active = false;
    unsubscribeAuth?.(); unsubscribeMessage?.();
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onFocus);
    window.removeEventListener(pushStateEvent, onFocus);
    window.removeEventListener("storage", onStorage);
  };
}

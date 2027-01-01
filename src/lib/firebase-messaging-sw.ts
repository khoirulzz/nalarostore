import { initializeApp } from "firebase/app";
import { getMessaging, onBackgroundMessage } from "firebase/messaging/sw";
import { matchesInstallation, parsePushEvent, pushDestination, pushTitle } from "./push-contract";
import { readPushInstallation } from "./push-storage";

// Type only what this worker needs. It deliberately has no fetch/cache handler
// and is scoped to Firebase Messaging, leaving the application untouched.
type PushWorker = {
  location: { origin: string };
  registration: { showNotification(title: string, options: NotificationOptions): Promise<void> };
  clients: {
    matchAll(options: { type: "window"; includeUncontrolled: true }): Promise<Array<{ url: string; focus(): Promise<unknown> }>>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(type: "notificationclick", handler: (event: {
    notification: Notification; stopImmediatePropagation(): void; waitUntil(p: Promise<unknown>): void;
  }) => void): void;
};
const sw = globalThis as unknown as PushWorker;

// Register before the Firebase handler. Only handle our own notification tags.
sw.addEventListener("notificationclick", click => {
  if (!click.notification.tag.startsWith("nalaro:")) return;
  click.stopImmediatePropagation();
  click.notification.close();
  click.waitUntil((async () => {
    try {
      const event = parsePushEvent(click.notification.data);
      if (!event || !matchesInstallation(event, await readPushInstallation())) return;
      const destination = new URL(pushDestination(event), sw.location.origin).href;
      const clients = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = clients.find(c => c.url === destination);
      if (existing) await existing.focus();
      else await sw.clients.openWindow(destination);
    } catch { /* no navigation if the active registration cannot be verified */ }
  })());
});
if (import.meta.env.VITE_FIREBASE_PROJECT_ID && import.meta.env.VITE_FIREBASE_API_KEY &&
    !import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL) {
  const app = initializeApp({
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  });
  onBackgroundMessage(getMessaging(app), async payload => {
    try {
      const event = parsePushEvent(payload.data);
      if (!event || !matchesInstallation(event, await readPushInstallation())) return;
      // Never display order/customer/chat/invoice identifiers or message text.
      await sw.registration.showNotification("Nalaro Store · " + pushTitle(event.route, event.title), {
        body: "Ada pembaruan di akunmu. Buka Nalaro Store untuk melihatnya.",
        icon: "/android-chrome-192x192.png",
        badge: "/favicon-96x96.png",
        tag: "nalaro:" + event.eventId,
        data: event,
      });
    } catch { /* Do not expose messages after logout or unavailable local state. */ }
  });
}

/** Only opaque identifiers and allowlisted routes are accepted from FCM.
 * Never navigate to a payload-supplied link or expose notification data as HTML. */
export const pushMarker = "nalaro-web-push-enabled";
export const pushStateEvent = "nalaro-web-push-state";
export const pushInvalidateEvent = "nalaro-web-push-invalidate";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const validPushResourceId = (id: unknown): id is string => typeof id === "string" && uuid.test(id);
const opaque = /^[a-z0-9:_-]{1,180}$/i;
export const pushRoutes = ["orders", "chat", "inventory", "billing", "notifications"] as const;
export type PushRoute = (typeof pushRoutes)[number];
export type PushEvent = {
  installationId: string;
  eventId: string;
  audience: "seller" | "buyer";
  storeId: string;
  resourceId: string;
  route: PushRoute;
  title: string;
};
export type PushInstallation = {
  uid: string;
  installationId: string;
  enabled: boolean;
  lastSync: number;
};

export function validVapidKey(key: unknown): key is string {
  // P-256 uncompressed public key = 65 bytes = 87 base64url characters.
  return typeof key === "string" && /^[A-Za-z0-9_-]{87}$/.test(key);
}
export function parsePushEvent(data: unknown): PushEvent | null {
  if (!data || typeof data !== "object") return null;
  const p = data as Record<string, unknown>;
  if (typeof p.installationId !== "string" || !uuid.test(p.installationId) ||
      typeof p.eventId !== "string" || !opaque.test(p.eventId) ||
      (p.audience !== "seller" && p.audience !== "buyer") ||
      typeof p.storeId !== "string" || !uuid.test(p.storeId) ||
      typeof p.route !== "string" || !(pushRoutes as readonly string[]).includes(p.route) ||
      (p.audience === "buyer" && !["orders", "chat", "notifications"].includes(p.route)))
    return null;
  const resourceId = typeof p.resourceId === "string" && opaque.test(p.resourceId) ? p.resourceId : "";
  return { installationId: p.installationId, eventId: p.eventId, audience: p.audience,
    storeId: p.storeId, resourceId, route: p.route as PushRoute,
    title: pushTitle(p.route as PushRoute, p.title) };
}
export function matchesInstallation(event: PushEvent, install: PushInstallation | null): boolean {
  return install?.enabled === true && event.installationId === install.installationId;
}
export function pushTitle(route: PushRoute, supplied?: unknown): string {
  // Backend uses a small set of generic event labels. Reject everything else
  // (names, IDs, chat text, payment amounts, or arbitrary remote strings).
  const labels: Record<PushRoute, string[]> = {
    orders: ["Pesanan baru", "Status pesanan diperbarui", "Pembayaran diverifikasi", "Pembayaran belum terverifikasi"],
    chat: ["Pesan pelanggan", "Pesan dari toko"],
    inventory: ["Stok menipis"],
    billing: ["Tagihan baru", "Tagihan lunas", "Tagihan jatuh tempo"],
    notifications: [],
  };
  return typeof supplied === "string" && labels[route].includes(supplied) ? supplied :
    ({ orders:"Pembaruan pesanan", chat:"Pesan baru", inventory:"Stok menipis",
      billing:"Pembaruan tagihan", notifications:"Pembaruan akun" })[route];
}
export function pushDestination(event: PushEvent): string {
  if (event.audience === "buyer") return "/account?tab=" + (event.route === "chat" ? "chat" : event.route === "notifications" ? "notifications" : "orders") +
    (event.route === "orders" && validPushResourceId(event.resourceId) ? "&order=" + encodeURIComponent(event.resourceId) : "");
  return "/app/" + event.route + "?store=" + encodeURIComponent(event.storeId) +
    (event.route === "orders" && uuid.test(event.resourceId) ? "&order=" + encodeURIComponent(event.resourceId) : "");
}
export function pushInvalidates(path: string | null, event: PushEvent): boolean {
  if (!path) return false;
  const route = path.split("?")[0];
  if (event.audience === "buyer") {
    if (route === "/api/push/inbox") return true;
    if (event.route === "chat")
      return route === "/api/customer/conversations" ||
        (!!event.resourceId && route === "/api/public/chat/" + event.resourceId);
    return event.route === "orders" && (route === "/api/customer/orders" || route.startsWith("/api/customer/orders/"));
  }
  const prefix = "/api/merchant/stores/" + event.storeId + "/";
  if (!route.startsWith(prefix)) return false;
  const section = route.slice(prefix.length).split("/")[0];
  if (["notifications", "overview"].includes(section)) return true;
  const sections: Record<PushRoute, string[]> = {
    orders: ["orders", "inventory", "products"],
    chat: ["conversations"],
    inventory: ["inventory", "products"],
    billing: ["billing"],
    notifications: [],
  };
  return sections[event.route].includes(section);
}

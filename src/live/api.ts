import type { VariantGroup } from "../../shared/variants";
import { useEffect, useMemo, useState } from "react";
import { pushInvalidates, pushInvalidateEvent, parsePushEvent } from "../lib/push-contract";
export class APIError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  extraHeaders: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T> {
  const needsAuth =
    /^\/api\/(merchant|admin|auth|customer|push)\//.test(path) ||
    /\/(checkout|conversations)(?:$|\?)/.test(path) ||
    path.startsWith("/api/public/chat/");
  const firebase = needsAuth ? await import("../lib/firebase") : null;
  if (firebase) await firebase.authReady;
  const identity = firebase?.auth?.currentUser?.uid;
  // Bound read latency so a slow connection never leaves dashboards loading forever.
  // Do not automatically retry mutations: a disconnected response can hide success.
  const read =
    method.toUpperCase() === "GET" || method.toUpperCase() === "HEAD";
  const headers = {
    ...(data ? { "content-type": "application/json" } : {}),
    ...(firebase ? await firebase.authorizationHeaders() : {}),
    ...adminContextHeaders(path),
    ...extraHeaders,
  };
  if (firebase && identity !== firebase.auth?.currentUser?.uid)
    throw new APIError("Akun berubah. Muat ulang data untuk akun aktif.", 401);
  const deadline = new AbortController();
  const cancel = () => deadline.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  // Reads can be safely refreshed. Writes have more time for image-heavy or slow operations.
  const timer = setTimeout(() => deadline.abort(), read ? 15000 : 60000);
  let response: Response;
  let result: T & { error?: string };
  try {
    response = await fetch(path, {
      method,
      signal: deadline.signal,
      credentials: "same-origin",
      headers,
      body: data ? JSON.stringify(data) : undefined,
    });
    try {
      result = await response.json();
    } catch (e) {
      if (deadline.signal.aborted) throw e;
      throw new APIError(
        read
          ? "Layanan belum tersedia. Coba muat ulang."
          : "Respons tidak dapat dibaca. Periksa status data sebelum mencoba lagi.",
        read ? response.status || 503 : 0,
      );
    }
  } catch (e) {
    if (signal?.aborted || e instanceof APIError) throw e;
    throw new APIError(
      read
        ? deadline.signal.aborted
          ? "Koneksi terlalu lambat. Coba muat ulang."
          : "Koneksi terputus. Periksa internet dan coba lagi."
        : "Koneksi terputus. Periksa apakah perubahan sudah tersimpan sebelum mencoba lagi.",
      deadline.signal.aborted ? 408 : 0,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
  if (firebase && identity !== firebase.auth?.currentUser?.uid)
    throw new APIError("Akun berubah. Muat ulang data untuk akun aktif.", 401);
  if (!response.ok)
    throw new APIError(
      result.error || "Layanan belum tersedia.",
      response.status,
    );
  return result;
}
export function adminContextHeaders(path: string): Record<string, string> {
  const sid = new URLSearchParams(window.location.search).get("adminStore");
  return sid && path.startsWith(`/api/merchant/stores/${sid}/`)
    ? { "x-nalaro-admin-store": sid }
    : {};
}
export function useData<T>(path: string | null, revision = 0) {
  // Request identity changes immediately during render. An error from a previous
  // filter, tab, tenant, or retry must not briefly appear on a new request.
  const resource = useMemo(() => ({ path }), [path]);
  const [pushRevision, setPushRevision] = useState(0);
  useEffect(() => {
    if (!path) return;
    const listener = (message: Event) => {
      const detail = parsePushEvent((message as CustomEvent).detail);
      if (detail && pushInvalidates(path, detail)) setPushRevision(v => v + 1);
    };
    window.addEventListener(pushInvalidateEvent, listener);
    return () => window.removeEventListener(pushInvalidateEvent, listener);
  }, [path]);
  const request = useMemo(() => ({ resource, revision, pushRevision }), [resource, revision, pushRevision]);
  const [loaded, setLoaded] = useState<{
    resource: typeof resource;
    value: T;
  } | null>(null);
  const [settled, setSettled] = useState<{
    request: typeof request;
    error: string;
  } | null>(null);
  useEffect(() => {
    const requestedPath = request.resource.path;
    if (!requestedPath) return;
    let current = true;
    const controller = new AbortController();
    api<T>(requestedPath, "GET", undefined, {}, controller.signal)
      .then((v) => {
        if (current) {
          setLoaded({ resource: request.resource, value: v });
          setSettled({ request, error: "" });
        }
      })
      .catch((e) => {
        if (current)
          setSettled({
            request,
            error: e instanceof Error ? e.message : "Data belum dapat dimuat.",
          });
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [request]);
  const ready = settled?.request === request;
  return {
    value: loaded?.resource === resource ? loaded.value : null,
    error: ready ? settled.error : "",
    loading: !!path && !ready,
  };
}
export const rupiah = (v: number | string) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(v));
export type User = {
  id: string;
  email: string;
  verified: boolean;
  admin: boolean;
};
export type Store = {
  theme_key?: string;
  pilot_until?: string | null;
  umkm_activated_at?: string | null;
  owner_email?: string;
  plan_name?: string;
  id: string;
  slug: string;
  name: string;
  status: string;
  description: string;
  role: string;
};
export type Variant = {
  option_ids?: string[] | null;
  id?: string;
  sku: string;
  option_label: string;
  price_override_idr: number | null;
  stock_qty: number;
  reserved_qty?: number;
  available_stock?: number;
  status: "active" | "inactive";
  image_url?: string | null;
};
export type Product = {
  variant_groups?: VariantGroup[] | null;
  available_stock?: number;
  min_price?: number;
  max_price?: number;
  variant_count?: number;
  id: string;
  slug: string;
  name: string;
  description: string;
  price_idr: number;
  category: string;
  category_icon?: string | null;
  primary_image_url: string | null;
  gallery?: { url: string; alt: string }[];
  status: "active" | "draft" | "archived";
  variants: Variant[];
};
export function catalogPrice(product: Product) {
  if (product.min_price !== undefined) return Number(product.min_price);
  const prices = (product.variants ?? [])
    .filter((v) => v.status === "active")
    .map((v) => Number(v.price_override_idr ?? product.price_idr));
  return prices.length ? Math.min(...prices) : Number(product.price_idr);
}
export type Banner = {
  label: string;
  title: string;
  image: string;
  category: string;
};
export type Settings = {
  theme_key?: string;
  theme_options?: Partial<import("../../shared/store-themes").ThemeOptions>;
  banners?: Banner[];
  contact_phone: string;
  pickup_address: string;
  shipping_fee_idr: number;
  pickup_enabled: boolean;
  delivery_enabled: boolean;
  bank_details: string;
  qris_media_key: string | null;
  policies: string;
  accent: string;
  hero_title: string;
  hero_image_url: string | null;
  logo_url: string | null;
  opening_hours: string;
  low_stock_threshold: number;
};
export type Order = {
  id: string;
  order_number: string;
  customer_name: string;
  contact_email: string;
  contact_phone: string;
  total_idr: number;
  subtotal_idr: number;
  shipping_idr: number;
  order_status: string;
  payment_status: string;
  fulfillment_status: string;
  shipping_method: string;
  created_at: string;
  updated_at: string;
  reservation_expires_at: string;
  address_json: { address: string };
  shipment_reference: string;
};
export type Item = {
  id?: string;
  name_snapshot: string;
  variant_snapshot: string;
  quantity: number;
  unit_price_idr: number;
  line_total_idr: number;
};
export type Plan = {
  id: string;
  code: string;
  name: string;
  description: string;
  status: string;
  is_public: boolean;
  sort_order: number;
  prices: {
    id?: string;
    billing_interval: "monthly" | "yearly";
    amount_idr: number;
  }[];
  entitlements: {
    feature_code: string;
    allowed: boolean;
    limit_value: number | null;
  }[];
};
export type Invoice = {
  id: string;
  invoice_number: string;
  amount_idr: number;
  status: string;
  period_start: string;
  period_end: string;
  store_id?: string;
};
export const label = (status: string) =>
  (
    ({
      products: "Jumlah produk",
      orders: "Pesanan",
      media_bytes: "Unggahan gambar (byte)",
      verified: "Terverifikasi",
      sent: "Terkirim",
      "admin.store.view": "Toko diakses admin",
      "admin.store.status": "Status toko diubah admin",
      "admin.store.delete": "Toko dihapus admin",
      "admin.subscription.assign": "Paket ditetapkan admin",
      "product.create": "Produk ditambahkan",
      "product.update": "Produk diperbarui",
      "product.archive": "Produk diarsipkan",
      "media.upload": "Foto diunggah",
      "data.export": "Data diekspor",
      "domain.verify": "Domain diverifikasi",
      "custom.update": "Pengajuan diperbarui",
      "email.retry": "Pengiriman email diulang",
      "billing.policy.update": "Aturan pembayaran diperbarui",
      void: "Dibatalkan",
      "store.create": "Toko dibuat",
      "store.publish": "Toko diterbitkan",
      "store.pause": "Toko dijeda",
      "settings.update": "Pengaturan diperbarui",
      "plan.save": "Paket disimpan",
      "pilot.update": "Akses pilot diperbarui",
      "subscription.request": "Paket diajukan",
      "subscription.payment.verify": "Pembayaran langganan diverifikasi",
      draft: "Draft",
      published: "Terbit",
      paused: "Dijeda",
      suspended: "Ditangguhkan",
      active: "Aktif",
      archived: "Diarsipkan",
      pending: "Menunggu konfirmasi",
      confirmed: "Dikonfirmasi",
      processing: "Diproses",
      completed: "Selesai",
      canceled: "Dibatalkan",
      expired: "Kedaluwarsa",
      unpaid: "Belum dibayar",
      paid: "Dibayar",
      failed: "Belum berhasil",
      refunded: "Dikembalikan",
      unfulfilled: "Belum diproses",
      packing: "Dikemas",
      shipped: "Dikirim",
      delivered: "Terkirim",
      pickup_ready: "Siap diambil",
      picked_up: "Sudah diambil",
      trial: "Masa coba",
      grace: "Masa tenggang",
      past_due: "Jatuh tempo",
      overdue: "Jatuh tempo",
      monthly: "Bulanan",
      yearly: "Tahunan",
      new: "Baru",
      reviewing: "Ditinjau",
      quoted: "Diajukan penawaran",
      accepted: "Disepakati",
      declined: "Ditolak",
      closed: "Ditutup",
      not_started: "Belum dimulai",
      in_progress: "Dikerjakan",
      review: "Peninjauan",
      initial: "Stok awal",
      adjustment: "Penyesuaian",
      reserve: "Reservasi",
      release: "Reservasi dilepas",
      fulfill: "Penjualan",
      return: "Pengembalian",
      "order.create": "Pesanan diterima",
      "payment.verify": "Pembayaran terverifikasi",
      "payment.reject": "Pembayaran perlu diperiksa",
      "order.cancel": "Pesanan dibatalkan",
      "order.expire": "Batas pembayaran berakhir",
      "fulfillment.packing": "Pesanan dikemas",
      "fulfillment.shipped": "Pesanan dikirim",
      "fulfillment.delivered": "Pesanan diterima pembeli",
      "fulfillment.pickup_ready": "Pesanan siap diambil",
      "fulfillment.picked_up": "Pesanan sudah diambil",
    }) as Record<string, string>
  )[status] || "Status diperbarui";

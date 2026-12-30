import { useMemo, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "./navigation";
import { CheckoutAccount, useBuyerSession } from "../BuyerAccount";
import { APIError, api, rupiah, type Settings } from "../api";
import { type CheckoutItem } from "./Cart";
import { available } from "./model";
import { EmptyState } from "./Commerce";
import { isCheckoutPhone } from "../../../shared/checkout-contact";

// Keep a snapshot only in memory. Do not save buyer contact details to storage.
// Retrying the identical request with its original key prevents duplicate orders
// when the response was lost after the server committed the first request.
type CheckoutPayload = {
  idempotency_key: string;
  items: { variant_id: string; quantity: number; expected_unit_price: number }[];
  expected_total: number;
  customer_name: FormDataEntryValue | null;
  contact_email: FormDataEntryValue;
  contact_phone: string;
  address: FormDataEntryValue;
  shipping_method: string;
};
type CheckoutAttempt = {
  storageKey: string;
  payload: CheckoutPayload;
  items: CheckoutItem[];
  shipping: number;
  subtotal: number;
};

export function StoreCheckout({
  endpoint,
  base,
  items,
  settings: s,
  enabled,
  invalid,
  onComplete,
  refresh,
  stockLoading = false,
  stockError = "",
  onSignIn,
  platform,
  demo = false,
  direct = false,
  onDemoComplete,
}: {
  endpoint: string;
  base: string;
  items: CheckoutItem[];
  settings: Settings;
  enabled: boolean;
  invalid: boolean;
  onComplete: (token: string) => void;
  refresh: () => void;
  stockLoading?: boolean;
  stockError?: string;
  onSignIn?: () => void;
  platform: boolean;
  demo?: boolean;
  direct?: boolean;
  onDemoComplete?: (method: string) => void;
}) {
  const [method, setMethod] = useState(
      s.pickup_enabled ? "pickup" : "local_flat",
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [pending, setPending] = useState<CheckoutAttempt | null>(null);
  const sending = useRef(false);
  const locked = busy || !!pending;
  const methodAllowed = method === "pickup" ? s.pickup_enabled : s.delivery_enabled;
  const stockChanged = items.some((item) => item.quantity > available(item.variant));
  const canSubmit = enabled && !invalid && items.length > 0 && !stockChanged && methodAllowed && !stockLoading && !stockError;
  useEffect(() => {
    if (!methodAllowed && !locked) {
      if (s.pickup_enabled) setMethod("pickup");
      else if (s.delivery_enabled) setMethod("local_flat");
    }
  }, [methodAllowed, s.pickup_enabled, s.delivery_enabled, locked]);
  const subtotal = items.reduce((a, i) => a + i.price * i.quantity, 0),
    shipping = method === "pickup" ? 0 : Number(s.shipping_fee_idr),
    total = subtotal + shipping;
  const session = useBuyerSession();
  const buyer = demo ? null : session;
  const storageKey =
    "checkout-v1:" + endpoint + ":" + (buyer?.uid || "guest") +
    (direct ? ":direct:" + (items[0]?.variant_id || "invalid") + ":" + (items[0]?.quantity || 0) : "");
  const returnPath =
    direct ? base + (items[0] ? "/product/" + items[0].product.slug : "/catalog") : base + "/cart";
  const [contact, setContact] = useState({
    name: "",
    phone: "",
    email: buyer?.email || "",
    address: "",
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({}),
    [activeStep, setActiveStep] = useState(0);
  useEffect(() => {
    if (!locked && buyer?.email)
      setContact((c) => (c.email ? c : { ...c, email: buyer.email || "" }));
  }, [buyer?.email, locked]);
  useEffect(() => {
    if (!locked) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);
  const idempotency = useMemo(() => {
    let key: string | null = null;
    try {
      key = sessionStorage.getItem(storageKey);
    } catch {
      /* memory-only checkout */
    }
    if (!key || !/^[a-f0-9-]{36}$/.test(key)) key = crypto.randomUUID();
    try {
      sessionStorage.setItem(storageKey, key);
    } catch {
      /* same key persists in this form */
    }
    return key;
  }, [storageKey]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || pending || !canSubmit) return;
    const form = e.currentTarget;
    const errors: Record<string, string> = {};
    const messages: Record<string, string> = {
      name: "Isi nama lengkap, minimal 2 karakter.",
      phone: "Isi nomor WhatsApp yang benar (8–15 digit).",
      email: "Periksa alamat email yang kamu masukkan.",
      address: "Isi alamat lengkap, minimal 12 karakter.",
    };
    let first:
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | undefined;
    for (const element of Array.from(form.elements)) {
      if (
        (element instanceof HTMLInputElement ||
          element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement) &&
        !element.validity.valid
      ) {
        errors[element.name] = messages[element.name] || "Periksa isian ini.";
        first ||= element;
      }
    }
    if (contact.name.trim().length < 2) errors.name = messages.name;
    if (!isCheckoutPhone(contact.phone)) errors.phone = messages.phone;
    if (method === "local_flat" && contact.address.trim().length < 12)
      errors.address = messages.address;
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      (first || form.querySelector<HTMLElement>(`[name="${Object.keys(errors)[0]}"]`))?.focus();
      return;
    }
    if (demo) {
      onDemoComplete?.(method);
      return;
    }
    const f = new FormData(e.currentTarget);
    const attempt: CheckoutAttempt = {
      storageKey,
      items,
      shipping,
      subtotal,
      payload: {
        idempotency_key: idempotency,
        items: items.map((i) => ({
          variant_id: i.variant_id,
          quantity: i.quantity,
          expected_unit_price: i.price,
        })),
        expected_total: total,
        customer_name: f.get("name"),
        contact_email: f.get("email") || "",
        contact_phone: contact.phone.trim(),
        address: f.get("address") || "",
        shipping_method: method,
      },
    };
    await send(attempt);
  }

  async function send(attempt: CheckoutAttempt) {
    if (sending.current || attempt.storageKey !== storageKey) return;
    const retrying = !!pending;
    sending.current = true;
    setBusy(true);
    setError("");
    setPending(attempt);
    // A timed-out POST is not a definite rejection; replay the exact snapshot.
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 25000);
    try {
      const r = await api<{ tracking_token: string }>(
        endpoint + "/checkout",
        "POST",
        attempt.payload,
        {},
        controller.signal,
      );
      if (!/^[a-f0-9]{64}$/.test(r.tracking_token))
        throw new Error("Tautan pelacakan belum diterima.");
      try {
        sessionStorage.removeItem(attempt.storageKey);
      } catch {
        /* order is already durable */
      }
      setPending(null);
      onComplete(r.tracking_token);
    } catch (e) {
      const referenceConflict = e instanceof APIError && e.status === 409 &&
        e.message.includes("Referensi permintaan sudah dipakai");
      const knownRejection = e instanceof APIError &&
        [400, 401, 403, 404, 409, 422].includes(e.status) &&
        (!retrying || [400, 409, 422].includes(e.status)) &&
        !referenceConflict && !e.message.includes("Akun berubah.") &&
        !e.message.startsWith("API belum tersedia.");
      if (knownRejection) {
        setPending(null);
        setError(e.message);
      } else {
        setPending(attempt);
        setError(referenceConflict
          ? "Referensi ini sudah digunakan. Hubungi toko untuk memastikan pesanan sebelum membuat pesanan lain."
          : "Hasil pemesanan belum dapat dipastikan. Jangan buat pesanan baru; periksa hasil dengan permintaan yang sama.");
      }
    } finally {
      window.clearTimeout(timer);
      sending.current = false;
      setBusy(false);
    }
  }
  const displayItems = pending?.items || items;
  const displaySubtotal = pending?.subtotal ?? subtotal;
  const displayShipping = pending?.shipping ?? shipping;
  const displayTotal = pending?.payload.expected_total ?? total;
  const retryAllowed = !!pending && pending.storageKey === storageKey;
  if (!items.length && !pending)
    return (
      <section className="store-shell checkout-page">
        <EmptyState title={direct ? "Produk belum tersedia." : "Keranjangmu masih kosong."} base={base}>
          <p>{direct ? "Pilihan produk ini tidak tersedia. Pilih kembali produk dari katalog." : invalid ? "Produk sebelumnya sudah tidak tersedia. Perbarui keranjang terlebih dahulu." : "Pilih produk sebelum membuat pesanan."}</p>
          {invalid && !direct && <Link to={base + "/cart"}>Perbarui keranjang</Link>}
        </EmptyState>
      </section>
    );
  return (
    <div className="store-shell checkout-page">
      <Link to={returnPath} className="back-link">
        ← {direct ? "Kembali ke produk" : "Kembali ke keranjang"}
      </Link>
      <h1>{demo ? "Pemesanan demo" : "Selesaikan pemesanan."}</h1>
      <p>
        {demo
          ? "Gunakan data contoh. Pesanan dan pembayaran tidak diproses, dan data kontak tidak dikirim atau disimpan."
          : "Bayar melalui rekening atau QRIS toko setelah pesanan diterima."}
      </p>
      <nav className="sf-checkout-progress" aria-label="Bagian checkout">
        {[
          ["contact", "Kontak"],
          ["shipping", "Pengiriman"],
          ["payment", "Pembayaran"],
        ].map(([id, name], index) => (
          <a
            key={id}
            href={`#checkout-${id}`}
            aria-current={activeStep === index ? "step" : undefined}
            onClick={() => setActiveStep(index)}
          >
            <span>{index + 1}</span>
            {name}
          </a>
        ))}
      </nav>
      {demo ? (
        <div className="notice checkout-account">
          <div>
            <strong>Belanja sebagai tamu</strong>
            <p>
              Kamu bisa mencoba checkout tanpa akun. Seluruh harga dan ongkir di
              sini adalah contoh.
            </p>
          </div>
        </div>
      ) : (
        <div inert={locked}>
        <CheckoutAccount
          onSignIn={onSignIn}
          platform={platform}
          onAddress={(a) =>
            { if (!locked) setContact({
              name: a.recipient_name,
              phone: a.contact_phone,
              email: buyer?.email || "",
              address: a.address,
            }); }
          }
        />
        </div>
      )}
      {!enabled && !locked && (
        <p className="notice">
          Pemesanan belum dibuka. Hubungi toko untuk informasi.
        </p>
      )}
      {!locked && (invalid || stockChanged) && (
        <div className="live-error" role="alert">
          <p>{direct ? "Stok produk berubah. Pilih kembali jumlah yang tersedia." : "Stok atau ketersediaan produk berubah. Perbarui keranjang terlebih dahulu."}</p>
          <Link to={returnPath}>{direct ? "Tinjau produk" : "Tinjau keranjang"}</Link>
        </div>
      )}
      {!locked && !s.pickup_enabled && !s.delivery_enabled && (
        <p className="live-error" role="alert">Metode pengiriman belum tersedia. Hubungi toko untuk informasi.</p>
      )}
      {!locked && stockError && (
        <div className="sf-stock-notice" role="alert">
          <p>Harga dan stok belum dapat diperbarui. Isianmu tetap ada.</p>
          <button type="button" onClick={refresh}>Coba lagi</button>
        </div>
      )}
      {!locked && stockLoading && <p className="sf-muted" role="status">Memeriksa harga dan stok terbaru…</p>}
      <form
        className="checkout-layout live-form"
        noValidate
        onSubmit={submit}
        onFocusCapture={(e) => {
          const step = (e.target as HTMLElement).closest<HTMLElement>(
            "[data-step]",
          )?.dataset.step;
          if (step) setActiveStep(Number(step));
        }}
        onChange={(e) => {
          const name = (e.target as unknown as HTMLInputElement).name;
          if (fieldErrors[name])
            setFieldErrors((previous) => {
              const next = { ...previous };
              delete next[name];
              return next;
            });
        }}
      >
        <div className="checkout-fields">
          <fieldset disabled={locked} id="checkout-contact" data-step="0">
            <legend>01 · Kontak pembeli</legend>
            <label>
              <span id="checkout-name-label">Nama lengkap</span>
              <input
                required
                name="name"
                aria-labelledby="checkout-name-label"
                aria-invalid={!!fieldErrors.name}
                aria-describedby={
                  fieldErrors.name ? "checkout-name-error" : undefined
                }
                value={contact.name}
                onChange={(e) =>
                  setContact((c) => ({ ...c, name: e.target.value }))
                }
                minLength={2}
                maxLength={120}
                autoComplete="name"
              />
              {fieldErrors.name && (
                <small
                  id="checkout-name-error"
                  className="sf-field-error"
                  role="alert"
                >
                  {fieldErrors.name}
                </small>
              )}
            </label>
            <label>
              <span id="checkout-phone-label">Nomor WhatsApp</span>
              <input
                required
                name="phone"
                aria-labelledby="checkout-phone-label"
                aria-invalid={!!fieldErrors.phone}
                aria-describedby={
                  fieldErrors.phone ? "checkout-phone-error" : undefined
                }
                value={contact.phone}
                onChange={(e) =>
                  setContact((c) => ({ ...c, phone: e.target.value }))
                }
                type="tel"
                maxLength={25}
                inputMode="tel"
                autoComplete="tel"
              />
              {fieldErrors.phone && (
                <small
                  id="checkout-phone-error"
                  className="sf-field-error"
                  role="alert"
                >
                  {fieldErrors.phone}
                </small>
              )}
            </label>
            <label>
              <span id="checkout-email-label">Email (opsional)</span>
              <input
                name="email"
                aria-labelledby="checkout-email-label"
                aria-invalid={!!fieldErrors.email}
                aria-describedby={
                  fieldErrors.email ? "checkout-email-error" : undefined
                }
                type="email"
                autoComplete="email"
                value={contact.email}
                onChange={(e) =>
                  setContact((c) => ({ ...c, email: e.target.value }))
                }
              />
              {fieldErrors.email && (
                <small
                  id="checkout-email-error"
                  className="sf-field-error"
                  role="alert"
                >
                  {fieldErrors.email}
                </small>
              )}
              <small>
                Email dicantumkan pada pesanan. Status tersedia melalui tautan
                pelacakan.
              </small>
            </label>
          </fieldset>
          <fieldset disabled={locked} id="checkout-shipping" data-step="1">
            <legend>02 · Pengiriman</legend>
            <label>
              Metode menerima barang
              <select
                name="shipping_method"
                disabled={!s.pickup_enabled && !s.delivery_enabled}
                value={methodAllowed ? method : ""}
                onChange={(e) => setMethod(e.target.value)}
              >
                {!methodAllowed && <option value="">Belum tersedia</option>}
                {s.pickup_enabled && (
                  <option value="pickup">Ambil di toko</option>
                )}
                {s.delivery_enabled && (
                  <option value="local_flat">Kurir toko</option>
                )}
              </select>
            </label>
            {!methodAllowed ? null : method === "pickup" ? (
              <p>{s.pickup_address}</p>
            ) : (
              <label>
                <span id="checkout-address-label">Alamat lengkap</span>
                <textarea
                  required
                  name="address"
                  aria-labelledby="checkout-address-label"
                  aria-invalid={!!fieldErrors.address}
                  aria-describedby={
                    fieldErrors.address ? "checkout-address-error" : undefined
                  }
                  value={contact.address}
                  onChange={(e) =>
                    setContact((c) => ({ ...c, address: e.target.value }))
                  }
                  minLength={12}
                  maxLength={2000}
                  autoComplete="street-address"
                  rows={4}
                />
                {fieldErrors.address && (
                  <small
                    id="checkout-address-error"
                    className="sf-field-error"
                    role="alert"
                  >
                    {fieldErrors.address}
                  </small>
                )}
              </label>
            )}
          </fieldset>
          <fieldset disabled={locked} id="checkout-payment" data-step="2">
            <legend>03 · Pembayaran</legend>
            <p>
              {demo
                ? "Di toko asli, instruksi transfer atau QRIS ditampilkan setelah pesanan dibuat. Demo ini tidak meminta pembayaran."
                : "Transfer bank / QRIS manual. Status dibayar muncul setelah toko memverifikasi pembayaran."}
            </p>
          </fieldset>
          {error && (
            <div className="sf-stock-notice" role="alert">
              <p>{error}</p>
              {!pending && <button type="button" onClick={refresh}>
                Tinjau harga dan stok terbaru
              </button>}
              {pending && !retryAllowed && <p>Masuk kembali dengan akun asal untuk memeriksa permintaan.</p>}
            </div>
          )}
          {pending ? (
            <button type="button" className="pdp-add" disabled={busy || !retryAllowed}
              onClick={() => void send(pending)}>
              {busy ? "Mengirim pesanan…" : "Periksa hasil pesanan"}
            </button>
          ) : (
            <button className="pdp-add" disabled={busy || !canSubmit}>
              {busy ? "Mengirim pesanan…" :
                (demo ? "Buat contoh pesanan · " : "Buat pesanan · ") + rupiah(total)}
            </button>
          )}
          {busy && <p role="status" className="sf-muted sf-checkout-wait">Jangan tutup halaman hingga hasil diterima.</p>}
        </div>
        <aside className="checkout-summary">
          <h2>Ringkasan pesanan</h2>
          {displayItems.map((i) => (
            <div className="checkout-line" key={i.variant_id}>
              <span>
                {i.product.name}
                <small>
                  {i.variant.option_label} × {i.quantity}
                </small>
              </span>
              <strong>{rupiah(i.price * i.quantity)}</strong>
            </div>
          ))}
          <div className="checkout-line">
            <span>Subtotal</span>
            <strong>{rupiah(displaySubtotal)}</strong>
          </div>
          <div className="checkout-line">
            <span>Pengiriman</span>
            <strong>{rupiah(displayShipping)}</strong>
          </div>
          <div className="checkout-final">
            <span>Total</span>
            <strong>{rupiah(displayTotal)}</strong>
          </div>
        </aside>
      </form>
    </div>
  );
}

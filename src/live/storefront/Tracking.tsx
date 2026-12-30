import { useEffect, useState } from "react";
import { Link } from "./navigation";
import { MediaImage } from "../../components/MediaImage";
import {
  useData,
  rupiah,
  label,
  type Order,
  type Item,
  type Settings,
} from "../api";
import { orderProgress } from "./model";

export function StoreTracking({
  endpoint,
  token: raw,
  base,
}: {
  endpoint: string;
  token: string;
  base: string;
}) {
  const [rev, setRev] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyStatus("Tautan pelacakan disalin.");
    } catch {
      setCopyStatus("Salin tautan dari bilah alamat browser.");
    }
  }
  const { value, error, loading } = useData<{
    order: Order;
    items: Item[];
    payment: Pick<
      Settings,
      "bank_details" | "qris_media_key" | "pickup_address" | "contact_phone"
    >;
  }>(endpoint + "/track/" + raw, rev);
  const o = value?.order;
  const paymentPending = !!o && ["unpaid", "pending"].includes(o.payment_status) &&
    o.order_status === "pending";
  const deadlinePassed = !!o && (!Number.isFinite(new Date(o.reservation_expires_at).getTime()) ||
    new Date(o.reservation_expires_at).getTime() <= Math.max(now, Date.now()));
  const paymentAvailable = paymentPending && !deadlinePassed && !error && !loading;
  return (
    <section className="store-shell complete-page">
      <h1>
        {!o
          ? error ? "Pesanan belum tersedia." : "Memuat pesanan…"
            : o.order_status === "canceled"
              ? "Pesanan dibatalkan."
              : o.order_status === "expired" || o.payment_status === "expired"
                ? "Pesanan kedaluwarsa."
                : o.payment_status === "refunded"
                  ? "Pembayaran dikembalikan."
                  : o.payment_status === "failed"
                    ? "Pembayaran belum berhasil."
                    : o.payment_status === "paid"
                      ? "Pembayaran terverifikasi."
                      : "Pesanan diterima."}
      </h1>
      {loading && <p role="status">{o ? "Memperbarui status pesanan…" : "Memuat pesanan…"}</p>}
      {error && (
        <div className="sf-stock-notice" role="alert">
          <p>{o ? "Status terbaru belum dapat dimuat. Informasi di bawah adalah hasil terakhir." : error}</p>
          {o && <p>Perbarui status sebelum melakukan pembayaran.</p>}
        </div>
      )}
      {o && (
        <>
          <p>
            {o.order_number} · {label(o.order_status)} ·{" "}
            {label(o.payment_status)} · {label(o.fulfillment_status)}
          </p>
          <ol className="sf-order-timeline" aria-label="Progres pesanan">
            {orderProgress(o).map((step, index) => (
              <li
                key={step.name}
                className={`sf-timeline-${step.state}`}
                aria-current={step.state === "current" ? "step" : undefined}
              >
                <span className="sf-timeline-node" aria-hidden="true">
                  {step.state === "done" ? "✓" : index + 1}
                </span>
                <div>
                  <strong>{step.name}</strong>
                  {index === 0 && (
                    <time dateTime={o.created_at}>
                      {new Date(o.created_at).toLocaleString("id-ID")}
                    </time>
                  )}
                  {step.state === "current" && (
                    <small>
                      {index === 1
                        ? "Menunggu verifikasi toko"
                        : "Tahap saat ini"}
                    </small>
                  )}
                  <span className="sf-sr-only">
                    {step.state === "done"
                      ? "Tercapai"
                      : step.state === "current"
                        ? "Tahap saat ini"
                        : "Belum tercapai"}
                  </span>
                </div>
              </li>
            ))}
          </ol>
          {["canceled", "expired"].includes(o.order_status) && (
            <p className="notice">
              {o.order_status === "expired"
                ? "Batas pembayaran pesanan ini telah berakhir. Jangan transfer untuk pesanan ini; hubungi toko jika sudah membayar."
                : "Pesanan ini dibatalkan. Hubungi toko jika memerlukan bantuan pembayaran."}
            </p>
          )}
          <p className="sf-muted">
            Status terakhir diperbarui{" "}
            {new Date(o.updated_at).toLocaleString("id-ID")}.
          </p>
          <div className="complete-slip">
            {value.items.map((i, n) => (
              <div key={n}>
                <span>
                  {i.name_snapshot} · {i.variant_snapshot} × {i.quantity}
                </span>
                <strong>{rupiah(i.line_total_idr)}</strong>
              </div>
            ))}
            <div>
              <span>Pengiriman</span>
              <strong>{rupiah(o.shipping_idr)}</strong>
            </div>
            <div>
              <span>Total</span>
              <strong>{rupiah(o.total_idr)}</strong>
            </div>
          </div>
          {paymentPending && deadlinePassed && (
            <p className="notice" role="alert">
              Batas waktu pembayaran telah lewat. Jangan transfer sebelum mengonfirmasi status ke toko.
            </p>
          )}
          {paymentAvailable && (
              <>
                <h2>Selesaikan pembayaran.</h2>
                <p className="pre-line">{value.payment.bank_details}</p>
                {value.payment.qris_media_key && (
                  <MediaImage
                    className="qris-image"
                    src={endpoint + "/track/" + raw + "/qris"}
                    alt="QRIS toko"
                  />
                )}
                <p>
                  Batas pembayaran:{" "}
                  {new Date(o.reservation_expires_at).toLocaleString("id-ID")}
                </p>
                <p>
                  Hubungi toko setelah transfer: {value.payment.contact_phone}
                </p>
              </>
            )}
          {o.shipment_reference && (
            <p>Referensi kirim: {o.shipment_reference}</p>
          )}
          <div className="sf-tracking-save">
            <div>
              <strong>Simpan tautan pesanan</strong>
              <p>Tautan pelacakan berlaku 30 hari. Jangan bagikan ke pihak lain karena dapat digunakan untuk melihat pesanan ini.</p>
            </div>
            <button type="button" className="store-outline-button" onClick={() => void copyLink()}>
              Salin tautan
            </button>
            <span role="status" className="sf-muted">{copyStatus}</span>
          </div>
        </>
      )}
      <div className="live-actions">
        <button
          className="button button-dark"
          disabled={loading}
          onClick={() => { setNow(Date.now()); setRev((r) => r + 1); }}
        >
          {loading ? "Memperbarui…" : "Perbarui status"}
        </button>
        <Link to={base + "/"}>Kembali ke toko ↗</Link>
      </div>
    </section>
  );
}

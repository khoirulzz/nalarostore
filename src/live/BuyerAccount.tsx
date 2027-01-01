import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { onIdTokenChanged, type User as FirebaseUser } from "firebase/auth";
import { auth, requireFirebase, signOutWithPush } from "../lib/firebase";
import { RequireAuth } from "./Auth";
import { api, useData, rupiah, label, type Order, type Item } from "./api";
import { Conversations } from "./Engagement";
import { BrowserPushSettings } from "./PushSettings";
import { validPushResourceId } from "../lib/push-contract";

export function useBuyerSession() {
  const [user, setUser] = useState<FirebaseUser | null>(
    auth?.currentUser || null,
  );
  useEffect(() => (auth ? onIdTokenChanged(auth, setUser) : undefined), []);
  return user;
}
type Address = {
  id: string;
  label: string;
  recipient_name: string;
  contact_phone: string;
  address: string;
  is_default: boolean;
};
export function CheckoutAccount({
  onAddress,
  onSignIn,
  platform = true,
}: {
  onAddress: (address: Address) => void;
  onSignIn?: () => void;
  platform?: boolean;
}) {
  const user = useBuyerSession();
  return (
    <CheckoutIdentity
      user={user}
      onAddress={onAddress}
      onSignIn={onSignIn}
      platform={platform}
    />
  );
}
function CheckoutIdentity({
  user,
  onAddress,
  onSignIn,
  platform,
}: {
  user: ReturnType<typeof useBuyerSession>;
  onAddress: (address: Address) => void;
  onSignIn?: () => void;
  platform: boolean;
}) {
  const accountURL = window.location.pathname.startsWith("/s/")
    ? "/account"
    : new URL(
        "/account",
        import.meta.env.VITE_APP_ORIGIN || "https://nalaro.store",
      ).href;
  return (
    <section className="notice checkout-account">
      <Icon name="users" size={23} />
      <div>
        <strong>
          {platform && user?.emailVerified
            ? `Belanja sebagai ${user.email}`
            : "Belanja lebih praktis dengan akun Nalaro"}
        </strong>
        <p>
          Login opsional. Kamu tetap bisa menyelesaikan pesanan sebagai tamu.
        </p>
        {onSignIn && platform ? (
          <button
            type="button"
            data-focus-key="checkout-account"
            className="sf-text-button"
            onClick={onSignIn}
          >
            {user ? "Kelola akun" : "Masuk / daftar"}
          </button>
        ) : (
          <a href={accountURL} target="_blank" rel="noreferrer">
            Buka akun Nalaro <Icon name="arrow-up-right" size={15} />
          </a>
        )}
        {platform && user && !user.emailVerified && (
          <p>
            Verifikasi email untuk menyimpan pesanan ke akun, atau keluar agar
            dapat checkout sebagai tamu.
          </p>
        )}
        {platform && user && (
          <button
            type="button"
            onClick={() => void signOutWithPush(requireFirebase())}
          >
            Lanjut sebagai tamu
          </button>
        )}
        {platform && user?.emailVerified && (
          <CheckoutAddresses key={user.uid} onAddress={onAddress} />
        )}
      </div>
    </section>
  );
}
// Keep the checkout sign-in button mounted while Firebase updates the user;
// isolate address data by account so focus survives without stale addresses.
function CheckoutAddresses({
  onAddress,
}: {
  onAddress: (address: Address) => void;
}) {
  const addresses = useData<{ addresses: Address[] }>(
    "/api/customer/addresses",
  );
  return (
    <>
      {!!addresses.value?.addresses.length && (
        <label>
          Gunakan alamat tersimpan
          <select
            defaultValue=""
            onChange={(e) => {
              const a = addresses.value?.addresses.find(
                (a) => a.id === e.target.value,
              );
              if (a) onAddress(a);
            }}
          >
            <option value="">Pilih alamat</option>
            {addresses.value.addresses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} · {a.recipient_name}
              </option>
            ))}
          </select>
        </label>
      )}
      {addresses.error && (
        <p role="alert">
          Alamat tersimpan belum dapat dimuat. Kamu bisa mengisi alamat secara
          manual.
        </p>
      )}
    </>
  );
}
export function BuyerAccount() {
  return (
    <RequireAuth buyer>
      <Account />
    </RequireAuth>
  );
}
function Account() {
  const user = useBuyerSession();
  const [search, setSearch] = useSearchParams();
  const requestedTab = search.get("tab");
  const tab = requestedTab && ["orders", "chat", "notifications", "addresses", "profile"].includes(requestedTab)
    ? requestedTab : "orders";
  const [revision, setRevision] = useState(0),
    [signingOut, setSigningOut] = useState(false),
    [page, setPage] = useState(1),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const requestedOrder = search.get("order");
  const detail = tab === "orders" && validPushResourceId(requestedOrder) ? requestedOrder : "";
  function setDetail(id: string) {
    setSearch(validPushResourceId(id) ? {tab:"orders", order:id} : {});
  }
  const profile = useData<{
    profile: { full_name: string; contact_phone: string } | null;
  }>("/api/customer/profile", revision);
  const addresses = useData<{ addresses: Address[] }>(
    "/api/customer/addresses",
    revision,
  );
  const orders = useData<{
    orders: (Order & { store_name: string; store_slug: string })[];
    hasMore: boolean;
  }>("/api/customer/orders?page=" + page, revision);
  const order = useData<{
    order: Order & { store_name: string };
    items: Item[];
  }>(detail ? "/api/customer/orders/" + detail : null);
  function setTab(key: string) {
    setSearch(key === "orders" ? {} : { tab: key });
  }
  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    try { await signOutWithPush(requireFirebase()); }
    catch { setError("Belum dapat keluar. Coba lagi."); }
    finally { setSigningOut(false); }
  }
  async function mutate(path: string, method: string, payload?: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, method, payload);
      setRevision((r) => r + 1);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function saveProfile(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await mutate("/api/customer/profile", "PUT", Object.fromEntries(f));
  }
  async function saveAddress(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      f = new FormData(form);
    if (
      await mutate("/api/customer/addresses", "POST", {
        ...Object.fromEntries(f),
        is_default: f.has("is_default"),
      })
    )
      form.reset();
  }
  async function claim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await mutate("/api/customer/orders/claim", "POST", Object.fromEntries(f));
  }
  return (
    <div className="buyer-account workspace">
      <header className="workspace-topbar buyer-topbar">
        <Link to="/" className="buyer-back-home"><Icon name="arrow-left" size={19} /><span>Nalaro Store</span></Link>
        <strong>Akun pembeli</strong>
        <button type="button" className="buyer-signout" disabled={signingOut} onClick={() => void logout()}><Icon name="logout" size={17} /> {signingOut ? "Keluar…" : "Keluar"}</button>
      </header>
      <main className="workspace-content buyer-content">
        <div className="buyer-hero">
          <span className="buyer-avatar" aria-hidden="true">{(user?.email || "B").charAt(0).toUpperCase()}</span>
          <div><small>AKUN NALARO</small><h1>Aktivitas belanjamu</h1><p>{user?.email}</p></div>
        </div>
        <nav className="buyer-tabs buyer-primary-tabs" aria-label="Menu akun">
          {([
            ["orders", "Pesanan", "bag"],
            ["chat", "Chat", "mail"],
            ["notifications", "Notifikasi", "bell"],
            ["addresses", "Alamat", "map-pin"],
            ["profile", "Profil", "users"],
          ] as const).map(([key, name, icon]) => (
            <button type="button" key={key} aria-current={tab === key ? "page" : undefined}
              className={(tab === key ? "active " : "") + (key === "notifications" ? "buyer-notifications-tab" : "")} onClick={() => setTab(key)}>
              <Icon name={icon} size={19} /><span>{name}</span>
            </button>
          ))}
        </nav>
        {error && (
          <p role="alert" className="live-error">
            {error}
          </p>
        )}
        {tab === "chat" ? (
          <Conversations />
        ) : tab === "notifications" ? (
          <BuyerNotificationInbox />
        ) : tab === "orders" ? (
          <>
            <h2>Riwayat lintas toko</h2>
            {orders.error && <p role="alert">{orders.error}</p>}
            {orders.value?.orders.map((o) => (
              <article className="work-section buyer-order-card" key={o.id}>
                <header><span className="buyer-order-store"><Icon name="box" size={17} /> {o.store_name}</span>
                  <span className="buyer-order-number">{o.order_number}</span></header>
                <div className="buyer-order-summary">
                  <div><small>Total pesanan</small><strong>{rupiah(o.total_idr)}</strong></div>
                  <div className="buyer-order-status">
                    <span className={o.payment_status === "paid" ? "paid" : ""}>{label(o.payment_status)}</span>
                    <small>{label(o.fulfillment_status)}</small>
                  </div>
                </div>
                <footer>
                  <button type="button" className="buyer-primary-action" onClick={() => setDetail(o.id)}>Lihat rincian <Icon name="arrow-right" size={16} /></button>
                  <Link to={"/s/" + o.store_slug}>Kunjungi toko <Icon name="arrow-up-right" size={15} /></Link>
                </footer>
              </article>
            ))}
            {orders.value && !orders.value.orders.length && (
              <p>Belum ada pesanan yang tertaut ke akun ini.</p>
            )}
            <div className="buyer-pagination">
              <button
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Sebelumnya
              </button>
              <span>Halaman {page}</span>
              <button
                disabled={!orders.value?.hasMore}
                onClick={() => setPage((p) => p + 1)}
              >
                Berikutnya
              </button>
            </div>
            {detail && (
              <section className="work-section buyer-order-detail">
                <button type="button" onClick={() => setDetail("")}><Icon name="close" size={16} /> Tutup rincian</button>
                {order.error && <p role="alert">{order.error}</p>}
                {order.value && (
                  <>
                    <h3>
                      {order.value.order.store_name} ·{" "}
                      {order.value.order.order_number}
                    </h3>
                    {order.value.items.map((i, index) => (
                      <p key={index}>
                        {i.name_snapshot} · {i.variant_snapshot} × {i.quantity}{" "}
                        — {rupiah(i.line_total_idr)}
                      </p>
                    ))}
                    <p>
                      Ongkir {rupiah(order.value.order.shipping_idr)} · Total{" "}
                      {rupiah(order.value.order.total_idr)}
                    </p>
                    <p>
                      {label(order.value.order.order_status)} ·{" "}
                      {label(order.value.order.fulfillment_status)}
                    </p>
                    {order.value.order.shipment_reference && (
                      <p>
                        Referensi pengiriman:{" "}
                        {order.value.order.shipment_reference}
                      </p>
                    )}
                  </>
                )}
              </section>
            )}
            <form className="work-section live-form buyer-account-form" onSubmit={claim}>
              <h3>Tautkan pesanan tamu</h3>
              <p>
                Gunakan slug toko dan token dari tautan pelacakan milikmu. Token
                hanya berlaku selama masa akses pelacakan.
              </p>
              <label>
                Slug toko
                <input
                  name="store_slug"
                  required
                  maxLength={48}
                  placeholder="nalaro-batik"
                />
              </label>
              <label>
                Token pelacakan
                <input
                  name="tracking_token"
                  required
                  pattern="[a-f0-9]{64}"
                  autoComplete="off"
                />
              </label>
              <button disabled={busy}>Tautkan pesanan</button>
            </form>
          </>
        ) : tab === "addresses" ? (
          <>
            <h2>Alamat tersimpan</h2>
            {addresses.error && <p role="alert">{addresses.error}</p>}
            {addresses.value?.addresses.map((a) => (
              <article className="work-section buyer-address-card" key={a.id}>
                <h3>
                  {a.label}
                  {a.is_default ? " · Utama" : ""}
                </h3>
                <p>
                  {a.recipient_name} · {a.contact_phone}
                </p>
                <p>{a.address}</p>
                <button
                  disabled={busy}
                  onClick={() =>
                    void mutate("/api/customer/addresses/" + a.id, "DELETE")
                  }
                >
                  Hapus alamat
                </button>
                {!a.is_default && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void mutate("/api/customer/addresses/" + a.id, "PUT", {
                        ...a,
                        is_default: true,
                      })
                    }
                  >
                    Jadikan utama
                  </button>
                )}
              </article>
            ))}
            <form className="work-section live-form buyer-account-form" onSubmit={saveAddress}>
              <h3>Tambah alamat</h3>
              <label>
                Label
                <input
                  name="label"
                  required
                  maxLength={50}
                  placeholder="Rumah"
                />
              </label>
              <label>
                Nama penerima
                <input
                  name="recipient_name"
                  required
                  minLength={2}
                  maxLength={120}
                />
              </label>
              <label>
                Telepon
                <input
                  name="contact_phone"
                  required
                  type="tel"
                  pattern="[+0-9 ()-]{8,25}"
                />
              </label>
              <label>
                Alamat lengkap
                <textarea
                  name="address"
                  required
                  minLength={12}
                  maxLength={2000}
                />
              </label>
              <label>
                <input type="checkbox" name="is_default" />
                Jadikan alamat utama
              </label>
              <button disabled={busy}>Simpan alamat</button>
            </form>
          </>
        ) : (
          <>
            {profile.error && <p role="alert">{profile.error}</p>}
            {profile.value && (
              <form className="work-section live-form buyer-account-form" onSubmit={saveProfile}>
                <h2>Profil pembeli</h2>
                <label>
                  Nama lengkap
                  <input
                    name="full_name"
                    required
                    minLength={2}
                    maxLength={120}
                    defaultValue={profile.value.profile?.full_name || ""}
                  />
                </label>
                <label>
                  Telepon
                  <input
                    name="contact_phone"
                    required
                    type="tel"
                    pattern="[+0-9 ()-]{8,25}"
                    defaultValue={profile.value.profile?.contact_phone || ""}
                  />
                </label>
                <button disabled={busy}>Simpan profil</button>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
}



function BuyerNotificationInbox() {
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const data = useData<{ notifications: { key:string;title:string;body:string;route:string;resource_id?:string;created_at:string;is_read:boolean }[]; unread:number }>("/api/push/inbox", revision);
  async function markAll() {
    const keys = data.value?.notifications.filter(n => !n.is_read).map(n => n.key) || [];
    if (busy || !keys.length) return;
    setBusy(true); setError("");
    try {
      await api("/api/push/inbox/read", "POST", { keys });
      setRevision(v => v + 1);
    } catch { setError("Belum dapat menandai notifikasi. Coba lagi."); }
    finally { setBusy(false); }
  }
  return <section className="buyer-push-inbox" aria-label="Notifikasi akun pembeli">
    <BrowserPushSettings />
    <div className="seller-page-heading">
      <div><h2>Notifikasi</h2><p>{data.value?.unread ? `${data.value.unread} belum dibaca` : "Pembaruan pesanan dan percakapanmu."}</p></div>
      <div className="buyer-notification-buttons">
        <button type="button" disabled={data.loading} onClick={() => setRevision(v => v + 1)}>Perbarui</button>
        {!!data.value?.unread && <button type="button" className="button button-dark" disabled={busy} onClick={() => void markAll()}>{busy ? "Menyimpan…" : "Tandai semua dibaca"}</button>}
      </div>
    </div>
    {(error || data.error) && <p role="alert" className="live-error">{error || data.error}</p>}
    {data.loading && <p role="status">Memuat notifikasi…</p>}
    {data.value && !data.value.notifications.length && <section className="work-section seller-empty-state"><Icon name="bell" size={24} /><strong>Belum ada notifikasi</strong><p>Kabar tentang pesanan dan chat akan muncul di sini.</p></section>}
    <div className="seller-notification-list">
      {data.value?.notifications.map(n => <Link
        className={`work-section notification-row ${n.is_read ? "" : "unread"}`}
        key={n.key} to={n.route === "chat" ? "/account?tab=chat" : "/account?tab=orders" +
          (n.route === "orders" && validPushResourceId(n.resource_id) ? "&order=" + encodeURIComponent(n.resource_id) : "")}>
        <span className="seller-notification-mark" aria-hidden="true"><Icon name="bell" size={17} /></span>
        <span className="seller-notification-copy"><strong>{n.title}</strong><span>{n.body}</span><small>{new Date(n.created_at).toLocaleString("id-ID")}{n.is_read ? "" : " · Belum dibaca"}</small></span>
        <Icon name="chevron-right" size={16} />
      </Link>)}
    </div>
  </section>;
}

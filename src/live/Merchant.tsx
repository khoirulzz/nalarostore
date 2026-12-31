import { ThemePicker } from "./ThemePicker";
import { VariantBuilder, initialVariantDraft, variantSubmission } from "./VariantBuilder";
import { CategoryField, BannerEditor } from "./DisplayFields";
import { SellerImageField, StoredImageField, useSellerImageUpload, sellerImageAccept } from "./SellerImageField";
import { AdminModal } from "./AdminStore";
import { MediaImage } from "../components/MediaImage";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Icon, type IconName } from "../components/Icon";
import { RequireAuth, AccountSecurity } from "./Auth";
import { requireFirebase } from "../lib/firebase";
import { signOut } from "firebase/auth";
import { Customers, Analytics, ExportButton } from "./Operations";
import {
  ResponsibleProfile,
  Conversations,
  Notifications,
  NotificationBell,
} from "./Engagement";
import { SellerGuide } from "./SellerGuide";
import "./seller-center.css";
import {
  api,
  APIError,
  useData,
  rupiah,
  label,
  type Store,
  type Product,
  type Settings,
  type Order,
  type Item,
  type Plan,
  type Invoice,
  type User,
} from "./api";
const menus: { key: string; label: string; icon: IconName }[] = [
  { key: "", label: "Ringkasan", icon: "home" },
  { key: "orders", label: "Pesanan", icon: "orders" },
  { key: "products", label: "Produk", icon: "box" },
  { key: "inventory", label: "Stok", icon: "chart" },
  { key: "customers", label: "Pelanggan", icon: "users" },
  { key: "chat", label: "Chat pelanggan", icon: "mail" },
  { key: "notifications", label: "Notifikasi", icon: "bell" },
  { key: "responsible", label: "Penanggung jawab", icon: "shield" },
  { key: "analytics", label: "Analitik", icon: "chart" },
  { key: "design", label: "Desain toko", icon: "palette" },
  { key: "settings", label: "Pengaturan toko", icon: "settings" },
  { key: "billing", label: "Langganan", icon: "credit-card" },
  { key: "account", label: "Keamanan akun", icon: "shield" },
];
const menuGroups = [
  {name:"Utama", keys:[""]},
  {name:"Operasional", keys:["orders","products","inventory","customers","chat","notifications"]},
  {name:"Pertumbuhan", keys:["analytics"]},
  {name:"Toko", keys:["design","settings","billing"]},
  {name:"Akun", keys:["responsible","account"]},
];
function sellerPath(path: string) {
  const url = new URL(path, window.location.origin);
  const current = new URLSearchParams(window.location.search);
  for (const key of ["adminStore","store"]) {
    const value = current.get(key);
    if (value) url.searchParams.set(key,value);
  }
  return url.pathname + url.search + url.hash;
}
function useDebounced(value:string) {
  const [result,setResult] = useState(value);
  useEffect(()=>{const timer=window.setTimeout(()=>setResult(value),250);return ()=>window.clearTimeout(timer)},[value]);
  return result;
}
function PageBar({page,hasMore,loading,onChange}:{page:number;hasMore?:boolean;loading:boolean;onChange:(n:number)=>void}) {
  return <nav className="seller-pagination" aria-label="Halaman daftar">
    <button disabled={page===1||loading} onClick={()=>onChange(page-1)}><Icon name="chevron-left" size={17}/> Sebelumnya</button>
    <span>Halaman {page}</span>
    <button disabled={!hasMore||loading} onClick={()=>onChange(page+1)}>Berikutnya <Icon name="chevron-right" size={17}/></button>
  </nav>;
}
function Notice({ error, retry }: { error: string; retry?: () => void }) {
  const adminStore = new URLSearchParams(window.location.search).get(
    "adminStore",
  );
  return error ? (
    <p className="live-error" role="alert">
      {error}
      {retry && <button type="button" className="sc-retry" onClick={retry}>Coba lagi</button>}
      {/paket|[Ll]angganan|[Kk]uota/.test(error) && (
        <Link
          className="seller-upgrade-link"
          to={
            "/app/billing" +
            (adminStore ? "?adminStore=" + encodeURIComponent(adminStore) : "")
          }
        >
          Lihat paket & upgrade <Icon name="arrow-right" size={15} />
        </Link>
      )}
    </p>
  ) : null;
}
export function Merchant() {
  return (
    <RequireAuth>
      <Workspace />
    </RequireAuth>
  );
}
export function Workspace() {
  const [rev, setRev] = useState(0);
  const [guideReplay, setGuideReplay] = useState(0);
  const location = useLocation(),
    navigate = useNavigate();
  const adminStore = new URLSearchParams(location.search).get("adminStore");
  const contextQuery = sellerPath("/app").slice(4);
  const { value, error, loading } = useData<{ stores: Store[] }>(
    adminStore
      ? `/api/admin/workspace/stores/${adminStore}`
      : "/api/merchant/stores",
    rev,
  );
  const account = useData<{ user: User }>("/api/auth/me");
  const [selected, setSelected] = useState(""),
    [drawer, setDrawer] = useState(false);
  const requestedStore = new URLSearchParams(location.search).get("store");
  const chosenStore = requestedStore || selected;
  const sid = value?.stores.some((s) => s.id === chosenStore)
    ? chosenStore
    : value?.stores[0]?.id || "";
  const store = value?.stores.find((s) => s.id === sid);
  const canWrite = Boolean(store && ["owner", "manager"].includes(store.role) && (store.status !== "suspended" || adminStore));
  useEffect(() => {
    if (account.value?.user.id)
      setSelected(
        localStorage.getItem(
          "nalaro-selected-store:" + account.value.user.id,
        ) || "",
      );
  }, [account.value?.user.id]);
  useEffect(() => {
    if (
      !loading &&
      value &&
      !value.stores.length &&
      account.value?.user.admin &&
      !adminStore &&
      location.pathname !== "/app/new" && location.pathname !== "/app/account"
    )
      navigate("/admin", { replace: true });
  }, [loading, value, account.value, adminStore, navigate, location.pathname]);
  useEffect(() => {
    if (requestedStore && value?.stores.some((s) => s.id === requestedStore)) {
      setSelected(requestedStore);
      if (account.value?.user.id)
        localStorage.setItem(
          "nalaro-selected-store:" + account.value.user.id,
          requestedStore,
        );
    }
  }, [requestedStore, value, account.value?.user.id]);
  const section =
    location.pathname.slice("/app".length).split("/").filter(Boolean)[0] || "";
  useEffect(() => {
    if (!drawer) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [drawer]);
  function select(id: string) {
    setDrawer(false);
    setSelected(id);
    if (account.value?.user.id)
      localStorage.setItem(
        "nalaro-selected-store:" + account.value.user.id,
        id,
      );
    navigate("/app?store="+encodeURIComponent(id));
  }
  return (
    <div className="workspace seller-center">
      <aside className={`workspace-sidebar ${drawer ? "workspace-open" : ""}`}>
        <div className="workspace-sidebar-top">
          <div className="seller-drawer-header">
            <Link to="/" className="brand">
              <img src="/favicon-32x32.png" width={28} height={28} alt="" />
              nalaro store
            </Link>
            <button
              className="seller-drawer-close"
              type="button"
              onClick={() => setDrawer(false)}
              aria-label="Tutup menu"
            >
              <Icon name="close" size={20} />
            </button>
          </div>
          <label className="store-select">
            Toko aktif
            <select
              aria-label="Toko aktif"
              disabled={!value?.stores.length || Boolean(adminStore)}
              value={sid}
              onChange={(e) => select(e.target.value)}
            >
              {!value?.stores.length && <option value="">Belum ada toko</option>}
              {value?.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <nav aria-label="Workspace">
          {menuGroups.map(group=><div className="sc-nav-group" key={group.name}>
            <span className="sc-nav-label">{group.name}</span>
            {menus.filter(m=>group.keys.includes(m.key)).map((m) => (
            <Link
              key={m.key}
              className={section === m.key ? "active" : ""}
              aria-current={section===m.key?"page":undefined}
              onClick={() => setDrawer(false)}
              to={sellerPath("/app" + (m.key ? "/" + m.key : ""))}
            >
              <Icon name={m.icon} />
              {m.label}
            </Link>
          ))}</div>)}
          {!adminStore && <Link to="/app/new" onClick={() => setDrawer(false)}>
            <Icon name="plus" />
            Buat toko
          </Link>}
          {account.value?.user.admin && (
            <Link to="/admin" onClick={() => setDrawer(false)}>
              <Icon name="shield" />
              Admin platform
            </Link>
          )}
        </nav>
        <button
          className="logout"
          onClick={() =>
            signOut(requireFirebase()).then(() => navigate("/login"))
          }
        >
          <Icon name="logout" size={18} />
          <span>Keluar dari akun</span>
        </button>
      </aside>
      <div className="workspace-main">
        <header className="workspace-topbar">
          <button
            className="mobile-menu"
            onClick={() => setDrawer(true)}
            aria-label="Buka menu"
          >
            <Icon name="menu" />
          </button>
          <div className="workspace-store-identity">
            <span className="workspace-store-monogram" aria-hidden="true">
              {(store?.name || "N").trim().charAt(0).toUpperCase()}
            </span>
            <span className="workspace-store-copy">
              <small className="workspace-store-context">Toko aktif</small>
              <span
                className="workspace-current-store"
                title={store?.name || "Workspace"}
              >
                <strong>{store?.name || "Workspace"}</strong>
              </span>
            </span>
          </div>
          <button
            className="seller-guide-replay"
            type="button"
            aria-label="Panduan fitur"
            onClick={() => setGuideReplay((r) => r + 1)}
          >
            <Icon name="help" size={20} />
          </button>
          {sid && (
            <NotificationBell key={sid} sid={sid} contextQuery={contextQuery} />
          )}
          {store && (
            <Link
              to={"/preview/" + store.id + contextQuery}
              target="_blank"
              className="work-view-store"
            >
              Pratinjau toko <Icon name="arrow-up-right" size={16} />
            </Link>
          )}
        </header>
        <main className="workspace-content">
          {adminStore && account.value?.user.admin && store && (
            <div className="admin-workspace-banner">
              <span>
                Mode admin · {store.name} · Pemilik {store.owner_email}. Akses
                ini dicatat.
              </span>
              <Link to={`/admin?tab=overview&store=${sid}`}>
                Kembali ke detail admin <Icon name="arrow-right" size={15} />
              </Link>
            </div>
          )}
          {store?.status === "suspended" && (
            <p className="live-error" role="alert">
              Toko dinonaktifkan admin. Hubungi pengelola platform untuk
              mengaktifkannya kembali.
            </p>
          )}
          <Notice error={error} />
          {(loading && !value) || account.loading ? (
            <p aria-busy="true">Memuat toko…</p>
          ) : !value || !account.value || error || account.error ? (
            <section className="work-section sc-load-error" role="alert"><h2>Workspace belum dapat dimuat</h2><p>{error||account.error||"Coba muat ulang data toko."}</p><button className="button button-dark" onClick={()=>window.location.reload()}>Coba lagi</button></section>
          ) : section === "account" ? (
            <AccountSecurity />
          ) : adminStore && !sid ? (
            <p role="status">Toko tidak ditemukan atau akses admin tidak tersedia. <Link to="/admin">Kembali ke admin</Link></p>
          ) : section === "new" || !sid ? (
            <NewStore
              additional={Boolean(value?.stores.length)}
              onCreated={(id) => {
                setSelected(id);
                if (account.value?.user.id)
                  localStorage.setItem(
                    "nalaro-selected-store:" + account.value.user.id,
                    id,
                  );
                setRev((r) => r + 1);
                navigate("/app");
              }}
            />
          ) : (
            <div key={(account.value?.user.id || "") + ":" + sid}>
              {section === "chat" ? (
                <Conversations sid={sid} />
              ) : section === "notifications" ? (
                <Notifications sid={sid} />
              ) : section === "responsible" ? (
                <ResponsibleProfile sid={sid} />
              ) : section === "customers" ? (
                <Customers sid={sid} />
              ) : section === "analytics" ? (
                <Analytics sid={sid} />
              ) : section === "products" ? (
                <Products sid={sid} canWrite={canWrite} />
              ) : section === "orders" ? (
                <Orders sid={sid} canWrite={canWrite} />
              ) : section === "settings" || section === "design" ? (
                <StoreSettings
                  sid={sid}
                  store={store!}
                  design={section==="design"}
                  refresh={() => setRev((r) => r + 1)}
                />
              ) : section === "billing" ? (
                <Billing sid={sid} />
              ) : section === "inventory" ? (
                <Inventory sid={sid} />
              ) : (
                <Overview sid={sid} store={store!} />
              )}
            </div>
          )}
        </main>
      </div>
      <nav className="workspace-bottom-nav" aria-label="Navigasi mobile">
        {menus.slice(0, 3).map((m) => (
          <Link
            key={m.key}
            to={sellerPath("/app" + (m.key ? "/" + m.key : ""))}
            className={section === m.key ? "active" : ""}
            aria-current={section === m.key ? "page" : undefined}
          >
            <Icon name={m.icon} />
            <span>{m.label}</span>
          </Link>
        ))}
        <button
          className={
            drawer || !menus.slice(0, 3).some((m) => m.key === section)
              ? "active"
              : ""
          }
          aria-expanded={drawer}
          aria-label="Buka navigasi lainnya"
          onClick={() => setDrawer(!drawer)}
        >
          <Icon name="menu" />
          <span>Lainnya</span>
        </button>
      </nav>
      {drawer && (
        <button
          className="workspace-overlay"
          aria-label="Tutup menu"
          onClick={() => setDrawer(false)}
        />
      )}
      {store && account.value?.user.id && !adminStore && section !== "new" && (
        <SellerGuide userId={account.value.user.id} replay={guideReplay} />
      )}
    </div>
  );
}
function storeSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}
const validStoreSlug = (value: string) =>
  /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/.test(value);

function NewStore({ onCreated, additional }: { onCreated: (id: string) => void; additional: boolean }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [name, setName] = useState(""),
    [slug, setSlug] = useState(""),
    [manual, setManual] = useState(false),
    [available, setAvailable] = useState<boolean | null>(null),
    [availabilityFailed, setAvailabilityFailed] = useState(false);
  const slugValid = validStoreSlug(slug);
  useEffect(() => {
    setAvailable(null);
    setAvailabilityFailed(false);
    if (!validStoreSlug(slug)) return;
    let active = true;
    const timer = setTimeout(() => {
      void api<{ available: boolean }>(
        "/api/merchant/slug?slug=" + encodeURIComponent(slug),
      )
        .then((r) => {
          if (active) setAvailable(r.available);
        })
        .catch(() => { if (active) setAvailabilityFailed(true); });
    }, 400);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [slug]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!slugValid) {
      setError(
        "Link toko perlu 3–48 karakter, dimulai dan diakhiri huruf atau angka.",
      );
      return;
    }
    if (available === false) {
      setError("Link toko sudah digunakan. Silakan pilih yang lain.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await api<{ id: string }>(
        "/api/merchant/stores",
        "POST",
        {
          name: name.trim(),
          slug,
        },
      );
      onCreated(created.id);
    } catch (e) {
      const message = (e as Error).message || "";
      setError(
        /slug.*(pattern|invalid|string)|invalid.*slug/i.test(message)
          ? "Link toko tidak valid. Gunakan huruf kecil, angka, atau tanda hubung."
          : message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="live-editor new-store-setup">
      <div className="new-store-heading">
        <span className="new-store-eyebrow">
          LANGKAH PERTAMA · IDENTITAS TOKO
        </span>
        <h1>{additional ? "Buat toko baru" : "Buat toko pertamamu."}</h1>
        <p>
          Tentukan nama dan link toko yang mudah diingat. Setelah dibuat, kamu
          bisa melengkapi alamat fisik, produk, pembayaran, serta tampilan toko
          di pengaturan.
        </p>
      </div>
      <form onSubmit={submit} className="live-form new-store-form">
        <label>
          Nama toko
          <input
            name="name"
            required
            minLength={2}
            maxLength={120}
            placeholder="Contoh: Nalaro Batik"
            autoComplete="organization"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
              if (!manual) setSlug(storeSlug(e.target.value));
            }}
          />
          <small>Nama yang akan tampil pada halaman toko dan katalog.</small>
        </label>
        <label>
          Link toko
          <input
            name="slug"
            required
            minLength={3}
            maxLength={48}
            pattern={"[a-z0-9][a-z0-9\\-]{1,46}[a-z0-9]"}
            title="Gunakan 3–48 huruf kecil, angka, atau tanda hubung."
            inputMode="url"
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            placeholder="contoh: nalaro-batik"
            value={slug}
            onChange={(e) => {
              setManual(true);
              setError("");
              setSlug(storeSlug(e.target.value));
            }}
          />
          <small>
            Ini alamat web toko, bukan alamat lokasi toko. Spasi otomatis diubah
            menjadi tanda hubung.
          </small>
        </label>
        <div className="new-store-preview" aria-live="polite">
          <span>Link tokomu nanti</span>
          <strong>nalaro.store/s/{slug || "nama-toko"}</strong>
          {slug.length > 0 && !slugValid ? (
            <small>
              Gunakan minimal 3 karakter dan akhiri dengan huruf atau angka.
            </small>
          ) : available !== null ? (
            <small
              className={
                available ? "new-store-available" : "new-store-unavailable"
              }
            >
              {available
                ? "✓ Link tersedia"
                : "Link sudah digunakan. Coba yang lain."}
            </small>
          ) : availabilityFailed ? (
            <small>Ketersediaan link belum dapat diperiksa. Server akan memvalidasinya ketika toko dibuat.</small>
          ) : slugValid ? (
            <small>Memeriksa ketersediaan link…</small>
          ) : null}
        </div>
        <Notice error={error} />
        <button
          className="button button-dark new-store-submit"
          disabled={
            busy || !slugValid || available === false || name.trim().length < 2
          }
        >
          {busy ? "Membuat toko…" : "Buat toko"}{" "}
          <Icon name="arrow-right" size={18} />
        </button>
      </form>
    </div>
  );
}
function Overview({ sid, store }: { sid: string; store: Store }) {
  const { value, error, loading } = useData<{
    summary: { orders: number; revenue: number; pending: number; completed:number; paid:number; tofulfill:number };
    readyProduct:boolean;
    latestOrders:Order[];
    daily:{day:string;revenue:number}[];
    lowStock: { name: string; option_label: string; available_stock: number }[];
  }>(`/api/merchant/stores/${sid}/overview`);
  const configuration = useData<{ settings: Settings }>(
    store.status==="published"?null:`/api/merchant/stores/${sid}/settings`,
  );
  const access = useData<{ accessAvailable: boolean }>(
    store.status==="published"?null:`/api/merchant/stores/${sid}/billing`,
  );
  const steps = [
    {
      name: "Tambahkan produk",
      description: "Isi foto, harga, varian, dan stok.",
      to: "/app/products",
      done: Boolean(value?.readyProduct),
    },
    {
      name: "Lengkapi toko",
      description: "Kontak, pembayaran, pengiriman, dan kebijakan toko.",
      to: "/app/settings",
      done: Boolean(
        configuration.value?.settings.contact_phone &&
        (configuration.value.settings.bank_details ||
          configuration.value.settings.qris_media_key) &&
        configuration.value.settings.policies.length >= 20 &&
        (configuration.value.settings.delivery_enabled ||
          (configuration.value.settings.pickup_enabled &&
            configuration.value.settings.pickup_address)),
      ),
    },
    {
      name: "Aktifkan paket",
      description: "Pilih paket atau gunakan akses yang disetujui admin.",
      to: "/app/billing",
      done: access.value?.accessAvailable === true,
    },
    {
      name: "Terbitkan toko",
      description: "Periksa pratinjau, lalu buka toko untuk pembeli.",
      to: "/app/settings",
      done: store.status === "published",
    },
  ];
  return (
    <>
      <div className="workspace-heading">
        <div>
          <h1>Ringkasan toko</h1>
          <p>
            {store.status === "published"
              ? "Toko menerima pesanan."
              : "Toko belum menerima pesanan."}{" "}
            Data 30 hari terakhir.
          </p>
        </div>
        <Link className="button button-dark" to={sellerPath("/app/settings")}>
          Atur toko
        </Link>
      </div>
      <Notice error={error} />
      {store.status !== "published" && (
        <section className="seller-setup-panel">
          <div>
            <span className="admin-eyebrow">PERSIAPAN TOKO</span>
            <h2>Siapkan toko, lalu mulai berjualan.</h2>
            <p>
              {error || configuration.error || access.error
                ? "Sebagian status persiapan belum dapat diperiksa."
                : loading || configuration.loading || access.loading
                  ? "Memeriksa persiapan toko…"
                  : `${steps.filter((s) => s.done).length} dari 4 langkah selesai.`}
              {" "}Produk dan pengaturan dapat disiapkan sebelum membeli paket.
            </p>
          </div>
          <ol>
            {steps.map((step, i) => (
              <li key={step.name} className={step.done ? "is-complete" : ""}>
                <Link to={sellerPath(step.to)}>
                  <span className="seller-step-number">
                    {step.done ? <Icon name="check" size={16} /> : i + 1}
                  </span>
                  <span>
                    <strong>{step.name}</strong>
                    <small>{step.description}</small>
                  </span>
                  <Icon name="arrow-right" size={16} />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
      {loading ? (
        <p>Memuat ringkasan…</p>
      ) : (
        value && (
          <>
            <section
              className={
                "work-priorities " +
                (!value.summary.pending && !value.summary.tofulfill && !value.lowStock.length
                  ? "is-clear"
                  : "")
              }
            >
              <div className="work-priority-title">
                <Icon
                  name={
                    !value.summary.pending && !value.summary.tofulfill && !value.lowStock.length
                      ? "check"
                      : "alert"
                  }
                />
                <span>
                  {!value.summary.pending && !value.summary.tofulfill && !value.lowStock.length
                    ? (store.status === "published" ? "Operasional aman" : "Belum ada tindakan operasional")
                    : "Perlu perhatian"}
                </span>
              </div>
              {!value.summary.pending && !value.summary.tofulfill && !value.lowStock.length ? (
                <p className="work-priority-empty">
                  Tidak ada pesanan yang menunggu konfirmasi, pengiriman, atau stok rendah saat ini.
                </p>
              ) : (
                <div className="priority-columns">
                  <Link to={sellerPath("/app/orders?status=pending")}>
                    <strong>{value.summary.pending}</strong>
                    <span>Pesanan menunggu konfirmasi</span>
                  </Link>
                  <Link to={sellerPath("/app/orders?status=to_fulfill")}>
                    <strong>{value.summary.tofulfill??0}</strong><span>Perlu diproses</span>
                  </Link>
                  <Link to={sellerPath("/app/products?stock=low")}>
                    <strong>{value.lowStock.length}</strong>
                    <span>Varian stok rendah</span>
                  </Link>
                </div>
              )}
            </section>
            <div className="work-numbers">
              <div>
                <span>Penjualan terverifikasi</span>
                <strong>{rupiah(value.summary.revenue)}</strong>
              </div>
              <div>
                <span>Pesanan masuk</span>
                <strong>{value.summary.orders}</strong>
              </div>
              <div><span>Pesanan selesai</span><strong>{value.summary.completed??0}</strong></div>
              <div><span>Rata-rata nilai pesanan</span><strong>{rupiah(value.summary.paid?Math.round(Number(value.summary.revenue)/value.summary.paid):0)}</strong></div>
            </div>
            <div className="sc-overview-grid">
              <section className="work-section sc-trend">
                <div className="seller-panel-heading"><Icon name="chart" size={19}/><h2>Penjualan 7 hari</h2><Link to={sellerPath("/app/analytics")}>Analitik <Icon name="arrow-up-right" size={15}/></Link></div>
                <div className="sc-trend-total">{rupiah((value.daily||[]).reduce((sum,d)=>sum+Number(d.revenue),0))}<small>Penjualan produk · WIB</small></div>
                <div className="sc-chart" role="img" aria-label={(value.daily||[]).map(d=>d.day+": "+rupiah(d.revenue)).join(", ")||"Belum ada data penjualan"}>
                  {(value.daily||[]).map(d=><div key={d.day}><div className="sc-chart-track"><span title={rupiah(d.revenue)} style={{height:Math.max(2,100*Number(d.revenue)/Math.max(1,...(value.daily||[]).map(a=>Number(a.revenue))))+"%"}}/></div><small>{new Date(d.day+"T12:00:00Z").toLocaleDateString("id-ID",{weekday:"short",timeZone:"UTC"})}</small></div>)}
                </div>
              </section>
              <section className="work-section sc-recent">
                <div className="seller-panel-heading"><Icon name="orders" size={19}/><h2>Pesanan terbaru</h2><Link to={sellerPath("/app/orders")}>Semua <Icon name="arrow-up-right" size={15}/></Link></div>
                {value.latestOrders?.length?value.latestOrders.map(o=><Link className="sc-recent-row" key={o.id} to={sellerPath("/app/orders?order="+o.id)}><div><strong>{o.order_number}</strong><small>{o.customer_name}</small></div><div><strong>{rupiah(o.total_idr)}</strong><small>{label(o.order_status)}</small></div><Icon name="chevron-right" size={15}/></Link>):<p className="sc-empty-note">Belum ada pesanan.</p>}
              </section>
            </div>
            <section className="work-section seller-stock-panel">
              <div className="seller-panel-heading">
                <Icon name="box" size={19} />
                <h2>Stok perlu diperhatikan</h2>
                <Link to={sellerPath("/app/inventory")}>
                  Lihat stok <Icon name="arrow-up-right" size={15} />
                </Link>
              </div>
              {value.lowStock.length ? (
                <div className="seller-stock-items">
                  {value.lowStock.slice(0,6).map((v, i) => (
                    <div className="seller-stock-row" key={i}>
                      <span>
                        {v.name} · {v.option_label}
                      </span>
                      <strong>{v.available_stock} tersedia</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="seller-stock-okay">
                  <Icon name="check" size={18} />
                  <div>
                    <strong>Stok toko dalam kondisi aman.</strong>
                    <p>Belum ada varian yang melewati batas stok minimum.</p>
                  </div>
                </div>
              )}
            </section>
          </>
        )
      )}
    </>
  );
}
function Products({ sid, canWrite }: { sid: string; canWrite: boolean }) {
  const [rev, setRev] = useState(0),
    [editing, setEditing] = useState<Product | null | false>(false),
    [q, setQ] = useState(() => new URLSearchParams(location.search).get("q") || "");
  const [page,setPage]=useState(1),[category,setCategory]=useState(""),[status,setStatus]=useState("all"),[stock,setStock]=useState(()=>new URLSearchParams(location.search).get("stock")==="low"?"low":"all");
  const [categories,setCategories]=useState<Pick<Product,"category"|"category_icon">[]>([]);
  const [duplicate,setDuplicate]=useState(false);
  const search=useDebounced(q);
  const params=new URLSearchParams({page:String(page),q:search,category,status,stock});
  const { value, error, loading } = useData<{ products: Product[]; categories:Pick<Product,"category"|"category_icon">[];hasMore:boolean;low_stock_threshold?:number }>(
    `/api/merchant/stores/${sid}/products?${params}`,
    rev,
  );
  useEffect(()=>{if(value?.categories)setCategories(value.categories)},[value]);
  const filteredProducts = value?.products || [];
  const filtered=!!q||!!category||status!=="all"||stock!=="all";
  function reset(){setQ("");setCategory("");setStatus("all");setStock("all");setPage(1)}
  if (editing !== false && canWrite)
    return (
      <ProductEditor
        products={categories}
        sid={sid}
        product={editing}
        duplicate={duplicate}
        lowStockThreshold={value?.low_stock_threshold ?? 5}
        done={() => {
          setEditing(false);
          setDuplicate(false);
          setRev((r) => r + 1);
        }}
      />
    );
  return (
    <>
      <div className="workspace-heading">
        <div>
          <h1>Produk</h1>
          <p>Katalog dan stok varian.</p>
        </div>
        <div className="seller-heading-actions">
          <ExportButton sid={sid} resource="products" />
          {canWrite && <button
            className="button button-dark"
            disabled={loading&&!value}
            onClick={() => {setDuplicate(false);setEditing(null)}}
          >
            <Icon name="plus" size={17} /> Tambah produk
          </button>}
        </div>
      </div>
      <Notice error={error} retry={() => setRev(r => r + 1)} />
      <div className="sc-filter-panel"><label className="seller-search">
        <span>Cari produk</span>
        <span className="seller-search-control">
          <Icon name="search" size={19} />
          <input
            type="search"
            aria-label="Cari produk"
            placeholder="Nama produk atau SKU"
            value={q}
            onChange={(e) => {setQ(e.target.value);setPage(1)}}
          />
        </span>
      </label>
      <label>Kategori<select value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">Semua kategori</option>{categories.map(c=><option key={c.category}>{c.category}</option>)}</select></label>
      <label>Status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="all">Semua status</option><option value="active">Aktif</option><option value="draft">Draf</option><option value="archived">Diarsipkan</option></select></label>
      <label>Stok<select value={stock} onChange={e=>{setStock(e.target.value);setPage(1)}}><option value="all">Semua stok</option><option value="low">Stok rendah</option><option value="empty">Stok habis</option></select></label>
      {filtered&&<button className="seller-text-action" onClick={reset}>Reset filter</button>}</div>
      {loading&&<p className="sc-loading" aria-busy="true">Memuat katalog…</p>}
      <div className="work-product-list seller-product-list">
        {filteredProducts.map((p) => (
          <article key={p.id}>
            {p.primary_image_url ? (
              <MediaImage src={p.primary_image_url} alt="" />
            ) : (
              <span className="media-placeholder">
                <Icon name="box" />
              </span>
            )}
            <div>
              <h3>{p.name}</h3>
              <p>
                {p.category} · {label(p.status)}
              </p>
            </div>
            <strong>{rupiah(p.price_idr)}</strong>
            <span className="product-stock">
              {p.variants.reduce(
                (a, v) =>
                  a + (v.status === "active" ? Number(v.available_stock) : 0),
                0,
              )}{" "}
              tersedia
            </span>
            {canWrite && <div className="sc-product-actions">
              <button aria-label={"Edit " + p.name} title="Edit produk" onClick={() => {setDuplicate(false);setEditing(p)}}><Icon name="edit" size={18}/></button>
              <button aria-label={"Duplikat " + p.name} title="Duplikat produk" onClick={() => {setDuplicate(true);setEditing(p)}}><Icon name="copy" size={17}/></button>
            </div>}
          </article>
        ))}
      </div>
      {value && !loading && !error && !filteredProducts.length && (
        <div className="seller-empty" role="status">
          <span className="seller-empty-icon">
            <Icon name="box" size={25} />
          </span>
          <h2>{filtered ? "Produk tidak ditemukan" : "Katalog masih kosong"}</h2>
          <p>
            {filtered
              ? "Coba kata pencarian lain."
              : "Tambahkan produk pertama agar pelanggan bisa mulai mengenal tokomu."}
          </p>
          {filtered ? (
            <button className="seller-text-action" onClick={reset}>
              Hapus filter
            </button>
          ) : canWrite ? (
            <button
              className="seller-inline-button"
              onClick={() => setEditing(null)}
            >
              <Icon name="plus" size={16} /> Isi katalog pertama
            </button>
          ) : null}
        </div>
      )}
      {(page>1||value?.hasMore)&&<PageBar page={page} hasMore={value?.hasMore} loading={loading} onChange={setPage}/>}
    </>
  );
}
function ProductEditor({
  products,
  sid,
  product,
  done,
  duplicate=false,
  lowStockThreshold,
}: {
  sid: string;
  products: Pick<Product,"category"|"category_icon">[];
  product: Product | null;
  done: () => void;
  duplicate?:boolean;
  lowStockThreshold:number;
}) {
  const [copySuffix]=useState(()=>crypto.randomUUID().slice(0,6));
  const [variantDraft, setVariantDraft] = useState(() => initialVariantDraft(product, duplicate)),
    [image, setImage] = useState(product?.primary_image_url || ""),
    [gallery, setGallery] = useState(product?.gallery || []),
    [error, setError] = useState(""),
    [saving, setBusy] = useState(false);
  const { uploading, upload: uploadMedia } = useSellerImageUpload(sid);
  const busy = saving || uploading;
  const [name, setName] = useState(duplicate && product ? product.name.slice(0,148) + " (Salinan)" : product?.name || "");
  const [slug, setSlug] = useState(duplicate && product ? product.slug.slice(0,40).replace(/-+$/, "") + "-" + copySuffix : product?.slug || "");
  const [customSlug, setCustomSlug] = useState(Boolean(product));
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  function leaveEditor() {
    if (busy) return;
    if (!dirty || window.confirm("Perubahan produk belum disimpan. Kembali tanpa menyimpan?")) done();
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (gallery.some((photo) => !photo.url.trim())) {
      setError(
        "Masih ada foto galeri kosong. Unggah gambar atau hapus foto kosong terlebih dahulu.",
      );
      return;
    }
    if (name.trim().length < 2) {
      setError("Nama produk perlu minimal 2 karakter.");
      return;
    }
    if (!validStoreSlug(slug)) {
      setError("Link produk perlu 3–48 karakter, diawali dan diakhiri huruf atau angka.");
      return;
    }
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api(
        `/api/merchant/stores/${sid}/products${product&&!duplicate ? "/" + product.id : ""}`,
        product&&!duplicate ? "PUT" : "POST",
        {
          slug,
          name: name.trim(),
          description: f.get("description"),
          price_idr: Number(f.get("price")),
          category: f.get("category"),
          ...(f.has("category_icon")
            ? { category_icon: f.get("category_icon") || null }
            : {}),
          primary_image_url: image || null,
          gallery,
          status: f.get("status"),
          variant_groups: variantDraft.groups,
          variants: variantSubmission(variantDraft),
        },
      );
      setDirty(false);
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function upload(
    file?: File,
    target: "main" | "gallery" = "main",
  ) {
    if (!file || busy) return;
    setError("");
    try {
      const url = await uploadMedia(file);
      setDirty(true);
      if (target === "gallery")
        setGallery((previous) => [...previous, { url, alt: "" }]);
      else setImage(url);
    } catch (error) {
      setError((error as Error).message);
    }
  }
  return (
    <div className="seller-product-editor">
      <div className="seller-editor-heading">
        <button type="button" className="seller-editor-back" onClick={leaveEditor} disabled={busy}>
          <Icon name="arrow-left" size={17} /> <span>Kembali ke produk</span>
        </button>
        <h1>{duplicate?"Duplikat produk":product ? "Edit produk" : "Tambah produk"}</h1>
        <p>
          Lengkapi informasi, foto, dan stok agar produk siap ditampilkan di
          tokomu.
        </p>
      </div>
      <form
        className="live-form live-editor seller-editor-form"
        onSubmit={save}
        onChangeCapture={() => setDirty(true)}
      >
        <fieldset className="sc-product-fields" disabled={saving}>
        <section className="seller-editor-section seller-editor-basics">
          <header className="seller-editor-section-head">
            <div>
              <Icon name="file" size={19} />
              <h2>Informasi produk</h2>
            </div>
          </header>
          <div className="form-two">
            <label>
              Nama produk
              <input
                required
                name="name"
                minLength={2}
                value={name}
                onChange={event => {
                  const next = event.currentTarget.value;
                  setName(next);
                  if (!customSlug) setSlug(storeSlug(next));
                }}
                maxLength={160}
              />
            </label>
            <label>
              Link produk
              <input
                required
                name="slug"
                aria-label="Link produk"
                aria-describedby="product-slug-help"
                value={slug}
                placeholder="misal: batik-kawung"
                pattern={"[a-z0-9][a-z0-9\\-]{1,46}[a-z0-9]"}
                onChange={(event) => {
                  setCustomSlug(true);
                  setSlug(storeSlug(event.currentTarget.value));
                }}
              />
              <small id="product-slug-help">
                {product && !duplicate ? "Mengubah link dapat membuat alamat produk lama tidak berlaku." : "Dibuat dari nama produk dan dapat kamu ubah."}
              </small>
            </label>
          </div>
          <label>
            Deskripsi
            <textarea
              name="description"
              rows={5}
              maxLength={10000}
              defaultValue={product?.description}
            />
          </label>
          <div className="form-two">
            <label>
              Harga (Rp)
              <input
                required
                name="price"
                type="number"
                min={0}
                max={1000000000}
                defaultValue={product?.price_idr || 0}
              />
            </label>
            <CategoryField product={product} products={products} />
          </div>
        </section>
        <section className="seller-editor-section seller-main-photo-section">
          <header className="seller-editor-section-head">
            <div>
              <Icon name="upload" size={19} />
              <h2>Foto utama</h2>
            </div>
          </header>
          <p className="seller-editor-section-help">
            Pilih foto terbaik untuk tampilan pertama produkmu.
          </p>
          <SellerImageField label="Unggah foto utama" value={image} change={url => { setDirty(true); setImage(url); }} upload={uploadMedia} disabled={busy}/>
        </section>
        <section className="seller-editor-section seller-gallery-section">
          <header className="seller-editor-section-head">
            <div>
              <Icon name="grid" size={19} />
              <h2>Galeri produk</h2>
            </div>
            <span>{gallery.length}/12</span>
          </header>
          <p className="seller-editor-section-help">
            Tampilkan sisi lain produkmu dengan mengunggah foto dari perangkat.
          </p>
          {gallery.length === 0 && (
            <div className="seller-gallery-empty">
              <Icon name="grid" size={22} />
              <span>
                Belum ada foto tambahan. Galeri akan membantu pelanggan melihat
                detail produk.
              </span>
            </div>
          )}
          <div className="seller-gallery-list">
            {gallery.map((galleryPhoto, index) => (
              <div className="seller-gallery-item" key={index}>
                {galleryPhoto.url ? (
                  <MediaImage
                    src={galleryPhoto.url}
                    alt={galleryPhoto.alt || `Foto galeri ${index + 1}`}
                    className="seller-gallery-thumbnail"
                  />
                ) : (
                  <div className="seller-gallery-thumbnail seller-gallery-placeholder">
                    <Icon name="bag" size={22} />
                  </div>
                )}
                <div className="seller-gallery-fields">
                  <SellerImageField label={`Ganti foto galeri ${index + 1}`} value={galleryPhoto.url} preview={false} remove={false} compact upload={uploadMedia} disabled={busy} change={url=>{setDirty(true);setGallery(previous=>previous.map((photo,current)=>current===index?{...photo,url}:photo));}}/>
                  <label>
                    Keterangan foto (opsional)
                    <input
                      value={galleryPhoto.alt}
                      maxLength={300}
                      placeholder="Contoh: Tampilan bagian belakang"
                      onChange={(event) =>
                        setGallery((previous) =>
                          previous.map((photo, current) =>
                            current === index
                              ? { ...photo, alt: event.target.value }
                              : photo,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
                <button
                  type="button"
                  className="seller-editor-remove"
                  aria-label={`Hapus foto galeri ${index + 1}`}
                  disabled={busy}
                  onClick={() => {
                    setDirty(true);
                    setGallery((previous) =>
                      previous.filter((_, current) => current !== index),
                    );
                  }}
                >
                  <Icon name="close" size={16} /> Hapus foto
                </button>
              </div>
            ))}
          </div>
          <div className="seller-gallery-actions">
            <label className="seller-file-picker seller-gallery-picker">
              <Icon name="upload" size={19} />
              <span className="seller-picker-copy">
                <strong>
                  {busy ? "Mengunggah foto…" : "Unggah foto galeri"}
                </strong>
                <small>
                  {gallery.length >= 12
                    ? "Maksimal 12 foto tambahan"
                    : "JPG, PNG, WebP · maks. 5 MB"}
                </small>
              </span>
              <Icon name="arrow-right" size={16} />
              <input
                type="file"
                aria-label="Unggah foto galeri"
                accept={sellerImageAccept}
                disabled={busy || gallery.length >= 12}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  void upload(file, "gallery");
                }}
              />
            </label>
          </div>
        </section>
        <VariantBuilder value={variantDraft} change={value=>{setDirty(true);setVariantDraft(value);}} disabled={busy} upload={uploadMedia} lowStockThreshold={lowStockThreshold} />
        <section className="seller-editor-section seller-product-visibility">
          <header className="seller-editor-section-head">
            <div>
              <Icon name="eye" size={19} />
              <h2>Publikasi</h2>
            </div>
          </header>
          <label>
            Status produk
            <select name="status" defaultValue={duplicate?"draft":product?.status || "draft"}>
              <option value="draft">Draft</option>
              <option value="active">Terbitkan</option>
              <option value="archived">Arsipkan</option>
            </select>
            <small>Produk draft tidak akan ditampilkan kepada pelanggan.</small>
          </label>
        </section>
        </fieldset>
        <div className="sc-product-save-bar">
          <Notice error={error} />
          <div className="seller-editor-footer">
          <button className="button button-dark" disabled={busy}>
            <Icon name="check" size={18} />{" "}
            {uploading ? "Mengunggah…" : saving ? "Menyimpan…" : "Simpan produk"}
          </button>
          <button
            type="button"
            className="seller-editor-cancel"
            onClick={leaveEditor}
            disabled={busy}
          >
            Batal
          </button>
          </div>
        </div>
      </form>
    </div>
  );
}
function Orders({ sid, canWrite }: { sid: string; canWrite: boolean }) {
  const initialQuery=new URLSearchParams(useLocation().search);
  const [rev, setRev] = useState(0),
    [selected, setSelected] = useState(initialQuery.get("order")||""),
    [filter, setFilter] = useState(initialQuery.get("status")||"all"),
    [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const search=useDebounced(q);
  const filtered = !!q || filter !== "all" || !!from || !!to;
  function resetFilters() {
    setQ(""); setFilter("all"); setFrom(""); setTo(""); setPage(1);
  }
  const query = new URLSearchParams({
    status: filter,
    q:search,
    page: String(page),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  });
  const { value, error, loading } = useData<{
    orders: Order[];
    hasMore: boolean;
  }>(`/api/merchant/stores/${sid}/orders?${query}`, rev);
  if (selected)
    return (
      <OrderDetail
        sid={sid}
        oid={selected}
        canWrite={canWrite}
        done={() => {
          setSelected("");
          setRev((r) => r + 1);
        }}
      />
    );
  return (
    <>
      <div className="workspace-heading seller-orders-heading">
        <div>
          <h1>Pesanan</h1>
          <p>Kelola pembayaran dan pengiriman dari satu tempat.</p>
        </div>
        <ExportButton sid={sid} resource="orders" />
      </div>
      <div className="live-filters seller-order-filters">
        <label className="seller-order-search">
          Cari pesanan
          <span className="seller-search-control">
            <Icon name="search" size={18} />
            <input
              type="search"
              aria-label="Cari nomor atau nama"
              placeholder="Nomor pesanan atau nama..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </span>
        </label>
        <label>
          Dari tanggal
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          Sampai tanggal
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      <Notice error={error} retry={() => setRev(r => r + 1)} />
      {filtered && <button type="button" className="seller-text-action sc-reset-filters" onClick={resetFilters}>Reset filter pesanan</button>}
      <div
        className="work-tabbar seller-order-tabs"
        aria-label="Filter pesanan"
      >
        {[
          ["all", "Semua"],
          ["pending", "Menunggu konfirmasi"],
          ["unpaid", "Belum dibayar"],
          ["paid", "Dibayar"],
          ["to_fulfill", "Perlu diproses"],
          ["packing", "Dikemas"],
          ["shipped", "Dikirim"],
          ["pickup_ready", "Siap diambil"],
          ["completed", "Selesai"],
          ["canceled","Batal"],
          ["expired","Kedaluwarsa"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={filter === key ? "active" : ""}
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {loading&&<p className="sc-loading" aria-busy="true">Memuat pesanan…</p>}
      <div className="live-order-list seller-order-list" aria-busy={loading}>
        {!loading && value?.orders.map((order) => (
          <button
            key={order.id}
            className="seller-order-card"
            onClick={() => setSelected(order.id)}
          >
            <span className="seller-order-card-top">
              <strong>{order.order_number}</strong>
              <small>
                {new Date(order.created_at).toLocaleDateString("id-ID")}
              </small>
            </span>
            <span className="seller-order-card-body">
              <span>
                <span className="seller-order-customer">
                  {order.customer_name}
                </span>
                <span className="seller-order-status">
                  {["canceled", "expired"].includes(order.order_status)
                    ? label(order.order_status)
                    : `${label(order.payment_status)} · ${label(order.fulfillment_status)}`}
                </span>
              </span>
              <span className="seller-order-total">
                {rupiah(order.total_idr)}{" "}
                <Icon name="chevron-right" size={16} />
              </span>
            </span>
          </button>
        ))}
      </div>
      {value && !loading && !error && !value.orders.length && (
        <div className="seller-empty" role="status">
          <span className="seller-empty-icon">
            <Icon name="orders" size={25} />
          </span>
          <h2>
            {q || filter !== "all" || from || to
              ? "Pesanan tidak ditemukan"
              : "Belum ada pesanan"}
          </h2>
          <p>
            {q || filter !== "all" || from || to
              ? "Coba ubah pencarian atau filter pesanan."
              : "Pesanan pelanggan akan muncul di sini saat tokomu mulai berjualan."}
          </p>
          {(q || filter !== "all" || from || to) && (
            <button
              className="seller-text-action"
              onClick={() => {
                setQ("");
                setFilter("all");
                setFrom("");
                setTo("");
                setPage(1);
              }}
            >
              Hapus filter
            </button>
          )}
        </div>
      )}
      {(page > 1 || !!value?.hasMore) && (
        <nav className="seller-pagination" aria-label="Halaman pesanan">
          <button
            disabled={page === 1 || loading}
            onClick={() => setPage((p) => p - 1)}
          >
            <Icon name="chevron-left" size={17} /> Sebelumnya
          </button>
          <span>Halaman {page}</span>
          <button
            disabled={!value?.hasMore || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Berikutnya <Icon name="chevron-right" size={17} />
          </button>
        </nav>
      )}
    </>
  );
}
function OrderDetail({
  sid,
  oid,
  canWrite,
  done,
}: {
  sid: string;
  oid: string;
  canWrite: boolean;
  done: () => void;
}) {
  const [data, setData] = useState<{
    order: Order;
    items: Item[];
    timeline: { action: string; created_at: string }[];
  } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [shipmentReference, setShipmentReference] = useState("");
  const orderPath = `/api/merchant/stores/${sid}/orders/${oid}`;
  async function refresh(signal?: AbortSignal) {
    setLoading(true);
    setLoadError("");
    try {
      const detail = await api<NonNullable<typeof data>>(orderPath, "GET", undefined, {}, signal);
      if (!signal?.aborted) setData(detail);
    } catch (e) {
      if (!signal?.aborted) setLoadError((e as Error).message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [orderPath]);
  const o = data?.order;
  const blocked = busy || loading || !!loadError;
  async function action(name: string, body: unknown) {
    if (blocked || !canWrite) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(orderPath + "/" + name, "POST", body);
      setMessage("Perubahan pesanan disimpan.");
    } catch (e) {
      setError((e as Error).message + " Periksa status terbaru sebelum mengulangi.");
    } finally {
      // A mutation response may be lost even if the server has committed it.
      // Always fetch current status before enabling another mutation.
      await refresh();
      setBusy(false);
    }
  }
  const states =
    o?.shipping_method === "pickup"
      ? {
          unfulfilled: ["packing", "pickup_ready"],
          packing: ["pickup_ready"],
          pickup_ready: ["picked_up"],
        }
      : {
          unfulfilled: ["packing"],
          packing: ["shipped"],
          shipped: ["delivered"],
        };
  const next = o
    ? states[o.fulfillment_status as keyof typeof states] || []
    : [];
  return (
    <>
      <button className="back-link" onClick={done} disabled={busy}>
        ← Kembali ke pesanan
      </button>
      {loading && <p className="sc-loading" role="status" aria-busy="true">{busy ? "Memeriksa status terbaru…" : "Memuat detail pesanan…"}</p>}
      <Notice error={loadError ? loadError + (data ? " Status terakhir belum dapat diperbarui; tindakan sementara dikunci." : "") : ""} retry={() => void refresh()} />
      <Notice error={error} />
      {message && !loadError && !loading && <p className="sc-order-success" role="status">{message}</p>}
      {o && (
        <>
          <header className="workspace-heading sc-order-detail-heading">
            <div>
              <h1>{o.order_number}</h1>
              <p>{new Date(o.created_at).toLocaleString("id-ID")}</p>
              <div className="sc-order-status-tags">
                <span>{label(o.order_status)}</span><span>{label(o.payment_status)}</span><span>{label(o.fulfillment_status)}</span>
              </div>
            </div>
            <button className="button" onClick={() => window.print()}>Cetak ringkasan pesanan</button>
          </header>
          <div className="live-detail-layout">
            <section className="work-section">
              <h2>Produk dipesan</h2>
              {data?.items.map((i, n) => (
                <p key={n}>
                  {i.name_snapshot} · {i.variant_snapshot} × {i.quantity}
                  <strong>{rupiah(i.line_total_idr)}</strong>
                </p>
              ))}
              <hr />
              <p>
                Subtotal <strong>{rupiah(o.subtotal_idr)}</strong>
              </p>
              <p>
                Pengiriman <strong>{rupiah(o.shipping_idr)}</strong>
              </p>
              <p>
                Total <strong>{rupiah(o.total_idr)}</strong>
              </p>
              <h2>Riwayat pesanan</h2>
              <ol className="sc-order-timeline">{data?.timeline.map((t, i) => (
                <li key={i}><strong>{label(t.action)}</strong><small>{new Date(t.created_at).toLocaleString("id-ID")}</small></li>
              ))}</ol>
            </section>
            <section className="work-section">
              <h2>Pelanggan</h2>
              <div className="sc-order-contact">
                <strong>{o.customer_name}</strong>
                {o.contact_email && <span>{o.contact_email}</span>}
                {o.contact_phone && <span>{o.contact_phone}</span>}
                <span>{o.shipping_method === "pickup" ? "Ambil di toko" : o.address_json.address}</span>
                {o.shipment_reference && <span>Referensi pengiriman: {o.shipment_reference}</span>}
              </div>
              <h2>Tindakan pesanan</h2>
              {!canWrite && <p className="sc-order-final">Akun ini hanya dapat melihat pesanan.</p>}
              {canWrite && o.payment_status !== "paid" && o.order_status === "pending" && (
                <>
                  <button
                    className="button button-dark"
                    disabled={blocked}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Pembayaran sudah diperiksa pada rekening atau QRIS toko?",
                        )
                      )
                        action("payment", { decision: "verified" });
                    }}
                  >
                    Verifikasi pembayaran
                  </button>
                  <button
                    disabled={blocked}
                    onClick={() => {
                      if (window.confirm("Tandai bukti pembayaran belum sesuai?"))
                        void action("payment", { decision: "rejected", note: "Bukti belum sesuai" });
                    }}
                  >
                    Pembayaran belum sesuai
                  </button>
                  <button
                    disabled={blocked}
                    onClick={() => {
                      if (window.confirm("Batalkan pesanan dan lepaskan stok?"))
                        action("cancel", {});
                    }}
                  >
                    Batalkan pesanan
                  </button>
                </>
              )}
              {canWrite && o.payment_status === "paid" && next.includes("shipped") &&
                <label className="sc-shipment-reference">Nomor resi / referensi (opsional)
                  <input disabled={blocked} maxLength={120} value={shipmentReference} onChange={e => setShipmentReference(e.target.value)} placeholder="Nomor resi pengiriman" />
                </label>}
              {canWrite && o.payment_status === "paid" && !["canceled", "expired", "completed"].includes(o.order_status) &&
                next.map((status) => (
                  <button
                    className="button button-dark"
                    key={status}
                    disabled={blocked}
                    onClick={() => {
                      if (["shipped", "delivered", "picked_up"].includes(status) &&
                          !window.confirm(status === "shipped" ? "Pesanan sudah diserahkan untuk pengiriman?" : status === "picked_up" ? "Pelanggan sudah mengambil pesanan?" : "Pesanan sudah diterima pelanggan?")) return;
                      void action("fulfillment", {
                        status,
                        reference: status === "shipped" ? shipmentReference.trim() : "",
                      });
                    }}
                  >
                    {
                      (
                        {
                          packing: "Mulai kemas",
                          shipped: "Tandai dikirim",
                          delivered: "Selesai dikirim",
                          pickup_ready: "Siap diambil",
                          picked_up: "Sudah diambil",
                        } as Record<string, string>
                      )[status]
                    }
                  </button>
                ))}
              {(o.order_status === "completed" || o.order_status === "canceled" || o.order_status === "expired") &&
                <p className="sc-order-final">Tidak ada tindakan lanjutan. Status: {label(o.order_status)}.</p>}
            </section>
          </div>
        </>
      )}
    </>
  );
}
function StoreSettings({
  sid,
  store,
  refresh,
  design,
}: {
  sid: string;
  store: Store;
  refresh: () => void;
  design:boolean;
}) {
  const navigate = useNavigate();
  const [qrisKey, setQrisKey] = useState<string | null | undefined>(undefined);
  const [rev, setRev] = useState(0),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [working, setBusy] = useState(false);
  const { uploading, upload: uploadMedia } = useSellerImageUpload(sid);
  const busy = working || uploading;
  const [confirmPause, setConfirmPause] = useState(false);
  const { value, error: loadError, loading } = useData<{ settings: Settings }>(
    `/api/merchant/stores/${sid}/settings`,
    rev,
  );
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");setMessage("");
    const f = new FormData(e.currentTarget);
    const c = { ...value?.settings };
    try {
    for (const key of [
      "contact_phone",
      "pickup_address",
      "bank_details",
      "policies",
      "accent",
      "hero_title",
      "opening_hours",
    ])
      Object.assign(c, { [key]: String(f.get(key) || "") });
    Object.assign(c, {
      shipping_fee_idr: Number(f.get("shipping_fee_idr")),
      pickup_enabled: f.has("pickup_enabled"),
      delivery_enabled: f.has("delivery_enabled"),
      hero_image_url: f.get("hero_image_url") || null,
      theme_key: f.get("theme_key"),
      theme_options: JSON.parse(String(f.get("theme_options"))),
      banners: JSON.parse(String(f.get("banners") || "[]")),
      logo_url: f.get("logo_url") || null,
      qris_media_key:
        qrisKey === undefined ? value?.settings.qris_media_key : qrisKey,
      low_stock_threshold: Number(f.get("low_stock_threshold")),
    });
      Object.assign(c, {
        store_name: f.get("store_name"),
        store_description: f.get("store_description"),
      });
      await api(`/api/merchant/stores/${sid}/settings`, "PUT", c);
      refresh();
      setMessage("Pengaturan disimpan.");
      setQrisKey(undefined);
      setRev((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function activateDomain() {
    setBusy(true);
    try {
      const result = await api<{ hostname: string }>(
        `/api/merchant/stores/${sid}/domain/verify`,
        "POST",
        {},
      );
      setMessage("Subdomain siap: " + result.hostname);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(`/api/merchant/stores/${sid}/publish`, "POST", {
        publish: store.status !== "published",
      });
      refresh();
      setMessage("Status toko diperbarui.");
      setConfirmPause(false);
    } catch (e) {
      if (
        e instanceof APIError &&
        e.status === 423 &&
        !/dinonaktifkan/.test(e.message)
      )
        navigate(sellerPath("/app/billing?reason=publish"));
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="merchant-settings-page">
      <div className="workspace-heading">
        <div>
          <h1>{design?"Desain toko":"Pengaturan toko"}</h1>
          <p className="seller-status-line">
            <Icon name="info" size={15} /> Status toko:{" "}
            <strong>{label(store.status)}</strong>
          </p>
        </div>
        {!design&&<button
          className="button button-dark"
          disabled={busy}
          onClick={() => store.status === "published" ? setConfirmPause(true) : void publish()}
        >
          <Icon
            name={store.status === "published" ? "close" : "check"}
            size={17}
          />
          {store.status === "published" ? "Jeda toko" : "Terbitkan toko"}
        </button>}
      </div>
      {!design&&<section className="work-section seller-settings-card seller-link-card">
        <div className="seller-card-title">
          <Icon name="globe" size={20} />
          <div>
            <h2>Link toko</h2>
            <p>Bagikan link ini agar pelanggan bisa melihat katalogmu.</p>
          </div>
        </div>
        <div className="seller-link-primary">
          <span>Link toko utama</span>
          <strong>nalaro.store/s/{store.slug}</strong>
          <Link
            to={"/s/" + store.slug}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="external" size={16} /> Lihat toko
          </Link>
        </div>
        <details className="seller-domain-option">
          <summary>Gunakan alamat toko yang lebih singkat</summary>
          <p>
            Alamat alternatif: <strong>{store.slug}.nalaro.store</strong>
          </p>
          <button
            type="button"
            className="seller-inline-button"
            disabled={busy}
            onClick={activateDomain}
          >
            <Icon name="globe" size={16} /> Periksa ketersediaan alamat
          </button>
        </details>
      </section>}
      <Notice error={loadError || (!confirmPause ? error : "")} />
      {loading && <p className="seller-loading" role="status" aria-busy="true">Memuat pengaturan toko…</p>}
      {confirmPause && (
        <AdminModal title="Jeda toko?" busy={busy} close={() => { setConfirmPause(false); setError(""); }}>
          <p>Katalog tidak dapat diakses pelanggan selama toko dijeda. Pesanan lama tetap dapat dikelola dari Seller Center.</p>
          {error && <p className="live-error" role="alert">{error}</p>}
          <div className="admin-dialog-actions">
            <button type="button" className="button" onClick={() => setConfirmPause(false)} disabled={busy}>Batal</button>
            <button type="button" className="button button-dark" onClick={publish} disabled={busy}>{busy ? "Menjeda…" : "Jeda toko"}</button>
          </div>
        </AdminModal>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {value && !design && store.status!=="published" && (
        <section className="work-section seller-settings-card seller-readiness-card">
          <div className="seller-card-title">
            <Icon name="check" size={20} />
            <div>
              <h2>Siapkan tokomu</h2>
              <p>Lengkapi beberapa hal sebelum mulai menerima pesanan.</p>
            </div>
          </div>
          <div className="seller-readiness-list">
            <Link to={sellerPath("/app/products")} className="seller-readiness-item">
              <Icon name="box" size={19} />
              <span>Tambahkan produk dan stok</span>
              <Icon name="chevron-right" size={17} />
            </Link>
            <div className="seller-readiness-item">
              <Icon
                name={
                  value.settings.bank_details || value.settings.qris_media_key
                    ? "check"
                    : "credit-card"
                }
                size={19}
              />
              <span>
                {value.settings.bank_details || value.settings.qris_media_key
                  ? "Informasi pembayaran sudah diisi"
                  : "Lengkapi metode pembayaran"}
              </span>
            </div>
            <div className="seller-readiness-item">
              <Icon
                name={
                  value.settings.pickup_enabled ||
                  value.settings.delivery_enabled
                    ? "check"
                    : "truck"
                }
                size={19}
              />
              <span>
                {value.settings.pickup_enabled ||
                value.settings.delivery_enabled
                  ? "Metode pengiriman sudah dipilih"
                  : "Pilih metode pengiriman atau pengambilan"}
              </span>
            </div>
            <div className="seller-readiness-item">
              <Icon
                name={value.settings.policies ? "check" : "file"}
                size={19}
              />
              <span>
                {value.settings.policies
                  ? "Kebijakan toko sudah diisi"
                  : "Lengkapi kebijakan toko"}
              </span>
            </div>
            <div className="seller-readiness-item">
              <Icon
                name={value.settings.contact_phone ? "check" : "phone"}
                size={19}
              />
              <span>
                {value.settings.contact_phone
                  ? "Kontak toko sudah diisi"
                  : "Tambahkan nomor kontak toko"}
              </span>
            </div>
          </div>
          <div className="seller-card-actions">
            <Link
              className="seller-inline-button"
              to={sellerPath("/preview/" + sid)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="eye" size={17} /> Pratinjau toko
            </Link>
            <Link className="seller-inline-button" to={sellerPath("/app/billing")}>
              <Icon name="credit-card" size={17} /> Lihat langganan
            </Link>
          </div>
        </section>
      )}
      {value && !loading && !loadError && (
        <form
          className="live-form live-editor seller-settings-form"
          key={rev}
          onSubmit={save}
          onInvalidCapture={e=>{const target=e.target as HTMLElement;const group=target.closest("[data-settings-view]")?.getAttribute("data-settings-view");if(group&&group!==(design?"design":"settings")) navigate(sellerPath("/app/"+group))}}
        >
          <div className="sc-settings-group" data-settings-view="design" hidden={!design}>
          <ThemePicker sid={sid} settings={value.settings}/>
          <h2><Icon name="eye" size={20}/> Etalase & banner</h2>
          <label>Judul etalase<input name="hero_title" defaultValue={value.settings.hero_title}/></label>
          <StoredImageField label="Unggah foto etalase" name="hero_image_url" initial={value.settings.hero_image_url||""} upload={uploadMedia} disabled={busy}/>
          <BannerEditor initial={value.settings.banners ?? []} sid={sid} upload={uploadMedia} disabled={busy}/>
          <StoredImageField label="Unggah logo toko" name="logo_url" initial={value.settings.logo_url||""} upload={uploadMedia} disabled={busy}/>
          </div>
          <div className="sc-settings-group" data-settings-view="settings" hidden={design}>
          <h2><Icon name="box" size={20} /> Identitas toko</h2>
          <label>
            Nama toko
            <input
              name="store_name"
              required
              minLength={2}
              maxLength={120}
              defaultValue={store.name}
            />
          </label>
          <label>
            Deskripsi toko
            <textarea
              name="store_description"
              rows={3}
              maxLength={10000}
              defaultValue={store.description}
            />
          </label>
          <label>
            Nomor WhatsApp
            <input
              name="contact_phone"
              defaultValue={value.settings.contact_phone}
            />
          </label>
          <label>
            Jam operasional
            <input
              name="opening_hours"
              defaultValue={value.settings.opening_hours}
            />
          </label>
          <h2>
            <Icon name="truck" size={20} /> Pengiriman
          </h2>
          <label className="check-label">
            <input
              name="pickup_enabled"
              type="checkbox"
              defaultChecked={value.settings.pickup_enabled}
            />{" "}
            Ambil di toko
          </label>
          <label>
            Alamat pengambilan
            <textarea
              name="pickup_address"
              defaultValue={value.settings.pickup_address}
            />
          </label>
          <label className="check-label">
            <input
              name="delivery_enabled"
              type="checkbox"
              defaultChecked={value.settings.delivery_enabled}
            />{" "}
            Kurir toko dengan tarif tetap
          </label>
          <label>
            Ongkos pengiriman (Rp)
            <input
              type="number"
              min={0}
              name="shipping_fee_idr"
              defaultValue={value.settings.shipping_fee_idr}
            />
          </label>
          <h2>
            <Icon name="credit-card" size={20} /> Pembayaran
          </h2>
          <label>
            Rekening & instruksi transfer
            <textarea
              name="bank_details"
              defaultValue={value.settings.bank_details}
              placeholder="Bank, nomor rekening, nama pemilik"
            />
          </label>
          <SellerImageField label="Unggah gambar QRIS" value={(qrisKey===undefined?value.settings.qris_media_key:qrisKey)?"/api/media/"+(qrisKey===undefined?value.settings.qris_media_key:qrisKey):""} upload={uploadMedia} disabled={busy} change={url=>setQrisKey(url?url.slice("/api/media/".length):null)}/>
          <label>
            Kebijakan toko
            <textarea
              name="policies"
              rows={5}
              defaultValue={value.settings.policies}
            />
          </label>
          <label>
            Ambang stok rendah
            <input
              name="low_stock_threshold"
              type="number"
              min={0}
              defaultValue={value.settings.low_stock_threshold}
            />
          </label>
          </div>
          <button
            className="button button-dark seller-save-settings"
            disabled={busy}
          >
            <Icon name="check" size={18} /> {uploading ? "Mengunggah…" : "Simpan pengaturan"}
          </button>
        </form>
      )}
    </div>
  );
}
function Inventory({ sid }: { sid: string }) {
  const [view,setView]=useState("stock"),[q,setQ]=useState(""),[page,setPage]=useState(1);
  const [rev,setRev] = useState(0);
  const search=useDebounced(q);
  const query=new URLSearchParams({view,q:search,page:String(page)});
  const { value, error, loading } = useData<{
    stock?:{id:string;name:string;option_label:string;sku:string;stock_qty:number;reserved_qty:number;available_stock:number;low_stock_threshold:number}[];
    hasMore:boolean;
    movements: {
      id: string;
      name: string;
      option_label: string;
      kind: string;
      quantity_delta: number;
      created_at: string;
    }[];
  }>(`/api/merchant/stores/${sid}/inventory?${query}`, rev);
  return (
    <>
      <div className="seller-page-heading">
        <div>
          <h1>Inventaris</h1>
          <p>
            Pantau persediaan, alokasi pesanan, dan riwayat perubahan.
          </p>
        </div>
      </div>
      <div className="work-tabbar sc-stock-tabs">
        <button className={view==="stock"?"active":""} aria-pressed={view==="stock"} onClick={()=>{setView("stock");setPage(1)}}>Persediaan</button>
        <button className={view==="history"?"active":""} aria-pressed={view==="history"} onClick={()=>{setView("history");setPage(1)}}>Riwayat stok</button>
      </div>
      <div className="sc-filter-panel"><label className="seller-search">Cari produk atau SKU<input type="search" value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Nama, SKU, atau varian"/></label><Link className="seller-inline-button" to={sellerPath("/app/products")}>Kelola stok produk <Icon name="arrow-up-right" size={16}/></Link></div>
      <Notice error={error} retry={() => setRev(r=>r+1)} />
      {view==="stock"?<section className="work-section sc-stock-list">
        <div className="sc-stock-head"><span>Produk / SKU</span><span>Total</span><span>Dipesan</span><span>Tersedia</span></div>
        {value?.stock?.map(v=><article key={v.id}><div><strong>{v.name}</strong><small>{v.option_label} · {v.sku}</small><Link className="sc-stock-edit" to={sellerPath("/app/products?q="+encodeURIComponent(v.sku))}>Kelola produk <Icon name="arrow-up-right" size={13}/></Link></div><span><small>Total</small>{v.stock_qty}</span><span><small>Dipesan</small>{v.reserved_qty}</span><span className={Number(v.available_stock)<=Number(v.low_stock_threshold)?"sc-stock-low":""}><small>Tersedia</small>{v.available_stock}</span></article>)}
        {loading&&<p className="sc-loading" aria-busy="true">Memuat persediaan…</p>}
        {value&&!loading&&!error&&!value.stock?.length&&<p className="sc-empty-note">{q?"Produk tidak ditemukan.":"Belum ada persediaan."}</p>}
      </section>:value && !loading && !error && !value.movements?.length ? (
        <section className="work-section seller-empty-state">
          <Icon name="box" size={25} />
          <strong>Belum ada riwayat stok</strong>
          <p>
            Perubahan stok akan muncul di sini setelah kamu mengelola produk.
          </p>
        </section>
      ) : (
        <section
          className="work-section seller-inventory-panel"
          aria-label="Daftar perubahan stok"
        >
          {value?.movements?.map((m) => (
            <article className="seller-inventory-row" key={m.id}>
              <div className="seller-inventory-product">
                <strong>{m.name}</strong>
                {m.option_label && <small>Varian: {m.option_label}</small>}
              </div>
              <div className="seller-inventory-kind">
                <span>{label(m.kind)}</span>
                <small>{new Date(m.created_at).toLocaleString("id-ID")}</small>
              </div>
              <strong
                className={`seller-stock-delta ${m.quantity_delta >= 0 ? "positive" : "negative"}`}
                aria-label={`Perubahan stok ${m.quantity_delta}`}
              >
                {m.quantity_delta > 0 ? "+" : ""}
                {m.quantity_delta}
              </strong>
            </article>
          ))}
          {loading && (
            <p className="seller-list-loading" aria-busy="true">
              Memuat riwayat stok…
            </p>
          )}
        </section>
      )}
      {(page>1||value?.hasMore)&&<PageBar page={page} hasMore={value?.hasMore} loading={loading} onChange={setPage}/>}
    </>
  );
}
function Billing({ sid }: { sid: string }) {
  const [rev, setRev] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [choice, setChoice] = useState<{
      id: string;
      name: string;
      amount: number;
      interval: string;
    } | null>(null);
  const location = useLocation();
  const data = useData<{
      paymentInstructions: string;
      accessAvailable: boolean;
      currentSubscriptionId: string | null;
      pilotUntil: string | null;
      entitlements: {
        feature_code: string;
        allowed: boolean;
        limit_value: number | null;
      }[];
      subscriptions: {
        id: string;
        name: string;
        status: string;
        current_period_end: string;
        billing_interval: string;
        plan_price_id: string;
        billing_mode: string;
      }[];
      invoices: Invoice[];
      usage: { feature_code: string; period_key: string; value: number }[];
    }>(`/api/merchant/stores/${sid}/billing`, rev),
    plans = useData<{ plans: Plan[] }>("/api/public/plans");
  const current = data.value?.subscriptions.find(
    (s) => s.id === data.value?.currentSubscriptionId,
  );
  const pending = data.value?.subscriptions.find((s) => s.status === "pending");
  async function choose(pid: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(`/api/merchant/stores/${sid}/billing`, "POST", {
        plan_price_id: pid,
        confirm_replace: Boolean(current),
      });
      setChoice(null);
      setMessage(
        "Tagihan dibuat. Ikuti instruksi pembayaran di bawah. Paket aktif setelah pembayaran diverifikasi admin.",
      );
      setRev((r) => r + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data.value || data.error) {
    return <div className="seller-billing-page">
      <div className="seller-page-intro"><h1>Langganan toko</h1></div>
      <Notice error={data.error} />
      {data.loading ? <p className="seller-loading" role="status" aria-busy="true">Memuat langganan toko…</p>
        : <button className="button button-dark" onClick={() => setRev(r => r + 1)}>Coba lagi</button>}
    </div>;
  }
  return (
    <div className="seller-billing-page">
      <div className="seller-page-intro">
        <h1>Langganan toko</h1>
        <p>
          Pilih paket untuk mengelola tokomu. Semua biaya layanan terlihat di
          sini.
        </p>
      </div>
      <Notice
        error={
          choice
            ? data.error || plans.error
            : error || data.error || plans.error
        }
      />
      {location.search.includes("reason=publish") && (
        <div className="seller-setup-callout">
          <strong>Aktifkan paket untuk menerbitkan toko.</strong>
          <p>
            Pengaturan tokomu sudah tersimpan. Pilih paket, selesaikan
            pembayaran, lalu kembali ke pengaturan untuk menerbitkan toko.
          </p>
          <Link to={sellerPath("/app/settings")}>Kembali ke pengaturan</Link>
        </div>
      )}
      {message && (
        <p className="admin-success" role="status">
          {message}
        </p>
      )}
      {pending && (
        <p className="seller-setup-callout" role="status">
          Menunggu pembayaran paket <strong>{pending.name}</strong>. Tagihan ada
          di bawah; pilihan ini belum mengganti paket aktif.
        </p>
      )}
      {data.value?.pilotUntil &&
        new Date(data.value.pilotUntil).getTime() > Date.now() && (
          <p className="seller-setup-callout">
            Akses pilot disetujui sampai{" "}
            {new Date(data.value.pilotUntil).toLocaleDateString("id-ID")}. Paket
            berbayar akan menggantikan akses ini setelah aktif.
          </p>
        )}
      <section className="seller-billing-panel">
        <div className="seller-card-title">
          <Icon name="credit-card" size={21} />
          <div>
            <h2>Langganan aktif</h2>
            <p>Informasi paket yang terhubung dengan tokomu.</p>
          </div>
        </div>
        {current ? (
          <div className="seller-subscription-list">
            {[current].map((subscription) => (
              <div key={subscription.id} className="seller-subscription-row">
                <div>
                  <strong>{subscription.name}</strong>
                  <span>
                    Berlaku hingga{" "}
                    {new Date(
                      subscription.current_period_end,
                    ).toLocaleDateString("id-ID")}
                  </span>
                </div>
                <span className="seller-subscription-state">
                  {label(subscription.status)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="seller-inline-empty">
            <Icon name="info" size={20} />
            <span>Belum ada paket langganan aktif.</span>
          </div>
        )}
      </section>
      <section className="seller-billing-panel">
        <div className="seller-card-title">
          <Icon name="box" size={21} />
          <div>
            <h2>Pilih paket</h2>
            <p>Sesuaikan dengan kebutuhan dan perkembangan tokomu.</p>
          </div>
        </div>
        {plans.value?.plans.length ? (
          <div className="seller-plans">
            {plans.value.plans.map((plan) => (
              <article key={plan.id} className="seller-plan">
                <h3>{plan.name}</h3>
                <p>{plan.description}</p>
                <ul className="seller-plan-features">
                  {plan.entitlements?.map((e) => (
                    <li key={e.feature_code}>
                      {label(e.feature_code)}:{" "}
                      {e.allowed
                        ? e.limit_value === null
                          ? "Tanpa batas"
                          : e.feature_code === "media_bytes"
                            ? `${Number(e.limit_value) / 1000000} MB / bulan`
                            : e.feature_code === "products"
                              ? `${e.limit_value} produk`
                              : `${e.limit_value} / bulan`
                        : "Tidak tersedia"}
                    </li>
                  ))}
                </ul>
                <div className="seller-plan-actions">
                  {plan.prices.map((price) => (
                    <button
                      key={price.id}
                      className="seller-plan-button"
                      disabled={
                        busy ||
                        !data.value ||
                        current?.plan_price_id === price.id ||
                        pending?.plan_price_id === price.id
                      }
                      onClick={() => {
                        setError("");
                        setChoice({
                          id: price.id!,
                          name: plan.name,
                          amount: Number(price.amount_idr),
                          interval: price.billing_interval,
                        });
                      }}
                    >
                      {current?.plan_price_id === price.id
                        ? "Paket saat ini · "
                        : pending?.plan_price_id === price.id
                          ? "Menunggu pembayaran · "
                          : ""}
                      {rupiah(price.amount_idr)} /{" "}
                      {price.billing_interval === "monthly" ? "bulan" : "tahun"}
                      <Icon name="arrow-right" size={16} />
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        ) : plans.error ? (
          <p>Daftar paket belum dapat dimuat. Muat ulang halaman untuk mencoba lagi.</p>
        ) : plans.value ? (
          <div className="seller-inline-empty">
            <Icon name="clock" size={20} />
            <span>
              Paket langganan belum tersedia. Kamu tetap bisa menyiapkan tokomu.
            </span>
          </div>
        ) : (
          <p className="seller-loading" aria-busy="true">
            Memuat pilihan paket…
          </p>
        )}
      </section>
      <section className="seller-billing-panel">
        <div className="seller-card-title">
          <Icon name="file" size={21} />
          <div>
            <h2>Tagihan</h2>
            <p>Riwayat dan status pembayaran langganan.</p>
          </div>
        </div>
        {data.value?.invoices.length ? (
          <div className="seller-invoice-list">
            {data.value.invoices.map((invoice) => (
              <div className="seller-invoice-row" key={invoice.id}>
                <div>
                  <strong>{invoice.invoice_number}</strong>
                  <span>
                    {new Date(invoice.period_start).toLocaleDateString("id-ID")}
                  </span>
                </div>
                <div className="seller-invoice-meta">
                  <strong>{rupiah(invoice.amount_idr)}</strong>
                  <span>{label(invoice.status)}</span>
                </div>
              </div>
            ))}
            {data.value.paymentInstructions && (
              <div className="seller-payment-details">
                <strong>Informasi pembayaran</strong>
                <p className="pre-line">{data.value.paymentInstructions}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="seller-inline-empty">
            <Icon name="check" size={20} />
            <span>Belum ada tagihan untuk toko ini.</span>
          </div>
        )}
      </section>
      <section className="seller-billing-panel">
        <div className="seller-card-title">
          <Icon name="chart" size={21} />
          <div>
            <h2>Penggunaan fitur</h2>
            <p>Ringkasan pemakaian yang tercatat pada paketmu.</p>
          </div>
        </div>
        {data.value?.entitlements.length ? (
          <ul className="seller-plan-features">
            {data.value.entitlements.map((e) => (
              <li key={e.feature_code}>
                {label(e.feature_code)} ·{" "}
                {e.allowed
                  ? e.limit_value === null
                    ? "Tanpa batas"
                    : e.feature_code === "media_bytes"
                      ? `${Number(e.limit_value) / 1000000} MB`
                      : e.limit_value
                  : "Tidak tersedia"}
              </li>
            ))}
          </ul>
        ) : null}
        {data.value?.usage.length ? (
          <div className="seller-usage-list">
            {data.value.usage.map((usage, index) => (
              <div className="seller-usage-row" key={index}>
                <span>{usage.feature_code === "media_bytes" ? "Unggahan gambar" : label(usage.feature_code)}</span>
                <strong>{usage.feature_code === "media_bytes"
                  ? new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(Number(usage.value) / 1000000) + " MB"
                  : new Intl.NumberFormat("id-ID").format(Number(usage.value))}</strong>
              </div>
            ))}
          </div>
        ) : (
          <div className="seller-inline-empty">
            <Icon name="chart" size={20} />
            <span>Belum ada penggunaan fitur yang tercatat.</span>
          </div>
        )}
      </section>
      {choice && (
        <AdminModal
          title={current ? "Ganti paket toko" : "Konfirmasi pilihan paket"}
          busy={busy}
          close={() => {
            setChoice(null);
            setError("");
          }}
        >
          <p>
            <strong>{choice.name}</strong> · {rupiah(choice.amount)} /{" "}
            {label(choice.interval)}
          </p>
          <p>
            {current
              ? `Paket ${current.name} tetap berlaku sampai pembayaran paket baru diverifikasi. Setelah itu, paket lama dihentikan dan seluruh fitur serta batasnya diganti oleh paket baru. Tidak ada penggabungan kuota.`
              : "Paket aktif setelah pembayaran diverifikasi admin. Selama menunggu, kamu dapat menyiapkan isi toko."}
          </p>
          <p>
            Pemakaian bulan berjalan tetap tercatat. Biaya paket baru dibayar
            penuh, tanpa pengembalian otomatis sisa masa paket lama.
          </p>
          {error && (
            <p className="live-error" role="alert">
              {error}
            </p>
          )}
          <div className="admin-dialog-actions">
            <button
              disabled={busy}
              onClick={() => {
                setChoice(null);
                setError("");
              }}
            >
              Batal
            </button>
            <button
              className="admin-dialog-submit"
              disabled={busy}
              onClick={() => void choose(choice.id)}
            >
              {busy ? "Membuat tagihan…" : "Setuju & buat tagihan"}
            </button>
          </div>
        </AdminModal>
      )}
    </div>
  );
}

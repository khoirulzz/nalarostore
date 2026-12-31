import { normalizePlanCode } from "../../shared/plans";
import { AdminStore, AdminModal } from "./AdminStore";
import {
  AdminQueueControls,
  AdminQueuePages,
  useAdminQueue,
  type QueueFilter,
} from "./AdminQueue";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { signOut } from "firebase/auth";
import { requireFirebase } from "../lib/firebase";
import "./admin.css";
import { RequireAuth } from "./Auth";
import { Icon, type IconName } from "../components/Icon";
import {
  api,
  useData,
  rupiah,
  label,
  type Plan,
  type Invoice,
  type Store,
} from "./api";
type AdminAction = {
  kind: "invoice" | "domain" | "pilot" | "umkm";
  id: string;
};
const adminTabs: {
  key: string;
  label: string;
  short: string;
  icon: IconName;
}[] = [
  { key: "overview", label: "Operasional", short: "Beranda", icon: "home" },
  { key: "plans", label: "Paket & harga", short: "Paket", icon: "credit-card" },
  {
    key: "policy",
    label: "Aturan billing",
    short: "Billing",
    icon: "settings",
  },
  { key: "leads", label: "Pengajuan", short: "Pengajuan", icon: "file" },
  { key: "outbox", label: "Notifikasi", short: "Notifikasi", icon: "mail" },
];
type Lead = {
  id: string;
  business_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  project_brief: string;
  status: string;
  source_ownership: string;
  reusable_modules: string;
  contract_terms: string;
  quote_idr: number | null;
  delivery_status: string;
  store_id?: string | null;
};
const queueFilters: Record<
  "stores" | "invoices" | "leads" | "outbox",
  QueueFilter[]
> = {
  stores: ["draft", "published", "paused", "suspended"].map((value) => ({
    value,
    label: label(value),
  })),
  invoices: [
    { value: "attention", label: "Perlu verifikasi" },
    ...["unpaid", "overdue", "paid", "void", "draft"].map((value) => ({
      value,
      label: label(value),
    })),
  ],
  leads: [
    { value: "attention", label: "Perlu ditinjau" },
    ...["new", "reviewing", "quoted", "accepted", "declined", "closed"].map(
      (value) => ({ value, label: label(value) }),
    ),
  ],
  outbox: [
    { value: "failed", label: "Gagal" },
    { value: "pending", label: "Dalam antrean" },
    { value: "processing", label: "Sedang diproses" },
  ],
};
const deliveryLabel = (status: string) =>
  ({
    pending: "Dalam antrean",
    processing: "Sedang diproses",
    failed: "Gagal",
    sent: "Terkirim",
  })[status] || label(status);
export function Admin() {
  return (
    <RequireAuth admin>
      <AdminPanel />
    </RequireAuth>
  );
}
function AdminPanel() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = adminTabs.some((t) => t.key === params.get("tab"))
    ? params.get("tab")!
    : "overview";
  const storeId = params.get("store");
  const setTab = (key: string) => setParams({ tab: key });
  const [rev, setRev] = useState(0),
    [error, setError] = useState(""),
    [editing, setEditing] = useState<Plan | null | false>(false),
    [lead, setLead] = useState<Lead | null>(null),
    [search, setSearch] = useState(""),
    [action, setAction] = useState<AdminAction | null>(null),
    [pilotDays, setPilotDays] = useState("7"),
    [actionBusy, setActionBusy] = useState(false),
    [actionError, setActionError] = useState(""),
    [actionMessage, setActionMessage] = useState(""),
    [signingOut, setSigningOut] = useState(false),
    [retrying, setRetrying] = useState<string | null>(null);
  const overview = useData<{
      stores: Store[];
      invoices: Invoice[];
      outbox: { status: string; count: number }[];
      counts?: { unpaid: number; leads: number };
    }>(
      (tab === "overview" && !storeId) || (tab === "leads" && lead)
        ? "/api/admin/overview"
        : null,
      rev,
    ),
    plans = useData<{ plans: Plan[] }>(
      tab === "plans" || (tab === "overview" && storeId)
        ? "/api/admin/plans"
        : null,
      rev,
    ),
    leads = useData<{ leads: Lead[] }>(
      tab === "leads" ? "/api/admin/leads" : null,
      rev,
    ),
    outbox = useData<{
      events: {
        id: string;
        topic: string;
        status: string;
        attempts: number;
        next_attempt_at: string;
        created_at: string;
        store_name?: string | null;
      }[];
    }>(tab === "outbox" ? "/api/admin/outbox" : null, rev),
    capabilities = useData<{ email: boolean }>(
      tab === "outbox" || (tab === "overview" && !storeId)
        ? "/api/public/capabilities"
        : null,
      rev,
    );
  const emailConfigured =
    capabilities.value?.email === true &&
    !capabilities.error &&
    !capabilities.loading;
  const emailMissing =
    capabilities.value?.email === false &&
    !capabilities.error &&
    !capabilities.loading;
  const activePublicPlans = plans.value?.plans.filter(
    (p) => p.status === "active" && p.is_public && p.prices.length > 0,
  ).length;
  function openAction(kind: AdminAction["kind"], id: string) {
    setAction({ kind, id });
    setPilotDays("7");
    setActionError("");
    setActionMessage("");
  }
  async function submitAction() {
    if (!action || actionBusy || !canChangeOverview) return;
    let endpoint = "";
    let payload: { days?: number; months?: number; verified?: boolean } = {};
    if (action.kind === "pilot") {
      const days = Number(pilotDays);
      if (
        !Number.isInteger(days) ||
        days < 0 ||
        days > 90 ||
        pilotDays.trim() === ""
      ) {
        setActionError("Isi jumlah hari dari 0 sampai 90.");
        return;
      }
      endpoint = `/api/admin/stores/${action.id}/pilot`;
      payload = { days };
    } else if (action.kind === "umkm") {
      endpoint = `/api/admin/stores/${action.id}/pilot`;
      payload = { months: 6 };
    } else if (action.kind === "domain") {
      endpoint = `/api/admin/stores/${action.id}/domain`;
      payload = { verified: true };
    } else {
      endpoint = `/api/admin/invoices/${action.id}/verify`;
    }
    setActionBusy(true);
    setActionError("");
    try {
      await api(endpoint, "POST", payload);
      setAction(null);
      setActionMessage(
        action.kind === "invoice"
          ? "Pembayaran terverifikasi."
          : action.kind === "domain"
            ? "Status domain diperbarui."
            : "Akses toko diperbarui.",
      );
      setRev((r) => r + 1);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setActionBusy(false);
    }
  }
  const canChangeOverview =
    Boolean(overview.value) && !overview.loading && !overview.error;
  const storeCount = overview.value?.stores.length;
  const unpaidCount = overview.value?.counts?.unpaid;
  const leadCount = overview.value?.counts?.leads;
  const storesById = new Map(
    overview.value?.stores.map((store) => [store.id, store]),
  );
  const actionStore =
    action?.kind === "invoice"
      ? storesById.get(
          overview.value?.invoices.find((invoice) => invoice.id === action.id)
            ?.store_id || "",
        )
      : storesById.get(action?.id || "");
  const actionInvoice =
    action?.kind === "invoice"
      ? overview.value?.invoices.find((invoice) => invoice.id === action.id)
      : undefined;
  const actionTitle =
    action?.kind === "pilot"
      ? "Atur masa pilot"
      : action?.kind === "umkm"
        ? "Aktifkan program UMKM"
        : action?.kind === "domain"
          ? "Verifikasi subdomain"
          : "Verifikasi pembayaran";
  const tabError =
    tab === "overview"
      ? storeId
        ? plans.error
        : overview.error
      : tab === "plans"
        ? plans.error
        : tab === "leads"
          ? leads.error || (lead ? overview.error : "")
          : tab === "outbox"
            ? outbox.error
            : "";
  const dataLoading =
    tab === "overview"
      ? !storeId && overview.loading
      : tab === "plans"
        ? plans.loading
        : tab === "leads"
          ? leads.loading || Boolean(lead && overview.loading)
          : tab === "outbox" && outbox.loading;
  const match = (fields: (string | null | undefined)[]) =>
    fields.join(" ").toLowerCase().includes(search.toLowerCase().trim());
  const storeQueue = useAdminQueue(overview.value?.stores, search, (store) =>
    match([
      store.name,
      store.slug,
      store.status,
      label(store.status),
      store.owner_email,
      store.plan_name,
    ]),
  );
  const invoiceQueue = useAdminQueue(
    overview.value?.invoices,
    search,
    (invoice) => {
      const store = storesById.get(invoice.store_id || "");
      return match([
        invoice.invoice_number,
        invoice.status,
        label(invoice.status),
        store?.name,
        store?.slug,
        store?.owner_email,
      ]);
    },
  );
  const leadQueue = useAdminQueue(leads.value?.leads, search, (item) =>
    match([
      item.business_name,
      item.contact_name,
      item.contact_email,
      item.contact_phone,
      label(item.status),
    ]),
  );
  const outboxQueue = useAdminQueue(outbox.value?.events, search, (item) =>
    match([item.store_name, item.topic, deliveryLabel(item.status)]),
  );
  function changeTab(key: string) {
    setTab(key);
    setEditing(false);
    setLead(null);
    setError("");
    setSearch("");
    storeQueue.filter("all");
    invoiceQueue.filter("all");
    leadQueue.filter("all");
    outboxQueue.filter("all");
    setActionMessage("");
  }
  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    try {
      await signOut(requireFirebase());
      navigate("/login", { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSigningOut(false);
    }
  }
  return (
    <div className="admin-page">
      <header className="live-admin-head">
        <Link className="admin-brand" to="/">
          <img src="/favicon-32x32.png" alt="" />
          <span>
            nalaro store<small>ADMIN CONSOLE</small>
          </span>
        </Link>
        <div className="admin-header-actions">
          <Link
            to="/app"
            className="admin-merchant-link"
            aria-label="Workspace seller"
          >
            <Icon name="box" size={18} />
            <span>Workspace seller</span>
            <Icon name="arrow-up-right" size={15} />
          </Link>
          <button
            type="button"
            className="admin-merchant-link admin-logout"
            aria-label="Keluar dari admin"
            title="Keluar dari akun"
            disabled={signingOut}
            onClick={() => void logout()}
          >
            <Icon name="logout" size={18} />
            <span>{signingOut ? "Keluar…" : "Keluar"}</span>
          </button>
        </div>
      </header>
      <main className="shell admin-main">
        <div className="admin-intro">
          <span className="admin-eyebrow">PENGELOLAAN PLATFORM</span>
          <div className="admin-intro-row">
            <div>
              <h1>
                {storeId
                  ? "Kelola toko"
                  : tab === "overview"
                    ? "Ringkasan platform"
                    : adminTabs.find((t) => t.key === tab)?.label}
              </h1>
              <p>
                {tab === "overview"
                  ? "Tinjau toko, akses langganan, dan aktivitas yang perlu ditangani."
                  : tab === "plans"
                    ? "Atur harga, fitur, serta paket publik dan program internal."
                    : tab === "policy"
                      ? "Tentukan instruksi pembayaran dan aturan langganan."
                      : tab === "leads"
                        ? "Tinjau pengajuan dan tindak lanjuti calon peserta."
                        : "Pantau status pengiriman dan tangani notifikasi gagal."}
              </p>
            </div>
            <button
              className="admin-refresh"
              title="Muat ulang data"
              aria-label="Muat ulang data"
              disabled={
                dataLoading ||
                editing !== false ||
                Boolean(lead) ||
                actionBusy ||
                retrying !== null
              }
              onClick={() => {
                setActionMessage("");
                setError("");
                setRev((r) => r + 1);
              }}
            >
              <Icon name="refresh" size={18} /> <span>Segarkan</span>
            </button>
          </div>
        </div>
        {tab === "overview" && !storeId && (
          <div className="admin-kpis" aria-label="Ringkasan platform">
            <div className="admin-kpi">
              <div className="admin-kpi-head">
                <span>Total toko</span>
                <Icon name="box" size={19} />
              </div>
              <strong>{storeCount ?? "—"}</strong>
              <small>Toko dalam pengelolaan</small>
            </div>
            <div className="admin-kpi">
              <div className="admin-kpi-head">
                <span>Tagihan menunggu</span>
                <Icon name="credit-card" size={19} />
              </div>
              <strong>{unpaidCount ?? "—"}</strong>
              <small>Perlu pemeriksaan pembayaran</small>
            </div>
            <div className="admin-kpi">
              <div className="admin-kpi-head">
                <span>Pengajuan masuk</span>
                <Icon name="file" size={19} />
              </div>
              <strong>{leadCount ?? "—"}</strong>
              <small>Prospek & program UMKM</small>
            </div>
          </div>
        )}
        <div
          className="work-tabbar admin-tabs"
          role="tablist"
          aria-label="Menu admin"
        >
          {adminTabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={tab === item.key ? "active" : ""}
              onClick={() => changeTab(item.key)}
            >
              <Icon name={item.icon} size={17} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        {(error || tabError) && (
          <div className="live-error admin-load-error" role="alert">
            <p>{error || tabError}</p>
            {tabError && (
              <button type="button" onClick={() => setRev((r) => r + 1)}>
                Coba lagi
              </button>
            )}
          </div>
        )}
        {actionMessage && (
          <p className="admin-success" role="status">
            {actionMessage}
          </p>
        )}
        {tab === "overview" && storeId && (
          <AdminStore
            key={storeId}
            sid={storeId}
            plans={plans.value?.plans || []}
            plansLoading={plans.loading || Boolean(plans.error)}
            revision={rev}
            back={() => setParams({ tab: "overview" })}
            changed={() => setRev((r) => r + 1)}
          />
        )}
        {tab === "overview" &&
          !storeId &&
          !overview.value &&
          !overview.error && (
            <div className="admin-panel admin-empty" role="status">
              Memuat data platform…
            </div>
          )}
        {tab === "overview" && !storeId && overview.value && (
          <div className="admin-overview" aria-busy={overview.loading}>
            <div className="admin-overview-toolbar">
              <div>
                <h2>Aktivitas operasional</h2>
                <p>Informasi dan tindakan penting untuk mengelola platform.</p>
              </div>
              <label className="admin-search">
                <Icon name="search" size={18} />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari toko atau invoice"
                  aria-label="Cari toko atau invoice"
                />
              </label>
            </div>
            <nav
              className="admin-overview-jump"
              aria-label="Pintasan operasional"
            >
              <a href="#admin-stores-heading">Daftar toko</a>
              <a
                href="#admin-invoices-heading"
                onClick={() => invoiceQueue.filter("attention")}
              >
                Tagihan menunggu ({unpaidCount ?? "—"})
              </a>
              <a href="#admin-delivery-heading">Pengiriman email</a>
            </nav>
            <section
              className="admin-panel"
              aria-labelledby="admin-stores-heading"
            >
              <header className="admin-panel-heading">
                <div className="admin-section-title">
                  <Icon name="box" size={19} />
                  <h3 id="admin-stores-heading">Toko terdaftar</h3>
                </div>
                <span>{storeQueue.total} toko</span>
              </header>
              <AdminQueueControls
                name="toko"
                filters={queueFilters.stores}
                queue={storeQueue}
              />
              {storeQueue.visible.length ? (
                <div className="admin-records">
                  {storeQueue.visible.map((store) => (
                    <article className="admin-record" key={store.id}>
                      <div className="admin-record-main">
                        <div className="admin-record-identity">
                          <strong>{store.name}</strong>
                          <span>
                            {store.slug} · {store.owner_email}
                          </span>
                          <span>
                            {store.plan_name || "Belum ada paket aktif"}
                          </span>
                        </div>
                        <span
                          className="admin-record-status"
                          data-status={store.status}
                        >
                          {label(store.status)}
                        </span>
                      </div>
                      {store.pilot_until && (
                        <p className="admin-record-note">
                          Pilot sampai{" "}
                          {new Date(store.pilot_until).toLocaleDateString(
                            "id-ID",
                          )}
                        </p>
                      )}
                      <div className="admin-record-actions">
                        <button
                          className="admin-action-primary"
                          onClick={() => {
                            setActionMessage("");
                            setParams({ tab: "overview", store: store.id });
                          }}
                        >
                          <Icon name="settings" size={16} /> Kelola toko
                        </button>
                        <Link
                          to={`/preview/${store.id}?adminStore=${store.id}`}
                        >
                          <Icon name="eye" size={16} /> Pratinjau
                        </Link>
                        <button
                          disabled={!canChangeOverview}
                          onClick={() => openAction("pilot", store.id)}
                        >
                          Atur pilot
                        </button>
                        <button
                          disabled={
                            !canChangeOverview ||
                            Boolean(store.umkm_activated_at)
                          }
                          onClick={() => openAction("umkm", store.id)}
                        >
                          {store.umkm_activated_at
                            ? "UMKM sudah diberikan"
                            : "UMKM 6 bulan"}
                        </button>
                        <button
                          disabled={!canChangeOverview}
                          onClick={() => openAction("domain", store.id)}
                        >
                          Verifikasi domain
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="admin-empty">
                  <Icon name="box" size={27} />
                  <strong>
                    {search.trim() || storeQueue.status !== "all"
                      ? "Tidak ada toko yang cocok"
                      : "Belum ada toko terdaftar"}
                  </strong>
                  <p>
                    {search.trim() || storeQueue.status !== "all"
                      ? "Ubah kata pencarian atau filter status."
                      : "Toko yang dibuat seller akan muncul dan bisa dikelola di sini."}
                  </p>
                </div>
              )}
              <AdminQueuePages name="toko" queue={storeQueue} />
            </section>
            <section
              className="admin-panel"
              aria-labelledby="admin-invoices-heading"
            >
              <header className="admin-panel-heading">
                <div className="admin-section-title">
                  <Icon name="credit-card" size={19} />
                  <h3 id="admin-invoices-heading">Invoice langganan</h3>
                </div>
                <span>{invoiceQueue.total} invoice</span>
              </header>
              {overview.value.invoices.length === 200 && (
                <p className="admin-list-note">
                  Maksimal 200 invoice terbaru ditampilkan, tagihan menunggu
                  diprioritaskan.
                </p>
              )}
              <AdminQueueControls
                name="invoice"
                filters={queueFilters.invoices}
                queue={invoiceQueue}
              />
              {invoiceQueue.visible.length ? (
                <div className="admin-records">
                  {invoiceQueue.visible.map((invoice) => (
                    <article className="admin-record" key={invoice.id}>
                      <div className="admin-record-main">
                        <div className="admin-record-identity">
                          <strong>{invoice.invoice_number}</strong>
                          <span>{rupiah(invoice.amount_idr)}</span>
                          <span>
                            {storesById.get(invoice.store_id || "")?.name ||
                              "Toko tidak ditemukan"}
                          </span>
                          <span>
                            {new Date(invoice.period_start).toLocaleDateString(
                              "id-ID",
                            )}{" "}
                            –{" "}
                            {new Date(invoice.period_end).toLocaleDateString(
                              "id-ID",
                            )}
                          </span>
                        </div>
                        <span
                          className="admin-record-status"
                          data-status={invoice.status}
                        >
                          {label(invoice.status)}
                        </span>
                      </div>
                      {["unpaid", "overdue"].includes(invoice.status) && (
                        <div className="admin-record-actions">
                          <button
                            className="admin-action-primary"
                            disabled={!canChangeOverview}
                            onClick={() => openAction("invoice", invoice.id)}
                          >
                            <Icon name="check" size={16} /> Verifikasi
                            pembayaran
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="admin-empty">
                  <Icon name="file" size={27} />
                  <strong>
                    {search.trim() || invoiceQueue.status !== "all"
                      ? "Invoice tidak ditemukan"
                      : "Belum ada invoice langganan"}
                  </strong>
                  <p>
                    {search.trim() || invoiceQueue.status !== "all"
                      ? "Ubah kata pencarian atau filter status."
                      : "Tagihan berlangganan akan terlihat setelah dibuat."}
                  </p>
                </div>
              )}
              <AdminQueuePages name="invoice" queue={invoiceQueue} />
            </section>
            <section
              className="admin-panel"
              aria-labelledby="admin-delivery-heading"
            >
              <header className="admin-panel-heading">
                <div className="admin-section-title">
                  <Icon name="mail" size={19} />
                  <h3 id="admin-delivery-heading">Pengiriman email</h3>
                </div>
              </header>
              {emailMissing && (
                <div className="admin-readiness-note">
                  <strong>Pengiriman email belum dikonfigurasi</strong>
                  <p>
                    Notifikasi yang menunggu tetap di antrean sampai layanan
                    pengiriman tersedia.
                  </p>
                  <button type="button" onClick={() => changeTab("outbox")}>
                    Buka antrean
                  </button>
                </div>
              )}
              {capabilities.error && (
                <p className="admin-list-note">
                  Status layanan pengiriman belum dapat diperiksa. Segarkan
                  untuk memuat ulang.
                </p>
              )}
              {overview.value?.outbox.length ? (
                <div className="admin-delivery-stats">
                  {overview.value.outbox.map((o) => (
                    <div key={o.status}>
                      <span>{deliveryLabel(o.status)}</span>
                      <strong>{o.count}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="admin-empty">
                  <Icon name="mail" size={27} />
                  <strong>Belum ada aktivitas email</strong>
                  <p>Ringkasan pengiriman muncul saat notifikasi diproses.</p>
                </div>
              )}
            </section>
          </div>
        )}
        {tab === "plans" &&
          (editing !== false ? (
            <PlanEditor
              plan={editing}
              done={() => {
                setEditing(false);
                setRev((r) => r + 1);
              }}
            />
          ) : (
            <>
              <div className="workspace-heading">
                <h2>Paket yang kamu tentukan</h2>
                <button
                  className="button button-dark"
                  onClick={() => setEditing(null)}
                >
                  Buat paket
                </button>
              </div>
              {!plans.value && !plans.error && (
                <div className="admin-panel admin-empty" role="status">
                  Memuat paket…
                </div>
              )}
              {plans.value && !plans.value.plans.length && (
                <div className="admin-panel admin-empty">
                  <Icon name="credit-card" size={27} />
                  <strong>Belum ada paket</strong>
                  <p>Buat paket untuk mengatur harga dan akses toko.</p>
                </div>
              )}
              {plans.value && !plans.loading && !plans.error && (
                <div
                  className="admin-readiness-note"
                  data-ready={Boolean(activePublicPlans)}
                >
                  <strong>
                    {activePublicPlans
                      ? `${activePublicPlans} paket publik aktif`
                      : "Belum ada paket publik aktif"}
                  </strong>
                  <p>
                    {activePublicPlans
                      ? "Paket publik aktif dengan harga akan muncul di halaman penawaran. Paket internal hanya dapat diberikan oleh admin."
                      : "Buat atau edit paket, tentukan harga bulanan atau tahunan, pilih status Aktif, lalu centang Tampilkan di halaman paket. Paket internal tetap dapat diberikan melalui Kelola toko."}
                  </p>
                </div>
              )}
              <div className="plan-list" aria-busy={plans.loading}>
                {plans.value?.plans.map((p) => (
                  <article key={p.id}>
                    <h2>{p.name}</h2>
                    <p>
                      {label(p.status)} ·{" "}
                      {p.is_public
                        ? p.status === "active" && p.prices.length
                          ? "Publik"
                          : "Publik, belum tampil"
                        : "Internal"}
                    </p>
                    {p.prices.map((pr, i) => (
                      <p key={i}>
                        {rupiah(pr.amount_idr)} / {label(pr.billing_interval)}
                      </p>
                    ))}
                    <button
                      className="button button-dark"
                      disabled={plans.loading || Boolean(plans.error)}
                      onClick={() => setEditing(p)}
                    >
                      Edit paket
                    </button>
                  </article>
                ))}
              </div>
            </>
          ))}
        {tab === "policy" && <BillingPolicy revision={rev} />}
        {tab === "outbox" && (
          <>
            <h2>Antrean notifikasi</h2>
            <p>
              Notifikasi gagal dapat dicoba ulang setelah konfigurasi pengiriman
              diperiksa.
            </p>
            {emailMissing && (
              <div className="admin-readiness-note" role="status">
                <strong>Pengiriman email belum dikonfigurasi</strong>
                <p>
                  Notifikasi tidak akan terkirim hingga layanan pengiriman
                  diaktifkan. Siapkan layanan, verifikasi pengirim, lalu
                  segarkan halaman sebelum mencoba ulang.
                </p>
              </div>
            )}
            {!emailConfigured && !emailMissing && (
              <div className="admin-readiness-note" role="status">
                <strong>
                  {capabilities.loading
                    ? "Memeriksa layanan pengiriman…"
                    : "Status layanan pengiriman belum diketahui"}
                </strong>
                <p>Coba muat ulang sebelum mengirim ulang notifikasi.</p>
              </div>
            )}
            {!!emailConfigured && (
              <div className="admin-readiness-note" data-ready="true">
                <strong>Layanan pengiriman terpasang</strong>
                <p>
                  Periksa antrean dan hasil percobaan untuk memastikan email
                  berhasil terkirim.
                </p>
              </div>
            )}
            {!outbox.value && !outbox.error && (
              <div className="admin-panel admin-empty" role="status">
                Memuat notifikasi…
              </div>
            )}
            {outbox.value && !outbox.value.events.length && (
              <div className="admin-panel admin-empty">
                <Icon name="mail" size={27} />
                <strong>Tidak ada notifikasi yang menunggu</strong>
                <p>Notifikasi gagal dan dalam antrean akan tampil di sini.</p>
              </div>
            )}
            {outbox.value?.events.length === 100 && (
              <p className="admin-list-note">
                Maksimal 100 notifikasi, yang gagal diprioritaskan.
              </p>
            )}
            {!!outbox.value?.events.length && (
              <div className="admin-panel" aria-busy={outbox.loading}>
                <AdminQueueControls
                  name="notifikasi"
                  filters={queueFilters.outbox}
                  queue={outboxQueue}
                >
                  <label className="admin-search">
                    <Icon name="search" size={18} />
                    <input
                      type="search"
                      aria-label="Cari notifikasi"
                      placeholder="Cari toko atau jenis notifikasi"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                </AdminQueueControls>
                {!outboxQueue.visible.length && (
                  <div className="admin-empty">
                    <strong>Notifikasi tidak ditemukan</strong>
                    <p>Ubah kata pencarian atau filter status.</p>
                  </div>
                )}
                {outboxQueue.visible.map((event) => (
                  <article key={event.id} className="admin-record">
                    <div className="admin-record-main">
                      <div className="admin-record-identity">
                        <strong>
                          {event.store_name || "Notifikasi platform"}
                        </strong>
                        <span>
                          {event.topic === "email" ? "Email" : event.topic} ·{" "}
                          {event.attempts} percobaan
                        </span>
                        <span>
                          Dibuat{" "}
                          {new Date(event.created_at).toLocaleString("id-ID")}
                        </span>
                        {event.status === "pending" && (
                          <span>
                            Jadwal berikutnya{" "}
                            {new Date(event.next_attempt_at).toLocaleString(
                              "id-ID",
                            )}
                          </span>
                        )}
                      </div>
                      <span
                        className="admin-record-status"
                        data-status={event.status}
                      >
                        {deliveryLabel(event.status)}
                      </span>
                    </div>
                    {event.status === "failed" && (
                      <div className="admin-record-actions">
                        <button
                          type="button"
                          disabled={
                            !emailConfigured ||
                            retrying !== null ||
                            outbox.loading ||
                            Boolean(outbox.error)
                          }
                          onClick={async () => {
                            if (retrying || !emailConfigured) return;
                            setRetrying(event.id);
                            setError("");
                            setActionMessage("");
                            try {
                              await api(
                                `/api/admin/outbox/${event.id}/retry`,
                                "POST",
                                {},
                              );
                              setActionMessage(
                                "Notifikasi masuk kembali ke antrean.",
                              );
                              setRev((r) => r + 1);
                            } catch (e) {
                              setError((e as Error).message);
                            } finally {
                              setRetrying(null);
                            }
                          }}
                        >
                          {retrying === event.id
                            ? "Memproses…"
                            : !emailConfigured
                              ? "Pengiriman belum siap"
                              : "Coba kirim ulang"}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
                <AdminQueuePages name="notifikasi" queue={outboxQueue} />
              </div>
            )}
          </>
        )}
        {tab === "leads" &&
          (lead ? (
            <LeadEditor
              lead={lead}
              stores={overview.value?.stores || []}
              storesReady={
                Boolean(overview.value) && !overview.loading && !overview.error
              }
              done={() => {
                setLead(null);
                setRev((r) => r + 1);
              }}
            />
          ) : (
            <>
              {!leads.value && !leads.error && (
                <div className="admin-panel admin-empty" role="status">
                  Memuat pengajuan…
                </div>
              )}
              {leads.value && !leads.value.leads.length && (
                <div className="admin-panel admin-empty">
                  <Icon name="file" size={27} />
                  <strong>Belum ada pengajuan</strong>
                  <p>
                    Pengajuan UMKM dan prospek proyek akan muncul di halaman
                    ini.
                  </p>
                </div>
              )}
              {leads.value?.leads.length === 200 && (
                <p className="admin-list-note">
                  Maksimal 200 pengajuan, yang baru dan sedang ditinjau
                  diprioritaskan.
                </p>
              )}
              {!!leads.value?.leads.length && (
                <div className="admin-panel" aria-busy={leads.loading}>
                  <AdminQueueControls
                    name="pengajuan"
                    filters={queueFilters.leads}
                    queue={leadQueue}
                  >
                    <label className="admin-search">
                      <Icon name="search" size={18} />
                      <input
                        type="search"
                        aria-label="Cari pengajuan"
                        value={search}
                        placeholder="Cari usaha atau kontak"
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                  </AdminQueueControls>
                  {!leadQueue.visible.length && (
                    <div className="admin-empty">
                      <strong>Pengajuan tidak ditemukan</strong>
                      <p>Ubah kata pencarian atau filter status.</p>
                    </div>
                  )}
                  {leadQueue.visible.map((l) => (
                    <article className="admin-record" key={l.id}>
                      <div className="admin-record-main">
                        <div className="admin-record-identity">
                          <strong>{l.business_name}</strong>
                          <span>
                            {l.contact_name} ·{" "}
                            {l.project_brief.startsWith(
                              "[PENGAJUAN PROGRAM UMKM",
                            )
                              ? "Program UMKM"
                              : "Arsip prospek custom"}
                          </span>
                        </div>
                        <span
                          className="admin-record-status"
                          data-status={l.status}
                        >
                          {label(l.status)}
                        </span>
                      </div>
                      <div className="admin-record-actions">
                        <button
                          type="button"
                          className="admin-action-primary"
                          disabled={leads.loading || Boolean(leads.error)}
                          onClick={() => setLead(l)}
                        >
                          Tinjau pengajuan
                        </button>
                      </div>
                    </article>
                  ))}
                  <AdminQueuePages name="pengajuan" queue={leadQueue} />
                </div>
              )}
            </>
          ))}
      </main>
      {action && (
        <AdminModal
          title={actionTitle}
          busy={actionBusy}
          close={() => setAction(null)}
        >
          {actionStore && (
            <div className="admin-action-target">
              <strong>{actionStore.name}</strong>
              <span>{actionStore.slug}</span>
              {actionInvoice && (
                <>
                  <span>{actionInvoice.invoice_number}</span>
                  <strong>{rupiah(actionInvoice.amount_idr)}</strong>
                </>
              )}
              {!actionInvoice && actionStore.plan_name && (
                <span>Paket aktif: {actionStore.plan_name}</span>
              )}
            </div>
          )}
          <p>
            {action.kind === "pilot"
              ? "Tentukan jumlah hari akses pilot. Jika lebih dari 0 hari, paket dan tagihan belum lunas sebelumnya dibatalkan. Gunakan 0 hari untuk mengakhiri akses pilot."
              : action.kind === "umkm"
                ? "Pastikan peserta sudah ditinjau dan disetujui. Akses gratis enam bulan menggantikan paket dan membatalkan tagihan belum lunas sebelumnya."
                : action.kind === "domain"
                  ? "Lanjutkan hanya jika DNS, route Worker, dan sertifikat HTTPS telah diuji."
                  : "Lanjutkan hanya jika dana pembayaran invoice di atas telah diterima dan diperiksa."}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitAction();
            }}
          >
            {action.kind === "pilot" && (
              <label className="admin-dialog-input">
                Lama pilot (hari)
                <input
                  type="number"
                  min={0}
                  max={90}
                  step={1}
                  required
                  inputMode="numeric"
                  value={pilotDays}
                  onChange={(e) => setPilotDays(e.target.value)}
                />
              </label>
            )}
            {actionError && (
              <p className="live-error" role="alert">
                {actionError}
              </p>
            )}
            <div className="admin-dialog-actions">
              <button
                type="button"
                className="admin-dialog-cancel"
                onClick={() => setAction(null)}
                disabled={actionBusy}
              >
                Batal
              </button>
              <button
                type="submit"
                className="admin-dialog-submit"
                disabled={actionBusy || !canChangeOverview}
              >
                {actionBusy
                  ? "Memproses…"
                  : action.kind === "pilot"
                    ? "Simpan perubahan"
                    : action.kind === "umkm"
                      ? "Aktifkan akses"
                      : "Ya, verifikasi"}
              </button>
            </div>
          </form>
        </AdminModal>
      )}
      <nav className="admin-mobile-nav" aria-label="Navigasi admin mobile">
        {adminTabs.map((item) => (
          <button
            type="button"
            key={item.key}
            className={tab === item.key ? "active" : ""}
            aria-current={tab === item.key ? "page" : undefined}
            onClick={() => changeTab(item.key)}
          >
            <Icon name={item.icon} size={21} />
            <span>{item.short}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
function PlanEditor({ plan, done }: { plan: Plan | null; done: () => void }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [code, setCode] = useState(plan?.code || ""),
    [manualCode, setManualCode] = useState(Boolean(plan));
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const prices = (["monthly", "yearly"] as const)
      .filter((k) => f.get(k) !== "")
      .map((k) => ({ billing_interval: k, amount_idr: Number(f.get(k)) }));
    if (!prices.length) {
      setError(
        "Isi minimal satu harga bulanan atau tahunan. Gunakan 0 untuk paket gratis.",
      );
      setBusy(false);
      return;
    }
    const entitlements = [
      "storefront",
      "products",
      "orders",
      "media_bytes",
    ].map((k) => ({
      feature_code: k,
      allowed: f.has("allow_" + k),
      limit_value:
        k === "storefront" || f.get(k) === ""
          ? null
          : Math.round(
              Number(f.get(k)) * (k === "media_bytes" ? 1_000_000 : 1),
            ),
    }));
    try {
      await api(
        "/api/admin/plans" + (plan ? "/" + plan.id : ""),
        plan ? "PUT" : "POST",
        {
          code: normalizePlanCode(String(f.get("code") || f.get("name"))),
          name: f.get("name"),
          description: f.get("description"),
          status: f.get("status"),
          is_public: f.has("public"),
          sort_order: Number(f.get("sort")),
          prices,
          entitlements,
        },
      );
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="back-link" onClick={done}>
        ← Kembali ke paket
      </button>
      <h2>{plan ? "Edit paket" : "Buat paket"}</h2>
      <form className="live-form live-editor admin-plan-editor" onSubmit={save}>
        <label>
          Nama paket
          <input
            required
            minLength={2}
            maxLength={100}
            name="name"
            defaultValue={plan?.name}
            onChange={(e) => {
              if (!manualCode) setCode(normalizePlanCode(e.target.value));
            }}
            placeholder="Contoh: Bisnis Bulanan"
          />
        </label>
        <label>
          Kode paket
          <input
            required
            name="code"
            aria-label="Kode paket"
            minLength={2}
            maxLength={40}
            value={code}
            onChange={(e) => {
              setManualCode(true);
              setCode(
                e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
              );
            }}
            onBlur={() => setCode(normalizePlanCode(code))}
            placeholder="bisnis-bulanan"
          />
          <small>
            Dibuat otomatis dari nama paket. Gunakan huruf kecil, angka, dan
            tanda hubung.
          </small>
        </label>
        <label>
          Deskripsi
          <textarea name="description" defaultValue={plan?.description} />
        </label>
        <div className="form-two">
          {[
            ["monthly", "Harga bulanan (Rp)"],
            ["yearly", "Harga tahunan (Rp)"],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                name={key}
                type="number"
                min={0}
                max={1000000000}
                defaultValue={
                  plan?.prices.find((p) => p.billing_interval === key)
                    ?.amount_idr ?? ""
                }
              />
            </label>
          ))}
        </div>
        <p>
          Minimal satu harga. Harga baru berlaku untuk langganan baru; invoice
          lama mempertahankan harga yang disepakati.
        </p>
        <h3>Fitur yang tersedia</h3>
        {[
          ["storefront", "Etalase toko"],
          ["products", "Kelola produk"],
          ["orders", "Terima pesanan"],
          ["media_bytes", "Unggah gambar"],
        ].map(([key, title]) => (
          <label className="check-label" key={key}>
            <input
              name={"allow_" + key}
              type="checkbox"
              defaultChecked={
                plan?.entitlements.find((e) => e.feature_code === key)
                  ?.allowed ?? true
              }
            />
            {title}
          </label>
        ))}
        <h3>Batas penggunaan</h3>
        {[
          ["products", "Jumlah produk"],
          ["orders", "Pesanan per bulan (periode UTC)"],
          ["media_bytes", "Unggahan gambar per bulan (MB)"],
        ].map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              name={key}
              aria-label={label}
              type="number"
              min={0}
              step={key === "media_bytes" ? 0.001 : 1}
              max={key === "media_bytes" ? 1000 : 1000000000}
              defaultValue={
                plan?.entitlements.find((e) => e.feature_code === key)
                  ?.limit_value != null
                  ? Number(
                      plan.entitlements.find((e) => e.feature_code === key)!
                        .limit_value,
                    ) / (key === "media_bytes" ? 1_000_000 : 1)
                  : ""
              }
            />
            <small>Kosongkan untuk tidak membatasi fitur.</small>
          </label>
        ))}
        <label>
          Status
          <select name="status" defaultValue={plan?.status || "active"}>
            <option value="draft">Draft</option>
            <option value="active">Aktif</option>
            <option value="archived">Arsip</option>
          </select>
        </label>
        <label className="check-label">
          <input
            name="public"
            type="checkbox"
            defaultChecked={plan?.is_public}
          />{" "}
          Tampilkan di halaman paket
        </label>
        <p className="admin-record-note">
          Matikan opsi ini untuk paket internal atau program khusus. Paket
          internal tetap dapat diberikan melalui Kelola toko.
        </p>
        <label>
          Urutan
          <input
            name="sort"
            type="number"
            min={0}
            defaultValue={plan?.sort_order || 0}
          />
        </label>
        {error && (
          <p role="alert" className="live-error">
            {error}
          </p>
        )}
        <button className="button button-dark" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan paket"}
        </button>
      </form>
    </>
  );
}
function LeadEditor({
  lead: l,
  done,
  stores,
  storesReady,
}: {
  lead: Lead;
  done: () => void;
  stores: Store[];
  storesReady: boolean;
}) {
  const program = l.project_brief.startsWith("[PENGAJUAN PROGRAM UMKM");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      if (busy || (program && !storesReady)) return;
      setBusy(true);
      setError("");
      await api("/api/admin/leads/" + l.id, "PUT", {
        store_id: program ? f.get("store") || null : l.store_id || null,
        status: f.get("status"),
        source_ownership: program
          ? l.source_ownership
          : f.get("ownership") || "pending",
        contract_terms: program ? l.contract_terms : f.get("terms") || "",
        reusable_modules: program ? l.reusable_modules : f.get("modules") || "",
        quote_idr: program
          ? l.quote_idr
          : !f.get("quote")
            ? null
            : Number(f.get("quote")),
        delivery_status: program
          ? l.delivery_status
          : f.get("delivery") || "not_started",
      });
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button className="back-link" onClick={done}>
        ← Kembali ke pengajuan
      </button>
      <h2>{l.business_name}</h2>
      <p>
        {l.contact_name} · {l.contact_email} · {l.contact_phone}
      </p>
      <p className="pre-line">{l.project_brief}</p>
      <form className="live-form live-editor" onSubmit={save}>
        <label>
          {program ? "Status pengajuan" : "Tahap proyek"}
          <select name="status" defaultValue={l.status}>
            {[
              "new",
              "reviewing",
              "quoted",
              "accepted",
              "declined",
              "closed",
            ].map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        {program ? (
          <>
            <label>
              Toko peserta
              <select
                key={storesReady ? "ready" : "loading"}
                name="store"
                defaultValue={l.store_id || ""}
                disabled={!storesReady}
              >
                <option value="">
                  {storesReady ? "Belum membuat toko" : "Memuat daftar toko…"}
                </option>
                {stores.map((s) => (
                  <option value={s.id} key={s.id}>
                    {s.name} · {s.owner_email}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Jika disetujui dan toko dipilih, akses UMKM enam bulan diberikan
              satu kali dan menggantikan paket lama beserta tagihan belum lunas.
              Jika peserta belum membuat toko, simpan persetujuan lalu hubungkan
              tokonya saat sudah tersedia.
            </p>
          </>
        ) : (
          <>
            <label>
              Nilai penawaran (Rp)
              <input
                name="quote"
                type="number"
                min={0}
                defaultValue={l.quote_idr ?? ""}
              />
            </label>
            <label>
              Kepemilikan source
              <select name="ownership" defaultValue={l.source_ownership}>
                {[
                  ["pending", "Belum disepakati"],
                  ["nalaro_license", "Lisensi Nalaro"],
                  ["client_owned", "Milik klien"],
                  ["mixed", "Campuran sesuai kontrak"],
                ].map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Modul yang digunakan ulang
              <textarea name="modules" defaultValue={l.reusable_modules} />
            </label>
            <label>
              Ruang lingkup, lisensi, hosting & dukungan
              <textarea name="terms" rows={6} defaultValue={l.contract_terms} />
            </label>
            <label>
              Implementasi / serah terima
              <select name="delivery" defaultValue={l.delivery_status}>
                {["not_started", "in_progress", "review", "delivered"].map(
                  (s) => (
                    <option key={s} value={s}>
                      {label(s)}
                    </option>
                  ),
                )}
              </select>
            </label>
          </>
        )}
        {error && (
          <p className="live-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="button button-dark"
          disabled={busy || (program && !storesReady)}
        >
          {busy ? "Menyimpan…" : program ? "Simpan pengajuan" : "Simpan proyek"}
        </button>
      </form>
    </>
  );
}
function BillingPolicy({ revision }: { revision: number }) {
  const { value, error, loading } = useData<{
    settings: {
      billing_instructions: string;
      trial_days: number;
      grace_days: number;
    };
  }>("/api/admin/billing-settings", revision);
  const [message, setMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || loading) return;
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setMessage("");
    setSaveError("");
    try {
      await api("/api/admin/billing-settings", "PUT", {
        billing_instructions: f.get("instructions"),
        trial_days: Number(f.get("trial")),
        grace_days: Number(f.get("grace")),
      });
      setMessage("Kebijakan billing disimpan.");
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h2>Pembayaran & masa tenggang</h2>
      <p>
        Berlaku bagi langganan baru. Invoice toko dan pembayaran pelanggan toko
        tetap terpisah.
      </p>
      {error && (
        <p role="alert" className="live-error">
          {error}
        </p>
      )}
      {loading && (
        <div className="admin-panel admin-empty" role="status">
          Memuat kebijakan billing…
        </div>
      )}
      {value && !loading && !error && (
        <form key={revision} className="live-form live-editor" onSubmit={save}>
          <label>
            Rekening / instruksi pembayaran Nalaro
            <textarea
              required
              name="instructions"
              minLength={10}
              rows={5}
              defaultValue={value.settings.billing_instructions}
            />
          </label>
          <input type="hidden" name="trial" value={value.settings.trial_days} />
          <p>
            Akses percobaan diberikan secara khusus melalui Atur pilot atau
            program UMKM di halaman toko. Paket berbayar aktif setelah
            pembayaran diverifikasi.
          </p>
          <label>
            Masa tenggang (hari)
            <input
              required
              type="number"
              min={0}
              max={30}
              name="grace"
              defaultValue={value.settings.grace_days}
            />
          </label>
          {message && (
            <p role="status" className="admin-success">
              {message}
            </p>
          )}
          {saveError && (
            <p role="alert" className="live-error">
              {saveError}
            </p>
          )}
          <button className="button button-dark" disabled={busy}>
            {busy ? "Menyimpan…" : "Simpan kebijakan"}
          </button>
        </form>
      )}
    </>
  );
}

import { combinationPhoto } from "../../shared/variants";
import { PromoBanner } from "./storefront/PromoBanner";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { useLocation, useParams } from "react-router-dom";
import { Link, useNavigate } from "./storefront/navigation";
import { MediaImage } from "../components/MediaImage";
import { Icon } from "../components/Icon";
import { StoreChat } from "./Engagement";
import { useBuyerSession } from "./BuyerAccount";
import {
  useData,
  type Store,
  type Settings,
  type Product,
  type Variant,
} from "./api";
import {
  CartToast,
  StoreDialog,
  StoreSkeleton,
  type CartNotice,
} from "./storefront/Commerce";
import { StoreCatalog, CategoryRail } from "./storefront/Catalog";
import {
  ProductTile,
  QuickAddSheet,
  StoreProduct,
  type ProductActions,
} from "./storefront/Products";
import { StoreCart } from "./storefront/Cart";
import { StoreCheckout } from "./storefront/Checkout";
import { StoreTracking } from "./storefront/Tracking";
import type { StorefrontDemo } from "./storefront/demo-types";
import {
  accentForeground,
  addToCart,
  available,
  directCheckoutSelection,
  readCart,
  type CartLine,
} from "./storefront/model";
import "./storefront/storefront.css";
import "./storefront/market.css";
import "./storefront/theme.css";
import {themeKeys, themeKey} from "../../shared/store-themes";
import {themes,preset,savedLook,previewLook} from "./storefront/themes";
const AuthDrawer = lazy(() =>
  import("./Auth").then((m) => ({ default: m.AuthDrawer })),
);

export function LiveStore({
  hostname = false,
  preview = false,
  demo,
}: {
  hostname?: boolean;
  preview?: boolean;
  demo?: StorefrontDemo;
}) {
  const params = useParams(),
    location = useLocation(),
    navigate = useNavigate(),
    session = useBuyerSession();
  const buyer = demo ? null : session;
  const slug = params.slug || "",
    base =
      demo?.base ||
      (preview ? "/preview/" + params.sid : hostname ? "" : "/s/" + slug);
  const endpoint = demo
    ? demo.base + "/local"
    : preview
      ? `/api/merchant/stores/${params.sid}/preview`
      : hostname
        ? "/api/public/store"
        : "/api/public/stores/" + slug;
  const path = location.pathname.slice(base.length) || "/",
    isTracking = path.startsWith("/track/");
  const [trial,setTrial]=useState(()=>demo||preview?previewLook(location.search):null);
  const [revision, setRevision] = useState(0),
    [searchOpen, setSearchOpen] = useState(false),
    [authOpen, setAuthOpen] = useState(false),
    [quickProduct, setQuickProduct] = useState<Product | null>(null);
  const [chatRequest, setChatRequest] = useState<{
    product: Product;
    key: number;
  } | null>(null);
  const remoteShop = useData<{ store: Store; settings: Settings }>(
      demo || isTracking ? null : endpoint,
      revision,
    ),
    remoteCatalog = useData<{ products: Product[] }>(
      demo || isTracking ? null : preview ? endpoint : endpoint + "/products?summary=1",
      revision,
    ),
    capabilities = useData<{
      liveCheckout: boolean;
      productChatAttachments?: boolean;
    }>(demo ? null : "/api/public/capabilities", revision);
  const shop = demo
    ? {
        value: { store: demo.store, settings: demo.settings },
        loading: false,
        error: "",
      }
    : remoteShop;
  const catalog = demo
    ? { value: { products: demo.products }, loading: false, error: "" }
    : remoteCatalog;
  const storageKey =
      "nalaro-cart-v1:" +
      window.location.hostname +
      ":" +
      (demo
        ? "demo:" + demo.store.id
        : preview
          ? "preview:" + params.sid
          : slug),
    savedKey = storageKey.replace("cart-v1", "saved-v1");
  const [lines, setLines] = useState<CartLine[]>(() => {
    try {
      return readCart(localStorage.getItem(storageKey));
    } catch {
      return [];
    }
  });
  const directSelection = directCheckoutSelection(path === "/checkout" ? location.search : "");
  const direct = directSelection.requested;
  const purchaseLines = direct
    ? directSelection.line ? [directSelection.line] : []
    : lines;
  const splitCatalog = !demo && !preview && !isTracking;
  const [stockRevision, setStockRevision] = useState(0);
  const detailSlug = path.startsWith("/product/") ? path.slice("/product/".length) : "";
  const detail = useData<{product: Product}>(
    splitCatalog && detailSlug ? endpoint + "/products?detail=" + encodeURIComponent(detailSlug) : null,
    revision + stockRevision,
  );
  const quickDetail = useData<{product: Product}>(
    splitCatalog && quickProduct ? endpoint + "/products?detail=" + encodeURIComponent(quickProduct.slug) : null,
    revision + stockRevision,
  );
  const cartIds = purchaseLines.map(line => line.variant_id)
    .filter(id => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)).sort().join(",");
  const cartDetail = useData<{products: Product[]}>(
    splitCatalog && cartIds ? endpoint + "/products?variants=" + encodeURIComponent(cartIds) : null,
    revision + stockRevision,
  );
  useEffect(() => {
    if (!splitCatalog) return;
    let refreshedAt = Date.now();
    const refresh = () => {
      if (document.visibilityState === "visible" && Date.now() - refreshedAt >= 30000) {
        refreshedAt = Date.now();
        if (detailSlug || quickProduct || cartIds) setStockRevision(value => value + 1);
        else setRevision(value => value + 1);
      }
    };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30000);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.clearInterval(interval);
    };
  }, [splitCatalog, detailSlug, quickProduct, cartIds]);
  useEffect(() => {
    if (splitCatalog && cartIds && path === "/checkout") setStockRevision(value => value + 1);
  }, [splitCatalog, cartIds, path]);

  const linesRef = useRef(lines),
    noticeId = useRef(0);
  const authReturn = useRef("store-account");
  function openAuth(source = "store-account") {
    authReturn.current = source;
    setAuthOpen(true);
  }
  function closeAuth() {
    setAuthOpen(false);
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`[data-focus-key="${authReturn.current}"]`)
        ?.focus({ preventScroll: true }),
    );
  }
  const [notice, setNotice] = useState<CartNotice | null>(null);
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(savedKey) || "[]");
      return Array.isArray(value)
        ? [
            ...new Set(
              value.filter(
                (id): id is string => typeof id === "string" && id.length < 100,
              ),
            ),
          ].slice(0, 500)
        : [];
    } catch {
      return [];
    }
  });
  function commit(next: CartLine[]) {
    linesRef.current = next;
    setLines(next);
  }
  function notify(value: Omit<CartNotice, "id">) {
    setNotice({ ...value, id: ++noticeId.current });
  }
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(lines));
    } catch {
      /* Cart remains usable without storage. */
    }
  }, [storageKey, lines]);
  useEffect(() => {
    try {
      localStorage.setItem(savedKey, JSON.stringify(saved));
    } catch {
      /* Saved products remain usable for this visit. */
    }
  }, [savedKey, saved]);
  useEffect(() => {
    document.title = shop.value?.store.name
      ? shop.value.store.name + " | Nalaro Store"
      : "Nalaro Store";
  }, [shop.value?.store.name]);
  useEffect(() => {
    setSearchOpen(false);
    setAuthOpen(false);
    setQuickProduct(null);
    setNotice(null);
    if (hostname) window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname, hostname]);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !authOpen &&
        !quickProduct &&
        !target.closest("input,textarea,select,[contenteditable]")
      ) {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [authOpen, quickProduct]);
  const all = catalog.value?.products || [];
  const purchasable = splitCatalog ? [...(cartDetail.value?.products ?? []), ...(detail.value ? [detail.value.product] : []), ...(quickDetail.value ? [quickDetail.value.product] : [])] : all;
  const items = purchaseLines.flatMap((line) => {
    const product = purchasable.find((p) =>
        p.variants.some((v) => v.id === line.variant_id),
      ),
      variant = product?.variants.find((v) => v.id === line.variant_id);
    return product && variant
      ? [
          {
            ...line,
            product,
            variant: {...variant, image_url: variant.image_url || combinationPhoto(product.variant_groups ?? [], variant.option_ids ?? [])},
            price: Number(variant.price_override_idr ?? product.price_idr),
          },
        ]
      : [];
  });
  function add(variant: Variant, q = 1) {
    const result = addToCart(linesRef.current, variant, q);
    if (!result.added) {
      notify({ text: result.error, error: true });
      return false;
    }
    commit(result.lines);
    const product = purchasable.find((p) =>
      p.variants.some((v) => v.id === variant.id),
    );
    notify({
      text: "Produk ditambahkan ke keranjang.",
      detail: `${product?.name || "Produk"} · ${variant.option_label} · ${result.added} item`,
    });
    return true;
  }
  function update(id: string, quantity: number) {
    if (!Number.isInteger(quantity) || quantity < 1) return;
    const v = purchasable.flatMap((p) => p.variants).find((v) => v.id === id),
      current = linesRef.current.find((l) => l.variant_id === id);
    if (
      !v ||
      !current ||
      (quantity > current.quantity && quantity > available(v))
    )
      return;
    commit(
      linesRef.current.map((l) =>
        l.variant_id === id ? { ...l, quantity: Math.min(99, quantity) } : l,
      ),
    );
  }
  function remove(id: string) {
    const line = linesRef.current.find((l) => l.variant_id === id),
      item = items.find((i) => i.variant_id === id);
    if (!line) return;
    commit(linesRef.current.filter((l) => l.variant_id !== id));
    notify({
      text: "Produk dihapus dari keranjang.",
      detail: item?.product.name,
      undo: () => {
        if (item) {
          const current = purchasable.flatMap((p) => p.variants).find((v) => v.id === id);
          if (current) add(current, line.quantity);
        } else
          notify({ text: "Produk ini sudah tidak tersedia.", error: true });
      },
    });
  }
  const actions: ProductActions = {
    base,
    lines,
    add,
    saved,
    toggleSaved: (id) =>
      setSaved((previous) =>
        previous.includes(id)
          ? previous.filter((x) => x !== id)
          : previous.length < 500
            ? [...previous, id]
            : previous,
      ),
  };
  function quickAdd(p: Product) {
    if (!splitCatalog && p.variants.length === 1 && !p.variant_groups?.length) add(p.variants[0]);
    else setQuickProduct(p);
  }
  const askSeller = (product: Product) => {
    setNotice(null);
    setChatRequest((previous) => ({ product, key: (previous?.key || 0) + 1 }));
  };
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") || "").trim();
    const next = new URLSearchParams();
    if (q) next.set("q", q);
    else next.delete("q");
    navigate(base + "/catalog" + (next.size ? "?" + next : ""));
    setSearchOpen(false);
  }
  if (isTracking && !demo)
    return (
      <div className="storefront live-store sf-store">
        <header className="store-header">
          <div className="store-shell sf-tracking-header">
            <Link className="store-logo" to={base + "/"}>
              Pelacakan pesanan
            </Link>
            <Link to={base + "/"}>
              Kembali ke toko <Icon name="arrow-up-right" size={17} />
            </Link>
          </div>
        </header>
        <main>
          <StoreTracking
            endpoint={endpoint}
            token={path.slice("/track/".length)}
            base={base}
          />
        </main>
      </div>
    );
  if ((shop.loading && !shop.value) || (catalog.loading && !catalog.value))
    return <StoreSkeleton product={path.startsWith("/product/")} />;
  if (!shop.value || !catalog.value)
    return (
      <main className="auth-page">
        <h1>Toko belum tersedia.</h1>
        <p role="alert">
          {shop.error || catalog.error || "Coba muat ulang halaman."}
        </p>
        <button
          className="button button-dark"
          onClick={() => setRevision((r) => r + 1)}
        >
          Coba lagi
        </button>
      </main>
    );
  const s = shop.value.settings,
    store = shop.value.store,
    count = lines.reduce((n, l) => n + l.quantity, 0);
  const look=trial??savedLook(store.theme_key,s);
  const theme=themes[look.key];
  const found = path.startsWith("/product/")
    ? splitCatalog ? detail.value?.product : all.find((p) => p.slug === detailSlug)
    : null;
  const accountURL = new URL(
    "/account",
    import.meta.env.VITE_APP_ORIGIN || "https://nalaro.store",
  ).href;
  return (
    <div
      data-theme={look.key}
      data-pattern={String(look.options.pattern)}
      data-photo={look.options.photo}
      data-compact={String(look.options.compact)}
      className={`storefront live-store sf-store ${demo ? "sf-demo-fashion" : ""} ${found ? "sf-has-buybar" : ""} ${path === "/cart" && items.length ? "sf-has-cartbar" : ""} ${path === "/checkout" ? "sf-checkout-active" : ""} ${notice ? "sf-has-toast" : ""} ${authOpen || searchOpen || quickProduct ? "sf-overlay-open" : ""}`}
      style={
        {
          "--store-accent": look.accent,
          "--store-on-accent": accentForeground(look.accent),
          "--sf-paper":theme.paper,
          "--nt-mark":theme.highlight,
          "--nt-radius":theme.radius+"px",
        } as CSSProperties
      }
    >
      <a className="sf-skip-link" href="#store-content">
        Langsung ke produk
      </a>
      {demo && (
        <div className="sf-demo-banner">
          <span>Toko demo</span>
          <select aria-label="Coba tema" value={look.key} onChange={e=>setTrial(preset(themeKey(e.target.value)))}>
          {themeKeys.map(k=><option key={k} value={k}>{themes[k].name}</option>)}
          </select>
          <Link to="/">
            Tentang Nalaro <Icon name="arrow-up-right" size={13} />
          </Link>
        </div>
      )}
      {preview && (
        <div className="preview-banner">
          Pratinjau toko · Pesanan tidak dapat dibuat di sini.{" "}
          <Link
            to={
              new URLSearchParams(location.search).get("adminStore") === params.sid
                ? `/admin?tab=overview&store=${params.sid}`
                : "/app/settings"
            }
          >
            Kembali ke pengaturan
          </Link>
        </div>
      )}
      <header className="store-header">
        <div className="store-shell store-header-inner sf-header-inner">
          <Link className="store-logo" to={base + "/"}>
            {s.logo_url ? (
              <MediaImage src={s.logo_url} alt={store.name} />
            ) : (
              store.name
            )}
          </Link>
          <button
            type="button"
            className="sf-header-search"
            aria-label="Cari produk di toko"
            onClick={() => setSearchOpen(true)}
          >
            <Icon name="search" size={20} />
            <span>Cari produk di toko ini</span>
            <kbd>/</kbd>
          </button>
          <nav className="store-account-tools" aria-label="Navigasi toko">
            <Link className="sf-header-catalog" to={base + "/catalog"}>
              Katalog
            </Link>
            <Link
              className="sf-icon-button sf-header-saved"
              to={base + "/wishlist"}
              aria-label={`Produk tersimpan ${saved.length}`}
            >
              <Icon name="heart" size={21} />
              {saved.length > 0 && (
                <span className="sf-mini-count">{saved.length}</span>
              )}
            </Link>
            {!preview &&
              (hostname ? (
                <a
                  className="sf-icon-button"
                  href={accountURL}
                  aria-label="Akun pembeli"
                >
                  <Icon name="users" />
                </a>
              ) : (
                <button
                  type="button"
                  className="sf-icon-button"
                  aria-label="Akun pembeli"
                  data-focus-key="store-account"
                  onClick={() => openAuth()}
                >
                  {buyer ? (
                    <span className="sf-avatar">
                      {(buyer.displayName || buyer.email || "A")
                        .charAt(0)
                        .toUpperCase()}
                    </span>
                  ) : (
                    <Icon name="users" />
                  )}
                </button>
              ))}
            <Link
              className="store-bag sf-icon-button"
              to={base + "/cart"}
              aria-label={`Keranjang ${count} item`}
            >
              <Icon name="bag" />
              {count > 0 && (
                <span className="sf-cart-count" key={count}>
                  {count}
                </span>
              )}
            </Link>
          </nav>
        </div>
      </header>
      <main id="store-content" tabIndex={-1}>
        {(shop.error || catalog.error) && (
          <div className="store-shell sf-stock-notice" role="alert">
            <p>Informasi toko belum berhasil diperbarui.</p>
            <button type="button" onClick={() => setRevision(value => value + 1)}>Coba lagi</button>
          </div>
        )}
        {path === "/" && (
          <div className="store-shell">
            <CategoryRail products={all} base={base} />
          </div>
        )}
        {demo && path === "/complete" ? (
          demo.completion
        ) : splitCatalog && cartIds && !cartDetail.value && ["/cart", "/checkout"].includes(path) ? (
          <section className="store-shell store-section">
            {cartDetail.error ? (
              <div className="sf-retry-state" role="alert">
                <h1>Keranjang belum dapat dimuat.</h1>
                <p>Produkmu tetap tersimpan. Periksa koneksi lalu coba lagi.</p>
                <button type="button" className="store-outline-button" onClick={() => setStockRevision(value => value + 1)}>Coba lagi</button>
              </div>
            ) : <p role="status">Memeriksa stok keranjang…</p>}
          </section>
        ) : path === "/checkout" ? (
          <StoreCheckout
            key={endpoint + (direct ? ":" + (directSelection.line?.variant_id ?? "invalid") + ":" + (directSelection.line?.quantity ?? 0) : "")}
            endpoint={endpoint}
            base={base}
            direct={direct}
            items={items}
            settings={s}
            enabled={
              !!demo || (!preview && capabilities.value?.liveCheckout === true)
            }
            demo={!!demo}
            onDemoComplete={
              demo
                ? (method) => {
                    demo.complete(items, method);
                    if (!direct) commit([]);
                    setNotice(null);
                    navigate(base + "/complete");
                  }
                : undefined
            }
            invalid={items.length !== purchaseLines.length || (direct && !directSelection.line)}
            platform={!hostname}
            onSignIn={
              !hostname && !preview
                ? () => openAuth("checkout-account")
                : undefined
            }
            onComplete={(raw) => {
              if (!direct) commit([]);
              setNotice(null);
              navigate(base + "/track/" + raw);
            }}
            stockLoading={!demo && (shop.loading || capabilities.loading || (!!cartIds && cartDetail.loading))}
            stockError={!demo ? shop.error || capabilities.error || cartDetail.error : ""}
            refresh={() => setRevision((r) => r + 1)}
          />
        ) : path === "/cart" ? (
          <StoreCart
            items={items}
            missing={items.length < lines.length}
            base={base}
            update={update}
            remove={remove}
            stockLoading={splitCatalog && !!cartIds && cartDetail.loading}
            stockError={splitCatalog ? cartDetail.error : ""}
            refresh={() => setStockRevision(value => value + 1)}
            removeMissing={() =>
              commit(
                linesRef.current.filter((l) =>
                  items.some((i) => i.variant_id === l.variant_id),
                ),
              )
            }
          />
        ) : path.startsWith("/product/") ? (
          splitCatalog && detail.loading && !detail.value ? (
            <section className="store-shell store-section" role="status">Memuat detail produk…</section>
          ) : splitCatalog && detail.error && detail.error !== "Produk tidak ditemukan." && !detail.value ? (
            <section className="store-shell store-section sf-retry-state" role="alert">
              <h1>Detail produk belum dapat dimuat.</h1>
              <p>Periksa koneksi lalu coba lagi.</p>
              <button type="button" className="store-outline-button" onClick={() => setStockRevision(value => value + 1)}>Coba lagi</button>
              <Link to={base + "/catalog"}>Kembali ke katalog</Link>
            </section>
          ) : found ? (
            <StoreProduct
              key={found.id}
              product={found}
              actions={actions}
              settings={s}
              stockError={splitCatalog ? detail.error : ""}
              refresh={() => setStockRevision(value => value + 1)}
              onChat={preview ? undefined : askSeller}
            />
          ) : (
            <section className="store-shell store-section sf-empty">
              <h1>Produk tidak ditemukan.</h1>
              <Link className="store-outline-button" to={base + "/catalog"}>
                Kembali ke katalog
              </Link>
            </section>
          )
        ) : path === "/catalog" || path === "/wishlist" ? (
          <StoreCatalog
            products={all}
            actions={actions}
            quickAdd={quickAdd}
            wishlist={path === "/wishlist"}
          />
        ) : path === "/" ? (
          <>
            <PromoBanner
              settings={s}
              name={store.name}
              base={base}
              products={all}
            />
            <section className="store-shell store-section sf-home-products">
              <div className="store-section-head">
                <div>
                  <h2>Pilihan toko</h2>
                </div>
                <Link to={base + "/catalog"}>
                  Semua produk <Icon name="arrow-up-right" size={17} />
                </Link>
              </div>
              <div className="product-grid sf-featured-grid">
                {all.slice(0, demo ? 10 : 8).map((p) => (
                  <ProductTile
                    key={p.id}
                    product={p}
                    actions={actions}
                    quickAdd={quickAdd}
                  />
                ))}
              </div>
              {!all.length && (
                <div className="sf-empty">
                  <Icon name="box" size={36} />
                  <h2>Koleksi sedang disiapkan.</h2>
                  <p>Kamu bisa menghubungi toko untuk informasi produk.</p>
                </div>
              )}
            </section>
          </>
        ) : (
          <section className="store-shell store-section sf-empty">
            <h1>Halaman tidak ditemukan.</h1>
            <Link className="store-outline-button" to={base + "/"}>
              Kembali ke toko
            </Link>
          </section>
        )}
      </main>
      {demo
        ? demo.chat(chatRequest)
        : !preview && (
            <StoreChat
              key={endpoint + ":" + (buyer?.uid || "guest")}
              endpoint={endpoint}
              accountURL={accountURL}
              products={all}
              request={chatRequest}
              attachmentsEnabled={
                capabilities.value?.productChatAttachments === true
              }
            />
          )}
      <footer className="shop-end">
        {(s.opening_hours?.trim() ||
          s.pickup_enabled ||
          s.delivery_enabled ||
          s.contact_phone?.trim()) && (
          <section aria-label="Layanan toko" className="shop-services">
            <dl className="store-shell">
              {s.opening_hours?.trim() && (
                <div>
                  <dt>
                    <Icon name="clock" />
                    Jam buka
                  </dt>
                  <dd>{s.opening_hours.trim()}</dd>
                </div>
              )}
              {s.pickup_enabled && (
                <div>
                  <dt>
                    <Icon name="map-pin" />
                    Ambil di toko
                  </dt>
                  <dd>
                    {s.pickup_address?.trim() || "Tanyakan lokasi ke toko"}
                  </dd>
                </div>
              )}
              {s.delivery_enabled && (
                <div>
                  <dt>
                    <Icon name="truck" />
                    Pengiriman
                  </dt>
                  <dd>Kurir toko</dd>
                </div>
              )}
              {s.contact_phone?.trim() && (
                <div>
                  <dt>
                    <Icon name="phone" />
                    Hubungi toko
                  </dt>
                  <dd>
                    <a href={`tel:${s.contact_phone.replace(/[^+0-9]/g, "")}`}>
                      {s.contact_phone} <Icon name="arrow-up-right" size={14} />
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}
        <div className="store-shell shop-end-body">
          <div className="shop-signature">
            <h2>
              <Link to={base + "/"}>{store.name}</Link>
            </h2>
            {store.description && <p>{store.description}</p>}
          </div>
          <nav aria-label="Belanja">
            <h3>Belanja</h3>
            <Link to={base + "/catalog"}>Katalog produk</Link>
            <Link to={base + "/wishlist"}>Produk tersimpan</Link>
            <Link to={base + "/cart"}>Keranjang</Link>
          </nav>
          <div className="shop-help">
            <h3>Informasi</h3>
            <details>
              <summary>
                Kebijakan toko <Icon name="chevron-down" size={16} />
              </summary>
              <p>
                {s.policies ||
                  "Hubungi toko untuk informasi produk, pembayaran, dan pengiriman."}
              </p>
            </details>
          </div>
        </div>
        <div className="shop-colophon">
          <div className="store-shell">
            <span>
              © {new Date().getFullYear()} {store.name}
            </span>
            <a href="https://nalaro.store">
              Didukung oleh <strong>Nalaro Store</strong>{" "}
              <Icon name="arrow-up-right" size={14} />
            </a>
          </div>
        </div>
      </footer>
      {notice && (
        <CartToast
          key={notice.id}
          notice={notice}
          base={base}
          close={() => setNotice(null)}
        />
      )}
      {quickProduct && splitCatalog && !quickDetail.value && (
        <StoreDialog title="Pilih produk" close={() => setQuickProduct(null)}>
          {quickDetail.error ? (
            <div className="sf-retry-state" role="alert">
              <p>Pilihan produk belum dapat dimuat.</p>
              <button type="button" className="store-outline-button" onClick={() => setStockRevision(value => value + 1)}>Coba lagi</button>
            </div>
          ) : <p role="status">Memuat pilihan produk…</p>}
        </StoreDialog>
      )}
      {quickProduct && (!splitCatalog || quickDetail.value) && (
        <QuickAddSheet
          key={quickProduct.id}
          product={splitCatalog ? quickDetail.value!.product : all.find((p) => p.id === quickProduct.id) || quickProduct}
          actions={actions}
          stockError={splitCatalog ? quickDetail.error : ""}
          refresh={() => setStockRevision(value => value + 1)}
          close={() => setQuickProduct(null)}
        />
      )}
      {searchOpen && (
        <StoreDialog
          title={`Cari di ${store.name}`}
          close={() => setSearchOpen(false)}
        >
          <form className="sf-search-field" onSubmit={search}>
            <Icon name="search" />
            <input
              data-autofocus
              type="search"
              name="q"
              aria-label="Cari produk"
              placeholder="Nama produk yang kamu cari"
              defaultValue={new URLSearchParams(location.search).get("q") || ""}
            />
            <button className="sf-icon-button" aria-label="Cari">
              <Icon name="arrow-right" />
            </button>
          </form>
          <p className="sf-muted">
            Cari produk berdasarkan nama, lalu persempit dengan filter katalog.
          </p>
        </StoreDialog>
      )}
      {authOpen && demo
        ? demo.account(closeAuth)
        : authOpen &&
          !hostname && (
            <Suspense
              fallback={
                <StoreDialog title="Akun Nalaro Store" close={closeAuth}>
                  <p role="status">Memuat akun…</p>
                </StoreDialog>
              }
            >
              <AuthDrawer close={closeAuth} />
            </Suspense>
          )}
    </div>
  );
}

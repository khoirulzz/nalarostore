import { useRef, useState } from "react";
import { Link, useNavigate } from "./navigation";
import { MediaImage } from "../../components/MediaImage";
import { Icon } from "../../components/Icon";
import {
  catalogPrice,
  rupiah,
  type Product,
  type Settings,
  type Variant,
} from "../api";
import { QuantityStepper, StoreDialog } from "./Commerce";
import { available, type CartLine } from "./model";
import { compatible, combinationPhoto, optionIds, variantGroupsFor, type Selection } from "../../../shared/variants";

export type ProductActions = {
  base: string;
  lines: CartLine[];
  add: (v: Variant, quantity?: number) => boolean;
  saved: string[];
  toggleSaved: (id: string) => void;
};
function remaining(v: Variant | undefined, lines: CartLine[]) {
  return Math.max(
    0,
    available(v) - (lines.find((l) => l.variant_id === v?.id)?.quantity || 0),
  );
}
export function ProductTile({
  product: p,
  actions,
  quickAdd,
}: {
  product: Product;
  actions: ProductActions;
  quickAdd: (p: Product) => void;
}) {
  const stock = p.available_stock === undefined ? p.variants.some((v) => available(v) > 0) : Number(p.available_stock) > 0,
    saved = actions.saved.includes(p.id);
  return (
    <article className="product-tile sf-product-tile">
      <div className="product-image">
        {p.primary_image_url ? (
          <MediaImage
            src={p.primary_image_url}
            alt={p.name}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <span className="media-placeholder">
            <Icon name="box" size={40} />
          </span>
        )}
        {!stock && <span className="sf-stock-label">Stok habis</span>}
        <button
          type="button"
          className="sf-save sf-icon-button"
          aria-label={`Simpan ${p.name}`}
          aria-pressed={saved}
          onClick={() => actions.toggleSaved(p.id)}
        >
          <Icon name="heart" size={19} />
        </button>
        <button
          type="button"
          className="sf-quick-add sf-icon-button"
          aria-label={`Tambah ${p.name} ke keranjang`}
          disabled={!stock}
          onClick={() => quickAdd(p)}
        >
          <Icon name="plus" size={22} />
        </button>
      </div>
      <Link
        to={actions.base + "/product/" + p.slug}
        className="sf-product-link"
      >
        <div className="product-meta">
          <span>{p.category}</span>
          <h3>{p.name}</h3>
          <p>
            {(p.variant_count ?? p.variants?.length ?? 0) > 1 && <small>Mulai dari </small>}
            {rupiah(catalogPrice(p))}
          </p>
        </div>
      </Link>
    </article>
  );
}
function useVariantSelection(product: Product) {
  const groups = variantGroupsFor(product.variant_groups, product.variants);
  const [selection, setSelection] = useState<Selection>({});
  const complete = groups.every(group => !!selection[group.id]);
  const variant = complete ? compatible(product.variants, groups, selection)[0] : undefined;
  const image = variant?.image_url || combinationPhoto(
    groups, variant ? optionIds(variant, groups) : Object.values(selection),
  ) || product.primary_image_url;
  function toggle(group: string, id: string) {
    setSelection(current => {
      const next = { ...current };
      if (next[group] === id) delete next[group];
      else next[group] = id;
      return next;
    });
  }
  function availability(group: string, id: string) {
    const matches = compatible(product.variants, groups, { ...selection, [group]: id });
    if (!matches.length) return "Tidak cocok";
    return matches.some(candidate => available(candidate) > 0) ? "" : "Habis";
  }
  return { groups, selection, toggle, variant, image, availability };
}

function VariantOptions({
  picker, onChange,
}: { picker: ReturnType<typeof useVariantSelection>; onChange?: () => void }) {
  return picker.groups.map(group => (
    <fieldset className="sf-variants" key={group.id}>
      <legend>{group.name}</legend>
      <div className="size-options">
        {group.options.map(option => {
          const selected = picker.selection[group.id] === option.id;
          const unavailable = picker.availability(group.id, option.id);
          return (
            <button type="button" key={option.id} aria-pressed={selected}
              disabled={!!unavailable && !selected}
              className={selected ? "selected" : ""}
              onClick={() => { picker.toggle(group.id, option.id); onChange?.(); }}>
              {option.label}
              {unavailable && <small> · {unavailable}</small>}
            </button>
          );
        })}
      </div>
    </fieldset>
  ));
}
export function QuickAddSheet({
  product: p,
  actions,
  close,
  stockError = "",
  refresh,
}: {
  product: Product;
  actions: ProductActions;
  close: () => void;
  stockError?: string;
  refresh?: () => void;
}) {
  const picker = useVariantSelection(p);
  const v = picker.variant, room = remaining(v, actions.lines);
  const [quantity, setQuantity] = useState(1);
  return (
    <StoreDialog title="Pilih produk" close={close}>
      <div className="sf-quick-product">
        {picker.image && (
          <MediaImage
            src={picker.image}
            alt=""
          />
        )}
        <div>
          <h3>{p.name}</h3>
          <strong>{rupiah(v ? v.price_override_idr ?? p.price_idr : catalogPrice(p))}</strong>
          <Link to={actions.base + "/product/" + p.slug} onClick={close}>
            Lihat detail produk <Icon name="arrow-up-right" size={15} />
          </Link>
        </div>
      </div>
      <VariantOptions picker={picker} onChange={() => setQuantity(1)} />
      {v && <p className="sf-muted">SKU {v.sku}</p>}
      {stockError && <div className="sf-stock-notice" role="alert"><p>Stok belum dapat diperbarui.</p><button type="button" onClick={refresh}>Coba lagi</button></div>}
      {v && room > 0 && <QuantityStepper name={p.name} value={quantity} max={room} change={setQuantity} />}
      <p className="sf-muted" role="status">
        {!v
          ? "Pilih varian yang ingin kamu tambahkan."
          : room > 0
            ? `${room} dapat ditambahkan`
            : "Stok varian ini sudah ada di keranjang."}
      </p>
      <button
        type="button"
        className="pdp-add"
        disabled={!!stockError || !v || room < quantity}
        onClick={() => {
          if (v && actions.add(v, quantity)) close();
        }}
      >
        Tambah ke keranjang <Icon name="bag" size={19} />
      </button>
    </StoreDialog>
  );
}
export function StoreProduct({
  product: p,
  actions,
  settings,
  onChat,
  stockError = "",
  refresh,
}: {
  product: Product;
  actions: ProductActions;
  settings: Settings;
  onChat?: (p: Product) => void;
  stockError?: string;
  refresh?: () => void;
}) {
  const navigate = useNavigate(),
    gallery = useRef<HTMLDivElement>(null);
  const picker = useVariantSelection(p);
  const [quantity, setQuantity] = useState(1),
    [photo, setPhoto] = useState(0),
    [shareStatus, setShareStatus] = useState("");
  const v = picker.variant,
    stock = Number(v?.available_stock || 0),
    room = remaining(v, actions.lines);
  const photos = [
    { url: picker.image, alt: p.name },
    { url: p.primary_image_url, alt: p.name },
    ...(p.gallery || []),
  ].filter(
    (g, i, all) => !!g.url && all.findIndex((x) => x.url === g.url) === i,
  );
  const canAdd =
    !stockError && !!v && room >= quantity && Number.isInteger(quantity) && quantity > 0;
  const canBuy = !stockError && !!v?.id && available(v) >= quantity && Number.isInteger(quantity) && quantity > 0;
  function selectPhoto(index: number) {
    setPhoto(index);
    gallery.current?.scrollTo({
      left: index * gallery.current.clientWidth,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  function buy() {
    if (v?.id && canBuy) {
      const query = new URLSearchParams({ buy: v.id, qty: String(quantity) });
      navigate(actions.base + "/checkout?" + query);
    }
  }
  async function share() {
    setShareStatus("");
    try {
      if (navigator.share)
        await navigator.share({ title: p.name, url: window.location.href });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        setShareStatus("Tautan produk disalin.");
      } else setShareStatus("Salin tautan produk dari bilah alamat browser.");
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        setShareStatus("Bagikan produk melalui tautan halaman ini.");
    }
  }
  return (
    <section className="store-shell pdp-page sf-pdp">
      <div className="sf-pdp-top">
        <Link to={actions.base + "/catalog"} className="back-link">
          <Icon name="arrow-left" size={17} /> Kembali ke katalog
        </Link>
        <div>
          <button
            type="button"
            className="sf-icon-button"
            aria-label={`Simpan ${p.name}`}
            aria-pressed={actions.saved.includes(p.id)}
            onClick={() => actions.toggleSaved(p.id)}
          >
            <Icon name="heart" />
          </button>
          <button
            type="button"
            className="sf-icon-button"
            aria-label="Bagikan produk"
            onClick={() => void share()}
          >
            <Icon name="arrow-up-right" />
          </button>
        </div>
      </div>
      {shareStatus && (
        <p role="status" className="product-share-status">
          {shareStatus}
        </p>
      )}
      <div className="pdp-layout">
        <div className="pdp-gallery">
          {photos.length ? (
            <>
              <div
                ref={gallery}
                className="sf-gallery"
                aria-label="Foto produk"
                onScroll={(e) => {
                  const node = e.currentTarget;
                  setPhoto(Math.round(node.scrollLeft / node.clientWidth));
                }}
              >
                {photos.map((g, i) => (
                  <MediaImage
                    key={g.url}
                    src={g.url!}
                    alt={g.alt || p.name}
                    loading={i === 0 ? "eager" : "lazy"}
                    fetchPriority={i === 0 ? "high" : "auto"}
                    decoding="async"
                  />
                ))}
              </div>
              {photos.length > 1 && (
                <>
                  <div className="sf-gallery-count" aria-live="polite">
                    {photo + 1} / {photos.length}
                  </div>
                  <div className="gallery-thumbnails">
                    {photos.map((g, i) => (
                      <button
                        type="button"
                        key={g.url}
                        aria-label={`Lihat foto ${i + 1}: ${g.alt || p.name}`}
                        aria-pressed={photo === i}
                        onClick={() => selectPhoto(i)}
                      >
                        <MediaImage src={g.url!} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="sf-no-photo">
              <Icon name="box" size={64} />
              <span>Foto produk belum tersedia</span>
            </div>
          )}
        </div>
        <div className="pdp-info">
          <p className="sf-eyebrow">{p.category}</p>
          <h1>{p.name}</h1>
          <p className="pdp-price">
            {rupiah(v ? v.price_override_idr ?? p.price_idr : catalogPrice(p))}
          </p>
          <VariantOptions picker={picker} onChange={() => {
            setQuantity(1);
            setPhoto(0);
            gallery.current?.scrollTo({ left: 0, behavior: "instant" });
          }} />
          {v && <p className="sf-muted">SKU {v.sku}</p>}
          {stockError && <div className="sf-stock-notice" role="alert"><p>Stok belum dapat diperbarui.</p><button type="button" onClick={refresh}>Coba lagi</button></div>}
          <p className="sf-availability" role="status">
            {!v && picker.groups.length ? "Pilih opsi dari setiap kelompok" : stock > 0 ? (
              <>
                <span className="sf-stock-dot" />
                {stock <= 3 ? `Tersisa ${stock}` : `${stock} tersedia`}
              </>
            ) : (
              "Stok habis"
            )}
          </p>
          <div className="sf-quantity-row">
            <span>Jumlah</span>
            <QuantityStepper
              name={p.name}
              value={quantity}
              max={available(v)}
              change={setQuantity}
            />
          </div>
          {stock > 0 && room < quantity && (
            <p className="sf-muted" role="status">
              {room
                ? `Maksimal ${room} lagi dapat ditambahkan ke keranjang. Gunakan Pesan sekarang untuk membeli terpisah.`
                : "Keranjang sudah mencapai batas stok varian ini. Pesan sekarang tetap dapat digunakan untuk pesanan terpisah."}
            </p>
          )}
          <div className="sf-purchase-actions" aria-label="Aksi pembelian">
            {onChat && (
              <button type="button" className="sf-purchase-icon"
                aria-label="Tanya produk ke penjual" title="Tanya produk ke penjual"
                onClick={() => onChat(p)}>
                <Icon name="chat" size={22} />
              </button>
            )}
            <button type="button" className="sf-purchase-icon"
              aria-label="Tambah ke keranjang" title="Tambah ke keranjang"
              disabled={!canAdd} onClick={() => v && actions.add(v, quantity)}>
              <Icon name="cart" size={22} />
            </button>
            <button type="button" className="sf-order-now" disabled={!canBuy} onClick={buy}>
              Pesan sekarang
            </button>
          </div>
        </div>
      </div>
      <div className="sf-product-details" aria-label="Informasi produk">
        {p.description && (
          <details className="sf-description">
            <summary>Deskripsi <Icon name="chevron-down" size={17} /></summary>
            <p className="pre-line">{p.description}</p>
          </details>
        )}
        {(settings.pickup_enabled || settings.delivery_enabled) && (
          <details className="sf-description">
            <summary>Pengiriman &amp; pengambilan <Icon name="chevron-down" size={17} /></summary>
          <div className="sf-fulfillment">
            {settings.pickup_enabled && (
              <span>
                <Icon name="map-pin" size={18} /> Ambil di toko
              </span>
            )}
            {settings.delivery_enabled && (
              <span>
                <Icon name="truck" size={18} /> Kurir toko
              </span>
            )}
          </div>
          </details>
        )}
        <details className="sf-description">
          <summary>Ulasan <Icon name="chevron-down" size={17} /></summary>
          <p>Ulasan produk belum tersedia.</p>
        </details>
      </div>
    </section>
  );
}

import { useState, useRef } from "react";
import { type Product, type Banner, useData } from "./api";
import { groups, icons } from "../../shared/category-icons";
import { CategoryArt, autoIcon } from "./storefront/CategoryArt";
import "./display-fields.css";
import { SellerImageField } from "./SellerImageField";

const label = (id: string) =>
  id.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase());
type CategoryChoice = Pick<Product,"category"|"category_icon">;
function categoryNames(products: CategoryChoice[]) {
  return [...new Set(products.map((p) => p.category))].sort((a, b) =>
    a.localeCompare(b, "id"),
  );
}

export function CategoryField({
  products,
  product,
}: {
  products: CategoryChoice[];
  product: Product | null;
}) {
  const [name, setName] = useState(product?.category ?? "");
  const [edit, setEdit] = useState<{ key: string; icon: string }>();
  const [filter, setFilter] = useState(""),
    [group, setGroup] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const key = name.trim();
  const current = products.find((p) => p.category === key);
  const icon = edit?.key === key ? edit.icon : (current?.category_icon ?? "");
  const options = (group ? groups[group] : icons).filter((i) =>
    label(i).toLowerCase().includes(filter.trim().toLowerCase()),
  );
  function choose(id: string) {
    setEdit({ key, icon: id });
    dialog.current?.close();
  }
  return (
    <div className="ns-category">
      <label>
        Kategori
        <input
          required
          maxLength={80}
          pattern=".*\S.*"
          name="category"
          list="ns-existing"
          placeholder="Pilih atau ketik kategori baru"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <datalist id="ns-existing">
        {categoryNames(products).map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      {edit?.key === key && (
        <input type="hidden" name="category_icon" value={edit.icon} />
      )}
      <button
        className="ns-pick"
        type="button"
        disabled={!key}
        onClick={() => {
          setFilter("");
          setGroup("");
          dialog.current?.showModal();
        }}
      >
        <CategoryArt name={key} icon={icon} />
        <span>{icon ? label(icon) : "Ikon otomatis"}</span>
        <b>Pilih ikon</b>
      </button>
      {current && (
        <small>Ikon berlaku untuk semua produk di kategori ini.</small>
      )}
      <dialog
        ref={dialog}
        className="ns-dialog"
        aria-label="Pilih ikon kategori"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement)
            e.preventDefault();
        }}
      >
        <header>
          <strong>Ikon kategori</strong>
          <button
            type="button"
            aria-label="Tutup pilihan ikon"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </header>
        <div className="ns-filters">
          <input
            type="search"
            aria-label="Cari ikon"
            placeholder="Cari ikon"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <select
            value={group}
            aria-label="Kelompok ikon"
            onChange={(e) => setGroup(e.target.value)}
          >
            <option value="">Semua kelompok</option>
            {Object.keys(groups).map((g) => (
              <option key={g} value={g}>
                {label(g)}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="ns-pick"
          aria-pressed={!icon}
          onClick={() => choose("")}
        >
          <CategoryArt name={key} />
          Otomatis · {label(autoIcon(key))}
        </button>
        <div className="ns-options">
          {options.map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={icon === id}
              onClick={() => choose(id)}
            >
              <CategoryArt name={id} />
              {label(id)}
            </button>
          ))}
        </div>
        {!options.length && (
          <p>Ikon tidak ditemukan. Coba kata lain atau pilih semua kelompok.</p>
        )}
      </dialog>
    </div>
  );
}

export function BannerEditor({
  initial,
  sid, upload, disabled,
}: {
  initial: Banner[];
  sid: string;
  upload: (file: File) => Promise<string>;
  disabled: boolean;
}) {
  const { value } = useData<{ products: Product[] }>(
    "/api/merchant/stores/" + sid + "/products",
    0,
  );
  const categories = categoryNames(value?.products ?? []);
  const [items, setItems] = useState(initial);
  const [active, setActive] = useState(0);
  const item = items[active];
  function patch(changes: Partial<Banner>) {
    setItems(previous=>previous.map((x, i) => (i === active ? { ...x, ...changes } : x)));
  }
  function move(to: number) {
    const copy = items.slice();
    copy.splice(active, 1);
    copy.splice(to, 0, item);
    setItems(copy);
    setActive(to);
  }
  const invalid = items.findIndex(
    (x) =>
      !x.title.trim() ||
      (x.image && !/^https:\/\/[^\s/]+|^\/api\/media\//.test(x.image)),
  );
  return (
    <section className="ns-editor">
      <input type="hidden" name="banners" value={JSON.stringify(items)} />
      <header>
        <strong>Banner etalase</strong>
        <button
          type="button"
          disabled={disabled || items.length >= 5}
          onClick={() => {
            setItems([
              ...items,
              { label: "Promo", title: "", image: "", category: "" },
            ]);
            setActive(items.length);
          }}
        >
          + Tambah banner
        </button>
      </header>
      <small>
        {items.length
          ? "Maksimal 5 banner. Klik nomor untuk mengedit."
          : "Tanpa banner khusus, judul dan foto etalase akan tampil sebagai sambutan."}
      </small>
      {item && (
        <>
          <div className="ns-tabs">
            {items.map((x, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={i === active}
                disabled={disabled}
                onClick={() => setActive(i)}
              >
                {i + 1}
                {!x.title.trim() ? " *" : ""}
              </button>
            ))}
          </div>
          <div className="ns-fields">
            <label>
              Label
              <input
                list="ns-labels"
                maxLength={24}
                value={item.label}
                onChange={(e) => patch({ label: e.target.value })}
              />
            </label>
            <datalist id="ns-labels">
              {[
                "Selamat datang",
                "Promo",
                "Flash sale",
                "Produk baru",
                "Pilihan toko",
              ].map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <label>
              Judul
              <input
                required
                maxLength={60}
                placeholder="Contoh: Koleksi batik terbaru"
                value={item.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <SellerImageField key={active} label={`Unggah foto banner ${active + 1}`} value={item.image} change={image=>patch({ image })} upload={upload} disabled={disabled}/>
            <label>
              Tujuan saat diklik
              <select
                value={item.category}
                onChange={(e) => patch({ category: e.target.value })}
              >
                <option value="">Semua produk</option>
                {item.category && !categories.includes(item.category) && (
                  <option value={item.category}>{item.category}</option>
                )}
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="ns-order">
            <button
              type="button"
              disabled={disabled || !active}
              onClick={() => move(active - 1)}
            >
              ← Geser
            </button>
            <button
              type="button"
              disabled={disabled || active === items.length - 1}
              onClick={() => move(active + 1)}
            >
              Geser →
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setItems(items.filter((_, i) => i !== active));
                setActive(Math.max(0, active - 1));
              }}
            >
              Hapus
            </button>
          </div>
          {invalid !== -1 && (
            <small role="alert">
              Lengkapi judul atau ganti foto banner {invalid + 1} sebelum
              menyimpan.
            </small>
          )}
        </>
      )}
    </section>
  );
}

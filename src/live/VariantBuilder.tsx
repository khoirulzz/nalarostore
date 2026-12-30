import { useState, type KeyboardEvent } from "react";
import { Icon } from "../components/Icon";
import { MAX_SKUS, MAX_VARIANT_GROUPS, combinationKey, combinationLabel, combinationPhoto, type VariantGroup } from "../../shared/variants";
import { type Product, type Variant } from "./api";
import "./variant-builder.css";

export type DraftSku = Variant & { option_ids: string[]; originalStock?: number; excluded?: boolean };
export type VariantDraft = { groups: VariantGroup[]; rows: DraftSku[] };

const newId = () => crypto.randomUUID();

function newSku(ids: string[]): DraftSku {
  return {
    sku: "SKU-" + newId().slice(0, 12).toUpperCase(),
    option_label: "Default",
    option_ids: ids,
    price_override_idr: null,
    stock_qty: 0,
    status: "active",
  };
}

export function initialVariantDraft(product: Product | null, duplicate: boolean): VariantDraft {
  const current = product?.variants ?? [];
  let groups = product?.variant_groups;
  if (groups == null) {
    const isDefault = current.length === 1 && current[0].option_label === "Default";
    groups = current.length && !isDefault ? [{
      id: newId(),
      name: "Pilihan produk",
      options: current.map(variant => ({
        id: variant.id ?? newId(),
        label: current.filter(other => other.option_label.toLowerCase() === variant.option_label.toLowerCase()).length > 1
          ? (variant.option_label.slice(0, 42) + " · " + variant.sku.slice(-35))
          : variant.option_label,
      })),
    }] : [];
  }
  const resolvedGroups = groups;
  const rows = current.map((variant, index) => ({
    ...variant,
    option_ids: variant.option_ids ?? (resolvedGroups.length ? [resolvedGroups[0].options[index].id] : []),
    ...(duplicate ? {
      id: undefined,
      sku: newSku([]).sku,
      stock_qty: 0,
      reserved_qty: 0,
      available_stock: 0,
    } : { originalStock: Number(variant.stock_qty) }),
  }));
  return { groups, rows: rows.length ? rows : [newSku([])] };
}

export function variantSubmission(draft: VariantDraft) {
  const rows = draft.rows.filter(row => !row.excluded);
  if (!rows.length || rows.length > MAX_SKUS) throw Error("Simpan antara 1 dan 500 kombinasi SKU.");
  if (draft.groups.some(group => !group.name.trim() || group.options.length === 0 || group.options.some(option => !option.label.trim())))
    throw Error("Isi nama dan minimal satu pilihan pada tiap kelompok varian.");
  if (new Set(rows.map(row => row.sku.trim())).size !== rows.length) throw Error("SKU harus unik.");
  if (rows.some(row => !row.sku.trim() || !Number.isInteger(row.stock_qty) || row.stock_qty < Number(row.reserved_qty ?? 0)))
    throw Error("Lengkapi SKU dan pastikan stok fisik mencukupi jumlah yang dipesan.");
  return rows.map(row => {
    const inventory = !row.id || row.originalStock !== row.stock_qty
      ? { stock_qty: row.stock_qty, expected_stock: row.originalStock }
      : {};
    return {
      id: row.id,
      sku: row.sku.trim(),
      option_label: combinationLabel(draft.groups, row.option_ids),
      option_ids: row.option_ids,
      price_override_idr: row.price_override_idr,
      status: row.status,
      image_url: row.image_url || null,
      ...inventory,
    };
  });
}

function combinations(groups: VariantGroup[]) {
  let rows: string[][] = [[]];
  for (const group of groups) {
    if (rows.length * group.options.length > MAX_SKUS) return null;
    rows = rows.flatMap(row => group.options.map(option => [...row, option.id]));
  }
  return rows;
}

export function reconcileVariantGroups(draft: VariantDraft, groups: VariantGroup[]): VariantDraft | null {
  const next = combinations(groups);
  if (!next) return null;
  if (next.length === 0) return { ...draft, groups };
  const oldKeys = new Map(draft.rows.map(row => [combinationKey(row.option_ids), row]));
  const previousGroups = new Map(draft.groups.filter(group => group.options.length).map(group => [group.id, group]));
  const previousIds = new Set([...previousGroups.values()].flatMap(group => group.options.map(option => option.id)));
  const used = new Set<DraftSku>();
  const rows = next.flatMap(ids => {
    const exact = oldKeys.get(combinationKey(ids));
    const candidates = draft.rows.filter(row => groups.every(group => {
      const oldGroup = previousGroups.get(group.id);
      const oldOption = oldGroup?.options.find(option => row.option_ids.includes(option.id));
      return !oldOption || ids.includes(oldOption.id);
    }));
    const previous = exact || candidates.find(row => !used.has(row));
    if (previous) {
      used.add(previous);
      return [{ ...previous, option_ids: ids }];
    }
    // An excluded combination stays absent when adding a dimension or reordering groups.
    const projectsToExistingChoices = groups.every(group =>
      !previousGroups.has(group.id) || group.options.some(option => ids.includes(option.id) && previousIds.has(option.id)),
    );
    if (previousGroups.size && projectsToExistingChoices && (!candidates.length || candidates.every(row => row.excluded))) return [];
    return [newSku(ids)];
  });
  return { groups, rows };
}

export function VariantBuilder({
  value, change, disabled, upload, lowStockThreshold,
}: {
  value: VariantDraft;
  change: (draft: VariantDraft) => void;
  disabled: boolean;
  lowStockThreshold: number;
  upload: (file: File) => Promise<string>;
}) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [message, setMessage] = useState("");
  const [bulkField, setBulkField] = useState("stock_qty");
  const [bulkValue, setBulkValue] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const { groups, rows } = value;
  const included = rows.filter(row => !row.excluded);
  const stock = (row: DraftSku) => Math.max(0, row.stock_qty - Number(row.reserved_qty ?? 0));
  const active = included.filter(row => row.status === "active");
  const filtered = rows.filter(row =>
    groups.every(group => !filters[group.id] || row.option_ids.includes(filters[group.id])) &&
    (row.sku + " " + combinationLabel(groups, row.option_ids)).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const pageSize = 20;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  function updateGroups(next: VariantGroup[], rebuild = false) {
    setMessage("");
    const draft = rebuild ? reconcileVariantGroups(value, next) : { groups: next, rows };
    if (!draft) return setMessage("Jumlah kombinasi melebihi batas 500 SKU. Kurangi pilihan.");
    change(draft);
    setPage(0);
  }
  function modifyGroup(id: string, update: (group: VariantGroup) => VariantGroup, rebuild = false) {
    updateGroups(groups.map(group => group.id === id ? update(group) : group), rebuild);
  }
  function addOption(event: KeyboardEvent<HTMLInputElement>, group: VariantGroup) {
    if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== ",")) return;
    event.preventDefault();
    const label = event.currentTarget.value.trim();
    if (!label || group.options.some(option => option.label.toLowerCase() === label.toLowerCase())) return;
    modifyGroup(group.id, current => ({ ...current, options: [...current.options, { id: newId(), label }] }), true);
    event.currentTarget.value = "";
  }
  function updateRow(key: string, patch: Partial<DraftSku>) {
    change({ groups, rows: rows.map(row => combinationKey(row.option_ids) === key ? { ...row, ...patch } : row) });
  }
  async function updatePhoto(file: File | undefined, apply: (url: string) => void) {
    if (!file) return;
    try {
      apply(await upload(file));
      setMessage("");
    } catch (error) {
      setMessage((error as Error).message);
    }
  }
  function applyBulk() {
    const amount = Number(bulkValue);
    if (bulkField === "stock_qty" && (!bulkValue || !Number.isInteger(amount) || amount < 0 || amount > 100000 ||
      filtered.some(row => !row.excluded && amount < Number(row.reserved_qty ?? 0)))) {
      setMessage("Stok massal harus berupa bilangan bulat 0–100.000 dan tidak boleh kurang dari reservasi.");
      return;
    }
    if (bulkField === "price_override_idr" && bulkValue && (!Number.isInteger(amount) || amount < 0 || amount > 1000000000)) {
      setMessage("Harga massal harus berupa bilangan bulat 0–1.000.000.000.");
      return;
    }
    const keys = new Set(filtered.filter(row => !row.excluded).map(row => combinationKey(row.option_ids)));
    const patch = bulkField === "stock_qty" ? { stock_qty: amount }
      : bulkField === "status" ? { status: bulkValue === "inactive" ? "inactive" as const : "active" as const }
      : { price_override_idr: bulkValue ? amount : null };
    change({ groups, rows: rows.map(row => keys.has(combinationKey(row.option_ids)) ? { ...row, ...patch } : row) });
    setMessage(`${keys.size} SKU diperbarui di editor. Simpan produk untuk menerapkan.`);
  }
  return (
    <section className="seller-editor-section variant-builder">
      <header className="seller-editor-section-head"><div><Icon name="box" size={19} /><h2>Varian & stok</h2></div></header>
      <dl className="vb-summary">
        <div><dt>Kombinasi</dt><dd>{included.length} / {MAX_SKUS}</dd></div>
        <div><dt>Stok tersedia</dt><dd>{active.reduce((sum,row) => sum + stock(row),0)}</dd></div>
        <div><dt>Habis</dt><dd>{active.filter(row => stock(row) === 0).length}</dd></div>
        <div><dt>Stok menipis</dt><dd>{active.filter(row => stock(row) > 0 && stock(row) <= lowStockThreshold).length}</dd></div>
      </dl>
      <fieldset disabled={disabled} className="vb-fields">
        {groups.map((group, index) => (
          <div className="vb-group" key={group.id}>
            <div className="vb-group-head">
              <label>Nama kelompok<input aria-label={`Nama kelompok ${index + 1}`} value={group.name} maxLength={60} onChange={event => modifyGroup(group.id, current => ({ ...current, name: event.target.value }))} /></label>
              <button type="button" disabled={index === 0} aria-label="Pindahkan kelompok ke atas" onClick={() => {
                const next = [...groups];
                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                updateGroups(next);
              }}>↑</button>
              <button type="button" aria-label={`Hapus kelompok ${group.name}`} onClick={() => {
                if (window.confirm("Hapus kelompok ini? Kombinasi yang menyatu akan memakai satu SKU lama. SKU lainnya tetap ada di riwayat.")) {
                  updateGroups(groups.filter(current => current.id !== group.id), true);
                }
              }}><Icon name="close" size={16} /></button>
            </div>
            <div className="vb-chips">
              {group.options.map(option => (
                <details key={option.id}>
                  <summary>{option.label}</summary>
                  <div className="vb-option">
                    <label>Nama pilihan<input value={option.label} maxLength={160} onChange={event => modifyGroup(group.id, current => ({ ...current, options: current.options.map(item => item.id === option.id ? { ...item, label: event.target.value } : item) }))} /></label>
                    <label>URL foto pilihan<input value={option.image_url ?? ""} onChange={event => modifyGroup(group.id, current => ({ ...current, options: current.options.map(item => item.id === option.id ? { ...item, image_url: event.target.value || null } : item) }))} /></label>
                    <label>Unggah foto pilihan<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void updatePhoto(event.target.files?.[0], url => modifyGroup(group.id, current => ({
                      ...current, options: current.options.map(item => item.id === option.id ? {...item,image_url:url} : item),
                    })))} /></label>
                    <button type="button" onClick={() => {
                      if (window.confirm("Hapus pilihan dan keluarkan kombinasi terkait dari penjualan?")) {
                        modifyGroup(group.id, current => ({ ...current, options: current.options.filter(item => item.id !== option.id) }), true);
                      }
                    }}>Hapus pilihan</button>
                  </div>
                </details>
              ))}
              <input aria-label={`Tambah pilihan ${group.name || index + 1}`} placeholder="Tulis pilihan, tekan Enter" maxLength={80} onKeyDown={event => addOption(event, group)} />
            </div>
          </div>
        ))}
        <div className="vb-actions">
          <button type="button" disabled={groups.length >= MAX_VARIANT_GROUPS} onClick={() => updateGroups([...groups, {id:newId(), name:"",options:[]}])}><Icon name="plus" size={16} /> Tambah kelompok</button>
          {groups.length > 0 && <button type="button" onClick={() => {
            const ids = combinations(groups);
            if (!ids) return setMessage("Jumlah kombinasi melebihi 500 SKU.");
            const keys = new Set(rows.map(row => combinationKey(row.option_ids)));
            change({groups, rows: [...rows, ...ids.filter(list => !keys.has(combinationKey(list))).map(newSku)]});
          }}>Isi kombinasi yang belum dibuat</button>}
        </div>
        {groups.length === 0 && <p className="vb-note">Produk memakai satu SKU dan tidak menampilkan pilihan varian.</p>}
        {groups.some(group => !group.options.length) && rows.some(row => row.id) && <p className="vb-note">SKU lama mengikuti pilihan pertama pada kelompok baru. Kombinasi tambahan dimulai dari stok nol.</p>}
        <div className="vb-filters">
          <label>Cari kombinasi<input type="search" value={search} onChange={event => {setSearch(event.target.value);setPage(0);}} /></label>
          {groups.map(group => <label key={group.id}>{group.name || "Kelompok"}<select value={filters[group.id] ?? ""} onChange={event => {setFilters({...filters,[group.id]:event.target.value});setPage(0);}}><option value="">Semua</option>{group.options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>)}
        </div>
        <div className="vb-bulk">
          <label>Sunting massal<select value={bulkField} onChange={event => {setBulkField(event.target.value);setBulkValue("");}}><option value="stock_qty">Stok fisik</option><option value="price_override_idr">Harga SKU</option><option value="status">Status</option></select></label>
          <label>Nilai{bulkField === "status" ? <select value={bulkValue} onChange={event => setBulkValue(event.target.value)}><option value="">Pilih status</option><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select> : <input type="number" min={0} value={bulkValue} onChange={event => setBulkValue(event.target.value)} />}</label>
          <button type="button" disabled={filtered.every(row => row.excluded) || (bulkField === "status" && !bulkValue)} onClick={applyBulk}>Terapkan ke {filtered.filter(row => !row.excluded).length} SKU</button>
        </div>
        {message && <p role="status" className="vb-note">{message}</p>}
        <div className="vb-table">
          {filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(row => {
            const key = combinationKey(row.option_ids);
            const label = combinationLabel(groups, row.option_ids);
            const inherited = combinationPhoto(groups, row.option_ids);
            return <div className={`vb-row ${open === key ? "vb-open" : ""}`} key={key}>
              <button type="button" className="vb-row-toggle" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}><strong>{label}</strong><small>{row.excluded ? "Dikecualikan" : `${stock(row)} tersedia · ${row.sku}`}</small></button>
              <div className="vb-row-fields">
                <label>SKU<input maxLength={80} value={row.sku} disabled={row.excluded} onChange={event => updateRow(key, {sku:event.target.value})} /></label>
                <label>Harga SKU (Rp)<input type="number" min={0} max={1000000000} value={row.price_override_idr ?? ""} placeholder="Harga produk" disabled={row.excluded} onChange={event => updateRow(key,{price_override_idr:event.target.value === "" ? null : Number(event.target.value)})} /></label>
                <label>Stok fisik<input aria-label="Stok fisik" type="number" min={row.reserved_qty ?? 0} max={100000} value={row.stock_qty} disabled={row.excluded} onChange={event => updateRow(key,{stock_qty:Number(event.target.value)})} /><small>{row.reserved_qty ?? 0} dipesan</small></label>
                <label>Status<select value={row.excluded ? "excluded" : row.status} onChange={event => updateRow(key, event.target.value === "excluded" ? {excluded:true} : {excluded:false,status:event.target.value === "active" ? "active" : "inactive"})}><option value="active">Aktif</option><option value="inactive">Nonaktif</option>{groups.length > 0 && <option value="excluded">Tidak dijual</option>}</select></label>
                <details className="vb-photo"><summary>{row.image_url ? "Foto SKU" : inherited ? "Foto pilihan" : "Foto produk"}</summary><label>URL foto SKU<input value={row.image_url ?? ""} onChange={event => updateRow(key,{image_url:event.target.value || null})} /></label><label>Unggah foto SKU<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void updatePhoto(event.target.files?.[0], url => updateRow(key,{image_url:url}))} /></label></details>
              </div>
            </div>;
          })}
          {!filtered.length && <p className="vb-note">Belum ada kombinasi yang cocok.</p>}
        </div>
        {filtered.length > pageSize && <nav className="seller-pagination" aria-label="Halaman SKU"><button type="button" disabled={currentPage===0} onClick={() => setPage(currentPage-1)}>Sebelumnya</button><span>{currentPage+1} / {Math.ceil(filtered.length/pageSize)}</span><button type="button" disabled={(currentPage+1)*pageSize>=filtered.length} onClick={() => setPage(currentPage+1)}>Berikutnya</button></nav>}
      </fieldset>
    </section>
  );
}

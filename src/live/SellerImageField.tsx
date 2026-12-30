import { useRef, useState } from "react";
import { MediaImage } from "../components/MediaImage";
import { Icon } from "../components/Icon";
import { auth, authReady, authorizationHeaders } from "../lib/firebase";
import { adminContextHeaders } from "./api";

export const sellerImageAccept = "image/png,image/jpeg,image/webp";
const allowedTypes = new Set(sellerImageAccept.split(","));
export async function uploadSellerImage(sid: string, file: File): Promise<string> {
  if (!file.size || file.size > 5 * 1024 * 1024) throw Error("Pilih gambar berukuran maksimal 5 MB.");
  const extension = file.name.split(".").pop()?.toLowerCase();
  const mime = file.type || ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<string,string>)[extension ?? ""];
  if (!allowedTypes.has(mime)) throw Error("Gunakan gambar JPG, PNG atau WebP.");
  const path = `/api/merchant/stores/${sid}/media`;
  await authReady;
  const identity = auth?.currentUser?.uid;
  const headers = await authorizationHeaders();
  if (!identity || identity !== auth?.currentUser?.uid) throw Error("Masuk kembali untuk mengunggah gambar.");
  const response = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": mime, ...headers, ...adminContextHeaders(path) }, body: file });
  if (identity !== auth?.currentUser?.uid) throw Error("Akun berubah. Muat ulang halaman.");
  const result = await response.json().catch(() => null) as { key?: string; url?: string; error?: string } | null;
  if (!response.ok || !result?.key || !result.key.startsWith(sid + "/") || result.url !== "/api/media/" + result.key)
    throw Error(result?.error || "Gambar belum berhasil diunggah. Coba lagi.");
  return result.url;
}

// One pending upload per editor prevents races with saving and reordering images.
export function useSellerImageUpload(sid: string) {
  const lock = useRef(false);
  const [uploading, setUploading] = useState(false);
  async function upload(file: File) {
    if (lock.current) throw Error("Tunggu hingga unggahan sebelumnya selesai.");
    lock.current = true;
    setUploading(true);
    try { return await uploadSellerImage(sid, file); }
    finally { lock.current = false; setUploading(false); }
  }
  return { uploading, upload };
}

export function SellerImageField({ label, value, change, upload, disabled = false, name, preview = true, remove = true, compact = false }: {
  label: string; value: string; change: (url: string) => void; upload: (file: File) => Promise<string>; disabled?: boolean; name?: string; preview?: boolean; remove?: boolean; compact?: boolean;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return <div className={`seller-image-field${compact ? " seller-image-compact" : ""}`}>
    {name && <input name={name} type="hidden" value={value} />}
    {preview && value && <MediaImage className="seller-image-preview" src={value} alt={`Pratinjau ${label.toLowerCase().replace(/^unggah /, "")}`} />}
    <label className="seller-file-picker">
      <Icon name="upload" size={18}/>
      <span className="seller-picker-copy"><strong>{pending ? "Mengunggah…" : value ? label.replace(/^Unggah /, "Ganti ") : label}</strong><small>JPG, PNG, WebP · maks. 5 MB</small></span>
      <input aria-label={label} type="file" accept={sellerImageAccept} disabled={disabled || pending} onChange={async e=>{
        const file=e.currentTarget.files?.[0]; e.currentTarget.value="";
        if(!file || disabled || pending) return;
        setError(""); setPending(true);
        try { change(await upload(file)); }
        catch (e) { setError((e as Error).message || "Unggah gambar gagal."); }
        finally { setPending(false); }
      }}/>
    </label>
    {remove && value && <button type="button" className="seller-editor-remove" disabled={disabled || pending} onClick={()=>{setError("");change("")}}><Icon name="close" size={16}/> Hapus gambar</button>}
    {error && <small role="alert" className="live-error">{error}</small>}
  </div>;
}

export function StoredImageField({ initial, ...props }: Omit<Parameters<typeof SellerImageField>[0],"value"|"change"> & {initial:string}) {
  const [value,setValue]=useState(initial);
  return <SellerImageField {...props} value={value} change={setValue}/>;
}

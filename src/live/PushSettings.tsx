import { useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { pushMarker, pushStateEvent, validVapidKey } from "../lib/push-contract";
import type { PushController } from "../lib/push-controller";
import { useData } from "./api";
import { webPushController } from "../lib/web-push";
import "./push-settings.css";

type Capabilities = { pushNotifications?: boolean; pushVapidKey?: string };
export function PushSettings({ controller, capabilities, checking = false }: {
  controller: PushController;
  capabilities: Capabilities | null;
  checking?: boolean;
}) {
  const [support, setSupport] = useState<boolean | null>(null),
    [enabled, setEnabled] = useState(false),
    [permission, setPermission] = useState<NotificationPermission>("default"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const available = capabilities?.pushNotifications === true && validVapidKey(capabilities.pushVapidKey);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const adapter = controller.adapter;
        const supported = await adapter.support();
        if (!active) return;
        setSupport(supported);
        setPermission(adapter.permission());
        if (!supported) { setEnabled(false); return; }
        const state = await controller.current();
        if (active) setEnabled(!!state?.enabled && state.uid === adapter.uid() && adapter.permission() === "granted");
      } catch {
        if (active) { setSupport(false); setEnabled(false); }
      }
    }
    const storage = (event: StorageEvent) => { if (event.key === pushMarker) void load(); };
    void load();
    window.addEventListener(pushStateEvent, load);
    window.addEventListener("focus", load);
    window.addEventListener("storage", storage);
    return () => {
      active = false;
      window.removeEventListener(pushStateEvent, load);
      window.removeEventListener("focus", load);
      window.removeEventListener("storage", storage);
    };
  }, [controller]);
  async function toggle() {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (enabled) {
        await controller.disable();
        setEnabled(false); setMessage("Notifikasi browser dinonaktifkan pada perangkat ini.");
      } else if (available && capabilities?.pushVapidKey) {
        await controller.enable(capabilities.pushVapidKey);
        setEnabled(true); setMessage("Notifikasi browser diaktifkan pada perangkat ini.");
      }
    } catch {
      const p = controller.adapter.permission();
      setError(p === "denied" ? "Izin diblokir. Ubah izin notifikasi di pengaturan situs browser." :
        p === "default" ? "Izin notifikasi belum diberikan." : "Notifikasi belum berhasil diubah. Periksa koneksi dan coba lagi.");
      const state = await controller.current().catch(() => null);
      setEnabled(!!state?.enabled && state.uid === controller.adapter.uid() && p === "granted");
    } finally { setPermission(controller.adapter.permission()); setBusy(false); }
  }
  return (
    <section className="work-section browser-push-settings" aria-label="Pengaturan notifikasi browser">
      <span className="browser-push-icon" aria-hidden="true"><Icon name="bell" size={23} /></span>
      <div className="browser-push-copy">
        <h2>Notifikasi browser</h2>
        <p>Terima pemberitahuan saat ada pembaruan akun, termasuk saat tab tidak terbuka. Browser atau sistem operasi dapat membatasi pengiriman.</p>
        <p className="browser-push-state" role="status">
          {enabled ? available ? "Aktif pada perangkat ini" : "Diaktifkan. Pengiriman browser belum tersedia saat ini." : checking || support === null ? "Memeriksa ketersediaan…" :
            !available ? "Belum tersedia. Notifikasi dalam situs tetap dapat digunakan." :
            !support ? "Browser ini tidak mendukung notifikasi push." :
            permission === "denied" ? "Izin notifikasi diblokir di pengaturan browser." : "Belum diaktifkan pada perangkat ini"}
        </p>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert" className="live-error">{error}</p>}
      </div>
      {(enabled || available && support && permission !== "denied") && (
        <button type="button" className="button button-dark" disabled={busy || checking && !enabled} onClick={() => void toggle()}>
          {busy ? "Memproses…" : enabled ? "Nonaktifkan notifikasi" : "Aktifkan notifikasi"}
        </button>
      )}
    </section>
  );
}
export function BrowserPushSettings() {
  const caps = useData<Capabilities>("/api/public/capabilities");
  return <PushSettings controller={webPushController}
    capabilities={caps.error || caps.loading ? null : caps.value} checking={caps.loading} />;
}

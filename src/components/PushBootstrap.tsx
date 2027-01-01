import { useEffect, useState } from "react";
import "./push-toast.css";
import { pushMarker, pushStateEvent, pushInvalidateEvent, pushDestination, pushTitle, parsePushEvent, type PushEvent } from "../lib/push-contract";

/** Keep the Firebase Messaging SDK off the initial public-site bundle. */
export function PushBootstrap() {
  const [notice, setNotice] = useState<PushEvent | null>(null);
  useEffect(() => {
    let timer=0;
    const onPush = (message: Event) => {
      const event=parsePushEvent((message as CustomEvent).detail);
      if (!event) return;
      setNotice(event);
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>setNotice(null),9000);
    };
    const clear=()=>setNotice(null);
    const storage=(event:StorageEvent)=>{if(event.key===pushMarker)clear();};
    window.addEventListener(pushInvalidateEvent,onPush);
    window.addEventListener(pushStateEvent,clear);
    window.addEventListener("storage",storage);
    return ()=>{
      window.clearTimeout(timer);
      window.removeEventListener(pushInvalidateEvent,onPush);
      window.removeEventListener(pushStateEvent,clear);
      window.removeEventListener("storage",storage);
    };
  },[]);
  useEffect(() => {
    let active = true, starting = false;
    let stop: (() => void) | undefined;
    function load(force = false) {
      if (!active || starting || stop) return;
      if (!force) {
        try { if (!localStorage.getItem(pushMarker)) return; }
        catch { return; }
      }
      starting = true;
      void import("../lib/web-push").then(m => {
        if (active) stop = m.startWebPushBridge();
      }).catch(() => {}).finally(() => { starting = false; });
    }
    const changed = () => load(true);
    const storage = (event: StorageEvent) => { if (event.key === pushMarker) load(); };
    load();
    window.addEventListener(pushStateEvent, changed);
    window.addEventListener("storage", storage);
    return () => {
      active = false;
      stop?.();
      window.removeEventListener(pushStateEvent, changed);
      window.removeEventListener("storage", storage);
    };
  }, []);
  return notice ? (
    <aside className="nalaro-push-toast" aria-label="Pemberitahuan baru">
      <div role="status"><strong>{pushTitle(notice.route, notice.title)}</strong><small>Ada pembaruan di akun Nalaro Store.</small></div>
      <a href={pushDestination(notice)} onClick={()=>setNotice(null)}>Lihat</a>
      <button type="button" onClick={()=>setNotice(null)} aria-label="Tutup pemberitahuan">×</button>
    </aside>
  ) : null;
}

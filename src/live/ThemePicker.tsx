import {useState,type CSSProperties} from "react";
import {Link} from "react-router-dom";
import {themeKeys,photoShapes,type ThemeKey,type ThemeOptions} from "../../shared/store-themes";
import {themes,preset,previewQuery,savedLook,type Look} from "./storefront/themes";
import {accentForeground} from "./storefront/model";
import type {Settings} from "./api";
import {Icon} from "../components/Icon";
import "./theme-picker.css";

const labels={square:"Persegi (1:1)",portrait:"Tegak (4:5)",wide:"Mendatar (4:3)"};
export function ThemePicker({settings,sid}:{settings:Settings;sid:string}){
 const initial=savedLook(settings.theme_key,settings);
 const [selected,select]=useState(initial.key);
 const [drafts,save]=useState<Partial<Record<ThemeKey,Look>>>({[initial.key]:initial});
 const look=drafts[selected]??preset(selected);
 const theme=themes[selected];
 const previewUrl="/preview/"+sid+"?"+previewQuery(look)+(new URLSearchParams(window.location.search).has("adminStore")?"&adminStore="+encodeURIComponent(sid):"");
 function update(value:Look){save(old=>({...old,[selected]:value}))}
 function change(options:Partial<ThemeOptions>){update({...look,options:{...look.options,...options}})}
 return <section className="nt-picker" aria-label="Tema toko">
 <input type="hidden" name="theme_key" value={selected}/>
 <input type="hidden" name="theme_options" value={JSON.stringify(look.options)}/>
 <div className="nt-title"><h2><Icon name="palette"/>Tema toko</h2>
 <Link to={previewUrl} target="_blank" rel="noopener">Pratinjau <Icon name="arrow-up-right" size={15}/></Link></div>
 <p>Pilih gaya etalase. Semua tema bisa dipakai untuk produk apa pun.</p>
 <div className="nt-choices">{themeKeys.map(key=>{
 const t=themes[key],d=drafts[key]??preset(key);
 return <button type="button" key={key} aria-pressed={key===selected} onClick={()=>select(key)} style={{"--nt-color":d.accent,"--nt-ink":accentForeground(d.accent),"--nt-paper":t.paper,"--nt-radius":t.radius/2+"px","--nt-mark":t.highlight} as CSSProperties}>
 <span aria-hidden="true" data-theme={key} data-pattern={String(d.options.pattern)} data-photo={d.options.photo} className="nt-sample">
 <span>{t.name}</span><i/><i/><i/></span>
 <span className="nt-caption">{t.name}{key===selected&&<Icon name="check" size={16}/>}</span>
 </button>})}</div>
 <div className="nt-description" aria-live="polite"><strong>{theme.name}</strong> · {theme.description}<br/><span>Cocok untuk {theme.forProducts.toLowerCase()}.</span></div>
 <div className="nt-controls">
 <label>Warna utama<span className="nt-color"><input type="color" name="accent" value={look.accent} onChange={e=>update({...look,accent:e.target.value})}/>{look.accent.toUpperCase()}</span></label>
 <label>Foto produk<select value={look.options.photo} onChange={e=>change({photo:e.target.value as ThemeOptions["photo"]})}>{photoShapes.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>
 <label className="nt-toggle"><input type="checkbox" checked={look.options.compact} onChange={e=>change({compact:e.target.checked})}/>Jarak rapat</label>
 <label className="nt-toggle"><input type="checkbox" checked={look.options.pattern} onChange={e=>change({pattern:e.target.checked})}/>Motif latar</label>
 </div>
 <div className="nt-bottom"><button type="button" onClick={()=>update(preset(selected))}>Pulihkan gaya bawaan</button><small>Pratinjau terbuka di tab baru. Simpan pengaturan untuk menerapkan tema.</small></div>
 </section>
}

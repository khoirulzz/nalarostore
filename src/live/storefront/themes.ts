import {themeKey,photoShapes,type ThemeKey,type ThemeOptions} from "../../../shared/store-themes";
import type { Settings } from "../api";

type Theme = {name:string; description:string; forProducts:string; accent:string; paper:string; highlight:string; radius:number; options:ThemeOptions};
export const themes: Record<ThemeKey,Theme> = {
 atelier:{name:"Kawung",description:"Motif batik, warna tanah, dan kartu putih memberi kesan hangat dan akrab.",forProducts:"Batik, kerajinan, oleh-oleh",accent:"#6e392d",paper:"#f4f6f5",highlight:"#ffda89",radius:12,options:{photo:"square",compact:false,pattern:true}},
 rona:{name:"Rona",description:"Warna mawar yang lembut, judul serif, dan foto tegak memberi ruang untuk detail busana.",forProducts:"Fashion, kecantikan, aksesori",accent:"#88425a",paper:"#fcf6f5",highlight:"#ffded9",radius:20,options:{photo:"portrait",compact:false,pattern:true}},
 petik:{name:"Petik",description:"Hijau daun dan foto lebar membuat sajian mudah dibandingkan dalam katalog yang padat.",forProducts:"Kuliner, sayur, bahan pangan",accent:"#226044",paper:"#f4f7ec",highlight:"#e3f58b",radius:14,options:{photo:"wide",compact:true,pattern:true}},
 pesta:{name:"Pesta",description:"Warna cerah, garis tegas, dan judul tebal memberi nuansa ceria pada koleksi.",forProducts:"Camilan, mainan, hadiah",accent:"#5934a0",paper:"#fff9e9",highlight:"#ffdf54",radius:16,options:{photo:"square",compact:false,pattern:true}},
 sumbu:{name:"Sumbu",description:"Garis kisi, sudut tegas, dan angka harga yang rata memudahkan pembeli membandingkan produk.",forProducts:"Elektronik, otomotif, perlengkapan olahraga",accent:"#18395f",paper:"#edf2f7",highlight:"#8ee9ff",radius:3,options:{photo:"square",compact:true,pattern:true}},
 ruang:{name:"Ruang",description:"Latar gading, ruang lega, dan foto tanpa bingkai memberi kesan galeri yang tenang.",forProducts:"Furnitur, dekorasi, karya seni",accent:"#393b34",paper:"#f8f6f0",highlight:"#f1e5c8",radius:0,options:{photo:"wide",compact:false,pattern:false}},
};
export type Look={key:ThemeKey;accent:string;options:ThemeOptions};
export function preset(key:ThemeKey):Look{return {key,accent:themes[key].accent,options:{...themes[key].options}}}
export function savedLook(key:unknown,settings:Pick<Settings,"theme_options"|"accent">):Look{
 const look=preset(themeKey(key));
 return {...look,accent:settings.accent||look.accent,options:{...look.options,...settings.theme_options}};
}
export function previewLook(query:string):Look|null{
 const params=new URLSearchParams(query);
 if(!params.has("theme"))return null;
 const look=preset(themeKey(params.get("theme")));
 const color=params.get("color");
 if(color && /^[0-9a-f]{6}$/i.test(color))look.accent="#"+color;
 look.options.photo=photoShapes.find(shape=>shape===params.get("photo"))??look.options.photo;
 for(const key of ["compact","pattern"] as const) if(params.has(key))look.options[key]=params.get(key)==="1";
 return look;
}
export function previewQuery({key,accent,options}:Look){
 return new URLSearchParams({theme:key,color:accent.slice(1),photo:options.photo,compact:String(+options.compact),pattern:String(+options.pattern)}).toString()
}

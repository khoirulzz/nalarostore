import { test, expect } from "@playwright/test";
import { themeKeys } from "../../shared/store-themes";

test("grouped choices share the same availability across themes, mobile, detail and quick add", async ({page}) => {
  test.setTimeout(120000);
  const base = "/s/uji-varian-ui";
  const api = "/api/public/stores/uji-varian-ui";
  let theme: string = themeKeys[0];
  let requests = 0;
  const variantGroups = [
    {id:"color",name:"Warna",options:[{id:"black",label:"Hitam",image_url:"/images/batiknalaro/tenun.webp"},{id:"red",label:"Merah"}]},
    {id:"height",name:"Tinggi",options:[{id:"30",label:"30 cm"},{id:"33",label:"33 cm"}]},
    {id:"motor",name:"Tipe motor",options:[{id:"mio",label:"Mio"},{id:"vario",label:"Vario"}]},
  ];
  const variants = [
    {id:"11111111-1111-4111-8111-111111111111",sku:"HITAM-VARIO",option_label:"Hitam / 33 cm / Vario",option_ids:["black","33","vario"],status:"active",stock_qty:2,reserved_qty:0,available_stock:2,price_override_idr:219000},
    {id:"22222222-2222-4222-8222-222222222222",sku:"HITAM-MIO",option_label:"Hitam / 30 cm / Mio",option_ids:["black","30","mio"],status:"active",stock_qty:0,reserved_qty:0,available_stock:0,price_override_idr:null},
    {id:"33333333-3333-4333-8333-333333333333",sku:"MERAH-MIO",option_label:"Merah / 30 cm / Mio",option_ids:["red","30","mio"],status:"active",stock_qty:4,reserved_qty:0,available_stock:4,price_override_idr:null},
  ];
  const summary = { id:"part",slug:"shockbreaker",name:"Shockbreaker",category:"Suspensi",price_idr:189000,min_price:189000,max_price:219000,available_stock:6,variant_count:3,primary_image_url:null };
  await page.route("**/api/public/stores/uji-varian-ui**", route => {
    const url = new URL(route.request().url());
    if (url.pathname === api) return route.fulfill({json:{
      store:{id:"store",name:"Toko Uji Varian",slug:"uji-varian-ui",description:"Suku cadang",theme_key:theme},
      settings:{accent:"#6e392d",contact_phone:"",opening_hours:"",pickup_enabled:true,delivery_enabled:false,pickup_address:"",banners:[],policies:""},
    }});
    if (url.searchParams.has("detail")) {
      requests++;
      return route.fulfill({json:{product:{...summary,status:"active",description:"Pilihan shockbreaker",variant_groups:variantGroups,variants}}});
    }
    return route.fulfill({json:{products:[summary]}});
  });
  for (const next of themeKeys) {
    theme = next;
    for (const width of [390, 1280]) {
      await page.setViewportSize({width,height:850});
      await page.goto(base + "/product/shockbreaker");
      await expect(page.getByRole("heading",{name:"Shockbreaker",exact:true})).toBeVisible();
      await expect(page.getByRole("button",{name:"Tambah ke keranjang",exact:true}).filter({visible:true}).first()).toBeDisabled();
      const before = requests;
      await page.getByRole("button",{name:"Vario",exact:true}).click();
      await expect(page.getByRole("button",{name:/Merah.*Tidak cocok/})).toBeDisabled();
      await page.getByRole("button",{name:"Hitam",exact:true}).click();
      await page.getByRole("button",{name:"33 cm",exact:true}).click();
      await expect(page.getByText("SKU HITAM-VARIO")).toBeVisible();
      await expect(page.getByRole("button",{name:"Tambah ke keranjang",exact:true})).toBeEnabled();
      await expect(page.locator(".pdp-price")).toContainText("219.000");
      await expect(page.locator(".sf-gallery img").first()).toHaveAttribute("src",/tenun/);
      expect(requests).toBe(before);
      const layout = await page.evaluate(() => ({
        width: innerWidth,
        scroll: document.documentElement.scrollWidth,
        overflow: [...document.querySelectorAll("main *")].filter(el => el.getBoundingClientRect().right > innerWidth + 2)
          .slice(0,8).map(el => [el.tagName, String(el.className), Math.round(el.getBoundingClientRect().right)]),
      }));
      expect(layout.scroll, `${theme} ${width}: ${JSON.stringify(layout)}`).toBeLessThanOrEqual(layout.width);
      await page.getByRole("button",{name:"Vario",exact:true}).click();
      await expect(page.getByRole("button",{name:"Tambah ke keranjang",exact:true})).toBeDisabled();
    }
  }
  await page.goto(base + "/catalog");
  await page.getByRole("button",{name:"Tambah Shockbreaker ke keranjang",exact:true}).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button",{name:"30 cm",exact:true}).click();
  await expect(dialog.getByRole("button",{name:/Hitam.*Habis/})).toBeDisabled();
  await dialog.getByRole("button",{name:"Merah",exact:true}).click();
  await dialog.getByRole("button",{name:"Mio",exact:true}).click();
  await expect(dialog.getByRole("button",{name:"Tambah ke keranjang",exact:true})).toBeEnabled();
});

import { test, expect } from "@playwright/test";

test("seller shows real loading and failure states, safe publication and additional-store onboarding", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill("owner@local.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill("LocalTest123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/admin$|\/app$/);
  await page.goto("/app/new");
  await page.getByLabel("Nama toko").fill("Toko Uji Seller");
  await page.getByLabel("Link toko").fill("toko-uji-seller");
  await expect(page.getByLabel("Link toko")).toHaveValue("toko-uji-seller");
  await page.getByRole("button", { name:"Buat toko",exact:true }).click();
  await expect(page.getByRole("heading",{name:"Ringkasan toko"})).toBeVisible();
  const guide = page.getByRole("dialog").getByRole("button",{name:"Lewati",exact:true});
  if(await guide.isVisible()) await guide.click();
  await page.goto("/app/new");
  await expect(page.getByRole("heading",{name:"Buat toko baru",exact:true})).toBeVisible();
  // The unavailable availability-check service must not display an endless spinner.
  await page.route("**/api/merchant/slug?*",r=>r.fulfill({status:503,json:{error:"Test outage"}}));
  await page.getByLabel("Nama toko").fill("Toko Berikutnya");
  await expect(page.getByText("Ketersediaan link belum dapat diperiksa.",{exact:false})).toBeVisible();
  await page.unroute("**/api/merchant/slug?*");
  // Billing failure never claims there is no subscription.
  await page.route("**/api/merchant/stores/*/billing",r=>r.fulfill({status:503,json:{error:"Layanan tes tidak tersedia"}}));
  await page.goto("/app/billing");
  await expect(page.getByText("Layanan tes tidak tersedia")).toBeVisible();
  await expect(page.getByText("Belum ada paket langganan aktif.")).toHaveCount(0);
  await page.unroute("**/api/merchant/stores/*/billing");
  await page.getByRole("button",{name:"Coba lagi"}).click();
  await expect(page.getByRole("heading",{name:"Tagihan"})).toBeVisible();
  // Confirm/cancel in a simulated published state; no write to production or test fixture.
  let publishRequests=0;
  await page.route("**/api/merchant/stores",async r=>{
    const response=await r.fetch();
    const data=await response.json();
    await r.fulfill({response,json:{...data,stores:data.stores.map((s:object)=>({...s,status:"published"}))}});
  });
  await page.route("**/api/merchant/stores/*/publish",r=>{
    publishRequests++;
    return r.fulfill({json:{ok:true}});
  });
  await page.goto("/app/settings");
  await page.getByRole("button",{name:"Jeda toko",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Jeda toko?"})).toBeVisible();
  expect(publishRequests).toBe(0);
  await page.getByRole("dialog",{name:"Jeda toko?"}).getByRole("button",{name:"Batal",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Jeda toko?"})).toHaveCount(0);
  expect(publishRequests).toBe(0);
  await page.unroute("**/api/merchant/stores");
  await page.unroute("**/api/merchant/stores/*/publish");
  // Core seller screens at responsive widths, without touching genuine seller records.
  for(const path of ["/app","/app/orders","/app/products","/app/inventory","/app/design","/app/settings","/app/billing"]){
    await page.goto(path);
    await expect(page.locator(".workspace-content h1").first()).toBeVisible();
    for(const width of [360,768,1440]){
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+" @ "+width).toBe(true);
      if(width===360||width===1440) await page.screenshot({path:testInfo.outputPath(path.replace(/\//g,"-")+"-"+width+".png"),fullPage:false});
    }
  }
});

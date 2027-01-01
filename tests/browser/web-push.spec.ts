import { test, expect } from "@playwright/test";

test("browser push is opt-in, handles failure and account switch, and disables locally before revocation",async({page})=>{
  const external:string[]=[];
  await page.route("**/*",r=>{
    const url=new URL(r.request().url());
    if(url.hostname!=="127.0.0.1"){external.push(url.origin);return r.abort();}
    return r.continue();
  });
  await page.setViewportSize({width:320,height:568});
  await page.goto("/tests/browser/fixtures/push-ui.html");
  const enable=page.getByRole("button",{name:"Aktifkan notifikasi",exact:true});
  await expect(enable).toBeVisible();
  expect(await page.evaluate(() => (window as any).pushTest.actions())).toEqual([]);
  await page.getByRole("button",{name:"Ubah ketersediaan server"}).click();
  await expect(enable).toHaveCount(0);
  await expect(page.getByText("Belum tersedia.",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"Ubah ketersediaan server"}).click();
  await page.evaluate(()=> (window as any).pushTest.setFail(true));
  await enable.click();
  await expect(page.getByText("Notifikasi belum berhasil diubah.",{exact:false})).toBeVisible();
  expect(await page.evaluate(()=> (window as any).pushTest.state().enabled)).toBe(false);
  await page.evaluate(()=> (window as any).pushTest.setFail(false));
  await enable.click();
  const disable=page.getByRole("button",{name:"Nonaktifkan notifikasi",exact:true});
  await expect(disable).toBeVisible();
  const installation=await page.evaluate(()=> (window as any).pushTest.state().installationId);
  await page.evaluate(()=> (window as any).pushTest.switchAccount());
  await expect(enable).toBeVisible();
  expect(await page.evaluate(()=> (window as any).pushTest.state().enabled)).toBe(false);
  await enable.click();
  await expect(disable).toBeVisible();
  expect(await page.evaluate(()=> (window as any).pushTest.state().installationId)).not.toBe(installation);
  await disable.click();
  await expect(enable).toBeVisible();
  const actions=await page.evaluate(()=> (window as any).pushTest.actions()) as string[];
  expect(actions.filter(a=>a==="permission")).toHaveLength(1);
  expect(actions.lastIndexOf("gate:false")).toBeLessThan(actions.lastIndexOf("revoke"));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.evaluate(()=> (window as any).pushTest.deny());
  await expect(enable).toHaveCount(0);
  await expect(page.getByText("Izin notifikasi diblokir di pengaturan browser.")).toBeVisible();
  // No live FCM, permission prompt, notifications, or production requests.
  expect(external.filter(origin=>origin.includes("fcmregistrations")||origin.includes("firebaseinstallations")||origin.includes("nalaro.store"))).toEqual([]);
});

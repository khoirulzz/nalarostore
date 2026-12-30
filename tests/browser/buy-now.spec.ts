import { expect, test } from "@playwright/test";

test("live storefront requests only the buy-now SKU and sends only that line to checkout", async ({ page }) => {
  const base = "/s/buy-now-ui";
  const endpoint = "/api/public/stores/buy-now-ui";
  const chosen = "123e4567-e89b-42d3-a456-426614174001";
  const inCart = "123e4567-e89b-42d3-a456-426614174002";
  const product = (slug: string, label: string, variantId: string, price: number) => ({
    id: variantId, slug, name: label, status: "active", category: "Tes",
    description: "", price_idr: price, primary_image_url: null,
    variant_groups: [],
    variants: [{
      id: variantId, sku: slug, option_label: "Satu ukuran", option_ids: [],
      status: "active", available_stock: 6, stock_qty: 6, price_override_idr: null,
    }],
  });
  const chosenProduct = product("produk-langsung", "Produk langsung", chosen, 45000);
  const cartProduct = product("produk-keranjang", "Produk keranjang", inCart, 65000);
  await page.route("**/api/public/capabilities", r => r.fulfill({ json: { liveCheckout: true } }));
  await page.route("**" + endpoint, r => r.fulfill({ json: {
    store: { id: "store", slug: "buy-now-ui", name: "Toko Uji", status: "published", description: "", theme_key: "atelier" },
    settings: { accent: "#434f40", pickup_enabled: true, pickup_address: "Jalan Uji", delivery_enabled: false, shipping_fee_idr: 0 },
  }}));
  const lookups: string[] = [];
  await page.route("**" + endpoint + "/products?*", async r => {
    const q = new URL(r.request().url()).searchParams;
    if (q.has("summary")) return r.fulfill({ json: { products: [chosenProduct, cartProduct] } });
    if (q.get("detail") === "produk-langsung") return r.fulfill({ json: { product: chosenProduct } });
    if (q.has("variants")) {
      const ids = q.get("variants")!;
      lookups.push(ids);
      return r.fulfill({ json: { products: [chosenProduct, cartProduct].filter(p => ids.split(",").includes(p.variants[0].id)) } });
    }
    return r.fulfill({ json: { products: [] } });
  });
  let received: unknown = null;
  await page.route("**" + endpoint + "/checkout", r => {
    received = r.request().postDataJSON();
    return r.fulfill({ json: { tracking_token: "a".repeat(64) } });
  });
  await page.route("**" + endpoint + "/track/**", r => r.fulfill({ status: 404, json: { error: "Contoh pelacakan." } }));
  await page.addInitScript(({ id }) => {
    localStorage.setItem("nalaro-cart-v1:" + location.hostname + ":buy-now-ui", JSON.stringify([{ variant_id: id, quantity: 2 }]));
  }, { id: inCart });
  await page.goto(base + "/product/produk-langsung");
  await page.getByRole("button", { name: "Tambah Produk langsung", exact: true }).click();
  await expect.poll(() => lookups.includes(inCart)).toBe(true);
  lookups.length = 0;
  await page.getByRole("button", { name: "Pesan sekarang", exact: true }).click();
  await expect(page).toHaveURL(base + "/checkout?buy=" + chosen + "&qty=2");
  await expect(page.locator(".checkout-summary")).toContainText("Produk langsung");
  await expect(page.locator(".checkout-summary")).not.toContainText("Produk keranjang");
  expect(lookups.some(ids => ids === chosen)).toBe(true);
  expect(lookups.some(ids => ids.includes(inCart))).toBe(false);
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Pembeli Uji");
  await page.getByLabel("Nomor WhatsApp", { exact: true }).fill("08123456789");
  await page.getByRole("button", { name: /Buat pesanan/ }).click();
  await expect(page).toHaveURL(base + "/track/" + "a".repeat(64));
  expect(received).toMatchObject({
    items: [{ variant_id: chosen, quantity: 2, expected_unit_price: 45000 }],
    expected_total: 90000,
  });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("nalaro-cart-v1:" + location.hostname + ":buy-now-ui") || "[]")))
    .toEqual([{ variant_id: inCart, quantity: 2 }]);
});

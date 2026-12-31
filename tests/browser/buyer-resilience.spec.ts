import { test, expect, type Page } from "@playwright/test";

const base = "/s/buyer-resilience";
const endpoint = "/api/public/stores/buyer-resilience";
const token = "e".repeat(64);
const variantId = "123e4567-e89b-42d3-a456-426614174001";
const item = {
  id: variantId, sku: "tes", option_label: "Satu ukuran", option_ids: [],
  status: "active", available_stock: 5, stock_qty: 5, price_override_idr: null,
};
const product = {
  id: variantId, slug: "produk-uji", name: "Produk Uji", status: "active",
  category: "Tes", description: "", price_idr: 35000, primary_image_url: null,
  variant_groups: [], variants: [item],
};
const settings = {
  accent: "#374a40", pickup_enabled: true, pickup_address: "Jalan Uji",
  delivery_enabled: true, shipping_fee_idr: 10000,
};
async function fixture(page: Page) {
  const state = { detailFailure: false, shopFailure: false, cartFailure: false, price: 35000, stock: 5 };
  const liveProduct = () => ({ ...product, price_idr: state.price,
    variants: [{ ...item, available_stock: state.stock, stock_qty: state.stock }] });
  await page.route("**/api/public/capabilities", r => r.fulfill({ json: { liveCheckout: true } }));
  await page.route("**" + endpoint, r => state.shopFailure
    ? r.fulfill({ status: 503, json: { error: "Tidak tersedia." } })
    : r.fulfill({ json: {
      store: { id: "store", slug: "buyer-resilience", name: "Toko Uji", status: "published", description: "", theme_key: "atelier" },
      settings,
    } }));
  await page.route("**" + endpoint + "/products?*", r => {
    const q = new URL(r.request().url()).searchParams;
    if (q.has("detail"))
      return state.detailFailure
        ? r.fulfill({ status: 503, json: { error: "Jaringan sibuk." } })
        : r.fulfill({ json: { product: liveProduct() } });
    if (q.has("variants") && state.cartFailure)
      return r.fulfill({ status: 503, json: { error: "Jaringan sibuk." } });
    return r.fulfill({ json: { products: [liveProduct()] } });
  });
  await page.addInitScript(({ id }) => {
    localStorage.setItem("nalaro-cart-v1:" + location.hostname + ":buyer-resilience",
      JSON.stringify([{ variant_id: id, quantity: 5 }]));
  }, { id: variantId });
  return state;
}

test("buyer can retry failed product detail and quick add, then buy a separate larger quantity despite a full cart", async ({ page }) => {
  const state = await fixture(page);
  state.detailFailure = true;
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(base + "/product/produk-uji");
  await expect(page.getByRole("heading", { name: "Detail produk belum dapat dimuat." })).toBeVisible();
  state.detailFailure = false;
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Produk Uji", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tambah ke keranjang", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Tambah Produk Uji", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pesan sekarang", exact: true })).toBeEnabled();
  await expect(page.getByRole("status", { name: "Jumlah Produk Uji" })).toHaveText("2");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("link", { name: "Kembali ke katalog", exact: true }).click();
  state.detailFailure = true;
  await page.getByRole("button", { name: "Tambah Produk Uji ke keranjang", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Pilihan produk belum dapat dimuat.")).toBeVisible();
  state.detailFailure = false;
  await dialog.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Produk Uji" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Tambah ke keranjang", exact: true })).toBeDisabled();
});

test("checkout retries the identical request if the first response is lost, without allowing accidental changes", async ({ page }) => {
  const state = await fixture(page);
  const payloads: unknown[] = [];
  await page.route("**" + endpoint + "/checkout", r => {
    payloads.push(r.request().postDataJSON());
    return payloads.length === 1 ? r.abort("connectionreset")
      : r.fulfill({ json: { tracking_token: token } });
  });
  await page.route("**" + endpoint + "/track/**", r => r.fulfill({ status: 404, json: { error: "Contoh pelacakan." } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + "/checkout");
  await expect(page.locator(".store-chat")).toHaveCSS("position", "relative");
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Pembeli Uji");
  await page.getByLabel("Nomor WhatsApp", { exact: true }).fill("08123456789");
  await page.getByRole("button", { name: /Buat pesanan/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Hasil pemesanan belum dapat dipastikan." })).toBeVisible();
  await expect(page.getByLabel("Nama lengkap", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Metode menerima barang")).toBeDisabled();
  expect(payloads).toHaveLength(1);
  // API stock may have changed because order #1 actually reserved it.
  state.stock = 0;
  state.price = 50000;
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "test-results/buyer-uncertain-390.png", fullPage: true });
  await page.getByRole("button", { name: "Periksa hasil pesanan" }).click();
  await expect(page).toHaveURL(base + "/track/" + token);
  expect(payloads).toHaveLength(2);
  expect(payloads[1]).toEqual(payloads[0]);
});

test("checkout refresh failure preserves contact fields and prevents submitting stale stock or totals", async ({ page }) => {
  const state = await fixture(page);
  const payloads: any[] = [];
  await page.route("**" + endpoint + "/checkout", r => {
    payloads.push(r.request().postDataJSON());
    return r.fulfill({ status: 409, json: { error: "Harga Produk Uji berubah. Tinjau kembali keranjang." } });
  });
  await page.goto(base + "/checkout");
  await page.getByLabel("Nama lengkap", { exact: true }).fill("Pembeli Uji");
  await page.getByLabel("Nomor WhatsApp", { exact: true }).fill("08123456789");
  await page.getByRole("button", { name: /Buat pesanan/ }).click();
  await expect(page.getByText("Harga Produk Uji berubah. Tinjau kembali keranjang.")).toBeVisible();
  state.shopFailure = true;
  state.cartFailure = true;
  await page.getByRole("button", { name: "Tinjau harga dan stok terbaru" }).click();
  await expect(page.getByText("Harga dan stok belum dapat diperbarui. Isianmu tetap ada.")).toBeVisible();
  await expect(page.getByLabel("Nama lengkap", { exact: true })).toHaveValue("Pembeli Uji");
  await expect(page.getByRole("button", { name: /Buat pesanan/ })).toBeDisabled();
  state.shopFailure = false;
  state.cartFailure = false;
  state.price = 45000;
  await page.locator(".checkout-page").getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(page.getByLabel("Nomor WhatsApp", { exact: true })).toHaveValue("08123456789");
  await expect(page.getByRole("button", { name: /Buat pesanan/ })).toContainText("225.000");
  await page.getByRole("button", { name: /Buat pesanan/ }).click();
  await expect.poll(() => payloads.length).toBe(2);
  expect(payloads[1].expected_total).toBe(225000);
});

test("tracking retains last known status but hides stale and expired payment instructions", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const order = {
    order_number: "NS-TES-001", order_status: "pending", payment_status: "unpaid",
    fulfillment_status: "unfulfilled", shipping_method: "pickup",
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    reservation_expires_at: new Date(Date.now() + 600000).toISOString(),
    subtotal_idr: 35000, shipping_idr: 0, total_idr: 35000,
  };
  let fail = false;
  await page.route("**" + endpoint + "/track/**", r => fail
    ? r.fulfill({ status: 503, json: { error: "Tidak tersedia." } })
    : r.fulfill({ json: { order, items: [], payment: { bank_details: "Rekening uji", contact_phone: "08123456789" } } }));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(base + "/track/" + token);
  await expect(page.getByText("Rekening uji", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Salin tautan" }).click();
  await expect(page.getByText("Tautan pelacakan disalin.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(token);
  fail = true;
  await page.getByRole("button", { name: "Perbarui status" }).click();
  await expect(page.getByText("Status terbaru belum dapat dimuat.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pesanan diterima." })).toBeVisible();
  await expect(page.getByText("Rekening uji", { exact: true })).not.toBeVisible();
  fail = false;
  order.reservation_expires_at = "2020-01-01T00:00:00Z";
  await page.getByRole("button", { name: "Perbarui status" }).click();
  await expect(page.getByText("Batas waktu pembayaran telah lewat.", { exact: false })).toBeVisible();
  await expect(page.getByText("Rekening uji", { exact: true })).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "test-results/buyer-tracking-expired-320.png", fullPage: true });
});

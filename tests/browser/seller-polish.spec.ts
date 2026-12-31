import { test, expect } from "@playwright/test";

test("seller mobile editor and order operations recover without accidental duplicate writes", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 710 });
  await page.goto("/login");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill("owner@local.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill("LocalTest123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/admin$|\/app$/);
  await page.goto("/app/new");
  await page.getByLabel("Nama toko").fill("Toko Uji Operasional");
  await page.getByRole("button", { name: "Buat toko", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Ringkasan toko" }),
  ).toBeVisible();
  const guide = page
    .getByRole("dialog")
    .getByRole("button", { name: "Lewati", exact: true });
  if (await guide.isVisible()) await guide.click();

  await page.goto("/app/products");
  await page.getByRole("button", { name: "Tambah produk" }).click();
  const save = page.getByRole("button", { name: "Simpan produk" });
  await expect(save).toBeInViewport();
  await page
    .getByLabel("Nama produk", { exact: true })
    .fill("Kopi Röbusta 100%");
  await expect(page.getByLabel("Link produk", { exact: true })).toHaveValue(
    "kopi-robusta-100",
  );
  await page.getByLabel("Link produk", { exact: true }).fill("Kopi khusus");
  await page.getByLabel("Nama produk", { exact: true }).fill("Kopi Baru");
  await expect(page.getByLabel("Link produk", { exact: true })).toHaveValue(
    "kopi-khusus",
  );
  await page.getByLabel("Kategori", { exact: true }).fill("Minuman");
  await page.getByLabel("Harga (Rp)").fill("25000");
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Kembali ke produk" }).click();
  await expect(page.getByLabel("Nama produk", { exact: true })).toHaveValue(
    "Kopi Baru",
  );
  await page.route("**/api/merchant/stores/*/products", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({
      status: 503,
      json: { error: "Jaringan uji terputus" },
    });
  });
  await save.click();
  await expect(page.getByText("Jaringan uji terputus")).toBeVisible();
  await expect(page.getByLabel("Nama produk", { exact: true })).toHaveValue(
    "Kopi Baru",
  );
  await expect(save).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("seller-product-320.png"),
  });
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Batal", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Produk", exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/merchant/stores/*/products");

  // Real authentication/workspace and disposable fixture DB; network fault paths
  // use intercepted responses, never any real order or transaction.
  let stockFailure = true;
  let historyFailure = true;
  let historyReads = 0;
  let releaseHistory!: () => void;
  const initialHistory = new Promise<void>((resolve) => {
    releaseHistory = resolve;
  });
  await page.route("**/api/merchant/stores/*/inventory?*", async (route) => {
    const view = new URL(route.request().url()).searchParams.get("view");
    if (view === "stock" && stockFailure)
      return route.fulfill({
        status: 503,
        json: { error: "Persediaan uji belum tersedia" },
      });
    if (view === "history") {
      historyReads++;
      if (historyFailure) {
        await initialHistory;
        return route.fulfill({
          status: 503,
          json: { error: "Layanan riwayat stok uji mati" },
        });
      }
    }
    return route.fulfill({
      json: {
        hasMore: false,
        stock: [
          {
            id: "sku-fixture",
            name: "Kopi Baru",
            option_label: "Default",
            sku: "KOPI-01",
            stock_qty: 8,
            reserved_qty: 2,
            available_stock: 6,
            low_stock_threshold: 5,
          },
        ],
        movements: [],
      },
    });
  });
  await page.goto("/app/inventory");
  await expect(page.getByText("Persediaan uji belum tersedia")).toBeVisible();
  stockFailure = false;
  await page.getByRole("button", { name: "Riwayat stok" }).click();
  await expect(page.getByText("Memuat riwayat stok…")).toBeVisible();
  await expect(page.getByText("Persediaan uji belum tersedia")).toHaveCount(0);
  releaseHistory();
  await expect(page.getByText("Layanan riwayat stok uji mati")).toBeVisible();
  await expect(page.getByText("Memuat riwayat stok…")).toHaveCount(0);
  const failedReads = historyReads;
  historyFailure = false;
  const retry = page.waitForResponse(
    (response) =>
      response.url().includes("/inventory?") &&
      new URL(response.url()).searchParams.get("view") === "history" &&
      response.ok(),
  );
  await page.getByRole("button", { name: "Coba lagi" }).click();
  await retry;
  expect(historyReads).toBe(failedReads + 1);
  await expect(
    page.getByText("Belum ada riwayat stok", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Persediaan" }).click();
  await page.getByRole("link", { name: "Kelola produk", exact: true }).click();
  await expect(
    page.getByRole("searchbox", { name: "Cari produk" }),
  ).toHaveValue("KOPI-01");

  const oid = "c64a1806-b20c-4e9a-a497-33cc8c5d6032";
  const body = {
    id: oid,
    order_number: "NS-UJI-001",
    customer_name: "Pembeli Dummy",
    contact_email: "dummy@local.test",
    contact_phone: "080000000000",
    total_idr: 27000,
    subtotal_idr: 25000,
    shipping_idr: 2000,
    order_status: "confirmed",
    payment_status: "paid",
    fulfillment_status: "packing",
    shipping_method: "delivery",
    created_at: "2026-12-30T12:30:00Z",
    updated_at: "2026-12-30T12:30:00Z",
    reservation_expires_at: "2026-12-31T12:30:00Z",
    address_json: { address: "Alamat Uji" },
    shipment_reference: "",
  };
  await page.route("**/api/merchant/stores/*/orders?*", (route) =>
    route.fulfill({ json: { orders: [body], hasMore: false } }),
  );
  let failed = true,
    writes = 0,
    latest = false;
  await page.route(`**/api/merchant/stores/*/orders/${oid}`, (route) => {
    if (latest && failed)
      return route.fulfill({
        status: 503,
        json: { error: "Status uji belum tersedia" },
      });
    return route.fulfill({
      json: {
        order: {
          ...body,
          ...(latest
            ? {
                order_status: "processing",
                fulfillment_status: "shipped",
                shipment_reference: "TES-123",
              }
            : {}),
        },
        items: [
          {
            name_snapshot: "Kopi",
            variant_snapshot: "Default",
            quantity: 1,
            line_total_idr: 25000,
          },
        ],
        timeline: [],
      },
    });
  });
  await page.route(
    `**/api/merchant/stores/*/orders/${oid}/fulfillment`,
    async (route) => {
      writes++;
      expect(route.request().postDataJSON()).toEqual({
        status: "shipped",
        reference: "TES-123",
      });
      latest = true;
      await route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("/app/orders");
  await page.getByRole("button", { name: /NS-UJI-001/ }).click();
  await page.getByLabel("Nomor resi / referensi (opsional)").fill("TES-123");
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Tandai dikirim" }).click();
  expect(writes).toBe(0);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Tandai dikirim" }).click();
  await expect(
    page.getByText(/Status terakhir belum dapat diperbarui/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tandai dikirim" }),
  ).toBeDisabled();
  expect(writes).toBe(1);
  failed = false;
  await page.getByRole("button", { name: "Coba lagi" }).click();
  await expect(page.getByText("Referensi pengiriman: TES-123")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tandai dikirim" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Selesai dikirim" }),
  ).toBeEnabled();
  expect(writes).toBe(1);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 320 || width === 1440)
      await page.screenshot({
        path: testInfo.outputPath(`seller-order-${width}.png`),
      });
  }
});

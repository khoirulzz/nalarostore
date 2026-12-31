import { test, expect as baseExpect } from "@playwright/test";
const expect = baseExpect.configure({ timeout: 15000 });

test("admin creates an internal package, previews drafts, manages access and deletes with three confirmations", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill("owner@local.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill("LocalTest123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/admin$/);
  await page
    .locator(".admin-mobile-nav")
    .getByRole("button", { name: "Paket", exact: true })
    .click();
  await expect(page.locator(".admin-kpis")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Paket & harga",
  );
  await expect(
    page.getByText("Belum ada paket publik aktif", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Buat paket", exact: true }).click();
  await page
    .getByLabel("Nama paket", { exact: true })
    .fill("Program Mitra Khusus");
  await expect(page.getByLabel("Kode paket", { exact: true })).toHaveValue(
    "program-mitra-khusus",
  );
  await page.getByLabel("Harga bulanan (Rp)", { exact: true }).fill("0");
  await page.getByLabel("Jumlah produk", { exact: true }).fill("1");
  await page
    .getByLabel("Pesanan per bulan (periode UTC)", { exact: true })
    .fill("5");
  await page
    .getByLabel("Unggahan gambar per bulan (MB)", { exact: true })
    .fill("100");
  await page.getByRole("button", { name: "Simpan paket", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Program Mitra Khusus", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/admin-packages-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Buat paket", exact: true }).click();
  await page.getByLabel("Nama paket", { exact: true }).fill("Paket Bertumbuh");
  await page.getByLabel("Harga bulanan (Rp)", { exact: true }).fill("50000");
  await page.getByLabel("Jumlah produk", { exact: true }).fill("10");
  await page.getByLabel("Tampilkan di halaman paket").check();
  await page.getByRole("button", { name: "Simpan paket", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Paket Bertumbuh", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("1 paket publik aktif", { exact: true }),
  ).toBeVisible();
  await page
    .locator(".admin-mobile-nav")
    .getByRole("button", { name: "Billing", exact: true })
    .click();
  await page
    .getByLabel("Rekening / instruksi pembayaran Nalaro")
    .fill("Transfer ke Bank Uji 123456 Nalaro");
  await page.getByRole("button", { name: "Simpan kebijakan" }).click();
  await expect(page.getByText("Kebijakan billing disimpan.")).toBeVisible();
  await page.goto("/app/new");
  await page.getByLabel("Nama toko").fill("Toko Audit Admin");
  await page.getByLabel("Link toko").fill("toko-audit-admin");
  await page.getByRole("button", { name: "Buat toko", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Siapkan toko, lalu mulai berjualan." }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Lewati", exact: true })
    .click();
  await page.screenshot({
    path: "test-results/store-setup-mobile.png",
    fullPage: true,
  });
  await page.goto("/admin");
  const record = page
    .locator(".admin-record")
    .filter({ hasText: "Toko Audit Admin" });
  expect(
    await record
      .getByRole("link", { name: "Pratinjau", exact: true })
      .getAttribute("href"),
  ).toMatch(/\?adminStore=/);
  const pilotButton = record.getByRole("button", { name: "Atur pilot" });
  await pilotButton.click();
  const pilotDialog = page.getByRole("dialog", { name: "Atur masa pilot" });
  await expect(
    pilotDialog.getByRole("button", { name: "Tutup dialog" }),
  ).toHaveCount(1);
  await expect(pilotDialog).toContainText("Toko Audit Admin");
  await expect(pilotDialog).toContainText(
    "tagihan belum lunas sebelumnya dibatalkan",
  );
  await page.keyboard.press("Escape");
  await expect(pilotDialog).toHaveCount(0);
  await expect(pilotButton).toBeFocused();
  await record
    .getByRole("button", { name: "Kelola toko", exact: true })
    .click();
  await page.getByRole("link", { name: "Pratinjau toko", exact: true }).click();
  await expect(page.locator(".preview-banner")).toBeVisible();
  await expect(page.locator(".store-logo")).toHaveText("Toko Audit Admin");
  await expect(
    page.getByText("Toko belum tersedia.", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Kembali ke pengaturan" }).click();
  await expect(page).toHaveURL(/admin\?tab=overview&store=/);
  const price = await page
    .getByLabel("Paket yang diberikan")
    .locator("option")
    .filter({ hasText: "Program Mitra Khusus" })
    .getAttribute("value");
  await page.getByLabel("Paket yang diberikan").selectOption(price!);
  await page.getByLabel("Masa akses (hari)").fill("180");
  await page
    .getByLabel("Alasan penetapan")
    .fill("Program mitra internal untuk audit");
  const assign = page.getByRole("button", { name: "Terapkan paket pengganti" });
  await assign.click();
  const assignConfirm = page.getByRole("dialog", {
    name: "Konfirmasi penggantian paket",
  });
  await expect(assignConfirm).toContainText("Program Mitra Khusus");
  await expect(assignConfirm).toContainText("180 hari");
  await expect(assignConfirm).toContainText(
    "Program mitra internal untuk audit",
  );
  await assignConfirm
    .getByRole("button", { name: "Batal", exact: true })
    .click();
  await expect(assign).toBeFocused();
  await expect(page.getByLabel("Masa akses (hari)")).toHaveValue("180");
  await assign.click();
  // A failed request stays in the dialog, preserving the chosen package and reason.
  await page.route("**/api/admin/stores/*/subscription", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Server uji tidak tersedia" },
    }),
  );
  await assignConfirm.getByRole("button", { name: "Ya, ganti paket" }).click();
  await expect(assignConfirm.getByRole("alert")).toContainText(
    "Server uji tidak tersedia",
  );
  await page.unroute("**/api/admin/stores/*/subscription");
  await assignConfirm.getByRole("button", { name: "Ya, ganti paket" }).click();
  await expect(page.getByRole("status")).toHaveText("Perubahan tersimpan.");
  await page
    .getByRole("link", { name: "Kelola isi toko", exact: true })
    .click();
  await expect(page.locator(".workspace-current-store")).toHaveText(
    "Toko Audit Admin",
  );
  await page.goto("/app/billing");
  await expect(page.locator(".seller-subscription-list")).toContainText(
    "Program Mitra Khusus",
  );
  await page
    .locator(".seller-plan")
    .filter({ hasText: "Paket Bertumbuh" })
    .getByRole("button")
    .click();
  await expect(
    page.getByRole("dialog", { name: "Ganti paket toko" }),
  ).toContainText("paket lama dihentikan");
  await page
    .getByRole("button", { name: "Setuju & buat tagihan", exact: true })
    .click();
  await expect(page.getByText(/Menunggu pembayaran paket/)).toBeVisible();
  await expect(page.locator(".seller-subscription-list")).toContainText(
    "Program Mitra Khusus",
  );
  const invoice = await page
    .locator(".seller-invoice-row strong")
    .first()
    .innerText();
  await page.goto("/admin");
  await page
    .locator(".admin-record")
    .filter({ hasText: invoice })
    .getByRole("button", { name: "Verifikasi pembayaran", exact: true })
    .click();
  const invoiceDialog = page.getByRole("dialog", {
    name: "Verifikasi pembayaran",
  });
  await expect(invoiceDialog).toContainText("Toko Audit Admin");
  await expect(invoiceDialog).toContainText(invoice);
  await expect(invoiceDialog).toContainText("50.000");
  await page
    .getByRole("button", { name: "Ya, verifikasi", exact: true })
    .click();
  await expect(
    page.locator(".admin-record").filter({ hasText: invoice }),
  ).toContainText("Dibayar");
  await page
    .locator(".admin-record")
    .filter({ hasText: "Toko Audit Admin" })
    .getByRole("button", { name: "Kelola toko", exact: true })
    .click();
  await expect(page.locator(".admin-store-stats")).toContainText(
    "Paket Bertumbuh",
  );
  await page
    .getByLabel("Alasan perubahan status")
    .fill("Tinjauan ulang data toko");
  await page
    .getByRole("button", { name: "Nonaktifkan toko", exact: true })
    .click();
  const statusConfirm = page.getByRole("dialog", {
    name: "Konfirmasi penonaktifan toko",
  });
  await expect(statusConfirm).toContainText("Toko Audit Admin");
  await expect(statusConfirm).toContainText("Tinjauan ulang data toko");
  await statusConfirm
    .getByRole("button", { name: "Batal", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Nonaktifkan toko", exact: true }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: "Nonaktifkan toko", exact: true })
    .click();
  await statusConfirm.getByRole("button", { name: "Ya, nonaktifkan" }).click();
  await expect(
    page.getByRole("button", { name: "Aktifkan kembali sebagai Draft" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/admin-store-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: "test-results/admin-store-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Hapus toko", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Konfirmasi 1 dari 3" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Lanjutkan", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Konfirmasi 2 dari 3" }),
  ).toBeVisible();
  await page
    .getByLabel("Ketik nama toko persis: Toko Audit Admin")
    .pressSequentially("Toko Audit Admin");
  await expect(
    page.getByLabel("Ketik nama toko persis: Toko Audit Admin"),
  ).toHaveValue("Toko Audit Admin");
  await page.getByRole("button", { name: "Lanjutkan", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Data toko tidak bisa dipulihkan.",
      exact: true,
    }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/admin-delete-final.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Ya, hapus permanen", exact: true })
    .click();
  await expect(page).toHaveURL(/admin\?tab=overview$/);
  await expect(
    page.locator(".admin-record").filter({ hasText: "Toko Audit Admin" }),
  ).toHaveCount(0);
});

test("admin distinguishes loading, failed requests and empty states; verifies billing refresh, logout and role denial", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/login");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill("owner@local.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill("LocalTest123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/admin$/);
  await expect(
    page.getByRole("heading", { name: "Toko terdaftar" }),
  ).toBeVisible();

  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/admin/overview", async (route) => {
    await delayed;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Database uji tidak tersedia." }),
    });
  });
  await page.goto("/admin");
  await expect(page.getByText("Memuat data platform…")).toBeVisible();
  await expect(page.getByText("Belum ada toko terdaftar")).toHaveCount(0);
  release();
  await expect(page.getByRole("alert")).toContainText(
    "Database uji tidak tersedia.",
  );
  await expect(page.getByText("Belum ada invoice langganan")).toHaveCount(0);
  await page.unroute("**/api/admin/overview");
  await page.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Toko terdaftar" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".admin-kpis strong").nth(1)).not.toHaveText("—");
  await expect(page.locator(".admin-kpis strong").nth(2)).not.toHaveText("—");

  // A known empty response should be distinct from the failed request above.
  await page.route("**/api/admin/leads", (route) =>
    route.fulfill({ json: { leads: [] } }),
  );
  await page
    .locator(".admin-mobile-nav")
    .getByRole("button", { name: "Pengajuan", exact: true })
    .click();
  await expect(
    page.getByText("Belum ada pengajuan", { exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/admin/leads");

  await page.route("**/api/admin/outbox", (route) =>
    route.fulfill({ json: { events: [] } }),
  );
  await page
    .locator(".admin-mobile-nav")
    .getByRole("button", { name: "Notifikasi", exact: true })
    .click();
  await expect(
    page.getByText("Tidak ada notifikasi yang menunggu", { exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/admin/outbox");

  await page
    .locator(".admin-mobile-nav")
    .getByRole("button", { name: "Billing", exact: true })
    .click();
  await expect(page.getByLabel("Masa tenggang (hari)")).toBeVisible();
  const refreshed = page.waitForResponse(
    (r) =>
      r.url().includes("/api/admin/billing-settings") &&
      r.request().method() === "GET",
  );
  await page.getByRole("button", { name: "Muat ulang data" }).click();
  expect((await refreshed).ok()).toBe(true);
  await expect(page.getByLabel("Masa tenggang (hari)")).toBeVisible();

  // Visual check on multiple viewports without reusing the owner's real account.
  for (const width of [320, 360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/admin-billing-${width}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Keluar dari admin" }).click();
  await expect(page).toHaveURL(/login$/);

  const firebase = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1";
  const email = `admin-audit-seller-${Date.now()}@local.test`;
  const signup = await (
    await request.post(firebase + "/accounts:signUp?key=fake-emulator-key", {
      data: { email, password: "LocalTest123", returnSecureToken: true },
    })
  ).json();
  const verified = await request.post(
    firebase + "/accounts:update?key=fake-emulator-key",
    {
      headers: { authorization: "Bearer owner" },
      data: { localId: signup.localId, emailVerified: true },
    },
  );
  expect(verified.ok()).toBe(true);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Kata sandi", { exact: true }).fill("LocalTest123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/app(?:\/new)?$/);
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Akses khusus pemilik platform." }),
  ).toBeVisible();
  await expect(page.locator(".admin-record")).toHaveCount(0);
  const login = await (
    await request.post(
      firebase + "/accounts:signInWithPassword?key=fake-emulator-key",
      {
        data: { email, password: "LocalTest123", returnSecureToken: true },
      },
    )
  ).json();
  expect(
    (
      await request.get("/api/admin/overview", {
        headers: { authorization: `Bearer ${login.idToken}` },
      })
    ).status(),
  ).toBe(403);
  expect((await request.get("/api/admin/overview")).status()).toBe(401);
});

test("admin queues support focused filter, search, pagination and payment shortcut on narrow and wide screens", async ({
  page,
}) => {
  const stores = Array.from({ length: 19 }, (_, i) => ({
    id: `store-${i}`,
    slug: `audit-${i}`,
    name: `Warung Uji ${i}`,
    owner_email: `seller${i}@local.test`,
    status: i % 2 ? "published" : "draft",
    plan_name: "Paket Uji",
    pilot_until: null,
  }));
  const invoices = Array.from({ length: 12 }, (_, i) => ({
    id: `invoice-${i}`,
    invoice_number: `QA-INV-${i}`,
    store_id: stores[i].id,
    status: i % 3 ? "paid" : "unpaid",
    amount_idr: 50000,
    period_start: "2026-12-01T00:00:00Z",
    period_end: "2027-01-01T00:00:00Z",
  }));
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: { stores, invoices, outbox: [], counts: { unpaid: 4, leads: 6 } },
    }),
  );
  await page.goto("/login");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill("owner@local.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill("LocalTest123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page).toHaveURL(/admin$/);
  const storeRegion = page.getByRole("region", { name: "Toko terdaftar" });
  const invoiceRegion = page.getByRole("region", { name: "Invoice langganan" });
  await expect(storeRegion.locator(".admin-record")).toHaveCount(8);
  await expect(storeRegion.getByRole("status")).toHaveText("19 dari 19 toko");
  await storeRegion
    .getByRole("button", { name: "Halaman berikutnya: toko" })
    .click();
  await expect(storeRegion.locator(".admin-record").first()).toContainText(
    "Warung Uji 8",
  );
  await storeRegion
    .getByRole("button", { name: "Halaman berikutnya: toko" })
    .click();
  await expect(storeRegion.locator(".admin-record")).toHaveCount(3);
  await storeRegion.getByLabel("Status toko").selectOption("published");
  await expect(storeRegion.getByRole("status")).toHaveText("9 dari 19 toko");
  await expect(storeRegion.locator(".admin-record").first()).toContainText(
    "Warung Uji 1",
  );
  await storeRegion
    .getByRole("button", { name: "Halaman berikutnya: toko" })
    .click();
  await expect(storeRegion.locator(".admin-record")).toHaveCount(1);
  await page
    .getByRole("searchbox", { name: "Cari toko atau invoice" })
    .fill("Warung Uji 3");
  await expect(storeRegion.locator(".admin-record")).toHaveCount(1);
  await expect(storeRegion.locator(".admin-record").first()).toContainText(
    "Warung Uji 3",
  );
  await page
    .getByRole("searchbox", { name: "Cari toko atau invoice" })
    .fill("");
  await expect(storeRegion.locator(".admin-record")).toHaveCount(8);
  await page.getByRole("link", { name: "Tagihan menunggu (4)" }).click();
  await expect(invoiceRegion.getByLabel("Status invoice")).toHaveValue(
    "attention",
  );
  await expect(invoiceRegion.locator(".admin-record")).toHaveCount(4);
  await expect(invoiceRegion.getByRole("status")).toHaveText(
    "4 dari 12 invoice",
  );

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `test-results/admin-queues-${width}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/admin/outbox", (route) =>
    route.fulfill({
      json: {
        events: [
          {
            id: "outbox-1",
            topic: "email",
            status: "failed",
            attempts: 4,
            store_name: "Warung Uji Alfa",
            next_attempt_at: "2026-12-01",
            created_at: "2026-12-01",
          },
          {
            id: "outbox-2",
            topic: "email",
            status: "pending",
            attempts: 0,
            store_name: "Warung Uji Beta",
            next_attempt_at: "2026-12-01",
            created_at: "2026-12-01",
          },
        ],
      },
    }),
  );
  await page
    .locator(".admin-mobile-nav")
    .getByRole("button", { name: "Notifikasi", exact: true })
    .click();
  await page.getByLabel("Status notifikasi").selectOption("failed");
  await expect(page.locator(".admin-record")).toHaveCount(1);
  await expect(page.locator(".admin-record")).toContainText("Warung Uji Alfa");
  await expect(
    page.getByText("Pengiriman email belum dikonfigurasi", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pengiriman belum siap" }),
  ).toBeDisabled();
  await page.getByRole("searchbox", { name: "Cari notifikasi" }).fill("Beta");
  await expect(page.getByText("Notifikasi tidak ditemukan")).toBeVisible();

  await page.route("**/api/admin/leads", (route) =>
    route.fulfill({
      json: {
        leads: [
          {
            id: "lead-1",
            business_name: "Usaha Alfa",
            contact_name: "Kontak Alfa",
            contact_email: "alfa@local.test",
            contact_phone: "123456789",
            project_brief: "[PENGAJUAN PROGRAM UMKM]",
            status: "new",
          },
          {
            id: "lead-2",
            business_name: "Usaha Beta",
            contact_name: "Kontak Beta",
            contact_email: "beta@local.test",
            contact_phone: "123456790",
            project_brief: "Prospek",
            status: "closed",
          },
        ],
      },
    }),
  );
  await page
    .locator(".admin-mobile-nav")
    .getByRole("button", { name: "Pengajuan", exact: true })
    .click();
  await page.getByLabel("Status pengajuan").selectOption("attention");
  await expect(page.locator(".admin-record")).toHaveCount(1);
  await expect(page.locator(".admin-record")).toContainText("Usaha Alfa");
  await page.getByLabel("Status pengajuan").selectOption("all");
  await page
    .getByRole("searchbox", { name: "Cari pengajuan" })
    .fill("beta@local.test");
  await expect(page.locator(".admin-record")).toHaveCount(1);
  await expect(page.locator(".admin-record")).toContainText("Usaha Beta");
});

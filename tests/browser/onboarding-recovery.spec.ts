import { test, expect } from "@playwright/test";
const emu =
  "http://127.0.0.1:9099/emulator/v1/projects/demo-nalarostore/oobCodes";
const base = "http://127.0.0.1:5175";
test("buyer verification on a different browser and recovery preserve buyer context", async ({
  page,
  browser,
  request,
}) => {
  await page.goto("/buyer/register");
  await page
    .getByLabel("Email", { exact: true })
    .fill("onboarding-cross-device@local.test");
  await page.getByLabel("Kata sandi", { exact: true }).fill("BuyerReady123");
  await page.getByRole("button", { name: "Buat akun", exact: true }).click();
  await expect(page).toHaveURL(/verify\?buyer=1/);
  const codes = async (kind: string) =>
    (await (await request.get(emu)).json()).oobCodes.find(
      (c: any) =>
        c.email === "onboarding-cross-device@local.test" &&
        c.requestType === kind,
    );
  const verification = await codes("VERIFY_EMAIL");
  expect(verification).toBeTruthy();
  const different = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  const mobile = await different.newPage();
  const verifyUrl =
    base +
    "/auth/action?mode=verifyEmail&oobCode=" +
    verification.oobCode +
    "&continueUrl=" +
    encodeURIComponent(base + "/verify?buyer=1");
  await mobile.goto(verifyUrl);
  await mobile
    .getByRole("button", { name: "Konfirmasi email", exact: true })
    .click();
  await expect(
    mobile.getByRole("heading", { name: "Verifikasi berhasil" }),
  ).toBeVisible();
  await expect(
    mobile.getByRole("link", { name: "Masuk ke akun" }),
  ).toHaveAttribute("href", "/buyer/login");
  expect(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await mobile.getByRole("link", { name: "Masuk ke akun" }).click();
  await mobile.getByRole("link", { name: "Lupa kata sandi?" }).click();
  await expect(mobile).toHaveURL(/forgot-password\?buyer=1/);
  // The URL can change before React finishes rendering the lazy route.
  // Scope the email to the recovery form, not the sign-in form being replaced.
  const recovery = mobile.locator("form").filter({
    has: mobile.getByRole("heading", { name: "Lupa kata sandi", exact: true }),
  });
  await expect(recovery).toBeVisible();
  const resetEmail = recovery.getByLabel("Email", { exact: true });
  await resetEmail.fill("onboarding-cross-device@local.test");
  await expect(resetEmail).toHaveValue("onboarding-cross-device@local.test");
  const resetResponse = mobile.waitForResponse(
    (response) =>
      response.url().startsWith("http://127.0.0.1:9099/") &&
      response.url().includes("accounts:sendOobCode") &&
      response.request().postDataJSON()?.requestType === "PASSWORD_RESET",
  );
  await recovery
    .getByRole("button", { name: "Kirim tautan pemulihan" })
    .click();
  const sent = await resetResponse;
  expect(sent.ok()).toBe(true);
  expect(sent.request().postDataJSON()).toMatchObject({
    email: "onboarding-cross-device@local.test",
    continueUrl: base + "/buyer/login",
  });
  await expect(recovery.getByText(/Jika email terdaftar/)).toBeVisible();
  const reset = await codes("PASSWORD_RESET");
  expect(reset).toBeTruthy();
  await mobile.goto(
    base +
      "/auth/action?mode=resetPassword&oobCode=" +
      reset.oobCode +
      "&continueUrl=" +
      encodeURIComponent(base + "/buyer/login"),
  );
  await mobile
    .getByLabel("Kata sandi", { exact: true })
    .fill("BuyerChanged123");
  await mobile.getByRole("button", { name: "Simpan kata sandi baru" }).click();
  await expect(mobile.getByText(/Kata sandi diperbarui/)).toBeVisible();
  await mobile.getByRole("link", { name: "Masuk ke akun" }).click();
  await expect(mobile).toHaveURL(/buyer\/login/);
  await mobile
    .getByLabel("Email", { exact: true })
    .fill("onboarding-cross-device@local.test");
  await mobile
    .getByLabel("Kata sandi", { exact: true })
    .fill("BuyerChanged123");
  await mobile.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(mobile).toHaveURL(/account$/);
  await different.close();
});
test("missing and invalid recovery links offer safe retry and a new request", async ({
  page,
}) => {
  await page.goto(
    "/auth/action?mode=resetPassword&continueUrl=" +
      encodeURIComponent("https://example.invalid/buyer/login"),
  );
  await expect(page.getByRole("alert")).toHaveText(
    /Tautan pemulihan tidak lengkap/,
  );
  await expect(
    page.getByRole("link", { name: "Minta tautan baru" }),
  ).toHaveAttribute("href", "/forgot-password");
  await expect(
    page.getByRole("link", { name: "Masuk ke akun" }),
  ).toHaveAttribute("href", "/login");
  await page.goto("/auth/action?mode=resetPassword&oobCode=invalid&buyer=1");
  await expect(page.getByRole("alert")).toHaveText(/Tautan tidak valid/);
  await expect(
    page.getByRole("button", { name: "Periksa lagi" }),
  ).toBeEnabled();
  await expect(
    page.getByRole("link", { name: "Minta tautan baru" }),
  ).toHaveAttribute("href", "/forgot-password?buyer=1");
});

test("landing pricing separates unconfigured promotions from actual active prices", async ({
  page,
}) => {
  let active = false;
  await page.route("**/api/public/plans", (route) =>
    route.fulfill({
      json: {
        plans: active
          ? [
              {
                code: "starter",
                name: "Starter",
                prices: [{ billing_interval: "monthly", amount_idr: 79000 }],
                entitlements: [],
              },
            ]
          : [],
      },
    }),
  );
  await page.goto("/");
  const card = page.locator(".pricing-card-highlight");
  await expect(card).toContainText("Rp69.000");
  await expect(card).toContainText("belum tersedia untuk dipesan");
  active = true;
  await page.reload();
  await expect(card).toContainText("Rp79.000");
  await expect(
    card.getByRole("link", { name: "Mulai buka toko" }),
  ).toBeVisible();
  await expect(
    page.locator(".pricing-card").filter({ hasText: "Growth" }),
  ).toContainText("belum tersedia untuk dipesan");
});

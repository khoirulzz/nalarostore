import { test, expect } from "@playwright/test";
test("Android download recommends available ABI and preserves explicit universal fallback", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: {
        platform: "Android",
        getHighEntropyValues: async () => ({
          architecture: "arm",
          bitness: "64",
        }),
      },
    });
  });
  await page.route("https://downloads.nalaro.store/**/release.json", (route) =>
    route.fulfill({
      json: {
        version: "26.0.2.2",
        versionCode: 11,
        files: [
          { abi: "arm64-v8a", bytes: 30_000_000, sha256: "a".repeat(64) },
        ],
      },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.goto("/");
  const section = page.locator("#seller-center");
  await section.scrollIntoViewIfNeeded();
  await expect(
    section.getByRole("link", { name: "Unduh APK Android" }),
  ).toHaveAttribute("href", /arm64-v8a-release\.apk$/);
  await section.getByText("Pilih versi APK lain").click();
  await expect(
    section.getByRole("link", { name: /Universal/ }),
  ).toHaveAttribute("href", /universal-release\.apk$/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
});

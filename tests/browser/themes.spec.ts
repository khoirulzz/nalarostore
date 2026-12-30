import {test,expect} from "@playwright/test";
import {themeKeys} from "../../shared/store-themes";
import {themes} from "../../src/live/storefront/themes";

test("demo themes preserve the catalog and fit the viewport", async ({page}) => {
  await page.goto("/demo/nalaro-fashion");
  const cards = page.locator(".sf-product-tile h3");
  await expect(cards).toHaveCount(10);
  const original = await cards.allTextContents();
  for (const key of themeKeys) {
    await page.getByLabel("Coba tema").selectOption(key);
    const shop = page.locator(".live-store.sf-store");
    await expect(shop).toHaveAttribute("data-theme", key);
    await expect(shop).toHaveAttribute("data-photo", themes[key].options.photo);
    await expect(cards).toHaveText(original);
    for (const width of [320,390,768,1280]) {
      await page.setViewportSize({width,height:820});
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  }
  await page.locator(".sf-category-pill").nth(1).click();
  await expect(page.locator(".sf-store")).toHaveAttribute("data-theme","ruang");
  await page.locator(".sf-quick-add").first().click();
  await expect(page.locator(".sf-cart-count")).toHaveText("1");
});

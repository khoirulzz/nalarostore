import { describe, expect, it } from "vitest";
import {
  accentForeground,
  addToCart,
  directCheckoutSelection,
  filterCatalog,
  orderProgress,
  readCart,
} from "../src/live/storefront/model";
import { type Product, type Variant } from "../src/live/api";

const variant: Variant = {
  id: "one",
  sku: "SKU",
  option_label: "Biru",
  price_override_idr: null,
  stock_qty: 5,
  available_stock: 5,
  status: "active",
};
const product: Product = {
  id: "p",
  name: "Kemeja Biru",
  slug: "kemeja",
  description: "",
  category: "Pakaian",
  price_idr: 100000,
  primary_image_url: null,
  status: "active",
  variants: [variant],
};
describe("storefront cart rules", () => {
  it("accounts for existing quantities and never reports a successful add at the stock limit", () => {
    const first = addToCart([{ variant_id: "one", quantity: 4 }], variant, 3);
    expect(first.added).toBe(1);
    expect(first.lines[0].quantity).toBe(5);
    const second = addToCart(first.lines, variant, 1);
    expect(second.added).toBe(0);
    expect(second.lines).toBe(first.lines);
    expect(second.error).not.toBe("");
  });
  it("rejects unavailable, inactive, fractional, and invalid quantities without creating zero-quantity lines", () => {
    for (const v of [
      { ...variant, available_stock: 0 },
      { ...variant, status: "inactive" as const },
      { ...variant, available_stock: NaN },
    ])
      expect(addToCart([], v, 1).lines).toEqual([]);
    for (const q of [0, -1, 1.5, NaN])
      expect(addToCart([], variant, q).added).toBe(0);
    expect(
      addToCart([], { ...variant, available_stock: 1000 }, 120).lines[0]
        .quantity,
    ).toBe(99);
  });
  it("validates stored lines, deduplicates variants, and tolerates corrupted storage", () => {
    expect(readCart("invalid")).toEqual([]);
    expect(
      readCart(
        JSON.stringify([
          null,
          { variant_id: "one", quantity: 2 },
          { variant_id: "one", quantity: 3 },
          { variant_id: "two", quantity: 100 },
          { quantity: 1 },
        ]),
      ),
    ).toEqual([{ variant_id: "one", quantity: 2 }]);
  });
});
it("filters URL queries using variant prices and stock without mutating catalog order", () => {
  const cheaper = {
    ...product,
    id: "cheap",
    name: "Kemeja Putih",
    variants: [{ ...variant, price_override_idr: 50000 }],
  };
  const sold = {
    ...product,
    id: "sold",
    variants: [{ ...variant, available_stock: 0 }],
  };
  const products = [product, cheaper, sold];
  expect(
    filterCatalog(
      products,
      new URLSearchParams(
        "q=KEMEJA&category=Pakaian&min=40000&max=60000&stock=1",
      ),
    ),
  ).toEqual([cheaper]);
  expect(filterCatalog(products, new URLSearchParams("sort=low"))[0]).toBe(
    cheaper,
  );
  expect(products[0]).toBe(product);
});
it("uses actual fulfillment branches and does not advance canceled or unpaid orders", () => {
  const order = {
    order_status: "pending",
    payment_status: "unpaid",
    fulfillment_status: "unfulfilled",
    shipping_method: "pickup",
  };
  expect(orderProgress(order).find((s) => s.state === "current")?.name).toBe(
    "Pembayaran diverifikasi",
  );
  const pickup = orderProgress({
    ...order,
    order_status: "processing",
    payment_status: "paid",
    fulfillment_status: "pickup_ready",
  });
  expect(pickup.find((s) => s.state === "current")?.name).toBe("Siap diambil");
  expect(pickup.some((s) => s.name === "Dalam pengiriman")).toBe(false);
  expect(
    orderProgress({
      ...order,
      shipping_method: "local_flat",
      payment_status: "paid",
      fulfillment_status: "shipped",
    }).find((s) => s.state === "current")?.name,
  ).toBe("Dalam pengiriman");
  expect(
    orderProgress({ ...order, order_status: "canceled" }).some(
      (s) => s.state === "current",
    ),
  ).toBe(false);
  expect(
    orderProgress({
      ...order,
      payment_status: "paid",
      fulfillment_status: "picked_up",
    }).every((s) => s.state === "done"),
  ).toBe(true);
});
it("keeps merchant accent foreground readable on light and dark colors", () => {
  expect(accentForeground("#ffffff")).toBe("#151515");
  expect(accentForeground("#000000")).toBe("#fff");
  expect(accentForeground("#f6ed00")).toBe("#151515");
});

it("preserves admin context only on links inside the same preview", async () => {
  const { previewDestination } = await import("../src/live/storefront/navigation");
  expect(previewDestination("/preview/store-a/catalog?q=batik", "/preview/store-a/", "?adminStore=store-a")).toBe("/preview/store-a/catalog?q=batik&adminStore=store-a");
  expect(previewDestination("/preview/store-a/product/kemeja", "/preview/store-a/catalog", "?adminStore=store-a&q=batik")).toBe("/preview/store-a/product/kemeja?adminStore=store-a");
  expect(previewDestination("/preview/store-b/cart", "/preview/store-a/", "?adminStore=store-a")).toBe("/preview/store-b/cart");
  expect(previewDestination("/preview/store-a/catalog", "/preview/store-a/", "?adminStore=store-b")).toBe("/preview/store-a/catalog");
  expect(previewDestination("https://elsewhere.example/preview/store-a/cart", "/preview/store-a/", "?adminStore=store-a")).toBe("https://elsewhere.example/preview/store-a/cart");
  expect(previewDestination("/preview/store-a/catalog", "/preview/store-a/", "")).toBe("/preview/store-a/catalog");
});

it("checkout phone validation rejects punctuation-only and letters in both client and API", async () => {
  const { isCheckoutPhone } = await import("../shared/checkout-contact");
  const { checkoutSchema } = await import("../worker/lib/commerce");
  const order = {
    idempotency_key: "123e4567-e89b-42d3-a456-426614174000",
    items: [{ variant_id: "123e4567-e89b-42d3-a456-426614174001", quantity: 1, expected_unit_price: 100000 }],
    expected_total: 100000,
    customer_name: "Pembeli Contoh",
    contact_email: "",
    address: "",
    shipping_method: "pickup",
  };
  for (const phone of ["08123456789", "+62 (812) 3456-789", " 08123456789 "]) {
    expect(isCheckoutPhone(phone)).toBe(true);
    expect(checkoutSchema.safeParse({ ...order, contact_phone: phone }).success).toBe(true);
  }
  for (const phone of ["abcdefgh", "--------", "123----", "81234567+9", "1234567890123456"]) {
    expect(isCheckoutPhone(phone)).toBe(false);
    expect(checkoutSchema.safeParse({ ...order, contact_phone: phone }).success).toBe(false);
  }
});

it("parses buy-now intent separately from cart and rejects malformed selection", () => {
  expect(directCheckoutSelection("?buy=sku-one&qty=3")).toEqual({ requested: true, line: { variant_id: "sku-one", quantity: 3 } });
  expect(directCheckoutSelection("?q=kemeja")).toEqual({ requested: false, line: null });
  for (const query of ["?buy=sku-one", "?qty=4", "?buy=sku-one&qty=0", "?buy=sku-one&qty=100", "?buy=sku-one&qty=1&qty=2", "?buy=sku-one&qty=1e1", "?buy=sku/one&qty=1"]) {
    expect(directCheckoutSelection(query)).toEqual({ requested: true, line: null });
  }
});

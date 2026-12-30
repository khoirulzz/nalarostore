import { icons } from "../../shared/category-icons";
import {themeKeys,photoShapes} from "../../shared/store-themes";
import { z } from "zod";
import type { DB } from "./db";
import { assert, body, id, json, money, safeURL, slug } from "./security";
import { audit, requireUser, storeAccess, type Identity } from "./auth";
import { entitlement, incrementUsage } from "./billing";
import { MAX_SKUS, MAX_VARIANT_GROUPS, combinationKey, combinationLabel } from "../../shared/variants";

const optionIdSchema = id.transform(value => value.toLowerCase());
const groupSchema = z.object({
  id: optionIdSchema,
  name: z.string().trim().min(1).max(60),
  options: z.array(z.object({
    id: optionIdSchema,
    label: z.string().trim().min(1).max(160),
    image_url: safeURL.nullable().optional(),
  })).min(1).max(MAX_SKUS),
});
const variantSchema = z.object({
  id: id.optional(),
  sku: z.string().min(1).max(80),
  option_label: z.string().min(1).max(650),
  price_override_idr: money.nullable().default(null),
  stock_qty: z.number().int().min(0).max(100000).optional(),
  expected_stock: z.number().int().min(0).optional(),
  option_ids: z.array(optionIdSchema).max(MAX_VARIANT_GROUPS).optional(),
  status: z.enum(["active", "inactive"]).default("active"),
  image_url: safeURL.nullable().default(null),
});
const productSchema = z
  .object({
    slug,
    name: z.string().min(2).max(160),
    description: z.string().max(10000).default(""),
    price_idr: money,
    category_icon: z.enum(icons).nullable().optional(),
    category: z.string().trim().min(1).max(80).default("Produk"),
    primary_image_url: safeURL.nullable().default(null),
    gallery: z
      .array(z.object({ url: safeURL, alt: z.string().max(300).default("") }))
      .max(12)
      .default([]),
    status: z.enum(["draft", "active", "archived"]).default("draft"),
    variant_groups: z.array(groupSchema).max(MAX_VARIANT_GROUPS).optional(),
    variants: z.array(variantSchema).min(1).max(MAX_SKUS),
  })
  .refine(
    (p) => new Set(p.variants.map((v) => v.sku)).size === p.variants.length,
    "SKU harus unik.",
  )
  .refine((p) => {
    const ids = p.variants.flatMap((v) => (v.id ? [v.id] : []));
    return new Set(ids).size === ids.length;
  }, "Setiap varian harus memiliki ID yang berbeda.")
  .refine(product => {
    const groups = product.variant_groups;
    if (!groups) return product.variants.every(variant => variant.option_ids === undefined);
    const optionIds = groups.flatMap(group => group.options.map(option => option.id));
    return groups.reduce((count, group) => count * group.options.length, 1) <= MAX_SKUS &&
      new Set(groups.map(group => group.id)).size === groups.length &&
      new Set(groups.map(group => group.name.toLowerCase())).size === groups.length &&
      new Set(optionIds).size === optionIds.length &&
      groups.every(group => new Set(group.options.map(option => option.label.toLowerCase())).size === group.options.length) &&
      new Set(product.variants.map(variant => combinationKey(variant.option_ids ?? []))).size === product.variants.length &&
      product.variants.every(variant => {
        const ids = variant.option_ids;
        return ids?.length === groups.length && groups.every(group =>
          group.options.filter(option => ids.includes(option.id)).length === 1,
        );
      });
  }, "Kelompok, pilihan, dan kombinasi varian harus valid dan unik.");
export const settingsSchema = z.object({
  theme_key:z.enum(themeKeys).optional(),
  theme_options:z.object({photo:z.enum(photoShapes),compact:z.boolean(),pattern:z.boolean()}).partial().optional(),
  store_name: z.string().trim().min(2).max(120).optional(),
  store_description: z.string().max(10000).optional(),
  contact_phone: z.string().max(30).default(""),
  pickup_address: z.string().max(2000).default(""),
  shipping_fee_idr: money.default(0),
  pickup_enabled: z.boolean().default(true),
  delivery_enabled: z.boolean().default(false),
  bank_details: z.string().max(2000).default(""),
  qris_media_key: z.string().max(200).nullable().default(null),
  policies: z.string().max(10000).default(""),
  accent: z
    .string()
    .regex(/^#[a-fA-F0-9]{6}$/)
    .default("#171715"),
  banners: z
    .array(
      z.object({
        label: z.string().trim().max(24),
        title: z.string().trim().min(1).max(60),
        image: safeURL,
        category: z.string().trim().max(80),
      }),
    )
    .max(5)
    .optional(),
  hero_title: z.string().max(200).default(""),
  hero_image_url: safeURL.nullable().default(null),
  logo_url: safeURL.nullable().default(null),
  opening_hours: z.string().max(500).default(""),
  low_stock_threshold: z.number().int().min(0).max(1000).default(5),
});
export async function publicStore(
  db: DB,
  slugValue: string | null,
  hostname: string,
  rootDomain: string,
) {
  const rows = slugValue
    ? await db.query(
        `SELECT s.*,ss.* FROM stores s JOIN store_settings ss ON ss.store_id=s.id WHERE s.slug=$1 AND s.status='published'`,
        [slugValue],
      )
    : await db.query(
        `SELECT s.*,ss.* FROM store_domains d JOIN stores s ON s.id=d.store_id JOIN store_settings ss ON ss.store_id=s.id WHERE d.hostname=$1 AND d.verification_status='verified' AND s.status='published'`,
        [hostname],
      );
  assert(rows[0], 404, "Toko tidak ditemukan atau belum menerima pesanan.");
  if (hostname.endsWith("." + rootDomain))
    assert(
      !slugValue || hostname === `${rows[0].slug}.${rootDomain}`,
      404,
      "Toko tidak ditemukan.",
    );
  await entitlement(db, rows[0].id, "storefront");
  return rows[0];
}
type ProductPage = { page: number; q: string; category: string; status: string; stock: string };
export async function productList(db: DB, storeId: string, published = false, filter?: ProductPage, scope?: {slug:string} | {ids:string[]}) {
  const rows = await db.query(
    `SELECT p.*,ss.category_icons ->> p.category AS category_icon,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.id,'option_ids',v.option_ids,'sku',v.sku,'option_label',v.option_label,'price_override_idr',v.price_override_idr,'image_url',v.image_url,'stock_qty',v.stock_qty,'reserved_qty',v.reserved_qty,'available_stock',v.stock_qty-v.reserved_qty,'status',v.status) ORDER BY v.option_label) FROM product_variants v WHERE v.store_id=p.store_id AND v.product_id=p.id AND v.retired_at IS NULL ${scope && 'ids' in scope ? 'AND v.id=ANY($2::uuid[])' : ''} ${published ? "AND v.status='active'" : ""}),'[]') AS variants FROM products p JOIN store_settings ss ON ss.store_id=p.store_id WHERE p.store_id=$1 ${scope ? 'slug' in scope ? 'AND p.slug=$2' : 'AND EXISTS(SELECT 1 FROM product_variants v WHERE v.store_id=p.store_id AND v.product_id=p.id AND v.id=ANY($2::uuid[]))' : ''} ${published ? "AND p.status='active'" : ""} ${filter ? "AND ($2='' OR p.name ILIKE '%'||$2||'%' OR EXISTS(SELECT 1 FROM product_variants v WHERE v.store_id=p.store_id AND v.product_id=p.id AND v.retired_at IS NULL AND v.sku ILIKE '%'||$2||'%')) AND ($3='' OR p.category=$3) AND ($4='all' OR p.status=$4) AND ($5='all' OR EXISTS(SELECT 1 FROM product_variants v WHERE v.store_id=p.store_id AND v.product_id=p.id AND v.status='active' AND v.stock_qty-v.reserved_qty<=CASE WHEN $5='empty' THEN 0 ELSE ss.low_stock_threshold END))" : ""} ORDER BY p.position,p.created_at DESC,p.id ${filter ? "LIMIT 26 OFFSET $6" : "LIMIT 1000"}`,
    filter ? [storeId, filter.q, filter.category, filter.status, filter.stock, (filter.page-1)*25] : scope ? [storeId, 'slug' in scope ? scope.slug : scope.ids] : [storeId],
  );
  return rows;
}
export async function catalogSummary(db: DB, sid: string) {
  return db.query(
    `SELECT p.id,p.slug,p.name,p.category,p.primary_image_url,
       ss.category_icons ->> p.category AS category_icon,p.price_idr,
       COALESCE(s.min_price,p.price_idr) AS min_price,
       COALESCE(s.max_price,p.price_idr) AS max_price,
       COALESCE(s.available_stock,0) AS available_stock,
       s.variant_count
     FROM products p JOIN store_settings ss ON ss.store_id=p.store_id
     CROSS JOIN LATERAL (
       SELECT min(COALESCE(v.price_override_idr,p.price_idr)) AS min_price,
              max(COALESCE(v.price_override_idr,p.price_idr)) AS max_price,
              sum(v.stock_qty-v.reserved_qty) AS available_stock,
              count(*)::int AS variant_count
       FROM product_variants v
       WHERE v.product_id=p.id AND v.store_id=p.store_id AND v.status='active' AND v.retired_at IS NULL
     ) s
     WHERE p.store_id=$1 AND p.status='active'
     ORDER BY p.position,p.created_at DESC,p.id LIMIT 1000`,
    [sid],
  );
}

export async function catalogRoutes(
  db: DB,
  request: Request,
  user: Identity | null,
  path: string,
  rootDomain: string,
): Promise<Response | undefined> {
  if (path === "/api/merchant/slug" && request.method === "GET") {
    requireUser(user);
    const value = new URL(request.url).searchParams.get("slug") || "";
    const valid = slug.safeParse(value);
    const existing = valid.success
      ? (await db.query("SELECT id FROM stores WHERE slug=$1", [value]))[0]
      : null;
    return json({ available: valid.success && !existing });
  }
  if (path === "/api/merchant/stores" && request.method === "GET") {
    requireUser(user);
    return json({
      stores: await db.query(
        `SELECT s.*,m.role FROM stores s JOIN merchant_memberships m ON m.merchant_id=s.merchant_id WHERE m.user_id=$1 ORDER BY s.created_at`,
        [user.id],
      ),
    });
  }
  if (path === "/api/merchant/stores" && request.method === "POST") {
    requireUser(user);
    const c = await body(
      request,
      z.object({ name: z.string().min(2).max(120), slug }),
    );
    const storeId = crypto.randomUUID();
    await db.tx(async (tx) => {
      await tx.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user.id]);
      const count = await tx.query(
        `SELECT count(*)::int AS n FROM stores s JOIN merchant_memberships m ON m.merchant_id=s.merchant_id WHERE m.user_id=$1`,
        [user.id],
      );
      assert(count[0].n < 10, 409, "Batas pembuatan toko akun telah tercapai.");
      const mid = crypto.randomUUID();
      await tx.query(
        "INSERT INTO merchants(id,business_name,owner_user_id) VALUES($1,$2,$3)",
        [mid, c.name, user.id],
      );
      await tx.query(
        `INSERT INTO merchant_memberships(user_id,merchant_id,role) VALUES($1,$2,'owner')`,
        [user.id, mid],
      );
      await tx.query(
        "INSERT INTO stores(id,merchant_id,slug,name) VALUES($1,$2,$3,$4)",
        [storeId, mid, c.slug, c.name],
      );
      await tx.query("INSERT INTO store_settings(store_id) VALUES($1)", [
        storeId,
      ]);
      await tx.query(
        `INSERT INTO store_domains(id,store_id,hostname,kind,verification_status) VALUES($1,$2,$3,'platform','pending')`,
        [crypto.randomUUID(), storeId, `${c.slug}.${rootDomain}`],
      );
      await audit(tx, user.id, storeId, "store.create", "store", storeId);
    });
    return json({ id: storeId }, 201);
  }
  const match = path.match(
    /^\/api\/merchant\/stores\/([a-f0-9-]{36})(?:\/(products|settings|publish|overview|inventory|preview)(?:\/([a-f0-9-]{36}))?)?$/,
  );
  if (!match) return;
  const [, sid, resource, pid] = match;
  await storeAccess(db, user, sid, request.method !== "GET");
  requireUser(user);
  if (resource === "preview" && request.method === "GET")
    return json({
      store: (
        await db.query(
          "SELECT id,slug,name,description,status,theme_key FROM stores WHERE id=$1",
          [sid],
        )
      )[0],
      settings: (
        await db.query("SELECT * FROM store_settings WHERE store_id=$1", [sid])
      )[0],
      products: (await productList(db, sid)).filter(
        (p) => p.status !== "archived",
      ),
    });
  if (!resource && request.method === "GET")
    return json({
      store: (await db.query("SELECT * FROM stores WHERE id=$1", [sid]))[0],
    });
  if (resource === "settings" && request.method === "GET")
    return json({
      settings: (
        await db.query("SELECT ss.*, ss.shipping_fee_idr::int AS shipping_fee_idr, s.theme_key FROM store_settings ss JOIN stores s ON s.id=ss.store_id WHERE ss.store_id=$1", [sid])
      )[0],
    });
  if (resource === "settings" && request.method === "PUT") {
    const { store_name, store_description, theme_key, ...c } = await body(
      request,
      settingsSchema,
    );
    for (const value of [
      c.logo_url,
      c.hero_image_url,
      ...(c.banners ?? []).map((b) => b.image),
    ])
      if (value?.startsWith("/api/media/"))
        assert(
          value.startsWith(`/api/media/${sid}/`),
          400,
          "Media bukan milik toko ini.",
        );
    if (c.qris_media_key)
      assert(
        c.qris_media_key.startsWith(sid + "/"),
        400,
        "QRIS bukan milik toko ini.",
      );
    await db.tx(async (tx) => {
      if (store_name !== undefined || store_description !== undefined || theme_key !== undefined)
        await tx.query(
          "UPDATE stores SET name=COALESCE($2,name),description=COALESCE($3,description),theme_key=COALESCE($4,theme_key),updated_at=now() WHERE id=$1",
          [sid, store_name ?? null, store_description ?? null,theme_key ?? null],
        );
      const columns = Object.keys(c);
      await tx.query(
        `UPDATE store_settings SET ${columns.map((k, i) => `${k}=$${i + 2}`).join(",")} WHERE store_id=$1`,
        [
          sid,
          ...Object.values(c).map((value) =>
            value !== null && typeof value === "object" ? JSON.stringify(value) : value,
          ),
        ],
      );
      await audit(tx, user.id, sid, "settings.update", "store", sid);
    });
    return json({ ok: true });
  }
  if (resource === "publish" && request.method === "POST") {
    const c = await body(request, z.object({ publish: z.boolean() }));
    await db.tx(async (tx) => {
      const locked = (
        await tx.query("SELECT status FROM stores WHERE id=$1 FOR UPDATE", [
          sid,
        ])
      )[0];
      assert(
        locked &&
          ((user.admin && user.actingStoreId === sid) ||
            locked.status !== "suspended"),
        423,
        "Toko dinonaktifkan admin.",
      );
      if (c.publish) {
        const settings = (
          await tx.query("SELECT * FROM store_settings WHERE store_id=$1", [
            sid,
          ])
        )[0];
        const products = await tx.query(
          `SELECT count(*)::int AS n FROM products p JOIN product_variants v ON v.product_id=p.id AND v.store_id=p.store_id WHERE p.store_id=$1 AND p.status='active' AND v.status='active' AND v.stock_qty>v.reserved_qty`,
          [sid],
        );
        assert(
          products[0].n > 0,
          409,
          "Terbitkan minimal satu produk dengan stok tersedia.",
        );
        assert(
          settings.bank_details || settings.qris_media_key,
          409,
          "Isi rekening atau QRIS pembayaran.",
        );
        assert(
          settings.contact_phone.trim().length >= 8,
          409,
          "Isi kontak toko agar pembeli dapat mengonfirmasi pembayaran.",
        );
        assert(
          settings.policies.trim().length >= 20,
          409,
          "Lengkapi kebijakan pengiriman dan pengembalian toko.",
        );
        assert(
          settings.pickup_enabled || settings.delivery_enabled,
          409,
          "Aktifkan minimal satu metode pengiriman.",
        );
        assert(
          !settings.pickup_enabled || settings.pickup_address,
          409,
          "Isi alamat pengambilan.",
        );
        assert(
          !settings.delivery_enabled || settings.contact_phone,
          409,
          "Isi kontak pengiriman toko.",
        );
        await entitlement(tx, sid, "storefront");
      }
      await tx.query(
        "UPDATE stores SET status=$2,updated_at=now() WHERE id=$1",
        [sid, c.publish ? "published" : "paused"],
      );
      await audit(
        tx,
        user.id,
        sid,
        c.publish ? "store.publish" : "store.pause",
        "store",
        sid,
      );
    });
    return json({ ok: true });
  }
  if (resource === "products" && request.method === "GET") {
    const params = new URL(request.url).searchParams;
    if (!params.has("page")) return json({ products: await productList(db, sid) });
    const filter = {page:Number(params.get("page")), q:(params.get("q")||"").slice(0,120), category:(params.get("category")||"").slice(0,80), status:params.get("status")||"all", stock:params.get("stock")||"all"};
    assert(Number.isInteger(filter.page)&&filter.page>=1&&filter.page<=10000&&["all","draft","active","archived"].includes(filter.status)&&["all","low","empty"].includes(filter.stock),400,"Filter produk tidak valid.");
    const rows = await productList(db,sid,false,filter);
    const [metadata] = await db.query(
      `SELECT ss.low_stock_threshold,COALESCE((
         SELECT jsonb_agg(jsonb_build_object('category',c.category,'category_icon',ss.category_icons ->> c.category) ORDER BY c.category)
         FROM (SELECT DISTINCT p.category FROM products p WHERE p.store_id=ss.store_id) c
       ),'[]') AS categories
       FROM store_settings ss WHERE ss.store_id=$1`,
      [sid],
    );
    return json({ products: rows.slice(0,25), hasMore: rows.length>25, ...metadata });

  }
  if (
    resource === "products" &&
    (request.method === "POST" || request.method === "PUT")
  ) {
    assert(
      request.method === "POST" ? !pid : !!pid,
      405,
      "Metode tidak tersedia.",
    );
    const c = await body(request, productSchema, 2_500_000);
    const productId = pid || crypto.randomUUID();
    for (const url of [
      c.primary_image_url,
      ...c.gallery.map((g) => g.url),
      ...c.variants.map((v) => v.image_url),
      ...(c.variant_groups ?? []).flatMap(group => group.options.map(option => option.image_url)),
    ])
      if (url?.startsWith("/api/media/"))
        assert(
          url.startsWith(`/api/media/${sid}/`),
          400,
          "Media bukan milik toko ini.",
        );
    await db.tx(async (tx) => {
      await tx.query("SELECT id FROM stores WHERE id=$1 FOR UPDATE", [sid]);
      if (pid) {
        const found = await tx.query(
          "SELECT id,variant_groups FROM products WHERE store_id=$1 AND id=$2 FOR UPDATE",
          [sid, pid],
        );
        assert(found[0], 404, "Produk tidak ditemukan.");
        assert(found[0].variant_groups == null || c.variant_groups !== undefined, 409, "Muat ulang editor produk.");
        await tx.query(
          "UPDATE products SET slug=$3,name=$4,description=$5,price_idr=$6,category=$7,primary_image_url=$8,status=$9,updated_at=now() WHERE store_id=$1 AND id=$2",
          [
            sid,
            pid,
            c.slug,
            c.name,
            c.description,
            c.price_idr,
            c.category,
            c.primary_image_url,
            c.status,
          ],
        );
      } else {
        await entitlement(tx, sid, "products", 1);
        await tx.query(
          "INSERT INTO products(id,store_id,slug,name,description,price_idr,category,primary_image_url,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [
            productId,
            sid,
            c.slug,
            c.name,
            c.description,
            c.price_idr,
            c.category,
            c.primary_image_url,
            c.status,
          ],
        );
        await incrementUsage(tx, sid, "products", 1);
      }
      if (c.category_icon !== undefined) {
        await tx.query(
          `UPDATE store_settings SET category_icons = CASE WHEN $3::text IS NULL
             THEN category_icons - $2::text
             ELSE jsonb_set(category_icons, ARRAY[$2::text], to_jsonb($3::text)) END
           WHERE store_id=$1`,
          [sid, c.category, c.category_icon],
        );
      }
      const existing = await tx.query(
        "SELECT * FROM product_variants WHERE store_id=$1 AND product_id=$2 ORDER BY id FOR UPDATE",
        [sid, productId],
      );
      const byId = new Map(existing.map(row => [row.id, row]));
      const structured = c.variant_groups !== undefined;
      const rows = c.variants.map(variant => {
        const old = variant.id ? byId.get(variant.id) : undefined;
        assert(!variant.id || (old && !old.retired_at), 400, "SKU tidak ditemukan pada produk ini.");
        if (old && variant.stock_qty !== undefined && (structured || variant.stock_qty !== old.stock_qty)) {
          assert(variant.expected_stock === old.stock_qty, 409, "Stok berubah. Muat ulang produk sebelum menyesuaikan stok.");
        }
        const stock = variant.stock_qty ?? old?.stock_qty ?? 0;
        assert(stock >= (old?.reserved_qty ?? 0), 409, "Stok tidak boleh di bawah jumlah yang dipesan.");
        const ids = structured ? [...(variant.option_ids ?? [])].sort() : null;
        return {
          id: variant.id ?? crypto.randomUUID(),
          sku: variant.sku,
          option_label: ids ? combinationLabel(c.variant_groups!, ids) : variant.option_label,
          option_ids: ids,
          price_override_idr: variant.price_override_idr,
          stock_qty: stock,
          status: variant.status,
          image_url: variant.image_url,
          delta: stock - (old?.stock_qty ?? 0),
          movement_id: crypto.randomUUID(),
          kind: old ? "adjustment" : "initial",
        };
      });
      const retained = rows.map(row => row.id);
      if (!structured) {
        assert(existing.every(row => retained.includes(row.id) || row.reserved_qty === 0), 409, "Varian masih memiliki reservasi pesanan.");
      }
      await tx.query(
        `UPDATE product_variants SET status='inactive',
           retired_at=CASE WHEN $4::boolean THEN COALESCE(retired_at,now()) ELSE retired_at END
         WHERE store_id=$1 AND product_id=$2 AND NOT(id=ANY($3::uuid[]))`,
        [sid, productId, retained, structured],
      );
      if (structured) {
        // Clear mappings temporarily when remapping an existing SKU in the same transaction.
        await tx.query(
          "UPDATE product_variants SET option_ids=NULL WHERE store_id=$1 AND product_id=$2 AND id=ANY($3::uuid[]) AND option_ids IS NOT NULL",
          [sid, productId, retained],
        );
      }
      const data = JSON.stringify(rows);
      await tx.query(
        `INSERT INTO product_variants(id,store_id,product_id,sku,option_label,option_ids,price_override_idr,stock_qty,status,image_url)
         SELECT r.id,$1,$2,r.sku,r.option_label,r.option_ids,r.price_override_idr,r.stock_qty,r.status,r.image_url
         FROM jsonb_to_recordset($3::jsonb) AS r(id uuid,sku text,option_label text,option_ids uuid[],price_override_idr bigint,stock_qty integer,status text,image_url text)
         ON CONFLICT(id) DO UPDATE SET sku=EXCLUDED.sku,option_label=EXCLUDED.option_label,option_ids=EXCLUDED.option_ids,
           price_override_idr=EXCLUDED.price_override_idr,stock_qty=EXCLUDED.stock_qty,status=EXCLUDED.status,image_url=EXCLUDED.image_url
         WHERE product_variants.store_id=$1 AND product_variants.product_id=$2`,
        [sid, productId, data],
      );
      await tx.query(
        `INSERT INTO inventory_movements(id,store_id,variant_id,kind,quantity_delta,actor_id)
         SELECT r.movement_id,$1,r.id,r.kind,r.delta,$2
         FROM jsonb_to_recordset($3::jsonb) AS r(id uuid,movement_id uuid,kind text,delta integer) WHERE r.delta<>0`,
        [sid, user.id, data],
      );
      await tx.query(
        "UPDATE products SET gallery=$3,variant_groups=$4 WHERE store_id=$1 AND id=$2",
        [sid, productId, JSON.stringify(c.gallery), structured ? JSON.stringify(c.variant_groups) : null],
      );
      await audit(
        tx,
        user.id,
        sid,
        pid ? "product.update" : "product.create",
        "product",
        productId,
      );
    });
    return json({ id: productId }, pid ? 200 : 201);
  }
  if (resource === "products" && pid && request.method === "DELETE") {
    await db.tx(async (tx) => {
      const rows = await tx.query(
        `UPDATE products SET status='archived',updated_at=now() WHERE store_id=$1 AND id=$2 RETURNING id`,
        [sid, pid],
      );
      assert(rows[0], 404, "Produk tidak ditemukan.");
      await audit(tx, user.id, sid, "product.archive", "product", pid);
    });
    return json({ ok: true });
  }
  if (resource === "overview" && request.method === "GET")
    return json({
      summary: (
        await db.query(
        `SELECT count(*) FILTER(WHERE created_at>now()-interval '30 days')::int AS orders,COALESCE(sum(subtotal_idr) FILTER(WHERE created_at>now()-interval '30 days' AND payment_status='paid' AND order_status NOT IN ('canceled','expired')),0) AS revenue,count(*) FILTER(WHERE order_status='pending')::int AS pending,count(*) FILTER(WHERE created_at>now()-interval '30 days' AND order_status='completed')::int AS completed,count(*) FILTER(WHERE created_at>now()-interval '30 days' AND payment_status='paid' AND order_status NOT IN ('canceled','expired'))::int AS paid,count(*) FILTER(WHERE payment_status='paid' AND order_status NOT IN ('canceled','expired','completed') AND fulfillment_status IN ('unfulfilled','packing'))::int AS toFulfill FROM orders WHERE store_id=$1`,
          [sid],
        )
      )[0],
      readyProduct: Boolean((await db.query("SELECT 1 FROM products p JOIN product_variants v ON v.store_id=p.store_id AND v.product_id=p.id WHERE p.store_id=$1 AND p.status='active' AND v.status='active' AND v.stock_qty>v.reserved_qty LIMIT 1",[sid]))[0]),
      latestOrders: await db.query("SELECT id,order_number,customer_name,total_idr,payment_status,fulfillment_status,order_status,created_at FROM orders WHERE store_id=$1 ORDER BY created_at DESC,id DESC LIMIT 5",[sid]),
      daily: await db.query("SELECT d.day::text AS day,COALESCE(sum(o.subtotal_idr),0) AS revenue FROM (SELECT generate_series((now() AT TIME ZONE 'Asia/Jakarta')::date-6,(now() AT TIME ZONE 'Asia/Jakarta')::date,interval '1 day')::date AS day) d LEFT JOIN orders o ON o.store_id=$1 AND (o.created_at AT TIME ZONE 'Asia/Jakarta')::date=d.day AND o.payment_status='paid' AND o.order_status NOT IN ('canceled','expired') GROUP BY d.day ORDER BY d.day",[sid]),
      lowStock: await db.query(
        `SELECT p.name,v.option_label,v.stock_qty-v.reserved_qty AS available_stock FROM product_variants v JOIN products p ON p.id=v.product_id AND p.store_id=v.store_id JOIN store_settings ss ON ss.store_id=v.store_id WHERE v.store_id=$1 AND p.status='active' AND v.status='active' AND v.stock_qty-v.reserved_qty<=ss.low_stock_threshold`,
        [sid],
      ),
    });
  if (resource === "inventory" && request.method === "GET") {
    const params = new URL(request.url).searchParams;
    const page = Number(params.get("page")||1), q=(params.get("q")||"").slice(0,120);
    assert(Number.isInteger(page)&&page>=1&&page<=10000,400,"Halaman stok tidak valid.");
    if (params.get("view")==="stock") {
      const rows = await db.query("SELECT v.id,p.name,v.option_label,v.sku,v.stock_qty,v.reserved_qty,v.stock_qty-v.reserved_qty AS available_stock,ss.low_stock_threshold FROM product_variants v JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id JOIN store_settings ss ON ss.store_id=v.store_id WHERE v.store_id=$1 AND p.status<>'archived' AND v.status='active' AND (p.name ILIKE $2 OR v.sku ILIKE $2 OR v.option_label ILIKE $2) ORDER BY p.name,v.option_label,v.id LIMIT 26 OFFSET $3",[sid,"%"+q+"%",(page-1)*25]);
      return json({stock:rows.slice(0,25),hasMore:rows.length>25});
    }
    const rows = await db.query(
      `SELECT i.*,p.name,v.option_label FROM inventory_movements i JOIN product_variants v ON v.store_id=i.store_id AND v.id=i.variant_id JOIN products p ON p.store_id=v.store_id AND p.id=v.product_id WHERE i.store_id=$1 AND (p.name ILIKE $2 OR v.sku ILIKE $2 OR v.option_label ILIKE $2) ORDER BY i.created_at DESC,i.id DESC LIMIT $3 OFFSET $4`,
      [sid,"%"+q+"%",params.has("page")?26:200,(page-1)*25],
    );
    return json({movements:params.has("page")?rows.slice(0,25):rows,hasMore:rows.length>25&&params.has("page")});
  }
}

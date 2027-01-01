import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";
import { DB } from "../worker/lib/db";
import {
  pushRoutes,
  deliverPush,
  pushEnabled,
  vapidKey,
  type PushConfig,
  type PushSender,
} from "../worker/lib/push";
import type { Identity } from "../worker/lib/auth";
import { HttpError } from "../worker/lib/security";
let pg: PGlite, db: DB;
const newId = () => crypto.randomUUID();
const seller: Identity = {
  id: newId(),
  email: "seller@example.invalid",
  verified: true,
  admin: false,
};
const buyer: Identity = {
  id: newId(),
  email: "buyer@example.invalid",
  verified: true,
  admin: false,
};
const other: Identity = {
  id: newId(),
  email: "other@example.invalid",
  verified: true,
  admin: false,
};
const store = newId(),
  merchant = newId(),
  store2 = newId(),
  merchant2 = newId(),
  product = newId(),
  variant = newId();
const installation = newId(),
  browser = newId(),
  wrong = newId(),
  buyerInstallation = newId();
const sellerToken = "seller-token-not-real-1234567890",
  browserToken = "browser-token-not-real-1234567890",
  buyerToken = "buyer-token-not-real-1234567890",
  otherToken = "other-token-not-real-1234567890";
const env: PushConfig = {
  APP_ORIGIN: "https://nalaro.store",
  FCM_ENABLED: "true",
  FCM_WEB_VAPID_KEY: "A".repeat(87),
  FIREBASE_PROJECT_ID: "test-project",
  TOKEN_SECRET: "isolated-test-32-byte-secret",
  FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
    project_id: "test-project",
    client_email: "service@test-project.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\nfixture",
  }),
};
async function req(
  user: Identity | null,
  method: string,
  path: string,
  data?: unknown,
  config = env,
) {
  try {
    const r = await pushRoutes(
      db,
      new Request("https://nalaro.store" + path, {
        method,
        body: data === undefined ? undefined : JSON.stringify(data),
      }),
      user,
      config,
    );
    return { status: r?.status, body: r ? await r.json() : null };
  } catch (e) {
    if (e instanceof HttpError)
      return { status: e.status, body: { error: e.message } };
    throw e;
  }
}
async function add(
  user: Identity,
  installationId: string,
  token: string,
  platform: "web" | "android" = "web",
) {
  return req(user, "POST", "/api/push/devices", {
    installationId,
    token,
    platform,
  });
}
async function makeOrder(
  sid = store,
  id = newId(),
  uid: string | null = buyer.id,
) {
  await db.query(
    `INSERT INTO orders(id,store_id,order_number,idempotency_key,customer_name,contact_phone,shipping_method,subtotal_idr,total_idr,buyer_user_id) VALUES($1,$2,$3,$3,'PRIVATE NAME','PRIVATE PHONE','pickup',1000,1000,$4)`,
    [id, sid, id, uid],
  );
  return id;
}
beforeAll(async () => {
  // Independent disposable PGlite even in CI; integration.test.ts already owns the PostgreSQL service.
  pg = new PGlite();
  await pg.waitReady;
  db = new DB({
    query: async (sql, values) =>
      values.length
        ? pg.query(sql, values)
        : (await pg.exec(sql)).at(-1) || { rows: [] },
    end: async () => {},
  });
  for (const file of (await readdir(new URL("../db/", import.meta.url)))
    .filter((f) => f.endsWith(".sql") && f < "0011")
    .sort())
    await pg.exec(
      await readFile(new URL("../db/" + file, import.meta.url), "utf8"),
    );
  for (const u of [seller, buyer, other])
    await db.query(
      "INSERT INTO users(id,email,email_verified_at) VALUES($1,$2,now())",
      [u.id, u.email],
    );
  for (const [m, s, u, slug] of [
    [merchant, store, seller.id, "push-alpha"],
    [merchant2, store2, other.id, "push-beta"],
  ]) {
    await db.query(
      "INSERT INTO merchants(id,business_name,owner_user_id) VALUES($1,'Testing',$2)",
      [m, u],
    );
    await db.query(
      "INSERT INTO stores(id,merchant_id,slug,name,status) VALUES($1,$2,$3,'Testing','published')",
      [s, m, slug],
    );
    await db.query(
      "INSERT INTO merchant_memberships(user_id,merchant_id,role) VALUES($1,$2,'owner')",
      [u, m],
    );
    await db.query("INSERT INTO store_settings(store_id) VALUES($1)", [s]);
  }
  await db.query(
    "INSERT INTO products(id,store_id,slug,name,price_idr,status) VALUES($1,$2,'test-product','Testing',1000,'active')",
    [product, store],
  );
  await db.query(
    "INSERT INTO product_variants(id,store_id,product_id,sku,stock_qty) VALUES($1,$2,$3,'TEST',10)",
    [variant, store, product],
  );
  // Existing schema-10 order remains unchanged; no migration-time replay.
  const oldOrder = await makeOrder(store, newId(), null);
  await pg.exec(
    await readFile(
      new URL("../db/0011_push_notifications.sql", import.meta.url),
      "utf8",
    ),
  );
  expect(
    (
      await db.query("SELECT customer_name,total_idr FROM orders WHERE id=$1", [
        oldOrder,
      ])
    )[0].customer_name,
  ).toBe("PRIVATE NAME");
  expect(await db.query("SELECT id FROM push_events")).toHaveLength(0);
});
afterAll(async () => {
  await db?.client.end();
  await pg?.close();
});
describe("FCM transactional queue", () => {
  it("fails closed and authorizes registration, encrypts token, prevents cross-account takeover", async () => {
    expect(pushEnabled({ ...env, FCM_ENABLED: "false" })).toBe(false);
    expect(vapidKey(env)).toBe(env.FCM_WEB_VAPID_KEY);
    expect(
      (
        await req(null, "POST", "/api/push/devices", {
          installationId: installation,
          token: sellerToken,
          platform: "android",
        })
      ).status,
    ).toBe(401);
    expect((await add(buyer, newId(), sellerToken, "android")).status).toBe(
      403,
    );
    expect(
      (await add(seller, installation, sellerToken, "android")).status,
    ).toBe(200);
    expect((await add(seller, browser, browserToken)).status).toBe(200);
    expect((await add(buyer, buyerInstallation, buyerToken)).status).toBe(200);
    expect((await add(other, wrong, otherToken)).status).toBe(200);
    expect((await add(other, installation, otherToken, "android")).status).toBe(
      409,
    );
    expect((await add(other, newId(), sellerToken)).status).toBe(409);
    const [r] = await db.query(
      "SELECT token_hash,token_sealed FROM push_devices WHERE installation_id=$1",
      [installation],
    );
    expect(r.token_sealed).not.toContain(sellerToken);
    expect(r.token_hash).toMatch(/^[a-f0-9]{64}$/);
  });
  it("buyer checkout event is scoped to seller store, idempotent delivery, data contains no customer data", async () => {
    const oid = await makeOrder();
    const calls: Parameters<PushSender>[] = [];
    const fake: PushSender = vi.fn(async (...args) => {
      calls.push(args);
      return "sent";
    });
    expect(await deliverPush(db, env, fake)).toBe(2);
    expect(calls.map((c) => c[0]).sort()).toEqual(
      [sellerToken, browserToken].sort(),
    );
    expect(
      calls.every(
        (c) =>
          c[1].resourceId === oid &&
          c[1].storeId === store &&
          c[1].audience === "seller" &&
          c[1].installationId,
      ),
    ).toBe(true);
    expect(JSON.stringify(calls)).not.toContain("PRIVATE");
    expect(await deliverPush(db, env, fake)).toBe(0);
    await db.query(
      "UPDATE orders SET payment_status='paid',order_status='confirmed' WHERE id=$1",
      [oid],
    );
    expect(await deliverPush(db, env, fake)).toBe(3);
    expect(calls.filter((c) => c[0] === buyerToken).at(-1)?.[1]).toMatchObject({
      title: "Pembayaran diverifikasi",
      audience: "buyer",
      resourceId: oid,
    });
    const inbox = await req(buyer, "GET", "/api/push/inbox");
    expect(inbox.body.unread).toBe(1);
    const key = inbox.body.notifications[0].key;
    await req(other, "POST", "/api/push/inbox/read", { keys: [key] });
    expect((await req(buyer, "GET", "/api/push/inbox")).body.unread).toBe(1);
    await req(buyer, "POST", "/api/push/inbox/read", { keys: [key] });
    expect((await req(buyer, "GET", "/api/push/inbox")).body.unread).toBe(0);
  });
  it("chat targets seller or buyer, and low stock only crosses threshold", async () => {
    const c = newId();
    await db.query(
      "INSERT INTO customer_conversations(id,store_id,buyer_user_id,guest_token_hash,customer_name) VALUES($1,$2,$3,'fixture','PRIVATE NAME')",
      [c, store, buyer.id],
    );
    for (const [kind, uid] of [
      ["buyer", buyer.id],
      ["seller", seller.id],
    ])
      await db.query(
        "INSERT INTO customer_messages(id,conversation_id,sender_kind,sender_user_id,client_message_id,body) VALUES($1,$2,$3,$4,$5,'PRIVATE CHAT')",
        [newId(), c, kind, uid, newId()],
      );
    await db.query("UPDATE product_variants SET stock_qty=4 WHERE id=$1", [
      variant,
    ]);
    await db.query("UPDATE product_variants SET stock_qty=3 WHERE id=$1", [
      variant,
    ]);
    const sent: Parameters<PushSender>[] = [];
    expect(
      await deliverPush(db, env, async (...args) => {
        sent.push(args);
        return "sent";
      }),
    ).toBe(5);
    expect(sent.filter(([, d]) => d.route === "chat")).toHaveLength(3);
    expect(sent.filter(([, d]) => d.route === "inventory")).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toContain("PRIVATE");
  });
  it("does not replay historical events, does not send after revocation or membership removal, and retires unregistered tokens", async () => {
    await makeOrder(store);
    await req(other, "DELETE", "/api/push/devices", {
      installationId: installation,
    });
    expect(
      (
        await db.query("SELECT 1 FROM push_devices WHERE installation_id=$1", [
          installation,
        ])
      ).length,
    ).toBe(1);
    await req(seller, "DELETE", "/api/push/devices", {
      installationId: installation,
    });
    await db.query(
      "DELETE FROM merchant_memberships WHERE user_id=$1 AND merchant_id=$2",
      [seller.id, merchant],
    );
    expect(
      await deliverPush(db, env, async () => {
        throw Error("must not send");
      }),
    ).toBe(0);
    await makeOrder(store2, newId(), null);
    const sent: string[] = [];
    await deliverPush(db, env, async (token) => {
      sent.push(token);
      return "invalid";
    });
    expect(sent).toEqual([otherToken]);
    expect(
      (
        await db.query("SELECT 1 FROM push_devices WHERE installation_id=$1", [
          wrong,
        ])
      ).length,
    ).toBe(0);
  });
  it("retries a transient provider error without duplicating a successful device delivery", async () => {
    const retryInstallation = newId();
    const retryToken = "retry-device-token-fixture1234567890";
    expect((await add(other, retryInstallation, retryToken)).status).toBe(200);
    const oid = await makeOrder(store2, newId(), null);
    let calls = 0;
    expect(
      await deliverPush(db, env, async () => {
        calls++;
        return "retry";
      }),
    ).toBe(0);
    const [queued] = await db.query(
      "SELECT d.* FROM push_deliveries d JOIN push_events e ON e.id=d.event_id WHERE e.resource_id=$1 AND d.installation_id=$2",
      [oid, retryInstallation],
    );
    expect(queued.status).toBe("pending");
    expect(queued.attempts).toBe(1);
    expect(
      await deliverPush(db, env, async () => {
        calls++;
        return "sent";
      }),
    ).toBe(0);
    expect(calls).toBe(1);
    await db.query(
      "UPDATE push_deliveries SET next_attempt_at=now()-interval '1 second' WHERE event_id=$1 AND installation_id=$2",
      [queued.event_id, retryInstallation],
    );
    expect(
      await deliverPush(db, env, async (token) => {
        expect(token).toBe(retryToken);
        calls++;
        return "sent";
      }),
    ).toBe(1);
    expect(
      await deliverPush(db, env, async () => {
        calls++;
        return "sent";
      }),
    ).toBe(0);
    expect(calls).toBe(2);
  });
  it("rollback never leaks events", async () => {
    const order = newId();
    await expect(
      db.tx(async (tx) => {
        await tx.query(
          `INSERT INTO orders(id,store_id,order_number,idempotency_key,customer_name,contact_phone,shipping_method,subtotal_idr,total_idr) VALUES($1,$2,$3,$3,'Test','Test','pickup',1000,1000)`,
          [order, store, order],
        );
        throw Error("abort");
      }),
    ).rejects.toThrow("abort");
    expect(
      (
        await db.query("SELECT id FROM push_events WHERE resource_id=$1", [
          order,
        ])
      ).length,
    ).toBe(0);
  });
});

it("pins FCM HTTP v1 to project, data-only payload for both clients and explicit invalid-token handling", async () => {
  const { generateKeyPair, exportPKCS8 } = await import("jose");
  const { firebasePushSender } = await import("../worker/lib/push");
  const key = await generateKeyPair("RS256", { extractable: true });
  const private_key = await exportPKCS8(key.privateKey);
  const configuration = {
    ...env,
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: "test-project",
      client_email: "sender@test-project.iam.gserviceaccount.com",
      private_key,
    }),
  };
  const requests: { url: string; init?: RequestInit }[] = [];
  let mode = "sent";
  const http = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    requests.push({ url: String(url), init });
    if (String(url) === "https://oauth2.googleapis.com/token")
      return new Response(
        JSON.stringify({ access_token: "synthetic-access", expires_in: 3600 }),
        { status: 200 },
      );
    return mode === "sent"
      ? new Response("{}", { status: 200 })
      : new Response(
          JSON.stringify({
            error: {
              details: [
                {
                  errorCode:
                    mode === "unregistered"
                      ? "UNREGISTERED"
                      : "INVALID_ARGUMENT",
                },
              ],
            },
          }),
          { status: mode === "unregistered" ? 404 : 400 },
        );
  }) as unknown as typeof fetch;
  const send = firebasePushSender(configuration, http);
  const data = {
    eventId: newId(),
    installationId: newId(),
    title: "Pesanan baru",
    body: "Buka aplikasi.",
  };
  expect(await send("fixture-token", data, "web")).toBe("sent");
  expect(await send("fixture-token", data, "android")).toBe("sent");
  const sent = requests
    .filter(
      (r) =>
        r.url ===
        "https://fcm.googleapis.com/v1/projects/test-project/messages:send",
    )
    .map((r) => JSON.parse(String(r.init?.body)).message);
  expect(sent).toHaveLength(2);
  expect(
    sent.every((m) => !m.notification && m.data.eventId === data.eventId),
  ).toBe(true);
  expect(sent[0].webpush.headers).toMatchObject({
    TTL: "600",
    Urgency: "high",
  });
  expect(sent[1].android).toMatchObject({ priority: "HIGH", ttl: "600s" });
  mode = "unregistered";
  expect(await send("fixture-token", data, "web")).toBe("invalid");
  mode = "bad";
  expect(await send("fixture-token", data, "web")).toBe("failed");
});

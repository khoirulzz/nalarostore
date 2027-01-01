import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";
import type { DB } from "./db";
import { requireUser, rateLimit, type Identity } from "./auth";
import { assert, body, hash, id, json, seal, unseal } from "./security";

export type PushConfig = {
  FCM_ENABLED?: string;
  FCM_SERVICE_ACCOUNT_JSON?: string;
  FCM_WEB_VAPID_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  TOKEN_SECRET?: string;
  APP_ORIGIN: string;
};
function credentials(env: PushConfig) {
  try {
    const c = JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON || "{}");
    if (
      c.project_id === env.FIREBASE_PROJECT_ID &&
      /^[a-z0-9-]+$/.test(c.project_id) &&
      typeof c.client_email === "string" &&
      c.client_email.endsWith(".iam.gserviceaccount.com") &&
      typeof c.private_key === "string" &&
      c.private_key.startsWith("-----BEGIN PRIVATE KEY-----")
    )
      return c as {
        project_id: string;
        client_email: string;
        private_key: string;
      };
  } catch {
    /* fail closed */
  }
  return null;
}
export function pushEnabled(env: PushConfig) {
  return env.FCM_ENABLED === "true" && !!env.TOKEN_SECRET && !!credentials(env);
}
export function vapidKey(env: PushConfig) {
  return pushEnabled(env) &&
    /^[A-Za-z0-9_-]{87}$/.test(env.FCM_WEB_VAPID_KEY || "")
    ? env.FCM_WEB_VAPID_KEY
    : undefined;
}
const device = z
  .object({
    installationId: id,
    platform: z.enum(["web", "android"]),
    token: z.string().min(20).max(4096).regex(/^\S+$/),
  })
  .strict();
const revocation = z
  .object({
    installationId: id,
    token: z.string().min(20).max(4096).optional(),
  })
  .strict();
export async function pushRoutes(
  db: DB,
  request: Request,
  user: Identity | null,
  env: PushConfig,
) {
  const path = new URL(request.url).pathname;
  if (path === "/api/push/devices") {
    assert(
      !request.headers.get("x-nalaro-admin-store"),
      403,
      "Keluar dari pratinjau admin sebelum mengatur notifikasi.",
    );
    if (request.method === "DELETE") {
      requireUser(user, false);
      const p = await body(request, revocation, 8192);
      await db.query(
        "DELETE FROM push_devices WHERE installation_id=$1 AND user_id=$2",
        [p.installationId, user.id],
      );
      return json({ ok: true });
    }
    assert(request.method === "POST", 405, "Metode tidak tersedia.");
    requireUser(user);
    assert(pushEnabled(env), 503, "Notifikasi push belum tersedia.");
    const p = await body(request, device, 8192);
    assert(
      p.platform !== "web" || !!vapidKey(env),
      503,
      "Notifikasi browser belum tersedia.",
    );
    if (p.platform === "android")
      assert(
        (
          await db.query(
            "SELECT 1 FROM merchant_memberships WHERE user_id=$1 LIMIT 1",
            [user.id],
          )
        )[0],
        403,
        "Akses Seller Center diperlukan.",
      );
    await rateLimit(db, "push-device:" + user.id, 60);
    const fingerprint = await hash(p.token),
      protectedToken = await seal(p.token, env.TOKEN_SECRET!);
    await db.tx(async (tx) => {
      // Serialize competing registrations; never silently assign another account's installation/token.
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        "push-device:" + user.id,
      ]);
      const existing = (
        await tx.query(
          "SELECT user_id,platform,token_hash FROM push_devices WHERE installation_id=$1 FOR UPDATE",
          [p.installationId],
        )
      )[0];
      assert(
        !existing ||
          (existing.user_id === user.id && existing.platform === p.platform),
        409,
        "Perangkat terhubung ke akun lain. Aktifkan ulang notifikasi.",
      );
      const duplicate = (
        await tx.query(
          "SELECT user_id,installation_id FROM push_devices WHERE token_hash=$1",
          [fingerprint],
        )
      )[0];
      assert(
        !duplicate || duplicate.installation_id === p.installationId,
        409,
        "Pendaftaran perangkat lama masih aktif. Aktifkan ulang notifikasi.",
      );
      if (!existing)
        assert(
          Number(
            (
              await tx.query(
                "SELECT count(*)::int n FROM push_devices WHERE user_id=$1 AND last_seen_at>now()-interval '90 days'",
                [user.id],
              )
            )[0].n,
          ) < 20,
          409,
          "Batas perangkat tercapai.",
        );
      // A token rotation invalidates queued sends using the old device session. Future events use the renewed token.
      if (existing && existing.token_hash !== fingerprint)
        await tx.query(
          "DELETE FROM push_deliveries WHERE installation_id=$1 AND status IN ('pending','processing')",
          [p.installationId],
        );
      await tx.query(
        "INSERT INTO push_devices(installation_id,user_id,platform,token_hash,token_sealed) VALUES($1,$2,$3,$4,$5) ON CONFLICT(installation_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,token_sealed=EXCLUDED.token_sealed,last_seen_at=now()",
        [p.installationId, user.id, p.platform, fingerprint, protectedToken],
      );
    });
    return json({ ok: true });
  }
  if (path === "/api/push/inbox" || path === "/api/push/inbox/read") {
    requireUser(user);
    if (path.endsWith("/read")) {
      assert(request.method === "POST", 405, "Metode tidak tersedia.");
      const p = await body(request, z.object({ keys: z.array(id).max(100) }));
      if (p.keys.length)
        await db.query(
          "INSERT INTO buyer_notification_receipts(user_id,event_id) SELECT $1,id FROM push_events WHERE id=ANY($2::uuid[]) AND recipient_user_id=$1 AND audience='buyer' ON CONFLICT DO NOTHING",
          [user.id, p.keys],
        );
      return json({ ok: true });
    }
    assert(request.method === "GET", 405, "Metode tidak tersedia.");
    const rows = await db.query(
      `SELECT e.id::text AS key,title,body,route,store_id,resource_id,created_at,r.read_at IS NOT NULL AS is_read FROM push_events e LEFT JOIN buyer_notification_receipts r ON r.event_id=e.id AND r.user_id=$1 WHERE e.audience='buyer' AND e.recipient_user_id=$1 ORDER BY e.created_at DESC,e.id DESC LIMIT 100`,
      [user.id],
    );
    return json({
      notifications: rows,
      unread: rows.filter((r) => !r.is_read).length,
    });
  }
}

type PushRow = {
  event_id: string;
  installation_id: string;
  lease_id: string;
  attempts: number;
  platform: "web" | "android";
  token_sealed: string;
  token_hash: string;
  store_id: string;
  route: string;
  resource_id: string;
  audience: "buyer" | "seller";
  title: string;
  body: string;
};
type SendResult = "sent" | "invalid" | "retry" | "failed";
export type PushSender = (
  token: string,
  data: Record<string, string>,
  platform: PushRow["platform"],
) => Promise<SendResult>;
let accessToken:
  { value: string; expires: number; identity: string } | undefined;
async function oauthToken(env: PushConfig, fetcher: typeof fetch) {
  const c = credentials(env);
  if (!c) throw Error("FCM configuration unavailable");
  const identity = c.project_id + ":" + c.client_email;
  if (
    accessToken?.identity === identity &&
    accessToken.expires > Date.now() + 60_000
  )
    return accessToken.value;
  const key = await importPKCS8(c.private_key, "RS256");
  const assertion = await new SignJWT({
    scope: "https://www.googleapis.com/auth/firebase.messaging",
  })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(c.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const response = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("FCM authorization unavailable");
  const j = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!j.access_token || !j.expires_in)
    throw Error("FCM authorization unavailable");
  accessToken = {
    identity,
    value: j.access_token,
    expires: Date.now() + j.expires_in * 1000,
  };
  return j.access_token;
}
export function firebasePushSender(
  env: PushConfig,
  fetcher: typeof fetch = fetch,
): PushSender {
  return async (token, data, platform) => {
    try {
      const auth = await oauthToken(env, fetcher);
      const response = await fetcher(
        `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${auth}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token,
              data,
              ...(platform === "android"
                ? { android: { priority: "HIGH", ttl: "600s" } }
                : { webpush: { headers: { TTL: "600", Urgency: "high" } } }),
            },
          }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (response.ok) return "sent";
      const error = (await response.json().catch(() => ({}))) as {
        error?: { details?: { errorCode?: string }[] };
      };
      // Only the explicit FCM UNREGISTERED response invalidates a token; never delete all devices due to config error.
      if (error.error?.details?.some((d) => d.errorCode === "UNREGISTERED"))
        return "invalid";
      if (response.status === 401) accessToken = undefined;
      return response.status === 400 ? "failed" : "retry";
    } catch {
      return "retry";
    }
  };
}
function eventLink(env: PushConfig, row: PushRow) {
  // No arbitrary URLs or private tracking tokens in transport payloads.
  const url = new URL(
    row.audience === "buyer" ? "/account" : `/app/${row.route}`,
    env.APP_ORIGIN,
  );
  if (row.audience === "seller") {
    url.searchParams.set("store", row.store_id);
    if (row.route === "orders") url.searchParams.set("order", row.resource_id);
  }
  return url.href;
}
export async function deliverPush(
  db: DB,
  env: PushConfig,
  send: PushSender = firebasePushSender(env),
) {
  if (!pushEnabled(env)) return 0;
  await db.query(
    "UPDATE push_deliveries SET status='failed',lease_id=NULL WHERE status='processing' AND attempts>=6 AND next_attempt_at<=now()",
  );
  let delivered = 0;
  const started = Date.now();
  // Limited batch; indexed due scan. Each claim has its own lease and commits before network I/O.
  for (let i = 0; i < 20 && Date.now() - started < 15000; i++) {
    const lease = crypto.randomUUID();
    const claimed = (
      await db.query<{ event_id: string; installation_id: string }>(
        `WITH candidate AS (SELECT event_id,installation_id FROM push_deliveries WHERE status IN ('pending','processing') AND attempts<6 AND next_attempt_at<=now() ORDER BY next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED) UPDATE push_deliveries d SET status='processing',attempts=attempts+1,next_attempt_at=now()+interval '2 minutes',lease_id=$1 FROM candidate c WHERE d.event_id=c.event_id AND d.installation_id=c.installation_id RETURNING d.event_id,d.installation_id`,
        [lease],
      )
    )[0];
    if (!claimed) break;
    // Recheck current membership, verified account, store status, recipient and device before sending.
    const row = (
      await db.query<PushRow>(
        `SELECT d.*,p.platform,p.token_sealed,p.token_hash,e.store_id,e.route,e.resource_id,e.audience,e.title,e.body FROM push_deliveries d JOIN push_devices p ON p.installation_id=d.installation_id JOIN push_events e ON e.id=d.event_id JOIN users u ON u.id=p.user_id WHERE d.event_id=$1 AND d.installation_id=$2 AND d.lease_id=$3 AND u.email_verified_at IS NOT NULL AND p.last_seen_at>now()-interval '90 days' AND e.created_at>p.created_at AND e.created_at>now()-interval '24 hours' AND ((e.audience='buyer' AND p.platform='web' AND e.recipient_user_id=p.user_id) OR (e.audience='seller' AND EXISTS(SELECT 1 FROM stores s JOIN merchants m ON m.id=s.merchant_id JOIN merchant_memberships a ON a.merchant_id=s.merchant_id WHERE s.id=e.store_id AND s.status<>'suspended' AND m.status='active' AND a.user_id=p.user_id AND (e.route<>'billing' OR a.role IN ('owner','manager')))))`,
        [claimed.event_id, claimed.installation_id, lease],
      )
    )[0];
    let result: SendResult | "skipped" = "skipped";
    if (row) {
      try {
        result = await send(
          await unseal(row.token_sealed, env.TOKEN_SECRET!),
          {
            eventId: row.event_id,
            installationId: row.installation_id,
            audience: row.audience,
            storeId: row.store_id,
            resourceId: row.resource_id,
            route: row.route,
            title: row.title,
            body: row.body,
            link: eventLink(env, row),
          },
          row.platform,
        );
      } catch {
        result = "retry";
      }
    }
    if (result === "invalid" && row) {
      await db.query(
        "DELETE FROM push_devices WHERE installation_id=$1 AND token_hash=$2",
        [row.installation_id, row.token_hash],
      );
    } else {
      await db.query(
        `UPDATE push_deliveries SET status=CASE WHEN $4='retry' THEN CASE WHEN attempts>=6 THEN 'failed' ELSE 'pending' END ELSE $4 END,next_attempt_at=now()+interval '1 minute'*power(2,LEAST(attempts,6)),lease_id=NULL WHERE event_id=$1 AND installation_id=$2 AND lease_id=$3`,
        [claimed.event_id, claimed.installation_id, lease, result],
      );
    }
    if (result === "sent") delivered++;
  }
  return delivered;
}
export async function cleanupPush(db: DB) {
  await db.query(
    "DELETE FROM push_events WHERE created_at<now()-interval '30 days'",
  );
  await db.query(
    "DELETE FROM push_devices WHERE last_seen_at<now()-interval '90 days'",
  );
}

import type { DB } from "./db";
import { json } from "./security";

/** Lightweight database probe, kept separate from release/schema readiness. */
export async function databaseHealth(
  request: Request,
  open: (() => Promise<DB>) | undefined,
): Promise<Response> {
  const method = request.method;
  const respond = (
    status: number,
    payload: unknown,
    extra: Record<string, string> = {},
  ) => {
    const response = json(payload, status, extra);
    return method === "HEAD"
      ? new Response(null, { status, headers: response.headers })
      : response;
  };
  if (method !== "GET" && method !== "HEAD")
    return respond(
      405,
      { status: "method-not-allowed" },
      { allow: "GET, HEAD" },
    );
  if (!open)
    return respond(503, { status: "unavailable", database: "not-configured" });

  let db: DB | undefined;
  try {
    db = await open();
    await db.query("SELECT 1");
    return respond(200, { status: "ok", database: "connected" });
  } catch {
    // No SQL errors, credentials, hostnames, or other infrastructure details
    // are returned to an anonymous monitoring client.
    return respond(503, { status: "unavailable", database: "unreachable" });
  } finally {
    if (db) {
      try {
        await db.client.end();
      } catch {
        // A closed/broken connection must not mask the probe response.
      }
    }
  }
}

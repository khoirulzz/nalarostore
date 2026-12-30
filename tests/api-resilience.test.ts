// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, APIError } from "../src/live/api";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("web transport resilience", () => {
  it("bounds stalled GET requests to 15 seconds and never auto-retries", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(
      (_path: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    const result = api("/api/public/plans").catch((e) => e);
    await vi.advanceTimersByTimeAsync(15000);
    const failure = await result;
    expect(failure).toBeInstanceOf(APIError);
    expect(failure.status).toBe(408);
    expect(failure.message).toContain("Koneksi terlalu lambat");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("does not present a failed response as proof the write was not saved", async () => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetcher);
    await expect(
      api("/api/public/custom-leads", "POST", { dummy: true }),
    ).rejects.toMatchObject({
      status: 0,
      message: expect.stringContaining(
        "Periksa apakah perubahan sudah tersimpan",
      ),
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("treats unreadable write responses as uncertain even with a rejection status", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("<html>gateway</html>", { status: 409 }),
        ),
    );
    await expect(
      api("/api/public/custom-leads", "POST", {}),
    ).rejects.toMatchObject({
      status: 0,
      message: expect.stringContaining("Periksa status data"),
    });
  });
  it("preserves server validation failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: "Data tidak valid" }, { status: 422 }),
        ),
    );
    await expect(
      api("/api/public/custom-leads", "POST", {}),
    ).rejects.toMatchObject({ status: 422, message: "Data tidak valid" });
  });
});

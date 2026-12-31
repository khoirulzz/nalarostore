// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { api, APIError, useData } from "../src/live/api";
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

describe("read result isolation", () => {
  it("never renders a previous path or retry error as the current request", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const pending: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve))),
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const renders: ReturnType<typeof useData<{ label: string }>>[] = [];
    function Probe({ path, revision }: { path: string; revision: number }) {
      const data = useData<{ label: string }>(path, revision);
      renders.push(data);
      return null;
    }
    const draw = async (path: string, revision = 0) => {
      renders.length = 0;
      await act(async () =>
        root.render(createElement(Probe, { path, revision })),
      );
      return renders[0];
    };
    const resolve = async (index: number, response: Response) => {
      await act(async () => pending[index](response));
      return renders.at(-1);
    };
    try {
      expect(await draw("/api/public/stock")).toEqual({
        value: null,
        error: "",
        loading: true,
      });
      expect(
        await resolve(
          0,
          Response.json({ error: "stock failed" }, { status: 503 }),
        ),
      ).toEqual({
        value: null,
        error: "stock failed",
        loading: false,
      });
      // The first render (before effects) must already reflect the new request.
      expect(await draw("/api/public/history")).toEqual({
        value: null,
        error: "",
        loading: true,
      });
      expect(await resolve(1, Response.json({ label: "history" }))).toEqual({
        value: { label: "history" },
        error: "",
        loading: false,
      });
      expect(await draw("/api/public/history", 1)).toEqual({
        value: { label: "history" },
        error: "",
        loading: true,
      });
      expect(
        await resolve(
          2,
          Response.json({ error: "history failed" }, { status: 503 }),
        ),
      ).toEqual({
        value: { label: "history" },
        error: "history failed",
        loading: false,
      });
      expect(await draw("/api/public/history", 2)).toEqual({
        value: { label: "history" },
        error: "",
        loading: true,
      });
      expect(await draw("/api/public/stock")).toEqual({
        value: null,
        error: "",
        loading: true,
      });
      await resolve(3, Response.json({ label: "stale history" }));
      expect(renders.at(-1)).toEqual({ value: null, error: "", loading: true });
      expect(await resolve(4, Response.json({ label: "stock" }))).toEqual({
        value: { label: "stock" },
        error: "",
        loading: false,
      });
      // Returning to an earlier pathname after the resource was deselected must
      // not render its old value (including across an auth/tenant switch).
      expect(await draw("/api/public/history")).toEqual({
        value: null,
        error: "",
        loading: true,
      });
      expect(await draw("/api/public/stock")).toEqual({
        value: null,
        error: "",
        loading: true,
      });
      await resolve(5, Response.json({ label: "abandoned history" }));
      expect(renders.at(-1)).toEqual({ value: null, error: "", loading: true });
      expect(await resolve(6, Response.json({ label: "fresh stock" }))).toEqual(
        {
          value: { label: "fresh stock" },
          error: "",
          loading: false,
        },
      );
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});

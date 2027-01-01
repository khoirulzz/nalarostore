import { describe, expect, it } from "vitest";
import { scheduledJob } from "../worker/lib/schedule";

describe("single-slot Worker cron", () => {
  it("preserves maintenance and gives push a separate invocation on other minutes", () => {
    const base = Date.UTC(2027, 0, 1, 13, 0);
    const jobs = Array.from({ length: 60 }, (_, i) =>
      scheduledJob({ cron: "* * * * *", scheduledTime: base + i * 60_000 }, true),
    );
    expect(jobs.filter((job) => job === "maintenance")).toHaveLength(6);
    expect(jobs.filter((job) => job === "push")).toHaveLength(54);
    expect(jobs[10]).toBe("maintenance");
    expect(jobs[11]).toBe("push");
  });
  it("skips DB work when push is disabled on other minutes", () => {
    const base = Date.UTC(2027, 0, 1, 13, 0);
    expect(scheduledJob({ cron: "* * * * *", scheduledTime: base }, false)).toBe("maintenance");
    expect(scheduledJob({ cron: "* * * * *", scheduledTime: base + 60_000 }, false)).toBeNull();
    expect(scheduledJob({ cron: "*/10 * * * *", scheduledTime: base }, false)).toBe("maintenance");
    expect(scheduledJob({ cron: "0 * * * *", scheduledTime: base }, true)).toBeNull();
  });
});

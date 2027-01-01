/** One account-wide cron slot. Separate maintenance and push CPU budgets. */
export function scheduledJob(
  event: { cron: string; scheduledTime: number },
  pushEnabled: boolean,
): "maintenance" | "push" | null {
  // During deployment the previous ten-minute schedule may still be in flight.
  if (event.cron === "*/10 * * * *") return "maintenance";
  if (event.cron !== "* * * * *") return null;
  if (Math.floor(event.scheduledTime / 60_000) % 10 === 0) return "maintenance";
  return pushEnabled ? "push" : null;
}

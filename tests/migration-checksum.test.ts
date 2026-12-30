import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { matchesMigrationChecksum, migrationChecksum } from "../scripts/migrate";

const hash = (sql: string) => createHash("sha256").update(sql).digest("hex");

describe("migration checksum portability", () => {
  it("keeps new checksums canonical across Windows and Linux", () => {
    const lf = "SELECT 1;\nSELECT 2;\n";
    const crlf = lf.replace(/\n/g, "\r\n");
    expect(migrationChecksum(lf)).toBe(hash(lf));
    expect(migrationChecksum(crlf)).toBe(hash(lf));
    expect(matchesMigrationChecksum(lf, hash(crlf))).toBe(true);
    expect(matchesMigrationChecksum(crlf, hash(lf))).toBe(true);
    expect(matchesMigrationChecksum(lf.replace("SELECT 2", "SELECT 3"), hash(crlf))).toBe(false);
    expect(matchesMigrationChecksum(lf.trimEnd(), hash(lf))).toBe(false);
  });

  it.each([
    ["0002_phases.sql", "d7c8142a6c713873a492ed6d62e14721af022b3df22e4338df83daf1e43e3b15"],
    ["0003_platform_billing.sql", "f8172912bfd9a0f9116f68fd5287ef5b6b07897921570323bfac16ae034da4a0"],
  ])("recognizes the historical production checksum for %s", (name, checksum) => {
    const sql = readFileSync(new URL("../db/" + name, import.meta.url), "utf8");
    expect(matchesMigrationChecksum(sql, checksum)).toBe(true);
    expect(matchesMigrationChecksum(sql + "-- changed\n", checksum)).toBe(false);
  });
});

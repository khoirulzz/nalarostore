import { expect, it } from "vitest";
import {
  apkUrl,
  detectAndroidAbi,
  releaseDownloads,
  suggestAbi,
  universalDownload,
} from "../src/components/seller-downloads";
it("suggests ABI only from explicit Android architecture and bitness", () => {
  expect(suggestAbi("Android", "arm", "64")).toBe("arm64-v8a");
  expect(suggestAbi("Android", "arm", "32")).toBe("armeabi-v7a");
  expect(suggestAbi("Android", "x86", "64")).toBe("x86_64");
  for (const args of [
    ["Windows", "x86", "64"],
    ["Android", "arm", ""],
    ["Android", "x86", "32"],
    [undefined, "arm", "64"],
  ])
    expect(suggestAbi(...(args as [unknown, unknown, unknown]))).toBe(
      "universal",
    );
});
it("falls back when browser does not expose the hints or denies access", async () => {
  expect(await detectAndroidAbi({} as Navigator)).toBe("universal");
  expect(
    await detectAndroidAbi({
      userAgentData: {
        platform: "Android",
        getHighEntropyValues: async () => {
          throw Error("denied");
        },
      },
    } as unknown as Navigator),
  ).toBe("universal");
  expect(
    await detectAndroidAbi({
      userAgentData: {
        platform: "Android",
        getHighEntropyValues: async () => ({
          architecture: "arm",
          bitness: "64",
        }),
      },
    } as unknown as Navigator),
  ).toBe("arm64-v8a");
});
it("accepts only verified manifest-shaped known variants, preserves universal fallback and fixed URLs", () => {
  const valid = {
    abi: "arm64-v8a",
    bytes: 29000000,
    sha256: "a".repeat(64),
    url: "https://other.invalid",
  };
  expect(
    releaseDownloads({
      version: "26.0.2.2",
      versionCode: 11,
      files: [
        valid,
        { ...valid, abi: "bad" },
        { ...valid, abi: "x86_64", sha256: "bad" },
      ],
    }),
  ).toEqual([
    universalDownload,
    { abi: "arm64-v8a", bytes: 29000000, sha256: "a".repeat(64) },
  ]);
  expect(apkUrl("arm64-v8a")).toMatch(
    /^https:\/\/downloads\.nalaro\.store\/seller-center\/26\.0\.2\.2\//,
  );
  expect(
    releaseDownloads({ version: "26.0.2.1", versionCode: 11, files: [valid] }),
  ).toEqual([universalDownload]);
});

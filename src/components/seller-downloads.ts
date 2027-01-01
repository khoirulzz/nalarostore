export const SELLER_RELEASE_VERSION = "26.0.2.2";
const BASE = `https://downloads.nalaro.store/seller-center/${SELLER_RELEASE_VERSION}`;
export const SELLER_RELEASE_MANIFEST = BASE + "/release.json";
export type SellerABI = "universal" | "arm64-v8a" | "armeabi-v7a" | "x86_64";
export type SellerDownload = { abi: SellerABI; bytes: number; sha256: string };
const LABELS: Record<SellerABI, string> = {
  universal: "Universal",
  "arm64-v8a": "ARM64 · 64-bit",
  "armeabi-v7a": "ARMv7 · 32-bit",
  x86_64: "x86_64 · 64-bit",
};
export const universalDownload: SellerDownload = {
  abi: "universal",
  bytes: 71934447,
  sha256: "b8fca23a38ea30a40a2dc40dcf779f97a92efe4283665ec96d0e51ba754c6b1d",
};
export function apkUrl(abi: SellerABI) {
  return `${BASE}/Nalaro-Seller-Center-${SELLER_RELEASE_VERSION}-${abi}-release.apk`;
}
export function apkLabel(file: SellerDownload) {
  return `${LABELS[file.abi]} · ${(file.bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`;
}
export function suggestAbi(
  platform: unknown,
  architecture: unknown,
  bitness: unknown,
): SellerABI {
  if (platform !== "Android") return "universal";
  if (architecture === "arm" && bitness === "64") return "arm64-v8a";
  if (architecture === "arm" && bitness === "32") return "armeabi-v7a";
  if (architecture === "x86" && bitness === "64") return "x86_64";
  return "universal";
}
export function releaseDownloads(data: unknown): SellerDownload[] {
  if (!data || typeof data !== "object") return [universalDownload];
  const { version, versionCode, files } = data as {
    version?: unknown;
    versionCode?: unknown;
    files?: unknown;
  };
  if (
    version !== SELLER_RELEASE_VERSION ||
    versionCode !== 11 ||
    !Array.isArray(files)
  )
    return [universalDownload];
  const found = new Map<SellerABI, SellerDownload>([
    ["universal", universalDownload],
  ]);
  for (const file of files) {
    if (
      !file ||
      typeof file.abi !== "string" ||
      !Object.hasOwn(LABELS, file.abi) ||
      !Number.isSafeInteger(file.bytes) ||
      file.bytes < 1 ||
      file.bytes > 100 * 1024 * 1024 ||
      typeof file.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(file.sha256)
    )
      continue;
    if (file.abi === "universal") continue; // Pinned known, signed fallback.
    found.set(file.abi, {
      abi: file.abi,
      bytes: file.bytes,
      sha256: file.sha256,
    });
  }
  return [...found.values()];
}
export async function detectAndroidAbi(nav: Navigator): Promise<SellerABI> {
  const ua = (
    nav as Navigator & {
      userAgentData?: {
        platform?: string;
        getHighEntropyValues?: (
          hints: string[],
        ) => Promise<{ architecture?: string; bitness?: string }>;
      };
    }
  ).userAgentData;
  if (!ua?.getHighEntropyValues || ua.platform !== "Android")
    return "universal";
  try {
    // Use hints locally only. No storage, analytics, model lookup, or UA guessing.
    const hints = await ua.getHighEntropyValues(["architecture", "bitness"]);
    return suggestAbi(ua.platform, hints.architecture, hints.bitness);
  } catch {
    return "universal";
  }
}

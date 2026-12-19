/* SQL関数 to_url(platform, link): platformとリンクIDから
   {"url":完全なURL,"text":元のlink} のJSON文字列を作る（結果表示でリンクになる）。
   未知のplatform、NULL・空のlinkはNULLを返す */
export const PLATFORM_URLS: Record<string, string> = {
  youtube: "https://youtu.be/",
  niconico: "https://nico.ms/",
  twitter: "https://x.com/i/status/",
  booth: "https://booth.pm/ja/items/",
  piapro: "https://piapro.jp/t/",
};

export function toUrl(
  platform: string | number | null | undefined,
  link: string | number | Uint8Array | null | undefined,
): string | null {
  if (platform === null || platform === undefined) return null;
  if (link === null || link === undefined || link instanceof Uint8Array) {
    return null;
  }
  const platformKey = (typeof platform === "number" ? String(platform) : platform)
    .trim()
    .toLowerCase();
  const prefix = PLATFORM_URLS[platformKey];
  const id = (typeof link === "number" ? String(link) : link).trim();
  if (!prefix || !id) return null;
  return JSON.stringify({ url: prefix + encodeURIComponent(id), text: id });
}

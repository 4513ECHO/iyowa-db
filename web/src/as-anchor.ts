/* SQL関数 as_anchor(platform, link, text?): platformとリンクIDから
   {"href":完全なURL,"text":表示文字列} のJSON文字列を作る（結果表示でリンクになる）。
   textを省略するとplatformを表示文字列にする。
   未知のplatform、NULL・空のlink、文字列でないplatformとlinkはNULLを返す */
export const PLATFORM_URLS: Record<string, string> = {
  youtube: "https://youtu.be/",
  niconico: "https://nico.ms/",
  twitter: "https://x.com/i/status/",
  booth: "https://booth.pm/ja/items/",
  piapro: "https://piapro.jp/t/",
  linkcore: "https://linkco.re/",
  spotify: "https://open.spotify.com/album/",
  apple_music: "https://music.apple.com/jp/album/",
};

export function asAnchor(
  platform: string | number | Uint8Array | null | undefined,
  link: string | number | Uint8Array | null | undefined,
  text?: string | number | Uint8Array | null,
): string | null {
  if (typeof platform !== "string" || typeof link !== "string") return null;
  const prefix = PLATFORM_URLS[platform.trim().toLowerCase()];
  const id = link.trim();
  if (!prefix || !id) return null;
  const label = typeof text === "string" && text.trim() ? text : platform.trim();
  return JSON.stringify({ href: prefix + encodeURIComponent(id), text: label });
}

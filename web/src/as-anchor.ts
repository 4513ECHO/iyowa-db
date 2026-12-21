/* SQL関数 as_anchor(platform, link): platformとリンクIDから
   {"href":完全なURL,"text":元のlink} のJSON文字列を作る（結果表示でリンクになる）。
   未知のplatform、NULL・空のlink、文字列でない値はNULLを返す */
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
): string | null {
  if (typeof platform !== "string" || typeof link !== "string") return null;
  const prefix = PLATFORM_URLS[platform.trim().toLowerCase()];
  const id = link.trim();
  if (!prefix || !id) return null;
  return JSON.stringify({ href: prefix + encodeURIComponent(id), text: id });
}

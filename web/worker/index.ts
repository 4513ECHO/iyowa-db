import { Hono } from "hono";

interface Assets {
  fetch: (request: Request) => Promise<Response>;
}

type Bindings = {
  ASSETS: Assets;
};

/* Pick /ja/ when Japanese is the most preferred supported language in
   Accept-Language, /en/ otherwise. */
function preferredPath(header: string | undefined): "/ja/" | "/en/" {
  if (!header) return "/en/";
  const entries = header
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const qParam = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
      const q = qParam ? Number(qParam.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), q: Number.isNaN(q) ? 0 : q, index };
    })
    .filter((entry) => entry.tag !== "" && entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const entry of entries) {
    if (entry.tag === "ja" || entry.tag.startsWith("ja-")) return "/ja/";
    if (entry.tag === "en" || entry.tag.startsWith("en-") || entry.tag === "*") return "/en/";
  }
  return "/en/";
}

const app = new Hono<{ Bindings: Bindings }>();

app.get("/", (c) => {
  c.header("Vary", "Accept-Language");
  c.header("Cache-Control", "no-store");
  return c.redirect(preferredPath(c.req.header("Accept-Language")), 302);
});

/* Everything else is served by Workers Assets; this only runs if the
   worker is invoked for a non-root path. */
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;

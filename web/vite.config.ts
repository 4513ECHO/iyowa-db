import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite-plus";
import { LANGS, messages, type Lang } from "./src/i18n.ts";

const SITE_URL = "https://iyowa-db.4513echo.dev";

const OG_LOCALES: Record<Lang, string> = { ja: "ja_JP", en: "en_US" };

/* index.html is a single template with {{key}} placeholders. The build
   emits ja.html and en.html from it, which Workers Assets serves at
   /ja and /en; the dev server renders the language named by the URL
   path (/en for English, Japanese otherwise, including /). */
function renderHtml(template: string, lang: Lang): string {
  const displayNames = new Intl.DisplayNames([lang], { type: "language" });
  const langOptions = LANGS.map(
    (code) =>
      `<option value="${code}"${code === lang ? " selected" : ""}>${displayNames.of(code)}</option>`,
  ).join("");
  const values: Record<string, string> = {
    ...messages[lang],
    lang,
    langOptions,
    siteUrl: SITE_URL,
    ogLocale: OG_LOCALES[lang],
  };
  const html = template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match);
  if (html.includes("{{")) throw new Error(`Unresolved placeholder in ${lang} HTML`);
  return html;
}

function i18nHtml(): Plugin {
  return {
    name: "i18n-html",
    applyToEnvironment: (environment) => environment.name === "client",
    enforce: "post",
    /* In dev there are no ja/en files on disk (they are generated at
       build time), and the Cloudflare plugin routes asset requests by
       the assets config, so serve the template for /ja and /en
       ourselves, ahead of that routing. */
    configureServer: {
      order: "pre",
      handler(server) {
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? "";
          if (!new RegExp(`^/(?:${LANGS.join("|")})(?:\\.html|/)?(?:\\?|$)`).test(url)) {
            next();
            return;
          }
          const template = readFileSync(join(import.meta.dirname, "index.html"), "utf8");
          void server.transformIndexHtml(url, template, url).then((html) => {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(html);
          }, next);
        });
      },
    },
    transformIndexHtml(html, ctx) {
      if (!ctx.server) return html;
      const lang: Lang =
        LANGS.find((code) =>
          new RegExp(`^/${code}(?:\\.html|/)?(?:\\?|$)`).test(ctx.originalUrl ?? ""),
        ) ?? "ja";
      return renderHtml(html, lang);
    },
    generateBundle(_options, bundle) {
      const index = bundle["index.html"];
      if (!index || index.type !== "asset" || typeof index.source !== "string") {
        throw new Error("index.html not found in bundle");
      }
      const template = index.source;
      delete bundle["index.html"];
      for (const lang of LANGS) {
        this.emitFile({
          type: "asset",
          fileName: `${lang}.html`,
          source: renderHtml(template, lang),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), i18nHtml(), cloudflare()],
  run: {
    tasks: {
      dev: {
        command: "vp dev",
        dependsOn: ["iyowa-db-gen#build"],
        cache: false,
      },
      build: "vp build",
      check: {
        command: ["vp check", "tsc"],
        dependsOn: ["iyowa-db-gen#build"],
      },
    },
  },
});

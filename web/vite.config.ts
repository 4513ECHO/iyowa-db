import { readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite-plus";
import { LANGS, messages, type Lang } from "./src/i18n.ts";

/* index.html is a single template with {{key}} placeholders. The build
   emits ja/index.html and en/index.html from it; the dev server renders
   the language named by the URL path (/en/ for English, Japanese
   otherwise, including /). */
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
  };
  const html = template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match);
  if (html.includes("{{")) throw new Error(`Unresolved placeholder in ${lang} HTML`);
  return html;
}

function i18nHtml() {
  return {
    name: "i18n-html",
    applyToEnvironment: (environment: { name: string }) => environment.name === "client",
    enforce: "post" as const,
    /* In dev there are no ja/en files on disk (they are generated at
       build time), and the Cloudflare plugin routes asset requests by
       the assets config, so serve the template for /ja/ and /en/
       ourselves, ahead of that routing. */
    configureServer: {
      order: "pre" as const,
      handler(server: {
        middlewares: {
          use: (
            fn: (
              req: { url?: string },
              res: {
                setHeader: (name: string, value: string) => void;
                end: (body: string) => void;
              },
              next: () => void,
            ) => void,
          ) => void;
        };
        transformIndexHtml: (url: string, html: string, originalUrl: string) => Promise<string>;
      }): void {
        server.middlewares.use((req, res, next) => {
          const url = req.url ?? "";
          if (!/^\/(?:ja|en)\/(?:index\.html)?(?:\?|$)/.test(url)) {
            next();
            return;
          }
          const template = readFileSync("index.html", "utf8");
          void server.transformIndexHtml(url, template, url).then((html) => {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(html);
          }, next);
        });
      },
    },
    transformIndexHtml(html: string, ctx: { server?: unknown; originalUrl?: string }): string {
      if (!ctx.server) return html;
      const lang: Lang = /^\/en(?:\/|$|\?)/.test(ctx.originalUrl ?? "") ? "en" : "ja";
      return renderHtml(html, lang);
    },
    generateBundle(
      this: {
        emitFile: (file: { type: "asset"; fileName: string; source: string }) => void;
      },
      _options: unknown,
      bundle: Record<string, { type: string; source?: string | Uint8Array }>,
    ): void {
      const index = bundle["index.html"];
      if (!index || typeof index.source !== "string") {
        throw new Error("index.html not found in bundle");
      }
      const template = index.source;
      delete bundle["index.html"];
      for (const lang of LANGS) {
        this.emitFile({
          type: "asset",
          fileName: `${lang}/index.html`,
          source: renderHtml(template, lang),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [tailwindcss(), i18nHtml(), cloudflare()],
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  run: {
    tasks: {
      generate: {
        command: "node scripts/generate-data.ts",
        // ../data.yaml is outside the package, so task caching would not
        // notice data changes.
        cache: false,
      },
      dev: {
        command: "vp dev",
        dependsOn: ["generate"],
        cache: false,
      },
      build: {
        command: "vp build",
        dependsOn: ["generate"],
      },
      preview: {
        command: "vp preview",
        cache: false,
      },
      deploy: {
        command: "wrangler deploy",
        dependsOn: ["build"],
        cache: false,
      },
      check: {
        command: ["vp check", "tsc"],
        dependsOn: ["generate"],
      },
    },
  },
});

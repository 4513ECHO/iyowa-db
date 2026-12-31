import { Hono } from "hono";
import { languageDetector } from "hono/language";
import { LANGS } from "../src/i18n.ts";

const app = new Hono();

app.use(
  "/",
  languageDetector({
    order: ["cookie", "header"],
    supportedLanguages: [...LANGS],
    fallbackLanguage: "en",
    cookieOptions: { httpOnly: false },
  }),
);

app.get("/", (c) => {
  c.header("Vary", "Accept-Language");
  c.header("Cache-Control", "no-store");
  return c.redirect(`/${c.get("language")}`, 302);
});

export default app;

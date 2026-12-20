import { Hono } from "hono";
import { languageDetector } from "hono/language";

const app = new Hono();

app.use(
  "/",
  languageDetector({
    order: ["cookie", "header"],
    lookupCookie: "language",
    supportedLanguages: ["ja", "en"],
    fallbackLanguage: "en",
    caches: false,
  }),
);

app.get("/", (c) => {
  c.header("Vary", "Accept-Language");
  c.header("Cache-Control", "no-store");
  return c.redirect(`/${c.get("language")}/`, 302);
});

export default app;

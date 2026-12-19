import { defineConfig, presetWind4 } from "unocss";

export default defineConfig({
  presets: [presetWind4()],
  content: {
    filesystem: ["index.html", "src/**/*.{ts,html}"],
  },
  theme: {
    colors: {
      bg: "var(--bg)",
      surface: "var(--surface)",
      "surface-2": "var(--surface-2)",
      ink: "var(--ink)",
      muted: "var(--muted)",
      line: "var(--line)",
      accent: "var(--accent)",
      "accent-soft": "var(--accent-soft)",
      "accent-ink": "var(--accent-ink)",
      "code-bg": "var(--code-bg)",
      zebra: "var(--zebra)",
      error: "var(--error)",
    },
  },
  shortcuts: {
    btn: "min-h-11 rounded-md border border-line bg-surface px-[0.9rem] py-[0.45rem] hover:bg-surface-2",
    "btn-run":
      "border-accent bg-accent px-[1.4rem] font-semibold text-accent-ink hover:bg-accent hover:brightness-[1.04]",
    "name-btn":
      "min-h-11 rounded-md bg-transparent px-2 py-[0.35rem] text-left font-mono hover:bg-accent-soft",
    peek: "min-h-11 rounded-md border border-line bg-accent-soft px-[0.9rem] py-[0.4rem] hover:border-accent hover:bg-surface-2",
    "tbl-head":
      "box-border flex min-h-11 w-full cursor-pointer items-center gap-2 px-2 py-1 hover:bg-surface-2",
    "tbl-toggle":
      "flex min-h-11 w-11 flex-none items-center justify-center rounded-md bg-transparent text-xs text-muted",
    editor:
      "box-border w-full resize-y rounded-md border border-line bg-code-bg p-[0.9rem] font-mono text-[0.95rem] leading-[1.55] text-ink focus:outline-2 focus:outline-offset-1 focus:outline-accent",
    toast:
      "fixed bottom-6 left-1/2 max-w-[min(90vw,32rem)] -translate-x-1/2 bg-ink px-[1.1rem] py-[0.6rem] text-center text-bg",
    constraint: "text-[0.85em] text-muted",
    error: "whitespace-pre-wrap text-error [overflow-wrap:anywhere]",
  },
  preflights: [
    {
      getCSS: () => `
:root {
  --bg: #f6f6f7;
  --surface: #ffffff;
  --surface-2: #ececee;
  --ink: #141416;
  --muted: #5f5f66;
  --line: #d8d8dc;
  --accent: #f3b9cd;
  --accent-soft: #fbe9f0;
  --accent-ink: #141416;
  --code-bg: #ffffff;
  --zebra: #efeff1;
  --error: #b3261e;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #101011;
    --surface: #1a1a1c;
    --surface-2: #262629;
    --ink: #f4f4f5;
    --muted: #a7a7ad;
    --line: #343438;
    --accent: #eeb9cb;
    --accent-soft: #33262c;
    --accent-ink: #141416;
    --code-bg: #141415;
    --zebra: #1e1e20;
    --error: #f2b8b5;
  }
}
html {
  background: var(--bg);
  color: var(--ink);
}
body {
  font-family: system-ui, -apple-system, "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif;
  line-height: 1.6;
}
a {
  color: inherit;
  text-decoration: underline;
  text-decoration-color: var(--accent);
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  border-radius: 3px;
}
button {
  font: inherit;
  color: inherit;
  cursor: pointer;
}
`,
    },
  ],
});

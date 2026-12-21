import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {},
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    tasks: {
      "prepare-db": "node db/prepare.ts",
      check: [
        "vp check",
        "pnpm --filter iyowa-db-db exec vp run check",
        "pnpm --filter iyowa-db-web exec vp run check",
      ],
    },
  },
});

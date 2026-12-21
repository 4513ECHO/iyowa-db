import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {},
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    tasks: {
      "prepare-db": "node prepare.ts",
      check: ["vp check", "tsc"],
    },
  },
});

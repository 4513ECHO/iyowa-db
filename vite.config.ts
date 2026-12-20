import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {},
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  run: {
    tasks: {
      prepare: {
        command: "node prepare.ts",
        cache: false,
      },
      check: ["vp check", "tsc"],
    },
  },
});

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
      check: {
        command: "vp check",
        dependsOn: ["iyowa-db-db#check", "iyowa-db-web#check"],
      },
    },
  },
});

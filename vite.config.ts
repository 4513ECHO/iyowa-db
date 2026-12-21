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
      check: {
        command: "vp check",
        dependsOn: ["iyowa-db-gen#check", "iyowa-db-web#check"],
      },
    },
  },
});

import { defineConfig } from "vite-plus";
import { iyowaDbBuild } from "./src/build_plugin.ts";

export default defineConfig({
  plugins: [iyowaDbBuild()],
  fmt: {},
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    tasks: {
      build: "vp build",
      check: ["vp check", "tsc"],
    },
  },
});

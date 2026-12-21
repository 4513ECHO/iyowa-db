import { defineConfig } from "vite-plus";
import { iyowaDbBuild } from "./src/build_plugin.ts";

export default defineConfig({
  plugins: [iyowaDbBuild()],
  run: {
    tasks: {
      build: "vp build",
      check: ["vp check", "tsc"],
    },
  },
});

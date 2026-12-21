import { defineConfig } from "vite-plus";
import { iyowaDuckdb } from "./src/duckdb_plugin.ts";

export default defineConfig({
  plugins: [iyowaDuckdb()],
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

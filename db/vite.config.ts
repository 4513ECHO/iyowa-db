import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {},
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    tasks: {
      "prepare-db": "node prepare.ts",
      build: {
        command:
          "node prepare.ts --sqlite dist/data.sqlite --sqlite-gz dist/data.sqlite.gz --metadata dist/table_metadata.json",
        cache: {
          // data.yaml / schema.sql are at the workspace root, outside
          // this package, so declare them as inputs explicitly.
          input: [
            { auto: true },
            { pattern: "data.yaml", base: "workspace" },
            { pattern: "schema.sql", base: "workspace" },
          ],
          output: ["dist/**"],
        },
      },
      check: ["vp check", "tsc"],
    },
  },
});

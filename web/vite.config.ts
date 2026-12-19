import UnoCSS from "unocss/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [UnoCSS()],
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  run: {
    tasks: {
      generate: {
        command: "node scripts/generate-data.ts",
        // ../data.yaml is outside the package, so task caching would not
        // notice data changes.
        cache: false,
      },
      dev: {
        command: "vp dev",
        dependsOn: ["generate"],
        cache: false,
      },
      build: {
        command: "vp build",
        dependsOn: ["generate"],
      },
      preview: {
        command: "vp preview",
        cache: false,
      },
      check: {
        command: "vp check",
      },
      typecheck: {
        command: "tsc --noEmit",
        dependsOn: ["generate"],
      },
      smoke: {
        command: "node scripts/smoke-test.ts",
        dependsOn: ["generate"],
      },
    },
  },
});

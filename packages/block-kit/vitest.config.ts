import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // The testing entry imports the components by the package's own name (see tsdown.config.ts).
    // In this package's tests that name is the source, the same module the tests import.
    alias: [
      {
        find: /^@nkootstra\/block-kit$/,
        replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
  },
});

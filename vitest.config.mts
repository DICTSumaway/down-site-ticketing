import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts"],
    // Tests that talk to the real database run separately: npm run test:rls
    exclude: ["src/**/*.integration.test.ts", "node_modules/**"],
  },
});

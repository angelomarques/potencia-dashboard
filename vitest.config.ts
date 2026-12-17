import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      {
        find: "server-only",
        replacement: path.resolve(
          __dirname,
          "./node_modules/server-only/empty.js"
        ),
      },
    ],
  },
  test: {
    environment: "node",
  },
});

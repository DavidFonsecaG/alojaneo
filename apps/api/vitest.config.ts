import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["../../tests/**/*.test.ts"],
    // Never scan git worktrees (created under .claude/ for parallel agents),
    // node_modules or build output — otherwise test files get double-discovered.
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.git/**",
      "**/.claude/**",
    ],
    environment: "node",
    testTimeout: 20000,
  },
});

// Paket-Tests (Docker, systemd im Container): laufen nur über `npm run test:package`, nicht in `npm test`
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "packaging",
    include: ["packaging/test/**/*.test.ts"],
    environment: "node",
    testTimeout: 600_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});

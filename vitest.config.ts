import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "happy-dom",
    include: ["tests/unit/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/unit/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: [
        "src/lib/spriteEngine.ts",
        "src/lib/puppetEngine.ts",
        "src/lib/scoreEngine.ts",
        "src/lib/skylineEngine.ts",
        "src/lib/bundle.ts",
        "src/lib/cookies.ts",
        "src/lib/infoLint.ts",
        "src/lib/sensors.ts",
        "src/lib/storage.ts"
      ],
      thresholds: {
        lines: 80,
        "src/lib/infoLint.ts": {
          lines: 100
        },
        "src/lib/cookies.ts": {
          lines: 100
        },
        "src/lib/bundle.ts": {
          lines: 95
        }
      }
    }
  }
});

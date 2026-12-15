import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        compatibilityDate: "2026-12-08",
        compatibilityFlags: ["nodejs_compat"],
        bindings: {
          RELEASE_ID: "0.1.1-test",
          TEMPLATE_VERSION: "v1",
          APP_NAME: "Emberloom",
          GOOGLE_CLIENT_ID: "test-google-client-id.apps.googleusercontent.com",
          GOOGLE_TEST_SECRET: "emberloom-unit-test-hmac-key",
          TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
          TURNSTILE_TEST_MODE: "true",
          SUB_SALT: "test-sub-salt"
        }
      }
    })
  ],
  test: {
    include: ["tests/worker/**/*.test.ts"]
  }
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstileToken } from "../../worker/lib/turnstile";
import type { Env } from "../../worker/types";

const MOCK_WIDGET_CONFIG_VALUE = ["unit", "mock", "turnstile"].join("-");

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    BLOBS: {} as R2Bucket,
    CONFIG: {} as KVNamespace,
    PAIR_ROOM: {} as DurableObjectNamespace,
    RELEASE_ID: "0.1.1",
    TEMPLATE_VERSION: "v1",
    APP_NAME: "Emberloom",
    TURNSTILE_TEST_MODE: "false",
    TURNSTILE_SECRET_KEY: MOCK_WIDGET_CONFIG_VALUE,
    TURNSTILE_HOSTNAMES: "emberloom.example.com",
    ...overrides
  };
}

describe("verifyTurnstileToken (canonical siteverify)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates success, action, and allowed production hostname", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          action: "share_create",
          hostname: "emberloom.example.com"
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const ok = await verifyTurnstileToken("valid-real-turnstile-token", makeEnv(), {
      remoteIp: "203.0.113.10",
      expectedAction: "share_create",
      requestHostname: "emberloom.example.com"
    });
    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed on action mismatch, hostname mismatch, localhost in prod, or network error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          action: "wrong_action",
          hostname: "emberloom.example.com"
        }),
        { status: 200 }
      )
    );
    expect(
      await verifyTurnstileToken("valid-token-1234", makeEnv(), {
        expectedAction: "share_create",
        requestHostname: "emberloom.example.com"
      })
    ).toBe(false);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          action: "share_create",
          hostname: "evil.example.org"
        }),
        { status: 200 }
      )
    );
    expect(
      await verifyTurnstileToken("valid-token-1234", makeEnv(), {
        expectedAction: "share_create",
        requestHostname: "emberloom.example.com"
      })
    ).toBe(false);

    // Localhost is never allowed when TURNSTILE_TEST_MODE !== "true"
    expect(
      await verifyTurnstileToken(
        "valid-token-1234",
        makeEnv({ TURNSTILE_HOSTNAMES: "localhost,127.0.0.1" }),
        { expectedAction: "share_create", requestHostname: "localhost" }
      )
    ).toBe(false);

    // Missing secret fails closed
    expect(
      await verifyTurnstileToken("valid-token-1234", makeEnv({ TURNSTILE_SECRET_KEY: "" }), {
        expectedAction: "share_create",
        requestHostname: "emberloom.example.com"
      })
    ).toBe(false);

    // Network error fails closed
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("timeout"));
    expect(
      await verifyTurnstileToken("valid-token-1234", makeEnv(), {
        expectedAction: "share_create",
        requestHostname: "emberloom.example.com"
      })
    ).toBe(false);
  });
});

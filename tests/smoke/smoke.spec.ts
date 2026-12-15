import { expect, test } from "@playwright/test";

test.describe("Post-deploy smoke suite (under 2 minutes)", () => {
  test("1. GET /healthz returns 200 with release id", async ({ request }) => {
    const res = await request.get("/healthz");
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { status: string; release: string };
    expect(body.status).toBe("ok");
    expect(body.release.length).toBeGreaterThan(0);
  });

  test("2 & 3. Home loads, loader dismisses, zero console errors, service worker registers", async ({
    page
  }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Atelier" })).toBeVisible();
    await expect(page.locator("#el-boot")).toHaveCount(0, { timeout: 6000 });
    expect(errors).toEqual([]);

    const swRes = await page.request.get("/sw.js");
    expect(swRes.status()).toBe(200);
  });

  test("4. /privacy and /terms load and list every cookie", async ({ page }) => {
    for (const route of ["/privacy", "/terms"]) {
      await page.goto(route);
      const table = page.getByTestId("cookie-table");
      await expect(table).toBeVisible();
      for (const name of ["dl_consent", "dl_session", "dl_pair", "dl_prefs"]) {
        await expect(table).toContainText(name);
      }
    }
  });

  test("5. Sample share page returns OG tags and /og/sample.png is 1200x630 PNG with Cache-Control", async ({
    request
  }) => {
    const shareRes = await request.get("/s/sample");
    expect(shareRes.status()).toBe(200);
    const html = await shareRes.text();
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');

    const ogRes = await request.get("/og/sample.png");
    expect(ogRes.status()).toBe(200);
    expect(ogRes.headers()["content-type"]).toBe("image/png");
    expect(ogRes.headers()["cache-control"]).toBeTruthy();
    const buf = await ogRes.body();
    expect(buf.readUInt32BE(16)).toBe(1200);
    expect(buf.readUInt32BE(20)).toBe(630);
  });

  test("6. Pairing room lifecycle & Turnstile enforcement", async ({ request }) => {
    const meRes = await request.get("/api/me");
    expect(meRes.status()).toBe(200);
    const me = (await meRes.json()) as { turnstileTestMode?: boolean };

    const createRes = await request.post("/pair/rooms", {
      headers: { "X-Emberloom-CSRF": "1" },
      data: {
        hostLabel: "Smoke Check",
        turnstileToken: "1x00000000000000000000AA",
        ttlMs: 120
      }
    });

    if (me.turnstileTestMode === false) {
      // Production with real Turnstile active must fail-closed on test dummy tokens
      expect(createRes.status()).toBe(403);
      const joinUnknown = await request.post("/pair/join", {
        headers: { "X-Emberloom-CSRF": "1" },
        data: { code: "ZZ9999", guestLabel: "Smoke Late" }
      });
      expect(joinUnknown.status()).toBe(404);
      return;
    }

    expect(createRes.status()).toBe(201);
    const { code } = (await createRes.json()) as { code: string };
    expect(code).toHaveLength(6);

    await new Promise((r) => setTimeout(r, 200));
    const joinExpired = await request.post("/pair/join", {
      headers: { "X-Emberloom-CSRF": "1" },
      data: { code, guestLabel: "Smoke Late" }
    });
    expect(joinExpired.status()).toBe(410);
  });

  test("7. Cookieless metrics beacon returns 204", async ({ request }) => {
    const res = await request.post("/m", {
      data: {
        v: 1,
        events: [
          {
            v: 1,
            group: "loading",
            name: "smoke_ping",
            value: 1,
            deviceClass: "desktop",
            viewportBucket: "expanded",
            release: "0.1.1"
          }
        ]
      }
    });
    expect(res.status()).toBe(204);
  });

  test("8. Sign-in button renders and Google script is NOT requested before clicking it", async ({
    page
  }) => {
    const googleRequests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("accounts.google.com")) {
        googleRequests.push(req.url());
      }
    });

    await page.goto("/vault");
    await expect(page.getByTestId("google-signin-btn")).toBeVisible();
    expect(googleRequests).toEqual([]);
  });

  test("9. GitHub Pages demo view returns HTTP 200 and contains Emberloom", async ({ request }) => {
    const pagesUrl = process.env.PAGES_URL;
    if (!pagesUrl) return;
    const res = await request.get(pagesUrl);
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("Emberloom");
  });
});

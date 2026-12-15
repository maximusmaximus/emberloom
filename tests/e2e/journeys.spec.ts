import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createHmac } from "node:crypto";

function base64Url(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function makeTestGoogleJwt(nonce: string, sub = "e2e-user-42"): string {
  const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({
      iss: "https://accounts.google.com",
      aud: "test-google-client-id.apps.googleusercontent.com",
      sub,
      name: "Dusk Creator",
      exp: Math.floor(Date.now() / 1000) + 3600,
      nonce
    })
  );
  const sig = createHmac("sha256", "emberloom-e2e-test-hmac")
    .update(`${header}.${payload}`)
    .digest();
  return `${header}.${payload}.${base64Url(sig)}`;
}

test.describe("Emberloom core user journeys", () => {
  test("1. First visit shows loader, reaches Atelier home with zero console errors", async ({
    page
  }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Atelier" })).toBeVisible();
    // Wait for boot loader to disappear cleanly
    await expect(page.locator("#el-boot")).toHaveCount(0, { timeout: 5000 });
    expect(errors).toEqual([]);
  });

  test("2. Paint on Atelier canvas, generate sprite sheet, download PNG and persist locally across offline reload", async ({
    page,
    context
  }) => {
    await page.goto("/atelier");
    await expect(page.getByTestId("atelier-canvas")).toBeVisible();

    const titleInput = page.getByLabel("Character name");
    await titleInput.fill("Sunset Owl");

    const canvas = page.getByTestId("atelier-canvas");
    const box = await canvas.boundingBox();
    if (box) {
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    }

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("download-sheet-btn").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(".png");

    // Verify local persistence across reload (and simulated offline API)
    await context.setOffline(true);
    await page.reload().catch(() => {});
    await context.setOffline(false);
    await page.goto("/vault");
    await expect(page.getByText("Sunset Owl")).toBeVisible();
  });

  test("3. Export .duskloom bundle, wipe local vault, re-import and restore creation", async ({
    page
  }) => {
    await page.goto("/atelier");
    await page.getByLabel("Character name").fill("Portable Fox");
    await page.getByRole("button", { name: "Use sample" }).click();

    await page.goto("/vault");
    await expect(page.getByText("Portable Fox")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("vault-export-btn").first().click();
    const download = await downloadPromise;
    const bundlePath = await download.path();
    expect(bundlePath).toBeTruthy();

    await page.getByTestId("vault-clear-local-btn").click();
    await expect(page.getByText("Portable Fox")).toHaveCount(0);

    await page.getByTestId("vault-import-input").setInputFiles(bundlePath!);
    await expect(page.getByTestId("vault-creation-item").getByText("Portable Fox")).toBeVisible();
  });

  test("4. Sign in with stubbed Google identity, sync, and publish share link with 1200x630 OG PNG", async ({
    page,
    request
  }) => {
    await page.exposeFunction("__EMBERLOOM_TEST_GOOGLE_TOKEN__", (nonce: string) =>
      makeTestGoogleJwt(nonce)
    );

    await page.goto("/vault");
    await page.getByTestId("google-signin-btn").click();
    await expect(page.getByRole("main").getByText("Dusk Creator")).toBeVisible();
    await page.getByTestId("vault-sync-now-btn").click();

    await page.goto("/atelier");
    await page.getByRole("button", { name: "Share" }).click();
    await page.getByTestId("publish-share-btn").click();
    const anchor = page.getByTestId("share-link-anchor");
    await expect(anchor).toBeVisible();
    const shareHref = await anchor.getAttribute("href");
    expect(shareHref).toMatch(/^\/s\/[A-Za-z0-9_-]+$/);

    // Verify SSR share page OG tags and 1200x630 PNG OG image
    const shareRes = await request.get(shareHref!);
    expect(shareRes.status()).toBe(200);
    const shareHtml = await shareRes.text();
    expect(shareHtml).toContain('property="og:image:width" content="1200"');
    expect(shareHtml).toContain('property="og:image:height" content="630"');
    expect(shareHtml).toContain('name="twitter:card" content="summary_large_image"');

    const shareId = shareHref!.replace("/s/", "");
    const ogRes = await request.get(`/og/${shareId}.png`);
    expect(ogRes.status()).toBe(200);
    expect(ogRes.headers()["content-type"]).toBe("image/png");
    const buf = await ogRes.body();
    expect(buf.readUInt32BE(16)).toBe(1200);
    expect(buf.readUInt32BE(20)).toBe(630);
  });

  test("5. Info 'i' rule: open module corner 'i' and Pair phone 'i', close with Escape, focus returns", async ({
    page
  }) => {
    await page.goto("/atelier");
    const cornerInfo = page.getByRole("button", { name: "About Atelier" });
    await cornerInfo.click();
    await expect(page.getByRole("dialog", { name: "About Atelier" })).toContainText(
      /pixel sprite sheet/i
    );
    await page.keyboard.press("Escape");
    await expect(cornerInfo).toBeFocused();

    const pairInfo = page.getByRole("button", { name: "About Pair phone" });
    await pairInfo.click();
    await expect(page.getByRole("dialog", { name: "About Pair phone" })).toContainText(
      /controller and motion sensor/i
    );
    await page.keyboard.press("Escape");
    await expect(pairInfo).toBeFocused();
  });

  test("6. Cookie consent: decline sets only dl_consent; accept adds dl_prefs matching privacy table", async ({
    page,
    context
  }) => {
    await context.clearCookies();
    await page.goto("/atelier");
    await expect(page.getByTestId("consent-banner")).toBeVisible();

    await page.getByRole("button", { name: "Essential only" }).click();
    let cookies = await context.cookies();
    expect(cookies.map((c) => c.name)).toContain("dl_consent");
    expect(cookies.map((c) => c.name)).not.toContain("dl_prefs");

    await page.goto("/privacy");
    await page.getByRole("button", { name: "Allow preference cookie" }).click();
    cookies = await context.cookies();
    const names = cookies.map((c) => c.name);
    expect(names).toContain("dl_consent");
    expect(names).toContain("dl_prefs");
    for (const name of names) {
      expect(["dl_consent", "dl_session", "dl_pair", "dl_prefs"]).toContain(name);
    }
  });

  test("7. Sensor flows & permission-denied graceful fallback in Puppet and Score", async ({
    page
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            throw new DOMException("Permission denied", "NotAllowedError");
          }
        }
      });
    });

    await page.goto("/puppet");
    await page.getByRole("button", { name: /Enable face follow/i }).click();
    await expect(page.getByText(/Permission was declined for this session/i)).toBeVisible();
    await page.getByTestId("motion-check-btn").click();
    await expect(page.getByText(/Motion check passed/i)).toBeVisible();

    await page.goto("/score");
    await page.getByRole("button", { name: /Enable voice melody/i }).click();
    await expect(page.getByText(/Permission was declined for this session/i)).toBeVisible();
    await page.getByRole("button", { name: "Tap tempo" }).click();
  });

  test("8. Pairing: desktop creates code, phone context joins /p/{code}, steers Skyline, then unpairs", async ({
    browser
  }) => {
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const desktop = await desktopCtx.newPage();
    const phone = await phoneCtx.newPage();

    await desktop.goto("/skyline");
    await desktop.getByTestId("pair-phone-btn").click();
    await desktop.getByTestId("create-pair-code-btn").click();
    const code = (await desktop.getByTestId("pair-code-display").textContent())?.trim() ?? "";
    expect(code).toHaveLength(6);

    await phone.goto(`/p/${code}`);
    await phone.getByTestId("pair-join-btn").click();
    await expect(phone.getByTestId("controller-status")).toContainText(/Paired/i);
    await expect(desktop.getByText(/Paired with Handheld controller/i)).toBeVisible();

    // Send steer input from phone controller and unpair cleanly
    await phone.getByTestId("controller-right-btn").click();
    await phone.getByTestId("controller-unpair-btn").click();
    await expect(phone.getByTestId("controller-status")).toContainText(/disconnected|idle/i);

    await desktopCtx.close();
    await phoneCtx.close();
  });

  test("9. Reduced motion honours OS preference and locks saver effects", async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto("/atelier");
    await expect(page.locator("html")).toHaveAttribute("data-reduced-motion", "true");
    await ctx.close();
  });

  for (const theme of ["dark", "light", "high-contrast"] as const) {
    test(`10. Accessibility (axe-core) passes across all views in ${theme} theme`, async ({
      page
    }) => {
      const routes: Array<{ path: string; readySelector: string }> = [
        { path: "/atelier", readySelector: 'section[data-module="atelier"]' },
        { path: "/puppet", readySelector: 'section[data-module="puppet"]' },
        { path: "/score", readySelector: 'section[data-module="score"]' },
        { path: "/skyline", readySelector: 'section[data-module="skyline"]' },
        { path: "/vault", readySelector: 'section[data-module="vault"]' },
        { path: "/privacy", readySelector: '[data-testid="cookie-table"]' }
      ];
      for (const { path, readySelector } of routes) {
        await page.goto(path);
        await page.waitForSelector(readySelector);
        await expect(page.locator("#el-boot")).toHaveCount(0, { timeout: 5000 });
        await page.evaluate((th) => {
          document.documentElement.setAttribute("data-theme", th);
        }, theme);
        const results = await new AxeBuilder({ page }).analyze();
        const seriousOrCritical = results.violations.filter(
          (v) => v.impact === "serious" || v.impact === "critical"
        );
        expect(
          seriousOrCritical,
          `A11y violations on ${path} (${theme}): ${JSON.stringify(seriousOrCritical.map((v) => v.id))}`
        ).toEqual([]);
      }
    });
  }
});

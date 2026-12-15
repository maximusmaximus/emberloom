import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { Loader } from "../../src/components/Loader";
import { InfoButton } from "../../src/components/InfoButton";
import { Swatch } from "../../src/components/Swatch";
import { ConsentBanner } from "../../src/components/ConsentBanner";

describe("Animated loading logo & accessible components", () => {
  it("renders static reduced-motion final frame and module variants with role=status", () => {
    const { container, rerender } = render(
      <Loader module="atelier" reducedMotion qualityTier="high" progress={0.8} />
    );
    const status = screen.getByRole("status");
    expect(status.getAttribute("data-reduced-motion")).toBe("true");
    expect(status.getAttribute("data-quality")).toBe("saver");
    expect(container.querySelector(".loader-reduced")).not.toBeNull();

    rerender(<Loader module="skyline" variant="mini" ready />);
    expect(screen.getByRole("status").getAttribute("aria-label")).toBe("Ready");
  });

  it("keeps inline loading logo in index.html under the 3 KB budget", () => {
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const match = html.match(/<!-- LOGO-START -->([\s\S]*?)<!-- LOGO-END -->/);
    expect(match).not.toBeNull();
    const bytes = Buffer.byteLength((match?.[1] ?? "").trim(), "utf8");
    expect(bytes).toBeLessThanOrEqual(3072);
    expect(html).toContain("prefers-reduced-motion:reduce");
  });

  it("passes axe accessibility checks on core Duskloom primitives with zero serious/critical issues", async () => {
    const { container } = render(
      <main>
        <h1>Component Catalogue</h1>
        <Loader module="app" reducedMotion />
        <InfoButton infoId="module.atelier" corner />
        <Swatch colors={["#120d1d", "#f07b42", "#f6c453"]} selected="#f6c453" />
        <ConsentBanner visible onAccept={() => {}} onDecline={() => {}} onNavigate={() => {}} />
      </main>
    );

    const results = await axe.run(container, {
      rules: {
        // happy-dom does not compute CSS background colors for contrast calculation;
        // real color-contrast is verified in Playwright Chromium E2E across all 3 themes.
        "color-contrast": { enabled: false }
      }
    });
    const serious = results.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical"
    );
    expect(serious).toEqual([]);
  });
});

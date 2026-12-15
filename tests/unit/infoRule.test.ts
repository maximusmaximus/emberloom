import { describe, expect, it } from "vitest";
import {
  getInfoEntry,
  REQUIRED_MODULES,
  validateInfoRegistry,
  wordCount
} from "../../src/lib/infoLint";

describe("The 'i' info rule linter (100% coverage)", () => {
  it("passes on the production info.json registry and all required module corners", () => {
    const errors = validateInfoRegistry(undefined, [
      { id: "menu.pair", label: "Pair phone", needsExplanationWords: 6 },
      { id: "atelier.palette", label: "Palette size", needsExplanationWords: 5 },
      { id: "skyline.tilt", label: "Tilt steering", needsExplanationWords: 5 },
      { id: "vault.sync", label: "Sync", needsExplanationWords: 5 },
      { id: "simple.ok", label: "Undo" }
    ]);
    expect(errors).toEqual([]);
    for (const mod of REQUIRED_MODULES) {
      expect(getInfoEntry(mod)?.info.length).toBeGreaterThan(20);
    }
    expect(wordCount("Pair a phone")).toBe(3);
  });

  it("fails when a control exceeds 3 words without a registry entry, or a module lacks a corner 'i', or an entry is empty", () => {
    const brokenRegistry = {
      "module.atelier": { label: "Atelier", info: "Short" },
      "bad.empty": { label: "", info: "" },
      "bad.long": { label: "Pair a phone as controller", info: "Long visible label" }
    };

    const errors = validateInfoRegistry(brokenRegistry, [
      { id: "missing.long", label: "Pair a phone as controller now" }
    ]);

    expect(
      errors.some((e) => e.includes("Missing corner info entry for module: module.puppet"))
    ).toBe(true);
    expect(errors.some((e) => e.includes("Empty or too-short info text"))).toBe(true);
    expect(errors.some((e) => e.includes("has empty label"))).toBe(true);
    expect(errors.some((e) => e.includes("has empty info"))).toBe(true);
    expect(errors.some((e) => e.includes("visible label exceeds 3 words"))).toBe(true);
    expect(errors.some((e) => e.includes('Control "missing.long"'))).toBe(true);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import {
  ALLOWED_COOKIE_NAMES,
  clearAllClientCookies,
  DEFAULT_PREFERENCES,
  getConsentChoice,
  parseCookieString,
  readPreferencesCookie,
  setConsentChoice,
  validateCookiesAgainstSpec,
  writePreferencesCookie
} from "../../src/lib/cookies";

describe("Privacy and cookie compliance lint (100% coverage)", () => {
  beforeEach(() => {
    clearAllClientCookies();
  });

  it("declares the exact 4 cookies specified in docs/privacy.md", () => {
    expect([...ALLOWED_COOKIE_NAMES].sort()).toEqual([
      "dl_consent",
      "dl_pair",
      "dl_prefs",
      "dl_session"
    ]);
  });

  it("does not write dl_prefs unless consent is accepted, and removes dl_prefs on decline", () => {
    expect(getConsentChoice()).toBe("unknown");
    expect(writePreferencesCookie(DEFAULT_PREFERENCES)).toBe(false);
    expect(readPreferencesCookie()).toEqual({});

    setConsentChoice("accepted");
    expect(getConsentChoice()).toBe("accepted");
    expect(writePreferencesCookie({ ...DEFAULT_PREFERENCES, theme: "light" })).toBe(true);
    expect(readPreferencesCookie().theme).toBe("light");
    expect(validateCookiesAgainstSpec(document.cookie)).toEqual([]);

    setConsentChoice("declined");
    expect(getConsentChoice()).toBe("declined");
    expect(readPreferencesCookie()).toEqual({});
    expect(parseCookieString(document.cookie).dl_prefs).toBeUndefined();
    expect(validateCookiesAgainstSpec(document.cookie)).toEqual([]);
  });

  it("flags unexpected cookies and handles malformed cookie strings safely", () => {
    expect(parseCookieString("")).toEqual({});
    expect(parseCookieString("malformed; dl_consent=accepted")).toEqual({ dl_consent: "accepted" });
    expect(readPreferencesCookie("dl_consent=accepted; dl_prefs=not-json")).toEqual({});
    expect(validateCookiesAgainstSpec("dl_consent=accepted; _ga=123")).toEqual(["_ga"]);
  });
});

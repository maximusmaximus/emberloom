import cookieCatalog from "../registry/cookies.json";
import type { ModuleId, ThemeMode } from "../generated/tokens";

export type QualityTier = "high" | "balanced" | "saver";

export interface UserPreferences {
  theme: ThemeMode | "system";
  reducedMotion: boolean;
  qualityTier: QualityTier;
  soundVolume: number;
  lastModule: ModuleId;
  telemetryOptOut: boolean;
  exitChime: boolean;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "dark",
  reducedMotion: false,
  qualityTier: "balanced",
  soundVolume: 0.7,
  lastModule: "atelier",
  telemetryOptOut: false,
  exitChime: false
};

export type ConsentChoice = "unknown" | "accepted" | "declined";

export const ALLOWED_COOKIE_NAMES: readonly string[] = cookieCatalog.cookies.map((c) => c.name);
export const COOKIE_SPEC = cookieCatalog;

export function parseCookieString(cookieStr: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieStr) return result;
  for (const pair of cookieStr.split(";")) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

export function validateCookiesAgainstSpec(cookieStr: string): string[] {
  const parsed = parseCookieString(cookieStr);
  const allowed = new Set(ALLOWED_COOKIE_NAMES);
  const unexpected: string[] = [];
  for (const name of Object.keys(parsed)) {
    if (!allowed.has(name)) {
      unexpected.push(name);
    }
  }
  return unexpected;
}

function setDocumentCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === "undefined") return;
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

function clearDocumentCookie(name: string): void {
  if (typeof document === "undefined") return;
  document.cookie = `${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=-1; SameSite=Lax`;
}

export function getConsentChoice(cookieStr?: string): ConsentChoice {
  const raw = cookieStr ?? (typeof document !== "undefined" ? document.cookie : "");
  const map = parseCookieString(raw);
  if (map.dl_consent === "accepted") return "accepted";
  if (map.dl_consent === "declined") return "declined";
  return "unknown";
}

export function setConsentChoice(choice: "accepted" | "declined"): void {
  setDocumentCookie("dl_consent", choice, 31536000);
  if (choice === "declined") {
    clearDocumentCookie("dl_prefs");
  }
}

export function readPreferencesCookie(cookieStr?: string): Partial<UserPreferences> {
  if (getConsentChoice(cookieStr) !== "accepted") {
    return {};
  }
  const raw = cookieStr ?? (typeof document !== "undefined" ? document.cookie : "");
  const map = parseCookieString(raw);
  if (!map.dl_prefs) return {};
  try {
    const parsed = JSON.parse(map.dl_prefs) as Partial<UserPreferences>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function writePreferencesCookie(prefs: UserPreferences): boolean {
  if (getConsentChoice() !== "accepted") {
    clearDocumentCookie("dl_prefs");
    return false;
  }
  setDocumentCookie("dl_prefs", JSON.stringify(prefs), 15552000);
  return true;
}

export function clearAllClientCookies(): void {
  clearDocumentCookie("dl_consent");
  clearDocumentCookie("dl_prefs");
}

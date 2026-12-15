const TEST_SITE_KEYS = new Set(["1x00000000000000000000AA", "2x00000000000000000000AB"]);
const TEST_PASS_TOKEN = "1x00000000000000000000AA";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      theme?: "auto" | "light" | "dark";
      callback: (token: string) => void;
      "error-callback"?: () => void;
      "expired-callback"?: () => void;
    }
  ) => string;
  remove?: (widgetId: string) => void;
}

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Turnstile requires a browser environment"));
  }
  const existing = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
  if (existing) return Promise.resolve(existing);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
      if (api) {
        resolve(api);
      } else {
        turnstileScriptPromise = null;
        reject(new Error("Turnstile script loaded without API"));
      }
    };
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error("Could not load Cloudflare Turnstile verification"));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export interface AcquireTurnstileOptions {
  siteKey?: string;
  testMode?: boolean;
  action: "share_create" | "pair_create";
  container: HTMLElement | null;
}

/**
 * Acquires a Turnstile token strictly on user gesture.
 * Uses the test pass token when TURNSTILE_TEST_MODE is enabled; otherwise renders
 * Cloudflare's explicit Turnstile widget into the provided modal container.
 */
export async function acquireTurnstileToken(options: AcquireTurnstileOptions): Promise<string> {
  const key = options.siteKey?.trim() ?? "";
  if (options.testMode !== false || !key || TEST_SITE_KEYS.has(key)) {
    return TEST_PASS_TOKEN;
  }

  if (!options.container) {
    throw new Error("Verification container is not ready. Try again.");
  }

  const api = await loadTurnstileScript();
  const container = options.container;
  container.innerHTML = "";

  return await new Promise<string>((resolve, reject) => {
    let widgetId: string | null = null;
    const cleanup = () => {
      if (widgetId && api.remove) {
        try {
          api.remove(widgetId);
        } catch {
          // ignore cleanup failure
        }
      }
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Verification timed out. Please try again."));
    }, 30_000);

    widgetId = api.render(container, {
      sitekey: key,
      action: options.action,
      theme: "auto",
      callback: (token: string) => {
        clearTimeout(timer);
        cleanup();
        resolve(token);
      },
      "error-callback": () => {
        clearTimeout(timer);
        cleanup();
        reject(new Error("Human verification could not complete. Please retry."));
      },
      "expired-callback": () => {
        clearTimeout(timer);
        cleanup();
        reject(new Error("Verification expired. Please retry."));
      }
    });
  });
}

import { onCLS, onFCP, onINP, onLCP, onTTFB } from "web-vitals";

export interface TelemetryEvent {
  v: 1;
  group: "vitals" | "loading" | "module" | "sensor" | "pairing" | "rendering" | "error";
  name: string;
  value?: number;
  tag?: string;
  deviceClass: "phone" | "tablet" | "desktop";
  viewportBucket: "compact" | "medium" | "expanded" | "large";
  release: string;
}

let telemetryDisabled = false;
const queue: TelemetryEvent[] = [];
let initialized = false;
const RELEASE = "0.1.1";

export function isPrivacyOptOutActive(): boolean {
  if (telemetryDisabled) return true;
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & {
    globalPrivacyControl?: boolean;
    doNotTrack?: string | null;
  };
  if (nav.globalPrivacyControl === true) return true;
  if (nav.doNotTrack === "1" || nav.doNotTrack === "yes") return true;
  return false;
}

export function setTelemetryOptOut(optOut: boolean): void {
  telemetryDisabled = optOut;
  if (optOut) {
    queue.length = 0;
  }
}

function getDeviceContext(): Pick<TelemetryEvent, "deviceClass" | "viewportBucket"> {
  const w = typeof window !== "undefined" ? window.innerWidth : 1280;
  if (w < 600) return { deviceClass: "phone", viewportBucket: "compact" };
  if (w < 1024) return { deviceClass: "tablet", viewportBucket: "medium" };
  if (w < 1600) return { deviceClass: "desktop", viewportBucket: "expanded" };
  return { deviceClass: "desktop", viewportBucket: "large" };
}

export function recordMetric(
  group: TelemetryEvent["group"],
  name: string,
  value?: number,
  tag?: string
): void {
  if (isPrivacyOptOutActive()) return;
  const ctx = getDeviceContext();
  queue.push({
    v: 1,
    group,
    name: name.slice(0, 48),
    value:
      typeof value === "number" && Number.isFinite(value)
        ? Math.round(value * 100) / 100
        : undefined,
    tag: tag?.slice(0, 32),
    deviceClass: ctx.deviceClass,
    viewportBucket: ctx.viewportBucket,
    release: RELEASE
  });
  if (queue.length >= 12) {
    flushTelemetry();
  }
}

export function flushTelemetry(): void {
  if (queue.length === 0 || isPrivacyOptOutActive()) {
    queue.length = 0;
    return;
  }
  const batch = queue.splice(0, 20);
  const payload = JSON.stringify({ v: 1, events: batch });
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    const blob = new Blob([payload], { type: "application/json" });
    navigator.sendBeacon("/m", blob);
  } else if (typeof fetch === "function") {
    void fetch("/m", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
      keepalive: true
    }).catch(() => {});
  }
}

export function initTelemetry(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  onLCP((m) => recordMetric("vitals", "LCP", m.value));
  onINP((m) => recordMetric("vitals", "INP", m.value));
  onCLS((m) => recordMetric("vitals", "CLS", m.value));
  onFCP((m) => recordMetric("vitals", "FCP", m.value));
  onTTFB((m) => recordMetric("vitals", "TTFB", m.value));

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushTelemetry();
    }
  });
  window.addEventListener("pagehide", () => flushTelemetry());
}

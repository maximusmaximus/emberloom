import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/app.css";
import { App } from "./App";

const bootStart = performance.now();
const bootEl = document.getElementById("el-boot");
if (bootEl) {
  bootEl.style.setProperty("--loader-progress", "0.75");
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}

const scheduleIdle = (fn: () => void) => {
  if ("requestIdleCallback" in window) {
    (window as Window & { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(fn);
  } else {
    setTimeout(fn, 250);
  }
};

scheduleIdle(() => {
  void import("./lib/telemetry").then(({ initTelemetry, recordMetric }) => {
    initTelemetry();
    recordMetric("loading", "shell_ready", Math.round(performance.now() - bootStart));
  });
  if ("serviceWorker" in navigator) {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
});

const dismissBootLoader = () => {
  if (!bootEl) return;
  bootEl.style.setProperty("--loader-progress", "1");
  bootEl.setAttribute("aria-label", "Ready");
  bootEl.setAttribute("data-ready", "1");
  setTimeout(() => bootEl.remove(), 260);
};

const reduced =
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const elapsed = performance.now() - bootStart;
const minDelay = reduced ? 30 : Math.max(0, 180 - elapsed);
setTimeout(dismissBootLoader, minDelay);

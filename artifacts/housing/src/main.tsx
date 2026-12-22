import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerServiceWorker } from "./register-service-worker";
import { setBaseUrl } from "@workspace/api-client-react";
import { getApiBaseUrl, installApiFetchInterceptor } from "@/lib/api-origin";
import { handleStaleChunk, showStaleChunkNotice } from "@/lib/stale-chunk";

// Load the Sentry SDK lazily and only when a DSN is configured, so the
// ~200kB browser-tracing + replay bundle never enters the main entry chunk
// (which loads on every page view).
if (import.meta.env.VITE_SENTRY_DSN) {
  void import("@sentry/react").then((Sentry) => {
    Sentry.init({
      dsn: import.meta.env.VITE_SENTRY_DSN,
      integrations: [
        Sentry.browserTracingIntegration(),
        Sentry.replayIntegration(),
      ],
      tracesSampleRate: 1.0,
      replaysSessionSampleRate: 0.1,
      replaysOnErrorSampleRate: 1.0,
    });
  });
}

setBaseUrl(getApiBaseUrl());
installApiFetchInterceptor();

// Auto-heal stale chunk load errors on new builds/deployments: reload once,
// and if that did not help say so on the page instead of looping.
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const ar = document.documentElement.lang === "ar";
  if (handleStaleChunk() === "already-reloaded") showStaleChunkNotice(ar);
});

import { inject as injectAnalytics } from "@vercel/analytics";
injectAnalytics();

createRoot(document.getElementById("root")!).render(<App />);
registerServiceWorker();

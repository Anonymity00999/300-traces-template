import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { TraceArchive } from "../app/trace-archive";
import { AccessibilityProvider } from "../app/accessibility";
import "../app/globals.css";
const WatchRoom = lazy(() => import("../app/watch-room").then((m) => ({ default: m.WatchRoom })));
const InstructionLibrary = lazy(() =>
  import("../app/instruction-library").then((m) => ({ default: m.InstructionLibrary })),
);
const route = window.location.pathname.split("/")[1];
const Screen =
  route === "instruction-library"
    ? InstructionLibrary
    : route === "watch-room"
      ? WatchRoom
      : TraceArchive;
const root = document.getElementById("root");
if (!root) throw new Error("Archive root missing");
createRoot(root).render(
  <StrictMode>
    <AccessibilityProvider>
      <Suspense fallback={<main aria-busy="true" />}>
        <Screen />
      </Suspense>
    </AccessibilityProvider>
  </StrictMode>,
);

// Registration follows the initial page load. The worker can only pick
// pictures already in the HTTP cache, never start a new download.
if (import.meta.env.PROD && !import.meta.env.VITE_MAINLAND_ONLY &&
    window.location.pathname === "/" && "serviceWorker" in navigator) {
  const install = async () => {
    try {
      await navigator.serviceWorker.register("/reader-sw.js", { updateViaCache: "none" });
      const registration = await navigator.serviceWorker.ready;
      const remember = (image: HTMLImageElement) => {
        if (!image.complete || !image.naturalWidth || !image.currentSrc) return;
        const src = new URL(image.currentSrc);
        if (src.origin === location.origin && !src.search) {
          registration.active?.postMessage({ image: src.pathname });
        }
      };
      const selector = ".ocean-cover img, .period-image-primary img";
      document.querySelectorAll<HTMLImageElement>(selector).forEach(remember);
      document.addEventListener("load", event => {
        if (event.target instanceof HTMLImageElement && event.target.matches(selector)) remember(event.target);
      }, true);
    } catch {
      // Private browsing or storage limits must not prevent online reading.
    }
  };
  if (document.readyState === "complete") void install();
  else window.addEventListener("load", install, { once: true });
}

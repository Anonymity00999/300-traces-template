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

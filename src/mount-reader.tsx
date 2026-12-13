import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { AccessibilityProvider } from "../app/accessibility";

export function mountReader(screen: ReactNode) {
  const root = document.getElementById("root");
  if (!root) throw new Error("Archive root missing");
  createRoot(root).render(
    <StrictMode>
      <AccessibilityProvider>{screen}</AccessibilityProvider>
    </StrictMode>,
  );
}

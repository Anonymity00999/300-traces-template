import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AccessibilityProvider } from "../app/accessibility";
import { ContributionReview } from "../app/contribution-review";
import "../app/review-base.css";
const root = document.getElementById("root");
if (!root) throw new Error("Review root missing");
createRoot(root).render(
  <StrictMode>
    <AccessibilityProvider>
      <ContributionReview />
    </AccessibilityProvider>
  </StrictMode>,
);

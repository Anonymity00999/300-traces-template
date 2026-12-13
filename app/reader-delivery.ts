type Hints = { saveData?: boolean; effectiveType?: string; rtt?: number };

// Use the visitor's current route to this page. These hints stay in this tab.
// A high-latency connection can occur in any country and with either language.
export function constrainedLink(hints?: Hints, firstByteMs = 0) {
  return hints?.saveData === true ||
    ["slow-2g", "2g"].includes(hints?.effectiveType ?? "") ||
    (hints?.rtt ?? 0) >= 400 ||
    firstByteMs >= 1500;
}

export function shouldWaitForPhoto() {
  if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") return false;
  const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  const { connection } = navigator as Navigator & { connection?: Hints };
  return constrainedLink(connection, nav ? nav.responseStart - nav.startTime : 0);
}

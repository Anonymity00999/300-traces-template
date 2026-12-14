// Browser capabilities can vary between the system browser and an app's
// embedded web view on the same phone. Never select behaviour by user agent.
export function mediaQuery(query: string) {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(query)
    : null;
}

export function listenMedia(query: MediaQueryList | null, change: () => void) {
  if (query && typeof query.addEventListener === "function" && typeof query.removeEventListener === "function") {
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }
  if (query && typeof query.addListener === "function" && typeof query.removeListener === "function") {
    query.addListener(change);
    return () => query.removeListener(change);
  }
  return () => {};
}

// On older web views, sample bounds only after layout/scroll events. The
// initial sample is asynchronous, just like IntersectionObserver's callback.
export function observeVisibility(element: Element, change: (visible: boolean) => void, margin = 0) {
  if (typeof IntersectionObserver === "function") {
    const observer = new IntersectionObserver(entries => {
      change(entries[entries.length - 1].isIntersecting);
    }, { rootMargin: margin + "px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }
  let frame = 0;
  let previous: boolean | undefined;
  function measure() {
    frame = 0;
    const rect = element.getBoundingClientRect();
    const visible = rect.bottom > -margin && rect.top < window.innerHeight + margin &&
      rect.right > 0 && rect.left < window.innerWidth;
    if (previous === visible) return;
    previous = visible;
    change(visible);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(measure);
  }
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", schedule, { passive: true });
  document.addEventListener("visibilitychange", schedule);
  schedule();
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", schedule);
    window.removeEventListener("scroll", schedule);
    document.removeEventListener("visibilitychange", schedule);
  };
}

export function observeSize(element: Element, resize: () => void) {
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }
  window.addEventListener("resize", resize);
  return () => window.removeEventListener("resize", resize);
}

// Some engines reject "instant" before attempting the scroll.
export function scrollImmediately(scroll: (behavior: ScrollBehavior) => void) {
  try {
    scroll("instant");
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    scroll("auto");
  }
}

export function scrollToBlock(target: Element | null, block: ScrollLogicalPosition) {
  if (target) scrollImmediately(behavior => target.scrollIntoView({ block, behavior }));
}

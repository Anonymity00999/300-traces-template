// A visible visit or a return can revalidate the public snapshot. An idle tab
// never schedules more requests. Only a real offline -> online transition
// bypasses the time gate, including when the tab was hidden on reconnection.
export function observePublicRefresh(load: () => Promise<void>, cooldown: number) {
  let last = -Infinity;
  let pending = false;
  let stopped = false;
  let reconnect = !navigator.onLine;
  const refresh = () => {
    if (stopped || pending || document.hidden || !navigator.onLine) return;
    if (!reconnect && Date.now() - last < cooldown) return;
    pending = true;
    last = Date.now();
    reconnect = false;
    void load()
      .catch(() => undefined)
      .finally(() => {
        pending = false;
        if (reconnect) refresh();
      });
  };
  const offline = () => { reconnect = true; };
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("pageshow", refresh);
  window.addEventListener("online", refresh);
  window.addEventListener("offline", offline);
  refresh();
  return () => {
    stopped = true;
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("pageshow", refresh);
    window.removeEventListener("online", refresh);
    window.removeEventListener("offline", offline);
  };
}

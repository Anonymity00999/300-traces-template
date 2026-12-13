export const CHANNEL = "300-traces-contributions-updated";
export function notifyContributionsUpdated() {
  try {
    localStorage.setItem(CHANNEL, String(Date.now()));
  } catch {
    /* Preview URL also requests the verified publication. */
  }
}

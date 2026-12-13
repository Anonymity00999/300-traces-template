import type { MouseEvent } from "react";
// Keep the item's identity even when two cards share a URL or their styles change.
export function openingLink(open: () => void) {
  return {
    onClick: open,
    onAuxClick: (e: MouseEvent<HTMLAnchorElement>) => {
      if (e.button === 1) open();
    },
  };
}

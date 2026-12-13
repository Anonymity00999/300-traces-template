import { useEffect, useRef } from "react";

const EVENT = "archive:playback-start";

/** A page has one audible programme at a time; no storage or visitor data. */
export function claimPlayback(owner: string) {
  document.dispatchEvent(new CustomEvent(EVENT, { detail: owner }));
}

export function useExclusivePlayback(owner: string, pause: () => void) {
  const callback = useRef(pause);
  callback.current = pause;
  useEffect(() => {
    const receive = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string" && event.detail !== owner) callback.current();
    };
    document.addEventListener(EVENT, receive);
    return () => document.removeEventListener(EVENT, receive);
  }, [owner]);
}

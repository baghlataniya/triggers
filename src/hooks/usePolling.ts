import { useEffect, useRef } from 'react';

export function usePolling(
  callback: () => Promise<void>,
  intervalMs: number,
  enabled = true
): void {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) return;

    let active = true;
    let inFlight = false;
    let errorLogged = false;
    const intervalId = window.setInterval(async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        await callbackRef.current();
        errorLogged = false;
      } catch (error) {
        if (!errorLogged) {
          console.error('[TriggerX Polling] Poll callback failed; it will retry on the next interval.', error);
          errorLogged = true;
        }
      } finally {
        inFlight = false;
      }
    }, intervalMs);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [enabled, intervalMs]);
}

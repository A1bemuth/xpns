import { useCallback, useEffect, useRef, useState } from "react";

/** One operation at a time; no state updates or navigation after unmount. */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = useCallback(
    async <T>(
      operation: () => Promise<T>,
      success: (result: T) => void,
      failure: (error: unknown) => void,
    ) => {
      if (pending.current) return;
      pending.current = true;
      setBusy(true);
      try {
        const result = await operation();
        if (mounted.current) success(result);
      } catch (error) {
        if (mounted.current && !(error instanceof Error && error.name === "StaleSessionError")) failure(error);
      } finally {
        pending.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [],
  );
  return { busy, run };
}

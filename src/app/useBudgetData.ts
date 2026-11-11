import { useCallback, useEffect, useRef, useState } from "react";
import type { Snapshot } from "../model";
import type { BudgetRuntime } from "./runtime";

export function useBudgetData(
  runtime: BudgetRuntime,
  notify: (message: string) => void,
) {
  const [snapshot, setSnapshot] = useState(runtime.snapshot);
  const revision = useRef(0);
  const generation = runtime.lifecycle?.getState().generation;
  const accept = useCallback((next: Snapshot) => {
    if (runtime.lifecycle && runtime.lifecycle.getState().generation !== generation) return;
    // A read started before a successful write must not roll that write back.
    revision.current += 1;
    setSnapshot(next);
  }, [runtime, generation]);
  useEffect(() => {
    let active = true;
    const unsubscribe = runtime.repository.subscribe(() => {
      const currentRequest = ++revision.current;
      void runtime.repository.read().then(
        (next) => {
          if (active && revision.current === currentRequest) setSnapshot(next);
        },
        () => {
          if (active && revision.current === currentRequest)
            notify("Не удалось обновить данные бюджета.");
        },
      );
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [runtime, notify]);
  return { snapshot, setSnapshot: accept };
}

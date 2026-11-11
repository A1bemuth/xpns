import { useCallback, useEffect, useRef, useState } from "react";
import type { Snapshot } from "../model";
import type { BudgetRuntime } from "./runtime";

export function useBudgetData(
  runtime: BudgetRuntime,
  notify: (message: string) => void,
) {
  const [snapshot, setSnapshot] = useState(runtime.snapshot);
  const revision = useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const refreshAction = useRef<() => Promise<void>>(() => Promise.resolve());
  const refresh = useCallback(() => refreshAction.current(), []);
  const generation = runtime.lifecycle?.getState().generation;
  const accept = useCallback((next: Snapshot) => {
    if (runtime.lifecycle && runtime.lifecycle.getState().generation !== generation) return;
    // A read started before a successful write must not roll that write back.
    revision.current += 1;
    setSnapshot(next);
  }, [runtime, generation]);
  useEffect(() => {
    let active = true;
    const repository = runtime.repository;
    let pending: Promise<void> | undefined;
    const current = () => active && (!runtime.lifecycle || runtime.lifecycle.getState().generation === generation);
    const read = () => {
      if (!current()) return Promise.resolve();
      if (runtime.mode === "server") {
        if (!snapshot.session || (runtime.lifecycle && runtime.lifecycle.getState().status !== "ready")) return Promise.resolve();
        if (pending) return pending;
        setRefreshing(true);
      }
      const currentRequest = ++revision.current;
      const operation = repository.read().then(
        (next) => {
          if (current() && revision.current === currentRequest) setSnapshot(next);
        },
        () => {
          if (current() && revision.current === currentRequest)
            notify("Не удалось обновить данные бюджета");
        },
      ).finally(() => {
        if (pending === operation) pending = undefined;
        if (current()) setRefreshing(false);
      });
      pending = operation;
      return operation;
    };
    refreshAction.current = read;
    const unsubscribe = repository.subscribe(() => { void read(); });
    const visible = () => {
      if (document.visibilityState === "visible") void read();
    };
    if (runtime.mode === "server" && snapshot.session)
      document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", visible);
    };
  }, [runtime, notify, generation, snapshot.session]);
  return { snapshot, setSnapshot: accept, refresh, refreshing };
}

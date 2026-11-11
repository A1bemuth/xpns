import { useEffect, useRef, useState } from "react";
import { HttpError } from "../../api/httpClient";
import type { Navigate } from "../../app/types";
import { useAsyncAction } from "../../app/useAsyncAction";
import {
  appendDigit,
  blankDraft,
  today,
  validateDraft,
  type Draft,
  type Expense,
} from "../../model";
import {
  ConflictError,
  type BudgetRepository,
  type SaveResult,
} from "../../repository";

import { steps, saveMessage } from "./constants";
type Options = {
  repository: BudgetRepository;
  route: string;
  selected?: Expense;
  modalOpen: boolean;
  navigate: Navigate;
  confirmDiscard: () => void;
  onSaved: (result: SaveResult) => void;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
  initialDraft?: Draft;
  initialOriginal?: Expense;
  initialConflict?: ConflictError;
  initialError?: string;
};
export function useExpenseEditor({
  repository,
  route,
  selected,
  modalOpen,
  navigate,
  confirmDiscard,
  onSaved,
  refresh,
  notify,
  initialDraft,
  initialOriginal,
  initialConflict,
  initialError = "",
}: Options) {
  const editing = route.startsWith("/edit/");
  const [original, setOriginal] = useState(
    initialOriginal ?? (editing ? selected : undefined),
  );
  const [draft, setDraft] = useState<Draft>(
    () =>
      initialDraft ??
      (original
        ? { ...original, amount: String(original.amount) }
        : blankDraft()),
  );
  const [error, setError] = useState(initialError);
  const [conflict, setConflict] = useState<ConflictError | null>(
    initialConflict ?? null,
  );
  const operation = useRef<{
    operationId: string;
    draft: Draft;
    state: "sending" | "retry" | "conflict";
  } | null>(null);
  const sending = useRef(false);
  const createInsteadOfEdit = useRef(false);
  const [awaitingRetry, setAwaitingRetry] = useState(false);
  const scope = route.startsWith("/add/") ? "/add" : route;
  const currentScope = useRef(scope);
  const generation = useRef(0);
  if (currentScope.current !== scope) {
    currentScope.current = scope;
    generation.current++;
  }
  const locked = () => sending.current || operation.current !== null;
  const { busy, run } = useAsyncAction();
  const addStep = route.startsWith("/add/")
    ? steps.indexOf(route.split("/")[2])
    : -1;
  useEffect(() => {
    if (!locked() && editing && selected && original?.id !== selected.id) {
      setOriginal(selected);
      setDraft({ ...selected, amount: String(selected.amount) });
      setConflict(null);
    }
  }, [editing, original?.id, selected]);
  useEffect(() => {
    if (addStep !== 0 || modalOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (
        locked() ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.target instanceof HTMLInputElement
      )
        return;
      if (/^\d$/.test(event.key) || event.key === "Backspace") {
        event.preventDefault();
        setDraft((d) => ({
          ...d,
          amount: appendDigit(
            d.amount,
            event.key === "Backspace" ? "backspace" : event.key,
          ),
        }));
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [addStep, modalOpen]);
  const reset = () => {
    operation.current = null;
    createInsteadOfEdit.current = false;
    setAwaitingRetry(false);
    generation.current++;
    setDraft(blankDraft());
    setOriginal(undefined);
    setConflict(null);
    setError("");
  };
  const save = (asNew = false) => {
    if (sending.current || operation.current?.state === "conflict") return;
    const submitted = operation.current?.draft ?? draft;
    const validation = validateDraft(submitted);
    if (validation) {
      setError(validation);
      return;
    }
    const creating =
      !!operation.current || createInsteadOfEdit.current || asNew || !editing;
    if (!creating && !original) {
      setConflict(new ConflictError());
      return;
    }
    const attempt = generation.current;
    setError("");
    void run(
      async () => {
        sending.current = true;
        try {
          if (creating) {
            createInsteadOfEdit.current = true;
            operation.current ??= {
              operationId: crypto.randomUUID(),
              draft: Object.freeze({ ...submitted }),
              state: "sending",
            };
            operation.current.state = "sending";
            setConflict(null);
          }
          return await repository.save(
            operation.current?.draft ?? { ...submitted },
            creating ? undefined : original,
            operation.current
              ? { operationId: operation.current.operationId }
              : undefined,
          );
        } finally {
          sending.current = false;
        }
      },
      (result) => {
        // A browser route change may end this scenario while the request is pending.
        operation.current = null;
        createInsteadOfEdit.current = false;
        setAwaitingRetry(false);
        if (attempt !== generation.current) return;
        onSaved(result);
        reset();
        navigate("/history");
        notify(creating ? "Расход добавлен" : "Изменения сохранены");
      },
      (error) => {
        if (operation.current) {
          const rejected =
            error instanceof HttpError &&
            [400, 401, 403, 404, 429].includes(error.status ?? 0);
          if (rejected) {
            operation.current = null;
            setAwaitingRetry(false);
            setError(saveMessage);
          } else {
            const conflict = error instanceof HttpError && error.status === 409;
            operation.current.state = conflict ? "conflict" : "retry";
            setAwaitingRetry(true);
            setError(
              conflict
                ? "Конфликт операции сохранения. Откажитесь от черновика, чтобы продолжить."
                : "Не удалось подтвердить сохранение. Ваши поля сохранены. Повторите отправку, чтобы проверить результат без создания дубля",
            );
          }
        } else if (error instanceof ConflictError) {
          setConflict(error);
          // Reconcile the history after a confirmed deletion, keeping the draft intact.
          if (!error.latest) void refresh();
        } else setError(saveMessage);
      },
    );
  };
  const canReplace = () => {
    if (sending.current) return false;
    if (operation.current) {
      confirmDiscard();
      return false;
    }
    return true;
  };
  return {
    draft,
    original,
    conflict,
    error,
    busy,
    fieldsLocked: busy || awaitingRetry,
    awaitingRetry,
    operationConflict: operation.current?.state === "conflict",
    isSending: () => sending.current,
    addStep,
    save,
    clearError: () => {
      if (!operation.current) setError("");
    },
    patchDraft: (patch: Partial<Draft>) => {
      if (locked()) return;
      setDraft((d) => ({ ...d, ...patch }));
      setError("");
    },
    startAdd: () => {
      if (!canReplace()) return;
      reset();
      navigate("/add/amount");
    },
    startEdit: () => {
      if (!canReplace()) return;
      if (!selected) return;
      reset();
      setOriginal(selected);
      setDraft({ ...selected, amount: String(selected.amount) });
      setConflict(null);
      navigate(`/edit/${selected.id}`);
    },
    closeDraft: () => {
      if (sending.current) return;
      const dirty =
        !!draft.amount ||
        !!draft.description ||
        draft.category !== "other" ||
        draft.date !== today();
      if (dirty || operation.current) confirmDiscard();
      else navigate("/history");
    },
    discard: () => {
      if (sending.current) return;
      const path = editing && original ? `/expense/${original.id}` : "/history";
      reset();
      navigate(path);
    },
    reloadConflict: () => {
      if (locked()) return;
      if (conflict?.latest) {
        setOriginal(conflict.latest);
        setDraft({
          ...conflict.latest,
          amount: String(conflict.latest.amount),
        });
        setError("");
      } else navigate("/history");
      setConflict(null);
    },
  };
}

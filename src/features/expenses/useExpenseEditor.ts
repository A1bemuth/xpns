import { useEffect, useState } from "react";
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
  const { busy, run } = useAsyncAction();
  const addStep = route.startsWith("/add/")
    ? steps.indexOf(route.split("/")[2])
    : -1;
  useEffect(() => {
    if (editing && selected && original?.id !== selected.id) {
      setOriginal(selected);
      setDraft({ ...selected, amount: String(selected.amount) });
      setConflict(null);
    }
  }, [editing, original?.id, selected]);
  useEffect(() => {
    if (addStep !== 0 || modalOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (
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
    setDraft(blankDraft());
    setOriginal(undefined);
    setConflict(null);
    setError("");
  };
  const save = (asNew = false) => {
    const validation = validateDraft(draft);
    if (validation) {
      setError(validation);
      return;
    }
    // An edit must never silently become an insertion if its original is missing.
    if (editing && !asNew && !original) {
      setConflict(new ConflictError());
      return;
    }
    setError("");
    void run(
      () => repository.save(draft, asNew || !editing ? undefined : original),
      (result) => {
        onSaved(result);
        reset();
        navigate("/history");
        notify(editing && !asNew ? "Изменения сохранены" : "Расход добавлен");
      },
      (error) => {
        if (error instanceof ConflictError) setConflict(error);
        else setError(saveMessage);
      },
    );
  };
  return {
    draft,
    original,
    conflict,
    error,
    busy,
    addStep,
    save,
    clearError: () => setError(""),
    patchDraft: (patch: Partial<Draft>) => {
      setDraft((d) => ({ ...d, ...patch }));
      setError("");
    },
    startAdd: () => {
      reset();
      navigate("/add/amount");
    },
    startEdit: () => {
      if (!selected) return;
      setOriginal(selected);
      setDraft({ ...selected, amount: String(selected.amount) });
      setConflict(null);
      navigate(`/edit/${selected.id}`);
    },
    closeDraft: () => {
      const dirty =
        !!draft.amount ||
        !!draft.description ||
        draft.category !== "other" ||
        draft.date !== today();
      if (dirty) confirmDiscard();
      else navigate("/history");
    },
    discard: () => {
      const path = editing && original ? `/expense/${original.id}` : "/history";
      reset();
      navigate(path);
    },
    reloadConflict: () => {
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

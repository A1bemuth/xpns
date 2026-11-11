import type { Navigate } from "../../app/types";
import { useAsyncAction } from "../../app/useAsyncAction";
import type { Expense, Snapshot } from "../../model";
import { ConflictError, type BudgetRepository } from "../../repository";

export function useDeleteExpense({
  repository,
  accept,
  navigate,
  closeModal,
  notify,
}: {
  repository: BudgetRepository;
  accept: (snapshot: Snapshot) => void;
  navigate: Navigate;
  closeModal: () => void;
  notify: (message: string) => void;
}) {
  const { busy, run } = useAsyncAction();
  return {
    busy,
    remove: (expense?: Expense) => {
      if (!expense) return;
      void run(
        async () => {
          try {
            return {
              snapshot: await repository.remove(expense),
              conflict: false,
            };
          } catch (error) {
            if (!(error instanceof ConflictError)) throw error;
            return { snapshot: await repository.read(), conflict: !!error.latest };
          }
        },
        (result) => {
          accept(result.snapshot);
          closeModal();
          if (!result.conflict) navigate("/history");
          notify(
            result.conflict
              ? "Расход уже изменился. Проверьте актуальную запись."
              : "Расход удалён",
          );
        },
        () => {
          closeModal();
          notify("Не удалось удалить расход. Попробуйте ещё раз.");
        },
      );
    },
  };
}

import { Button } from "../../components";
import { categoryName, money, type Expense } from "../../model";

type Props = {
  selected?: Expense;
  remove: () => void;
  close: () => void;
  busy: boolean;
};
export function DeleteConfirmation({ selected, remove, close, busy }: Props) {
  return (
    <>
      <p className="sheet-description">
        {selected
          ? `${selected.description || categoryName(selected.category)} · ${money(selected.amount)} ₫.`
          : ""}
        <br />
        Расход исчезнет из истории и итогов. Это действие нельзя отменить.
      </p>
      <Button className="danger-button" onClick={remove} busy={busy}>
        Удалить расход
      </Button>
      <Button subtle onClick={close}>
        Оставить
      </Button>
    </>
  );
}

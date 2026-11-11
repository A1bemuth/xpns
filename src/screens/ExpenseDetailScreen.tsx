import { Pencil, Trash2 } from "lucide-react";
import { BottomActions, Button, CategoryIcon, PageHeader } from "../components";
import { categoryName, formatDate, money, type Expense } from "../model";

type Props = {
  selected: Expense;
  navigate: (path: string) => void;
  startEdit: () => void;
  requestDelete: () => void;
};
export function ExpenseDetailScreen({
  selected,
  navigate,
  startEdit,
  requestDelete,
}: Props) {
  return (
    <div className="screen detail-screen">
      <PageHeader title="Расход" back={() => navigate("/history")} />
      <div className="detail-hero">
        <span className="large-icon">
          <CategoryIcon category={selected.category} size={44} />
        </span>
        <p className="eyebrow">
          {categoryName(selected.category).toUpperCase()}
        </p>
        <h1
          className={String(selected.amount).length > 9 ? "compact-amount" : ""}
        >
          {money(selected.amount)} <span>₫</span>
        </h1>
        <p className="detail-description">
          {selected.description || "Без описания"}
        </p>
      </div>
      <dl className="detail-facts">
        <div>
          <dt>Категория</dt>
          <dd>{categoryName(selected.category)}</dd>
        </div>
        <div>
          <dt>Дата</dt>
          <dd>{formatDate(selected.date, true)}</dd>
        </div>
      </dl>
      <BottomActions>
        <Button onClick={startEdit}>
          <Pencil size={19} />
          Редактировать
        </Button>
        <Button subtle className="danger-text" onClick={requestDelete}>
          <Trash2 size={18} />
          Удалить расход
        </Button>
      </BottomActions>
    </div>
  );
}

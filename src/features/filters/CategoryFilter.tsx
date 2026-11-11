import { Check } from "lucide-react";
import { Button, CategoryIcon } from "../../components";
import { categories, type Filters } from "../../model";

type Props = {
  category: Filters["category"];
  select: (category: Filters["category"]) => void;
};
export function CategoryFilter({ category, select }: Props) {
  return (
    <>
      <div className="option-list">
        <button onClick={() => select("all")}>
          Все категории
          {category === "all" && <Check size={20} />}
        </button>
        {categories.map((c) => (
          <button key={c.id} onClick={() => select(c.id)}>
            <CategoryIcon category={c.id} />
            <span>{c.name}</span>
            {category === c.id && <Check size={20} />}
          </button>
        ))}
      </div>
      <Button subtle onClick={() => select("all")}>
        Сбросить категорию
      </Button>
    </>
  );
}

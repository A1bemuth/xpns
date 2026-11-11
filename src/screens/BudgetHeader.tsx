import { ArrowUpRight, UsersRound } from "lucide-react";
export function BudgetHeader({
  navigate,
  active,
}: {
  navigate: (path: string) => void;
  active: "history" | "summary";
}) {
  return (
    <>
      <header className="budget-header">
        <button
          className="family-heading"
          onClick={() => navigate("/family")}
          aria-label="Открыть меню семьи"
        >
          <span className="family-avatar">
            <UsersRound size={21} strokeWidth={1.5} />
          </span>
          <span>
            Наш бюджет<small>Всё важное — вместе</small>
          </span>
        </button>
        <span className="demo-pill">демо</span>
      </header>
      <nav className="tabs" aria-label="Раздел бюджета">
        <button
          aria-current={active === "history" ? "page" : undefined}
          onClick={() => navigate("/history")}
        >
          История
        </button>
        <button
          aria-current={active === "summary" ? "page" : undefined}
          onClick={() => navigate("/summary")}
        >
          Итоги <ArrowUpRight size={16} aria-hidden="true" />
        </button>
      </nav>
    </>
  );
}

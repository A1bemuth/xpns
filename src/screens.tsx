import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Plus,
  UsersRound,
  SlidersHorizontal,
  Wallet,
  ArrowLeft,
  Check,
  Layers,
} from "lucide-react";
import {
  Button,
  ExpenseRow,
  CategoryIcon,
  PageHeader,
  BottomActions,
} from "./components";
import {
  type Expense,
  type Filters,
  money,
  total,
  categoryTotals,
  periodLabel,
  dayLabel,
  categoryName,
} from "./model";
import { catalogGroups } from "./catalog";
export function Welcome({ navigate }: { navigate: (path: string) => void }) {
  return (
    <div className="screen welcome-screen">
      <header className="brand-header">
        <span className="wordmark">
          вместе<span>.</span>
        </span>
        <span className="eyebrow">СЕМЕЙНЫЙ БЮДЖЕТ</span>
      </header>
      <div className="welcome-main">
        <div className="welcome-art" aria-hidden="true">
          <svg viewBox="0 0 280 200" fill="none">
            <circle
              cx="211"
              cy="48"
              r="20"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M37 175V91L112 28L187 91V175M91 175V115H133V175M150 61L171 43L244 104V175M203 175V118H222M24 175H258"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M67 95H82V111H67zM148 95H163V111H148z"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M111 150C101 142 97 135 102 131C106 128 110 130 111 134C113 130 117 128 121 131C126 135 121 143 111 150Z"
              fill="currentColor"
            />
          </svg>
        </div>
        <p className="eyebrow">ОДНА СЕМЬЯ. ОБЩАЯ ЖИЗНЬ.</p>
        <h1>
          Большие планы.
          <br />
          Простые расходы.
        </h1>
        <p className="intro">
          Замечайте, на что уходят деньги.
          <br />И оставляйте больше для важного.
        </p>
      </div>
      <BottomActions>
        <Button onClick={() => navigate("/created")}>
          Создать семейный бюджет <ArrowRight size={20} />
        </Button>
        <Button secondary onClick={() => navigate("/login")}>
          Войти по коду
        </Button>
        <p className="demo-note">Демо · данные только в этом браузере</p>
        <a className="catalog-link" href="#/catalog">
          Каталог экранов
        </a>
      </BottomActions>
    </div>
  );
}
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
export function HistoryScreen({
  expenses,
  allEmpty,
  filters,
  highlighted,
  loading,
  navigate,
  openPeriod,
  openCategory,
  reset,
  add,
}: {
  expenses: Expense[];
  allEmpty: boolean;
  filters: Filters;
  highlighted: string;
  loading: boolean;
  navigate: (path: string) => void;
  openPeriod: () => void;
  openCategory: () => void;
  reset: () => void;
  add: () => void;
}) {
  const groups = [...new Set(expenses.map((e) => e.date))];
  return (
    <div className="screen history-screen">
      <BudgetHeader navigate={navigate} active="history" />
      <section className="balance">
        <p className="eyebrow">РАСХОДЫ ЗА ПЕРИОД</p>
        <div
          className={`balance-amount ${String(total(expenses)).length > 9 ? "smaller" : ""}`}
        >
          {money(total(expenses))}
          <span>₫</span>
        </div>
        <button className="period-button" onClick={openPeriod}>
          {periodLabel(filters)}
          <ChevronDown size={17} aria-hidden="true" />
        </button>
      </section>
      <div className="history-toolbar">
        <h1>
          Расходы <span>{expenses.length}</span>
        </h1>
        <button
          className={`chip filter-chip ${filters.category !== "all" ? "active" : ""}`}
          onClick={openCategory}
        >
          <SlidersHorizontal size={17} aria-hidden="true" />
          {filters.category === "all"
            ? "Все категории"
            : categoryName(filters.category)}
        </button>
      </div>
      {loading ? (
        <div
          className="loading-list"
          role="status"
          aria-label="Загрузка расходов"
        >
          <span className="caption">Загружаем расходы…</span>
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton" />
          ))}
        </div>
      ) : expenses.length ? (
        <div className="expense-groups">
          {groups.map((date) => (
            <section className="day-group" key={date}>
              <div className="day-heading">
                <h2>{dayLabel(date)}</h2>
                <span>
                  {money(total(expenses.filter((e) => e.date === date)))} ₫
                </span>
              </div>
              <div className="expense-list">
                {expenses
                  .filter((e) => e.date === date)
                  .map((e) => (
                    <ExpenseRow
                      key={e.id}
                      expense={e}
                      highlighted={e.id === highlighted}
                      onClick={() => navigate(`/expense/${e.id}`)}
                    />
                  ))}
              </div>
            </section>
          ))}
          <p className="history-footnote">Маленькие записи. Ясная картина.</p>
        </div>
      ) : (
        <div className="empty-state">
          {allEmpty ? (
            <Wallet size={44} strokeWidth={1.3} />
          ) : (
            <SlidersHorizontal size={40} strokeWidth={1.3} />
          )}
          <h2>{allEmpty ? "Начнём с малого" : "Здесь пока тихо"}</h2>
          <p>
            {allEmpty
              ? "Кофе, продукты или поездка домой — добавьте свой первый расход."
              : "За этот период нет расходов с выбранными условиями."}
          </p>
          <Button secondary onClick={allEmpty ? add : reset}>
            {allEmpty ? "Добавить первый расход" : "Сбросить фильтры"}
          </Button>
        </div>
      )}
      <button className="fab" onClick={add} aria-label="Добавить расход">
        <Plus size={29} strokeWidth={1.7} />
      </button>
    </div>
  );
}
export function SummaryScreen({
  expenses,
  filters,
  navigate,
  openPeriod,
  selectCategory,
}: {
  expenses: Expense[];
  filters: Filters;
  navigate: (path: string) => void;
  openPeriod: () => void;
  selectCategory: (id: Filters["category"]) => void;
}) {
  return (
    <div className="screen summary-screen">
      <BudgetHeader navigate={navigate} active="summary" />
      <section className="balance">
        <p className="eyebrow">ОБЩАЯ КАРТИНА</p>
        <h1 className="summary-title">
          На что ушли
          <br />
          ваши деньги<span>.</span>
        </h1>
        <button className="period-button" onClick={openPeriod}>
          {periodLabel(filters)}
          <ChevronDown size={17} />
        </button>
      </section>
      <div className="summary-total">
        <span>Всего потрачено</span>
        <strong>
          {money(total(expenses))} <span className="currency">₫</span>
        </strong>
      </div>
      <div className="summary-list">
        {categoryTotals(expenses).map((c) => (
          <button
            className="summary-row"
            key={c.id}
            onClick={() => selectCategory(c.id)}
          >
            <span className="category-badge">
              <CategoryIcon category={c.id} />
            </span>
            <span className="summary-category">
              <span className="summary-label">
                <span>{c.name}</span>
                <strong>{money(c.amount)} ₫</strong>
              </span>
              <span className="bar-track">
                <span style={{ width: `${c.percent}%` }} />
              </span>
              <span className="summary-percent">
                {new Intl.NumberFormat("ru-RU", {
                  maximumFractionDigits: 1,
                }).format(c.percent)}{" "}
                %
              </span>
            </span>
          </button>
        ))}
      </div>
      <p className="summary-note">
        Нажмите на категорию,
        <br />
        чтобы посмотреть её расходы.
      </p>
    </div>
  );
}
export function Catalogue() {
  return (
    <div className="screen catalogue-screen">
      <PageHeader
        title="Дизайн прототипа"
        back={() => {
          window.location.hash = "/";
        }}
        right={<Layers size={21} />}
      />
      <h1>
        Всё на своих
        <br />
        местах<span className="accent-dot">.</span>
      </h1>
      <p className="intro">
        Экраны и состояния «Вместе».
        <br />
        Каждый пример можно попробовать.
      </p>
      <div className="catalog-info">
        <Check size={20} />
        <p>
          Изолированные примеры.
          <br />
          Ваш бюджет останется прежним.
        </p>
      </div>
      {catalogGroups.map((group) => (
        <section className="catalog-group" key={group.title}>
          <h2>{group.title}</h2>
          {group.items.map(([id, name]) => (
            <a key={id} href={`#/preview/${id}`}>
              {name}
              <ArrowRight size={18} />
            </a>
          ))}
        </section>
      ))}
      <a className="catalog-return" href="#/">
        <ArrowLeft size={18} /> Вернуться в приложение
      </a>
    </div>
  );
}
export function PreviewBar({ name }: { name: string }) {
  return (
    <aside className="preview-bar">
      <a href="#/catalog" aria-label="Вернуться в каталог">
        <ArrowLeft size={16} />
        Каталог
      </a>
      <span>{name}</span>
    </aside>
  );
}

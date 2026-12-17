import {
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  X,
  ShoppingBasket,
  Coffee,
  Bike,
  House,
  Clapperboard,
  Shapes,
  Check,
  CalendarDays,
  ChevronRight,
  LoaderCircle,
  AlertCircle,
} from "lucide-react";
import {
  categories,
  categoryName,
  type CategoryId,
  type Expense,
  money,
  today,
  shiftDate,
  previousThursday,
  formatDate,
} from "./model";
export const categoryIcons = {
  groceries: ShoppingBasket,
  cafe: Coffee,
  transport: Bike,
  rent: House,
  fun: Clapperboard,
  other: Shapes,
};
export function CategoryIcon({
  category,
  size = 24,
}: {
  category: CategoryId;
  size?: number;
}) {
  const Icon = categoryIcons[category];
  return <Icon size={size} strokeWidth={1.5} aria-hidden="true" />;
}
export function Button({
  children,
  secondary,
  subtle,
  busy,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  secondary?: boolean;
  subtle?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      {...props}
      disabled={props.disabled || busy}
      className={`button ${secondary ? "secondary" : ""} ${subtle ? "subtle" : ""} ${className}`}
      aria-busy={busy || undefined}
    >
      {busy ? (
        <LoaderCircle className="spin" size={20} aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
}
export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      {...props}
      className={`icon-button ${props.className ?? ""}`}
      aria-label={label}
    >
      {children}
    </button>
  );
}
export function PageHeader({
  title,
  back,
  right,
}: {
  title?: string;
  back: () => void;
  right?: ReactNode;
}) {
  return (
    <header className="page-header">
      <IconButton label="Назад" onClick={back}>
        <ArrowLeft size={22} />
      </IconButton>
      <span>{title}</span>
      <div className="header-right">{right}</div>
    </header>
  );
}
export function StepHeader({
  step,
  back,
  close,
}: {
  step: number;
  back: () => void;
  close: () => void;
}) {
  return (
    <header className="page-header step-header">
      <IconButton label="Назад" onClick={back}>
        <ArrowLeft size={22} />
      </IconButton>
      <div className="step-progress" role="img" aria-label={`Шаг ${step} из 4`}>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={i <= step ? "filled" : ""} />
        ))}
      </div>
      <IconButton label="Закрыть добавление" onClick={close}>
        <X size={22} />
      </IconButton>
    </header>
  );
}
export function BottomActions({ children }: { children: ReactNode }) {
  return <footer className="bottom-actions">{children}</footer>;
}
export function CategoryGrid({
  value,
  onChange,
}: {
  value: CategoryId;
  onChange: (id: CategoryId) => void;
}) {
  return (
    <div className="category-grid">
      {categories.map((c) => (
        <button
          key={c.id}
          className={`category-card ${value === c.id ? "selected" : ""}`}
          onClick={() => onChange(c.id)}
          aria-pressed={value === c.id}
        >
          <CategoryIcon category={c.id} size={42} />
          <span>{c.name}</span>
          {value === c.id && (
            <Check size={16} className="category-check" aria-hidden="true" />
          )}
        </button>
      ))}
    </div>
  );
}
export function ExpenseRow({
  expense,
  onClick,
  highlighted,
}: {
  expense: Expense;
  onClick: () => void;
  highlighted?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`expense-row ${highlighted ? "highlighted" : ""}`}
    >
      <span className="category-badge">
        <CategoryIcon category={expense.category} />
      </span>
      <span className="expense-text">
        <span className="expense-title">
          {expense.description || categoryName(expense.category)}
        </span>
        <span className="caption">{categoryName(expense.category)}</span>
      </span>
      <span className="expense-amount">
        {money(expense.amount)} <span className="currency">₫</span>
      </span>
    </button>
  );
}
export function Sheet({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const dialog = ref.current!;
    const focused = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      focused?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="sheet-title"
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const focusable = [
          ...e.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
          ),
        ].filter((el) => el.getClientRects().length);
        const first = focusable[0];
        const last = focusable.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        closeRef.current();
      }}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (
          e.target === e.currentTarget &&
          (e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom)
        )
          close();
      }}
    >
      <div className="sheet-handle" />
      <div className="sheet-heading">
        <h2 id="sheet-title">{title}</h2>
        <IconButton label="Закрыть панель" onClick={close}>
          <X size={22} />
        </IconButton>
      </div>
      {children}
    </dialog>
  );
}
export function ErrorNotice({ children }: { children: ReactNode }) {
  return (
    <div className="error-notice" role="alert">
      <AlertCircle size={20} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
export function DatePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (date: string) => void;
}) {
  const options = [
    { label: "Сегодня", date: today() },
    { label: "Вчера", date: shiftDate(today(), -1) },
    { label: "Прошлая неделя", date: previousThursday() },
  ];
  return (
    <div className="date-picker">
      <div className="date-options">
        {options.map((o) => (
          <button
            key={o.label}
            className={`chip ${value === o.date ? "active" : ""}`}
            onClick={() => onChange(o.date)}
            aria-pressed={value === o.date}
          >
            {o.label}
          </button>
        ))}
      </div>
      <label className="field-label" htmlFor="expense-date">
        Или выберите в календаре
      </label>
      <div className="date-input">
        <CalendarDays size={22} aria-hidden="true" />
        <input
          id="expense-date"
          type="date"
          value={value}
          min="1900-01-01"
          max="2100-12-31"
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      <p className="caption date-hint">
        «Прошлая неделя» — четверг, {formatDate(previousThursday())}.
      </p>
    </div>
  );
}
export function MenuRow({
  icon,
  title,
  description,
  onClick,
  danger,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      className={`menu-row ${danger ? "danger-text" : ""}`}
      onClick={onClick}
    >
      {icon}
      <span>
        <span>{title}</span>
        {description && <small>{description}</small>}
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
  );
}
export function NextButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button onClick={onClick} disabled={disabled}>
      Далее <ArrowRight size={20} aria-hidden="true" />
    </Button>
  );
}

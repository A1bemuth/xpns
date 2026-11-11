import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Delete,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UsersRound,
  Pencil,
  Trash2,
  CalendarDays,
  X,
  CircleCheck,
  KeyRound,
  Globe2,
  Coins,
} from "lucide-react";
import {
  appendDigit,
  blankDraft,
  categories,
  categoryName,
  defaultFilters,
  filterExpenses,
  formatDate,
  isValidDate,
  money,
  seedSnapshot,
  today,
  validateDraft,
  type Draft,
  type Expense,
  type Filters,
  type Period,
  TIME_ZONE,
} from "./model";
import { BudgetRepository, ConflictError } from "./repository";
import {
  BottomActions,
  Button,
  CategoryGrid,
  CategoryIcon,
  DatePicker,
  ErrorNotice,
  IconButton,
  MenuRow,
  NextButton,
  PageHeader,
  Sheet,
  StepHeader,
} from "./components";
import {
  Catalogue,
  HistoryScreen,
  PreviewBar,
  SummaryScreen,
  Welcome,
} from "./screens";
import { catalogGroups, previewRoutes } from "./catalog";

type Modal =
  | "period"
  | "category-filter"
  | "category-edit"
  | "date-edit"
  | "discard"
  | "delete"
  | "change-code"
  | "sessions"
  | "logout"
  | null;
const steps = ["amount", "description", "category", "date"];
const saveMessage =
  "Не удалось сохранить расход. Ваши поля сохранены — попробуйте ещё раз.";
function readRoute() {
  return window.location.hash.slice(1) || "/";
}
function useRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const update = () => setRoute(readRoute());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return route;
}
function initialize(preview?: string) {
  let snapshot = seedSnapshot();
  if (preview === "empty") snapshot.expenses = [];
  if (preview) {
    snapshot.session = true;
    if (preview === "conflict")
      snapshot.expenses[0] = {
        ...snapshot.expenses[0],
        version: 2,
        amount: 210000,
      };
    return {
      repo: new BudgetRepository(undefined, snapshot),
      snapshot,
      issue: "",
    };
  }
  try {
    const repo = new BudgetRepository(window.localStorage);
    snapshot = repo.read();
    return { repo, snapshot, issue: "" };
  } catch {
    return {
      repo: new BudgetRepository(undefined, snapshot),
      snapshot,
      issue:
        "Локальное хранилище недоступно или данные повреждены. Открыт временный демо-бюджет; изменения не сохранятся после закрытия. Сохранённые данные не перезаписаны.",
    };
  }
}
export default function App() {
  const route = useRoute();
  if (route === "/catalog")
    return (
      <main className="app-shell">
        <Catalogue />
      </main>
    );
  if (route.startsWith("/preview/")) {
    const preview = route.split("/")[2];
    if (!previewRoutes[preview])
      return (
        <main className="app-shell">
          <Catalogue />
        </main>
      );
    return <BudgetApp key={preview} preview={preview} route={route} />;
  }
  return <BudgetApp route={route} />;
}
function BudgetApp({
  route: externalRoute,
  preview,
}: {
  route: string;
  preview?: string;
}) {
  const [initial] = useState(() => initialize(preview));
  const { repo } = initial;
  const [snapshot, setSnapshot] = useState(initial.snapshot);
  const [localRoute, setLocalRoute] = useState(
    preview ? previewRoutes[preview] : "/",
  );
  const route = preview ? localRoute : externalRoute;
  const navigate = (path: string, replace = false) => {
    setError("");
    setModal(null);
    if (preview) setLocalRoute(path);
    else if (replace) {
      window.history.replaceState(null, "", `#${path}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    } else window.location.hash = path;
  };
  const [filters, setFilters] = useState<Filters>(() =>
    preview === "no-results"
      ? {
          ...defaultFilters(),
          period: "custom",
          from: "2000-01-01",
          to: "2000-01-02",
        }
      : defaultFilters(),
  );
  const [pendingPeriod, setPendingPeriod] = useState<Filters>(filters);
  const originalId = route.startsWith("/edit/")
    ? route.split("/")[2]
    : undefined;
  const [original, setOriginal] = useState<Expense | undefined>(() => {
    const e = initial.snapshot.expenses.find((e) => e.id === originalId);
    return preview === "conflict" && e
      ? { ...e, version: 1, amount: 185000 }
      : e;
  });
  const [draft, setDraft] = useState<Draft>(() =>
    original
      ? { ...original, amount: String(original.amount) }
      : preview && !["amount", "welcome", "history"].includes(preview)
        ? {
            amount: "185000",
            description: "Фрукты с рынка",
            category: "groceries",
            date: today(),
          }
        : blankDraft(),
  );
  const [error, setError] = useState(
    preview === "save-error" ? saveMessage : "",
  );
  const [conflict, setConflict] = useState<ConflictError | null>(() =>
    preview === "conflict"
      ? new ConflictError(initial.snapshot.expenses[0])
      : null,
  );
  const [modal, setModal] = useState<Modal>(
    () =>
      (({
        "period-filter": "period",
        "category-filter": "category-filter",
        discard: "discard",
        delete: "delete",
        "change-code": "change-code",
        sessions: "sessions",
        logout: "logout",
      })[preview ?? ""] as Modal) ?? null,
  );
  const [loginCode, setLoginCode] = useState(
    preview?.startsWith("login-")
      ? preview === "login-error"
        ? "НЕВЕРНЫЙ-КОД"
        : initial.snapshot.code
      : "",
  );
  const [loginError, setLoginError] = useState(
    preview === "login-error"
      ? "Этот код не подошёл. Проверьте его и попробуйте ещё раз."
      : "",
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [toast, setToast] = useState("");
  const [highlighted, setHighlighted] = useState("");
  const justSaved = useRef(false);
  const screenRef = useRef<HTMLElement>(null);
  const notify = (message: string) => setToast(message);
  const patchDraft = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError("");
  };
  const dirty =
    !!draft.amount ||
    !!draft.description ||
    draft.category !== "other" ||
    draft.date !== today();
  const selectedId =
    route.startsWith("/expense/") || route.startsWith("/edit/")
      ? route.split("/")[2]
      : "";
  const selected = snapshot.expenses.find((e) => e.id === selectedId);
  const addStep = route.startsWith("/add/")
    ? steps.indexOf(route.split("/")[2])
    : -1;
  const expenses = filterExpenses(snapshot.expenses, filters);
  const summaryExpenses = filterExpenses(snapshot.expenses, {
    ...filters,
    category: "all",
  });
  useEffect(() => {
    if (preview) return;
    if (route === "/")
      navigate(snapshot.session ? "/history" : "/welcome", true);
    else if (
      !snapshot.session &&
      !["/welcome", "/login", "/created"].includes(route)
    )
      navigate("/welcome", true);
    // Route guarding does not change the current session.
  }, [route, snapshot.session, preview]);
  useEffect(() => {
    window.scrollTo(0, 0);
    screenRef.current?.focus({ preventScroll: true });
    document.title = `${addStep >= 0 ? ["Сумма", "Описание", "Категория", "Дата"][addStep] : route === "/history" ? "Наш бюджет" : route === "/summary" ? "Итоги" : route === "/family" ? "Наша семья" : "Семейный бюджет"} — Вместе`;
  }, [route, addStep]);
  useEffect(() => {
    if (route === "/history" && highlighted && justSaved.current) {
      justSaved.current = false;
      screenRef.current
        ?.querySelector(".highlighted")
        ?.scrollIntoView({ block: "center" });
    }
  }, [route, highlighted]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (preview) return;
    const sync = () => {
      try {
        setSnapshot(repo.read());
      } catch {
        notify("Не удалось обновить локальные данные.");
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [repo, preview]);
  useEffect(() => {
    if (addStep !== 0 || modal) return;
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
  }, [addStep, modal]);
  useEffect(() => {
    if (originalId && original?.id !== originalId && selected) {
      setOriginal(selected);
      setDraft({ ...selected, amount: String(selected.amount) });
      setConflict(null);
    }
  }, [originalId, original?.id, selected]);
  const closeDraft = () => (dirty ? setModal("discard") : navigate("/history"));
  const startAdd = () => {
    setDraft(blankDraft());
    setOriginal(undefined);
    setConflict(null);
    navigate("/add/amount");
  };
  const startEdit = () => {
    if (!selected) return;
    setOriginal(selected);
    setDraft({ ...selected, amount: String(selected.amount) });
    setConflict(null);
    navigate(`/edit/${selected.id}`);
  };
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(snapshot.code);
      notify("Код скопирован");
    } catch {
      notify("Выделите код и скопируйте его вручную.");
    }
  }
  function enterBudget() {
    try {
      setSnapshot(repo.setSession(true));
      navigate("/history");
    } catch {
      setError("Не удалось сохранить вход в браузере. Попробуйте ещё раз.");
    }
  }
  async function login() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setLoginError("");
    await new Promise((resolve) => window.setTimeout(resolve, 650));
    try {
      if (
        loginCode.trim().toUpperCase().replace(/\s/g, "") !== repo.read().code
      )
        setLoginError(
          "Этот код не подошёл. Проверьте его и попробуйте ещё раз.",
        );
      else enterBudget();
    } catch {
      setLoginError(
        "Не удалось прочитать данные браузера. Попробуйте ещё раз.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function save(asNew = false) {
    if (busyRef.current) return;
    const validation = validateDraft(draft);
    if (validation) {
      setError(validation);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError("");
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    try {
      const result = repo.save(
        draft,
        asNew ? undefined : route.startsWith("/edit/") ? original : undefined,
      );
      justSaved.current = true;
      setSnapshot(result.snapshot);
      setHighlighted(result.expense.id);
      const nextFilters = { ...filters, category: "all" as const };
      if (!filterExpenses([result.expense], nextFilters).length) {
        nextFilters.period = "custom";
        nextFilters.from = result.expense.date;
        nextFilters.to = result.expense.date;
      }
      setFilters(nextFilters);
      setDraft(blankDraft());
      setOriginal(undefined);
      setConflict(null);
      navigate("/history");
      notify(
        route.startsWith("/edit/") && !asNew
          ? "Изменения сохранены"
          : "Расход добавлен",
      );
    } catch (e) {
      if (e instanceof ConflictError) setConflict(e);
      else setError(saveMessage);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function openPeriod() {
    setPendingPeriod(filters);
    setModal("period");
  }
  function updateSession(session: boolean) {
    try {
      setSnapshot(repo.setSession(session));
      navigate("/welcome");
    } catch {
      setModal(null);
      notify("Не удалось сохранить изменения. Попробуйте ещё раз.");
    }
  }
  const previewName = catalogGroups
    .flatMap((g) => [...g.items])
    .find(([id]) => id === preview)?.[1];
  let content: ReactNode;
  if (route === "/welcome" || route === "/")
    content = <Welcome navigate={navigate} />;
  else if (route === "/created")
    content = (
      <div className="screen">
        <PageHeader back={() => navigate("/welcome")} />
        <div className="created-main">
          <span className="large-icon">
            <UsersRound size={44} strokeWidth={1.3} />
          </span>
          <p className="eyebrow">НАЧАЛО ЧЕГО-ТО ОБЩЕГО</p>
          <h1>
            Теперь вы
            <br />
            вместе<span className="accent-dot">.</span>
          </h1>
          <p className="intro">
            У вашей семьи есть свой бюджет.
            <br />И код, с которого всё начинается.
          </p>
          <div className="code-card">
            <span className="eyebrow">КОД СЕМЬИ</span>
            <strong className="family-code">{snapshot.code}</strong>
            <Button secondary onClick={copyCode}>
              <Copy size={18} /> Скопировать код
            </Button>
          </div>
          <p className="caption centered">
            Это демонстрационный код.
            <br />
            Он работает только в этом браузере.
          </p>
        </div>
        <BottomActions>
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <Button onClick={enterBudget}>
            Перейти в бюджет <ArrowRight size={20} />
          </Button>
          <p className="demo-note">
            Внутри — вымышленные расходы для знакомства
          </p>
        </BottomActions>
      </div>
    );
  else if (route === "/login")
    content = (
      <div className="screen">
        <PageHeader back={() => navigate("/welcome")} />
        <div className="form-intro">
          <span className="eyebrow">СНОВА ВМЕСТЕ</span>
          <h1>
            Один код.
            <br />
            Общий бюджет.
          </h1>
          <p className="intro">
            Введите код вашей семьи.
            <br />
            Его можно просто вставить.
          </p>
        </div>
        <form
          className="login-form"
          onSubmit={(e) => {
            e.preventDefault();
            void login();
          }}
        >
          <label className="field-label" htmlFor="family-code">
            Код семьи
          </label>
          <input
            id="family-code"
            className="text-input code-input"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="Например, VMESTE-2026"
            value={loginCode}
            onChange={(e) => {
              setLoginCode(e.target.value);
              setLoginError("");
            }}
            maxLength={40}
            aria-invalid={!!loginError}
            aria-describedby={loginError ? "login-error" : "code-help"}
          />
          {loginError && (
            <ErrorNotice>
              <span id="login-error">{loginError}</span>
            </ErrorNotice>
          )}
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <p className="caption" id="code-help">
            Демо-доступ только к этому браузеру.
            <br />
            Код для знакомства:{" "}
            <button
              type="button"
              className="inline-code"
              onClick={() => {
                setLoginCode(snapshot.code);
                setLoginError("");
              }}
            >
              {snapshot.code}
            </button>
          </p>
          <BottomActions>
            <Button
              type="submit"
              disabled={!loginCode.trim()}
              busy={busy || preview === "login-checking"}
            >
              {busy || preview === "login-checking"
                ? "Проверяем код…"
                : "Войти в бюджет"}
              {!busy && preview !== "login-checking" && (
                <ArrowRight size={20} />
              )}
            </Button>
          </BottomActions>
        </form>
      </div>
    );
  else if (route === "/history")
    content = (
      <HistoryScreen
        expenses={expenses}
        filters={filters}
        allEmpty={!snapshot.expenses.length}
        highlighted={highlighted}
        loading={preview === "loading"}
        navigate={navigate}
        openPeriod={openPeriod}
        openCategory={() => setModal("category-filter")}
        reset={() => setFilters(defaultFilters())}
        add={startAdd}
      />
    );
  else if (route === "/summary")
    content = (
      <SummaryScreen
        expenses={summaryExpenses}
        filters={filters}
        navigate={navigate}
        openPeriod={openPeriod}
        selectCategory={(id) => {
          setFilters((f) => ({ ...f, category: id }));
          navigate("/history");
        }}
      />
    );
  else if (addStep >= 0)
    content = (
      <div className={`screen step-screen step-${steps[addStep]}`}>
        <StepHeader
          step={addStep + 1}
          back={() =>
            addStep === 0
              ? closeDraft()
              : navigate(`/add/${steps[addStep - 1]}`)
          }
          close={closeDraft}
        />
        <div className="step-intro">
          <p className="eyebrow">НОВЫЙ РАСХОД · {addStep + 1} ИЗ 4</p>
          <h1>
            {
              [
                "Сколько потратили?",
                "На что потратили?",
                "Куда отнесём?",
                "Когда это было?",
              ][addStep]
            }
          </h1>
          <p className="intro">
            {
              [
                "Большие и маленькие — все расходы важны.",
                "Пара слов, чтобы вспомнить потом.",
                "Так будет проще увидеть общую картину.",
                "Последний штрих — и всё готово.",
              ][addStep]
            }
          </p>
        </div>
        {addStep === 0 && (
          <>
            <div className="amount-display">
              <output
                className={
                  draft.amount.length > 9
                    ? "small"
                    : draft.amount.length > 7
                      ? "medium"
                      : ""
                }
                aria-label="Сумма расхода"
              >
                {money(Number(draft.amount))}
              </output>
              <span>₫</span>
              <p className="caption">Вьетнамские донги · без копеек</p>
            </div>
            <div className="number-pad" aria-label="Цифровая клавиатура">
              {[
                "1",
                "2",
                "3",
                "4",
                "5",
                "6",
                "7",
                "8",
                "9",
                "000",
                "0",
                "backspace",
              ].map((key) => (
                <button
                  key={key}
                  aria-label={
                    key === "backspace" ? "Удалить последнюю цифру" : key
                  }
                  onClick={() =>
                    patchDraft({ amount: appendDigit(draft.amount, key) })
                  }
                >
                  {key === "backspace" ? (
                    <Delete size={26} strokeWidth={1.5} />
                  ) : (
                    key
                  )}
                </button>
              ))}
            </div>
            <BottomActions>
              <NextButton
                onClick={() => navigate("/add/description")}
                disabled={!Number(draft.amount)}
              />
            </BottomActions>
          </>
        )}
        {addStep === 1 && (
          <>
            <div className="description-field">
              <label className="field-label" htmlFor="description">
                Описание <span>необязательно</span>
              </label>
              <textarea
                id="description"
                placeholder="Например, кофе вдвоём"
                maxLength={140}
                rows={4}
                value={draft.description}
                onChange={(e) => patchDraft({ description: e.target.value })}
              />
              <span className="character-count">
                {draft.description.length} / 140
              </span>
            </div>
            <div className="small-recap">
              <span>Вы потратили</span>
              <strong>{money(Number(draft.amount))} ₫</strong>
            </div>
            <BottomActions>
              <NextButton onClick={() => navigate("/add/category")} />
              <Button
                subtle
                onClick={() => {
                  patchDraft({ description: "" });
                  navigate("/add/category");
                }}
              >
                Пропустить
              </Button>
            </BottomActions>
          </>
        )}
        {addStep === 2 && (
          <>
            <CategoryGrid
              value={draft.category}
              onChange={(category) => {
                patchDraft({ category });
                navigate("/add/date");
              }}
            />
            <BottomActions>
              <Button
                subtle
                onClick={() => {
                  patchDraft({ category: "other" });
                  navigate("/add/date");
                }}
              >
                Пропустить — выбрать «Прочее»
              </Button>
            </BottomActions>
          </>
        )}
        {addStep === 3 && (
          <>
            <DatePicker
              value={draft.date}
              onChange={(date) => patchDraft({ date })}
            />
            <div className="expense-preview">
              <span className="category-badge">
                <CategoryIcon category={draft.category} size={28} />
              </span>
              <span>
                <strong>
                  {draft.description || categoryName(draft.category)}
                </strong>
                <small>{categoryName(draft.category)}</small>
              </span>
              <strong>{money(Number(draft.amount))} ₫</strong>
            </div>
            <BottomActions>
              {error && <ErrorNotice>{error}</ErrorNotice>}
              <Button
                onClick={() => void save()}
                busy={busy}
                disabled={!isValidDate(draft.date) || !Number(draft.amount)}
              >
                {busy
                  ? "Сохраняем…"
                  : error
                    ? "Попробовать снова"
                    : "Сохранить расход"}
                {!busy && <Check size={20} />}
              </Button>
              <p className="demo-note">Сохранится в вашем семейном бюджете</p>
            </BottomActions>
          </>
        )}
      </div>
    );
  else if (route.startsWith("/expense/") && selected)
    content = (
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
            className={
              String(selected.amount).length > 9 ? "compact-amount" : ""
            }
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
          <Button
            subtle
            className="danger-text"
            onClick={() => setModal("delete")}
          >
            <Trash2 size={18} />
            Удалить расход
          </Button>
        </BottomActions>
      </div>
    );
  else if (route.startsWith("/edit/") && original)
    content = (
      <div className="screen edit-screen">
        <PageHeader
          title="Редактирование"
          back={() => setModal("discard")}
          right={
            <IconButton
              label="Закрыть редактирование"
              onClick={() => setModal("discard")}
            >
              <X size={22} />
            </IconButton>
          }
        />
        <h1>
          Уточним детали<span className="accent-dot">.</span>
        </h1>
        <div className="edit-fields">
          <label className="field-label" htmlFor="edit-amount">
            Сумма, ₫
          </label>
          <input
            className="text-input edit-amount"
            id="edit-amount"
            inputMode="numeric"
            value={draft.amount ? money(Number(draft.amount)) : ""}
            onChange={(e) => {
              const value = e.target.value.replace(/\s/g, "");
              if (/^\d{0,12}$/.test(value))
                patchDraft({ amount: value.replace(/^0+/, "") });
            }}
          />
          <label className="field-label" htmlFor="edit-description">
            Описание <span>необязательно</span>
          </label>
          <textarea
            id="edit-description"
            rows={2}
            maxLength={140}
            value={draft.description}
            placeholder="Пара слов о расходе"
            onChange={(e) => patchDraft({ description: e.target.value })}
          />
          <button
            className="edit-select"
            onClick={() => setModal("category-edit")}
          >
            <CategoryIcon category={draft.category} />
            <span>
              <small>Категория</small>
              {categoryName(draft.category)}
            </span>
            <ChevronRight size={20} />
          </button>
          <button className="edit-select" onClick={() => setModal("date-edit")}>
            <CalendarDays size={24} />
            <span>
              <small>Дата</small>
              {isValidDate(draft.date)
                ? formatDate(draft.date, true)
                : "Выберите дату"}
            </span>
            <ChevronRight size={20} />
          </button>
        </div>
        {conflict && (
          <div className="conflict-box" role="alert">
            <h2>Расход уже изменился</h2>
            <p>
              {conflict.latest
                ? "В другой вкладке сохранена новая версия. Ваши изменения остаются в форме."
                : "Запись удалена в другой вкладке. Ваши поля сохранены."}
            </p>
            {conflict.latest && (
              <p>
                Сейчас в бюджете:{" "}
                <strong>{money(conflict.latest.amount)} ₫</strong>
              </p>
            )}
            <Button
              secondary
              onClick={() => {
                if (conflict.latest) {
                  setOriginal(conflict.latest);
                  setDraft({
                    ...conflict.latest,
                    amount: String(conflict.latest.amount),
                  });
                  setConflict(null);
                } else {
                  setConflict(null);
                  navigate("/history");
                }
              }}
            >
              {conflict.latest
                ? "Загрузить актуальную версию"
                : "Вернуться в историю"}
            </Button>
            <Button subtle onClick={() => void save(true)} busy={busy}>
              Сохранить мои поля как новый расход
            </Button>
          </div>
        )}
        <BottomActions>
          {error && <ErrorNotice>{error}</ErrorNotice>}
          <Button
            disabled={!!conflict || !!validateDraft(draft)}
            busy={busy}
            onClick={() => void save()}
          >
            {busy ? "Сохраняем…" : "Сохранить изменения"}
            {!busy && <Check size={20} />}
          </Button>
        </BottomActions>
      </div>
    );
  else if (route === "/family")
    content = (
      <div className="screen family-screen">
        <PageHeader back={() => navigate("/history")} />
        <div className="family-intro">
          <span className="large-icon">
            <UsersRound size={40} strokeWidth={1.4} />
          </span>
          <h1>
            Наша семья<span className="accent-dot">.</span>
          </h1>
          <p className="intro">Общий бюджет. Общие маленькие радости.</p>
        </div>
        <div className="code-card family-code-card">
          <div>
            <span className="eyebrow">КОД СЕМЬИ</span>
            <strong className="family-code">{snapshot.code}</strong>
          </div>
          <IconButton label="Скопировать код семьи" onClick={copyCode}>
            <Copy size={21} />
          </IconButton>
        </div>
        <p className="caption">
          Демонстрационный доступ.
          <br />
          Код работает только в этом браузере.
        </p>
        <div className="settings-facts">
          <div>
            <Coins size={20} />
            <span>Валюта</span>
            <strong>VND · ₫</strong>
          </div>
          <div>
            <Globe2 size={20} />
            <span>
              Часовой пояс<small>{TIME_ZONE}</small>
            </span>
            <strong>UTC+7</strong>
          </div>
        </div>
        <div className="menu-list">
          <MenuRow
            icon={<KeyRound size={21} />}
            title="Сменить код семьи"
            onClick={() => setModal("change-code")}
          />
          <MenuRow
            icon={<ShieldCheck size={21} />}
            title="Завершить другие сессии"
            onClick={() => setModal("sessions")}
          />
          <MenuRow
            icon={<LogOut size={21} />}
            title="Выйти из бюджета"
            onClick={() => setModal("logout")}
          />
        </div>
        <p className="family-footer">
          вместе.<span>Чуть больше ясности каждый день.</span>
        </p>
        <a className="catalog-link" href="#/catalog">
          Каталог экранов и состояний
        </a>
      </div>
    );
  else
    content = (
      <div className="screen">
        <PageHeader back={() => navigate("/history")} />
        <div className="empty-state">
          <h1>Запись не найдена</h1>
          <p>Возможно, она уже удалена.</p>
          <Button onClick={() => navigate("/history")}>
            Вернуться в историю
          </Button>
        </div>
      </div>
    );

  return (
    <main
      className={`app-shell ${preview ? "is-preview" : ""}`}
      ref={screenRef}
      tabIndex={-1}
    >
      {preview && <PreviewBar name={previewName ?? "Пример"} />}
      {initial.issue && (
        <div className="storage-warning" role="status">
          {initial.issue}
        </div>
      )}
      {content}
      {toast && (
        <div className="toast" role="status">
          <CircleCheck size={20} />
          {toast}
          <IconButton label="Закрыть уведомление" onClick={() => setToast("")}>
            <X size={16} />
          </IconButton>
        </div>
      )}
      {modal && (
        <Sheet
          title={
            modal === "period"
              ? "За какой период?"
              : modal === "category-filter" || modal === "category-edit"
                ? "Выберите категорию"
                : modal === "date-edit"
                  ? "Дата расхода"
                  : modal === "discard"
                    ? "Оставить на потом?"
                    : modal === "delete"
                      ? "Удалить этот расход?"
                      : modal === "change-code"
                        ? "Сменить код семьи?"
                        : modal === "sessions"
                          ? "Завершить другие сессии?"
                          : "Выйти из бюджета?"
          }
          close={() => setModal(null)}
        >
          {modal === "period" && (
            <>
              <div className="option-list">
                {(
                  [
                    ["month", "Текущий месяц"],
                    ["today", "Сегодня"],
                    ["week", "Эта неделя"],
                    ["previous", "Предыдущий месяц"],
                    ["custom", "Свой диапазон"],
                  ] as [Period, string][]
                ).map(([id, name]) => (
                  <button
                    key={id}
                    onClick={() =>
                      setPendingPeriod((f) => ({ ...f, period: id }))
                    }
                    aria-pressed={pendingPeriod.period === id}
                  >
                    {name}
                    <span
                      className={`radio ${pendingPeriod.period === id ? "checked" : ""}`}
                    >
                      {pendingPeriod.period === id && <Check size={13} />}
                    </span>
                  </button>
                ))}
              </div>
              {pendingPeriod.period === "custom" && (
                <div className="range-fields">
                  <label>
                    С
                    <input
                      type="date"
                      value={pendingPeriod.from}
                      min="1900-01-01"
                      max={pendingPeriod.to || "2100-12-31"}
                      onChange={(e) =>
                        setPendingPeriod((f) => ({
                          ...f,
                          from: e.target.value,
                        }))
                      }
                    />
                  </label>
                  <label>
                    По
                    <input
                      type="date"
                      value={pendingPeriod.to}
                      min={pendingPeriod.from || "1900-01-01"}
                      max="2100-12-31"
                      onChange={(e) =>
                        setPendingPeriod((f) => ({ ...f, to: e.target.value }))
                      }
                    />
                  </label>
                </div>
              )}
              {pendingPeriod.period === "custom" &&
                (!isValidDate(pendingPeriod.from) ||
                  !isValidDate(pendingPeriod.to) ||
                  pendingPeriod.from > pendingPeriod.to) && (
                  <p className="field-error" role="alert">
                    Укажите диапазон: начало должно быть не позже конца.
                  </p>
                )}
              <Button
                disabled={
                  pendingPeriod.period === "custom" &&
                  (!isValidDate(pendingPeriod.from) ||
                    !isValidDate(pendingPeriod.to) ||
                    pendingPeriod.from > pendingPeriod.to)
                }
                onClick={() => {
                  setFilters(pendingPeriod);
                  setModal(null);
                }}
              >
                Показать расходы
              </Button>
              <Button
                subtle
                onClick={() => {
                  setFilters((f) => ({
                    ...defaultFilters(),
                    category: f.category,
                  }));
                  setModal(null);
                }}
              >
                Сбросить период
              </Button>
            </>
          )}
          {modal === "category-filter" && (
            <>
              <div className="option-list">
                <button
                  onClick={() => {
                    setFilters((f) => ({ ...f, category: "all" }));
                    setModal(null);
                  }}
                >
                  Все категории
                  {filters.category === "all" && <Check size={20} />}
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setFilters((f) => ({ ...f, category: c.id }));
                      setModal(null);
                    }}
                  >
                    <CategoryIcon category={c.id} />
                    <span>{c.name}</span>
                    {filters.category === c.id && <Check size={20} />}
                  </button>
                ))}
              </div>
              <Button
                subtle
                onClick={() => {
                  setFilters((f) => ({ ...f, category: "all" }));
                  setModal(null);
                }}
              >
                Сбросить категорию
              </Button>
            </>
          )}
          {modal === "category-edit" && (
            <CategoryGrid
              value={draft.category}
              onChange={(category) => {
                patchDraft({ category });
                setModal(null);
              }}
            />
          )}
          {modal === "date-edit" && (
            <>
              <DatePicker
                value={draft.date}
                onChange={(date) => patchDraft({ date })}
              />
              <Button
                disabled={!isValidDate(draft.date)}
                onClick={() => setModal(null)}
              >
                Готово
              </Button>
            </>
          )}
          {modal === "discard" && (
            <>
              <p className="sheet-description">
                Вы уже заполнили часть полей. Если закрыть форму, эти изменения
                не сохранятся.
              </p>
              <Button onClick={() => setModal(null)}>
                Продолжить заполнение
              </Button>
              <Button
                subtle
                onClick={() => {
                  setDraft(blankDraft());
                  setConflict(null);
                  navigate(
                    route.startsWith("/edit/") && original
                      ? `/expense/${original.id}`
                      : "/history",
                  );
                }}
              >
                Закрыть без сохранения
              </Button>
            </>
          )}
          {modal === "delete" && (
            <>
              <p className="sheet-description">
                {selected
                  ? `${selected.description || categoryName(selected.category)} · ${money(selected.amount)} ₫.`
                  : ""}
                <br />
                Расход исчезнет из истории и итогов. Это действие нельзя
                отменить.
              </p>
              <Button
                className="danger-button"
                onClick={() => {
                  if (!selected) return;
                  try {
                    setSnapshot(repo.remove(selected));
                    navigate("/history");
                    notify("Расход удалён");
                  } catch (e) {
                    setModal(null);
                    if (e instanceof ConflictError) {
                      setSnapshot(repo.read());
                      notify(
                        "Расход уже изменился. Проверьте актуальную запись.",
                      );
                    } else
                      notify("Не удалось удалить расход. Попробуйте ещё раз.");
                  }
                }}
              >
                Удалить расход
              </Button>
              <Button subtle onClick={() => setModal(null)}>
                Оставить
              </Button>
            </>
          )}
          {modal === "change-code" && (
            <>
              <p className="sheet-description">
                Старый код перестанет работать для входа. Уже открытые сессии
                останутся активными.
                <br />
                <br />В демо меняется только код в этом браузере.
              </p>
              <Button
                onClick={() => {
                  try {
                    const code = `VMESTE-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
                    setSnapshot(repo.changeCode(code));
                    setModal(null);
                    notify("Демо-код изменён. Новый код — в меню семьи.");
                  } catch {
                    setModal(null);
                    notify("Не удалось изменить код. Попробуйте ещё раз.");
                  }
                }}
              >
                <RefreshCw size={19} />
                Сменить код
              </Button>
              <Button subtle onClick={() => setModal(null)}>
                Отмена
              </Button>
            </>
          )}
          {modal === "sessions" && (
            <>
              <p className="sheet-description">
                На других устройствах потребуется снова ввести код. Вы
                останетесь в бюджете.
                <br />
                <br />
                Это демонстрация: подключённых устройств и настоящих сессий
                здесь нет.
              </p>
              <Button
                onClick={() => {
                  setModal(null);
                  notify("Демонстрация: другие сессии завершены.");
                }}
              >
                Завершить сессии
              </Button>
              <Button subtle onClick={() => setModal(null)}>
                Отмена
              </Button>
            </>
          )}
          {modal === "logout" && (
            <>
              <p className="sheet-description">
                Расходы останутся в этом браузере. Для возвращения понадобится
                код семьи — {snapshot.code}.
              </p>
              <Button onClick={() => updateSession(false)}>
                Выйти из бюджета
              </Button>
              <Button subtle onClick={() => setModal(null)}>
                Остаться
              </Button>
            </>
          )}
        </Sheet>
      )}
    </main>
  );
}

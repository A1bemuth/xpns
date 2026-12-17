import { CircleCheck, X } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button, ErrorNotice, IconButton, PageHeader } from "../components";
import { useGroupAccess } from "../features/access/useGroupAccess";
import { useDeleteExpense } from "../features/expenses/useDeleteExpense";
import { useExpenseEditor } from "../features/expenses/useExpenseEditor";
import { useBudgetFilters } from "../features/filters/useBudgetFilters";
import { AddExpenseScreen } from "../screens/AddExpenseScreen";
import { CreatedScreen } from "../screens/CreatedScreen";
import { EditExpenseScreen } from "../screens/EditExpenseScreen";
import { ExpenseDetailScreen } from "../screens/ExpenseDetailScreen";
import { GroupScreen } from "../screens/GroupScreen";
import { HistoryScreen } from "../screens/HistoryScreen";
import { ImportExpensesScreen } from "../screens/ImportExpensesScreen";
import { LoginScreen } from "../screens/LoginScreen";
import { PreviewBar } from "../screens/PreviewBar";
import { SummaryScreen } from "../screens/SummaryScreen";
import { Welcome } from "../screens/Welcome";
import { BudgetSheets } from "./BudgetSheets";
import type { BudgetRuntime } from "./runtime";
import type { Modal, SceneState } from "./types";
import { useBudgetData } from "./useBudgetData";
import { navigateHash } from "./useRoute";
import { useScreenFocus } from "./useScreenFocus";
import { useToast } from "./useToast";

const subscribeNothing = () => () => {};
const noState = () => undefined;

export function BudgetApplication(props: Parameters<typeof BudgetScenario>[0]) {
  const lifecycle = props.runtime.lifecycle;
  const state = useSyncExternalStore(lifecycle?.subscribe ?? subscribeNothing, lifecycle?.getState ?? noState);
  useEffect(() => {
    if (state?.destination) navigateHash(state.destination, true);
  }, [state?.generation, state?.destination]);
  if (state?.status === "loading" || state?.status === "error") return (
    <main className="app-shell"><div className="screen empty-state">
      {state.status === "loading" ? <p role="status">Загружаем бюджет…</p> : <>
        <ErrorNotice>Не удалось загрузить бюджет. Попробуйте ещё раз.</ErrorNotice>
        <Button onClick={() => void lifecycle?.retry()}>Попробовать снова</Button>
      </>}
    </div></main>
  );
  const route = state && !props.runtime.snapshot.session
    ? (["/welcome", "/login"].includes(props.route) ? props.route : state.message ? "/login" : "/welcome")
    : props.route;
  return <BudgetScenario key={state?.generation} {...props} route={route} />;
}

/** Composes scenarios and screens. Storage is supplied by the root. */
function BudgetScenario({
  runtime,
  route: externalRoute,
  scene,
  previewName,
}: {
  runtime: BudgetRuntime;
  route: string;
  scene?: SceneState;
  previewName?: string;
}) {
  const generation = runtime.lifecycle?.getState().generation;
  const isCurrent = () => !runtime.lifecycle || runtime.lifecycle.getState().generation === generation;
  const { toast, notify: showToast } = useToast();
  const notify = useCallback((message: string) => {
    if (!runtime.lifecycle || runtime.lifecycle.getState().generation === generation) showToast(message);
  }, [runtime, generation, showToast]);
  const { snapshot, setSnapshot, refresh, refreshing } = useBudgetData(runtime, notify);
  const [localRoute, setLocalRoute] = useState(scene?.route ?? "/");
  const route = scene ? localRoute : externalRoute;
  const [modal, setModal] = useState<Modal>(scene?.modal ?? null);
  const [highlighted, setHighlighted] = useState("");
  const [pendingScreenshot, setPendingScreenshot] = useState<File | null>();
  useEffect(() => {
    // Transfer the file once. Back/forward navigation must not import it again.
    if (route === "/import") setPendingScreenshot(undefined);
  }, [route]);
  const closeModal = () => { if (!access.isBusy()) setModal(null); };
  const navigate = (path: string, replace = false) => {
    if (!isCurrent() || editor.isSending() || access.isBusy()) return;
    editor.clearError();
    access.clearError();
    closeModal();
    if (scene) setLocalRoute(path);
    else navigateHash(path, replace);
  };
  const selectedId =
    route.startsWith("/expense/") || route.startsWith("/edit/")
      ? route.split("/")[2]
      : "";
  const selected = snapshot.expenses.find((e) => e.id === selectedId);
  const filters = useBudgetFilters(snapshot.expenses, scene?.filters);
  const editor = useExpenseEditor({
    repository: runtime.repository,
    refresh,
    route,
    selected,
    modalOpen: !!modal,
    navigate,
    confirmDiscard: () => setModal("discard"),
    notify,
    initialDraft: scene?.draft,
    initialOriginal: scene?.original,
    initialConflict: scene?.conflict,
    initialError: scene?.saveError,
    onSaved: ({ snapshot, expense }) => {
      if (!isCurrent()) return;
      justSaved.current = true;
      setSnapshot(snapshot);
      setHighlighted(expense.id);
      filters.revealExpense(expense);
    },
  });
  const access = useGroupAccess({
    access: runtime.access,
    mode: runtime.mode,
    capabilities: runtime.capabilities,
    code: snapshot.code,
    accept: setSnapshot,
    navigate,
    closeModal,
    notify,
    initialCode: scene?.loginCode,
    initialError: scene?.loginError,
  });
  const deletion = useDeleteExpense({
    repository: runtime.repository,
    accept: setSnapshot,
    navigate,
    closeModal,
    notify,
  });
  const { screenRef, justSaved } = useScreenFocus(
    route,
    editor.addStep,
    highlighted,
  );
  const openPeriod = () => {
    filters.beginPeriod();
    setModal("period");
  };

  useEffect(() => {
    if (scene) return;
    if (route === "/")
      navigateHash(snapshot.session ? "/history" : "/welcome", true);
    else if (
      !snapshot.session &&
      !(runtime.mode === "demo" ? ["/welcome", "/login", "/created"] : ["/welcome", "/login"]).includes(route)
    )
      navigateHash("/welcome", true);
  }, [route, snapshot.session, scene, runtime.mode]);

  function renderScreen() {
    if (route === "/welcome" || route === "/" || (route === "/created" && runtime.mode === "server" && !snapshot.session))
      return <Welcome navigate={navigate} mode={runtime.mode} createGroup={access.createGroup} busy={access.busy} error={access.error} />;
    if (route === "/created")
      return (
        <CreatedScreen
          mode={runtime.mode}
          code={snapshot.code}
          error={access.error}
          navigate={navigate}
          copyCode={access.copyCode}
          enterBudget={access.enterBudget}
          busy={access.busy}
        />
      );
    if (route === "/login")
      return (
        <LoginScreen
          mode={runtime.mode}
          code={snapshot.code}
          error={access.error}
          navigate={navigate}
          login={access.login}
          loginCode={access.loginCode}
          loginError={access.loginError}
          changeLoginCode={access.changeLoginCode}
          checking={access.busy || !!scene?.checking}
        />
      );
    if (route === "/history")
      return (
        <HistoryScreen
          mode={runtime.mode}
          expenses={filters.expenses}
          filters={filters.filters}
          allEmpty={!snapshot.expenses.length}
          highlighted={highlighted}
          loading={!!scene?.loading}
          refresh={refresh}
          refreshing={refreshing}
          navigate={navigate}
          openPeriod={openPeriod}
          openCategory={() => setModal("category-filter")}
          reset={filters.reset}
          add={editor.startAdd}
          pickScreenshot={(file) => {
            setPendingScreenshot(file);
            navigate("/import");
          }}
        />
      );
    if (route === "/import")
      return (
        <ImportExpensesScreen
          initialFile={pendingScreenshot}
          repository={runtime.repository}
          back={() => navigate("/history", true)}
          onSaved={({ snapshot, expenses, refreshError }) => {
            if (!isCurrent()) return;
            setSnapshot(snapshot);
            justSaved.current = true;
            setHighlighted(expenses[0].id);
            filters.revealExpenses(expenses);
            navigate("/history", true);
            notify(refreshError
              ? "Список сохранён. Обновите историю, чтобы увидеть изменения."
              : `Добавлено расходов: ${expenses.length}`);
          }}
        />
      );
    if (route === "/summary")
      return (
        <SummaryScreen
          expenses={filters.summaryExpenses}
          filters={filters.filters}
          navigate={navigate}
          openPeriod={openPeriod}
          selectCategory={(id) => {
            filters.selectCategory(id);
            navigate("/history");
          }}
        />
      );
    if (editor.addStep >= 0)
      return <AddExpenseScreen {...editor} navigate={navigate} />;
    if (route.startsWith("/expense/") && selected)
      return (
        <ExpenseDetailScreen
          selected={selected}
          navigate={navigate}
          startEdit={editor.startEdit}
          requestDelete={() => setModal("delete")}
        />
      );
    if (route.startsWith("/edit/") && editor.original)
      return (
        <EditExpenseScreen
          {...editor}
          openCategory={() => setModal("category-edit")}
          openDate={() => setModal("date-edit")}
        />
      );
    if (route === "/group")
      return (
        <GroupScreen
          busy={access.busy}
          capabilities={runtime.capabilities}
          mode={runtime.mode}
          code={snapshot.code}
          navigate={navigate}
          copyCode={access.copyCode}
          changeCode={() => { if (runtime.capabilities.rotateCode) setModal("change-code"); }}
          endSessions={() => { if (runtime.capabilities.endOtherSessions) setModal("sessions"); }}
          logout={() => setModal("logout")}
        />
      );
    return (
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
  }
  return (
    <main
      className={`app-shell ${scene ? "is-preview" : ""}`}
      ref={screenRef}
      tabIndex={-1}
    >
      {scene && <PreviewBar name={previewName ?? "Пример"} />}
      {runtime.lifecycle?.getState().message && <ErrorNotice>{runtime.lifecycle.getState().message}</ErrorNotice>}
      {runtime.issue && (
        <div className="storage-warning" role="status">
          {runtime.issue}
        </div>
      )}
      <fieldset className="control-group" disabled={editor.busy || access.busy}>
        {renderScreen()}
      </fieldset>
      {toast && (
        <div className="toast" role="status">
          <CircleCheck size={20} />
          {toast}
          <IconButton label="Закрыть уведомление" onClick={() => notify("")}>
            <X size={16} />
          </IconButton>
        </div>
      )}
      <BudgetSheets
        mode={runtime.mode}
        capabilities={runtime.capabilities}
        modal={modal}
        close={closeModal}
        filters={filters}
        editor={editor}
        access={access}
        deletion={deletion}
        selected={selected}
        code={snapshot.code}
      />
    </main>
  );
}

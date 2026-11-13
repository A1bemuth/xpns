import { lazy, Suspense, useEffect, useState } from "react";
import { BudgetApplication } from "./app/BudgetApplication";
import type { BudgetRuntime, RuntimeFactory } from "./app/runtime";
import { useRoute } from "./app/useRoute";
import { Button, ErrorNotice } from "./components";
import { createServerRuntime } from "./server/createServerRuntime";
const DevelopmentCatalogue = import.meta.env.DEV
  ? lazy(() => import("./demo/DevelopmentCatalogue"))
  : null;

export default function App({
  createRuntime = createServerRuntime,
}: {
  createRuntime?: RuntimeFactory;
}) {
  const route = useRoute();
  const catalogueRoute = route === "/catalog" || route.startsWith("/preview/");
  if (DevelopmentCatalogue && catalogueRoute) return (
    <Suspense fallback={<main className="app-shell"><p role="status">Загружаем…</p></main>}>
      <DevelopmentCatalogue route={route} />
    </Suspense>
  );
  return <ApplicationLoader createRuntime={createRuntime} route={catalogueRoute ? "/" : route} />;
}

function ApplicationLoader({
  createRuntime,
  route,
}: {
  createRuntime: RuntimeFactory;
  route: string;
}) {
  const [runtime, setRuntime] = useState<BudgetRuntime>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let owned: BudgetRuntime | undefined;
    setFailed(false);
    setRuntime(undefined);
    void createRuntime().then(
      (value) => {
        owned = value;
        if (active) setRuntime(value);
        else value.lifecycle?.dispose();
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
      owned?.lifecycle?.dispose();
    };
  }, [createRuntime, attempt]);
  if (runtime) return <BudgetApplication runtime={runtime} route={route} />;
  return (
    <main className="app-shell">
      <div className="screen empty-state">
        {failed ? (
          <>
            <ErrorNotice>
              Не удалось открыть бюджет. Попробуйте ещё раз.
            </ErrorNotice>
            <Button onClick={() => setAttempt((value) => value + 1)}>
              Попробовать снова
            </Button>
          </>
        ) : (
          <p role="status">Загружаем бюджет…</p>
        )}
      </div>
    </main>
  );
}

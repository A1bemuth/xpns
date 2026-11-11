import { useEffect, useState } from "react";
import { BudgetApplication } from "./app/BudgetApplication";
import type { BudgetRuntime, RuntimeFactory } from "./app/runtime";
import { useRoute } from "./app/useRoute";
import { catalogGroups, previewRoutes } from "./catalog";
import { Button, ErrorNotice } from "./components";
import { createServerRuntime } from "./server/createServerRuntime";
import { createPreview } from "./demo/previewState";
import { Catalogue } from "./screens/Catalogue";

export default function App({
  createRuntime = createServerRuntime,
}: {
  createRuntime?: RuntimeFactory;
}) {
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
    return <Preview key={preview} preview={preview} />;
  }
  return <ApplicationLoader createRuntime={createRuntime} route={route} />;
}

function Preview({ preview }: { preview: string }) {
  const [example] = useState(() => createPreview(preview));
  const name = catalogGroups
    .flatMap((group) => [...group.items])
    .find(([id]) => id === preview)?.[1];
  return (
    <BudgetApplication
      runtime={example.runtime}
      scene={example.state}
      route={example.state.route!}
      previewName={name}
    />
  );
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

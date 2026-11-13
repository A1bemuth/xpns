import { useState } from "react";
import { BudgetApplication } from "../app/BudgetApplication";
import { catalogGroups, previewRoutes } from "../catalog";
import { Catalogue } from "../screens/Catalogue";
import { createPreview } from "./previewState";

export default function DevelopmentCatalogue({ route }: { route: string }) {
  const preview = route.startsWith("/preview/") ? route.split("/")[2] : "";
  if (previewRoutes[preview]) return <Preview key={preview} preview={preview} />;
  return <main className="app-shell"><Catalogue /></main>;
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


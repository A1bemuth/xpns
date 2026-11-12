import { useState } from "react";
import { Button, Sheet } from "../../components";
import { requestInstallation, useInstallation } from "./installStore";

export function InstallButton() {
  const { hidden, busy } = useInstallation();
  const [instructions, setInstructions] = useState(false);
  const iphone = /iPhone|iPod/.test(navigator.userAgent);
  if (hidden) return null;
  return <>
    <Button secondary busy={busy} onClick={() => {
      void requestInstallation().then(result => {
        if (result === "instructions") setInstructions(true);
      });
    }}>Установить приложение</Button>
    {instructions && <Sheet title="Установить приложение" close={() => setInstructions(false)}>
      <p className="sheet-description">{iphone
        ? "В Safari нажмите «Поделиться» → «На экран Домой». Включите «Открывать как веб-приложение», если этот переключатель присутствует, и нажмите «Добавить»."
        : "В Chrome откройте меню ⋮ → «Установить приложение» или «Добавить на главный экран» → «Установить». Если установка пока недоступна, попробуйте позже."}</p>
      <p className="sheet-description">Для работы с бюджетом нужен интернет. Если после запуска потребуется вход, используйте код группы.</p>
      <Button onClick={() => setInstructions(false)}>Понятно</Button>
    </Sheet>}
  </>;
}

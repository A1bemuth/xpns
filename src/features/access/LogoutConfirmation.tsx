import { Button, ErrorNotice } from "../../components";

type Props = {
  mode: "demo" | "server";
  error: string;
  code: string | null;
  confirm: () => void;
  close: () => void;
  busy: boolean;
};
export function LogoutConfirmation({ mode, error, code, confirm, close, busy }: Props) {
  return (
    <>
      <p className="sheet-description">
        {mode === "server"
          ? "Расходы останутся на сервере. Для возвращения понадобится сохранённый код группы или помощь другого участника."
          : <>Расходы останутся в этом браузере. Для возвращения понадобится код группы — {code}.</>}
      </p>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <Button onClick={confirm} busy={busy}>
        Выйти из бюджета
      </Button>
      <Button subtle disabled={busy} onClick={close}>
        Остаться
      </Button>
    </>
  );
}

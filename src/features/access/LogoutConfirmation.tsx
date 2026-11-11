import { Button } from "../../components";

type Props = {
  code: string | null;
  confirm: () => void;
  close: () => void;
  busy: boolean;
};
export function LogoutConfirmation({ code, confirm, close, busy }: Props) {
  return (
    <>
      <p className="sheet-description">
        Расходы останутся в этом браузере. Для возвращения понадобится код группы
        — {code}.
      </p>
      <Button onClick={confirm} busy={busy}>
        Выйти из бюджета
      </Button>
      <Button subtle onClick={close}>
        Остаться
      </Button>
    </>
  );
}

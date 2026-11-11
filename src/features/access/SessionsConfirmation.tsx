import { Button } from "../../components";

type Props = { confirm: () => void; close: () => void; busy: boolean };
export function SessionsConfirmation({ confirm, close, busy }: Props) {
  return (
    <>
      <p className="sheet-description">
        На других устройствах потребуется снова ввести код. Вы останетесь в
        бюджете.
        <br />
        <br />
        Это демонстрация: подключённых устройств и настоящих сессий здесь нет.
      </p>
      <Button onClick={confirm} busy={busy}>
        Завершить сессии
      </Button>
      <Button subtle onClick={close}>
        Отмена
      </Button>
    </>
  );
}

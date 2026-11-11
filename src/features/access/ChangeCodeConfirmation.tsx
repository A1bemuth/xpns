import { RefreshCw } from "lucide-react";
import { Button } from "../../components";

type Props = { confirm: () => void; close: () => void; busy: boolean };
export function ChangeCodeConfirmation({ confirm, close, busy }: Props) {
  return (
    <>
      <p className="sheet-description">
        Старый код перестанет работать для входа. Уже открытые сессии останутся
        активными.
        <br />
        <br />В демо меняется только код в этом браузере.
      </p>
      <Button onClick={confirm} busy={busy}>
        <RefreshCw size={19} />
        Сменить код
      </Button>
      <Button subtle onClick={close}>
        Отмена
      </Button>
    </>
  );
}

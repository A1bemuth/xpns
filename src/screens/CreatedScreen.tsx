import { CodeAdvice } from "../features/access/CodeAdvice";
import { ArrowRight, Copy, UsersRound } from "lucide-react";
import { BottomActions, Button, ErrorNotice, PageHeader } from "../components";

type Props = {
  mode: "demo" | "server";
  code: string | null;
  error: string;
  navigate: (path: string) => void;
  copyCode: () => void;
  enterBudget: () => void;
  busy: boolean;
};
export function CreatedScreen({
  mode,
  code,
  error,
  navigate,
  copyCode,
  enterBudget,
  busy,
}: Props) {
  return (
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
          У вашей группы есть свой бюджет.
          <br />И код, с которого всё начинается.
        </p>
        <div className="code-card">
          <span className="eyebrow">КОД СЕМЬИ</span>
          <strong className="group-code">{code ?? "Код недоступен"}</strong>
          <Button secondary onClick={copyCode} disabled={code === null}>
            <Copy size={18} /> Скопировать код
          </Button>
        </div>
        <p className="caption centered">
          {mode === "server" ? <CodeAdvice code={code} /> : <>Это демонстрационный код.<br />Он работает только в этом браузере.</>}
        </p>
      </div>
      <BottomActions>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        <Button onClick={enterBudget} busy={busy}>
          Перейти в бюджет <ArrowRight size={20} />
        </Button>
        {mode === "demo" && <p className="demo-note">Внутри — вымышленные расходы для знакомства</p>}
      </BottomActions>
    </div>
  );
}

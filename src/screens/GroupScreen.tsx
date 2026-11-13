import { InstallButton } from "../features/install/InstallButton";
import { CodeAdvice } from "../features/access/CodeAdvice";
import {
  Coins,
  Copy,
  Globe2,
  KeyRound,
  LogOut,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { IconButton, MenuRow, PageHeader } from "../components";
import { TIME_ZONE } from "../model";

type Props = {
  busy: boolean;
  mode: "demo" | "server";
  capabilities: { rotateCode: boolean; endOtherSessions: boolean };
  code: string | null;
  navigate: (path: string) => void;
  copyCode: () => void;
  changeCode: () => void;
  endSessions: () => void;
  logout: () => void;
};
export function GroupScreen({
  busy,
  capabilities,
  mode,
  code,
  navigate,
  copyCode,
  changeCode,
  endSessions,
  logout,
}: Props) {
  return (
    <div className="screen group-screen">
      <PageHeader back={() => navigate("/history")} />
      <div className="group-intro">
        <span className="large-icon">
          <UsersRound size={40} strokeWidth={1.4} />
        </span>
        <h1>
          Группа<span className="accent-dot">.</span>
        </h1>
        <p className="intro">Доступ к бюджету и настройки группы.</p>
      </div>
      <div className="code-card group-code-card">
        <div>
          <span className="eyebrow">КОД ГРУППЫ</span>
          <strong className="group-code">{code ?? "Код недоступен"}</strong>
        </div>
        {code !== null && <IconButton label="Скопировать код группы" onClick={copyCode}>
          <Copy size={21} />
        </IconButton>}
      </div>
      <p className="caption">
        {mode === "server" ? <CodeAdvice code={code} /> : <>Демонстрационный доступ.<br />Код работает только в этом браузере.</>}
      </p>
      <div className="settings-facts">
        <div>
          <Coins size={20} />
          <span>Валюта</span>
          <strong>VND · ₫</strong>
        </div>
        <div>
          <Globe2 size={20} />
          <span>
            Часовой пояс<small>{TIME_ZONE}</small>
          </span>
          <strong>UTC+7</strong>
        </div>
      </div>
      <div className="menu-list">
        {capabilities.rotateCode && <MenuRow
          icon={<KeyRound size={21} />}
          title="Сменить код группы"
          onClick={changeCode}
        />}
        {capabilities.endOtherSessions && <MenuRow
          icon={<ShieldCheck size={21} />}
          title="Завершить другие сессии"
          onClick={endSessions}
        />}
        <MenuRow
          icon={<LogOut size={21} />}
          title="Выйти из бюджета"
          onClick={logout}
        />
      </div>
      {mode === "server" && <InstallButton />}
      <p className="group-footer">
        xpns<span>Учёт расходов. История и итоги.</span>
      </p>
      {mode === "demo" && <a onClick={e => { if (busy) e.preventDefault(); }} aria-disabled={busy} className="catalog-link" href="#/catalog">
        Каталог экранов и состояний
      </a>}
    </div>
  );
}

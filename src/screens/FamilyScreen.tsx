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
  code: string | null;
  navigate: (path: string) => void;
  copyCode: () => void;
  changeCode: () => void;
  endSessions: () => void;
  logout: () => void;
};
export function FamilyScreen({
  code,
  navigate,
  copyCode,
  changeCode,
  endSessions,
  logout,
}: Props) {
  return (
    <div className="screen family-screen">
      <PageHeader back={() => navigate("/history")} />
      <div className="family-intro">
        <span className="large-icon">
          <UsersRound size={40} strokeWidth={1.4} />
        </span>
        <h1>
          Наша семья<span className="accent-dot">.</span>
        </h1>
        <p className="intro">Общий бюджет. Общие маленькие радости.</p>
      </div>
      <div className="code-card family-code-card">
        <div>
          <span className="eyebrow">КОД СЕМЬИ</span>
          <strong className="family-code">{code ?? "Код недоступен"}</strong>
        </div>
        {code !== null && <IconButton label="Скопировать код семьи" onClick={copyCode}>
          <Copy size={21} />
        </IconButton>}
      </div>
      <p className="caption">
        Демонстрационный доступ.
        <br />
        Код работает только в этом браузере.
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
        <MenuRow
          icon={<KeyRound size={21} />}
          title="Сменить код семьи"
          onClick={changeCode}
        />
        <MenuRow
          icon={<ShieldCheck size={21} />}
          title="Завершить другие сессии"
          onClick={endSessions}
        />
        <MenuRow
          icon={<LogOut size={21} />}
          title="Выйти из бюджета"
          onClick={logout}
        />
      </div>
      <p className="family-footer">
        вместе.<span>Чуть больше ясности каждый день.</span>
      </p>
      <a className="catalog-link" href="#/catalog">
        Каталог экранов и состояний
      </a>
    </div>
  );
}

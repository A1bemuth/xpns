import { useState } from "react";
import { InstallButton } from "../features/install/InstallButton";
import { ArrowRight } from "lucide-react";
import { BottomActions, Button, ErrorNotice } from "../components";
export function Welcome({ navigate, mode, createGroup, busy, error }: {
  navigate: (path: string) => void;
  mode: "demo" | "server";
  createGroup: (invitationCode: string) => void;
  busy: boolean;
  error: string;
}) {
  const [invitationCode, setInvitationCode] = useState("");
  return (
    <div className="screen welcome-screen">
      <header className="brand-header">
        <span className="wordmark">
          xpns
        </span>
        <span className="eyebrow">ГРУППОВОЙ БЮДЖЕТ</span>
      </header>
      <div className="welcome-main">
        <div className="welcome-art" aria-hidden="true">
          <svg viewBox="0 0 280 200" fill="none">
            <circle
              cx="211"
              cy="48"
              r="20"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M37 175V91L112 28L187 91V175M91 175V115H133V175M150 61L171 43L244 104V175M203 175V118H222M24 175H258"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M67 95H82V111H67zM148 95H163V111H148z"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M111 150C101 142 97 135 102 131C106 128 110 130 111 134C113 130 117 128 121 131C126 135 121 143 111 150Z"
              fill="currentColor"
            />
          </svg>
        </div>
        <p className="eyebrow">УЧЁТ ОБЩИХ РАСХОДОВ</p>
        <h1>
          Расходы и итоги.
          <br />
          В одном месте.
        </h1>
        <p className="intro">
          Записывайте расходы группы.
          <br />Сравнивайте итоги по периодам и категориям.
        </p>
      </div>
      <BottomActions>
        {error && <ErrorNotice>{error}</ErrorNotice>}
        {mode === "server" && (
          <div>
            <label className="field-label" htmlFor="invitation-code">Пригласительный код</label>
            <input
              id="invitation-code"
              className="text-input code-input"
              value={invitationCode}
              onChange={event => setInvitationCode(event.target.value.toUpperCase())}
              maxLength={6}
              disabled={busy}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="invitation-help"
            />
            <p className="caption" id="invitation-help">Одно приглашение позволяет создать одну группу.</p>
          </div>
        )}
        <Button onClick={() => createGroup(invitationCode)} disabled={mode === "server" && !/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(invitationCode.trim())} busy={busy}>
          Создать групповой бюджет <ArrowRight size={20} />
        </Button>
        <Button secondary onClick={() => navigate("/login")}>
          Войти по коду
        </Button>
        {mode === "server" && <InstallButton />}
        <p className="demo-note">{mode === "demo" ? "Демо · данные только в этом браузере" : "Общий доступ по коду группы"}</p>
        {mode === "demo" && <a onClick={e => { if (busy) e.preventDefault(); }} aria-disabled={busy} className="catalog-link" href="#/catalog">
          Каталог экранов
        </a>}
      </BottomActions>
    </div>
  );
}

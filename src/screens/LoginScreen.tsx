import { ArrowRight } from "lucide-react";
import { BottomActions, Button, ErrorNotice, PageHeader } from "../components";

type Props = {
  code: string | null;
  error: string;
  navigate: (path: string) => void;
  login: () => void;
  loginCode: string;
  loginError: string;
  changeLoginCode: (code: string) => void;
  checking: boolean;
};
export function LoginScreen({
  code,
  error,
  navigate,
  login,
  loginCode,
  loginError,
  changeLoginCode,
  checking,
}: Props) {
  return (
    <div className="screen">
      <PageHeader back={() => navigate("/welcome")} />
      <div className="form-intro">
        <span className="eyebrow">СНОВА ВМЕСТЕ</span>
        <h1>
          Один код.
          <br />
          Общий бюджет.
        </h1>
        <p className="intro">
          Введите код вашей семьи.
          <br />
          Его можно просто вставить.
        </p>
      </div>
      <form
        className="login-form"
        onSubmit={(e) => {
          e.preventDefault();
          void login();
        }}
      >
        <label className="field-label" htmlFor="family-code">
          Код семьи
        </label>
        <input
          id="family-code"
          className="text-input code-input"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="Например, VMESTE-2026"
          value={loginCode}
          onChange={(e) => {
            changeLoginCode(e.target.value);
          }}
          maxLength={40}
          aria-invalid={!!loginError}
          aria-describedby={loginError ? "login-error" : code !== null ? "code-help" : undefined}
        />
        {loginError && (
          <ErrorNotice>
            <span id="login-error">{loginError}</span>
          </ErrorNotice>
        )}
        {error && <ErrorNotice>{error}</ErrorNotice>}
        {code !== null && <p className="caption" id="code-help">
          Демо-доступ только к этому браузеру.
          <br />
          Код для знакомства:{" "}
          <button
            type="button"
            className="inline-code"
            onClick={() => {
              changeLoginCode(code);
            }}
          >
            {code}
          </button>
        </p>}
        <BottomActions>
          <Button type="submit" disabled={!loginCode.trim()} busy={checking}>
            {checking ? "Проверяем код…" : "Войти в бюджет"}
            {!checking && <ArrowRight size={20} />}
          </Button>
        </BottomActions>
      </form>
    </div>
  );
}

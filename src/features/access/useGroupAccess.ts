import { useRef, useState } from "react";
import type { Navigate } from "../../app/types";
import { useAsyncAction } from "../../app/useAsyncAction";
import type { Snapshot } from "../../model";
import { InvalidCodeError, type GroupAccess } from "../../repository";

import { HttpError } from "../../api/httpClient";
import type { BudgetRuntime } from "../../app/runtime";

type Options = {
  mode: BudgetRuntime["mode"];
  capabilities: BudgetRuntime["capabilities"];
  access: GroupAccess;
  code: string | null;
  accept: (snapshot: Snapshot) => void;
  navigate: Navigate;
  closeModal: () => void;
  notify: (message: string) => void;
  initialCode?: string;
  initialError?: string;
};
export function useGroupAccess({
  access,
  mode,
  capabilities,
  code,
  accept,
  navigate,
  closeModal,
  notify,
  initialCode = "",
  initialError = "",
}: Options) {
  const [loginCode, setLoginCode] = useState(initialCode);
  const [loginError, setLoginError] = useState(initialError);
  const [error, setError] = useState("");
  const { busy, run } = useAsyncAction();
  const pending = useRef(false);
  const perform = <T,>(operation: () => Promise<T>, success: (value: T) => void, failure: (error: unknown) => void) => {
    if (pending.current) return;
    pending.current = true;
    void run(operation, value => {
      pending.current = false;
      success(value);
    }, error => {
      pending.current = false;
      failure(error);
    });
  };
  const serverError = (error: unknown) =>
    error instanceof HttpError && error.kind === "rate_limited"
      ? "Слишком много попыток. Подождите немного и попробуйте ещё раз."
      : "Не удалось связаться с сервером. Попробуйте ещё раз.";
  const enter = (code?: string, path = "/history", invitationCode?: string) => {
    if (pending.current) return;
    setError("");
    setLoginError("");
    perform(
      () => invitationCode === undefined ? access.enter(code) : access.create(invitationCode),
      snapshot => { accept(snapshot); navigate(path); },
      error => {
        if (error instanceof InvalidCodeError) setLoginError(error.message);
        else setError(error instanceof HttpError && error.status === 403 && (error.payload as { error?: string })?.error === "invalid_invitation" ? "Пригласительный код не найден или уже использован." : mode === "server" ? serverError(error)
          : "Не удалось сохранить вход в браузере. Попробуйте ещё раз.");
      },
    );
  };
  const groupAction = (
    operation: () => Promise<Snapshot | void>,
    success: string,
    path?: string,
  ) => {
    if (pending.current) return;
    setError("");
    perform(operation, snapshot => {
      if (snapshot) accept(snapshot);
      closeModal();
      if (path) navigate(path);
      if (success) notify(success);
    }, error => {
      if (mode === "server") setError("Выход не подтверждён. " + serverError(error));
      else {
        closeModal();
        notify("Не удалось сохранить изменения. Попробуйте ещё раз.");
      }
    });
  };
  return {
    busy,
    error,
    loginCode,
    loginError,
    clearError: () => setError(""),
    changeLoginCode: (code: string) => {
      setLoginCode(code);
      setLoginError("");
    },
    isBusy: () => pending.current,
    createGroup: (invitationCode: string) => mode === "server" ? enter(undefined, "/created", invitationCode) : navigate("/created"),
    enterBudget: () => mode === "server" ? navigate("/history") : enter(),
    login: () => enter(loginCode),
    logout: () => groupAction(() => access.leave(), "", "/welcome"),
    changeCode: () => {
      if (capabilities.rotateCode)
        groupAction(() => access.rotateCode(), "Демо-код изменён. Новый код — в меню группы.");
    },
    endSessions: () => {
      if (capabilities.endOtherSessions)
        groupAction(() => access.endOtherSessions(), "Демонстрация: другие сессии завершены.");
    },
    copyCode: async () => {
      if (code === null) {
        notify("Код группы недоступен. Используйте сохранённую копию.");
        return;
      }
      try {
        await navigator.clipboard.writeText(code);
        notify("Код скопирован");
      } catch {
        notify("Выделите код и скопируйте его вручную.");
      }
    },
  };
}

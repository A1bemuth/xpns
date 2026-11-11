import { useState } from "react";
import type { Navigate } from "../../app/types";
import { useAsyncAction } from "../../app/useAsyncAction";
import type { Snapshot } from "../../model";
import { InvalidCodeError, type FamilyAccess } from "../../repository";

type Options = {
  access: FamilyAccess;
  code: string | null;
  accept: (snapshot: Snapshot) => void;
  navigate: Navigate;
  closeModal: () => void;
  notify: (message: string) => void;
  initialCode?: string;
  initialError?: string;
};
export function useFamilyAccess({
  access,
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
  const enter = (code?: string) =>
    run(
      () => access.enter(code),
      (snapshot) => {
        accept(snapshot);
        navigate("/history");
      },
      (error) => {
        if (error instanceof InvalidCodeError) setLoginError(error.message);
        else
          setError("Не удалось сохранить вход в браузере. Попробуйте ещё раз.");
      },
    );
  const familyAction = (
    operation: () => Promise<Snapshot | void>,
    success: string,
    path?: string,
  ) =>
    run(
      operation,
      (snapshot) => {
        if (snapshot) accept(snapshot);
        closeModal();
        if (path) navigate(path);
        if (success) notify(success);
      },
      () => {
        closeModal();
        notify("Не удалось сохранить изменения. Попробуйте ещё раз.");
      },
    );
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
    enterBudget: () => {
      setError("");
      void enter();
    },
    login: () => {
      setError("");
      setLoginError("");
      void enter(loginCode);
    },
    logout: () => familyAction(() => access.leave(), "", "/welcome"),
    changeCode: () =>
      familyAction(
        () => access.rotateCode(),
        "Демо-код изменён. Новый код — в меню семьи.",
      ),
    endSessions: () =>
      familyAction(
        () => access.endOtherSessions(),
        "Демонстрация: другие сессии завершены.",
      ),
    copyCode: async () => {
      if (code === null) {
        notify("Код семьи недоступен. Используйте сохранённую копию.");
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

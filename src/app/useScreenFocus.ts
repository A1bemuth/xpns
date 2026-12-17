import { useEffect, useRef } from "react";
export function useScreenFocus(
  route: string,
  addStep: number,
  highlighted: string,
) {
  const screenRef = useRef<HTMLElement>(null);
  const justSaved = useRef(false);
  useEffect(() => {
    window.scrollTo(0, 0);
    screenRef.current?.focus({ preventScroll: true });
    document.title = `${addStep >= 0 ? ["Сумма", "Описание", "Категория", "Дата"][addStep] : route === "/history" ? "История" : route === "/import" ? "Импорт из Bybit" : route === "/summary" ? "Итоги" : route === "/group" ? "Группа" : "Групповой бюджет"} — xpns`;
  }, [route, addStep]);
  useEffect(() => {
    if (route === "/history" && highlighted && justSaved.current) {
      justSaved.current = false;
      screenRef.current
        ?.querySelector(".highlighted")
        ?.scrollIntoView({ block: "center" });
    }
  }, [route, highlighted]);
  return { screenRef, justSaved };
}

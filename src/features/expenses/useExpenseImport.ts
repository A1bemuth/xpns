import { useEffect, useRef, useState } from "react";
import { HttpError } from "../../api/httpClient";
import { useAsyncAction } from "../../app/useAsyncAction";
import { MAX_IMPORT_ROWS, type Draft, type Expense } from "../../model";
import type { BudgetRepository, ImportResult } from "../../repository";
import { ScreenshotImageError } from "./screenshotImage";
import { importDrafts, matchRows, reviewRows, type ImportRow } from "./importRows";

type Pending = { drafts: Draft[]; operationId: string };

export function useExpenseImport(
  initialFile: File | null | undefined,
  repository: BudgetRepository,
  onSaved: (result: ImportResult) => void,
) {
  const [file, setFile] = useState(initialFile);
  const [progress, setProgress] = useState(0);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Pending>();
  const [conflict, setConflict] = useState(false);
  const { busy, run } = useAsyncAction();
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (file === undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    const read = async () => {
      setProgress(0);
      setError("");
      let readingHistory = false;
      try {
        if (file === null) throw new ScreenshotImageError();
        // The OCR engine and data are loaded only on the first file selection.
        const { recognizeBybit } = await import("./ocr");
        if (signal.aborted) return;
        const result = await recognizeBybit(file, { signal, onProgress: (value) => {
          if (!signal.aborted) setProgress(value);
        } });
        if (signal.aborted) return;
        if (!result.payments.length) {
          setError(result.skipped
            ? "Не удалось уверенно прочитать платежи. Выберите оригинальный скриншот с полностью видимыми строками."
            : "Не нашли успешных платежей в VND. Выберите светлый скриншот истории платежей Bybit, где строки видны целиком.");
          return;
        }
        if (result.payments.length > MAX_IMPORT_ROWS) {
          setError(`На одном скриншоте должно быть не больше ${MAX_IMPORT_ROWS} платежей. Разделите его на несколько изображений.`);
          return;
        }
        readingHistory = true;
        setProgress(1);
        const snapshot = await repository.read();
        if (signal.aborted) return;
        setRows(reviewRows(result.payments, snapshot.expenses));
        setSkipped(result.skipped);
      } catch (cause) {
        if (!signal.aborted) setError(readingHistory
          ? "Не удалось сверить платежи с бюджетом. Проверьте соединение и выберите скриншот ещё раз."
          : cause instanceof ScreenshotImageError
            ? cause.message || "Не удалось открыть изображение. Выберите скриншот Bybit в формате PNG, JPEG или WebP."
            : "Не удалось запустить распознавание. Проверьте соединение, обновите страницу и попробуйте снова.");
      } finally {
        if (!signal.aborted) setFile(undefined);
      }
    };
    void read();
    return () => controller.abort();
  }, [file, repository]);

  const locked = busy || !!retry || conflict;
  const update = (key: number, change: (row: ImportRow) => ImportRow | null) => {
    if (locked) return;
    setError("");
    setRows((current) => current.flatMap((row) =>
      row.key === key ? change(row) ?? [] : row));
  };

  const save = () => {
    if (busy || conflict || !rows.some((row) => !row.match)) return;
    setError("");
    let submitted = retry;
    void run(async () => {
      if (!submitted) {
        // Another group member may have added a payment during review. Never
        // silently change the submitted list, and never rematch an uncertain POST.
        const current = await repository.read();
        // Browser Back can unmount the review during a slow history check.
        if (!active.current) return;
        const next = matchRows(rows, current.expenses);
        if (next.some((row, i) => changed(row.match, rows[i].match))) return { next };
        submitted = { drafts: importDrafts(rows), operationId: crypto.randomUUID() };
      }
      return { result: await repository.importExpenses(submitted.drafts, submitted) };
    }, (response) => {
      if (!response) return;
      if (response.result) onSaved(response.result);
      else {
        setRows(response.next);
        setError("История группы изменилась. Проверьте обновлённые совпадения перед сохранением.");
      }
    }, (cause) => {
      if (!submitted) {
        setError("Не удалось сверить список с бюджетом. Проверьте соединение и попробуйте снова.");
      } else if (cause instanceof HttpError && cause.status === 409) {
        setConflict(true);
        setError("Эта операция уже использована для другого списка. Проверьте историю перед повторным импортом.");
      } else if (cause instanceof HttpError &&
        (cause.kind === "unavailable" || cause.kind === "invalid_response" || !!retry)) {
        setRetry(submitted);
        setError("Не удалось подтвердить сохранение. Повторите отправку этого списка без создания дублей.");
      } else {
        setError("Не удалось сохранить список. Ваши изменения остались здесь. Попробуйте снова.");
      }
    });
  };

  return { setFile, reading: file !== undefined, progress, rows, skipped, update, save,
    busy, locked, error, conflict, awaitingRetry: !!retry };
}

function changed(a?: Expense, b?: Expense) {
  return a?.id !== b?.id || a?.version !== b?.version;
}

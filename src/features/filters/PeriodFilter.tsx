import { Check } from "lucide-react";
import { Button } from "../../components";
import { isValidDate, type Filters, type Period } from "../../model";

type Props = {
  pendingPeriod: Filters;
  patchPeriod: (patch: Partial<Filters>) => void;
  apply: () => void;
  reset: () => void;
};
export function PeriodFilter({
  pendingPeriod,
  patchPeriod,
  apply,
  reset,
}: Props) {
  return (
    <>
      <div className="option-list">
        {(
          [
            ["month", "Текущий месяц"],
            ["today", "Сегодня"],
            ["week", "Эта неделя"],
            ["previous", "Предыдущий месяц"],
            ["custom", "Свой диапазон"],
          ] as [Period, string][]
        ).map(([id, name]) => (
          <button
            key={id}
            onClick={() => patchPeriod({ period: id })}
            aria-pressed={pendingPeriod.period === id}
          >
            {name}
            <span
              className={`radio ${pendingPeriod.period === id ? "checked" : ""}`}
            >
              {pendingPeriod.period === id && <Check size={13} />}
            </span>
          </button>
        ))}
      </div>
      {pendingPeriod.period === "custom" && (
        <div className="range-fields">
          <label>
            С
            <input
              type="date"
              value={pendingPeriod.from}
              min="1900-01-01"
              max={pendingPeriod.to || "2100-12-31"}
              onChange={(e) => patchPeriod({ from: e.target.value })}
            />
          </label>
          <label>
            По
            <input
              type="date"
              value={pendingPeriod.to}
              min={pendingPeriod.from || "1900-01-01"}
              max="2100-12-31"
              onChange={(e) => patchPeriod({ to: e.target.value })}
            />
          </label>
        </div>
      )}
      {pendingPeriod.period === "custom" &&
        (!isValidDate(pendingPeriod.from) ||
          !isValidDate(pendingPeriod.to) ||
          pendingPeriod.from > pendingPeriod.to) && (
          <p className="field-error" role="alert">
            Укажите диапазон: начало должно быть не позже конца.
          </p>
        )}
      <Button
        disabled={
          pendingPeriod.period === "custom" &&
          (!isValidDate(pendingPeriod.from) ||
            !isValidDate(pendingPeriod.to) ||
            pendingPeriod.from > pendingPeriod.to)
        }
        onClick={apply}
      >
        Показать расходы
      </Button>
      <Button subtle onClick={reset}>
        Сбросить период
      </Button>
    </>
  );
}

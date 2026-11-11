import { afterEach, expect, it, vi } from "vitest";
import { seedSnapshot } from "../model";
import { STORAGE_KEY } from "../data/localBudgetRepository";
import { createDemoRuntime } from "./createDemoRuntime";
import { createPreview } from "./previewState";

afterEach(() => vi.unstubAllGlobals());

it("opens the existing snapshot without reseeding or changing the persisted schema", async () => {
  const snapshot = seedSnapshot("2025-01-15");
  snapshot.session = true;
  snapshot.code = "VMESTE-OLD";
  const setItem = vi.fn();
  const getItem = vi.fn((key: string) =>
    key === STORAGE_KEY ? JSON.stringify(snapshot) : null,
  );
  vi.stubGlobal("window", { localStorage: { getItem, setItem } });
  const runtime = await createDemoRuntime();
  expect(runtime.snapshot).toEqual(snapshot);
  expect(runtime.mode).toBe("demo");
  expect(runtime.capabilities).toEqual({ rotateCode: true, endOtherSessions: true });
  expect(runtime.issue).toBeUndefined();
  expect(setItem).not.toHaveBeenCalled();
  const updated = await runtime.access.leave();
  expect(updated.session).toBe(false);
  expect(updated.expenses).toEqual(snapshot.expenses);
  expect(setItem).toHaveBeenCalledWith(STORAGE_KEY, JSON.stringify(updated));
});

it("keeps corrupt storage intact and uses memory for all fallback operations", async () => {
  const setItem = vi.fn();
  vi.stubGlobal("window", {
    localStorage: { getItem: () => "{broken", setItem },
  });
  const runtime = await createDemoRuntime();
  expect(runtime.issue).toContain("не перезаписаны");
  await runtime.access.enter();
  const original = runtime.snapshot.expenses[0];
  await runtime.repository.remove(original);
  expect((await runtime.repository.read()).expenses).toHaveLength(
    runtime.snapshot.expenses.length - 1,
  );
  expect(setItem).not.toHaveBeenCalled();
});

it("falls back when even accessing localStorage is forbidden", async () => {
  vi.stubGlobal("window", {
    get localStorage() {
      throw new Error("denied");
    },
  });
  const runtime = await createDemoRuntime();
  expect(runtime.issue).toContain("временный демо-бюджет");
  expect((await runtime.access.enter()).session).toBe(true);
});

it("catalogue examples have independent data and do not access browser storage", async () => {
  vi.stubGlobal("window", {
    get localStorage() {
      throw new Error("must not access");
    },
  });
  const first = createPreview("history");
  const second = createPreview("history");
  await first.runtime.repository.remove(first.runtime.snapshot.expenses[0]);
  expect((await second.runtime.repository.read()).expenses).toHaveLength(
    second.runtime.snapshot.expenses.length,
  );
  expect((await first.runtime.repository.read()).expenses).toHaveLength(
    second.runtime.snapshot.expenses.length - 1,
  );
  expect(createPreview("empty").runtime.snapshot.expenses).toEqual([]);
  const conflict = createPreview("conflict");
  expect(conflict.state.original?.version).toBe(1);
  expect(conflict.state.conflict?.latest?.version).toBe(2);
});

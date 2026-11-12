import { afterEach, beforeEach, expect, it, vi } from "vitest";

let target: EventTarget;
beforeEach(() => {
  vi.resetModules();
  target = new EventTarget();
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("window", Object.assign(target, { matchMedia: () => media }));
  vi.stubGlobal("navigator", { standalone: false });
});
afterEach(() => vi.unstubAllGlobals());
async function setup(outcome: "accepted" | "dismissed" = "dismissed") {
  const store = await import("./installStore");
  const prompt = vi.fn(async () => {});
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt, userChoice: Promise.resolve({ outcome }),
  });
  target.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  return { ...store, prompt };
}
it("falls back to instructions before a browser prompt is available", async () => {
  const store = await import("./installStore");
  expect(await store.requestInstallation()).toBe("instructions");
});
it.each(["accepted", "dismissed"] as const)("consumes a prompt exactly once after %s", async outcome => {
  const store = await setup(outcome);
  expect(await store.requestInstallation()).toBe("handled");
  expect(await store.requestInstallation()).toBe("instructions");
  expect(store.prompt).toHaveBeenCalledTimes(1);
});
it("serializes concurrent clicks and allows a new browser event after cancellation", async () => {
  const store = await setup();
  let release!: () => void;
  store.prompt.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
  const first = store.requestInstallation();
  expect(await store.requestInstallation()).toBe("handled");
  expect(store.prompt).toHaveBeenCalledTimes(1);
  release();
  await first;
  const next = vi.fn(async () => {});
  target.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), {
    prompt: next, userChoice: Promise.resolve({ outcome: "accepted" }),
  }));
  expect(await store.requestInstallation()).toBe("handled");
  expect(next).toHaveBeenCalledTimes(1);
});
it("consumes rejected prompts and gives instructions without rejecting", async () => {
  const store = await setup();
  store.prompt.mockRejectedValue(new Error("unavailable"));
  expect(await store.requestInstallation()).toBe("instructions");
  expect(await store.requestInstallation()).toBe("instructions");
  expect(store.prompt).toHaveBeenCalledTimes(1);
});
it("discards pending prompts after appinstalled", async () => {
  const store = await setup();
  target.dispatchEvent(new Event("appinstalled"));
  expect(await store.requestInstallation()).toBe("handled");
  expect(store.prompt).not.toHaveBeenCalled();
});

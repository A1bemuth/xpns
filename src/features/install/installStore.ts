import { useSyncExternalStore } from "react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Application-lifetime listeners: loaded before React starts session restoration.
// Screen changes and StrictMode remounts must not discard a pending prompt.
const displayMode = window.matchMedia("(display-mode: standalone)");
const isStandalone = () => displayMode.matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
let deferred: InstallPromptEvent | undefined;
let installed = false;
let state = { hidden: isStandalone(), busy: false };
const listeners = new Set<() => void>();
function update(busy = state.busy) {
  state = { hidden: installed || isStandalone(), busy };
  listeners.forEach(listener => listener());
}
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  if (!installed && !isStandalone()) deferred = event as InstallPromptEvent;
});
window.addEventListener("appinstalled", () => {
  installed = true;
  deferred = undefined;
  update(false);
});
displayMode.addEventListener("change", () => update());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export function useInstallation() {
  return useSyncExternalStore(subscribe, () => state);
}

export async function requestInstallation(): Promise<"instructions" | "handled"> {
  if (state.hidden || state.busy) return "handled";
  if (!deferred) return "instructions";
  const event = deferred;
  deferred = undefined; // The browser event is single-use, including on dismissal/error.
  update(true);
  try {
    await event.prompt();
    await event.userChoice;
    return "handled";
  } catch {
    return "instructions";
  } finally {
    update(false);
  }
}

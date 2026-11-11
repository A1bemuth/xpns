import { useEffect, useState } from "react";
export function useToast() {
  const [toast, notify] = useState("");
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => notify(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  return { toast, notify };
}

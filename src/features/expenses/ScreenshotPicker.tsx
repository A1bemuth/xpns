import { Camera, ImagePlus } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../components";
import { copyScreenshot } from "./screenshotImage";

export function ScreenshotPicker({ pick, floating = false }: { pick: (file: File | null) => void; floating?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [copying, setCopying] = useState(false);
  const open = () => {
    const element = input.current;
    if (!element || copying) return;
    // Reset on reopen so choosing the same item again still fires change.
    element.value = "";
    element.click();
  };
  return (
    <>
      <input
        ref={input}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Скриншот истории платежей Bybit"
        onChange={async (event) => {
          const element = event.currentTarget;
          const file = element.files?.[0];
          if (!file) return;
          setCopying(true);
          // Read the Photos-backed File while the picker is still mounted.
          const screenshot = await copyScreenshot(file);
          if (input.current !== element) return;
          setCopying(false);
          pick(screenshot);
        }}
      />
      {floating ? (
        <button className="fab fab-import" type="button" aria-label="Добавить из скриншота"
          title="Добавить из скриншота" disabled={copying} aria-busy={copying} onClick={open}>
          <Camera size={24} strokeWidth={1.7} aria-hidden="true" />
        </button>
      ) : (
        <Button secondary onClick={open} busy={copying}>
          <ImagePlus size={20} aria-hidden="true" />
          Добавить из скриншота
        </Button>
      )}
    </>
  );
}

import { ImagePlus } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../components";

export function ScreenshotPicker({ pick }: { pick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Скриншот истории платежей Bybit"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) pick(file);
        }}
      />
      <Button secondary onClick={() => input.current?.click()}>
        <ImagePlus size={20} aria-hidden="true" />
        Добавить из скриншота
      </Button>
    </>
  );
}

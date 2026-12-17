import { Camera, ImagePlus } from "lucide-react";
import { useRef } from "react";
import { Button } from "../../components";

export function ScreenshotPicker({ pick, floating = false }: { pick: (file: File) => void; floating?: boolean }) {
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
      {floating ? (
        <button className="fab fab-import" type="button" aria-label="Добавить из скриншота"
          title="Добавить из скриншота" onClick={() => input.current?.click()}>
          <Camera size={24} strokeWidth={1.7} aria-hidden="true" />
        </button>
      ) : (
        <Button secondary onClick={() => input.current?.click()}>
          <ImagePlus size={20} aria-hidden="true" />
          Добавить из скриншота
        </Button>
      )}
    </>
  );
}

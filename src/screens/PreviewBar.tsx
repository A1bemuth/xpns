import { ArrowLeft } from "lucide-react";
export function PreviewBar({ name }: { name: string }) {
  return (
    <aside className="preview-bar">
      <a href="#/catalog" aria-label="Вернуться в каталог">
        <ArrowLeft size={16} />
        Каталог
      </a>
      <span>{name}</span>
    </aside>
  );
}

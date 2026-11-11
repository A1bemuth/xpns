import { ArrowLeft, ArrowRight, Check, Layers } from "lucide-react";
import { catalogGroups } from "../catalog";
import { PageHeader } from "../components";
export function Catalogue() {
  return (
    <div className="screen catalogue-screen">
      <PageHeader
        title="Дизайн прототипа"
        back={() => {
          window.location.hash = "/";
        }}
        right={<Layers size={21} />}
      />
      <h1>
        Всё на своих
        <br />
        местах<span className="accent-dot">.</span>
      </h1>
      <p className="intro">
        Экраны и состояния «Вместе».
        <br />
        Каждый пример можно попробовать.
      </p>
      <div className="catalog-info">
        <Check size={20} />
        <p>
          Изолированные примеры.
          <br />
          Ваш бюджет останется прежним.
        </p>
      </div>
      {catalogGroups.map((group) => (
        <section className="catalog-group" key={group.title}>
          <h2>{group.title}</h2>
          {group.items.map(([id, name]) => (
            <a key={id} href={`#/preview/${id}`}>
              {name}
              <ArrowRight size={18} />
            </a>
          ))}
        </section>
      ))}
      <a className="catalog-return" href="#/">
        <ArrowLeft size={18} /> Вернуться в приложение
      </a>
    </div>
  );
}

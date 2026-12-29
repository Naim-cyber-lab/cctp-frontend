import { ChevronDown } from "lucide-react";
import "./category-section.css";

/** Catégorie dépliable : toute la ligne de titre est cliquable, le nombre reste visible quand elle est fermée.
 *  `actions` : menu posé dans la ligne de titre, utilisable même fermée. Le contenu fermé reste en place (masqué) : une saisie en cours n'est jamais perdue. tone : error | warn | info | ref | ok */
export function CategorySection({ id, title, count, tone = "ref", hint, icon: Icon, summary, actions, open, onToggle, hidden = false, children, ...marks }) {
  return <section className={`cat is-${tone}${open ? " is-open" : ""}${actions ? " has-actions" : ""}`} data-category={id} hidden={hidden} {...marks}>
    <h3><button type="button" className="cat-head" aria-expanded={open} data-category-toggle={id} onClick={() => onToggle(id)}>{Icon && <Icon size={19} className="cat-icon" aria-hidden="true" />}<span>{title}{summary}</span><em className={`cat-count${summary || Icon ? " is-first" : ""}`} data-category-count>{count}</em><ChevronDown size={18} aria-hidden="true" /></button></h3>{actions && <div className="cat-actions">{actions}</div>}
    <div className="cat-body" hidden={!open}>{hint && <p className="cat-hint">{hint}</p>}{children}</div>
  </section>;
}

/** Un champ rangé dans une section fermée : on l'ouvre avant d'y amener l'utilisateur. */
export const revealField = (element) => {
  for (let box = element?.closest("[data-category]"); box; box = box.parentElement?.closest("[data-category]"))
    [...box.querySelectorAll("[data-category-toggle][aria-expanded=false]")].find((toggle) => toggle.dataset.categoryToggle === box.dataset.category)?.click();
};
export function CategoryTools({ onAll, onNone }) {
  return <div className="cat-tools"><button type="button" className="link-button" data-open-all onClick={onAll}>Tout déplier</button><span aria-hidden="true">·</span><button type="button" className="link-button" data-close-all onClick={onNone}>Tout replier</button></div>;
}

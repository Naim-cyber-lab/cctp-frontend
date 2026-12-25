/** Filtre de complétude commun (DPGF, Planning, futures vues tabulaires) : « Toutes les … / À compléter N ».
 *  Même composant, même style (.pln-segmented), même emplacement : immédiatement au-dessus du tableau, aligné à gauche. Le calcul du compteur reste propre à chaque module.
 *  `prefix` garde les attributs de test historiques (data-dpgf-filter…, data-planning-filter…). */
export function CompletionFilter({ allLabel, count, value, onChange, prefix, noun = "élément", ...rest }) {
  return <div className="pln-segmented" role="tablist" aria-label="Filtre de complétude" data-completion-filter {...{ [`data-${prefix}-filters`]: "" }} {...rest}>
    <button type="button" role="tab" className={value === "all" ? "on" : ""} {...{ [`data-${prefix}-filter`]: "all" }} aria-selected={value === "all"} onClick={() => onChange("all")}>{allLabel}</button>
    <button type="button" role="tab" className={value === "todo" ? "on" : ""} {...{ [`data-${prefix}-filter`]: "todo" }} aria-selected={value === "todo"} aria-label={`À compléter, ${count} ${noun}${count > 1 ? "s" : ""}`} onClick={() => onChange("todo")}>À compléter <span className={`pln-count ${count === 0 ? "zero" : ""}`} {...{ [`data-${prefix}-todo-count`]: "" }}>{count}</span></button>
  </div>;
}

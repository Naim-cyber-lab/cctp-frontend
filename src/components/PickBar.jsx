/** Ligne au-dessus d'une liste à cocher : une consigne tant que rien n'est coché, les actions ensuite. Même place dans les deux cas, donc la liste n'est jamais recouverte ni décalée. */
export function PickBar({ count, total, hint = "Cochez les ouvrages à reprendre.", onAll, onClear, children }) {
  const many = (n) => `${n} ouvrage${n > 1 ? "s" : ""}`;
  return <div className={`pw-pickbar${count ? " is-on" : ""}`} data-pick-bar={count}>
    <span aria-live="polite" className="pw-count"><b>{count ? `${many(count)} sélectionné${count > 1 ? "s" : ""}` : many(total)}</b>{!count && <small>{hint}</small>}</span>
    {count ? <><button type="button" className="pw-clear" data-pick-clear onClick={onClear}>Tout décocher</button><span className="pw-pickbar-actions">{children}</span></> : onAll && total > 1 && <button type="button" className="pw-clear" data-pick-all onClick={onAll}>Tout cocher</button>}
  </div>;
}

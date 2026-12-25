/** LIBRARY-UX-EMPTY-STATES-01 : état vide d'une bibliothèque de règles — dit d'abord ce qui s'applique (le Standard Calepin), puis propose deux actions. */
export function StandardEmptyState({ subject, standardSelector, createSelector, onStandard, ...rest }) {
  const go = (selector, focus) => { const node = selector && document.querySelector(selector); if (!node) return; node.scrollIntoView({ behavior: "smooth", block: "center" }); if (focus) node.click(); };
  return <div className="library-empty-standard" data-library-empty {...rest} style={{ border: "1px dashed #cdd8cf", borderRadius: 12, padding: "14px 16px", background: "#f7faf8", display: "grid", gap: 6 }}>
    <b>Vous utilisez actuellement le Standard Calepin.</b>
    <span className="muted">Vous n’avez encore personnalisé aucune {subject}.</span>
    <span style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
      <button type="button" className="secondary" data-library-empty-standard onClick={() => (onStandard ? onStandard() : go(standardSelector, false))}>Découvrir les règles Standard</button>
      <button type="button" className="primary" data-library-empty-create onClick={() => go(createSelector, true)}>Créer une personnalisation</button>
    </span>
  </div>;
}

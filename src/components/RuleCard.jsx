/** LIBRARY-UX-RULE-CARD-01 : composant unique de règle de la Bibliothèque — Déclenchée par · Quand ? · Calepin fait · Résultat · Personnaliser.
 *  Les pages Faisabilité, CCTP, DPGF et Planning racontent chaque règle de la même façon ; aucune donnée technique n'est affichée. */
export function RuleCard({ name, badge = "", trigger, when, does, result, origin = "", children, dataAttrs = {}, style }) {
  const rows = [["Déclenchée par", trigger, "trigger"], ["Quand ?", when, "when"], ["Calepin fait", does, "does"], ["Résultat", result, "result"]].filter(([, value]) => value);
  return <article className="rule-card" data-rule-card {...dataAttrs} style={{ border: "1px solid #e2e6dd", borderRadius: 12, padding: 14, background: "#fff", display: "grid", gap: 6, ...style }}>
    <header style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}><h4 style={{ margin: 0 }}>{name}</h4>{(badge || origin) && <small className="muted">{[badge, origin].filter(Boolean).join(" · ")}</small>}</header>
    <dl style={{ display: "grid", gridTemplateColumns: "minmax(120px, 180px) 1fr", gap: "4px 12px", margin: 0 }}>{rows.map(([label, value, key]) => <><dt key={`${key}-t`} className="muted">{label}</dt><dd key={`${key}-d`} style={{ margin: 0 }} data-rule-card-field={key}>{value}</dd></>)}</dl>
    {children && <div className="pln-inline" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{children}</div>}
  </article>;
}

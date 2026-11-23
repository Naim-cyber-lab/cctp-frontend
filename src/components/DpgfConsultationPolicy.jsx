import { useCallback, useEffect, useState } from "react";
import { getDpgfConsultationPolicy, publishDpgfConsultationPolicy, saveDpgfConsultationPolicy } from "../api/client";

/** Bibliothèque › DPGF › Cadre de réponse des entreprises : ce que le cadre DPGF envoyé aux entreprises leur montre, leur demande ou leur autorise.
 *  Brouillon puis publication ; les consultations déjà envoyées ne changent pas. Même réglages et mêmes valeurs qu'avant (seule la présentation change) :
 *  groupes métier, choix visibles d'un coup d'œil, personnalisations repérées une à une, aperçu de ce que verra l'entreprise. */
const GROUPS = [
  { title: "Quantités", keys: ["quantity_dce", "company_quantity"] },
  { title: "Produit proposé", keys: ["brand", "product_reference"] },
  { title: "Réponse de l’entreprise", keys: ["comment"] },
  { title: "Variantes et compléments", keys: ["variants", "options", "extra_services"] },
  { title: "Planning", keys: ["planning_status"] },
];
const HELP = {
  quantity_dce: "La quantité calculée par le maître d’œuvre est-elle visible par l’entreprise ?",
  company_quantity: "L’entreprise peut-elle proposer sa propre quantité ?",
  brand: "L’entreprise doit-elle indiquer la marque du produit ?",
  product_reference: "L’entreprise doit-elle indiquer la référence du produit ?",
  comment: "L’entreprise peut-elle commenter chaque ligne ?",
  variants: "L’entreprise peut-elle proposer une solution différente de celle du DCE ?",
  options: "L’entreprise peut-elle chiffrer des options ?",
  extra_services: "L’entreprise peut-elle ajouter des prestations qui ne figurent pas au DCE ?",
  planning_status: "Quelle valeur a le planning transmis avec la consultation ?",
};

function Preview({ values }) {
  const qty = values.quantity_dce, own = values.company_quantity === "ALLOWED", brand = values.brand, ref = values.product_reference, comment = values.comment;
  const star = (v) => (v === "REQUIRED" ? " *" : "");
  const head = ["Désignation", ...(qty !== "HIDDEN" ? [`Qté DCE${qty === "CONTRACTUAL" ? " (imposée)" : " (indicative)"}`] : []), ...(own ? ["Qté entreprise"] : []), "PU HT", ...(brand !== "NOT_ASKED" ? [`Marque${star(brand)}`] : []), ...(ref !== "NOT_ASKED" ? [`Référence${star(ref)}`] : []), ...(comment !== "NOT_ASKED" ? [`Commentaire${star(comment)}`] : [])];
  const cell = { padding: "5px 8px", borderBottom: "1px solid #e8ece8", fontSize: 12 };
  const blank = <span style={{ display: "inline-block", minWidth: 54, borderBottom: "1px dashed #9aa8a0" }}>&nbsp;</span>;
  const tags = [values.variants !== "NOT_ALLOWED" && "Variantes", values.options === "ALLOWED" && "Options", values.extra_services === "ALLOWED" && "Prestations supplémentaires"].filter(Boolean);
  return <aside data-dpgf-consultation-preview style={{ border: "1px solid #dce3de", borderRadius: 12, padding: 12, background: "#fbfdfb", display: "grid", gap: 8, alignContent: "start", minWidth: 0 }}>
    <b>Aperçu côté entreprise</b>
    <small className="muted">Exemple fictif : il change dès que vous modifiez un réglage.</small>
    <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%" }}>
      <thead><tr>{head.map((h) => <th key={h} style={{ ...cell, textAlign: "left", background: "#eef3ef", whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
      <tbody><tr data-dpgf-consultation-preview-row>
        <td style={cell}>Cloison 98/48</td>
        {qty !== "HIDDEN" && <td style={cell}>125 m²</td>}
        {own && <td style={cell}>{blank}</td>}
        <td style={cell}>{blank} €</td>
        {brand !== "NOT_ASKED" && <td style={cell}>{blank}</td>}
        {ref !== "NOT_ASKED" && <td style={cell}>{blank}</td>}
        {comment !== "NOT_ASKED" && <td style={cell}>{blank}</td>}
      </tr></tbody>
    </table></div>
    <small data-dpgf-consultation-preview-extras className="muted">{tags.length ? `L’entreprise peut aussi proposer : ${tags.join(", ")}.` : "L’entreprise ne peut ajouter ni variante, ni option, ni prestation supplémentaire."}</small>
    <small className="muted">* à renseigner avant de remettre l’offre.</small>
  </aside>;
}

function Choice({ field, value, standard, onChange }) {
  return <div role="radiogroup" aria-label={field.label} style={{ display: "inline-flex", flexWrap: "wrap", gap: 4, background: "#eef3ef", padding: 3, borderRadius: 10 }}>
    {field.options.map((o) => {
      const on = o.code === value;
      return <button key={o.code} type="button" role="radio" aria-checked={on} data-dpgf-consultation-choice={o.code} onClick={() => onChange(o.code)}
        style={{ border: 0, borderRadius: 8, padding: "6px 12px", fontSize: 13, cursor: "pointer", background: on ? "#18342b" : "transparent", color: on ? "#fff" : "#2b3b34", fontWeight: on ? 700 : 500 }}>{o.label}</button>;
    })}
  </div>;
}

export function DpgfConsultationPolicy({ canPublish = true }) {
  const [data, setData] = useState(null);
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const next = await getDpgfConsultationPolicy(); setData(next); setValues(next.draft?.policy || next.effective); } catch (e) { setError(e.message || "Lecture impossible."); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (fn, done) => { setBusy(true); setError(""); setMessage(""); try { await fn(); await load(); setMessage(done); } catch (e) { setError(e.message || "Action impossible."); } finally { setBusy(false); } };
  if (!data) return error ? <p className="err" role="alert" data-dpgf-consultation-error>{error}</p> : <p className="pln-muted">Chargement…</p>;
  const saved = data.draft?.policy || data.effective;
  const changed = data.fields.some((f) => values[f.key] !== saved[f.key]);          // modifications pas encore enregistrées
  const byKey = Object.fromEntries(data.fields.map((f) => [f.key, f]));
  const current = (key) => values[key] || byKey[key].default;
  const merged = Object.fromEntries(data.fields.map((f) => [f.key, current(f.key)]));
  return <section data-dpgf-consultation-policy style={{ display: "grid", gap: 14 }}>
    <div>
      <h3 style={{ margin: "0 0 4px" }}>Cadre de réponse des entreprises</h3>
      <p className="pln-muted" style={{ margin: 0 }}>Choisissez ce que les entreprises voient et ce qu’elles doivent renseigner dans la DPGF de votre consultation. Les consultations déjà envoyées gardent leur cadre.</p>
    </div>
    <p data-dpgf-consultation-origin className="pln-muted" style={{ margin: 0 }}>{data.origin === "AGENCY" ? `Politique de votre agence en vigueur (version ${data.published.version}).` : "Standard Calepin en vigueur : vous n’avez encore rien personnalisé."}{data.draft && <> <b data-dpgf-consultation-draft>Brouillon en cours (version {data.draft.version}).</b></>}</p>
    {error && <div className="err" role="alert" data-dpgf-consultation-error>{error}</div>}
    {message && <p className="ok" role="status" data-dpgf-consultation-message>{message}</p>}
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) minmax(280px, 1fr)", gap: 16, alignItems: "start" }}>
      <div style={{ display: "grid", gap: 12 }}>
        {GROUPS.map((group) => <section key={group.title} className="card" data-dpgf-consultation-group={group.title} style={{ display: "grid", gap: 12 }}>
          <h4 style={{ margin: 0 }}>{group.title}</h4>
          {group.keys.filter((key) => byKey[key]).map((key) => {
            const field = byKey[key], value = current(key), custom = value !== data.standard[key];
            return <div key={key} data-dpgf-consultation-field={key} style={{ display: "grid", gap: 6 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}><b>{field.label}</b>
                {custom && <><small data-dpgf-consultation-custom style={{ color: "#8a5a00", fontWeight: 700 }}>Personnalisé par votre agence</small>
                  <button type="button" className="link-button" data-dpgf-consultation-restore onClick={() => setValues({ ...values, [key]: data.standard[key] })}>Restaurer le Standard</button></>}</div>
              {HELP[key] && <small className="muted">{HELP[key]}</small>}
              <Choice field={field} value={value} standard={data.standard[key]} onChange={(code) => setValues({ ...values, [key]: code })} />
            </div>;
          })}
        </section>)}
      </div>
      <div style={{ position: "sticky", top: 150 }}><Preview values={merged} /></div>
    </div>
    <div data-dpgf-consultation-footer style={{ position: "sticky", bottom: 0, zIndex: 5, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", background: "#fff", borderTop: "1px solid #dce3de", padding: "10px 4px" }}>
      <small data-dpgf-consultation-state className="muted" style={{ marginRight: "auto" }}>{changed ? "Modifications non enregistrées" : "✓ Enregistré"}</small>
      <button type="button" className="secondary" data-dpgf-consultation-cancel disabled={busy || !changed} onClick={() => setValues(saved)}>Annuler</button>
      <button type="button" className="secondary" data-dpgf-consultation-save disabled={busy || (!changed && !data.draft)} onClick={() => act(() => saveDpgfConsultationPolicy(values), "Brouillon enregistré. Publiez-le pour l’appliquer aux nouvelles consultations.")}>Enregistrer le brouillon</button>
      {canPublish && data.draft && <button type="button" className="primary" data-dpgf-consultation-publish disabled={busy || changed} title={changed ? "Enregistrez d’abord vos modifications" : undefined} onClick={() => act(() => publishDpgfConsultationPolicy(), "Cadre publié pour les nouvelles consultations. Les consultations déjà envoyées ne changent pas.")}>Publier pour mon agence</button>}
    </div>
  </section>;
}

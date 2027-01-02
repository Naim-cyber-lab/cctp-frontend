import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Eye, Layers, MessageSquareText, Package, Ruler } from "lucide-react";
import { getDpgfConsultationPolicy, publishDpgfConsultationPolicy, saveDpgfConsultationPolicy } from "../api/client";
import "./dpgf-consultation-policy.css";

/** Bibliothèque › DPGF › Cadre de réponse des entreprises : ce que le cadre DPGF envoyé aux entreprises leur montre, leur demande ou leur autorise.
 *  Brouillon puis publication ; les consultations déjà envoyées ne changent pas. Même réglages et mêmes valeurs qu'avant (seule la présentation change) :
 *  groupes métier, choix visibles d'un coup d'œil, personnalisations repérées une à une, aperçu de ce que verra l'entreprise. */
const GROUPS = [
  { title: "Quantités", icon: Ruler, keys: ["quantity_dce", "company_quantity"] },
  { title: "Produit proposé", icon: Package, keys: ["brand", "product_reference"] },
  { title: "Réponse de l’entreprise", icon: MessageSquareText, keys: ["comment"] },
  { title: "Variantes et compléments", icon: Layers, keys: ["variants", "options", "extra_services"] },
  { title: "Planning", icon: CalendarDays, keys: ["planning_status"] },
];
const HELP = {
  quantity_dce: "Quantité calculée par le maître d’œuvre.",
  company_quantity: "Quantité différente de celle du DCE.",
  variants: "Solution différente de celle du DCE.",
  extra_services: "Prestations absentes du DCE.",
  planning_status: "Valeur du planning joint à la consultation.",
};

function Preview({ values }) {
  const qty = values.quantity_dce, own = values.company_quantity === "ALLOWED";
  const star = (v) => (v === "REQUIRED" ? " *" : ""), asked = [["brand", "Marque"], ["product_reference", "Référence"], ["comment", "Commentaire"]].filter(([key]) => values[key] !== "NOT_ASKED");
  const head = ["Désignation", ...(qty !== "HIDDEN" ? [`Qté DCE${qty === "CONTRACTUAL" ? " (imposée)" : " (indicative)"}`] : []), ...(own ? ["Qté entreprise"] : []), "PU HT", ...asked.map(([key, label]) => label + star(values[key]))];
  const tags = [values.variants !== "NOT_ALLOWED" && "Variantes", values.options === "ALLOWED" && "Options", values.extra_services === "ALLOWED" && "Prestations supplémentaires"].filter(Boolean);
  return <section className="dcp-group" data-dpgf-consultation-preview><h4><Eye size={17} aria-hidden="true" /> Aperçu côté entreprise</h4>
    <div className="dcp-preview"><div className="dcp-scroll"><table>
      <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{[["Cloison 98/48", "125 m²"], ["Doublage collé 10+80", "64 m²"]].map(([name, amount], index) => <tr key={name} data-dpgf-consultation-preview-row={index}><td>{name}</td>{qty !== "HIDDEN" && <td>{amount}</td>}{own && <td><i /></td>}<td><i /> €</td>{asked.map(([key]) => <td key={key}><i /></td>)}</tr>)}</tbody>
    </table></div>
    <p data-dpgf-consultation-preview-extras>{tags.length ? `L’entreprise peut aussi proposer : ${tags.join(", ").toLowerCase()}.` : "L’entreprise ne peut ajouter ni variante, ni option, ni prestation supplémentaire."}{head.some((h) => h.endsWith("*")) && " * À renseigner avant de remettre l’offre."} Exemple fictif.</p></div>
  </section>;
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
  return <section className="dcp" data-dpgf-consultation-policy>
    <p className="dcp-state" data-dpgf-consultation-origin>{data.origin === "AGENCY" ? `Politique de votre agence en vigueur (version ${data.published.version}).` : "Standard Calepin en vigueur."} Les consultations déjà envoyées gardent leur cadre.{data.draft && <> <b data-dpgf-consultation-draft>Brouillon en cours (version {data.draft.version}).</b></>}</p>
    {error && <div className="err" role="alert" data-dpgf-consultation-error>{error}</div>}
    {message && <p className="ok" role="status" data-dpgf-consultation-message>{message}</p>}
    {GROUPS.map(({ title, icon: Icon, keys }) => <section key={title} className="dcp-group" data-dpgf-consultation-group={title}><h4><Icon size={17} aria-hidden="true" /> {title}</h4>
      {keys.filter((key) => byKey[key]).map((key) => { const field = byKey[key], value = current(key), custom = value !== data.standard[key];
        return <div key={key} className="dcp-row" data-dpgf-consultation-field={key}><div><label htmlFor={`dcp-${key}`}>{field.label}</label>{HELP[key] && <small id={`dcp-${key}-help`}>{HELP[key]}</small>}</div>
          <div className="dcp-control"><select id={`dcp-${key}`} data-dpgf-consultation-select aria-describedby={HELP[key] ? `dcp-${key}-help` : undefined} value={value} onChange={(event) => setValues({ ...values, [key]: event.target.value })}>{field.options.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}</select>
            {custom && <small><span data-dpgf-consultation-custom>Personnalisé</span> <button type="button" className="link-button" data-dpgf-consultation-restore onClick={() => setValues({ ...values, [key]: data.standard[key] })}>Restaurer le Standard</button></small>}</div></div>; })}
    </section>)}
    <Preview values={merged} />
    <div className="dcp-foot" data-dpgf-consultation-footer>
      <small data-dpgf-consultation-state>{changed ? "Modifications non enregistrées" : "✓ Enregistré"}</small>
      <button type="button" className="secondary" data-dpgf-consultation-cancel disabled={busy || !changed} onClick={() => setValues(saved)}>Annuler</button>
      <button type="button" className="secondary" data-dpgf-consultation-save disabled={busy || (!changed && !data.draft)} onClick={() => act(() => saveDpgfConsultationPolicy(values), "Brouillon enregistré. Publiez-le pour l’appliquer aux nouvelles consultations.")}>Enregistrer le brouillon</button>
      {canPublish && data.draft && <button type="button" className="primary" data-dpgf-consultation-publish disabled={busy || changed} title={changed ? "Enregistrez d’abord vos modifications" : undefined} onClick={() => act(() => publishDpgfConsultationPolicy(), "Cadre publié pour les nouvelles consultations. Les consultations déjà envoyées ne changent pas.")}>Publier pour mon agence</button>}
    </div>
  </section>;
}

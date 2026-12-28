import { useState } from "react";
import { createDpgfHistoryLine, createDpgfHistoryProject, createEstimateImport, validateEstimateImport } from "../api/client";

const UNITS = ["m²", "ml", "u", "forfait"];
const errorText = (reason) => reason?.detail?.message || reason?.message || "Une erreur est survenue";

function TypeSelect({ types, value, onChange, ...rest }) {
  return <select value={value} onChange={(event) => onChange(event.target.value)} aria-label="Type de ligne" {...rest}><option value="">Type de ligne…</option>{types.map((item) => <option key={item.code} value={item.code}>{item.designation}</option>)}</select>;
}

const emptyLine = () => ({ designation: "", canonicalLineType: "", unit: "m²", quantity: "", unitPriceHT: "", amountHT: "", priceDate: "" });
const clean = (line) => ({ ...line, quantity: line.quantity === "" ? null : Number(line.quantity), unitPriceHT: line.unitPriceHT === "" ? null : Number(line.unitPriceHT), amountHT: line.amountHT === "" ? null : Number(line.amountHT), priceDate: line.priceDate || null });

export function HistoryProjectForm({ types, onDone, onError }) {
  const [project, setProject] = useState({ name: "", priceDate: "", operationNature: "", destination: "" });
  const [lines, setLines] = useState([emptyLine()]);
  const [busy, setBusy] = useState(false);
  const set = (index, key) => (event) => setLines((current) => current.map((line, i) => (i === index ? { ...line, [key]: event.target.value } : line)));
  const save = async () => {
    setBusy(true); onError("");
    try {
      const created = await createDpgfHistoryProject({ ...project, priceDate: project.priceDate || null, operationNature: project.operationNature || null, destination: project.destination || null });
      for (const line of lines.filter((item) => item.designation.trim())) await createDpgfHistoryLine(clean(line), created.id);
      await onDone();
    } catch (reason) { onError(errorText(reason)); } finally { setBusy(false); }
  };
  return <div className="price-form" data-dpgf-project-form>
    <h3>Ancien DPGF</h3>
    <div className="price-form-grid">
      <input data-dpgf-project-name placeholder="Nom du projet" value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} />
      <input type="date" data-dpgf-project-date aria-label="Date des prix" value={project.priceDate} onChange={(e) => setProject({ ...project, priceDate: e.target.value })} />
      <input placeholder="Nature de l’opération (facultatif)" value={project.operationNature} onChange={(e) => setProject({ ...project, operationNature: e.target.value })} />
      <input placeholder="Destination (facultatif)" value={project.destination} onChange={(e) => setProject({ ...project, destination: e.target.value })} />
    </div>
    {lines.map((line, index) => <div className="price-form-grid" key={index} data-dpgf-form-line>
      <input placeholder="Désignation d’origine" value={line.designation} onChange={set(index, "designation")} data-dpgf-line-designation />
      <TypeSelect types={types} value={line.canonicalLineType} onChange={(value) => setLines((current) => current.map((item, i) => (i === index ? { ...item, canonicalLineType: value } : item)))} data-dpgf-line-type />
      <select value={line.unit} onChange={set(index, "unit")} aria-label="Unité">{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
      <input type="number" min="0" placeholder="Quantité (facultatif)" value={line.quantity} onChange={set(index, "quantity")} />
      <input type="number" min="0" step="any" placeholder="PU HT" value={line.unitPriceHT} onChange={set(index, "unitPriceHT")} data-dpgf-line-price />
      <input type="number" min="0" step="any" placeholder="Montant HT (si pas de PU)" value={line.amountHT} onChange={set(index, "amountHT")} />
    </div>)}
    <div className="price-form-actions">
      <button type="button" className="secondary" data-dpgf-more-line onClick={() => setLines((current) => [...current, emptyLine()])}>Ajouter une ligne</button>
      <button type="button" className="primary" data-dpgf-save-project disabled={busy || project.name.trim().length < 2 || !lines.some((l) => l.designation.trim())} onClick={save}>Enregistrer (les lignes restent à valider)</button>
    </div>
    <p className="muted">Vous n’avez pas à reconstituer ce que votre ancien DPGF ne contient pas : quantité, date et montant sont facultatifs.</p>
  </div>;
}

/** Import d'une estimation (XLSX / CSV) : fichier → lignes brutes + mapping PROPOSÉ → correction / validation sélective → résumé. Aucune observation n'existe avant validation ; le brut reste consultable. */
export function EstimateImport({ types, onDone, onError }) {
  const [meta, setMeta] = useState({ project_name: "", economic_date: "", department: "", city: "", region: "Normandie" });
  const [batch, setBatch] = useState(null);
  const [choice, setChoice] = useState({}); // import_line_id -> { validate, stableKey }
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const upload = async (event) => {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file) return;
    setBusy(true); onError(""); setSummary(null);
    try {
      const created = await createEstimateImport(file, meta);
      setBatch(created);
      setChoice(Object.fromEntries(created.lines.map((l) => [l.import_line_id, { validate: false, stableKey: l.canonical_stable_key || "" }])));
    } catch (reason) { onError(errorText(reason)); } finally { setBusy(false); }
  };
  const validate = async () => {
    setBusy(true); onError("");
    try {
      const decisions = batch.lines.map((l) => { const c = choice[l.import_line_id]; return c.validate ? { import_line_id: l.import_line_id, status: "VALIDATED", stableKey: c.stableKey || null } : { import_line_id: l.import_line_id, status: "PENDING" }; });
      const result = await validateEstimateImport(batch.id, decisions);
      setSummary(result);
      await onDone();
    } catch (reason) { onError(errorText(reason)); } finally { setBusy(false); }
  };
  return <div className="price-form" data-estimate-import>
    <h3>Importer une estimation</h3>
    <div className="price-form-grid">
      <input placeholder="Nom du projet (facultatif)" data-import-project value={meta.project_name} onChange={(e) => setMeta({ ...meta, project_name: e.target.value })} />
      <input type="month" aria-label="Date économique des prix" data-import-date value={meta.economic_date} onChange={(e) => setMeta({ ...meta, economic_date: e.target.value })} />
      <input placeholder="Département (ex. 14)" maxLength={3} value={meta.department} onChange={(e) => setMeta({ ...meta, department: e.target.value })} />
      <input placeholder="Ville (facultatif)" value={meta.city} onChange={(e) => setMeta({ ...meta, city: e.target.value })} />
      <label className="secondary" style={{ cursor: "pointer" }}>Choisir un fichier Excel ou CSV<input type="file" accept=".xlsx,.xlsm,.csv" data-import-file hidden onChange={upload} disabled={busy} /></label>
    </div>
    <p className="muted">Vos données restent privées : elles ne servent qu’à votre agence. Rien n’est utilisé avant que vous ne validiez chaque ligne.</p>
    {batch && !summary && <>
      {(Object.values(batch.detection || {})[0]?.ambiguous || []).length > 0 && <p className="err" role="alert" data-import-ambiguous>Colonnes ambiguës détectées ({Object.values(batch.detection)[0].ambiguous.join(", ")}) : vérifiez les valeurs avant de valider.</p>}
      <table className="devis-table" data-import-preview><thead><tr><th /><th>Ligne du fichier</th><th>Unité</th><th className="num">Qté</th><th className="num">PU HT</th><th className="num">Montant</th><th>Type de ligne proposé</th></tr></thead>
        <tbody>{batch.lines.map((l) => <tr key={l.import_line_id} data-import-line={l.import_line_id} data-match={l.match_method}>
          <td><input type="checkbox" aria-label="Valider cette ligne" data-import-validate checked={choice[l.import_line_id]?.validate || false} onChange={(e) => setChoice({ ...choice, [l.import_line_id]: { ...choice[l.import_line_id], validate: e.target.checked } })} /></td>
          <td>{l.raw_label}<small className="muted"> · {l.raw_sheet} · ligne {l.raw_row}{l.alert ? ` · ${l.alert}` : ""}</small></td><td>{l.raw_unit || "—"}</td><td className="num">{l.raw_quantity ?? "—"}</td><td className="num">{l.raw_unit_price_ht ?? "—"}</td><td className="num">{l.raw_amount_ht ?? "—"}</td>
          <td><select aria-label="Type de ligne" value={choice[l.import_line_id]?.stableKey || ""} onChange={(e) => setChoice({ ...choice, [l.import_line_id]: { ...choice[l.import_line_id], stableKey: e.target.value } })}><option value="">{l.match_method === "UNMATCHED" ? "Non reconnu — à choisir" : "—"}</option>{types.map((t) => <option key={t.code} value={t.code}>{t.designation}</option>)}</select></td></tr>)}</tbody></table>
      <div className="price-form-actions"><button type="button" className="primary" data-import-confirm disabled={busy || !Object.values(choice).some((c) => c.validate)} onClick={validate}>Valider les lignes cochées</button></div></>}
    {summary && <div className="price-message" data-import-summary role="status"><b>{summary.summary}</b>{summary.errors.length > 0 && <ul>{summary.errors.map((e) => <li key={e.import_line_id}>{e.import_line_id} : {e.message || e.code}</li>)}</ul>}</div>}
  </div>;
}

import { consultationStatusLabel, offerStatusLabel } from "../utils/statuses";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, Eye, FileDown, LoaderCircle, Send, Trash2 } from "lucide-react";
import { apiFetch } from "../api/client";
import { chapters } from "../data/chapters";
import { ConsultationOps } from "./ConsultationOps";

const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const STEPS = ["Lots", "Entreprises", "Dossier", "Date limite", "Vérification", "Envoyer"];
const toLocalInput = (iso) => { if (!iso) return ""; const d = new Date(iso); const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const lotTitle = (id) => chapters.find((item) => item.id === id)?.title || `Lot ${id}`;
const API = import.meta.env.VITE_API_URL || "/api";
/** Ouvre un document du dossier : PDF dans un nouvel onglet, autres fichiers en téléchargement. */
async function openDocument(path, name) {
  const response = await fetch(`${API}${path}`, { credentials: "include" });
  if (!response.ok) throw new Error("Impossible d'ouvrir ce document");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  if (blob.type === "application/pdf" || /\.(png|jpe?g|txt)$/i.test(name)) window.open(url, "_blank", "noopener");
  else { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const fold = (text) => String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Options à chiffrer : définies par le MOE, identiques pour toutes les entreprises du lot, figées dans l'indice du DCE. */
const QUANTITY_MODES = [
  ["PROVIDED", "Communiquées", "Les quantités du DPGF seront transmises aux entreprises."],
  ["INDICATIVE", "Indicatives", "Les quantités seront transmises comme base de consultation, avec une mention indiquant leur caractère indicatif."],
  ["COMPANY_TO_FILL", "À renseigner par l’entreprise", "Les postes et unités seront transmis, mais les entreprises devront renseigner leurs propres quantités."],
];

/** Consultation › Dossier : quantités du DPGF réellement envoyé (le DPGF interne n'est jamais modifié ; les prix du MOE ne sont jamais transmis). */
function DpgfQuantityCard({ id, data, run, onNewVersion }) {
  const mode = data.settings?.quantityDisclosureMode || "PROVIDED";
  const [preview, setPreview] = useState(null);
  const locked = data.status !== "DRAFT" && data.status !== "READY";
  useEffect(() => { apiFetch(`/consultations/${id}/dpgf-preview`).then(setPreview).catch(() => setPreview(null)); }, [id, mode, data.lots?.length, data.settings?.quantityLineOverrides]);
  const choose = (value) => run(async () => { await apiFetch(`/consultations/${id}/settings`, { method: "PUT", body: JSON.stringify({ quantityDisclosureMode: value }) }); });
  const summary = preview?.summary;
  const chooseLine = (key, value) => run(async () => {
    const current = Object.fromEntries((preview?.rows || []).filter((row) => row.override !== "INHERIT").map((row) => [row.key, row.override]));
    await apiFetch(`/consultations/${id}/settings`, { method: "PUT", body: JSON.stringify({ quantityLineOverrides: { ...current, [key]: value } }) });
  });
  const modeLabel = QUANTITY_MODES.find(([value]) => value === mode)?.[1] || "";
  const empty = preview && (summary?.lines || 0) === 0;
  return (
    <article className="consult-card" data-dpgf-quantity-card>
      <h4>{locked ? "DPGF transmise" : "Contenu de la DPGF transmise"}</h4>
      <p className="consult-hint">{locked ? "Paramètres figés à l’envoi : les entreprises ont reçu cette version. Pour les modifier, créez une nouvelle version du dossier." : "Choisissez quelles informations les entreprises recevront pour établir leur offre."}</p>
      {locked && onNewVersion && <p><button type="button" data-dpgf-new-version onClick={() => { if (window.confirm("Les entreprises ont déjà reçu la version actuelle.\n\nUne nouvelle version devra être envoyée pour que ces modifications soient prises en compte.\n\nCréer une nouvelle version du dossier ?")) onNewVersion(); }}>Créer une nouvelle version du dossier</button></p>}
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}><legend>{locked ? "Quantités" : "Que souhaitez-vous transmettre comme quantités ?"}</legend>
        <div className="consult-qty-cards" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, marginTop: 6 }}>
          {QUANTITY_MODES.map(([value, label, help]) => <label key={value} className="consult-qty-card" data-selected={mode === value ? "true" : "false"} style={{ display: "grid", gap: 4, alignContent: "start", padding: "10px 12px", border: `2px solid ${mode === value ? "#1f5a46" : "#dfe5df"}`, borderRadius: 12, background: mode === value ? "#f1f7f3" : "#fff", cursor: locked ? "default" : "pointer" }}>
            <span><input type="radio" name="quantity-mode" data-dpgf-quantity-mode={value} checked={mode === value} onChange={() => choose(value)} /> <b>{label}</b></span><small className="muted">{help}</small></label>)}
        </div>
      </fieldset>
      <p className="consult-hint" data-dpgf-private style={{ margin: "8px 0" }}>🔒 <b>Vos prix MOE restent internes.</b> Les prix unitaires, estimations et historiques de prix de votre agence ne sont jamais transmis aux entreprises.</p>
      {summary && <div data-dpgf-preview>
        <div data-dpgf-summary style={{ display: "flex", gap: 16, flexWrap: "wrap", padding: "8px 12px", background: "#f6f9f7", borderRadius: 10 }}>
          <span><b>{summary.lines}</b> poste{summary.lines > 1 ? "s" : ""}</span>
          {mode !== "COMPANY_TO_FILL" && <span><b>{summary.quantitiesGiven}</b> quantité{summary.quantitiesGiven > 1 ? "s" : ""} transmise{summary.quantitiesGiven > 1 ? "s" : ""}</span>}
          <span data-dpgf-moe-hidden>Prix MOE : masqués ✓{summary.moePricesTransmitted > 0 ? ` (${summary.moePricesTransmitted} transmis !)` : ""}</span>
          {locked && <span>Quantités : {modeLabel}</span>}</div>
        {mode !== "COMPANY_TO_FILL" && summary.quantitiesMissingInProject > 0 && <p className="warn" data-dpgf-missing>{summary.quantitiesMissingInProject} poste{summary.quantitiesMissingInProject > 1 ? "s n’ont" : " n’a"} pas de quantité : complétez le DPGF ou envoyez malgré tout.</p>}
        {preview.notice && <p className="consult-hint" data-dpgf-notice>{preview.notice}</p>}
        {empty ? <div className="consult-empty" data-dpgf-empty><b>Aucun poste DPGF à transmettre.</b><br />Ajoutez ou sélectionnez des postes avant de finaliser le dossier de consultation.</div>
          : <><h5 style={{ margin: "10px 0 4px" }}>Aperçu de la DPGF transmise</h5>
            <table className="consult-table compact"><thead><tr>{preview.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
              <tbody>{preview.rows.slice(0, 12).map((row, index) => <tr key={index}><td>{row.lot}</td><td>{row.designation}</td><td>{row.unit}</td><td data-dpgf-qty>{row.quantity ?? ""}</td><td /><td /></tr>)}</tbody></table>
            {preview.rows.length > 12 && <p className="muted">… et {preview.rows.length - 12} autres postes.</p>}</>}
        {!empty && <details data-dpgf-line-overrides><summary>Personnaliser certains postes{summary.overrides > 0 && <b data-dpgf-overrides-count style={{ marginLeft: 8 }}>{summary.overrides} exception{summary.overrides > 1 ? "s" : ""}</b>}</summary>
          <p className="consult-hint">Définir un comportement différent pour certaines lignes : quantité communiquée, indicative ou à renseigner par l’entreprise. Par défaut chaque poste suit le réglage général.</p>
          <table className="consult-table compact"><tbody>{preview.rows.map((row) => <tr key={row.key} data-dpgf-line={row.key}><td>{row.designation}</td><td>
            <select disabled={locked} value={row.override} data-dpgf-line-override aria-label={`Quantité de ${row.designation}`} onChange={(e) => chooseLine(row.key, e.target.value)}>
              <option value="INHERIT">Comme la consultation</option><option value="PROVIDED">Communiquer la quantité</option><option value="COMPANY_TO_FILL">À renseigner par l’entreprise</option></select></td></tr>)}</tbody></table></details>}
      </div>}
    </article>
  );
}

const PLANNING_STATUSES = [["INDICATIVE", "Indicatif", "Planning prévisionnel communiqué à titre indicatif."], ["TO_RESPECT", "À respecter", "Les principales échéances et contraintes indiquées doivent être prises en compte dans l’offre."],
  ["CONTRACTUAL", "Contractuel", "Le Planning constitue une pièce contractuelle selon les dispositions définies dans le marché."]];
const monthYear = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** Consultation › Dossier : Planning prévisionnel joint automatiquement (projection du Planning Calepin, figée à l'envoi). */
function PlanningCard({ id, data, run }) {
  const planning = data.planning;
  const [defaultNote, setDefaultNote] = useState("");
  if (!planning) return null;
  const mode = data.settings?.planningStatus || "INDICATIVE";
  const locked = data.status !== "DRAFT" && data.status !== "READY";
  const choose = (value) => run(async () => { await apiFetch(`/consultations/${id}/settings`, { method: "PUT", body: JSON.stringify({ planningStatus: value }) }); });
  const scope = data.settings?.planningScope || "CONSULTATION";
  const chooseScope = (value) => run(async () => { await apiFetch(`/consultations/${id}/settings`, { method: "PUT", body: JSON.stringify({ planningScope: value }) }); });
  const drop = () => run(async () => { await apiFetch(`/consultations/${id}/settings`, { method: "PUT", body: JSON.stringify({ includePlanning: false }) }); });
  return (
    <article className="consult-card" data-planning-card>
      <h4>Planning prévisionnel des travaux</h4>
      <p data-planning-version>Planning V{planning.version} · {planning.sent ? <>Figé à l’envoi (V{planning.sent.version} · {planning.sent.statusLabel})</> : "Sera figé à l’envoi"}</p>
      {planning.period && <p data-planning-period><b>Période prévisionnelle des travaux</b><br />{monthYear.format(new Date(planning.period.start))} → {monthYear.format(new Date(planning.period.finish))}{planning.months ? ` · ${planning.months} mois` : ""}</p>}
      <fieldset disabled={locked} style={{ border: 0, padding: 0 }}><legend>Statut du Planning</legend>
        {PLANNING_STATUSES.map(([value, label, help]) => <label key={value} className="inline-check" style={{ display: "block" }}>
          <input type="radio" name="planning-status" data-planning-status={value} checked={mode === value} onChange={() => choose(value)} /> <b>{label}</b><small className="muted" style={{ display: "block", marginLeft: 22 }}>{help}</small></label>)}
      </fieldset>
      <p style={{ margin: "4px 0" }}><button type="button" className="link-button" data-planning-agency-default disabled={locked} onClick={async () => { try { await apiFetch("/dpgf-consultation-policy", { method: "PUT", body: JSON.stringify({ policy: { planning_status: mode } }) }); setDefaultNote("Brouillon agence enregistré : publiez-le dans Bibliothèque › DPGF › DPGF envoyée aux entreprises pour qu’il serve aux prochaines consultations. Cette consultation ne change pas."); } catch (e) { setDefaultNote(e?.detail?.message || e?.message || "Enregistrement impossible."); } }}>Définir « {PLANNING_STATUSES.find(([v]) => v === mode)?.[1]} » comme valeur par défaut de mon agence</button>
        {defaultNote && <small className="muted" data-planning-agency-default-note style={{ display: "block" }}>{defaultNote}</small>}</p>
      <fieldset disabled={locked} style={{ border: 0, padding: 0 }} data-planning-scope-group><legend>Lots couverts par le Planning</legend>
        {[["CONSULTATION", "Uniquement les lots de cette consultation", "Joint aux entreprises du lot couvert par le Planning (recommandé)."], ["GLOBAL", "Planning global", "Joint à toutes les entreprises de la consultation, quel que soit leur lot."]].map(([value, label, help]) => <label key={value} className="inline-check" style={{ display: "block" }}>
          <input type="radio" name="planning-scope" data-planning-scope={value} checked={scope === value} onChange={() => chooseScope(value)} /> <b>{label}</b><small className="muted" style={{ display: "block", marginLeft: 22 }}>{help}</small></label>)}
      </fieldset>
      {planning.milestoneCount > 0 && <p data-planning-milestones>{planning.milestoneCount} jalon{planning.milestoneCount > 1 ? "s" : ""} mis en évidence dans le document.</p>}
      {planning.blocking.map((message) => <p key={message} className="err" role="alert" data-planning-blocking>Bloquant : {message}</p>)}
      {planning.warnings.map((warning) => <p key={warning} className="warn" data-planning-warning>À vérifier : {warning}</p>)}
      {planning.history.length > 0 && <details data-planning-history><summary>Historique des envois du Planning</summary>
        <ul>{planning.history.map((entry) => <li key={entry.revisionIndex} data-planning-history-item>Indice {entry.revisionIndex} · Planning V{entry.planningVersion} · {entry.statusLabel} · figé le {new Date(entry.frozenAt).toLocaleDateString("fr-FR")}
          {entry.companies.length ? <ul>{entry.companies.map((company) => <li key={company.name}>{company.name} a reçu Planning V{entry.planningVersion}{company.invitedAt ? ` (envoyé le ${new Date(company.invitedAt).toLocaleDateString("fr-FR")})` : ""}</li>)}</ul> : <small className="muted"> · pas encore envoyé à une entreprise</small>}</li>)}</ul></details>}
      {planning.changedSinceSent && <p className="warn" data-planning-changed>Le Planning a été modifié depuis l’envoi : les entreprises gardent la version figée. Publiez un nouvel indice pour leur transmettre la mise à jour.</p>}
      {!locked && <button type="button" className="secondary" data-planning-drop onClick={drop}>Ne pas joindre le Planning</button>}
    </article>
  );
}

/** Consultation › Vérification : ce que verra l'entreprise dans le DPGF (quantités, prix internes), lu sur l'aperçu réel. */
function DpgfVerification({ id, data }) {
  const [preview, setPreview] = useState(null);
  const mode = data.settings?.quantityDisclosureMode || "PROVIDED";
  useEffect(() => { apiFetch(`/consultations/${id}/dpgf-preview`).then(setPreview).catch(() => setPreview(null)); }, [id, mode, data.settings?.quantityLineOverrides]);
  if (!preview) return null;
  const summary = preview.summary;
  const label = { PROVIDED: "Communiquées", INDICATIVE: "Indicatives", COMPANY_TO_FILL: "À renseigner par les entreprises" }[mode];
  return <div className="consult-card" data-dpgf-verification>
    <b>DPGF</b>
    <ul>
      <li data-dpgf-verif-mode>Quantités : {label}</li>
      <li data-dpgf-verif-prices>Prix internes : Non transmis · {summary.moePricesTransmitted} prix MOE transmis</li>
      <li>{summary.lines} poste{summary.lines > 1 ? "s" : ""} transmis</li>
      {mode !== "COMPANY_TO_FILL" && <li data-dpgf-verif-given>{summary.quantitiesGiven} quantité{summary.quantitiesGiven > 1 ? "s" : ""} {mode === "INDICATIVE" ? "indicative" : "communiquée"}{summary.quantitiesGiven > 1 ? "s" : ""}</li>}
      {summary.quantitiesToFill > 0 && <li data-dpgf-verif-tofill>{summary.quantitiesToFill} quantité{summary.quantitiesToFill > 1 ? "s" : ""} à renseigner par l’entreprise</li>}
      {summary.quantitiesMissingInProject > 0 && <li className="warn" data-dpgf-verif-missing>{summary.quantitiesMissingInProject} poste{summary.quantitiesMissingInProject > 1 ? "s n’ont" : " n’a"} pas de quantité : complétez le DPGF ou envoyez malgré tout (non bloquant).</li>}
    </ul></div>;
}

function OptionsEditor({ id, data, run, onNewVersion }) {
  const [items, setItems] = useState(() => data.options || []);
  const [dirty, setDirty] = useState(false), [confirmVersion, setConfirmVersion] = useState(false);
  const change = (list) => { setItems(list); setDirty(true); };
  const patch = (i, p) => change(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const locked = data.status !== "DRAFT" && data.status !== "READY";
  const sentIndex = (data.revisions || []).find((r) => r.active)?.index;
  const lotTitle = (lotId) => data.lots.find((l) => l.lotId === lotId)?.title || "";
  const add = () => change([...items, { id: Math.random().toString(36).slice(2, 12), lotId: data.lots[0].lotId, label: "", description: "", pricingMode: "LUMP", unit: "", quantity: "", required: false }]);
  const addButton = <button type="button" data-consult-add-option disabled={!data.lots.length} onClick={add}>+ Ajouter une option</button>;
  return (
    <section className="options-editor consult-card" data-consult-options style={{ marginTop: 18, paddingTop: 14, borderTop: "2px solid #dfe5df" }}>
      <h4 style={{ margin: 0 }}>Options à chiffrer</h4>
      <p className="consult-hint">Ajoutez les prestations facultatives que les entreprises doivent chiffrer séparément de leur offre de base. Elles sont identiques pour toutes les entreprises du lot et figées dans le dossier envoyé.</p>
      {locked ? <div data-consult-options-locked>
        <p><b>{items.length} option{items.length > 1 ? "s" : ""}</b> {sentIndex ? `dans la version ${sentIndex} envoyée` : "dans la version envoyée"} — lecture seule : le dossier envoyé n’est plus modifiable.</p>
        {items.map((o, i) => <div key={o.id || i} data-consult-option-readonly style={{ padding: "6px 0" }}><b>Option {String(i + 1).padStart(2, "0")}</b> · {o.label || "Sans intitulé"}<br /><small className="muted">Lot {o.lotId}{lotTitle(o.lotId) ? ` · ${lotTitle(o.lotId)}` : ""} · {o.pricingMode === "UNIT" ? `prix unitaire × ${o.quantity ?? "?"} ${o.unit || ""}` : "prix forfaitaire"}{o.required ? " · chiffrage obligatoire" : ""}</small></div>)}
        {items.length === 0 && <p className="consult-hint">Aucune option n’a été prévue pour cette consultation.</p>}
        {confirmVersion
          ? <div role="alertdialog" data-consult-new-version-confirm style={{ padding: "10px 12px", background: "#fff7e0", border: "1px solid #ecd9a0", borderRadius: 10 }}>
            <b>Les entreprises ont déjà reçu la version {sentIndex || "précédente"}.</b>
            <p style={{ margin: "6px 0" }}>Une nouvelle version devra être envoyée pour que ces modifications soient prises en compte.</p>
            <div className="consult-buttons"><button type="button" className="primary" data-consult-new-version-go onClick={() => { setConfirmVersion(false); onNewVersion?.(); }}>Créer une nouvelle version du dossier</button><button type="button" onClick={() => setConfirmVersion(false)}>Annuler</button></div></div>
          : <div className="consult-buttons"><button type="button" data-consult-new-version onClick={() => setConfirmVersion(true)}>Créer une nouvelle version du dossier</button></div>}
      </div> : <>
        {items.map((o, i) => <div className="portal-option" key={o.id || i} data-consult-option>
          <h5 style={{ gridColumn: "1 / -1", margin: 0 }}>Option {String(i + 1).padStart(2, "0")}</h5>
          <label>Intitulé<input type="text" data-consult-option-label value={o.label} onChange={(e) => patch(i, { label: e.target.value })} /></label>
          <label>Lot<select data-consult-option-lot value={o.lotId} onChange={(e) => patch(i, { lotId: e.target.value })}>{data.lots.map((l) => <option key={l.lotId} value={l.lotId}>Lot {l.lotId} · {l.title}</option>)}</select></label>
          <label>Mode de chiffrage<select data-consult-option-mode value={o.pricingMode} onChange={(e) => patch(i, { pricingMode: e.target.value })}><option value="LUMP">Prix forfaitaire</option><option value="UNIT">Prix unitaire × quantité</option></select></label>
          {o.pricingMode === "UNIT" && <><label>Unité<input type="text" data-consult-option-unit value={o.unit || ""} onChange={(e) => patch(i, { unit: e.target.value })} /></label>
            <label>Quantité<input type="number" min="0" step=".01" data-consult-option-qty value={o.quantity ?? ""} onChange={(e) => patch(i, { quantity: e.target.value })} /></label></>}
          <label>Chiffrage obligatoire<select data-consult-option-required value={o.required ? "1" : "0"} onChange={(e) => patch(i, { required: e.target.value === "1" })}><option value="0">Non</option><option value="1">Oui</option></select></label>
          <label style={{ gridColumn: "1 / -1" }}>Description<textarea rows={2} data-consult-option-desc value={o.description || ""} onChange={(e) => patch(i, { description: e.target.value })} /></label>
          <button type="button" className="icon" aria-label="Supprimer l'option" onClick={() => change(items.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
        </div>)}
        {items.length === 0 && <p className="consult-empty" data-consult-no-option>Aucune option prévue pour cette consultation.</p>}
        <div className="consult-buttons">
          {addButton}
          {dirty && <button type="button" className="primary" data-consult-save-options onClick={() => run(async () => { const r = await apiFetch(`/consultations/${id}/options`, { method: "PUT", body: JSON.stringify({ options: items }) }); setItems(r.options); setDirty(false); })}>Enregistrer les options</button>}
        </div>
      </>}
    </section>
  );
}

/** Convention d'indice personnalisée : préfixe, séquence numérique ou alphabétique, valeur de départ, séparateur — avec aperçu avant enregistrement. */
const sequenceLabel = (p, n) => {
  if (!p || (p.kind !== "number" && p.kind !== "letters")) return null;
  const start = String(p.start || "").trim();
  let body;
  if (p.kind === "number") { if (!/^\d+$/.test(start)) return null; body = String(parseInt(start, 10) + n - 1).padStart(start.length, "0"); }
  else { if (!/^[A-Za-z]+$/.test(start)) return null; let v = 0; for (const ch of start.toUpperCase()) v = v * 26 + (ch.charCodeAt(0) - 64); v += n - 1; body = ""; while (v > 0) { const r = (v - 1) % 26; body = String.fromCharCode(65 + r) + body; v = Math.floor((v - 1) / 26); } }
  const prefix = String(p.prefix || ""); return `${prefix}${prefix ? p.separator || "" : ""}${body}`;
};
function RevisionPatternForm({ saved, onSave }) {
  const [draft, setDraft] = useState(saved || { prefix: "", kind: "number", start: "01", separator: "" });
  const [error, setError] = useState("");
  const preview = [1, 2, 3].map((n) => sequenceLabel(draft, n));
  const valid = preview.every(Boolean);
  const set = (patch) => { setError(""); setDraft({ ...draft, ...patch }); };
  const same = saved && JSON.stringify({ prefix: saved.prefix || "", kind: saved.kind, start: saved.start, separator: saved.separator || "" }) === JSON.stringify({ prefix: draft.prefix || "", kind: draft.kind, start: draft.start, separator: draft.separator || "" });
  return <div data-consult-pattern style={{ display: "grid", gap: 6, marginTop: 6 }}>
    <b>Format personnalisé</b>
    <label>Préfixe <small className="muted">(facultatif)</small><input data-pattern-prefix maxLength={12} value={draft.prefix || ""} placeholder="Ex. V, IND, REV-, DCE-" onChange={(e) => set({ prefix: e.target.value })} /></label>
    <label>Séquence<select data-pattern-kind value={draft.kind} onChange={(e) => set({ kind: e.target.value, start: e.target.value === "number" ? "01" : "A" })}><option value="number">Numérique</option><option value="letters">Lettres</option></select></label>
    <label>Valeur de départ<input data-pattern-start maxLength={6} value={draft.start || ""} placeholder={draft.kind === "number" ? "0, 1, 01, 001…" : "A"} onChange={(e) => set({ start: e.target.value })} /></label>
    <label>Séparateur <small className="muted">(facultatif)</small><select data-pattern-separator value={draft.separator || ""} onChange={(e) => set({ separator: e.target.value })}><option value="">aucun</option><option value="-">-</option><option value="_">_</option><option value=".">.</option></select></label>
    <div data-pattern-preview><small className="muted">Aperçu des prochaines versions</small><br /><b>{valid ? preview.join(" → ") : "—"}</b></div>
    {!valid && <small className="err" role="alert">Définissez votre convention personnalisée avant d’enregistrer.</small>}
    {error && <small className="err" role="alert">{error}</small>}
    <div><button type="button" className="secondary" data-pattern-save disabled={!valid || same} onClick={() => onSave({ prefix: draft.prefix || "", kind: draft.kind, start: String(draft.start).trim(), separator: draft.separator || "" })}>{same ? "Enregistré" : "Enregistrer la convention"}</button></div>
    {!saved && <small className="muted">Tant que la convention n’est pas enregistrée, la publication est bloquée : aucune version A, B, C n’est générée.</small>}
  </div>;
}

export function ConsultationDetail({ id, project, initialTab, onBack }) {
  const [data, setData] = useState(null);
  const [directory, setDirectory] = useState([]);
  const [links, setLinks] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [history, setHistory] = useState(null);
  const [opsTab, setOpsTab] = useState(initialTab || "tracking");
  const [consultMenu, setConsultMenu] = useState(false);
  const [currentOpsTab, setCurrentOpsTab] = useState(initialTab || "tracking");
  const submittedCount = (data?.companies || []).filter((company) => company.status === "SUBMITTED").length;
  // Une action principale selon l'état ; les autres (prolonger, clôturer, rouvrir, historique, annuler) sont dans •••
  const cta = !data ? null : ["PUBLISHED", "IN_PROGRESS"].includes(data.status) ? (submittedCount > 0 ? { label: "Analyser les offres", tab: "compare" } : { label: "Voir le suivi", tab: "tracking" })
    : ["CLOSED", "ANALYSIS"].includes(data.status) ? { label: "Voir l'analyse", tab: "compare" } : data.status === "AWARDED" ? { label: "Voir l'attribution", tab: "award" } : null;
  const [opsKey, setOpsKey] = useState(0);
  const [extend, setExtend] = useState(null);
  const refresh = useCallback(async () => {
    try {
      const detail = await apiFetch(`/consultations/${id}`);
      setData(detail);
    } catch (e) { setError(e.message); }
  }, [id]);
  useEffect(() => { refresh(); apiFetch("/companies").then((d) => setDirectory(d.companies)).catch(() => {}); }, [refresh]);
  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); await refresh(); } catch (e) { setError(e.message); } finally { setBusy(false); } };
  const saveSettings = (patch) => run(() => apiFetch(`/consultations/${id}/settings`, { method: "PUT", body: JSON.stringify(patch) }));
  if (!data) return <div className="quotes-loading"><LoaderCircle className="spin" /> {error || "Chargement…"}</div>;
  const editable = ["DRAFT", "READY"].includes(data.status);
  const save = (patch) => run(async () => { setData(await apiFetch(`/consultations/${id}`, { method: "PUT", body: JSON.stringify(patch) })); });
  const lotsPatch = (lots) => save({ lots });
  const currentLots = data.lots.map((l) => ({ lotId: l.lotId, estimateAmount: l.estimateAmount }));
  const toggleLot = (lotId) => lotsPatch(currentLots.some((l) => l.lotId === lotId) ? currentLots.filter((l) => l.lotId !== lotId) : [...currentLots, { lotId, estimateAmount: null }]);
  const setEstimate = (lotId, value) => lotsPatch(currentLots.map((l) => (l.lotId === lotId ? { ...l, estimateAmount: value === "" ? null : Number(value) } : l)));
  const companiesPatch = (list) => save({ companies: list.map((c) => ({ companyId: c.companyId, invitedLots: c.invitedLots })) });
  const addCompany = (companyId) => companiesPatch([...data.companies, { companyId, invitedLots: data.lots.map((l) => l.lotId) }]);
  const removeCompany = (companyId) => companiesPatch(data.companies.filter((c) => c.companyId !== companyId));
  const toggleCompanyLot = (company, lotId) => companiesPatch(data.companies.map((c) => (c.companyId === company.companyId ? { ...c, invitedLots: c.invitedLots.includes(lotId) ? c.invitedLots.filter((l) => l !== lotId) : [...c.invitedLots, lotId] } : c)));
  const setStatus = (status) => run(async () => { await apiFetch(`/consultations/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }); });
  const publish = (path) => run(async () => { const result = await apiFetch(`/consultations/${id}/${path}`, { method: "POST" }); setLinks(result.invitations); });
  const download = async (revision) => {
    const response = await fetch(`${import.meta.env.VITE_API_URL || "/api"}/consultations/${id}/dce.pdf?revision=${revision}`, { credentials: "include" });
    if (!response.ok) return setError("Impossible de générer le DCE");
    const url = URL.createObjectURL(await response.blob()); const a = document.createElement("a"); a.href = url; a.download = `DCE-${revision}.pdf`; a.click(); URL.revokeObjectURL(url);
  };
  const openHistory = async (companyId) => { try { setHistory(await apiFetch(`/companies/${companyId}/history`)); } catch (e) { setError(e.message); } };
  const projectLots = (project?.selected || data.lots.map((l) => l.lotId)).filter((lotId) => lotId && !String(lotId).startsWith("__"));
  const nextIndex = data.nextRevisionLabel ?? "A";
  const lotsWithoutEstimate = data.lots.filter((l) => !l.estimateAmount);
  const current = data.revisions.find((r) => r.active);
  const previousRevision = current && data.revisions.find((r) => r.index === current.previousIndex);
  const lotTitles = data.lots.map((l) => fold(l.title));
  const matches = (company) => company.trades.some((trade) => lotTitles.some((title) => title.includes(fold(trade)) || fold(trade).includes(title)));
  const available = directory.filter((c) => !data.companies.some((l) => l.companyId === c.id));
  const habitual = available.filter(matches);
  const others = available.filter((c) => !matches(c));
  const optionLabel = (c) => `${c.name}${c.projects ? ` — ${c.projects} projet${c.projects > 1 ? "s" : ""} précédent${c.projects > 1 ? "s" : ""}` : ""}`;
  const checks = [
    { ok: data.lots.length > 0, text: data.lots.length ? `${data.lots.length} lot${data.lots.length > 1 ? "s" : ""} consulté${data.lots.length > 1 ? "s" : ""}` : "Aucun lot sélectionné" },
    { ok: data.companies.length > 0, text: data.companies.length ? `${data.companies.length} entreprise${data.companies.length > 1 ? "s" : ""} invitée${data.companies.length > 1 ? "s" : ""}` : "Aucune entreprise sélectionnée" },
    { ok: Boolean(data.responseDeadline), text: data.responseDeadline ? `Réponse avant le ${dateTime.format(new Date(data.responseDeadline))}` : "Date limite non renseignée" },
    { ok: !lotsWithoutEstimate.length, warn: true, text: !lotsWithoutEstimate.length ? "Estimation MOE renseignée pour chaque lot (jamais visible des entreprises)" : `Estimation manquante pour : ${lotsWithoutEstimate.map((l) => `lot ${l.lotId} · ${l.title}`).join(" ; ")} (facultatif : elle sert à comparer les offres)`, lots: lotsWithoutEstimate },
    ...(data.planning?.blocking?.length ? [{ ok: false, text: `Planning : ${data.planning.blocking.join(" ")}` }] : []),
    ...(data.planning ? [{ ok: !data.planning.warnings.length, warn: true, text: data.planning.warnings.length ? `Planning : ${data.planning.warnings.join(" ")}` : `Planning V${data.planning.version} joint au dossier (${data.planning.statusLabel})` }] : []),
    { ok: data.companies.every((c) => c.email), warn: true, text: data.companies.every((c) => c.email) ? "Toutes les entreprises ont une adresse e-mail" : "Une entreprise n'a pas d'e-mail : vous devrez lui transmettre le lien vous-même" },
  ];
  const blocking = checks.slice(0, 3).some((c) => !c.ok) || Boolean(data.planning?.blocking?.length);

  return (
    <section className="consult-detail" data-consult-detail>
      <nav className="dpgf-breadcrumb consult-breadcrumb" data-consult-breadcrumb aria-label="Fil d’Ariane"><button type="button" data-breadcrumb-consultations onClick={onBack}>Consultations</button><span aria-hidden="true">/</span><b aria-current="page" data-breadcrumb-current>{data.name || "Consultation"}</b></nav>
      <div className="consult-title">
        <div><input aria-label="Nom" value={data.name} disabled={!editable} data-consult-name onChange={(e) => setData({ ...data, name: e.target.value })} onBlur={() => editable && save({ name: data.name })} /><small>{data.cctpName}{data.currentRevision ? ` · version publiée : indice ${data.currentRevision}` : ""}</small></div>
        {data.companies.length > 0 && data.companies.every((c) => c.status === "DECLINED") && !["DRAFT", "READY"].includes(data.status)
          ? <span className="consult-status s-CANCELLED" data-consult-status="ALL_DECLINED">Toutes déclinées</span>
          : <span className={`consult-status s-${data.status}`} data-consult-status={data.status}>{consultationStatusLabel(data.status, data.statusLabel)}</span>}
      </div>
      {error && <div className="quotes-error" data-consult-error>{error}</div>}

      {editable && (
        <>
          <ol className="wizard-steps" data-consult-wizard>{STEPS.map((label, index) => <li key={label}><button className={index === step ? "active" : index < step ? "done" : ""} data-wizard-step={index + 1} onClick={() => setStep(index)}><b>{index + 1}</b> {label}</button></li>)}</ol>
          <article className="consult-card" data-wizard-panel={step + 1}>
            {step === 0 && <>
              <h3>1 · Lots à consulter</h3>
              <p className="consult-hint">Les lots viennent directement de votre CCTP. L'estimation est préremplie depuis votre DPGF : elle reste <b>confidentielle</b> (jamais visible des entreprises).</p>
              <table className="consult-table compact"><thead><tr><th /><th>Lot</th><th>Estimation MOE (€ HT)</th></tr></thead><tbody>
                {projectLots.map((lotId) => { const lot = data.lots.find((l) => l.lotId === lotId); return <tr key={lotId} data-consult-lot={lotId}><td><input type="checkbox" checked={Boolean(lot)} data-consult-lot-check onChange={() => toggleLot(lotId)} /></td><td>{lotId} · {lot?.title || lotTitle(lotId)}</td><td>{lot ? <input type="number" min="0" defaultValue={lot.estimateAmount ?? ""} data-consult-estimate placeholder="—" onBlur={(e) => String(lot.estimateAmount ?? "") !== e.target.value && setEstimate(lotId, e.target.value)} /> : "—"}</td></tr>; })}
              </tbody></table>
            </>}
            {step === 1 && <>
              <h3>2 · Entreprises consultées</h3>
              <label>Ajouter depuis votre annuaire
                <select value="" data-consult-add-company onChange={(e) => e.target.value && addCompany(e.target.value)}>
                  <option value="">{available.length ? "Choisir une entreprise…" : "Annuaire vide : ajoutez des entreprises dans l'onglet Annuaire"}</option>
                  {habitual.length > 0 && <optgroup label="Mes entreprises habituelles (même corps d'état)">{habitual.map((c) => <option key={c.id} value={c.id}>{optionLabel(c)}</option>)}</optgroup>}
                  {others.length > 0 && <optgroup label="Autres entreprises de mon annuaire">{others.map((c) => <option key={c.id} value={c.id}>{optionLabel(c)}</option>)}</optgroup>}
                </select>
              </label>
              {!data.companies.length && <p className="consult-empty" data-consult-no-company>Aucune entreprise pour l'instant : choisissez-en dans votre annuaire ci-dessus.</p>}
              <table className="consult-table compact" hidden={!data.companies.length}><thead><tr><th>Entreprise</th><th>Lots invités</th><th /></tr></thead><tbody>
                {data.companies.map((c) => <tr key={c.linkId} data-consult-company={c.companyId}><td><b>{c.name}</b><small>{c.email || "pas d'e-mail"}</small></td><td>{data.lots.map((l) => <label key={l.lotId} className="inline-check"><input type="checkbox" checked={c.invitedLots.includes(l.lotId)} onChange={() => toggleCompanyLot(c, l.lotId)} /> {l.lotId}</label>)}</td><td><button className="icon" title="Voir l'historique" data-company-history onClick={() => openHistory(c.companyId)}>Historique</button><button className="icon" title="Retirer" onClick={() => removeCompany(c.companyId)}><Trash2 size={14} /></button></td></tr>)}
              </tbody></table>
            </>}
            {step === 2 && <>
              <h3>3 · Dossier envoyé</h3>
              <p className="consult-hint">À l'envoi, le dossier est <b>figé</b> en une version : une modification ultérieure du CCTP ne change jamais ce que les entreprises ont reçu. Cliquez sur un document pour le consulter.</p>
              <ul className="consult-docs" data-consult-docs>
                {data.lots.map((l) => <li key={l.lotId}><button type="button" className="doc-link" data-consult-doc={`cctp-${l.lotId}`} onClick={() => openDocument(`/consultations/${id}/dossier/cctp.pdf?lot=${l.lotId}`, `CCTP-lot-${l.lotId}.pdf`).catch((e) => setError(e.message))}><Eye size={14} /> CCTP — lot {l.lotId} · {l.title}</button></li>)}
                {data.documents.map((d) => <li key={d.name}><button type="button" className="doc-link" data-consult-doc={d.id || d.name} onClick={() => openDocument(d.name === "CCTP.pdf" ? `/consultations/${id}/dossier/cctp.pdf` : d.name === "DPGF.xlsx" ? `/consultations/${id}/dossier/dpgf.xlsx` : d.kind === "planning" ? `/consultations/${id}/dossier/planning.pdf` : `/consultations/${id}/dossier/documents/${d.id}`, d.name).catch((e) => setError(e.message))}><Eye size={14} /> {d.name}{d.size ? <small> ({Math.round(d.size / 1024)} Ko)</small> : null}</button></li>)}
              </ul>
              <PlanningCard id={id} data={data} run={run} />
              <DpgfQuantityCard id={id} data={data} run={run} onNewVersion={() => { setOpsTab("revisions"); setOpsKey((n) => n + 1); }} />
              <OptionsEditor id={id} data={data} run={run} onNewVersion={() => { setOpsTab("revisions"); setOpsKey((n) => n + 1); }} />
            </>}
            {step === 3 && <>
              <h3>4 · Date limite de remise des offres</h3>
              <label>Date et heure<input type="datetime-local" data-consult-deadline value={toLocalInput(data.responseDeadline)} onChange={(e) => e.target.value && save({ responseDeadline: new Date(e.target.value).toISOString() })} /></label>
            </>}
            {step === 4 && <>
              <h3>5 · Vérification</h3>
              <ul className="consult-checks" data-consult-checks>{checks.map((c) => <li key={c.text} className={c.ok ? "ok" : c.warn ? "warn" : "bad"}>{c.ok ? "✓" : c.warn ? "!" : "✗"} {c.text}</li>)}</ul>
              <DpgfVerification id={id} data={data} />
            </>}
            {step === 5 && <>
              <h3>6 · Envoyer</h3>
              <p data-consult-confirm>Vous allez publier la <b>première version du DCE</b> et l'envoyer à <b>{data.companies.length}</b> entreprise{data.companies.length > 1 ? "s" : ""}, avec une date limite {data.responseDeadline ? `au ${dateTime.format(new Date(data.responseDeadline))}` : "non renseignée"}.</p>
              {nextIndex ? <p className="consult-hint">Elle sera enregistrée comme <b>Indice {nextIndex}</b> afin de conserver l'historique des futurs envois. Vous n'avez rien à saisir.</p> : <p className="consult-hint err" role="alert" data-consult-pattern-missing>Définissez votre convention de numérotation personnalisée (ci-dessous) avant de publier.</p>}
              <details className="consult-help" data-consult-help><summary>Qu'est-ce qu'une version du DCE ?</summary>
                <p>Une version correspond à l'état exact du dossier transmis aux entreprises à un instant donné. Si vous modifiez ensuite le CCTP, la DPGF ou les documents de consultation, vous pourrez créer une nouvelle version afin de conserver l'historique des dossiers reçus par chaque entreprise.</p></details>
              <details className="consult-help"><summary>Numérotation des versions</summary>
                <label>Convention<select value={data.revisionConvention} data-consult-convention onChange={(e) => saveSettings({ revisionConvention: e.target.value })}><option value="letters">Lettres (A, B, C…)</option><option value="zero">Numérique depuis 0 (0, 1, 2…)</option><option value="one">Numérique depuis 1 (1, 2, 3…)</option><option value="custom">Personnalisée</option></select></label>
                {data.revisionConvention === "custom" && <RevisionPatternForm saved={data.revisionPattern} onSave={(pattern) => saveSettings({ revisionPattern: pattern })} />}</details>
              <div className="consult-buttons"><button className="primary" data-consult-publish disabled={busy || data.status !== "READY" || !nextIndex} onClick={() => publish("publish")}><Send size={15} /> Publier le dossier et inviter</button>{blocking && <span className="consult-hint">Complétez d'abord : lots, entreprises et date limite (étape 5).</span>}</div>
            </>}
            <div className="consult-buttons wizard-nav">
              <button disabled={step === 0} data-wizard-prev onClick={() => setStep(step - 1)}><ArrowLeft size={14} /> Précédent</button>
              {step < 5 && <button className="primary" data-wizard-next onClick={() => setStep(step + 1)}>Suivant <ArrowRight size={14} /></button>}
              <button className="danger" data-consult-cancel disabled={busy} onClick={() => confirm("Annuler cette consultation ?") && setStatus("CANCELLED")}>Annuler la consultation</button>
            </div>
          </article>
        </>
      )}

      {!editable && (
        <>
          {current && (
            <article className="consult-card version-bar" data-consult-version>
              <div><small>DCE actuellement publié</small><b>Indice {current.index}</b><span>Publié le {dateTime.format(new Date(current.createdAt))}{current.publishedBy ? ` par ${current.publishedBy}` : ""}</span></div>
              {previousRevision && <div><small>Version précédente</small><b>Indice {previousRevision.index}</b></div>}
              <button type="button" data-consult-history onClick={() => { setOpsTab("revisions"); setOpsKey((n) => n + 1); }}>Voir l'historique</button>
            </article>
          )}
          {["PUBLISHED", "IN_PROGRESS", "CLOSED"].includes(data.status) && (data.modifiedSinceRevision ? (
            <div className="consult-banner" data-consult-modified><div><b>Des modifications ont été apportées au projet depuis l'indice {data.currentRevision}.</b><br />Pour les transmettre aux entreprises, créez une nouvelle version du DCE. Elles travaillent toujours sur l'indice {data.currentRevision}.</div>
              <span className="banner-actions"><button type="button" className="secondary" data-consult-see-changes onClick={() => { setOpsTab("revisions"); setOpsKey((n) => n + 1); }}>Voir les modifications</button><button className="primary" data-consult-revision disabled={busy} onClick={() => { setOpsTab("revisions"); setOpsKey((n) => n + 1); }}>Créer l'indice {nextIndex}</button></span></div>
          ) : <p className="consult-hint version-ok" data-consult-uptodate>Le dossier actuellement publié est à jour.</p>)}
          <article className="consult-card ops-bar" data-consult-actions>
            <div className="ops-deadline"><small>Remise des offres avant le</small><b>{data.responseDeadline ? dateTime.format(new Date(data.responseDeadline)) : "—"}</b><span>{data.lots.map((l) => `Lot ${l.lotId}`).join(" · ")}</span></div>
            <div className="ops-summary" data-consult-summary><b>{data.companies.length} entreprise{data.companies.length > 1 ? "s" : ""} invitée{data.companies.length > 1 ? "s" : ""}</b><span>{submittedCount} offre{submittedCount > 1 ? "s" : ""} reçue{submittedCount > 1 ? "s" : ""}</span></div>
            <div className="consult-buttons ops-cta-row">
              {cta && !(["compare", "award"].includes(currentOpsTab) && cta.tab === currentOpsTab) && <button className={data.modifiedSinceRevision ? "secondary" : "primary"} data-consult-cta onClick={() => { setOpsTab(cta.tab); setOpsKey((n) => n + 1); }}>{cta.label}</button>}
              <div className="ops-more consult-more">
                <button type="button" data-consult-more aria-haspopup="menu" aria-expanded={consultMenu} aria-label="Plus d’actions" onClick={() => setConsultMenu((value) => !value)}>•••</button>
                {consultMenu && <div className="sel-bar-menu consult-more-menu" role="menu" data-consult-menu onClick={() => setConsultMenu(false)}>
                  {["PUBLISHED", "IN_PROGRESS"].includes(data.status) && <button role="menuitem" data-consult-extend disabled={busy} onClick={() => setExtend({ deadline: toLocalInput(data.responseDeadline), reopen: false })}>Prolonger la date limite</button>}
                  {["PUBLISHED", "IN_PROGRESS"].includes(data.status) && <button role="menuitem" data-consult-close disabled={busy} onClick={() => setStatus("CLOSED")}>Clôturer la remise des offres</button>}
                  {data.status === "CLOSED" && <button role="menuitem" data-consult-analysis disabled={busy} onClick={() => setStatus("ANALYSIS")}>Passer à l'analyse</button>}
                  {data.status === "ANALYSIS" && <button role="menuitem" data-consult-award disabled={busy} onClick={() => setStatus("AWARDED")}>Marquer comme attribuée</button>}
                  {["CLOSED", "ANALYSIS"].includes(data.status) && !data.awards.length && <button role="menuitem" data-consult-reopen disabled={busy} onClick={() => setExtend({ deadline: "", reopen: true })}>Rouvrir la consultation</button>}
                  <button role="menuitem" data-consult-history-menu onClick={() => { setOpsTab("revisions"); setOpsKey((n) => n + 1); }}>Historique</button>
                  {!["AWARDED", "CANCELLED"].includes(data.status) && <button role="menuitem" className="danger" data-consult-cancel disabled={busy} onClick={() => confirm("Annuler cette consultation ?") && setStatus("CANCELLED")}>Annuler</button>}
                </div>}
              </div>
            </div>
          </article>
          <ConsultationOps key={opsKey} tab={opsTab} onTabChange={setCurrentOpsTab} data={data} id={id} project={project} run={run} setLinks={setLinks} onError={setError} />
        </>
      )}

      {links.length > 0 && <article className="consult-card" data-consult-links><h3>Liens d'invitation</h3><small>Ils ont été envoyés par e-mail quand l'adresse est renseignée. Vous pouvez aussi les transmettre vous-même.</small><div className="consult-links">{links.map((l) => <div key={l.companyId}><span>{l.name} {l.emailSent ? <em className="ok">e-mail envoyé</em> : <em>e-mail non envoyé</em>}</span><code>{l.link}</code><button className="icon" onClick={() => navigator.clipboard?.writeText(l.link)}><Copy size={14} /></button></div>)}</div></article>}

      {extend && (
        <div className="consult-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setExtend(null)}>
          <div className="consult-modal" role="dialog" aria-modal="true" data-consult-extend-modal>
            <h3>{extend.reopen ? "Rouvrir la consultation" : "Prolonger la date limite"}</h3>
            <p className="consult-hint">Les liens déjà envoyés restent valables. Les entreprises qui n'ont pas remis d'offre sont prévenues par e-mail{extend.reopen ? " ; celles marquées « sans réponse » redeviennent actives" : ""}.</p>
            <label>Nouvelle date et heure limite<input type="datetime-local" data-consult-extend-input value={extend.deadline} onChange={(e) => setExtend({ ...extend, deadline: e.target.value })} /></label>
            <div className="consult-buttons"><button className="primary" data-consult-extend-confirm disabled={!extend.deadline || busy} onClick={() => run(async () => { await apiFetch(`/consultations/${id}/extend`, { method: "POST", body: JSON.stringify({ deadline: new Date(extend.deadline).toISOString(), reopen: extend.reopen }) }); setExtend(null); })}>Confirmer</button><button onClick={() => setExtend(null)}>Annuler</button></div>
          </div>
        </div>
      )}
      {history && (
        <div className="consult-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setHistory(null)}>
          <div className="consult-modal" role="dialog" aria-modal="true" data-company-history-modal>
            <h3>{history.company.name} — historique</h3>
            {!history.history.length ? <p className="consult-hint">Cette entreprise n'a pas encore été consultée.</p> : <ul className="consult-docs">{history.history.map((h) => <li key={h.consultationId}><b>{h.name}</b> · {consultationStatusLabel(h.status, h.statusLabel)} · {offerStatusLabel(h.companyStatus)} · offres remises : {h.submittedLots.join(", ") || "aucune"}</li>)}</ul>}
            <div className="consult-buttons"><button onClick={() => setHistory(null)}>Fermer</button></div>
          </div>
        </div>
      )}
    </section>
  );
}

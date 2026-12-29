import { useCallback, useEffect, useState } from "react";
import { ClipboardList, Pencil, TriangleAlert } from "lucide-react";
import { apiFetch } from "../api/client";
import { FIELD, FIELDS, NATURE, OCCUPIED, USAGE, originOf, statusOf, textOf } from "../utils/generalInfo";
import { GeneralInfoPanel, useDocumentFacts } from "./GeneralInfoPanel";
import "../general-info.css";

/** PROJECT-01 (première étape) : encart « Informations générales du projet » au-dessus des lots.
 *  La source de vérité est le cadrage de la Faisabilité : aucune copie, aucune ressaisie. Une absence de réponse n'est jamais présentée comme « Non ». */
function useProjectFacts(projectId) {
  const [project, setProject] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => apiFetch(`/cctps/${projectId}/feasibility/canonical`).then((data) => { if (live) setProject({ ...(data?.state?.project || {}), __phasing: data?.state?.scenarios?.[0]?.phasing?.required }); }).catch(() => { if (live) setProject({}); });
    load();
    window.addEventListener("calepin:feasibility-changed", load);
    return () => { live = false; window.removeEventListener("calepin:feasibility-changed", load); };
  }, [projectId]);
  return project;
}

/** PROJECT-01 §10 : contexte général du projet en tête d'un lot — lecture seule ; « Modifier » ouvre le panneau commun sans quitter le lot. */
export function ProjectContextSummary({ projectId, compact = false }) {
  const project = useProjectFacts(projectId), [editing, setEditing] = useState(false);
  if (!project) return null;
  const drivers = project.cadrage_drivers || {};
  const values = [project.location?.city ? `Commune : ${project.location.city}` : null, NATURE[project.project_nature], USAGE[drivers.building_type], OCCUPIED[project.occupied_site]].filter(Boolean);   // 1030 : commune venue des documents
  if (project.__phasing === "TRUE") values.push("Phasage particulier");
  const panel = editing && <GeneralInfoPanel projectId={projectId} onClose={() => setEditing(false)} />;
  if (compact) return <small className="pl-context" data-project-context>{values.length ? <span data-project-context-values>{values.join(" · ")}</span> : <span data-project-context-empty>Informations générales du projet non renseignées</span>} <button type="button" className="link-button" data-project-context-open onClick={() => setEditing(true)}>Modifier</button>{panel}</small>;
  return <section data-project-context style={{ border: "1px solid var(--line, #dde3df)", borderRadius: 10, padding: "8px 12px", margin: "8px 0", display: "grid", gap: 4 }}>
    <b>Contexte général du projet</b>
    {values.length ? <span data-project-context-values>{values.join(" · ")}</span> : <small data-project-context-empty>Les informations générales du projet ne sont pas encore renseignées. Elles sont communes à tous les lots.</small>}
    <div><button type="button" className="link-button" data-project-context-open onClick={() => setEditing(true)}>Modifier les informations générales</button></div>{panel}
  </section>;
}

/** Ticket 990 : migration des projets existants. Ce qui est sans ambiguïté (valeur projet existante, copies de lot identiques) est réglé en silence côté serveur ;
 *  seul un vrai conflit est présenté au MOE : il confirme la valeur projet, les copies de lot sont alors supprimées. Jamais de choix silencieux entre deux valeurs. */
function ContextMigration({ projectId }) {
  const [state, setState] = useState(null), [choices, setChoices] = useState({}), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const url = `/cctps/${projectId}/project-context/migration`;
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        let status = await apiFetch(url);
        if (status.settleable?.length && status.hasFeasibility) { try { status = await apiFetch(url, { method: "POST", body: JSON.stringify({ choices: {} }) }); if (status.settled?.length) window.dispatchEvent(new CustomEvent("calepin:feasibility-changed")); } catch { /* lecture seule : on garde l'état lu */ } }
        if (live) setState(status);
      } catch { /* l'encart reste sans bandeau */ }
    })();
    return () => { live = false; };
  }, [url]);
  const pending = (state?.items || []).filter((item) => state.pending?.includes(item.concept));
  if (!pending.length) return null;
  const confirm = async () => {
    setBusy(true); setError("");
    try {
      if (!state.hasFeasibility) await apiFetch(`/cctps/${projectId}/feasibility`, { method: "POST" });
      const result = await apiFetch(url, { method: "POST", body: JSON.stringify({ choices: Object.fromEntries(Object.entries(choices).filter(([, value]) => value)) }) });
      setState(result); window.dispatchEvent(new CustomEvent("calepin:feasibility-changed"));
    } catch (e) { setError(String(e?.message || "Enregistrement impossible.")); } finally { setBusy(false); }
  };
  return <div className="gi-migration" data-context-migration role="status">
    <b>Plusieurs réponses différentes ont été trouvées pour cette information. Merci de confirmer la valeur projet.</b>
    {pending.map((item) => <div key={item.concept} className="gi-migration-row" data-context-migration-item={item.concept}>
      <span><b>{item.label}</b><small>{item.copies.map((copy) => `Lot ${copy.lot} : ${copy.value}`).join(" · ")}</small></span>
      <select value={choices[item.concept] || ""} data-context-migration-choice={item.concept} onChange={(event) => setChoices((current) => ({ ...current, [item.concept]: event.target.value }))} aria-label={`Valeur projet : ${item.label}`}>
        <option value="">Choisir la valeur du projet…</option>{item.choices.map((choice) => <option key={choice.code} value={choice.code}>{choice.label}</option>)}
      </select>
    </div>)}
    {error && <p className="gi-error" role="alert">{error}</p>}
    <button type="button" className="gi-btn" data-context-migration-confirm disabled={busy || !Object.values(choices).some(Boolean)} onClick={confirm}>Confirmer la valeur projet</button>
  </div>;
}

const CARD = ["nature", "usage", "occupied", "phasing", "surface", "levels"];
const SHARED_BY_LOTS = ["nature", "usage", "occupied", "phases", "constraints"];   // reprises dans le questionnaire et la rédaction de chaque lot
const names = (keys) => keys.map((key) => FIELD[key].label.toLowerCase()).join(", ");

/** PROJ-UX-01 : fiche compacte des données communes du projet, au-dessus des lots. Elle lit le cadrage de faisabilité ; « Modifier » ouvre le panneau latéral. */
export function ProjectGeneralInfo({ projectId, onOpen, readOnly = false, writtenLots = [], onOpenLot }) {
  const [data, setData] = useState(null), [editing, setEditing] = useState(null), [saved, setSaved] = useState(null);
  const { facts, documents } = useDocumentFacts(projectId);
  useEffect(() => {
    let live = true;
    const load = () => apiFetch(`/cctps/${projectId}/feasibility/canonical`).then((found) => { if (live) setData({ state: found?.state || {}, conflicts: (found?.generalConflicts || []).map((one) => ({ ...one, text: one.text.replace("le résumé du programme", "la description de l’opération") })) }); }).catch(() => { if (live) setData({ state: {}, conflicts: [] }); });
    load();
    window.addEventListener("calepin:feasibility-changed", load);
    return () => { live = false; window.removeEventListener("calepin:feasibility-changed", load); };
  }, [projectId]);
  useEffect(() => { const open = (event) => setEditing({ field: event.detail?.field || null }); window.addEventListener("calepin:edit-general-info", open); return () => window.removeEventListener("calepin:edit-general-info", open); }, []);
  const close = useCallback(() => setEditing(null), []);
  if (!data) return null;
  const { state, conflicts } = data, status = statusOf(state, conflicts), done = FIELDS.filter((field) => field.essential && field.read(state) != null).length;
  const values = Object.fromEntries(FIELDS.map((field) => [field.key, field.read(state)])), blank = done === 0 && !values.description;
  const origin = (key) => originOf(FIELD[key], values[key], facts, documents);
  const cell = (key) => {
    const field = FIELD[key], text = textOf(field, values[key]), from = origin(key);
    return <div key={key} data-gi-value={key}><dt>{field.label}</dt><dd className={text ? "" : field.essential ? "is-todo" : "is-none"}>{text || (from?.kind === "PENDING" ? "À confirmer" : field.essential ? "À confirmer" : field.none || "Non renseigné")}{["DOCUMENT", "PENDING"].includes(from?.kind) && <small>{from.kind === "PENDING" ? `« ${from.fact.value_label} » lu dans un document` : "Issu d’un document"}</small>}</dd></div>;
  };
  const extras = [values.city && `Commune : ${values.city}`, values.phasing === "TRUE" && values.phases.length && `${values.phases.length} phase${values.phases.length > 1 ? "s" : ""}`, values.constraints.length && `${values.constraints.length} contrainte${values.constraints.length > 1 ? "s" : ""}`].filter(Boolean);
  const touched = saved ? saved.filter((key) => SHARED_BY_LOTS.includes(key)) : [];
  return <section className="project-general-info gi-card" data-project-general-info data-general-info-done={done} data-general-info-status={status.code}>
    <header className="gi-head">
      <span className="gi-icon" aria-hidden="true"><ClipboardList size={20} /></span>
      <div><h3>Informations générales du projet</h3><p>Communes à tous les lots</p></div>
      <span className={`gi-badge is-${status.code.toLowerCase()}`} data-general-info-count>{status.text}</span>
    </header>
    <ContextMigration projectId={projectId} />
    {blank ? <p className="gi-empty" data-general-info-empty>Renseignez-les une seule fois : tous les lots les reprennent. Vous pouvez aussi rédiger sans attendre.</p>
      : <><dl className="gi-values" data-general-info-summary>{CARD.map(cell)}</dl>
        {values.description && <div className="gi-text" data-gi-value="description"><b>Description de l’opération</b><p>{values.description}</p></div>}
        {extras.length > 0 && <p className="gi-extras" data-general-info-extras>{extras.join(" · ")}</p>}</>}
    {conflicts.length > 0 && <div className="gi-warn" data-general-info-conflict role="status"><TriangleAlert size={18} aria-hidden="true" /><p><b>Incohérence possible.</b> {conflicts[0].text} Rien n’a été changé.</p>{!readOnly && <button type="button" data-general-info-conflict-check onClick={() => setEditing({ field: "nature" })}>Vérifier</button>}</div>}
    {saved && <div className="gi-saved" data-general-info-saved role="status"><p><b>Modification enregistrée.</b> {touched.length ? `Les lots et la faisabilité utilisent maintenant la nouvelle valeur (${names(touched)}).` : "La faisabilité utilise maintenant la nouvelle valeur."} {touched.length > 0 && writtenLots.length > 0 ? "Les textes déjà rédigés n’ont pas été modifiés. À relire :" : ""}</p>
      {touched.length > 0 && writtenLots.length > 0 && <ul>{writtenLots.map((lot) => <li key={lot.id}><button type="button" data-general-info-lot={lot.id} onClick={() => onOpenLot?.(lot.id)}>{lot.title}</button></li>)}</ul>}
      <button type="button" className="gi-saved-close" data-general-info-saved-close onClick={() => setSaved(null)}>Compris</button></div>}
    <div className="gi-actions">{(!readOnly || !blank) && <button type="button" className="gi-btn secondary" data-general-info-edit onClick={() => setEditing({ field: null })}>{readOnly ? "Consulter" : <><Pencil size={16} aria-hidden="true" /> {blank ? "Renseigner" : "Modifier"}</>}</button>}<button type="button" className="gi-btn link" data-general-info-open onClick={() => onOpen?.((status.missing[0] || FIELD.nature).fieldKey)}>Ouvrir dans le cadrage de faisabilité</button></div>
    {editing && <GeneralInfoPanel key={editing.field || "all"} projectId={projectId} focus={editing.field} readOnly={readOnly} conflicts={conflicts} onClose={close} onSaved={setSaved} />}
  </section>;
}

const Q_NATURE = { NEW_BUILD: "Neuf", RENOVATION: "Rénovation", EXTENSION: "Extension", RESTRUCTURING: "Extension + rénovation", MIXED: "Extension + rénovation" };
const Q_USAGE = { HOUSING_INDIVIDUAL: "Logement", HOUSING_COLLECTIVE: "Logement", OFFICE: "Bureaux", EDUCATION: "Enseignement / ERP", HEALTHCARE: "Santé", CULTURAL: "Culture", SPORTS: "Autre", OTHER: "Autre" };

/** Ticket 991 : les réponses « projet » du questionnaire lot (Q-P01 nature, Q-P02 destination, Q-P03 occupation, Q-P16 phases) sont déduites des Informations générales — source unique, jamais redemandées. Une valeur absente ou « À confirmer » n'est pas héritée (le lot peut alors la demander). */
/** Ticket 990 : ces questions projet ne sont JAMAIS posées dans un lot (même sans réponse globale) ; les règles métier les lisent via les réponses héritées. */
export const PROJECT_GLOBAL_QUESTION_IDS = new Set(["Q-P01", "Q-P02", "Q-P03", "Q-P04", "Q-P16"]);
export function inheritedProjectAnswers(state) {
  const project = state?.project || {}, drivers = project.cadrage_drivers || {}, phasing = (state?.scenarios || [])[0]?.phasing || {};
  const out = {};
  if (Q_NATURE[project.project_nature]) out["Q-P01"] = Q_NATURE[project.project_nature];
  if (Q_USAGE[drivers.building_type]) out["Q-P02"] = Q_USAGE[drivers.building_type];
  if (project.occupied_site === "TRUE") out["Q-P03"] = "Oui";
  else if (project.occupied_site === "FALSE") out["Q-P03"] = "Non";
  if ((phasing.phases || []).length) out["Q-P16"] = phasing.phases.join("\n");
  const constraints = ((state?.site_and_regulatory || {}).operational_constraints || []).filter(Boolean);
  if (constraints.length) out["Q-P04"] = constraints.join("\n");
  return out;
}

export function useInheritedProjectAnswers(projectId) {
  const [answers, setAnswers] = useState({});
  useEffect(() => {
    if (!projectId) return undefined;
    let live = true;
    const load = () => apiFetch(`/cctps/${projectId}/feasibility/canonical`).then((data) => { if (live) setAnswers(inheritedProjectAnswers(data?.state)); }).catch(() => { if (live) setAnswers({}); });
    load();
    window.addEventListener("calepin:feasibility-changed", load);
    return () => { live = false; window.removeEventListener("calepin:feasibility-changed", load); };
  }, [projectId]);
  return answers;
}

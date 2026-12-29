import { useEffect, useState } from "react";
import { Check, Circle, ClipboardList } from "lucide-react";
import { apiFetch } from "../api/client";
import { NumberInput } from "./NumberInput";
import "../general-info.css";

const NATURE = { NEW_BUILD: "Construction neuve", RENOVATION: "Rénovation", EXTENSION: "Extension", RESTRUCTURING: "Restructuration", MIXED: "Opération mixte" };
const USAGE = { HOUSING_INDIVIDUAL: "Maison individuelle", HOUSING_COLLECTIVE: "Logement collectif", OFFICE: "Bureaux", EDUCATION: "Enseignement", HEALTHCARE: "Santé", CULTURAL: "Culture", SPORTS: "Sport", OTHER: "Autre" };
const OCCUPIED = { TRUE: "Site occupé", FALSE: "Site non occupé" };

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

/** PROJECT-01 §10 : contexte général du projet en tête d'un lot — lecture seule (jamais de copie locale du formulaire) ; « Voir les informations générales » ramène à la fiche projet. */
export function ProjectContextSummary({ projectId, compact = false }) {
  const project = useProjectFacts(projectId);
  if (!project) return null;
  const drivers = project.cadrage_drivers || {};
  const values = [project.location?.city ? `Commune : ${project.location.city}` : null, NATURE[project.project_nature], USAGE[drivers.building_type], OCCUPIED[project.occupied_site]].filter(Boolean);   // 1030 : commune venue des documents
  if (project.__phasing === "TRUE") values.push("Phasage particulier");
  if (compact) return <small className="pl-context" data-project-context>{values.length ? <span data-project-context-values>{values.join(" · ")}</span> : <span data-project-context-empty>Informations générales du projet non renseignées</span>} <button type="button" className="link-button" data-project-context-open onClick={() => window.dispatchEvent(new CustomEvent("calepin:open-general-info"))}>Modifier</button></small>;
  return <section data-project-context style={{ border: "1px solid var(--line, #dde3df)", borderRadius: 10, padding: "8px 12px", margin: "8px 0", display: "grid", gap: 4 }}>
    <b>Contexte général du projet</b>
    {values.length ? <span data-project-context-values>{values.join(" · ")}</span> : <small data-project-context-empty>Les informations générales du projet ne sont pas encore renseignées. Elles sont communes à tous les lots.</small>}
    <div><button type="button" className="link-button" data-project-context-open onClick={() => window.dispatchEvent(new CustomEvent("calepin:open-general-info"))}>Modifier les informations générales</button></div>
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

export function ProjectGeneralInfo({ projectId, onOpen }) {
  const [project, setProject] = useState(null), [editing, setEditing] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => apiFetch(`/cctps/${projectId}/feasibility/canonical`).then((data) => { if (live) setProject(data?.state?.project || {}); }).catch(() => { if (live) setProject({}); });
    load();
    window.addEventListener("calepin:feasibility-changed", load);
    return () => { live = false; window.removeEventListener("calepin:feasibility-changed", load); };
  }, [projectId]);
  if (!project) return null;
  const drivers = project.cadrage_drivers || {};
  const items = [
    { key: "nature", label: "Nature de l’opération", value: NATURE[project.project_nature] },
    { key: "usage", label: "Destination du bâtiment", value: USAGE[drivers.building_type] },
    { key: "occupied", label: "Occupation pendant les travaux", value: OCCUPIED[project.occupied_site] },
    { key: "description", label: "Description de l’opération", value: String(project.programme_summary || "").trim() ? "Renseignée" : "" },
  ];
  const done = items.filter((item) => item.value).length;
  const missing = items.length - done;
  return <section className="project-general-info gi-card" data-project-general-info data-general-info-done={done}>
    <header className="gi-head">
      <span className="gi-icon" aria-hidden="true"><ClipboardList size={20} /></span>
      <div>
        <h3>Informations générales du projet</h3>
        <p>Ces informations sont communes à tous les lots et ne seront demandées qu’une seule fois.</p>
      </div>
    </header>
    <div className="gi-progress">
      <span className={`gi-badge ${missing === 0 ? "is-complete" : ""}`} data-general-info-count>{missing === 0 ? <Check size={13} /> : <Circle size={11} />}{done} / {items.length} renseignée{done > 1 ? "s" : ""}</span>
      <span className="gi-bar" aria-hidden="true"><i style={{ width: `${(done / items.length) * 100}%` }} /></span>
      {missing > 0 && <span>{missing} information{missing > 1 ? "s" : ""} à compléter</span>}
    </div>
    <ContextMigration projectId={projectId} />
    {!editing && done === 0 && <span data-general-info-empty hidden />}
    {!editing && done > 0 && <p className="gi-summary" data-general-info-summary>{items.filter((item) => item.value).map((item) => item.key === "description" ? "Description renseignée" : item.value).join(" · ")}</p>}
    {editing ? <GeneralInfoEditor projectId={projectId} onClose={() => setEditing(false)} /> : <div className="gi-actions" style={{ borderTop: 0, paddingTop: 0, marginTop: 0 }}><button type="button" className="gi-btn secondary" data-general-info-edit onClick={() => setEditing(true)}>{done === 0 ? "Renseigner les généralités" : "Modifier"}</button><button type="button" className="gi-btn link" data-general-info-open onClick={onOpen}>Ouvrir dans la Faisabilité</button></div>}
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

const TRI = { TRUE: "Oui", FALSE: "Non", UNKNOWN: "À confirmer" };

/** PROJECT-01 : édition directe des généralités dans l'encart. Une seule donnée métier (celle du cadrage de Faisabilité) : on relit l'état canonique, on modifie le champ, on enregistre ; UNKNOWN reste « À confirmer », jamais « Non ». */
function GeneralInfoEditor({ projectId, onClose }) {
  const [state, setState] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const url = `/cctps/${projectId}/feasibility/canonical`;
    // Projet sans étude de faisabilité (404) : on crée l'étude vide, puis on relit — l'utilisateur n'a rien à faire (ticket 988).
    apiFetch(url).catch(async () => { await apiFetch(`/cctps/${projectId}/feasibility`, { method: "POST" }); return apiFetch(url); })
      .then((data) => { if (alive) setState(data?.state || null); })
      .catch(() => { if (alive) setError("Impossible de charger les informations générales."); });
    return () => { alive = false; };
  }, [projectId]);
  if (!state) return error ? <p className="gi-error" role="alert">{error}</p> : <p className="gi-summary">Chargement…</p>;
  const project = state.project || {}, drivers = project.cadrage_drivers || {}, scenario = (state.scenarios || [])[0];
  const edit = (mutate) => setState((current) => { const next = structuredClone(current); mutate(next); return next; });
  const save = async () => {
    setBusy(true); setError("");
    try { await apiFetch(`/cctps/${projectId}/feasibility/canonical`, { method: "PUT", body: JSON.stringify({ state }) }); window.dispatchEvent(new CustomEvent("calepin:feasibility-changed")); onClose(); }
    catch (e) { setError(String(e?.message || "Enregistrement impossible.")); } finally { setBusy(false); }
  };
  const constraints = ((state.site_and_regulatory || {}).operational_constraints || []).join("\n");
  const cls = (v) => (!v || v === "UNKNOWN" ? "is-unknown" : "");
  return <form data-general-info-editor onSubmit={(event) => { event.preventDefault(); save(); }} style={{ display: "grid", gap: 18 }}>
    <div className="gi-grid">
    <label className="gi-field"><span>Nature de l’opération</span><select className={cls(project.project_nature)} data-gi-field="nature" value={project.project_nature || "UNKNOWN"} onChange={(e) => edit((s2) => { s2.project.project_nature = e.target.value; })}>{Object.entries({ ...NATURE, UNKNOWN: "À confirmer" }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <label className="gi-field"><span>Destination du bâtiment</span><select className={cls(drivers.building_type)} data-gi-field="usage" value={drivers.building_type || "UNKNOWN"} onChange={(e) => edit((s2) => { s2.project.cadrage_drivers = { ...(s2.project.cadrage_drivers || {}), building_type: e.target.value }; })}>{Object.entries({ ...USAGE, UNKNOWN: "À confirmer" }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    <label className="gi-field"><span>Site occupé pendant les travaux</span><select className={cls(project.occupied_site)} data-gi-field="occupied" value={project.occupied_site || "UNKNOWN"} onChange={(e) => edit((s2) => { s2.project.occupied_site = e.target.value; })}>{Object.entries(TRI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
    {scenario && <label className="gi-field"><span>Phasage particulier requis</span><select className={cls(scenario.phasing?.required)} data-gi-field="phasing" value={scenario.phasing?.required || "UNKNOWN"} onChange={(e) => edit((s2) => { s2.scenarios[0].phasing = { ...(s2.scenarios[0].phasing || {}), required: e.target.value }; })}>{Object.entries(TRI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
    <label className="gi-field"><span>Surface du projet</span><NumberInput data-gi-field="surface" suffix="m²" placeholder="Ex. 800" value={drivers.areas?.affected_floor_area_m2 ?? null} error={drivers.areas?.affected_floor_area_m2 === 0 ? "La surface doit être supérieure à 0." : ""} onChange={(n) => edit((s2) => { const d = s2.project.cadrage_drivers || {}; s2.project.cadrage_drivers = { ...d, areas: { ...(d.areas || {}), affected_floor_area_m2: n } }; })} /></label>
    <label className="gi-field"><span>Nombre de niveaux</span><NumberInput data-gi-field="levels" integer placeholder="Ex. 3" value={drivers.levels ?? null} onChange={(n) => edit((s2) => { s2.project.cadrage_drivers = { ...(s2.project.cadrage_drivers || {}), levels: n }; })} /></label>
    {scenario && <label className="gi-field full"><span>Phases principales du projet<small>Une phase par ligne — communes à tous les lots</small></span><textarea data-gi-field="phases" rows={3} value={(scenario.phasing?.phases || []).join("\n")} onChange={(e) => edit((s2) => { s2.scenarios[0].phasing = { ...(s2.scenarios[0].phasing || {}), phases: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean) }; })} /></label>}
    <label className="gi-field full"><span>Description de l’opération</span><textarea data-gi-field="description" rows={4} value={project.programme_summary || ""} onChange={(e) => edit((s2) => { s2.project.programme_summary = e.target.value || null; })} /></label>
    <label className="gi-field full"><span>Contraintes et conditions d’intervention<small>Une contrainte par ligne</small></span><textarea data-gi-field="constraints" rows={4} value={constraints} onChange={(e) => edit((s2) => { s2.site_and_regulatory = { ...(s2.site_and_regulatory || {}), operational_constraints: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean) }; })} /></label>
    </div>
    {error && <p className="gi-error" role="alert">{error}</p>}
    <div className="gi-actions"><button type="submit" className="gi-btn primary" disabled={busy} data-gi-save>{busy ? "Enregistrement…" : "Enregistrer"}</button><button type="button" className="gi-btn secondary" data-gi-cancel onClick={onClose}>Annuler</button></div>
  </form>;
}

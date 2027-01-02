import { useEffect, useState } from "react";
import { CircleCheck, CircleX } from "lucide-react";
import { apiFetch } from "../api/client";
import { isAlways, publishRule, ready } from "../utils/ruleConditions";
import { ConditionEditor } from "./ConditionEditor";
import { LibDrawer } from "./LibDrawer";

const errorText = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";
const send = (path, method, body) => apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const MODES = [["manual", "Ajout manuel", "Vous le choisissez dans chaque projet."], ["always", "Toujours inclus", "Il apparaît dans chaque étude, dès que le cadrage est commencé."], ["auto", "Automatique selon le cadrage", "Il apparaît quand les conditions sont remplies."]];
const PRIORITIES = [["TO_CONFIRM", "Normale"], ["IMPORTANT", "Importante"], ["CRITICAL", "Critique"]];
const TYPES = [["STUDY", "Étude ou vérification"], ["DOCUMENT", "Document à obtenir"], ["VALIDATION", "Décision ou confirmation"], ["ACTION", "Action à mener"], ["INVESTIGATION", "Investigation"], ["VISIT", "Visite"], ["QUOTE", "Devis à demander"], ["OTHER", "Autre"]];
const VERSION = { DRAFT: "brouillon", PUBLISHED: "active", ARCHIVED: "ancienne" };
export const EMPTY_POINT = { title: "", description: "", impact: "", action: "", category: "TECHNICAL", itemType: "STUDY", source: "" };
const NONE = { operator: "AND", children: [] };

/** Une règle se modifie ici quand elle ne fait que créer un point ; sinon elle reste dans « Règles métier ». */
export const isPointRule = (rule) => rule.mode !== "DISABLE" && (rule.actions || []).length === 1 && ["ADD_STUDY_OR_ACTION", "ADD_POINT_TO_SECURE"].includes(rule.actions[0].type);

function initial({ point, rule, base }, categoryOf) {
  if (point) return { ...EMPTY_POINT, ...point, mode: "manual", priority: "IMPORTANT", conditions: NONE };
  if (rule) { const action = rule.actions[0];
    return { title: action.label || "", description: action.purpose || rule.description || "", impact: action.impact || "", action: action.expected || "", category: action.category || "TECHNICAL", itemType: action.type === "ADD_POINT_TO_SECURE" ? "ACTION" : action.item_type || "STUDY", source: "", mode: isAlways(rule.conditions) ? "always" : "auto", priority: action.point_priority || "TO_CONFIRM", conditions: isAlways(rule.conditions) ? NONE : rule.conditions }; }
  return { ...EMPTY_POINT, title: base.effects.points[0], description: base.point?.description || "", itemType: base.point?.itemType || "STUDY", category: categoryOf(base), mode: "auto", priority: base.sensitive ? "IMPORTANT" : "TO_CONFIRM", conditions: base.structured || NONE };
}

function Rows({ rows }) {
  return <ul>{rows.map((row, index) => <li key={index} className={row.met ? "is-met" : "is-missing"} data-simulation-row={row.met ? "met" : "missing"}><span>{row.met ? <CircleCheck size={17} aria-label="Remplie" /> : <CircleX size={17} aria-label="Non remplie" />}{row.children ? (row.operator === "OR" ? "Au moins une de ces conditions" : "Toutes ces conditions") : <span>{row.text}<br /><small>Dans le projet : {row.answer}</small></span>}</span>{row.children && <Rows rows={row.children} />}</li>)}</ul>;
}

/** « Tester sur un projet » : les conditions en cours de saisie, calculées par le moteur sur le cadrage réel. Rien n'est enregistré. */
function Simulation({ conditions, usable }) {
  const [projects, setProjects] = useState([]), [project, setProject] = useState(""), [result, setResult] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const key = JSON.stringify(conditions);
  useEffect(() => { apiFetch("/cctps?summary=true").then((list) => setProjects(Array.isArray(list) ? list : list.items || [])).catch(() => setError("La liste des projets n’a pas pu être chargée.")); }, []);
  useEffect(() => { setResult(null); }, [key, project]);
  const run = async () => { setBusy(true); setError(""); try { setResult(await send("/feasibility-rules/simulate", "POST", { cctpId: project, conditions })); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  return <section className="pr-block" data-point-simulation><h3>Tester avant d’activer</h3>
    <label>Projet<select data-simulation-project value={project} onChange={(event) => setProject(event.target.value)}><option value="">{projects.length ? "Choisir un projet" : "Aucun projet"}</option>{projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select></label>
    <div className="lib-actions"><button type="button" data-simulation-run disabled={!project || !usable || busy} onClick={run}>{busy ? "Test en cours…" : "Tester sur ce projet"}</button>{!usable && <small className="lib-hint">Complétez d’abord les conditions.</small>}</div>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {result && <div className="pr-result" data-simulation-result={result.triggered ? "triggered" : "silent"} aria-live="polite"><b>{result.project}</b>
      {!result.started ? <p>Le cadrage de ce projet n’est pas commencé : aucun point automatique n’y apparaît encore.</p> : <>{result.always ? <p>Aucune condition : ce point est toujours inclus.</p> : <Rows rows={result.rows} />}
        <p><span className={`lib-status ${result.triggered ? "is-ok" : "is-warn"}`}>{result.triggered ? "Le point serait automatiquement déclenché" : "Le point ne serait pas déclenché"}</span></p></>}
      <small>Simulation : le projet n’est pas modifié.</small></div>}
  </section>;
}

/** Création ou modification d'un point de vigilance. Un point automatique est une règle de faisabilité : la même que dans « Règles métier ». */
export function PointRuleSheet({ point, rule, base, categories, categoryOf, vocabulary, canEdit, onClose, onDone }) {
  const [start] = useState(() => initial({ point, rule, base }, categoryOf)), [form, setForm] = useState(start), [propose, setPropose] = useState(false), [confirmed, setConfirmed] = useState(false), [history, setHistory] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const fields = Object.fromEntries(vocabulary.fields.map((field) => [field.key, field])), adapted = base || (rule?.mode === "REPLACE" ? rule : null), sensitive = Boolean(adapted?.sensitive);
  const automatic = form.mode !== "manual", conditions = form.mode === "always" ? { always: true, children: [] } : { operator: form.conditions.operator || "AND", children: form.conditions.children };
  const usable = form.mode !== "auto" || ready(conditions, fields), dirty = Boolean(base) || JSON.stringify(form) !== JSON.stringify(start), titled = form.title.trim().length >= 3;
  const change = (patch) => setForm((now) => ({ ...now, ...patch })), set = (key) => (event) => change({ [key]: event.target.value });
  const act = async (work, note) => { setBusy(true); setError(""); try { if ((await work()) === null) { setBusy(false); return; } onDone(note); } catch (reason) { setError(errorText(reason)); setBusy(false); } };
  const manualBody = Object.fromEntries(Object.keys(EMPTY_POINT).map((key) => [key, form[key] || ""]));
  const saveManual = () => act(async () => {
    if (point?.id) return send(`/feasibility-points/${point.id}`, "PUT", manualBody);
    const made = await send("/feasibility-points", "POST", manualBody);
    if (rule) await send(`/feasibility-rules/${rule.rule_key}/archive`, "POST", {});
    return made;
  }, rule ? "Ce point s’ajoute maintenant à la main. Les projets qui l’ont déjà le gardent." : "Point enregistré.");
  const saveRule = (publish) => act(async () => {
    const title = form.title.trim(), old = rule?.actions[0] || {};
    const saved = await send("/feasibility-rules", "PUT", { rule_key: rule?.rule_key || null, name: rule && rule.name !== old.label ? rule.name : title, description: rule?.description || "", category: form.category === "SCHEDULE" ? "PLANNING" : form.category, mode: adapted ? "REPLACE" : "ADD", base_rule_id: base?.rule_id || rule?.base_rule_id || null,
      priority: rule?.priority || 500, notice_wording: rule?.notice_wording || "", notice_visibility: rule?.notice_visibility || "UNTIL_RESOLVED", conditions,
      actions: [{ ...old, type: "ADD_STUDY_OR_ACTION", label: title, item_type: form.itemType, purpose: form.description.trim(), impact: form.impact.trim(), expected: form.action.trim(), category: form.category, point_priority: form.priority }] });
    if (publish) await publishRule(saved.rule_key, { sensitive, confirmed, propose });
    if (point?.id) await send(`/feasibility-points/${point.id}`, "DELETE");
    return saved;
  }, !publish ? "Brouillon enregistré : il n’a aucun effet tant qu’il n’est pas activé." : propose ? "Point activé pour les nouveaux projets, et proposé aux projets en cours." : "Point activé pour les nouveaux projets. Les projets en cours ne changent pas.");
  const area = (key, label, hint) => <label>{label}<textarea rows={2} data-agency-point-field={key} placeholder={hint} value={form[key]} disabled={!canEdit} onChange={set(key)} /></label>;
  const live = rule?.live_version;
  return <LibDrawer title={base ? "Adapter pour mon agence" : rule || point?.id ? form.title || "Point de vigilance" : "Nouveau point de vigilance"} onClose={onClose} dirty={canEdit && JSON.stringify(form) !== JSON.stringify(start)} data-agency-point-sheet>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {adapted && <p data-point-adapted><span className="lib-status">Standard Calepin adapté</span>{sensitive && <> <span className="lib-status is-warn" data-point-sensitive>Réglementation ou sécurité</span></>} Le Standard n’est pas modifié : votre version le remplace pour votre agence.</p>}
    {base && !base.structured && <p className="lib-hint" data-point-not-reusable>Condition du Standard : {base.clauses.map((one) => one.replace(/^Cadrage · /, "")).join(", ")}. Elle ne peut pas être reprise telle quelle : décrivez la vôtre.</p>}
    <form className="lib-form" onSubmit={(event) => { event.preventDefault(); if (!automatic && titled) saveManual(); }}>
      <label>Intitulé<input data-agency-point-field="title" maxLength={200} value={form.title} disabled={!canEdit} onChange={set("title")} /></label>
      <fieldset className="pr-modes" disabled={!canEdit}><legend>Mode de déclenchement</legend>{MODES.filter(([id]) => !adapted || id !== "manual").map(([id, label, help]) => <label key={id}><input type="radio" name="point-mode" data-point-mode={id} checked={form.mode === id} onChange={() => change({ mode: id })} /><span>{label}<br /><small>{help}</small></span></label>)}</fieldset>
      {form.mode === "auto" && <section className="pr-block"><h3>Conditions de déclenchement</h3><ConditionEditor value={form.conditions} list={vocabulary.fields} fields={fields} disabled={!canEdit} onChange={(next) => change({ conditions: next })} /></section>}
      <section className="pr-block">
        {automatic && <fieldset className="pr-priority" disabled={!canEdit}><legend>Priorité du point</legend>{PRIORITIES.map(([id, label]) => <label key={id}><input type="radio" name="point-priority" data-point-rule-priority={id} checked={form.priority === id} onChange={() => change({ priority: id })} /> {label}</label>)}</fieldset>}
        {area("description", "Description", "Pourquoi vérifier ce point ?")}{area("impact", "Impact", "Ce qu’il peut changer : coût, délai, faisabilité")}{area("action", "Action attendue", "Ex. Demander le diagnostic au maître d’ouvrage")}
        <label>Catégorie<select data-agency-point-field="category" value={form.category} disabled={!canEdit} onChange={set("category")}>{categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Nature<select data-agency-point-field="itemType" value={form.itemType} disabled={!canEdit} onChange={set("itemType")}>{TYPES.filter(([key], index) => index < 4 || key === form.itemType).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {!automatic && (point?.id ? <p className="lib-hint">Provenance : {point.source ? `« ${point.source} »` : "créé dans la bibliothèque"}</p> : !rule && <label>Provenance, si ce point vient d’une ancienne étude<input maxLength={200} value={form.source} onChange={set("source")} /></label>)}
      </section>
      {automatic && <Simulation conditions={conditions} usable={usable} />}
      {rule && <details className="pr-block" data-point-history onToggle={(event) => event.target.open && !history && apiFetch(`/feasibility-rules/${rule.rule_key}/history`).then((value) => setHistory(value.versions), (reason) => setError(errorText(reason)))}><summary>Versions</summary>{history ? <ul className="lib-list">{[...history].reverse().map((one) => <li key={one.version}><div><b>Version {one.version}, {VERSION[one.status]}</b><p>{one.behaviour}</p><small>{one.projects} projet{one.projects > 1 ? "s" : ""}</small></div></li>)}</ul> : <p>Chargement…</p>}</details>}
      {canEdit && (automatic ? <section className="pr-block">
        <label className="pr-check"><input type="checkbox" data-point-propose checked={propose} onChange={(event) => setPropose(event.target.checked)} /><span>Proposer aussi aux projets en cours. Chaque projet choisit de l’appliquer ou non.</span></label>
        {sensitive && <label className="pr-check"><input type="checkbox" data-point-confirm-sensitive checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>Je confirme que mon agence adapte ce point réglementaire ou de sécurité en connaissance de cause.</span></label>}
        <div className="lib-actions"><button type="button" className="lib-main" data-point-publish disabled={busy || !titled || !usable || (sensitive && !confirmed) || (!dirty && rule?.status === "PUBLISHED" && !propose)} onClick={() => saveRule(true)}>Activer</button>
          <button type="button" data-point-draft disabled={busy || !titled || !usable || !dirty} onClick={() => saveRule(false)}>Enregistrer en brouillon</button>
          {rule && rule.status !== "ARCHIVED" && <button type="button" data-point-disable disabled={busy} onClick={() => window.confirm(`${adapted ? "Restaurer le point du Standard Calepin ?" : "Désactiver ce point ?"}\nLes projets qui l’utilisent déjà le gardent.`) && act(() => send(`/feasibility-rules/${rule.rule_key}/archive`, "POST", {}), adapted ? "Le Standard Calepin s’applique à nouveau aux nouveaux projets." : "Point désactivé pour les nouveaux projets.")}>{adapted ? "Restaurer le Standard" : "Désactiver"}</button>}</div>
        {live && rule.status === "DRAFT" && <p className="lib-hint">La version {live} reste active jusqu’à l’activation de ce brouillon.</p>}
      </section> : <div className="lib-actions"><button type="submit" className="lib-main" data-agency-point-save disabled={busy || !titled || !dirty}>Enregistrer</button>{point?.id && <button type="button" data-agency-point-archive disabled={busy} onClick={() => window.confirm("Retirer ce point de votre bibliothèque ?\nLes projets qui l’ont repris le gardent.") && act(() => send(`/feasibility-points/${point.id}`, "DELETE"), "Point retiré.")}>Retirer de la bibliothèque</button>}</div>)}
    </form></LibDrawer>;
}

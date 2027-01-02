import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Info, Plus, Trash2 } from "lucide-react";
import { apiFetch, attachPlanningDuration, getDpgfCatalog, savePlanningTaskTemplate, setPlanningLink } from "../api/client";
import { CheckPicker } from "./CheckPicker";
import { LibDrawer } from "./LibDrawer";
import { span } from "./PlanningActivities";

const SOURCE_OF = { DPGF: "DPGF_LINE", CCTP_WORK: "CCTP_WORK", COMMERCIAL_LOT: "COMMERCIAL_LOT", PROJECT_CONTEXT: "PROJECT_CONTEXT" };
const WHEN_OF = { DPGF_LINE: "DPGF", CCTP_WORK: "CCTP_WORK", COMMERCIAL_LOT: "COMMERCIAL_LOT", PROJECT_CONTEXT: "PROJECT_CONTEXT" };
const WHEN = [
  ["MANUAL", "Ajout manuel uniquement", "Calepin ne la propose jamais seule : elle s’ajoute depuis le planning."],
  ["DPGF", "Automatiquement selon les prestations associées", "Créée dès qu’une des prestations choisies figure dans la DPGF du projet."],
  ["CCTP_WORK", "Automatiquement selon les ouvrages du CCTP", "Créée dès qu’un ouvrage des familles choisies figure dans le CCTP."],
  ["COMMERCIAL_LOT", "Pour tous les projets avec le lot Plâtrerie", "Créée une fois dans chaque projet qui comporte ce lot."],
  ["PROJECT_CONTEXT", "Selon une réponse du projet", "Créée lorsque la réponse à une question contient la valeur indiquée."],
];
const POLICIES = [["ONCE_PER_PROJECT", "Une seule activité pour le projet"], ["ONCE_PER_FAMILY", "Une activité par famille d’ouvrage"], ["ONCE_PER_WORK", "Une activité par ouvrage"], ["ONCE_PER_LOCATION", "Une activité par localisation"], ["ONCE_PER_DPGF_LINE", "Une activité par ligne DPGF"]];
const DURATIONS = [
  ["", "À renseigner pour chaque projet", "Calepin n’invente aucune durée."],
  ["FIXED_DAYS", "Utiliser une durée de référence agence", "Le même nombre de jours est proposé dans vos nouveaux plannings."],
  ["PRODUCTIVITY", "Calculer avec une cadence", "Quantité du projet divisée par la quantité réalisée par jour."],
  ["HISTORY", "Selon l’historique de l’agence", "Une durée passée est proposée, jamais appliquée seule."],
];
const WORK_FAMILIES = [["cloison", "Cloisons"], ["doublage", "Doublages"], ["plafond", "Faux plafonds"], ["gaine", "Gaines"], ["protection_feu", "Protections feu"]];
const OTHER = "__other";
const problem = (reason) => reason?.detail?.message || (typeof reason?.detail === "string" ? reason.detail : "") || reason?.message || "L’enregistrement n’a pas abouti.";
const LEAVE = "Votre modification n’est pas enregistrée.\nQuitter sans enregistrer ?";

const draftOf = (item, start) => ({
  label: item?.label || start?.label || "", family: item?.family || "", when: item ? WHEN_OF[item.trigger_source_type] || (item.trigger_catalog_codes?.length ? "DPGF" : "MANUAL") : "MANUAL",
  triggers: item?.trigger_catalog_codes || [], works: item?.trigger_works || [], question: item?.trigger_condition?.question_id || "", contains: item?.trigger_condition?.contains || "", policy: item?.generation_policy || "",
  method: item?.duration_method || (start?.days ? "FIXED_DAYS" : ""), value: String(item?.duration_value ?? start?.days ?? ""), unit: item?.duration_unit || "", after: item?.after_template_ids || [], steps: item?.sequence_steps || [],
  tied: (item?.prestations || []).filter((one) => one.source !== "RULE").map((one) => one.key),
});

/** Activités qui viennent déjà, de proche en proche, après celle-ci : les choisir comme préalables formerait une boucle. */
export function followersOf(id, activities) {
  const found = new Set(), todo = id ? [id] : [];
  while (todo.length) { const here = todo.pop(); for (const one of activities) if (one.after_template_ids?.includes(here) && !found.has(one.template_id)) { found.add(one.template_id); todo.push(one.template_id); } }
  return found;
}

function Choices({ name, options, value, onChange, attribute }) {
  return <div className="af-choices" role="radiogroup">{options.map(([id, label, help, count]) => <label key={id || "none"} className={value === id ? "is-on" : undefined}><input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} {...{ [attribute]: id || "NONE" }} /><span>{label}{count && <em>{count}</em>}{help && <small>{help}</small>}</span></label>)}</div>;
}

/** Créer ou modifier une activité type, dans le même panneau que sa consultation. */
export function ActivityForm({ item = null, start = null, activities, prestations = [], onClose, onSaved }) {
  const [first] = useState(() => draftOf(item, start)), [draft, setDraft] = useState(first), [otherFamily, setOtherFamily] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [catalog, setCatalog] = useState([]), [projects, setProjects] = useState([]), [project, setProject] = useState(""), [preview, setPreview] = useState(null);
  const set = (change) => setDraft((now) => ({ ...now, ...change })), dirty = JSON.stringify(draft) !== JSON.stringify(first);
  useEffect(() => {
    getDpgfCatalog().then((result) => setCatalog((result.items || []).filter((one) => one.kind !== "ADMIN")), () => setCatalog([]));
    apiFetch("/cctps?summary=true").then((list) => setProjects((list || []).filter((one) => (one.selected || []).includes("06"))), () => setProjects([]));
  }, []);
  // prestations déjà associées : proposées d’office, même si la liste arrive après le choix
  useEffect(() => { if (catalog.length) setDraft((now) => (now.when === "DPGF" && !now.triggers.length ? { ...now, triggers: now.tied.filter((key) => catalog.some((one) => one.code === key)) } : now)); }, [catalog, draft.when]);
  const templates = activities.filter((one) => !one.template_id.startsWith("REF:")), families = [...new Set(templates.map((one) => one.family).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const loops = followersOf(item?.template_id, templates), automatic = ["DPGF", "CCTP_WORK"].includes(draft.when);
  const rule = () => ({ trigger_source_type: SOURCE_OF[draft.when] || "", trigger_catalog_codes: draft.when === "DPGF" ? draft.triggers : [], trigger_works: draft.when === "CCTP_WORK" ? draft.works : [], trigger_condition: draft.when === "PROJECT_CONTEXT" ? { question_id: draft.question, contains: draft.contains } : {}, generation_policy: automatic ? draft.policy : "",
    duration_method: draft.method, duration_value: ["FIXED_DAYS", "PRODUCTIVITY"].includes(draft.method) ? Number(draft.value) || null : null, duration_unit: draft.method === "PRODUCTIVITY" ? draft.unit : "" });
  const chooseWhen = (when) => { setPreview(null); set({ when }); };
  const run = () => apiFetch("/planning-v1/task-templates/preview", { method: "POST", body: JSON.stringify({ project_id: project, label: draft.label.trim().length > 1 ? draft.label : "Activité", ...rule() }) }).then(setPreview, (reason) => setPreview({ text: problem(reason) }));
  const counts = (id) => { const found = preview?.policyOptions?.[id]; return !found || found.count === null ? "" : found.count ? `${found.count} sur ce projet` : "aucune sur ce projet"; };
  const save = async (event) => {
    event.preventDefault();
    const missing = draft.label.trim().length < 2 ? "Donnez un nom à l’activité." : draft.when === "DPGF" && !draft.triggers.length ? "Choisissez au moins une prestation qui crée l’activité." : draft.when === "CCTP_WORK" && !draft.works.length ? "Choisissez au moins une famille d’ouvrages." : automatic && !draft.policy ? "Choisissez comment découper les activités." : "";
    if (missing) { setError(missing); return; }
    setBusy(true); setError("");
    let id = "";
    try {
      const agency = item?.source_level === "AGENCY" && !item.base_template_id, base = item ? item.base_template_id || (agency ? null : item.template_id) : null;
      const saved = await savePlanningTaskTemplate({ template_id: agency ? item.template_id : null, base_template_id: base, label: draft.label.trim(), family: draft.family.trim() || null, lot: item?.lot || null, sequence_steps: draft.steps.map((one) => one.trim()).filter(Boolean), after_template_ids: draft.after, ...rule() });
      id = base || `AGENCY-${saved.id}`;
      const rules = draft.when === "DPGF" ? draft.triggers : [];
      for (const key of first.tied.filter((one) => !draft.tied.includes(one) && !rules.includes(one))) await setPlanningLink(id, key, false);
      for (const key of draft.tied.filter((one) => !first.tied.includes(one))) await setPlanningLink(id, key, true);
      if (start?.durationId) await attachPlanningDuration(start.durationId, id);
      onSaved(item ? id : "");
    } catch (reason) {
      setBusy(false);
      if (id) onSaved(id, `L’activité est enregistrée, mais pas toutes ses associations : ${problem(reason)}`); else setError(problem(reason));
    }
  };
  const step = (index, change) => set({ steps: draft.steps.flatMap((one, at) => (at === index ? change(one) : [one])) });
  const swap = (a, b) => set({ steps: draft.steps.map((one, at) => (at === a ? draft.steps[b] : at === b ? draft.steps[a] : one)) });
  const usable = (item?.history || []).filter((row) => Number.isInteger(row.days));
  const details = prestations.filter((one) => one.itemKey).map((one) => ({ id: one.itemKey, label: one.label, family: one.family || one.familyLabel || "", why: draft.when === "DPGF" && draft.triggers.includes(one.itemKey) ? "Déjà associée : elle crée l’activité" : "" }));
  return <LibDrawer title={item ? "Modifier l’activité" : "Nouvelle activité"} over={item ? "Personnalisation agence" : "Activité de votre agence"} under={item ? [item.label, item.lot, item.phase].filter(Boolean).join(" · ") : ""} onClose={onClose} dirty={dirty} data-planning-form-panel>
    <form className="af" data-planning-template-form onSubmit={save} noValidate>
      {item && <p className="af-info" data-template-standard-explain><Info size={18} aria-hidden="true" /><span><b>Standard Calepin</b>Vos modifications personnalisent cette activité pour votre agence. Le Standard Calepin reste inchangé.</span></p>}
      <section><h3>Informations générales</h3><div className="af-pair">
        <label>Nom de l’activité<input type="text" data-template-label value={draft.label} maxLength={200} autoFocus={!item} onChange={(event) => set({ label: event.target.value })} /></label>
        <label>Famille<select data-template-family value={otherFamily ? OTHER : draft.family} onChange={(event) => { const other = event.target.value === OTHER; setOtherFamily(other); set({ family: other ? "" : event.target.value }); }}><option value="">Aucune</option>{draft.family && !otherFamily && !families.includes(draft.family) && <option>{draft.family}</option>}{families.map((one) => <option key={one}>{one}</option>)}<option value={OTHER}>Autre famille…</option></select>
          {otherFamily && <input type="text" autoFocus aria-label="Nom de la nouvelle famille" placeholder="Nom de la famille" value={draft.family} maxLength={120} onChange={(event) => set({ family: event.target.value })} />}</label></div></section>
      <section><h3>Création de l’activité</h3><p className="lib-hint">Quand cette activité doit-elle apparaître dans le planning ?</p>
        <Choices name="when" attribute="data-template-when" options={WHEN} value={draft.when} onChange={chooseWhen} />
        {draft.when === "DPGF" && <div className="af-sub" data-template-triggers><h4>Prestations qui créent l’activité</h4><CheckPicker name="triggers" label="Prestations qui créent l’activité" none="Aucune prestation choisie" placeholder="Rechercher une prestation" items={catalog.map((one) => ({ id: one.code, label: one.label }))} value={draft.triggers} onChange={(triggers) => set({ triggers })} /></div>}
        {draft.when === "CCTP_WORK" && <div className="af-sub" data-template-works><h4>Familles d’ouvrages</h4><CheckPicker name="works" label="Familles d’ouvrages" none="Aucune famille choisie" items={WORK_FAMILIES.map(([id, label]) => ({ id, label }))} value={draft.works} onChange={(works) => set({ works })} /></div>}
        {draft.when === "PROJECT_CONTEXT" && <div className="af-sub af-pair"><label>Question du projet (identifiant)<input type="text" data-template-condition-question value={draft.question} placeholder="Q-P03" onChange={(event) => set({ question: event.target.value })} /></label><label>La réponse contient<input type="text" data-template-condition-value value={draft.contains} placeholder="Oui" onChange={(event) => set({ contains: event.target.value })} /></label></div>}
        {automatic && <div className="af-sub"><h4>Combien d’activités créer ?</h4><Choices name="policy" attribute="data-template-policy" options={POLICIES.filter(([id]) => id !== "ONCE_PER_DPGF_LINE" || draft.when === "DPGF").map(([id, label]) => [id, label, preview?.policyOptions?.[id]?.labels?.join(" · "), counts(id)])} value={draft.policy} onChange={(policy) => set({ policy })} /></div>}
        {draft.when !== "MANUAL" && <div className="af-sub" data-template-preview><h4>Essayer sur un projet</h4><div className="af-line"><select aria-label="Projet" data-template-preview-project value={project} onChange={(event) => { setProject(event.target.value); setPreview(null); }}><option value="">Choisir un projet</option>{projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select><button type="button" data-template-preview-run disabled={!project} onClick={run}>Voir le résultat</button></div>
          {preview && <p className="lib-hint" role="status" data-template-preview-result>{preview.policyChosen === false ? "Le nombre d’activités de chaque découpage est indiqué ci-dessus." : preview.text} {preview.note}</p>}</div>}</section>
      <section><h3>Durée de référence</h3>
        <Choices name="duration" attribute="data-template-duration-method" options={DURATIONS} value={draft.method} onChange={(method) => set({ method })} />
        {["FIXED_DAYS", "PRODUCTIVITY"].includes(draft.method) && <div className="af-sub af-line"><label>{draft.method === "FIXED_DAYS" ? "Jours ouvrés" : "Quantité par jour et par équipe"}<input type="text" inputMode="decimal" data-template-duration-value value={draft.value} onChange={(event) => set({ value: event.target.value.replace(",", ".").replace(/[^\d.]/g, "") })} /></label>{draft.method === "PRODUCTIVITY" && <label>Unité<input type="text" data-template-duration-unit value={draft.unit} placeholder="m²" onChange={(event) => set({ unit: event.target.value })} /></label>}</div>}
        {usable.length > 0 && <div className="af-sub" data-template-history><h4>Durées historiques disponibles</h4><ul className="lib-list">{usable.map((row) => { const used = draft.method === "FIXED_DAYS" && Number(draft.value) === row.days; return <li key={row.id}><div><b>{span(row)}</b><p>{[row.oldProject, row.document.name].filter(Boolean).join(" · ")}</p></div><button type="button" data-template-use-history={row.id} disabled={used} onClick={() => set({ method: "FIXED_DAYS", value: String(row.days) })}>{used ? "Utilisée" : "Utiliser"}</button></li>; })}</ul></div>}</section>
      <section data-template-after><h3>Activités préalables</h3><CheckPicker name="after" label="Activités préalables" none="Aucune activité préalable sélectionnée" placeholder="Rechercher une activité" filters={[{ key: "lot", all: "Tous les lots", title: "Lot" }, { key: "family", all: "Toutes les familles", title: "Famille" }]}
        items={templates.filter((one) => one.template_id !== item?.template_id).map((one) => ({ id: one.template_id, label: one.label, lot: one.lot, family: one.family, sub: [one.lot, one.family].filter(Boolean).join(" · "), why: loops.has(one.template_id) ? "Vient déjà après cette activité" : "" }))} value={draft.after} onChange={(after) => set({ after })} /></section>
      <section data-template-sequence><h3>Sous-étapes</h3>
        {draft.steps.length ? <ol className="af-steps">{draft.steps.map((one, index) => <li key={index} data-template-step><span>{index + 1}</span><input type="text" data-template-step-input aria-label={`Sous-étape ${index + 1}`} value={one} onChange={(event) => step(index, () => [event.target.value])} />
          <button type="button" className="lib-icon" data-template-step-up aria-label="Monter" disabled={!index} onClick={() => swap(index, index - 1)}><ArrowUp size={16} /></button><button type="button" className="lib-icon" data-template-step-down aria-label="Descendre" disabled={index === draft.steps.length - 1} onClick={() => swap(index, index + 1)}><ArrowDown size={16} /></button><button type="button" className="lib-icon" data-template-step-remove aria-label="Supprimer la sous-étape" onClick={() => step(index, () => [])}><Trash2 size={16} /></button></li>)}</ol> : <p className="lib-hint">Aucune sous-étape.</p>}
        {draft.steps.length < 12 && <button type="button" data-template-step-add onClick={() => set({ steps: [...draft.steps, ""] })}><Plus size={15} /> Ajouter une sous-étape</button>}</section>
      <section data-template-prestations><h3>Prestations associées</h3><CheckPicker name="prestations" label="Prestations associées" none="Aucune prestation associée" placeholder="Rechercher une prestation" filters={[{ key: "family", all: "Toutes les familles", title: "Famille de prestation" }]} items={details} value={draft.tied} onChange={(tied) => set({ tied })} /></section>
      <footer className="af-foot">{error && <p className="lib-error" role="alert">{error}</p>}<p className="lib-hint">Les plannings déjà créés ne changent pas.</p><span><button type="button" data-template-cancel onClick={() => (!dirty || window.confirm(LEAVE)) && onClose()}>Annuler</button><button type="submit" className="lib-main" data-template-save disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer pour l’agence"}</button></span></footer>
    </form></LibDrawer>;
}

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { apiFetch, attachPlanningDuration, getDpgfCatalog, getPlanningLibrary, restorePlanningTaskTemplate, savePlanningTaskTemplate } from "../api/client";
import { LibEmpty } from "./LibEmpty";
import { ActivitySheet, ActivityTable, LooseDurations, Sequences } from "./PlanningActivities";

const SOURCE_OF = { DPGF: "DPGF_LINE", CCTP_WORK: "CCTP_WORK", COMMERCIAL_LOT: "COMMERCIAL_LOT", PROJECT_CONTEXT: "PROJECT_CONTEXT" };
const WHEN_OF = { DPGF_LINE: "DPGF", CCTP_WORK: "CCTP_WORK", COMMERCIAL_LOT: "COMMERCIAL_LOT", PROJECT_CONTEXT: "PROJECT_CONTEXT" };
const POLICY_TEXT = { ONCE_PER_PROJECT: "Une seule activité pour le projet", ONCE_PER_FAMILY: "Une activité par famille d’ouvrage", ONCE_PER_WORK: "Une activité par ouvrage", ONCE_PER_LOCATION: "Une activité par localisation", ONCE_PER_DPGF_LINE: "Une activité par ligne DPGF" };
const WHEN_HELP = {
  MANUAL: "Calepin ne propose jamais cette activité : elle s’ajoute à la main depuis la bibliothèque du Planning.",
  DPGF: "Calepin crée l’activité dès qu’un des postes DPGF choisis figure dans le projet.",
  CCTP_WORK: "Calepin crée l’activité dès qu’un ouvrage des familles choisies figure dans le CCTP.",
  COMMERCIAL_LOT: "Calepin crée l’activité pour tous les projets qui comportent le lot Plâtrerie.",
  PROJECT_CONTEXT: "Calepin crée l’activité lorsque la réponse à une question du projet contient la valeur indiquée.",
};
const WORK_FAMILIES = [["cloison", "Cloisons"], ["doublage", "Doublages"], ["plafond", "Faux plafonds"], ["gaine", "Gaines"], ["protection_feu", "Protections feu"]];

const ORIGINS = [["all", "Tout"], ["agency", "Agence"], ["history", "Historique"], ["standard", "Standard Calepin"]];
const plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const blank = { label: "", family: "", steps: "", base_template_id: null, method: "", value: "", unit: "", after: [], when: "MANUAL", triggers: [], policy: "" };

/** Planning › Activités & séquences : activités, durées de l'agence et durées historiques dans une seule liste. `refresh` change quand une durée vient d'être validée. */
export function PlanningLibrary({ query = "", focusKey = "", refresh = 0, onImport }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [editing, setEditing] = useState(null), [first, setFirst] = useState(""), [reload, setReload] = useState(0), [catalog, setCatalog] = useState([]), [projects, setProjects] = useState([]), [previewProject, setPreviewProject] = useState(""), [preview, setPreview] = useState(null);
  const [tab, setTab] = useState("activities"), [origin, setOrigin] = useState("all"), [open, setOpen] = useState(""), [attach, setAttach] = useState(null);
  useEffect(() => {
    let live = true;
    getPlanningLibrary().then((result) => live && setData(result), (reason) => live && setError(reason?.detail?.message || reason?.message || "Bibliothèque d’activités indisponible"));
    return () => { live = false; };
  }, [reload, refresh]);
  const activities = data?.activities || [], templates = activities.filter((item) => !item.template_id.startsWith("REF:"));
  const edit = (draft, duration = null) => { setOpen(""); setPreview(null); setAttach(duration); setEditing(draft); setFirst(JSON.stringify(draft)); };
  const close = () => { if (JSON.stringify(editing) === first || window.confirm("Votre modification n’est pas enregistrée.\nQuitter sans enregistrer ?")) setEditing(null); };
  // PLANNING-LIB-CUSTOMIZE-01 : « Personnaliser » ouvre un formulaire placé en haut de la bibliothèque, alors que le bouton est en bas de la liste : sans défilement, le clic paraît ne rien faire. On amène le formulaire à l'écran et on place le curseur dans le nom de l’activité.
  const countText = (key) => { const option = preview?.policyOptions?.[key]; return !option || option.count === null ? "" : option.count === 0 ? " — aucune sur ce projet" : ` — ${option.count} activité${option.count > 1 ? "s" : ""}`; };
  const editingOpen = Boolean(editing);
  useEffect(() => {
    if (!editingOpen) return;
    const timer = window.setTimeout(() => {
      const form = document.querySelector("[data-planning-template-form]");
      form?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      form?.querySelector("[data-template-label]")?.focus?.({ preventScroll: true });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [editingOpen, editing?.base_template_id, editing?.id]);
  useEffect(() => { getDpgfCatalog().then((result) => setCatalog(result.items || [])).catch(() => setCatalog([])); }, []);
  useEffect(() => { apiFetch("/cctps?summary=true").then((list) => setProjects((list || []).filter((p) => (p.selected || []).includes("06")))).catch(() => setProjects([])); }, []);
  const runPreview = () => apiFetch("/planning-v1/task-templates/preview", { method: "POST", body: JSON.stringify({ project_id: previewProject, label: editing.label || "Activité", trigger_source_type: SOURCE_OF[editing.when] || "", trigger_catalog_codes: editing.when === "DPGF" ? editing.triggers || [] : [], trigger_works: editing.when === "CCTP_WORK" ? editing.works || [] : [], trigger_condition: editing.when === "PROJECT_CONTEXT" ? { question_id: editing.condQuestion || "", contains: editing.condValue || "" } : {}, generation_policy: ["DPGF", "CCTP_WORK"].includes(editing.when) ? editing.policy || "" : "", duration_method: editing.method || "", duration_value: editing.value ? Number(editing.value) : null, duration_unit: editing.unit || "" }) }).then(setPreview).catch((reason) => setPreview({ text: reason?.detail?.message || reason?.message || "Aperçu impossible" }));
  const fail = (reason) => setError(reason?.detail?.message || reason?.message || "Action impossible");
  const save = () => savePlanningTaskTemplate({ label: editing.label, base_template_id: editing.base_template_id || null, family: editing.family || null, sequence_steps: (editing.stepList ?? String(editing.steps || "").split("\n")).map((x) => x.trim()).filter(Boolean), duration_method: editing.method || "", duration_value: editing.method === "FIXED_DAYS" || editing.method === "PRODUCTIVITY" ? Number(editing.value) || null : null, duration_unit: editing.method === "PRODUCTIVITY" ? editing.unit || "" : "", after_template_ids: editing.after || [], trigger_source_type: SOURCE_OF[editing.when] || "", trigger_catalog_codes: editing.when === "DPGF" ? editing.triggers || [] : [], trigger_works: editing.when === "CCTP_WORK" ? editing.works || [] : [], trigger_condition: editing.when === "PROJECT_CONTEXT" ? { question_id: editing.condQuestion || "", contains: editing.condValue || "" } : {}, generation_policy: ["DPGF", "CCTP_WORK"].includes(editing.when) ? editing.policy || "" : "" })
    .then((saved) => (attach ? attachPlanningDuration(attach, `AGENCY-${saved.id}`) : null)).then(() => { setEditing(null); setAttach(null); setError(""); setReload((n) => n + 1); }).catch(fail);
  const restore = (item) => restorePlanningTaskTemplate(item.override_id).then(() => { setOpen(""); setError(""); setReload((n) => n + 1); }).catch(fail);
  const wanted = plain(query.trim());
  const shown = activities.filter((item) => (origin === "all" || (origin === "agency" ? item.origin === "AGENCY" : origin === "history" ? item.history.length > 0 : item.origin !== "AGENCY" && item.source_level === "CALEPIN_STANDARD")) && (!wanted || plain([item.label, item.family, ...(item.aliases || []), ...item.history.map((row) => row.document.name)].join(" ")).includes(wanted)));
  const sheet = activities.find((item) => item.template_id === open);
  const customize = (item) => edit({ label: item.label, family: item.family || "", steps: (item.sequence_steps || []).join("\n"), method: item.duration_method || "", value: item.duration_value ?? "", unit: item.duration_unit || "", after: item.after_template_ids || [], when: WHEN_OF[item.trigger_source_type] || ((item.trigger_catalog_codes || []).length ? "DPGF" : "MANUAL"), triggers: item.trigger_catalog_codes || [], works: item.trigger_works || [], condQuestion: item.trigger_condition?.question_id || "", condValue: item.trigger_condition?.contains || "", policy: item.generation_policy || "", standard: item.source_level === "AGENCY" ? null : { source: item.provenance?.source_label, when: item.provenance?.when, match: item.provenance?.dpgf_match_label, steps: item.sequence_steps || [] }, base_template_id: item.base_template_id || (item.source_level === "AGENCY" ? null : item.template_id) });
  return <section data-planning-library>
    {error && <div className="err" role="alert">{error}</div>}
    {editing && <form className="devis-form pln-customize" data-planning-template-form onSubmit={(event) => { event.preventDefault(); save(); }}>
      <header className="pln-customize-head">
        <div><small className="muted">{editing.base_template_id ? "Personnalisation agence" : "Nouvelle activité de l’agence"}</small><h3 style={{ margin: 0 }}>{editing.label || "Nouvelle activité"}</h3></div>
        <button type="button" className="link-button" data-template-close aria-label="Fermer" onClick={close}>✕</button>
      </header>
      <div className="pln-customize-body">
        {editing.standard && <section className="pln-customize-card pln-customize-standard muted" data-template-standard-explain><b>Standard Calepin</b>
          <ul><li>Création : {editing.standard.when || "Jamais automatiquement : à ajouter depuis la bibliothèque du Planning"}.</li>{editing.standard.match && <li>{editing.standard.match}.</li>}<li>Durée : aucune durée standard n’est imposée.</li>{editing.standard.steps.length > 0 && <li>Étapes : {editing.standard.steps.join(" → ")}.</li>}</ul>
          <small>Vos réglages ne s’appliquent qu’à votre agence ; le standard reste inchangé.</small></section>}
        {editing.base_template_id && !editing.standard && <p className="muted" style={{ margin: 0 }}>Basé sur le standard Calepin ; le standard reste inchangé.</p>}
        <section className="pln-customize-card"><h4>Activité</h4>
          <label>Nom de l’activité <input data-template-label value={editing.label} onChange={(event) => setEditing({ ...editing, label: event.target.value })} required minLength={2} /></label>
          <label>Famille <input data-template-family value={editing.family || ""} onChange={(event) => setEditing({ ...editing, family: event.target.value })} /></label>
        </section>
        <section className="pln-customize-card"><h4>Création de l’activité</h4>
          <label>Quand Calepin doit-il créer cette activité ? <select data-template-when value={editing.when || "MANUAL"} onChange={(event) => setEditing({ ...editing, when: event.target.value })}><option value="MANUAL">Jamais automatiquement : ajout manuel uniquement</option><option value="DPGF">Quand un poste DPGF est présent</option><option value="CCTP_WORK">Quand un ouvrage du CCTP est présent</option><option value="COMMERCIAL_LOT">Pour tous les projets comportant le lot Plâtrerie</option><option value="PROJECT_CONTEXT">Selon une caractéristique du projet</option></select></label>
          <small className="muted" data-template-when-help>{WHEN_HELP[editing.when || "MANUAL"]}</small>
          {editing.when === "DPGF" && <label>Quels postes DPGF la déclenchent ? <select data-template-triggers multiple value={editing.triggers || []} onChange={(event) => setEditing({ ...editing, triggers: [...event.target.selectedOptions].map((o) => o.value) })}>{catalog.filter((c) => c.kind !== "ADMIN").map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</select><small className="muted">Maintenez Ctrl (ou Cmd) pour en choisir plusieurs.</small></label>}
          {editing.when === "CCTP_WORK" && <label>Quelles familles d’ouvrages du CCTP ? <select data-template-works multiple value={editing.works || []} onChange={(event) => setEditing({ ...editing, works: [...event.target.selectedOptions].map((o) => o.value) })}>{WORK_FAMILIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select><small className="muted">Maintenez Ctrl (ou Cmd) pour en choisir plusieurs.</small></label>}
          {editing.when === "PROJECT_CONTEXT" && <><label>Question du projet (identifiant) <input data-template-condition-question value={editing.condQuestion || ""} onChange={(event) => setEditing({ ...editing, condQuestion: event.target.value })} placeholder="Q-P03" required /></label>
            <label>La réponse contient <input data-template-condition-value value={editing.condValue || ""} onChange={(event) => setEditing({ ...editing, condValue: event.target.value })} placeholder="Oui" required /></label></>}
          {["DPGF", "CCTP_WORK"].includes(editing.when) && <label>Comment découper les activités de planning ? <select data-template-policy value={editing.policy || ""} onChange={(event) => setEditing({ ...editing, policy: event.target.value })} required><option value="">À choisir</option><option value="ONCE_PER_PROJECT">Une seule activité pour le projet{countText("ONCE_PER_PROJECT")}</option><option value="ONCE_PER_FAMILY">Une activité par famille d’ouvrage{countText("ONCE_PER_FAMILY")}</option><option value="ONCE_PER_WORK">Une activité par ouvrage{countText("ONCE_PER_WORK")}</option><option value="ONCE_PER_LOCATION">Une activité par localisation{countText("ONCE_PER_LOCATION")}</option>{editing.when === "DPGF" && <option value="ONCE_PER_DPGF_LINE">Une activité par ligne DPGF{countText("ONCE_PER_DPGF_LINE")}</option>}</select></label>}
          {["DPGF", "CCTP_WORK"].includes(editing.when) && preview?.policyOptions && Object.keys(preview.policyOptions).length > 0 && <ul className="pln-customize-policies" data-template-policy-options>
            {Object.entries(preview.policyOptions).map(([key, option]) => <li key={key} data-template-policy-option={key} data-selected={editing.policy === key ? "true" : "false"}>
              <b>{POLICY_TEXT[key]}</b> <small>{option.count === null ? "aperçu indisponible" : option.count === 0 ? "Aucune activité sur ce projet" : `${option.count} activité${option.count > 1 ? "s" : ""}`}</small>
              {option.labels.length > 0 && <div className="muted" style={{ fontSize: 12 }}>{option.labels.join(" · ")}</div>}</li>)}</ul>}
          {editing.when !== "MANUAL" && <section data-template-preview className="pln-customize-preview"><label>Tester sur un projet <select data-template-preview-project value={previewProject} onChange={(event) => { setPreviewProject(event.target.value); setPreview(null); }}><option value="">Choisir un projet</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label> <button type="button" className="secondary" data-template-preview-run disabled={!previewProject} onClick={runPreview}>Voir ce que Calepin créerait</button>
            {preview && <p data-template-preview-result className="muted">{preview.policyChosen === false ? "Choisissez comment découper les activités : le nombre d’activités de chaque option est indiqué ci-dessus." : preview.text} {preview.note}</p>}</section>}
        </section>
        <section className="pln-customize-card"><h4>Durée</h4>
          <label>Durée par défaut <select data-template-duration-method value={editing.method || ""} onChange={(event) => setEditing({ ...editing, method: event.target.value })}><option value="">À renseigner à chaque projet</option><option value="FIXED_DAYS">Durée fixe (jours)</option><option value="PRODUCTIVITY">Productivité (quantité par jour)</option><option value="HISTORY">Selon l’historique de l’agence</option></select></label>
          {(editing.method === "FIXED_DAYS" || editing.method === "PRODUCTIVITY") && <label>{editing.method === "FIXED_DAYS" ? "Nombre de jours" : "Quantité par jour et par équipe"} <input data-template-duration-value type="number" min="1" step={editing.method === "FIXED_DAYS" ? 1 : "any"} value={editing.value ?? ""} onChange={(event) => setEditing({ ...editing, value: event.target.value })} required /></label>}
          {editing.method === "PRODUCTIVITY" && <label>Unité <input data-template-duration-unit value={editing.unit || ""} onChange={(event) => setEditing({ ...editing, unit: event.target.value })} placeholder="m²" required /></label>}
        </section>
        <section className="pln-customize-card"><h4>Place dans la séquence</h4>
          <label>Cette activité intervient après <select data-template-after multiple value={editing.after || []} onChange={(event) => setEditing({ ...editing, after: [...event.target.selectedOptions].map((o) => o.value) })}>{templates.filter((t) => t.template_id !== editing.base_template_id).map((t) => <option key={t.template_id} value={t.template_id}>{t.label}</option>)}</select><small className="muted">Aucune sélection : pas d’activité préalable. Ctrl (ou Cmd) pour en choisir plusieurs.</small></label>
          <fieldset data-template-sequence style={{ border: 0, padding: 0, margin: 0 }}><legend><b>Sous-étapes</b> <small className="muted">(facultatif : décomposez l’activité)</small></legend>
            {(editing.stepList ?? (editing.steps ? String(editing.steps).split("\n") : [])).map((step, index, all) => <div key={index} data-template-step style={{ display: "flex", gap: 6, margin: "4px 0" }}>
              <span className="muted">{index + 1}.</span>
              <input data-template-step-input value={step} aria-label={`Étape ${index + 1}`} onChange={(event) => setEditing({ ...editing, stepList: all.map((x, k) => (k === index ? event.target.value : x)) })} />
              <button type="button" className="secondary" data-template-step-up disabled={index === 0} aria-label="Monter l’étape" onClick={() => setEditing({ ...editing, stepList: all.map((x, k) => (k === index - 1 ? all[index] : k === index ? all[index - 1] : x)) })}>↑</button>
              <button type="button" className="secondary" data-template-step-down disabled={index === all.length - 1} aria-label="Descendre l’étape" onClick={() => setEditing({ ...editing, stepList: all.map((x, k) => (k === index + 1 ? all[index] : k === index ? all[index + 1] : x)) })}>↓</button>
              <button type="button" className="secondary" data-template-step-remove aria-label="Supprimer l’étape" onClick={() => setEditing({ ...editing, stepList: all.filter((_, k) => k !== index) })}>✕</button></div>)}
            <button type="button" className="secondary" data-template-step-add onClick={() => setEditing({ ...editing, stepList: [...(editing.stepList ?? (editing.steps ? String(editing.steps).split("\n") : [])), ""] })}>+ Ajouter une sous-étape</button></fieldset>
        </section>
      </div>
      <footer className="pln-customize-foot"><button type="button" className="secondary" onClick={close}>Annuler</button> <button type="submit" className="primary" data-template-save>Enregistrer pour l’agence</button></footer>
    </form>}
    <div className="lib">
      <div className="lib-tabs" role="tablist" aria-label="Planning">{[["activities", "Activités et durées"], ["sequences", "Séquences et dépendances"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} data-planning-tab={key} onClick={() => setTab(key)}>{label}</button>)}</div>
      {!data ? !error && <p>Chargement…</p> : tab === "sequences" ? <Sequences dependencies={data.dependencies} query={query} /> : <>
        <div className="pl-bar"><nav className="library-filters" data-library-origin-filters aria-label="Origine">{ORIGINS.map(([id, label]) => <button key={id} type="button" className={origin === id ? "lib-main" : ""} data-library-origin={id} aria-pressed={origin === id} onClick={() => setOrigin(id)}>{label}</button>)}</nav>
          {data.canEdit && <button type="button" data-planning-template-new onClick={() => edit(blank)}><Plus size={15} /> Nouvelle activité</button>}</div>
        <LooseDurations rows={data.loose.filter((row) => !wanted || plain(`${row.title} ${row.document.name}`).includes(wanted))} activities={activities} canEdit={data.canEdit} onData={setData} onCreate={(row) => edit({ ...blank, label: row.title, ...(Number.isInteger(row.days) ? { method: "FIXED_DAYS", value: row.days } : {}) }, row.id)} />
        {shown.length ? <ActivityTable activities={shown} focusKey={focusKey} onOpen={setOpen} /> : !wanted && origin !== "standard" ? <LibEmpty data-planning-library-empty onImport={onImport} onStandard={() => setOrigin("standard")} /> : <p className="lib-empty" data-planning-library-empty>Aucune activité ne correspond.</p>}</>}
      {sheet && <ActivitySheet key={sheet.template_id} item={sheet} activities={activities} canEdit={data.canEdit} onData={setData} onClose={() => setOpen("")} onCustomize={customize} onRestore={restore} />}
    </div>
  </section>;
}
